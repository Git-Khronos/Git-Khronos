#!/usr/bin/env bash
# Use an owned test CA in a loopback-only namespace. Never send to a real server.
set -euo pipefail
[[ $# == 4 ]] || { echo 'Usage: test-packaged-smtp.sh <archive> <sha256> <evidence-dir> <git-send-email>' >&2; exit 2; }
archive=$(realpath -e -- "$1")
checksum=$2
[[ "$checksum" =~ ^[0-9a-fA-F]{64}$ ]] || { echo 'Expected a 64-digit SHA-256 checksum.' >&2; exit 2; }
evidence=$(realpath -e -- "$3")
git_email=$(realpath -e -- "$4")
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
[[ -f "$archive" ]] || { echo 'Expected a regular Debian archive file.' >&2; exit 2; }
[[ -d "$evidence" && -w "$evidence" ]] || { echo 'Expected a writable evidence directory.' >&2; exit 2; }
[[ -f "$git_email" && -x "$git_email" && "${git_email##*/}" == git-send-email ]] || {
  echo 'Expected a regular executable named git-send-email.' >&2; exit 2;
}
[[ "$evidence" == "$root/target/local-review/"* ]] || { echo 'Use an owned evidence directory under target/local-review.' >&2; exit 2; }
fixture=$(mktemp -d "$evidence/smtp-fixture.XXXXXX")
cleanup_fixture_keys() {
  for private_file in "$fixture/ca.key" "$fixture/server.key"; do
    [[ ! -f "$private_file" ]] || unlink -- "$private_file"
  done
}
trap cleanup_fixture_keys EXIT
python3 - "$root" "$fixture" <<'PY'
from pathlib import Path
import runpy
import sys
root, destination = map(Path, sys.argv[1:])
sys.path.insert(0, str(root / "tools"))
runpy.run_path(str(root / "tools/check-send-email-smtp.py"))["certificates"](destination)
PY
bwrap --unshare-user --unshare-pid --unshare-net --die-with-parent \
  --ro-bind / / --proc /proc --dev /dev --tmpfs /tmp \
  --ro-bind "$archive" "$archive" --ro-bind "$git_email" "$git_email" \
  --bind "$evidence" "$evidence" --ro-bind "$fixture/ca.pem" /etc/ssl/certs/ca-certificates.crt \
  --chdir "$root" --setenv PATH "$(dirname "$git_email"):$PATH" \
  --setenv GIT_KHRONOS_NATIVE_PROVE_SEND_EMAIL 1 \
  --setenv GIT_KHRONOS_NATIVE_SMTP_FIXTURE "$fixture" \
  python3 tools/native_acceptance.py --suite kernel-submission --headless \
    --package "$archive" --expect-package-sha256 "$checksum" --output "$evidence/native-smtp"
