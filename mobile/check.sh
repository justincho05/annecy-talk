#!/bin/bash
# Check both address parsers with identical examples, without using real credentials.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p work/mobile
dest=$(mktemp -d "$PWD/work/mobile/url-tests.XXXXXX")
cat > "$dest/cases" <<'EOF'
https://chat.example.org/ https://chat.example.org
https://CHAT.example.org:443/#join=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa https://chat.example.org
http://192.168.1.102:3465/#phone=abcdefabcdefabcdefabcdefabcdefab http://192.168.1.102:3465
http://10.0.0.1:80/ http://10.0.0.1
http://172.16.0.1:1024 http://172.16.0.1:1024
http://172.31.255.254 http://172.31.255.254
https://user:abc@chat.example.org/ reject
https://chat.example.org:65536 reject
https://chat.example.org/other reject
https://chat.example.org/?foo=bar reject
https://chat.example.org/#join=123 reject
https://chat.example.org/#phone=123 reject
http://10.01.1.32 reject
http://192.168.256.5 reject
http://172.15.255.255 reject
http://172.32.0.0 reject
http://127.0.0.1 reject
http://public.example.com reject
file:///etc/hosts reject
EOF
cat > "$dest/main.swift" <<'EOF'
import Foundation
while let line = readLine() {
    let v = line.components(separatedBy: " ")
    let team = Team(v[0])
    precondition((team?.origin ?? "reject") == v[1], v[0])
    if let team = team {
        precondition(team.owns(team.link))
        precondition(!team.owns(URL(string: "https://chat.example.org.other.com")))
        precondition(!team.owns(URL(string: team.origin.replacingOccurrences(of: "://", with: "://u:p@"))))
    }
}
print("PASS Swift team addresses and same-origin navigation")
EOF
cat > "$dest/Check.java" <<'EOF'
package studio.annecy.talk;
import java.io.*;
class Check {
    public static void main(String[] args) throws Exception {
        BufferedReader r=new BufferedReader(new InputStreamReader(System.in));
        for(String line;(line=r.readLine())!=null;) {
            String[] v=line.split(" ");
            Team t=null;
            try {t=new Team(v[0]);}catch(IllegalArgumentException ignored){}
            if(!(t==null?"reject":t.origin).equals(v[1]))throw new AssertionError(v[0]);
            if(t!=null && (!t.owns(t.link)||t.owns("https://chat.example.org.other.com")||
                t.owns(t.origin.replace("://","://u:p@"))))throw new AssertionError(v[0]);
        }
        System.out.println("PASS Java team addresses and same-origin navigation");
    }
}
EOF
swiftc -frontend -parse mobile/ios/*.swift
swiftc -module-cache-path "$dest/modules" mobile/ios/Team.swift "$dest/main.swift" -o "$dest/check"
"$dest/check" < "$dest/cases"
javac -d "$dest" mobile/android/src/studio/annecy/talk/Team.java "$dest/Check.java"
java -cp "$dest" studio.annecy.talk.Check < "$dest/cases"
if [[ "$(uname -s)" == Darwin ]]; then
  plutil -lint mobile/ios/Info.plist mobile/ios/AnnecyTalk.xcodeproj/project.pbxproj
fi
