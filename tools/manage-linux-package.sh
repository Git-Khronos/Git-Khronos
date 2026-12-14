#!/usr/bin/env bash
set -euo pipefail

readonly package_name="git-khronos"
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
readonly script_dir
repository_root="$(cd -- "${script_dir}/.." && pwd)"
readonly repository_root
case "${CARGO_TARGET_DIR:-}" in
  '') cargo_target_directory="${repository_root}/target" ;;
  /*) cargo_target_directory="$CARGO_TARGET_DIR" ;;
  *) cargo_target_directory="${PWD}/${CARGO_TARGET_DIR}" ;;
esac
readonly cargo_target_directory
readonly package_directory="${cargo_target_directory}/release/bundle/deb"

cleanup_directory=""

cleanup_temporary_directory() {
  [[ -n "$cleanup_directory" ]] || return 0
  local directory="$cleanup_directory"
  cleanup_directory=""
  rm -rf -- "$directory"
}

fail() {
  printf 'Git Khronos: %s\n' "$1" >&2
  exit 1
}

require_package_tools() {
  [[ "$(uname -s)" == "Linux" ]] || fail "system package installation is currently supported on Linux only."
  command -v dpkg-deb >/dev/null 2>&1 || fail "dpkg-deb was not found. Install the Debian package tools and try again."
  # dpkg-deb also extracts control metadata when reading fields. Keep that
  # temporary work beside the build outputs unless the caller chose TMPDIR.
  if [[ -z "${TMPDIR:-}" ]]; then
    TMPDIR="${repository_root}/target/package-tmp"
    mkdir -p -- "$TMPDIR"
    export TMPDIR
  fi
}

require_apt() {
  command -v apt-get >/dev/null 2>&1 || fail "apt-get was not found. Installation currently supports Debian and Ubuntu systems."
}

run_as_root() {
  if (( EUID == 0 )); then
    "$@"
  elif command -v sudo >/dev/null 2>&1; then
    sudo -- "$@"
  else
    fail "administrator access is required, but sudo was not found. Run this task as root or install sudo."
  fi
}

latest_package() {
  local candidate selected=""
  shopt -s nullglob
  local candidates=("${package_directory}"/*.deb)
  shopt -u nullglob

  for candidate in "${candidates[@]}"; do
    if [[ "$(dpkg-deb --field "$candidate" Package 2>/dev/null)" == "$package_name" ]] \
      && { [[ -z "$selected" ]] || [[ "$candidate" -nt "$selected" ]]; }; then
      selected="$candidate"
    fi
  done

  [[ -n "$selected" ]] || fail "no ${package_name} Debian package was found in ${package_directory}. Run 'task package:deb' first."
  printf '%s\n' "$selected"
}

package_field() {
  dpkg-deb --field "$1" "$2" 2>/dev/null
}

# The bundler names the desktop entry after the product name ("Git Khronos.desktop"),
# but WSLg matches a window to its entry by the file stem, and the window's app id is
# the binary name. Repack the package so the stem equals the app id.
rename_desktop_entry() {
  local package_file="$1" flavor="$2" work legacy modern
  work="$(mktemp -d -t git-khronos-repack.XXXXXX)"
  legacy="usr/share/applications/Git Khronos.desktop"
  modern="usr/share/applications/git-khronos.desktop"
  dpkg-deb --raw-extract "$package_file" "$work/root"
  if [[ -f "$work/root/$legacy" ]]; then
    mv -- "$work/root/$legacy" "$work/root/$modern"
    local sums="$work/root/DEBIAN/md5sums"
    if [[ -f "$sums" ]]; then
      local sum
      sum="$(md5sum "$work/root/$modern" | cut -d' ' -f1)"
      grep -v -F "  $legacy" "$sums" > "$sums.new" || true
      printf '%s  %s\n' "$sum" "$modern" >> "$sums.new"
      mv -- "$sums.new" "$sums"
    fi
    local -a compression=()
    # On Ubuntu the local payload packs faster and smaller with XZ-4 than
    # with the distro's high-effort Zstd default. Keep release and user settings.
    if [[ -n "${DPKG_DEB_COMPRESSOR_TYPE+x}${DPKG_DEB_COMPRESSOR_LEVEL+x}" ]]; then
      # Jammy's dpkg-deb supports the flags but not the compressor environment variables.
      [[ -z "${DPKG_DEB_COMPRESSOR_TYPE:-}" ]] || compression+=("-Z$DPKG_DEB_COMPRESSOR_TYPE")
      [[ -z "${DPKG_DEB_COMPRESSOR_LEVEL:-}" ]] || compression+=("-z$DPKG_DEB_COMPRESSOR_LEVEL")
    elif [[ "$flavor" == local ]] &&
       command -v dpkg-vendor >/dev/null && dpkg-vendor --derives-from Ubuntu; then
      compression=(-Zxz -z4)
    fi
    dpkg-deb --root-owner-group "${compression[@]}" --build "$work/root" "$work/out.deb" >/dev/null
    mv -- "$work/out.deb" "$package_file"
  fi
  rm -rf -- "$work"
}

name_package() {
  local package_file destination
  package_file="$(latest_package)"
  rename_desktop_entry "$package_file" "${1:-}"
  destination="${package_directory}/Git-Khronos_$(package_field "$package_file" Version)_$(package_field "$package_file" Architecture).deb"
  if [[ "$package_file" != "$destination" ]]; then
    mv -- "$package_file" "$destination"
  fi
  printf '%s\n' "$destination"
}

require_package_field() {
  local package_file="$1" field="$2" expected="$3" actual
  actual="$(package_field "$package_file" "$field")"
  [[ "$actual" == "$expected" ]] || fail "package field ${field} is '${actual}', expected '${expected}'."
}

require_desktop_field() {
  local desktop_file="$1" expected_key="$2" expected_value="$3" key value
  while IFS='=' read -r key value; do
    if [[ "$key" == "$expected_key" ]]; then
      [[ "$value" == "$expected_value" ]] \
        || fail "desktop entry ${expected_key} is '${value}', expected '${expected_value}'."
      return
    fi
  done < "$desktop_file"
  fail "desktop entry is missing ${expected_key}."
}

verify_package() {
  local package_file="${1:-}" extracted depends temporary_directory
  [[ -n "$package_file" ]] || package_file="$(latest_package)"
  [[ -f "$package_file" ]] || fail "package does not exist: ${package_file}"

  require_package_field "$package_file" Package "$package_name"
  require_package_field "$package_file" Conflicts "git-khronos-desktop"
  require_package_field "$package_file" Replaces "git-khronos-desktop"
  require_package_field "$package_file" Section "vcs"
  [[ -n "$(package_field "$package_file" Version)" ]] || fail "package version is empty."
  [[ -n "$(package_field "$package_file" Architecture)" ]] || fail "package architecture is empty."
  depends="$(package_field "$package_file" Depends)"
  [[ "$depends" == *"git (>= 1:2.39)"* ]] || fail "package does not require Git 2.39 or newer."
  local libc_floor="" clause
  local -a clauses=()
  IFS=',' read -ra clauses <<< "$depends"
  for clause in "${clauses[@]}"; do
    if [[ "$clause" =~ ^[[:space:]]*libc6[[:space:]]+\(\>=[[:space:]]+([0-9]+(\.[0-9]+)+)\)[[:space:]]*$ ]]; then
      if [[ -z "$libc_floor" ]] || dpkg --compare-versions "${BASH_REMATCH[1]}" gt "$libc_floor"; then
        libc_floor="${BASH_REMATCH[1]}"
      fi
    fi
  done
  [[ -n "$libc_floor" ]] && dpkg --compare-versions "$libc_floor" ge 2.35 \
    || fail "package does not require glibc 2.35 or newer."
  [[ "$depends" == *"libwebkit2gtk-4.1-0"* ]] || fail "package does not declare the WebKitGTK runtime."
  [[ "$depends" == *"libgtk-3-0"* ]] || fail "package does not declare the GTK runtime."

  temporary_directory="$(mktemp -d -t git-khronos-package.XXXXXX)"
  cleanup_directory="$temporary_directory"
  trap cleanup_temporary_directory EXIT
  dpkg-deb --extract "$package_file" "$temporary_directory"
  extracted="${temporary_directory}/usr"

  [[ -s "${extracted}/bin/git-khronos" && -x "${extracted}/bin/git-khronos" ]] || fail "package executable is missing or is not executable."
  local release_executable="${cargo_target_directory}/release/git-khronos"
  [[ -s "$release_executable" && -x "$release_executable" ]] \
    || fail "the current release executable is missing; rebuild with 'task package:deb'."
  # Tauri temporarily patches its one bundle-kind marker when making the Deb,
  # then restores the release executable. Allow only that observed transformation.
  node --input-type=module - "$release_executable" "${extracted}/bin/git-khronos" <<'NODE' \
    || fail "the packaged executable differs from the current release output; rebuild with 'task package:deb'."
import { readFileSync } from 'node:fs';
const [releasePath, bundledPath] = process.argv.slice(2);
const release = readFileSync(releasePath), bundled = readFileSync(bundledPath);
if (release.equals(bundled)) process.exit(0);
const marker = Buffer.from('__TAURI_BUNDLE_TYPE_VAR_UNK');
const offset = release.indexOf(marker);
if (offset < 0 || release.indexOf(marker, offset + 1) !== -1) process.exit(1);
const expected = Buffer.from(release);
Buffer.from('__TAURI_BUNDLE_TYPE_VAR_DEB').copy(expected, offset);
process.exit(expected.equals(bundled) ? 0 : 1);
NODE
  [[ ! -e "${extracted}/bin/git-khronos-desktop" ]] || fail "package contains the obsolete git-khronos-desktop executable."
  [[ ! -e "${extracted}/bin/export-ipc" ]] || fail "package contains the development-only export-ipc executable."
  local required_file
  for required_file in \
    "share/applications/git-khronos.desktop" \
    "share/icons/hicolor/32x32/apps/git-khronos.png" \
    "share/icons/hicolor/128x128/apps/git-khronos.png" \
    "share/icons/hicolor/256x256@2/apps/git-khronos.png" \
    "share/doc/git-khronos/copyright" \
    "share/doc/git-khronos/THIRD_PARTY_NOTICES.md" \
    "share/doc/git-khronos/rust-dependency-notices.json.gz" \
    "share/doc/git-khronos/frontend-dependency-notices.txt.gz" \
    "share/doc/git-khronos/changelog.gz" \
    "share/man/man1/git-khronos.1.gz"; do
    [[ -s "${extracted}/${required_file}" ]] || fail "package payload is missing /usr/${required_file}."
  done

  local desktop_file="${extracted}/share/applications/git-khronos.desktop"
  require_desktop_field "$desktop_file" Type "Application"
  require_desktop_field "$desktop_file" Name "Git Khronos"
  require_desktop_field "$desktop_file" Exec "git-khronos %U"
  require_desktop_field "$desktop_file" MimeType "x-scheme-handler/git-khronos;"
  require_desktop_field "$desktop_file" Icon "git-khronos"
  require_desktop_field "$desktop_file" StartupWMClass "git-khronos"
  gzip --test "${extracted}/share/doc/git-khronos/changelog.gz"
  gzip --test "${extracted}/share/man/man1/git-khronos.1.gz"
  local copyright="$extracted/share/doc/git-khronos/copyright"
  [[ -f "$copyright" && ! -L "$copyright" ]] \
    && cmp -s -- "$repository_root/packaging/debian/copyright" "$copyright" \
    || fail "packaged Debian copyright differs from the checkout; rebuild with 'task package:deb'."
  local project_notices="share/doc/git-khronos/THIRD_PARTY_NOTICES.md"
  [[ -f "${extracted}/${project_notices}" && ! -L "${extracted}/${project_notices}" ]] \
    && cmp -s -- "${repository_root}/THIRD_PARTY_NOTICES.md" "${extracted}/${project_notices}" \
    || fail "packaged third-party notices differ from the checkout; rebuild with 'task package:deb'."
  local notice_payload="share/doc/git-khronos/rust-dependency-notices.json.gz"
  local expected_notices="${repository_root}/target/package-assets/rust-dependency-notices.json.gz"
  gzip --test "${extracted}/${notice_payload}"
  [[ -s "$expected_notices" ]] || fail "generated Rust notices are missing; rebuild with 'task package:deb'."
  cmp -s -- "$expected_notices" "${extracted}/${notice_payload}" \
    || fail "packaged Rust notices differ from the generated catalog; rebuild with 'task package:deb'."
  notice_payload="share/doc/git-khronos/frontend-dependency-notices.txt.gz"
  expected_notices="${repository_root}/target/package-assets/frontend-dependency-notices.txt.gz"
  gzip --test "${extracted}/${notice_payload}"
  [[ -s "$expected_notices" ]] || fail "generated frontend notices are missing; rebuild with 'task package:deb'."
  cmp -s -- "$expected_notices" "${extracted}/${notice_payload}" \
    || fail "packaged frontend notices differ from the generated notices; rebuild with 'task package:deb'."

  trap - EXIT
  cleanup_temporary_directory
  printf 'Verified Debian package:\n  %s\n' "$package_file"
}

print_package() {
  local package_file
  package_file="$(latest_package)"
  # Task's build cache must reject broken payloads, not just unreadable headers.
  verify_package "$package_file" >/dev/null
  printf '%s\n' "$package_file"
}

installed_status() {
  local package_file="${1:-}"
  [[ -n "$package_file" ]] || package_file="$(latest_package)"
  node "${script_dir}/check-installed-deb.mjs" "$package_file"
}

install_package() {
  local mode="$1" package_file legacy_status staged_package guard
  if [[ "$mode" == simulate && -n "${2:-}" ]]; then
    package_file="$(realpath -e -- "$2")" || fail "the selected Debian package does not exist."
    [[ -f "$package_file" && "$package_file" == *.deb ]] || fail "select a regular .deb archive."
    [[ "$(dpkg-deb --field "$package_file" Package)" == "$package_name" ]] \
      || fail "the selected archive is not a Git Khronos Debian package."
    printf 'Previewing the selected archive (not verifying release provenance):\n  %s\n' "$package_file"
  else
    package_file="$(latest_package)"
    if [[ "$mode" == simulate ]]; then verify_package "$package_file"; fi
  fi
  require_apt
  if [[ "$mode" == simulate ]]; then
    printf 'APT dry run only; no system packages will change.\n'
  else
    # APT reads local archives as _apt. Don't widen access to the checkout
    # or disable the sandbox. Make only this copy readable, and verify the
    # actual bytes APT and the post-install check will use.
    cleanup_directory="$(mktemp -d /tmp/git-khronos-apt.XXXXXX)"
    trap cleanup_temporary_directory EXIT
    staged_package="${cleanup_directory}/${package_file##*/}"
    install -m 0644 -- "$package_file" "$staged_package"
    (verify_package "$staged_package" >/dev/null)
    chmod 0711 -- "$cleanup_directory"
    printf 'Verified Debian package:\n  %s\n' "$package_file"
    printf 'Installing %s system-wide from:\n  %s\n' "$package_name" "$package_file"
  fi
  legacy_status="$(dpkg-query --show --showformat='${db:Status-Status}' git-khronos-desktop 2>/dev/null || true)"
  case "$legacy_status" in
    installed|unpacked|half-installed|half-configured|triggers-awaited|triggers-pending)
      [[ -x "${script_dir}/guard-linux-package-transition.sh" ]] \
        || fail "the legacy replacement guard is missing or is not executable."
      if [[ "$mode" == simulate ]]; then
        printf 'Previewing legacy replacement. The actual install separately guards package removals.\n'
        apt-get install --simulate --reinstall -o 'APT::Get::Assume-Yes=false' "$package_file"
        return
      fi
      # A unique space-free hook path does not change existing APT hooks.
      guard="${cleanup_directory}/check"
      ln -s -- "${script_dir}/guard-linux-package-transition.sh" "$guard"
      printf 'Replacing the legacy git-khronos-desktop package. Review APT\047s transaction before confirming.\n'
      run_as_root apt-get install --reinstall \
        -o "DPkg::Pre-Install-Pkgs::=${guard}" \
        -o "DPkg::Tools::Options::${guard}::Version=2" \
        -o "DPkg::Tools::Options::${guard}::InfoFD=0" \
        -o "APT::Get::Assume-Yes=false" \
        "$staged_package"
      ;;
    *)
      if [[ "$mode" == simulate ]]; then
        apt-get install --simulate --reinstall --no-remove "$package_file"
        return
      fi
      run_as_root apt-get install --reinstall --no-remove "$staged_package"
      ;;
  esac
  installed_status "$staged_package"
  cleanup_temporary_directory
  trap - EXIT
  printf '\nStart Git Khronos from the application menu or run git-khronos. Restart any running instance to use this build.\n'
}

