#!/usr/bin/env bash
# Print the sole source list for a hosted Ubuntu job. Never enable the
# runner's vendor feeds or change its system APT configuration.
set -euo pipefail

. /etc/os-release
case "$ID:$VERSION_ID:$VERSION_CODENAME:$(dpkg --print-architecture)" in
  ubuntu:24.04:noble:amd64|ubuntu:26.04:resolute:amd64) ;;
  *) echo "Unsupported Ubuntu runner for scoped APT sources" >&2; exit 1 ;;
esac
if [[ "$VERSION_ID" != "$1" ]]; then
  echo "Expected Ubuntu $1, got $VERSION_ID" >&2
  exit 1
fi

keyring=/usr/share/keyrings/ubuntu-archive-keyring.gpg
if [[ ! -f "$keyring" || ! -s "$keyring" ]]; then
  echo "Missing Ubuntu archive keyring: $keyring" >&2
  exit 1
fi
sources=/etc/apt/sources.list.d/ubuntu.sources
if [[ -e "$sources" || -L "$sources" ]]; then
  if [[ ! -f "$sources" || ! -s "$sources" ]]; then
    echo "Invalid Ubuntu archive configuration: $sources" >&2
    exit 1
  fi
else
  # The same runner image can lack ubuntu.sources in some regions.
  sources="$(mktemp "$RUNNER_TEMP/ci-ubuntu-XXXXXX.sources")"
  cat > "$sources" <<SOURCES
Types: deb
URIs: https://archive.ubuntu.com/ubuntu/
Suites: $VERSION_CODENAME $VERSION_CODENAME-updates $VERSION_CODENAME-security
Components: main universe
Architectures: amd64
Signed-By: $keyring
SOURCES
fi
printf '%s\n' "$sources"
