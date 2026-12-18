import Foundation

struct Team {
    let origin: String
    let link: URL
    let insecure: Bool

    init?(_ raw: String) {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let pattern = #"(?i)^https?://[a-z0-9.-]+(:[0-9]{1,5})?/?(#(join=[0-9a-f]{64}|phone=[0-9a-f]{32}))?$"#
        guard text.count <= 512, text.range(of: pattern, options: .regularExpression) != nil,
              let url = URLComponents(string: text), let host = url.host?.lowercased(),
              host.count <= 253, host.components(separatedBy: ".").allSatisfy({
                  !$0.isEmpty && $0.count <= 63 && !$0.hasPrefix("-") && !$0.hasSuffix("-")
              }) else { return nil }
        insecure = url.scheme?.lowercased() == "http"
        let standard = insecure ? 80 : 443
        let port = url.port ?? standard
        guard (1...65535).contains(port) else { return nil }
        if insecure {
            let parts = host.components(separatedBy: ".")
            let bytes = parts.compactMap { UInt8($0) }
            guard bytes.count == 4, bytes.map({ String($0) }) == parts,
                  bytes[0] == 10 || (bytes[0] == 172 && (16...31).contains(bytes[1]))
                    || (bytes[0] == 192 && bytes[1] == 168) else { return nil }
        }
        origin = (insecure ? "http://" : "https://") + host + (standard == port ? "" : ":\(port)")
        guard let value = URL(string: origin + "/" + (url.fragment.map { "#" + $0 } ?? "")) else { return nil }
        link = value
    }

    func owns(_ url: URL?) -> Bool {
        guard let url = url, url.user == nil, url.password == nil,
              let scheme = url.scheme, let host = url.host else { return false }
        return Team(scheme + "://" + host + (url.port.map { ":\($0)" } ?? ""))?.origin == origin
    }
}

