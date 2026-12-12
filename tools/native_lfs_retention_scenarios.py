"""Owned transport and Git LFS retention fixture."""
from contextlib import contextmanager
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
from threading import Thread
import time


@contextmanager
def verification_server(allow=False):
    attempts = []

    class LfsEndpoint(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_POST(self):
            if self.path != "/objects/batch":
                self.send_error(404)
                return
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 8192:
                self.send_error(400)
                return
            request = json.loads(self.rfile.read(size))
            attempts.append({"operation": request.get("operation"),
                             "objects": [obj["oid"] for obj in request.get("objects", [])]})
            if allow:
                objects = [{**obj, "actions": {"download": {"href": (
                    f"http://127.0.0.1:{self.server.server_port}/owned-content/{obj['oid']}"
                )}}} for obj in request["objects"]]
                body = json.dumps({"transfer": "basic", "objects": objects}).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/vnd.git-lfs+json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            else:
                self.send_error(403, "Owned fixture denies LFS retention verification")

    with ThreadingHTTPServer(("127.0.0.1", 0), LfsEndpoint) as endpoint:
        worker = Thread(target=endpoint.serve_forever, daemon=True)
        worker.start()
        try:
            yield f"http://127.0.0.1:{endpoint.server_port}", attempts
        finally:
            endpoint.shutdown()
            worker.join(timeout=3)


def retention_fixture(fixtures, name, url):
    repository = fixtures.repository(name, commits=1)
    remote = fixtures.root / (name + "-remote.git")
    git = lambda *args: fixtures.git(repository, *args)
    git("init", "--bare", str(remote))
    git("lfs", "install", "--local")
    git("lfs", "track", "*.bin")
    git("add", ".gitattributes")
    git("commit", "-qm", "Configure fixture tracking")
    media = repository / ".git/lfs/objects"
    kept = {}

    def add(label):
        content = (name + " " + label + " LFS payload\n").encode()
        oid = hashlib.sha256(content).hexdigest()
        target = repository / (label + ".bin")
        target.write_bytes(content)
        git("add", target.name)
        git("commit", "-qm", "Add " + label)
        cache = media / oid[:2] / oid[2:4] / oid
        assert cache.read_bytes() == content
        kept[label] = (oid, cache)
        original = time.time() - 21 * 86400
        os.utime(cache, (original, original))
        return target.name

    historical = add("historical")
    git("rm", "--", historical)
    git("commit", "-qm", "Retire old historical file")
    git("remote", "add", "origin", str(remote))
    # Seed only Git's tracking boundary in an owned bare remote. The stand-in
    # LFS server separately decides whether the object copy can be verified.
    git("push", "--no-verify", "--set-upstream", "origin", "main")
    unpushed = add("unpushed")
    git("rm", "--", unpushed)
    git("commit", "-qm", "Remove local-only file from the tip")
    add("current")
    git("config", "lfs.url", url)
    git("config", "lfs.pruneverifyremotealways", "true")
    git("config", "lfs.pruneoffsetdays", "0")
    git("config", "lfs.fetchrecentrefsdays", "0")
    git("config", "lfs.fetchrecentcommitsdays", "0")
    git("config", "lfs.transfer.maxretries", "0")
    return repository, kept


def check_cache(objects, expected):
    for label, (oid, cache) in objects.items():
        if label not in expected:
            assert not cache.exists(), label
        else:
            assert hashlib.sha256(cache.read_bytes()).hexdigest() == oid, label


def assert_remote_scope(objects, requests):
    assert requests and all(request["operation"] == "download" for request in requests), requests
    requested = {oid for request in requests for oid in request["objects"]}
    assert requested == {objects["historical"][0]}, requests


def lfs_retention_verification(driver, fixtures, report):
    from native_acceptance import open_ui
    from native_worktree_scenarios import checkout_footprint

    for allow in (False, True):
        with verification_server(allow) as (url, requests):
            name = "retention-verify-" + ("allowed" if allow else "denied")
            repo, objects = retention_fixture(fixtures, name, url)
            open_ui(driver, repo)
            baseline = checkout_footprint(fixtures, repo, ("current.bin",))
            option = 'button[aria-label="Git LFS options"]'
            dialog = 'gk-lfs-prune-dialog [role=alertdialog]'
            clean = 'div[gkToolbarOptions] button[role=menuitem].danger-item'

            if driver.owned_display:
                driver.click_scrolled_text(option, wait_for_ready=True)
                driver.click_scrolled_text(clean, wait_for_ready=True)
                activate = lambda selector, text: driver.click_scrolled_text(selector, text, wait_for_ready=True)
            else:
                driver.activate_visible_by_key(option)
                driver.activate_visible_by_key(clean)
                activate = driver.activate_visible_by_key
            driver.wait("return document.querySelector(" + json.dumps(dialog) + ")?.textContent.includes('Nothing to remove.')")
            assert requests == []
            check_cache(objects, objects.keys())
            assert checkout_footprint(fixtures, repo, ("current.bin",)) == baseline

            activate(dialog + " summary", "Advanced: Git LFS retention prune")
            activate(dialog + " button", "Run git lfs prune")
            if allow:
                driver.wait("return document.body.textContent.includes('Old Git LFS objects pruned')")
            else:
                driver.wait("return [...document.querySelectorAll('[role=alert]')].some("
                            "node => node.textContent.includes('could not verify the objects on the remote')"
                            " && node.textContent.includes('No local LFS objects were removed.'))")
            assert_remote_scope(objects, requests)
            check_cache(objects, {"unpushed", "current"} if allow else objects.keys())
            assert checkout_footprint(fixtures, repo, ("current.bin",)) == baseline
            report["scenarios"].append(
                "native-lfs-retention-verified-history-only-removed-unpushed-and-current-kept" if allow else
                "native-lfs-retention-unavailable-verification-reports-reason-and-preserves-all")
    return repo
