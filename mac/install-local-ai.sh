#!/bin/bash
# Apple Silicon only. No API token or background login item.
set -euo pipefail
umask 077
[[ "$(uname -sm)" == 'Darwin arm64' ]] || { echo 'Apple Silicon Mac required.' >&2; exit 1; }
support="$HOME/Library/Application Support/Annecy Talk"
target="$support/local-ai"
model_sha=3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597
engine_sha=bdfe8d5bcaf0980be93a7c9ed75c25d37906a75ecdcaf8d4b2fc0668afa85f2a
if [[ -x "$target/runtime/llama-server" && -f "$target/model.gguf" ]]; then
  (cd "$target" && echo "$model_sha  model.gguf" | shasum -a 256 -c -)
  echo "Already installed. Restart Annecy Talk."
  exit 0
fi
if [[ -e "$target" ]]; then echo 'Incomplete local-ai folder. Preserve it before reinstalling.' >&2; exit 1; fi
mkdir -p "$support"
stage="$(mktemp -d "$support/.local-ai-XXXXXXXX")"
mkdir -p "$stage/runtime"
cache="$stage"
if [[ -n "${1:-}" ]]; then
  cache="$(cd "$1" && pwd)"
else
  curl --proto '=https' --proto-redir '=https' -fL --retry 2 https://github.com/ggml-org/llama.cpp/releases/download/b13411/llama-b13411-bin-macos-arm64.tar.gz -o "$stage/llama.tgz"
  curl --proto '=https' --proto-redir '=https' -fL --retry 2 https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/a06e946bb6b655725eafa393f4a9745d460374c9/Qwen3-4B-Instruct-2507-Q4_K_M.gguf -o "$stage/model.gguf"
fi
(
  cd "$cache"
  echo "$engine_sha  llama.tgz" | shasum -a 256 -c -
  echo "$model_sha  model.gguf" | shasum -a 256 -c -
)
if [[ "$cache" != "$stage" ]]; then
  cp -c "$cache/model.gguf" "$stage/model.gguf" || cp "$cache/model.gguf" "$stage/model.gguf"
fi
tar -xzf "$cache/llama.tgz" -C "$stage/runtime" --strip-components 1 \
  --include '*/llama-server' --include '*/*.dylib' --include '*/LICENSE'
"$stage/runtime/llama-server" --version
mv -n "$stage" "$target"
test -x "$target/runtime/llama-server"
echo 'Annecy Talk · Qwen3 local AI installed. Restart the app.'
