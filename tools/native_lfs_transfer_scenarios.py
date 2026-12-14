"""Packaged Git LFS transfer rehearsal. No hosted identity or external endpoint."""
import hashlib
import json
import threading
import uuid
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def digest(data):
    return hashlib.sha256(data).hexdigest()


class TransferGate:
    def __init__(self):
        self.allow = threading.Event()
        self.started = threading.Event()
        self.closed = threading.Event()
        self.resume = threading.Event()

    def hold(self, connection):
        connection.settimeout(15)
        self.started.set()
        try:
            if not connection.recv(1):
                self.closed.set()
        except ConnectionResetError:
            self.closed.set()
        except TimeoutError:
            pass


def cancel_transfer(driver, command, arguments, gate):
    operation = str(uuid.uuid4())
    driver.script("""window.__ownedTransfer = null;
      window.__TAURI_INTERNALS__.invoke(arguments[0], arguments[1]).then(
        () => { window.__ownedTransfer = 'completed'; },
        error => { window.__ownedTransfer = error.kind; });""",
                  command, dict(arguments, operationId=operation))
    assert gate.started.wait(10), (command, driver.script("return window.__ownedTransfer"))
    assert driver.invoke("cancel_git_operation", operationId=operation)
    assert driver.wait("return window.__ownedTransfer") == "operationCancelled"
    assert gate.closed.wait(5), f"Cancelled {command} remained connected"


def refused_transfer(driver, command, **arguments):
    try:
        driver.invoke(command, operationId=str(uuid.uuid4()), **arguments)
    except RuntimeError as error:
        result = json.loads(str(error))
        assert "owned-lfs-private-detail" not in str(error)
        assert driver.invoke("pending_authentication") == []
        assert result["kind"] == "authenticationRequired"
        return
    raise AssertionError("LFS batch refusal unexpectedly succeeded")


