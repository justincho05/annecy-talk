#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${ANDROID_HOME:?Set ANDROID_HOME for SDK 36}"
bt="${BUILD_TOOLS_DIR:-$ANDROID_HOME/build-tools/36.0.0}"
sdk="$ANDROID_HOME/platforms/android-36/android.jar"
dest="$PWD/work/mobile"
mkdir -p "$dest"
tmp="$(mktemp -d "$dest/build.XXXXXX")"
mkdir -p "$tmp/classes" "$tmp/assets"
cp mobile/shared/connect.html app/public/mobile.{js,css} "$tmp/assets/"
"$bt/aapt2" compile --dir mobile/android/res -o "$tmp/res.zip"
"$bt/aapt2" link -I "$sdk" --manifest mobile/android/AndroidManifest.xml -A "$tmp/assets" -o "$tmp/app.apk" "$tmp/res.zip"
javac -encoding UTF-8 -source 8 -target 8 -bootclasspath "$bt/core-lambda-stubs.jar:$sdk" -d "$tmp/classes" mobile/android/src/studio/annecy/talk/*.java
"$bt/d8" --min-api 28 --lib "$sdk" --output "$tmp" "$tmp"/classes/studio/annecy/talk/*.class
(cd "$tmp" && zip -q -0 app.apk classes.dex)
"$bt/zipalign" -f 4 "$tmp/app.apk" "$tmp/aligned.apk"
umask 077
key="$dest/test-only.jks"
if [[ ! -f "$key" ]]; then
  keytool -genkeypair -keystore "$key" -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 3650 -dname "CN=Annecy Talk Local Testing"
fi
app="$dest/Annecy-Talk-Android-test.apk"
"$bt/apksigner" sign --ks "$key" --ks-key-alias androiddebugkey --ks-pass pass:android --out "$app" "$tmp/aligned.apk"
"$bt/apksigner" verify --verbose "$app"
"$bt/aapt2" dump badging "$app" | sed -n '1,5p'
echo "$app"
