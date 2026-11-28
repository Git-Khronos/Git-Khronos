"""Exercise git-send-email with an owned local capture command, never SMTP."""
import email
from email import policy
import os
from pathlib import Path
import subprocess
import tempfile

from send_email_fixture_tool import send_email_tool


def main():
    tool = send_email_tool()
    with tempfile.TemporaryDirectory(prefix="gk-send-email-") as directory:
        root = Path(directory)
        capture = root / "capture"
        capture.write_text(
            '#!/bin/sh\nprintf "%s\\n" "$@" >> envelopes\n'
            'cat > message\nif grep -q "Subject:.*refused fixture" message; then exit 67; fi\n'
        )
        capture.chmod(0o700)
        env = {
            "PATH": os.defpath, "HOME": directory, "XDG_CONFIG_HOME": directory,
            "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null",
            "GIT_CEILING_DIRECTORIES": str(root.parent), "LC_ALL": "C",
        }

        def patch(name, subject, recipient="reviewed@example.test"):
            path = root / name
            path.write_text(
                f"From: Demo Author <author@example.test>\nSubject: [PATCH] {subject}\n"
                f"To: {recipient}\nCc: reviewed-cc@example.test\n\nFixture.\n\n"
                "Signed-off-by: Demo Author <author@example.test>\n"
                "Cc: stable@example.test\n---\n a.txt | 1 +\n"
            )
            return path

        def invoke(*patches, dry=False):
            return subprocess.run(
                [str(tool), *(["--dry-run"] if dry else []),
                 "--no-format-patch", "--no-validate", "--confirm=never", "--no-thread",
                 "--suppress-cc=all", "--from=sender@example.test",
                 "--to=reviewed@example.test", "--cc=reviewed-cc@example.test",
                 "--smtp-server=" + str(capture), *map(str, patches)],
                cwd=root, env=env, stdin=subprocess.DEVNULL, capture_output=True,
                text=True, timeout=15, check=False,
            )

        unexpected = invoke(patch("unexpected.patch", "unexpected recipient", "unexpected@example.test"), dry=True)
        assert unexpected.returncode == 0 and "unexpected@example.test" in unexpected.stdout, unexpected
        approved = patch("approved.patch", "approved fixture")
        dry = invoke(approved, dry=True)
        assert dry.returncode == 0 and "Dry-OK" in dry.stdout, dry
        assert not (root / "envelopes").exists(), "Dry-run invoked the capture transport"
        sent = invoke(approved)
        assert sent.returncode == 0, sent
        envelope = ["-i", "reviewed@example.test", "reviewed-cc@example.test"]
        assert (root / "envelopes").read_text().splitlines() == envelope
        message = email.message_from_bytes((root / "message").read_bytes(), policy=policy.default)
        assert message["From"].addresses[0].addr_spec == "sender@example.test"
        assert [item.addr_spec for item in message["To"].addresses] == ["reviewed@example.test"]
        assert [item.addr_spec for item in message["Cc"].addresses] == ["reviewed-cc@example.test"]
        assert message["Subject"] == "[PATCH] approved fixture"
        assert "Cc: stable@example.test" in message.get_body().get_content()
        (root / "envelopes").unlink()
        refused = invoke(approved, patch("refused.patch", "refused fixture"),
                         patch("unsent.patch", "must not be attempted"))
        assert refused.returncode != 0, refused
        assert (root / "envelopes").read_text().splitlines() == envelope * 2
        assert "must not be attempted" not in (root / "message").read_text()
    print("Passed: no dry-run delivery, exact owned envelope, unexpected To detected, partial failure stopped.")


if __name__ == "__main__":
    main()
