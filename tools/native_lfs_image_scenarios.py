"""Validate existing local LFS image bytes without Git/LFS transfer or hydration."""
import base64
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from threading import Thread
import uuid

from native_worktree_scenarios import checkout_footprint


def local_lfs_image_preview(driver, fixtures, report):
    from native_acceptance import open_ui

    image = (Path(__file__).resolve().parents[1] / "crates/git-core/tests/fixtures/media/tiles.png").read_bytes()
    repository = fixtures.repository("owned-local-lfs-images", commits=2)
    paths = ("cached-image", "missing-image", "wrong-hash-image", "oversized-image")
    png_digest = hashlib.sha256(image).hexdigest()
    missing = hashlib.sha256(image + b"other").hexdigest()
    wrong = hashlib.sha256(image[:-1] + bytes([image[-1] ^ 1])).hexdigest()
    giant = "a" * 64
    storage = repository / ".git" / "owned-primary-cache"
    fixtures.git(repository, "config", "lfs.storage", "owned-primary-cache")
    declared = (len(image), len(image) + 5, len(image), 8 * 1024 * 1024 + 1)
    for name, oid, size in zip(paths, (png_digest, missing, wrong, giant), declared):
        (repository / name).write_text(
            f"version https://git-lfs.github.com/spec/v1\noid sha256:{oid}\nsize {size}\n", encoding="utf-8"
        )
    for oid in (png_digest, wrong, giant):
        object_path = storage / "objects" / oid[:2] / oid[2:4] / oid
        object_path.parent.mkdir(parents=True, exist_ok=True)
        if oid == giant:
            with object_path.open("xb") as file:
                file.truncate(declared[-1])
        else:
            object_path.write_bytes(image)
    requests = []

    class Endpoint(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            self.record()

        def do_POST(self):
            self.record()

        def record(self):
            requests.append((self.command, self.path))
            self.send_error(404)

    with ThreadingHTTPServer(("127.0.0.1", 0), Endpoint) as endpoint:
        worker = Thread(target=endpoint.serve_forever, daemon=True)
        worker.start()
        try:
            origin = f"http://127.0.0.1:{endpoint.server_port}"
            fixtures.git(repository, "remote", "add", "origin", origin + "/owned.git")
            fixtures.git(repository, "config", "lfs.url", origin + "/owned-lfs")
            repo_id = open_ui(driver, repository)
            baseline = checkout_footprint(fixtures, repository, paths)
            observed = {}
            for name in paths:
                comparison = driver.invoke("inspect_file_media", repoId=repo_id,
                    operationId=str(uuid.uuid4()), request=dict(
                        context=dict(kind="workingTree", staged=False), path=name, previousPath=None,
                    ))
                observed[name] = comparison["after"]
                assert comparison["after"]["lfs"], comparison
            verified = observed["cached-image"]
            assert verified["state"] == "raster" and verified["lfs"]["sha256"] == png_digest
            assert verified["lfs"]["availability"]["cache"] == "verified"
            assert base64.b64decode(verified["dataUrl"].split(",", 1)[1], validate=True) == image
            for name, state in [("missing-image", "missing"), ("wrong-hash-image", "hashMismatch"),
                                ("oversized-image", "presentBySize")]:
                side = observed[name]
                assert side["state"] == "lfsPointer" and side["dataUrl"] is None, side
                assert side["lfs"]["availability"]["cache"] == state, side
            assert "not opened" in observed["oversized-image"]["message"]
            assert requests == []
            report["scenarios"].append("native-lfs-image-match-proves-bytes-and-refuses-missing-corrupt-and-oversized")
            driver.click(".wip-nav")
            selector = '[aria-label="View changes in cached-image"]'
            driver.click_visible(selector)
            driver.click_scrolled_text(".diff-insight-toggle button", "Content", wait_for_ready=True)
            driver.wait("""const panel = document.querySelector('gk-file-media article[aria-label="After content"]');
              const image = panel?.querySelector('img');
              return image?.complete && image.naturalWidth === 3 && image.naturalHeight === 2
                && panel.textContent.includes('Verified local object: size and SHA-256 match.');""")
            assert requests == []
            assert checkout_footprint(fixtures, repository, paths) == baseline
            report["scenarios"].append("native-lfs-image-content-renders-in-packaged-webkit-without-network-or-writes")
            return repository, repo_id
        finally:
            endpoint.shutdown()
            worker.join()
