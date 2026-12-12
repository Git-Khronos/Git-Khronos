"""A real OpenPGP signer and pinentry-curses on an owned pseudoterminal."""
from contextlib import contextmanager
import fcntl
import json
import os
from pathlib import Path
import pty
import secrets
import select
import shutil
import struct
import subprocess
import termios
import time

from native_worktree_scenarios import checkout_footprint


@contextmanager
def owned_signing_prompt(fixtures):
    # The acceptance harness gives the app and these oracles the same
    # disposable keyring. No real key, agent or terminal is involved.
    home = Path(fixtures.env["GNUPGHOME"])
    if home.parent != fixtures.root or home.is_symlink() or any(home.iterdir()):
        raise RuntimeError("The signing scenario requires a fresh owned keyring")
    pinentry = shutil.which("pinentry-curses")
    if not pinentry:
        raise RuntimeError("Missing pinentry-curses; no signing test was skipped")
    env = fixtures.env.copy()
    for name in ("GPG_TTY", "GPG_AGENT_INFO", "DISPLAY", "WAYLAND_DISPLAY"):
        env.pop(name, None)
    master, slave = pty.openpty()
    try:
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 24, 100, 0, 0))
        settings = termios.tcgetattr(slave)
        (home / "gpg.conf").write_text(f"ttyname {os.ttyname(slave)}\nttytype xterm\n")
        (home / "gpg-agent.conf").write_text(
            f"pinentry-program {pinentry}\ndefault-cache-ttl 0\nmax-cache-ttl 0\n"
        )
        passphrase = secrets.token_hex(16).encode()
        # Loopback is only for generating the owned fixture; both signing
        # attempts below go through the external configured pinentry.
        subprocess.run(
            ["gpg", "--homedir", str(home), "--batch", "--pinentry-mode", "loopback", "--passphrase-fd", "0",
             "--quick-generate-key", "Owned Signer Acceptance <owned-signing@example.test>", "ed25519", "sign", "0"],
            input=passphrase + b"\n", env=env, capture_output=True, check=True, timeout=30,
        )
        subprocess.run(["gpgconf", "--homedir", str(home), "--kill", "gpg-agent"], env=env, check=True, timeout=5)
        keys = subprocess.check_output(
            ["gpg", "--homedir", str(home), "--batch", "--with-colons", "--list-secret-keys"],
            env=env, text=True, timeout=10,
        )
        fingerprint = next(line.split(":")[9] for line in keys.splitlines() if line.startswith("fpr:"))

        def terminal_reply(cancel, while_open):
            output = b""
            deadline = time.monotonic() + 10
            while b"Passphrase:" not in output or b"<Cancel>" not in output:
                remaining = deadline - time.monotonic()
                if remaining <= 0 or not select.select([master], [], [], remaining)[0]:
                    raise TimeoutError("The owned pinentry did not show a passphrase and Cancel control")
                output = (output + os.read(master, 8192))[-32768:]
            while_open()
            # Only retained evidence is which controls were observed, never
            # terminal output or the dummy passphrase. Curses Enter is CR.
            os.write(master, b"\t\t\r" if cancel else passphrase + b"\r")
            return {"passphrasePromptObserved": True, "cancelControlObserved": True, "commitUiBusy": True}

        def reset_pty():
            if termios.tcgetattr(slave) != settings:
                raise RuntimeError("pinentry did not return the owned PTY to its initial settings")
            termios.tcflush(slave, termios.TCIOFLUSH)

        yield fingerprint, terminal_reply, reset_pty
    finally:
        try:
            subprocess.run(
                ["gpgconf", "--homedir", str(home), "--kill", "gpg-agent"],
                env=env, check=True, timeout=5,
            )
        finally:
            os.close(slave)
            os.close(master)


def signed_commit_prompt_cancellation(driver, fixtures, report):
    from native_acceptance import open_ui, seed_commit_draft

    repository = fixtures.repository("owned-signed-commit-cancel", commits=2)
    staged = repository / "signed-payload.txt"
    staged.write_text("Exact staged bytes for the signed retry.\n")
    (repository / "untracked-note.txt").write_text("Remain untracked.\n")
    fixtures.git(repository, "add", "--", staged.name)
    tree = fixtures.git(repository, "write-tree")
    with owned_signing_prompt(fixtures) as (fingerprint, terminal_reply, reset_pty):
        for key, value in (("user.signingkey", fingerprint), ("gpg.format", "openpgp"),
                           ("commit.gpgsign", "false"), ("tag.gpgsign", "false")):
            fixtures.git(repository, "config", "--local", key, value)
        tracked_paths = ("fixture.txt", staged.name, "untracked-note.txt")
        repo_id = open_ui(driver, repository)
        draft = "Retry an owned OpenPGP signature explicitly"
        seed_commit_draft(driver, repository, draft)
        submit = '.commit-form button[type="submit"]'
        editor = '.commit-form #commit-summary'
        sign = '.commit-form input[name="signCommit"]'
        driver.click_visible(sign)
        driver.wait(f"return document.querySelector({sign!r})?.checked")
        before = checkout_footprint(fixtures, repository, tracked_paths)

        def wait_busy():
            driver.wait(f"return document.querySelector({submit!r})?.disabled === true")

        driver.activate_visible_by_key(submit)
        cancel = terminal_reply(cancel=True, while_open=wait_busy)
        driver.wait(f"""return !document.querySelector({submit!r})?.disabled
            && /sign|cancel/i.test(document.querySelector('gk-error-toast')?.textContent ?? '')""")
        reset_pty()
        after = checkout_footprint(fixtures, repository, tracked_paths)
        assert before == after, "Signer cancellation changed the checkout, refs or index"
        assert driver.script(f"""return document.querySelector({editor!r})?.value === {json.dumps(draft)}
            && document.querySelector({sign!r})?.checked === true""")
        report["scenarios"].append("native-pinentry-cancel-preserves-signing-draft-index-refs-and-files")

        driver.activate_visible_by_key(submit)
        retry = terminal_reply(cancel=False, while_open=wait_busy)
        driver.wait(f"""return [...document.querySelectorAll('.commit-row')]
            .some(row => row.textContent.includes({json.dumps(draft)}))""")
        reset_pty()
        oid = fixtures.git(repository, "rev-parse", "HEAD")
        assert fixtures.git(repository, "rev-parse", "HEAD^") == before["head"]
        assert fixtures.git(repository, "rev-parse", "HEAD^{tree}") == tree
        fixtures.git(repository, "verify-commit", oid)
        assert fixtures.git(repository, "log", "-1", "--format=%GF", oid) == fingerprint
        final = checkout_footprint(fixtures, repository, tracked_paths)
        assert final["references"] == before["references"].replace(before["head"] + " refs/heads/main", oid + " refs/heads/main")
        assert final["files"] == before["files"] and final["configSha256"] == before["configSha256"]
        assert final["status"] == "?? untracked-note.txt"
        report["signerPromptCancellation"] = {"cancel": cancel, "retry": retry, "before": before,
                                             "afterCancel": after, "afterRetry": final, "verifiedCommit": oid}
        report["scenarios"].append("native-explicit-retry-after-pinentry-cancel-produces-the-reviewed-signed-commit")
    return repository, repo_id
