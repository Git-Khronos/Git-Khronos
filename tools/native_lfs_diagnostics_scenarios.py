"""Verify offline Git LFS diagnostics in the packaged renderer and native bridge."""

from pathlib import Path
import shlex
import time
from native_worktree_scenarios import checkout_footprint


def lfs_diagnostics(driver, fixtures, report, *, verify_timeouts=False):
    from native_acceptance import open_ui

    repo = fixtures.repository("offline-lfs-diagnostics", commits=2)
    hydrated_files = ["hydrated.bin", *(f"z-asset-{index:02}.bin" for index in range(51))]
    fixture_files = [("pointer.bin", "1" * 64), ("hydrated.bin", "2" * 64)]
    fixture_files.extend((name, f"{index:064x}") for index, name in enumerate(hydrated_files[1:], 3))
    for filename, oid in fixture_files:
        (repo / filename).write_text(
            f"version https://git-lfs.github.com/spec/v1\noid sha256:{oid}\nsize 7\n",
            encoding="utf-8",
        )
    fixtures.git(repo, "add", "--", *(filename for filename, _ in fixture_files))
    (repo / ".gitattributes").write_text("*.bin filter=lfs diff=lfs merge=lfs -text\n")
    fixtures.git(repo, "add", "--", ".gitattributes")
    fixtures.git(repo, "commit", "-qm", "Record fixture pointers and attributes")
    for filename in hydrated_files:
        (repo / filename).write_bytes(b"payload")
    repo_id = open_ui(driver, repo)

    driver.click_visible('[aria-label="Preferences"]')
    driver.click_visible("#preferences-tab-git")
    driver.click_scrolled_text(".preferences-grid button", "Manage tracking patterns…", wait_for_ready=True)
    dialog = "gk-lfs-tracking-dialog"
    driver.click_scrolled_text(
        f'{dialog} details > summary:not([aria-disabled="true"])',
        "Local LFS object diagnostics", wait_for_ready=True,
    )
    driver.click_scrolled_text(f"{dialog} details[open] button", "Inspect local objects", wait_for_ready=True)
    driver.wait("""
      const result = document.querySelector('.object-result');
      return result?.textContent.includes('53 paths reported')
        && result.textContent.includes('Page 1 of 2')
        && result.querySelectorAll('[aria-label="Local LFS objects"] li').length === 50;
    """)
    driver.click_scrolled_text(f'{dialog} [aria-label="Reported LFS path pages"] button', "Next paths", wait_for_ready=True)
    driver.wait("""
      const result = document.querySelector('.object-result');
      return result?.textContent.includes('Page 2 of 2')
        && result.querySelectorAll('[aria-label="Local LFS objects"] li').length === 3;
    """)
    driver.script("""
      const search = document.querySelector('#lfs-object-search');
      search.value = 'Z-ASSET-00';
      search.dispatchEvent(new Event('input', { bubbles: true }));
    """)
    driver.wait("""
      const rows = [...document.querySelectorAll('[aria-label="Local LFS objects"] li')];
      return rows.length === 1 && rows[0].textContent.includes('z-asset-00.bin');
    """)
    report["scenarios"].append("native-lfs-pages-real-object-list-and-searches-all-paths")
    driver.script("""
      const search = document.querySelector('#lfs-object-search');
      search.value = '';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      const select = document.querySelector('#lfs-object-filter');
      select.value = 'pointer';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    """)
    driver.wait("""
      const rows = [...document.querySelectorAll('[aria-label="Local LFS objects"] li')];
      return rows.length === 1 && rows[0].textContent.includes('pointer.bin')
        && document.querySelector('.object-result').textContent.includes('Showing 1 of 53');
    """)
    report["scenarios"].append("native-lfs-object-scan-filters-real-working-pointers")

    if verify_timeouts:
        lfs_diagnostic_deadlines(driver, fixtures, report, repo, repo_id, dialog)
        return repo, repo_id

    before_attributes = checkout_footprint(fixtures, repo, ("pointer.bin", "hydrated.bin"))
    row_button = f'{dialog} button[aria-label="Inspect attributes for pointer.bin"]'
    driver.click_scrolled_text(row_button, "Inspect attributes", wait_for_ready=True)
    driver.wait("""
      const result = document.querySelector('.attribute-result');
      return result && document.activeElement === result
        && result.querySelector('h3').textContent.includes('pointer.bin')
        && [...result.querySelectorAll('tr')].some(row => row.textContent.includes('filter')
          && [...row.querySelectorAll('td')].every(value => value.textContent.trim() === 'lfs'));
    """)
    driver.click_scrolled_text(f"{dialog} .attribute-result button", "Return to LFS object", wait_for_ready=True)
    driver.wait("""return document.activeElement?.getAttribute('aria-label') === 'Inspect attributes for pointer.bin'
      && document.querySelector('#lfs-object-filter').value === 'pointer'""")
    assert checkout_footprint(fixtures, repo, ("pointer.bin", "hydrated.bin")) == before_attributes
    report["scenarios"].append("native-lfs-object-row-opens-read-only-effective-attributes-and-restores-focus")

    attrs = driver.invoke("lfs_file_attributes", repoId=repo_id, file="pointer.bin")
    assert attrs["attributes"][0]["index"] == "lfs"
    oid = fixtures.git(repo, "rev-parse", ":.gitattributes")
    loose = repo / ".git" / "objects" / oid[:2] / oid[2:]
    loose.unlink()
    remote = fixtures.root / "fake-promisor.git"
    fixtures.git(repo, "init", "--bare", str(remote))
    marker = fixtures.root / "unexpected-promisor-read"
    helper = fixtures.root / "owned-upload-pack"
    helper.write_text(f"#!/bin/sh\nprintf attempted > {shlex.quote(str(marker))}\nexit 1\n")
    helper.chmod(0o700)
    for key, value in [
        ("remote.owned.promisor", "true"), ("remote.owned.url", str(remote)),
        ("remote.owned.uploadpack", str(helper)), ("protocol.file.allow", "always"),
    ]:
        fixtures.git(repo, "config", key, value)
    index_before = (repo / ".git" / "index").read_bytes()
    try:
        driver.invoke("lfs_file_attributes", repoId=repo_id, file="pointer.bin")
    except RuntimeError as fault:
        assert "blob is unavailable locally" in str(fault), str(fault)
    else:
        raise AssertionError("Missing staged attribute blob was treated as an ordinary missing rule")
    assert not marker.exists()
    assert not loose.exists()
    assert (repo / ".git" / "index").read_bytes() == index_before
    report["scenarios"].append("native-lfs-missing-staged-attribute-is-reported-without-fetch-or-index-writes")
    return repo, repo_id