uninstall_package() {
  require_apt
  local package_status
  package_status="$(dpkg-query --show --showformat='${db:Status-Status}' "$package_name" 2>/dev/null || true)"
  # Interrupted installation still owns package files. Let APT remove them
  # normally, without forcing removal or purging retained configuration.
  case "$package_status" in
    installed|unpacked|half-installed|half-configured|triggers-awaited|triggers-pending) ;;
    *)
      printf 'Git Khronos is not installed as a Debian package.\n'
      return
      ;;
  esac
  printf 'Removing the system-wide Git Khronos package. Repository data and user preferences are not removed.\n'
  run_as_root apt-get remove "$package_name"
}

require_package_tools
case "${1:-}" in
  name) name_package "${2:-}" ;;
  verify) verify_package ;;
  install) [[ $# -eq 1 ]] || fail "usage: $0 install (no archive argument)"; install_package apply ;;
  simulate-install) [[ $# -le 2 ]] || fail "usage: $0 simulate-install [PACKAGE.deb]"; install_package simulate "${2:-}" ;;
  installed-status) [[ $# -le 2 ]] || fail "usage: $0 installed-status [PACKAGE.deb]"; installed_status "${2:-}" ;;
  uninstall) uninstall_package ;;
  print-package) print_package ;;
  receipt-candidate) latest_package ;;
  *) fail "usage: $0 {name|verify|install|simulate-install|installed-status|uninstall|print-package|receipt-candidate}" ;;
esac