@contextmanager
def transfer_server(payload, control):
    oid = digest(payload)
    objects = {digest(control): control}
    upload, download = TransferGate(), TransferGate()
    requests = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_POST(self):
            if self.path != "/objects/batch":
                self.send_error(404)
                return
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size < 65536:
                self.send_error(400)
                return
            batch = json.loads(self.rfile.read(size))
            op = batch["operation"]
            entries = batch["objects"]
            requests.append((op, [entry["oid"] for entry in entries]))
            if (op not in ("upload", "download") or len(entries) != 1
                    or entries[0]["oid"] != oid or entries[0]["size"] != len(payload)):
                self.send_error(400)
                return
            gate = upload if op == "upload" else download
            if not gate.allow.is_set():
                body = json.dumps({"message": "Access denied: owned-lfs-private-detail"}).encode()
                self.send_response(403)
                self.send_header("Content-Type", "application/vnd.git-lfs+json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            entry = {"oid": oid, "size": len(payload), "actions": {op: {"href": url + "/" + oid}}}
            body = json.dumps({"transfer": "basic", "objects": [entry]}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/vnd.git-lfs+json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_PUT(self):
            if self.path != "/" + oid or int(self.headers.get("Content-Length", 0)) != len(payload):
                self.send_error(400)
                return
            data = self.rfile.read(len(payload))
            if digest(data) != oid:
                self.send_error(422)
                return
            if not upload.resume.is_set():
                upload.hold(self.connection)
                return
            objects[oid] = data
            self.send_response(200)
            self.end_headers()

        def do_GET(self):
            if self.path != "/" + oid or oid not in objects:
                self.send_error(404)
                return
            body = objects[oid]
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if download.resume.is_set():
                self.wfile.write(body)
                return
            # Hold the response open. A cancelled client must disconnect
            # before any successful retry can obtain the remaining bytes.
            self.wfile.write(body[:8192])
            self.wfile.flush()
            download.hold(self.connection)

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        url = f"http://127.0.0.1:{server.server_port}"
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield url, objects, requests, upload, download
        finally:
            server.shutdown()
            thread.join(timeout=3)


def lfs_transfer(driver, fixtures, report):
    repo = fixtures.repository("owned-lfs-transfer", commits=1)
    remote = fixtures.root / "owned-lfs-transfer.git"
    git = lambda *args: fixtures.git(repo, *args).strip()
    git("init", "--bare", str(remote))
    git("remote", "add", "origin", str(remote))
    git("push", "-u", "origin", "main")
    seed = git("rev-parse", "HEAD")
    git("lfs", "install", "--local")
    git("lfs", "track", "*.bin")
    payload = bytes(range(256)) * 1024
    control = b"unrelated object\n"
    oid = digest(payload)
    media = repo / ".git/lfs/objects"

    def cache(key):
        return media / key[:2] / key[2:4] / key

    unrelated = cache(digest(control))
    unrelated.parent.mkdir(parents=True, exist_ok=True)
    unrelated.write_bytes(control)
    target = repo / "reviewed.bin"
    target.write_bytes(payload)
    git("add", ".gitattributes", target.name)
    git("commit", "-qm", "Transfer a single owned LFS object")
    head = git("rev-parse", "HEAD")
    assert cache(oid).read_bytes() == payload
    assert "oid sha256:" + oid in git("show", "HEAD:" + target.name)
    with transfer_server(payload, control) as (url, objects, requests, upload, download):
        git("config", "lfs.url", url)
        git("config", "lfs.locksverify", "false")
        git("config", "lfs.transfer.maxretries", "0")
        repo_id = driver.invoke("open_repository", path=str(repo))["id"]
        push = dict(repoId=repo_id, remote="origin", branch="main", expectedHeadOid=head)
        index = (repo / ".git/index").read_bytes()

        def verify_not_pushed():
            assert git("rev-parse", "HEAD") == head
            assert fixtures.git(remote, "rev-parse", "refs/heads/main").strip() == seed
            assert (repo / ".git/index").read_bytes() == index
            assert objects == {digest(control): control}
            assert target.read_bytes() == payload and cache(oid).read_bytes() == payload
            assert unrelated.read_bytes() == control

        refused_transfer(driver, "push_repository", **push)
        assert requests == [("upload", [oid])]
        verify_not_pushed()
        report["scenarios"].append("native-lfs-denied-upload-preserves-remote-tip")
        upload.allow.set()
        cancel_transfer(driver, "push_repository", push, upload)
        verify_not_pushed()
        report["scenarios"].append("native-lfs-cancel-before-upload-ack-preserves-remote-tip")
        upload.resume.set()
        driver.invoke("push_repository", operationId=str(uuid.uuid4()), **push)
        assert fixtures.git(remote, "rev-parse", "refs/heads/main").strip() == head
        assert objects == {oid: payload, digest(control): control}
        uploads = [("upload", [oid])] * 3
        assert requests == uploads
        report["scenarios"].append("native-lfs-pre-push-publishes-exact-object-and-tip")

        cache(oid).unlink()
        index = (repo / ".git/index").read_bytes()

        def verify_unchanged():
            assert git("rev-parse", "HEAD") == head
            assert fixtures.git(remote, "rev-parse", "refs/heads/main").strip() == head
            assert (repo / ".git/index").read_bytes() == index
            assert target.read_bytes() == payload and unrelated.read_bytes() == control
            assert objects == {oid: payload, digest(control): control}

        def review():
            return driver.invoke("lfs_fetch_preview", repoId=repo_id, remote="origin",
                                 file=target.name, expectedOid=oid, expectedSize=len(payload))

        refused_transfer(driver, "lfs_fetch_object", repoId=repo_id, preview=review())
        assert requests == uploads + [("download", [oid])]
        assert not cache(oid).exists()
        verify_unchanged()
        report["scenarios"].append("native-lfs-denied-download-preserves-cache")
        download.allow.set()
        cancel_transfer(driver, "lfs_fetch_object", dict(repoId=repo_id, preview=review()), download)
        assert not cache(oid).exists()
        verify_unchanged()
        report["scenarios"].append("native-lfs-active-download-disconnects-on-cancel")
        download.resume.set()
        driver.invoke("lfs_fetch_object", repoId=repo_id, preview=review(), operationId=str(uuid.uuid4()))
        assert cache(oid).read_bytes() == payload
        assert requests == uploads + [("download", [oid])] * 3
        verify_unchanged()
        report["scenarios"].append("native-lfs-reviewed-retry-restores-only-approved-object")
        report["localLfsTransfer"] = {"oid": oid, "size": len(payload), "tip": head,
                                      "controlOid": digest(control)}
    return repo, repo_id
