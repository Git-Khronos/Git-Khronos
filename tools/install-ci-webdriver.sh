#!/usr/bin/env bash
# Install only the digest-verified bridge supplied by the same CI run.
set -euo pipefail
if (( $# != 1 )); then
  echo 'Usage: install-ci-webdriver.sh ARTIFACT_DIRECTORY' >&2
  exit 2
fi
cd -- "$1"
[[ -f tauri-driver && ! -L tauri-driver && -f SHA256SUMS && ! -L SHA256SUMS ]]
test "$(cat SHA256SUMS)" = "$(sha256sum -- tauri-driver)"
installer=(install)
if (( EUID != 0 )); then installer=(sudo install); fi
"${installer[@]}" -m 0755 tauri-driver /usr/local/bin/tauri-driver
/usr/local/bin/tauri-driver --help >/dev/null
