#!/usr/bin/env bash
# Read-only check of the live feed and the previous release's native offer.
set -euo pipefail
if (( $# != 3 )); then
  echo 'Usage: check-public-debian-release.sh PREVIOUS_TAG NEW_TAG NEW_EVIDENCE_DIRECTORY' >&2
  exit 2
fi
previous=$1 current=$2
tag_pattern='^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'
[[ $previous =~ $tag_pattern && $current =~ $tag_pattern ]]
dpkg --compare-versions "${current#v}" gt "${previous#v}"
mkdir -- "$3"
output=$(realpath -- "$3")
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
repo=Git-Khronos/Git-Khronos
key="$PWD/packaging/debian/updater-publisher.key.pub"
origin="https://github.com/$repo/releases"

fetch_release() {
  local tag=$1 directory=$2 archive="Git-Khronos_${1#v}_amd64.deb"
  shift 2
  mkdir -- "$directory"
  gh api "repos/$repo/releases/tags/$tag" >"$directory/release.json"
  jq -e --arg tag "$tag" '.tag_name == $tag and .draft == false and .prerelease == false' \
    "$directory/release.json" >/dev/null
  gh release download "$tag" --repo "$repo" --dir "$directory" \
    --pattern "$archive" --pattern "$archive.sig" "$@"
  for asset in "$archive" "$archive.sig"; do
    check_asset "$directory" "$asset"
  done
  bash tools/verify-signed-debian-installer.sh "$tag" "$directory/$archive" "$key"
}

check_asset() {
  local directory=$1 asset=$2 digest
  digest=$(jq -er --arg asset "$asset" \
    '[.assets[] | select(.name == $asset) | .digest] | select(length == 1) | .[0] | select(test("^sha256:[a-f0-9]{64}$"))' \
    "$directory/release.json")
  printf '%s  %s\n' "${digest#sha256:}" "$directory/$asset" | sha256sum --check --strict
}

test "$(gh api "repos/$repo/releases/latest" --jq '.tag_name')" = "$current"
fetch_release "$previous" "$output/previous"
fetch_release "$current" "$output/current" --pattern latest.json
check_asset "$output/current" latest.json
for attempt in 1 2 3 4 5; do
  if curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
    --max-time 30 --max-filesize 65536 "$origin/latest/download/latest.json" \
    --output "$output/live-latest.json" &&
    cmp -s -- "$output/current/latest.json" "$output/live-latest.json"; then
    break
  fi
  sleep "$((attempt * 2))"
done
cmp -- "$output/current/latest.json" "$output/live-latest.json"
archive="Git-Khronos_${current#v}_amd64.deb"
jq -er --arg version "${current#v}" --arg url "$origin/download/$current/$archive" \
  'select(.version == $version) | .platforms["linux-x86_64-deb"] | select(.url == $url) | .signature | strings' \
  "$output/live-latest.json" | cmp -- "$output/current/$archive.sig"

archive="$output/previous/Git-Khronos_${previous#v}_amd64.deb"
digest=$(sha256sum <"$archive")
# The extracted app uses a temporary profile. Explicitly disable other live
# test modes: this check must not stage an installer or change update consent.
unset GIT_KHRONOS_NATIVE_CHECK_PUBLIC_BASELINE GIT_KHRONOS_NATIVE_PROVE_AUTOMATIC_DOWNLOAD
GIT_KHRONOS_NATIVE_EXPECT_UPDATE_TRUST=1 GIT_KHRONOS_NATIVE_EXPECT_PUBLIC_UPDATE="${current#v}" \
  env -u GH_TOKEN -u GITHUB_TOKEN python3 tools/native_acceptance.py \
  --suite application-updates --headless --package "$archive" \
  --expect-package-sha256 "${digest%% *}" --expect-package-version "${previous#v}" --output "$output/native"