def lfs_diagnostic_deadlines(driver, fixtures, report, repo, repo_id, dialog):
    gate = fixtures.history_gate
    hold, started = gate / "hold", gate / "started"
    before_scan = checkout_footprint(fixtures, repo, ("pointer.bin", "hydrated.bin"))
    (gate / "target").write_text(str(repo))
    (gate / "mode").write_text("--include=")
    hold.touch()
    try:
        driver.click_scrolled_text(f"{dialog} details[open] button", "Inspect local objects", wait_for_ready=True)
        deadline = time.monotonic() + 4
        while not started.is_file() and time.monotonic() < deadline:
            time.sleep(0.05)
        assert started.is_file(), "The app did not reach the owned LFS scan gate"
        pid = int(started.read_text().strip())
        status_started = time.monotonic()
        status = driver.invoke("application_update_status")
        elapsed = time.monotonic() - status_started
        assert "runningVersion" in status and elapsed < 5, f"Independent app status took {elapsed:.2f}s during the held scan"
        assert driver.script("""return ![...document.querySelectorAll('[role="alert"]')]
          .some(alert => alert.textContent.includes('The local LFS object scan exceeded its time limit.'))""")
        report["lfsHeldScanStatusReadSeconds"] = round(elapsed, 3)
        driver.wait("""
          return [...document.querySelectorAll('[role="alert"]')]
            .some(alert => alert.textContent.includes('The local LFS object scan exceeded its time limit.'));
        """, timeout=19)
        assert hold.is_file(), "The held Git process was released instead of being timed out"
        assert not driver.script("return !!document.querySelector('gk-lfs-tracking-dialog .object-result')")
        try:
            state = (Path("/proc") / str(pid) / "stat").read_text().rsplit(")", 1)[1].split()[0]
        except FileNotFoundError:
            state = None
        assert state in (None, "Z", "X"), f"Owned LFS scan helper still running: {state}"
    finally:
        for path in (hold, started, gate / "target", gate / "mode"):
            path.unlink(missing_ok=True)
    driver.click_scrolled_text(f"{dialog} details[open] button", "Inspect local objects", wait_for_ready=True)
    driver.wait("return document.querySelector('.object-result')?.textContent.includes('53 paths reported')")
    assert checkout_footprint(fixtures, repo, ("pointer.bin", "hydrated.bin")) == before_scan
    report["scenarios"].append("native-lfs-held-local-scan-does-not-block-independent-native-status")
    report["scenarios"].append("native-lfs-expired-local-scan-shows-no-partial-list-and-allows-retry")

    for mode, command, request, expected_error in [
        ("check-attr", "lfs_file_attributes", {"file": "pointer.bin"},
         "The local LFS attribute inspection exceeded its time limit."),
        ("track", "lfs_tracking_rules", {},
         "Listing local LFS tracking rules exceeded its time limit."),
    ]:
        (gate / "target").write_text(str(repo))
        (gate / "mode").write_text(mode)
        hold.touch()
        try:
            try:
                driver.invoke(command, repoId=repo_id, **request)
            except RuntimeError as error:
                assert expected_error in str(error), str(error)
            else:
                raise AssertionError(f"The held {command} returned results instead of timing out")
            assert started.is_file() and hold.is_file(), f"The owned {command} helper was not held"
            pid = int(started.read_text().strip())
            try:
                state = (Path("/proc") / str(pid) / "stat").read_text().rsplit(")", 1)[1].split()[0]
            except FileNotFoundError:
                state = None
            assert state in (None, "Z", "X"), f"Owned {command} helper still running: {state}"
        finally:
            for entry in (hold, started, gate / "target", gate / "mode"):
                entry.unlink(missing_ok=True)
        resumed = driver.invoke(command, repoId=repo_id, **request)
        assert resumed["attributes"] if mode == "check-attr" else resumed["patterns"]
        assert checkout_footprint(fixtures, repo, ("pointer.bin", "hydrated.bin")) == before_scan
        report["scenarios"].append(f"native-{command.replace('_', '-')}-timeout-releases-helper-and-allows-retry")


