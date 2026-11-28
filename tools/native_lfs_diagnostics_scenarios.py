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
