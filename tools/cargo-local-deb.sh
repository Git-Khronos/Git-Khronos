#!/usr/bin/env bash
set -euo pipefail

if [[ ${1:-} != build ]]; then
  exec cargo "$@"
fi
shift

# Give only the final launcher to LLD for ThinLTO. Cargo still builds its
# dependencies with the workspace release profile and tracks these bin flags.
exec cargo rustc "$@" -- -Clinker-plugin-lto \
  -Clink-arg=-Xlinker "-Clink-arg=--thinlto-cache-dir=$GIT_KHRONOS_LTO_CACHE" \
  -Clink-arg=-Wl,--thinlto-cache-policy=cache_size_bytes=256m,--lto-O3,--icf=safe,-z,pack-relative-relocs
