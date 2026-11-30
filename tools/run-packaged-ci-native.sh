#!/usr/bin/env bash
# Run the packaged Python harness without a JavaScript checkout install.
set -euo pipefail

if (( $# < 3 || $# > 5 )); then
  echo "Usage: $0 <suite> <package.deb> <sha256> [--delegate-file-tools [--ci-full-lane=toolkit-editing|toolkit-workspace|toolkit-operations|reviews]]" >&2
  exit 2
fi
suite=$1
package=$2
checksum=$3
shift 3
if [[ ! "$suite" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ || ! -f "$package" || ! "$checksum" =~ ^[[:xdigit:]]{64}$ ]]; then
  echo 'Expected a native suite, a regular package file and its full SHA-256.' >&2
  exit 2
fi
if (( $# )) && [[ "$suite:$1" != full:--delegate-file-tools ]]; then
  echo 'Only the full suite can delegate file tools.' >&2
  exit 2
fi
if (( $# == 2 )); then
  case "$2" in
    --ci-full-lane=toolkit-editing|--ci-full-lane=toolkit-workspace|--ci-full-lane=toolkit-operations|--ci-full-lane=reviews) ;;
    *) echo 'Expected a supported CI full lane.' >&2; exit 2 ;;
  esac
fi
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
python_override=${GIT_KHRONOS_ACCEPTANCE_PYTHON:-}
if [[ -n "$python_override" && ( "$python_override" != /* || ! -x "$python_override" ) ]]; then
  echo 'GIT_KHRONOS_ACCEPTANCE_PYTHON must be an absolute, executable interpreter path.' >&2
  exit 2
fi
command=("${python_override:-python3}" "$root/tools/native_acceptance.py" --suite "$suite" --headless
  --package "$package" --expect-package-sha256 "$checksum" "$@")
if (( EUID == 0 )); then
  worker=${GIT_KHRONOS_CI_NATIVE_USER:-}
  if [[ ! "$worker" =~ ^[a-z][a-z0-9-]*$ ]] || ! worker_uid=$(id -u -- "$worker") || (( worker_uid == 0 )); then
    echo 'Packaged CI acceptance needs a dedicated unprivileged user in a root-run container.' >&2
    exit 2
  fi
  # Use the worker's HOME and keep the provisioned tool locations.
  exec runuser -u "$worker" -- env PATH="$PATH" "${command[@]}"
fi
exec "${command[@]}"
