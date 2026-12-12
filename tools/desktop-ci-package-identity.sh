#!/usr/bin/env bash
# Bind packaged CI's downloaded archive to the producer's independent job output.
set -euo pipefail

fail() { printf '%s\n' "$1" >&2; exit 1; }

if (( $# < 4 || $# > 5 )); then
  fail "Usage: $0 seal <artifact-dir> <expected-commit> <step-output> | verify <artifact-dir> <expected-commit> <env-file> <producer-sha256>"
fi
mode=$1
artifact=$2
commit=$3
destination=$4
[[ "$destination" = /* ]] || destination=$PWD/$destination
expected=${5:-}
[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || fail 'Expected a full Desktop CI commit SHA.'
# Container jobs can mount the Actions checkout under a different UID.
# Trust only that exact checkout for this one read, not any other Git command.
git_scope=()
if [[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_WORKSPACE:-}" == /* && -d .git && ! -L .git ]]; then
  checkout=$(pwd -P)
  if workspace=$(cd -- "$GITHUB_WORKSPACE" && pwd -P) && [[ "$checkout" == "$workspace" ]]; then
    git_scope=(-c "safe.directory=$checkout")
  fi
fi
actual_commit=$(git "${git_scope[@]}" rev-parse --verify HEAD)
[[ "$actual_commit" == "$commit" ]] || fail 'The checked-out commit does not match the requested Desktop CI commit.'
case "$mode" in
  seal) (( $# == 4 )) || fail 'Sealing does not accept a consumer digest.' ;;
  verify) [[ "$expected" =~ ^[0-9a-f]{64}$ ]] || fail 'Missing or invalid package SHA-256 from the producer job.' ;;
  *) fail 'Expected seal or verify.' ;;
esac
[[ -d "$artifact" && ! -L "$artifact" ]] || fail 'Expected a regular artifact directory.'
artifact=$(cd -- "$artifact" && pwd -P)
[[ "$artifact" != *$'\n'* && "$artifact" != *$'\r'* ]] || fail 'Invalid artifact directory name.'
cd -- "$artifact"
shopt -s nullglob
packages=(*.deb)
(( ${#packages[@]} == 1 )) || fail 'Expected exactly one Debian package in the Desktop CI artifact.'
package=${packages[0]}
[[ "$package" =~ ^Git-Khronos_[a-zA-Z0-9.+~-]+_amd64\.deb$ && -f "$package" && ! -L "$package" ]] ||
  fail 'Unexpected Desktop CI package filename or file type.'
[[ ! -L SHA256SUMS && ! -L SOURCE_COMMIT ]] || fail 'Artifact identity files must not be symbolic links.'
checksum=$(sha256sum -- "$package")
digest=${checksum%% *}

if [[ "$mode" == seal ]]; then
  printf '%s\n' "$checksum" > SHA256SUMS
  printf '%s\n' "$commit" > SOURCE_COMMIT
  printf 'package-sha256=%s\n' "$digest" >> "$destination"
else
  [[ -f SOURCE_COMMIT && -f SHA256SUMS ]] || fail 'Desktop CI artifact is missing its source or checksum receipt.'
  cmp -s -- SOURCE_COMMIT <(printf '%s\n' "$commit") ||
    fail 'The artifact source commit does not match the requested Desktop CI commit.'
  [[ "$digest" == "$expected" ]] || fail 'The package bytes do not match the producer job SHA-256.'
  cmp -s -- SHA256SUMS <(printf '%s\n' "$checksum") ||
    fail 'The artifact checksum manifest does not match the package.'
  printf 'PACKAGE=%s/%s\nPACKAGE_SHA256=%s\n' "$artifact" "$package" "$digest" >> "$destination"
fi
printf 'Desktop CI package identity: %s %s\n' "$commit" "$digest"