def lfs_file_availability(driver, fixtures, report):
    """Offer one cache-only recovery, with no request before confirmation."""
    import hashlib
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    import json
    from threading import Thread
    import uuid

    from native_acceptance import open_ui

    repo = fixtures.repository("owned-lfs-file-availability", commits=2)
    payload = b"owned package LFS object"
    oid = hashlib.sha256(payload).hexdigest()
    filename = "pointer.bin"
    pointer = f"version https://git-lfs.github.com/spec/v1\noid sha256:{oid}\nsize {len(payload)}\n"
    (repo / filename).write_text(pointer, encoding="utf-8")
    fixtures.git(repo, "add", "--", filename)
    fixtures.git(repo, "commit", "-qm", "Record reviewed LFS pointer")
    (repo / filename).unlink()
    fixtures.git(repo, "config", "lfs.storage", "owned-custom-lfs")
    cache = repo / ".git" / "owned-custom-lfs" / "objects" / oid[:2] / oid[2:4] / oid
    requests = []
    deny = True

    class LfsEndpoint(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            requests.append((self.path, body))
            if deny:
                self.reply(403, b"{}")
            else:
                href = f"http://127.0.0.1:{self.server.server_port}/owned-object"
                self.reply(200, json.dumps({"transfer": "basic", "objects": [
                    {"oid": oid, "size": len(payload), "actions": {"download": {"href": href}}}
                ]}).encode())

        def do_GET(self):
            requests.append((self.path, None))
            self.reply(200, payload)

        def reply(self, status, data):
            self.send_response(status)
            self.send_header("Content-Type", "application/vnd.git-lfs+json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    with ThreadingHTTPServer(("127.0.0.1", 0), LfsEndpoint) as endpoint:
        worker = Thread(target=endpoint.serve_forever, daemon=True)
        worker.start()
        try:
            fixtures.git(repo, "remote", "add", "origin", f"http://127.0.0.1:{endpoint.server_port}/owned.git")
            repo_id = open_ui(driver, repo)
            baseline = checkout_footprint(fixtures, repo, ())
            config_baseline = fixtures.git(repo, "config", "--local", "--null", "--list")
            assert "lfs.repositoryformatversion\n" not in config_baseline

            def check_checkout(*, allow_lfs_version=False):
                actual = checkout_footprint(fixtures, repo, ())
                for key in baseline.keys() - {"configSha256"}:
                    assert actual[key] == baseline[key], (key, baseline[key], actual[key])
                config = fixtures.git(repo, "config", "--local", "--null", "--list")
                if allow_lfs_version:
                    # An uninitialized repository may acquire Git LFS's own
                    # format marker during the explicit Git LFS review or transfer.
                    marker = "lfs.repositoryformatversion\n0\0"
                    assert config.replace(marker, "", 1) == config_baseline, repr(config)
                else:
                    assert actual["configSha256"] == baseline["configSha256"] and config == config_baseline

            driver.click(".wip-nav")
            driver.click_visible('[aria-label="View changes in pointer.bin"]')
            driver.click_scrolled_text(".diff-insight-toggle button", "Content", wait_for_ready=True)
            side = 'gk-file-media article[aria-label="Before content"]'
            def wait_text(text):
                driver.wait("return document.querySelector(" + json.dumps(side) + ")?.textContent.includes("
                            + json.dumps(text) + ")")
            wait_text("Not found in the primary local cache.")
            assert requests == [] and not cache.exists()
            check_checkout()
            report["scenarios"].append("native-lfs-pointer-details-report-missing-cache-without-contacting-owned-endpoint")
            for expected in ("Git LFS reported that the reviewed remote denied access.",
                             "Object downloaded. Reload content"):
                count = len(requests)
                driver.click_scrolled_text(f"{side} button", "Review LFS fetch", wait_for_ready=True)
                wait_text("Working files, index and references stay unchanged.")
                assert len(requests) == count
                check_checkout(allow_lfs_version=True)
                driver.click_scrolled_text(f"{side} button", "Fetch reviewed LFS object", wait_for_ready=True)
                wait_text(expected)
                check_checkout(allow_lfs_version=True)
                assert not (repo / filename).exists()
                deny = False
            assert requests[-1] == ("/owned-object", None)
            for path, body in requests[:-1]:
                assert path == "/owned.git/info/lfs/objects/batch"
                assert body["operation"] == "download"
                assert body["objects"] == [{"oid": oid, "size": len(payload)}]
            assert cache.read_bytes() == payload
            read = driver.invoke("inspect_file_media", repoId=repo_id, operationId=str(uuid.uuid4()),
                                 request=dict(context=dict(kind="workingTree", staged=False),
                                              path=filename, previousPath=None))
            assert read["before"]["lfs"]["availability"] == {"cache": "presentBySize", "tool": "available"}
            report["scenarios"].append("native-lfs-distinguishes-explicit-denial-and-reviews-exact-cache-only-retry")
            gate = fixtures.history_gate
            (gate / "target").write_text(str(repo))
            (gate / "mode").write_text("version")
            (gate / "failure").write_text("1")
            try:
                request_count = len(requests)
                driver.click_scrolled_text("gk-file-media button", "Reload content", wait_for_ready=True)
                wait_text("Not available on PATH")
                wait_text("Found in the primary cache; size matches, hash not verified.")
                assert len(requests) == request_count
                check_checkout(allow_lfs_version=True)
                report["scenarios"].append(
                    "native-lfs-cached-object-still-reported-when-owned-git-shim-refuses-lfs-version"
                )
            finally:
                for name in ("target", "mode", "failure"):
                    (gate / name).unlink()

        finally:
            endpoint.shutdown()
            worker.join()
    return repo, repo_id
