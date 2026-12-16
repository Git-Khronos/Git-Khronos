#!/usr/bin/env bash
# Build one local or Jammy Linux artifact without overlapping writes to workspace outputs.
set -euo pipefail

# Parse the complete wrapper before executing a long-lived build.
main() {
  flavor="${1:-}"
  checksum="${2:-}"
  tauri_config="${3:-}"
  case "$flavor" in
    local) bundle=deb; extra_config=() ;;
    ubuntu-jammy) bundle=deb; extra_config=(--config packaging/linux/ubuntu-jammy.conf.json) ;;
    ubuntu-jammy-appimage)
      bundle=appimage
      extra_config=(--config packaging/linux/ubuntu-jammy.conf.json --config packaging/linux/appimage-notices.conf.json)
      ;;
    *) printf 'Expected local, ubuntu-jammy, or ubuntu-jammy-appimage package flavor.\n' >&2; exit 2 ;;
  esac
  [[ -n "$checksum" && -n "$tauri_config" ]] || { printf 'Missing package checksum or Tauri configuration.\n' >&2; exit 2; }
  if [[ "$bundle" == appimage ]] && ! command -v file >/dev/null; then
    printf 'Git Khronos: the file command is required by the AppImage packager. Install the Ubuntu file package before rebuilding.\n' >&2
    exit 1
  fi
  command -v flock >/dev/null || { printf 'Git Khronos: flock (util-linux) is required to build a Linux package.\n' >&2; exit 1; }

  root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
  cd -- "$root"
  # Angular resolves an external dependency tree to paths outside this
  # checkout, which cannot be matched to the reviewed frontend inventory.
  if [[ -L node_modules && "$(realpath -e node_modules 2>/dev/null || true)" != "$(pwd -P)"/* ]]; then
    printf '%s\n' 'Git Khronos: node_modules points outside this checkout or is broken. Use a local dependency tree (pnpm install --frozen-lockfile) before packaging.' >&2
    exit 1
  fi
  script="$root/tools/build-linux-package.sh"
  script_digest="$(sha256sum -- "$script")"
  mkdir -p -- target
  # Renderer and package assets are shared even with different CARGO_TARGET_DIRs.
  # Keep the lock file in place; closing this descriptor releases the lock.
  lock_path="$root/target/.git-khronos-linux-package.lock"
  if ! exec 9>>"$lock_path"; then
    printf 'Git Khronos: cannot open the Linux package lock at %s. Check that target is writable and the lock path is a file.\n' "$lock_path" >&2
    exit 1
  fi
  # Reserve a status outside flock's sysexits range for lock contention.
  conflict_status=200
  flock --exclusive --nonblock --conflict-exit-code "$conflict_status" 9 || {
    status=$?
    if ((status == conflict_status)); then
      printf '%s\n' 'Git Khronos: another Linux package build holds this workspace lock. Wait for the running build or install to finish, then rerun the task. Do not delete the lock file.' >&2
    else
      printf 'Git Khronos: could not acquire the Linux package lock at %s (flock exit %d). Check filesystem locking support.\n' "$lock_path" "$status" >&2
    fi
    exit "$status"
  }

  node tools/finish-linux-package-cache.mjs --preflight

  # Run under the same workspace lock, on both success and ordinary failure.
  # Retain the package and its evidence, not the isolated job's Rust objects.
  trap 'status=$?; trap - EXIT; NODE_DISABLE_COMPILE_CACHE=1 node tools/finish-linux-package-cache.mjs || { ((status != 0)) || status=1; }; exit "$status"' EXIT

  node tools/check-linux-package-watcher.mjs apps/desktop/src-tauri/Cargo.toml
  if [[ "$bundle" == appimage ]]; then
    command -v unsquashfs >/dev/null || {
      printf 'Git Khronos: AppImage notice verification requires unsquashfs (squashfs-tools).\n' >&2
      exit 1
    }
    # Pass a single JSON argument to Tauri. Keep the plan digest for the
    # post-build recheck without reading configuration back from the staging tree.
    notice_plan="$(node tools/qualify-appimage-notices.mjs plan)"
    notice_digest="${notice_plan%% *}"
    [[ "$notice_digest" =~ ^[0-9a-f]{64}$ && "$notice_plan" == *" {"* ]] || exit 1
    extra_config+=(--config "${notice_plan#* }")
  fi
  unset GIT_KHRONOS_BACKEND_INPUT_ID
  if [[ "$flavor" == local ]]; then
    core_checksum="$(task --silent package:git-core:source-checksum)"
    backend_checksum="$(task --silent package:backend:source-checksum)"
    [[ "$core_checksum" =~ ^[0-9a-f]+$ && "$backend_checksum" =~ ^[0-9a-f]+$ ]] || { printf 'Missing native source checksum.\n' >&2; exit 1; }
    export GIT_KHRONOS_CORE_INPUT_ID="$core_checksum"
    export GIT_KHRONOS_BACKEND_INPUT_ID="$core_checksum:$backend_checksum"
  fi
  if [[ "$bundle" == deb ]]; then
    reuse="$(node tools/package-build-receipt.mjs begin "$checksum")"
  fi
  if [[ "$flavor" == local ]]; then
    if [[ "$reuse" != reuse-backend ]]; then
      cargo clean --release -p git-khronos-desktop --locked
    fi
  else
    cargo clean --release --workspace --locked
  fi
  export TMPDIR="${TMPDIR:-$PWD/target/package-tmp}"
  mkdir -p -- "$TMPDIR"
  if [[ "$bundle" == deb ]]; then
    build_input_id="$(node tools/package-build-receipt.mjs build-id "$checksum" "$flavor")"
    export GIT_KHRONOS_BUILD_INPUT_ID="$build_input_id"
  else
    # AppImage currently has no task source digest. Do not publish a misleading
    # constant ID or carry an inherited ID from a different build.
    unset GIT_KHRONOS_BUILD_INPUT_ID
  fi
  # Packed relative relocations require glibc >= 2.36. Only the local amd64
  # package (floor 2.39) uses this path; preserve custom compiler settings.
  runner=()
  if [[ "$flavor" == local && -z "${RUSTC+x}${RUSTFLAGS+x}${CARGO_ENCODED_RUSTFLAGS+x}" &&
        -z "${CARGO_BUILD_TARGET+x}${CARGO_BUILD_RUSTFLAGS+x}" &&
        -z "${CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER+x}${CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUSTFLAGS+x}" ]] &&
     ! compgen -e CARGO_PROFILE_RELEASE_ >/dev/null &&
     [[ "$(rustc -vV)" == *$'\nhost: x86_64-unknown-linux-gnu\n'* ]]; then
    export GIT_KHRONOS_LTO_CACHE
    GIT_KHRONOS_LTO_CACHE="$(realpath -m -- "${CARGO_TARGET_DIR:-target}/release/incremental/launcher-thinlto")"
    runner=(--runner "$root/tools/cargo-local-deb.sh")
  fi
  if [[ "$flavor" != local && -n "${GIT_KHRONOS_LINK_EVIDENCE:-}" ]]; then
    runner=(--runner "$root/tools/cargo-jammy-evidence.sh")
  fi
  pnpm exec tauri build --bundles "$bundle" --config "$tauri_config" "${extra_config[@]}" "${runner[@]}"
  # The commands for this invocation were parsed before the build started.
  # Refuse to qualify outputs if this wrapper changed during the build.
  if ! printf '%s\n' "$script_digest" | sha256sum --check --status; then
    printf '%s\n' 'Git Khronos: the Linux packaging script changed during the build. No completed package receipt was written; rerun after the checkout is stable.' >&2
    exit 1
  fi
  # Collect before this job prunes the rlibs and dep-info. The report
  # includes host paths and must stay outside the release assets.
  if [[ "$flavor" != local && -n "${GIT_KHRONOS_LINK_EVIDENCE:-}" ]]; then
    evidence="$GIT_KHRONOS_LINK_EVIDENCE"
    node tools/report-thin-link.mjs "$root" "${CARGO_TARGET_DIR:-target}/release/git-khronos" \
      "$evidence/artifacts.jsonl" "$evidence/final.map" > "$evidence/report.json"
    # Replay only the current builder's trusted LLD inputs. Never run
    # the replay in download, signing or publication jobs.
    python3 -I tools/report-launcher-lines.py "$evidence" > "$evidence/launcher-lines.json"
  fi
  if [[ "$bundle" == deb ]]; then
    tools/manage-linux-package.sh name "$flavor"
    if [[ "$flavor" == ubuntu-jammy ]]; then
      package_file="$(tools/manage-linux-package.sh print-package)"
      node tools/check-linux-abi.mjs "$package_file"
    fi
    node tools/package-build-receipt.mjs complete "$checksum"
  else
    node tools/qualify-appimage-notices.mjs verify "$notice_digest" "${CARGO_TARGET_DIR:-target}/release/bundle/appimage"
  fi
}

# Exit in the same parsed command list instead of rereading the script at EOF.
main "$@"; exit "$?"
