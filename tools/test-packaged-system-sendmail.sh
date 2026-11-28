#!/usr/bin/env bash
# Exercise the fixed system mail path without installing or invoking a host MTA.
set -euo pipefail
[[ $# == 4 ]] || { echo 'Usage: test-packaged-system-sendmail.sh <archive> <sha256> <evidence-dir> <git-send-email>' >&2; exit 2; }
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
fixture=$(mktemp -d "$evidence/sendmail-fixture.XXXXXX")
capture="$fixture/sendmail"
ledger="$fixture/deliveries.jsonl"
# Embed a JSON-quoted absolute ledger path; the core isolates child environment.
python3 - "$capture" "$ledger" <<'PY'
import json
from pathlib import Path
import sys
capture, ledger = sys.argv[1:]
Path(capture).write_text("""#!/usr/bin/python3
from email import policy
from email.parser import BytesParser
import json
from pathlib import Path
import sys
message = BytesParser(policy=policy.default).parse(sys.stdin.buffer)
with Path(""" + json.dumps(ledger) + """).open("a", encoding="utf-8") as log:
    log.write(json.dumps({
        "args": sys.argv[1:],
        "sender": str(message["From"]),
        "subject": str(message["Subject"]),
        "to": [item.addr_spec for item in message["To"].addresses],
        "cc": [item.addr_spec for item in message["Cc"].addresses],
        "reply": str(message["In-Reply-To"]),
    }) + "\\n")
""")
PY
chmod 700 "$capture"
# The network namespace has no route to an external server. The fixed
# sendmail path exists only in the sandbox and points at the capture above.
bwrap --unshare-user --unshare-pid --unshare-net --die-with-parent \
  --ro-bind / / --proc /proc --dev /dev --tmpfs /tmp --tmpfs /usr/sbin \
  --ro-bind "$archive" "$archive" --ro-bind "$git_email" "$git_email" \
  --bind "$evidence" "$evidence" --ro-bind "$capture" /usr/sbin/sendmail \
  --chdir "$root" --setenv PATH "$(dirname "$git_email"):$PATH" \
  --setenv GIT_KHRONOS_NATIVE_PROVE_SEND_EMAIL 1 \
  --setenv GIT_KHRONOS_NATIVE_SENDMAIL_CAPTURE "$capture" \
  --setenv GIT_KHRONOS_NATIVE_SENDMAIL_LEDGER "$ledger" \
  python3 tools/native_acceptance.py --suite kernel-submission --headless \
    --package "$archive" --expect-package-sha256 "$checksum" --output "$evidence/native"
