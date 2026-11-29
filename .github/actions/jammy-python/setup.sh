#!/usr/bin/env bash
set -euo pipefail

. /etc/os-release
test "$ID:$VERSION_ID:$(dpkg --print-architecture)" = ubuntu:22.04:amd64
version=$(cat "$GITHUB_WORKSPACE/.github/python-version")
# Update this asset and digest together with the shared version pin.
test "$version" = 3.15.2
origin=https://github.com/actions/python-versions/releases/download/3.15.2-40340363276
asset=python-3.15.2-linux-22.04-x64.tar.gz
digest=fb97a9a2211b848c4e17481a06948b9bad5bd64eb50707f04f9b682715c2fce4

export DEBIAN_FRONTEND=noninteractive
apt-get install --yes --no-install-recommends patchelf libbz2-1.0 libffi8 liblzma5 libreadline8 libsqlite3-0 libssl3
work=$(mktemp -d "$RUNNER_TEMP/jammy-python.XXXXXXXX")
# The native test lane also runs as a dedicated unprivileged user.
chmod 0755 "$work"
curl --fail --silent --show-error --location --retry 3 --proto '=https' --proto-redir '=https' \
  --output "$work/$asset" "$origin/$asset"
printf '%s  %s\n' "$digest" "$work/$asset" | sha256sum --check
tar --extract --gzip --file "$work/$asset" --directory "$work" --no-same-owner --no-same-permissions
rm -- "$work/$asset"
# The upstream executable encodes the hosted cache path. Relocate only
# Python, so the packaged app doesn't inherit a test-tool library path.
patchelf --set-rpath '$ORIGIN/../lib' "$(realpath "$work/bin/python3")"
"$work/bin/python3" -c 'import bz2, ctypes, hashlib, lzma, sqlite3, ssl, sys, zlib
assert sys.version.split()[0] == sys.argv[1], sys.version
print(sys.version)' "$version"
printf '%s\n' "$work/bin" >> "$GITHUB_PATH"
printf 'GIT_KHRONOS_ACCEPTANCE_PYTHON=%s\n' "$work/bin/python3" >> "$GITHUB_ENV"
