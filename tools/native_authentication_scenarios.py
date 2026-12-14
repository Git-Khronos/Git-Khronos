"""Packaged credential prompt against an owned loopback HTTPS Git fixture."""
import base64
import json
from pathlib import Path
import subprocess
import sys
import time
import uuid

from native_worktree_scenarios import checkout_footprint


def check_fixture_persistence(fixtures, log):
    """Look only in owned, disposable profile files and the native test log."""
    markers = (b"fixture-secret", base64.b64encode(b"user:fixture-secret"))
    paths = [log]
    for name in ("home", "xdg_data_home", "xdg_config_home", "xdg_cache_home"):
        paths.extend((fixtures.root / name).rglob("*"))
    checked = 0
    for path in paths:
        if path.is_symlink() or not path.is_file():
            continue
        with path.open("rb") as stream:
            tail = b""
            while chunk := stream.read(1024 * 1024):
                data = tail + chunk
                if any(marker in data for marker in markers):
                    raise AssertionError("HTTPS fixture value found in test profile or driver log")
                tail = data[-max(map(len, markers)):]
        checked += 1
    assert log.is_file() and checked > 1, "Expected both a profile and a driver log"
    return checked


def https_prompt_fetch(driver, fixtures, report):
    from native_acceptance import open_ui

    repository = fixtures.repository("native-https-client", commits=2)
    upstream = fixtures.repository("native-https-origin", commits=3)
    gate = fixtures.root / "native-https-server"
    gate.mkdir(mode=0o700)
    fixtures.git(upstream, "clone", "--bare", "--", str(upstream), str(gate / "repo.git"))
    expected = fixtures.git(upstream, "rev-parse", "HEAD")
    backend = Path(fixtures.git(repository, "--exec-path")) / "git-http-backend"
    server_script = (Path(__file__).resolve().parent.parent
                     / "apps/desktop/src-tauri/tests/fixtures/https_git_server.py")
    assert backend.is_file() and server_script.is_file(), "The owned HTTPS fixture requires git-http-backend and the fixture script."
    certificate = gate / "certificate.pem"
    subprocess.run(
        ["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
         "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1",
         "-keyout", str(gate / "private-key.pem"), "-out", str(certificate)],
        check=True, timeout=15, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    with subprocess.Popen([sys.executable, str(server_script), str(gate), str(backend)],
                          env=fixtures.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as server:
        try:
            port_file = gate / "https-port"
            deadline = time.monotonic() + 6
            while not port_file.is_file() and server.poll() is None and time.monotonic() < deadline:
                time.sleep(0.05)
            assert port_file.is_file(), "Owned HTTPS fixture did not publish a loopback port."
            port = int(port_file.read_text().strip())
            fixtures.git(repository, "remote", "add", "origin", f"https://127.0.0.1:{port}/repo.git")
            fixtures.git(repository, "config", "http.sslCAInfo", str(certificate))
            fixtures.git(repository, "config", "credential.helper", "")
            # Git owns the temporary in-memory helper, not the application.
            fixtures.git(repository, "config", "--add", "credential.helper", "cache --timeout=90")
            (repository / "fixture.txt").write_text("Owned unstaged work to retain.\n")
            before = checkout_footprint(fixtures, repository, ("fixture.txt",))
            repo_id = open_ui(driver, repository)
            assert driver.invoke("pending_authentication") == []
            fetch = 'button[aria-label="Fetch all remotes"]'
            driver.click_visible(fetch)
            driver.wait("""return document.activeElement?.matches('gk-authentication dialog[open] input[type="text"]')""")
            driver.key("\ue00c")  # Escape cancels the real operation.
            driver.wait("""
              return !document.querySelector('gk-authentication dialog[open]')
                && document.querySelector('button[aria-label="Fetch all remotes"]')?.disabled === false;
            """)
            assert driver.invoke("pending_authentication") == []
            assert checkout_footprint(fixtures, repository, ("fixture.txt",)) == before
            report["scenarios"].append("native-https-fetch-cancel-clears-the-prompt-without-changing-refs")
            driver.click_visible(fetch)
            for kind, value in (("text", "user"), ("password", "fixture-secret")):
                selector = f'gk-authentication dialog[open] input[type="{kind}"]'
                driver.wait("return document.activeElement?.matches(" + json.dumps(selector) + ")")
                # Emulate a credential provider setting the field without an input event.
                driver.script("document.activeElement.value = arguments[0]", value)
                driver.key("\ue007")  # Enter
            driver.wait("return document.querySelector('.activity-status')?.textContent.includes('Fetch complete')")
            driver.wait("return !document.querySelector('gk-authentication dialog[open]')")
            assert driver.invoke("pending_authentication") == []
            assert fixtures.git(repository, "rev-parse", "refs/remotes/origin/main") == expected
            after = checkout_footprint(fixtures, repository, ("fixture.txt",))
            assert all(after[key] == before[key] for key in before if key != "references")
            assert "GET /repo.git/info/refs 200" in (gate / "smart-requests").read_text()
            report["scenarios"].append("native-https-fetch-accepts-keyboard-credentials-and-preserves-checkout")
            (gate / "allow-push").touch()
            driver.invoke("push_repository", repoId=repo_id, operationId=str(uuid.uuid4()),
                          remote="origin", branch="owned-push", expectedHeadOid=before["head"])
            remote = gate / "repo.git"
            assert fixtures.git(remote, "show-ref").splitlines() == [
                expected + " refs/heads/main", before["head"] + " refs/heads/owned-push",
            ]
            assert "POST /repo.git/git-receive-pack 200" in (gate / "smart-requests").read_text()
            pushed = checkout_footprint(fixtures, repository, ("fixture.txt",))
            assert all(pushed[key] == before[key] for key in before if key != "references")
            report["scenarios"].append("native-https-helper-push-publishes-only-selected-branch")

            # A server-side refusal must not be reported as a successful fetch.
            (gate / "reject-https").touch()
            driver.click_visible(fetch)
            driver.wait("return document.querySelector('.error-toast')?.textContent.includes('authentication is required or was rejected')")
            driver.wait("return !document.querySelector('button[aria-label=\"Fetch all remotes\"]').disabled")
            assert driver.invoke("pending_authentication") == []
            assert not driver.script("return document.body.innerText.includes('fixture-secret')")
            assert checkout_footprint(fixtures, repository, ("fixture.txt",)) == pushed
            report["scenarios"].append("native-https-helper-rejection-preserves-checkout")
            return repository, repo_id
        finally:
            if server.poll() is None:
                server.terminate()
                try:
                    server.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait(timeout=4)
            subprocess.run(["git", "credential-cache", "exit"], env=fixtures.env, timeout=5, check=True)
