#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
destination="${1:-work}"
bundle="$destination/Annecy Talk.app/Contents"
runtime="work/node-v24.22.3-darwin-arm64"
mkdir -p "$bundle/MacOS" "$bundle/Resources" work/modules
if [[ ! -x "$runtime/bin/node" ]]; then
    curl --fail --location --output work/node.tar.gz https://nodejs.org/dist/v24.22.3/node-v24.22.3-darwin-arm64.tar.gz
    echo 'ff6e17d4874b76d272212b908cc020d6e815fba5a6c7eaaa06add725840307fd  work/node.tar.gz' | shasum -a 256 -c -
    tar -xf work/node.tar.gz -C work node-v24.22.3-darwin-arm64/bin/node node-v24.22.3-darwin-arm64/LICENSE
fi
swiftc -O -target arm64-apple-macos13.0 -module-cache-path work/modules mac/Annecy.swift mac/Notifications.swift mac/WindowShare.swift -o "$bundle/MacOS/AnnecyTalk"
swiftc -O -target arm64-apple-macos13.0 -module-cache-path work/modules mac/OCR.swift -o "$bundle/Resources/AnnecyOCR"
cp mac/Info.plist "$bundle/"
cp mac/Talk.icns "$bundle/Resources/"
# Each running server keeps serving the assets belonging to its own version.
mkdir -p "$bundle/Resources/v30"
cp -R app "$bundle/Resources/v30/"
if [[ -n "${ANNECY_V1_WEB:-}" ]]; then
    mkdir -p "$bundle/Resources/app/public"
    ditto --norsrc "$ANNECY_V1_WEB" "$bundle/Resources/app/public"
fi
cp "$runtime/bin/node" "$bundle/Resources/node"
cp "$runtime/LICENSE" "$bundle/Resources/Node-LICENSE"
xattr -d com.apple.FinderInfo "$destination/Annecy Talk.app" 2>/dev/null || true
codesign --force --sign - "$destination/Annecy Talk.app"
codesign --verify --deep --strict "$destination/Annecy Talk.app"

