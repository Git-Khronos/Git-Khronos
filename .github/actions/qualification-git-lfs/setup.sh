#!/usr/bin/env bash
set -euo pipefail

test "$RUNNER_ENVIRONMENT" = github-hosted
test "$(uname -sm)" = 'Linux x86_64'
version=3.8.1
archive="git-lfs-linux-amd64-v${version}.tar.gz"
sha256=e72cf723a4a660438862282e8aecf3885fc8123e88bfcad534cf6b941a354b75

verify_archive() {
  test -f "$1" && test ! -L "$1" &&
    printf '%s  %s\n' "$sha256" "$1" | sha256sum --check --strict
}

fetch_archive() {
  mkdir -p -- "$1"
  local destination="$1/$archive" download
  if verify_archive "$destination"; then
    return
  fi
  download=$(mktemp "$1/.qualification-lfs-download.XXXXXXXX")
  curl --fail --silent --show-error --location --retry 2 --retry-all-errors \
    --retry-max-time 45 --max-time 25 --max-filesize 16777216 \
    --proto '=https' --proto-redir '=https' --header 'Cache-Control: no-cache' \
    "https://github.com/git-lfs/git-lfs/releases/download/v${version}/${archive}" \
    --output "$download"
  verify_archive "$download"
  mv -fT -- "$download" "$destination"
}

if [[ $# == 2 && $1 == --fetch ]]; then
  fetch_archive "$2"
  exit
fi

bin=$(mktemp -d "$RUNNER_TEMP/qualification-lfs.XXXXXXXX")
# The packaged CI harness drops root before running WebKitGTK.
chmod 0755 "$bin"
if [[ $# == 2 && $1 == --install-from ]]; then
  source_archive="$2/$archive"
elif [[ $# == 0 ]]; then
  fetch_archive "$bin"
  source_archive="$bin/$archive"
else
  echo 'Usage: setup.sh [--fetch DIRECTORY | --install-from DIRECTORY]' >&2
  exit 2
fi
verify_archive "$source_archive"
tar -xOzf "$source_archive" "git-lfs-${version}/git-lfs" >"$bin/git-lfs"
chmod 0755 "$bin/git-lfs"
if [[ "$source_archive" == "$bin/$archive" ]]; then rm -- "$source_archive"; fi
export PATH="$bin:$PATH"
installed_version=$(git lfs version)
printf '%s\n' "$installed_version"
[[ "$installed_version" == "git-lfs/$version "* ]]

fixture=$(mktemp -d "$RUNNER_TEMP/qualification-lfs-probe.XXXXXXXX")
trap 'rm -rf -- "$fixture"' EXIT
git init -q "$fixture"
git -C "$fixture" lfs ls-files --json >/dev/null
printf '%s\n' "$bin" >> "$GITHUB_PATH"
