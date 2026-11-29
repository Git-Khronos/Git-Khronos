#!/usr/bin/env bash
set -euo pipefail

test "$RUNNER_ENVIRONMENT" = github-hosted
test "$(uname -sm)" = 'Linux x86_64'
version=3.8.1
archive="git-lfs-linux-amd64-v${version}.tar.gz"
sha256=e72cf723a4a660438862282e8aecf3885fc8123e88bfcad534cf6b941a354b75
bin=$(mktemp -d "$RUNNER_TEMP/qualification-lfs.XXXXXXXX")
# The packaged CI harness drops root before running WebKitGTK.
chmod 0755 "$bin"
curl --fail --silent --show-error --location --retry 3 --max-time 60 \
  --proto '=https' --proto-redir '=https' \
  "https://github.com/git-lfs/git-lfs/releases/download/v${version}/${archive}" \
  --output "$bin/$archive"
printf '%s  %s\n' "$sha256" "$bin/$archive" | sha256sum --check --strict
tar -xOzf "$bin/$archive" "git-lfs-${version}/git-lfs" >"$bin/git-lfs"
chmod 0755 "$bin/git-lfs"
rm -- "$bin/$archive"
export PATH="$bin:$PATH"
installed_version=$(git lfs version)
printf '%s\n' "$installed_version"
[[ "$installed_version" == "git-lfs/$version "* ]]

fixture=$(mktemp -d "$RUNNER_TEMP/qualification-lfs-probe.XXXXXXXX")
trap 'rm -rf -- "$fixture"' EXIT
git init -q "$fixture"
git -C "$fixture" lfs ls-files --json >/dev/null
printf '%s\n' "$bin" >> "$GITHUB_PATH"
