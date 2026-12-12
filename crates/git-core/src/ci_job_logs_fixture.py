"""Private loopback TLS endpoints for CI log tests; no real user credentials."""
import http.server
import json
from pathlib import Path
import ssl
import subprocess
import sys
import threading
import time

root = Path(sys.argv[1])
certificate, key = root / "certificate.pem", root / "key.pem"
subprocess.run(
    ["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
     "-keyout", str(key), "-out", str(certificate), "-days", "1",
     "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1"],
    check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=5,
)
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain(certificate, key)
PREFIX = "/repos/owned/ci/actions/runs/42/attempts/2"
JOB_LOG = "/repos/owned/ci/actions/jobs/7/logs"


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def send(self, code, body=b"", location=None):
        self.send_response(code)
        if location:
            self.send_header("Location", location)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            try:
                self.wfile.write(body)
            except OSError:
                # The owned cancellation and truncation tests close early.
                pass

    def do_GET(self):
        destination = self.server is blob
        mode = (root / "mode").read_text()
        with (root / "requests.jsonl").open("a") as out:
            out.write(json.dumps({
                "destination": "download" if destination else "api",
                "path": self.path.split("?", 1)[0],
                "hasAuthorization": self.headers.get("Authorization") is not None,
                "fixtureAuthorization": self.headers.get("Authorization") == "Bearer owned-fixture-token",
                "hasReferer": self.headers.get("Referer") is not None,
                "fixtureSignature": self.path.endswith("?sig=owned-fixture-signature"),
            }) + "\n")

        if destination:
            if self.path != "/owned-log?sig=owned-fixture-signature":
                self.send(400)
            elif mode == "expired":
                self.send(410)
            elif mode == "missing":
                self.send(404)
            elif mode == "second-hop":
                self.send(302, location=blob_origin + "/must-not-follow")
            elif mode == "oversized":
                self.send(200, b"a" * (300 * 1024))
            elif mode == "hold":
                time.sleep(2)
                self.send(200, b"late body")
            else:
                self.send(200, b"\x1b[31mfailed\x1b[0m\n<b>literal log</b>\n")
        elif self.path == PREFIX:
            self.send(200, json.dumps({"id": 42, "run_attempt": 3 if mode == "changed-attempt" else 2,
                                       "head_sha": "a" * 40, "status": "completed"}).encode())
        elif self.path.startswith(PREFIX + "/jobs?") and self.path.endswith("&page=1"):
            job = {"id": 8 if mode == "changed-job" else 7, "run_id": 42, "run_attempt": 2,
                   "head_sha": "a" * 40, "status": "in_progress" if mode == "pending" else "completed"}
            self.send(200, json.dumps({"total_count": 1, "jobs": [job]}).encode())
        elif self.path == JOB_LOG:
            if mode == "api-denial":
                self.send(403, b"owned refusal should never reach the renderer")
            elif mode == "foreign-location":
                self.send(302, location=api_origin + "/not-a-download")
            else:
                self.send(302, location=blob_origin + "/owned-log?sig=owned-fixture-signature")
        else:
            self.send(404)


def server():
    result = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    result.socket = context.wrap_socket(result.socket, server_side=True)
    return result


with server() as api, server() as blob:
    api_origin = f"https://127.0.0.1:{api.server_port}"
    blob_origin = f"https://127.0.0.1:{blob.server_port}"
    threading.Thread(target=blob.serve_forever, daemon=True).start()
    print(json.dumps({"api": api_origin, "blob": blob_origin}), flush=True)
    api.serve_forever()
