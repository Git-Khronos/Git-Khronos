#!/usr/bin/env bash
# Keep the existing qualification, offline signing and protected approval gates.
set +x
set -euo pipefail
if (( $# != 2 )); then
  echo 'Usage: task release:sign-and-submit -- TAG QUALIFICATION-RUN-ID' >&2
  exit 2
fi
tools="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
qualified_dir="$(bash "$tools/download-qualified-debian.sh" --directory-only "$@")"
[[ "$qualified_dir" == /* && -f "$qualified_dir/qualified-package.sha256" ]] || {
  echo 'Download did not return a verified release directory.' >&2
  exit 1
}
printf 'Qualified release directory: %s\n' "$qualified_dir"

# Allow resuming after signing, for example if GitHub submission failed.
# The submit command always revalidates the candidate and the public signature.
signature="$qualified_dir/candidate/Git-Khronos_${1#v}_amd64.deb.sig"
if [[ -f "$signature" && ! -L "$signature" ]]; then
  echo 'Existing signature found; checking it during submission.'
else
  bash "$tools/sign-downloaded-release.sh" "$qualified_dir"
fi
bash "$tools/submit-signed-debian-release.sh" "$qualified_dir"
