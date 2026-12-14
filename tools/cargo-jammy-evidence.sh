#!/usr/bin/env bash
set -euo pipefail
# Tauri invokes this from src-tauri. Never reuse an earlier map, even if
# the executable has not changed. Restrict only the diagnostic files;
# retain the compiler's normal umask for outputs shared with the bundler.
out="${GIT_KHRONOS_LINK_EVIDENCE:?}"
if [[ ${1:-} != build ]]; then exec cargo "$@"; fi
shift
[[ "$out" == /* ]] || { echo 'Expected an absolute evidence path.' >&2; exit 1; }
mkdir -m 700 -- "$out"
cargo rustc "$@" --locked --message-format=json-render-diagnostics -- \
  -Clink-arg=-Xlinker "-Clink-arg=-Map=$out/final.map" \
  -Cdebuginfo=line-tables-only -Clink-arg=-Xlinker "-Clink-arg=--reproduce=$out/link.tar" > "$out/artifacts.jsonl"
