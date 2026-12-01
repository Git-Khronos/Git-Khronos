#!/usr/bin/env bash
# Verify installed bytes before and after the operator exercises the real UI.
# This script never installs an archive or invokes sudo/pkexec itself.
set -euo pipefail

usage() {
  printf 'Usage: %s --disposable-desktop LOCAL_UNSIGNED.deb SIGNED_TAG OFFICIAL.deb NEW_EVIDENCE_DIRECTORY\n' "${0##*/}"
}
fail() { printf 'Upgrade check: %s\n' "$1" >&2; exit 1; }
if [[ $# == 1 && $1 == --help ]]; then usage; exit 0; fi
[[ $# == 5 && $1 == --disposable-desktop ]] || { usage >&2; exit 2; }
local_package=$2
signed_tag=$3
official_package=$4
tag_pattern='^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'
[[ $signed_tag =~ $tag_pattern ]] || { usage >&2; exit 2; }
[[ $EUID != 0 && -t 0 && -t 1 && ( -n ${DISPLAY:-} || -n ${WAYLAND_DISPLAY:-} ) ]] ||
  fail 'Run as the desktop user in an interactive terminal on a disposable VM.'
[[ -x /usr/bin/pkexec ]] || fail 'The real system installer requires pkexec.'
[[ -f $local_package && ! -e $local_package.sig ]] || fail 'Supply the locally built Debian archive without a signature sidecar.'
umask 077
tools_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
local_version=$(dpkg-deb --field "$local_package" Version)
[[ -n $local_version ]] && dpkg --compare-versions "$local_version" lt "${signed_tag#v}" ||
  fail 'The signed release must be strictly newer than the local build.'
[[ $(dpkg-deb --field "$official_package" Version) == "${signed_tag#v}" ]] ||
  fail 'The signed archive has the wrong package version.'
bash "$tools_dir/verify-signed-debian-installer.sh" "$signed_tag" "$official_package" \
  "$tools_dir/../packaging/debian/updater-publisher.key.pub"
mkdir -- "$5"
evidence=$(realpath -- "$5")
cat /etc/os-release > "$evidence/os-release"
sha256sum -- "$local_package" "$official_package" "$official_package.sig" > "$evidence/packages.sha256"

installed_process() {
  local pid
  read -r -p 'PID of the running Git Khronos app (use pgrep -u "$UID" -x git-khronos): ' pid
  [[ $pid =~ ^[1-9][0-9]*$ && -O /proc/$pid && /proc/$pid/exe -ef /usr/bin/git-khronos ]] ||
    fail 'The selected process is not running the current installed executable as this desktop user.'
  printf 'Observed installed executable running as PID %s.\n' "$pid"
}

node "$tools_dir/check-installed-deb.mjs" "$local_package" | tee "$evidence/before.txt"
installed_process | tee -a "$evidence/before.txt"
printf '\nIn the app, open Updates and check for the official %s update. Download and install it through the app.\n' "$signed_tag"
printf '%s\n' 'Approve the expected OS authorization, then quit and relaunch Git Khronos.' \
  'Do not install the downloaded official reference archive by hand.' \
  'Save screenshots of the verified offer and the restart-required result to the evidence directory.'
read -r -p 'After the in-app install and restart, enter IN-APP to continue: ' confirmation
[[ $confirmation == IN-APP ]] || fail 'In-app installation not confirmed.'
sha256sum --check --strict "$evidence/packages.sha256" >/dev/null
node "$tools_dir/check-installed-deb.mjs" "$official_package" | tee "$evidence/after.txt"
installed_process | tee -a "$evidence/after.txt"
printf 'Operator confirmed in-app installation and restart at %s.\n' "$(date -u +%FT%TZ)" >> "$evidence/after.txt"
printf 'Installed and running bytes match the verified official %s archive. Evidence: %s\n' "$signed_tag" "$evidence"
