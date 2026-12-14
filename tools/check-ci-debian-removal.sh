#!/usr/bin/env bash
# Destructive, only for the disposable hosted runtime jobs after launcher checks.
set -euo pipefail
export LC_ALL=C
umask 022
if [[ ${GITHUB_ACTIONS:-} != true || ${RUNNER_ENVIRONMENT:-} != github-hosted ||
      $# != 3 || $1 != --remove-on-disposable-runner ]]; then
  echo 'Requires an explicitly disposable GitHub-hosted runner.' >&2
  exit 2
fi
package=$2
expected=$3
[[ "$expected" =~ ^[0-9a-f]{64}$ ]]
actual=$(sha256sum < "$package")
[[ ${actual%% *} == "$expected" ]]
[[ $(dpkg-deb -f "$package" Package) == git-khronos ]]
[[ $(dpkg-deb -f "$package" Architecture) == amd64 ]]
version=$(dpkg-deb -f "$package" Version)
[[ $(dpkg-query -W -f='${Status} ${Version} ${Architecture}' git-khronos) == "install ok installed $version amd64" ]]

work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
dpkg-deb -x "$package" "$work/payload"
# Minimal container images deliberately omit some docs and manual pages.
# Check every present file and require all runtime files and copyright.
find "$work/payload" ! -type d -printf '%P\0' > "$work/files"
mapfile -d '' -t files < "$work/files"
[[ ${#files[@]} -gt 0 && -x "$work/payload/usr/bin/git-khronos" &&
   -f "$work/payload/usr/share/applications/git-khronos.desktop" ]]
printf 'packageSha256=%s\nversion=%s\n' "$expected" "$version"
grep -E '^(ID|VERSION_ID)=' /etc/os-release
for file in "${files[@]}"; do
  [[ -f "$work/payload/$file" && ! -L "$work/payload/$file" && ! -L "/$file" ]]
  if [[ ! -e "/$file" ]]; then
    case "$file" in
      usr/share/doc/git-khronos/copyright) ;;
      usr/share/doc/git-khronos/*|usr/share/man/man1/git-khronos.1.gz)
        printf 'absentBeforeRemoval=/%s\n' "$file"
        continue ;;
    esac
  fi
  [[ -f "/$file" ]]
  cmp -- "$work/payload/$file" "/$file"
done
sha256sum /usr/bin/git-khronos /usr/share/applications/git-khronos.desktop

# Keep one user-owned repository outside the package tree across removal.
admin=(sudo)
user=()
if (( EUID == 0 )); then
  admin=()
  user=(runuser -u "${JAMMY_NATIVE_USER:-nobody}" --)
  chmod 711 "$work"
  install -d -m 700 -o "${JAMMY_NATIVE_USER:-nobody}" "$work/repo"
fi
"${user[@]}" git init -q "$work/repo"
"${user[@]}" cp "$work/files" "$work/repo/owned.bin"
"${user[@]}" git -C "$work/repo" add -- owned.bin
blob=$("${user[@]}" git -C "$work/repo" rev-parse :owned.bin)
# Remove exactly one package. Do not purge, autoremove or fetch anything.
"${admin[@]}" dpkg --remove git-khronos
"${admin[@]}" apt-get check
dpkg-query -W -f='${Package} ${db:Status-Status}\n' > "$work/states"
test -s "$work/states"
awk '$1 == "git-khronos" && $2 != "config-files" && $2 != "not-installed" {
  print "Package still present after removal: " $2 > "/dev/stderr"; exit 1
}' "$work/states"
for file in "${files[@]}"; do
  if [[ -e "/$file" || -L "/$file" ]]; then
    echo "Package file remains: /$file" >&2
    exit 1
  fi
done
cmp "$work/files" "$work/repo/owned.bin"
[[ $("${user[@]}" git -C "$work/repo" rev-parse :owned.bin) == "$blob" ]]
"${user[@]}" git -C "$work/repo" cat-file blob "$blob" | cmp "$work/files" -
printf 'removed=true checkedPaths=%d repositoryPreserved=true\n' "${#files[@]}"
