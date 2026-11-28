"""Exercise real git-send-email TLS and AUTH against a private loopback SMTP server."""
import base64
from email import policy
from email.parser import BytesParser
import os
from pathlib import Path
import socket
import ssl
import subprocess
import tempfile
import threading

from send_email_fixture_tool import send_email_tool

USER = "owned-smtp-user"
PASSWORD = "owned-one-time-fixture-pass"
RECIPIENT = "list@example.test"
SENDER = "author@example.test"


def certificates(root):
    def openssl(*args):
        subprocess.run(["openssl", *args], cwd=root, check=True, capture_output=True, timeout=10)
    openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
            "-subj", "/CN=Owned SMTP test CA", "-keyout", "ca.key", "-out", "ca.pem")
    openssl("req", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=localhost",
            "-keyout", "server.key", "-out", "server.csr")
    (root / "extensions").write_text("subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\n")
    openssl("x509", "-req", "-in", "server.csr", "-CA", "ca.pem", "-CAkey", "ca.key",
            "-CAcreateserial", "-days", "1", "-extfile", "extensions", "-out", "server.pem")


def owned_server(listener, context, mode, evidence, *, allow_upgrade, correct_password,
                 accept_limit=None, require_auth=True):
    try:
        transport, _ = listener.accept()
        evidence["connected"] = True
        with transport:
            transport.settimeout(5)
            secure = mode == "ssl"
            stream = context.wrap_socket(transport, server_side=True) if secure else transport
            try:
                endpoint = stream.makefile("rb")
                stream.sendall(b"220 localhost owned SMTP fixture\r\n")
                authenticated = False
                while line := endpoint.readline(65536):
                    command = line.rstrip(b"\r\n")
                    verb, _, payload = command.partition(b" ")
                    if verb.upper() in (b"EHLO", b"HELO"):
                        caps = (
                            b"250-localhost\r\n250-AUTH PLAIN\r\n250 8BITMIME\r\n" if secure else
                            b"250-localhost\r\n250 STARTTLS\r\n" if allow_upgrade else b"250 localhost\r\n"
                        )
                        stream.sendall(caps)
                    elif verb.upper() == b"STARTTLS" and allow_upgrade:
                        stream.sendall(b"220 start TLS\r\n")
                        endpoint.close()
                        stream = context.wrap_socket(transport, server_side=True)
                        secure = True
                        endpoint = stream.makefile("rb")
                    elif verb.upper() == b"AUTH":
                        evidence["auth"] += 1
                        assert secure and require_auth
                        mechanism, _, encoded = payload.partition(b" ")
                        assert mechanism == b"PLAIN"
                        if not encoded:
                            stream.sendall(b"334 \r\n")
                            encoded = endpoint.readline(65536).strip()
                        identity, username, secret = base64.b64decode(encoded, validate=True).split(b"\x00")
                        authenticated = (correct_password and identity in (b"", USER.encode())
                                         and username == USER.encode() and secret == PASSWORD.encode())
                        stream.sendall(b"235 accepted\r\n" if authenticated else b"535 rejected\r\n")
                    elif verb.upper() in (b"MAIL", b"RCPT"):
                        assert secure and (authenticated or not require_auth)
                        evidence["envelope"].append(command.decode())
                        stream.sendall(b"250 accepted\r\n")
                    elif verb.upper() == b"DATA":
                        assert secure and (authenticated or not require_auth)
                        stream.sendall(b"354 end with dot\r\n")
                        chunks = []
                        while segment := endpoint.readline(65536):
                            if segment == b".\r\n":
                                break
                            chunks.append(segment[1:] if segment.startswith(b"..") else segment)
                        assert segment == b".\r\n"
                        if accept_limit is not None and len(evidence["messages"]) >= accept_limit:
                            evidence["refused_data"] = evidence.get("refused_data", 0) + 1
                            stream.sendall(b"451 owned second message refused\r\n")
                        else:
                            evidence["messages"].append(BytesParser(policy=policy.default).parsebytes(b"".join(chunks)))
                            stream.sendall(b"250 queued\r\n")
                    elif verb.upper() == b"QUIT":
                        stream.sendall(b"221 bye\r\n")
                        break
                    else:
                        stream.sendall(b"502 not implemented\r\n")
            finally:
                stream.close()
    except (ssl.SSLError, ConnectionError):
        evidence["tls_closed"] = True
    except Exception as error:
        evidence["error"] = type(error).__name__


def main():
    program = send_email_tool()
    with tempfile.TemporaryDirectory(prefix="gk-smtp-") as directory:
        root = Path(directory)
        certificates(root)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(root / "server.pem", root / "server.key")
        patch = root / "0001.patch"
        patch.write_text(f"From: {SENDER}\nTo: {RECIPIENT}\nSubject: [PATCH] owned SMTP\n\nFixture only.\n")
        askpass = root / "askpass"
        askpass.write_text(f"#!/bin/sh\nprintf '%s\\n' '{PASSWORD}'\n")
        askpass.chmod(0o700)
        env = {
            "PATH": os.defpath, "HOME": directory, "LC_ALL": "C",
            "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null",
            "GIT_CEILING_DIRECTORIES": str(root.parent), "GIT_ASKPASS": str(askpass),
            "GIT_TERMINAL_PROMPT": "0",
        }
        for mode, host, trusted, upgrade, password, expected in [
            ("tls", "localhost", True, True, True, True),
            ("ssl", "localhost", True, True, True, True),
            ("tls", "localhost", False, True, True, False),
            ("ssl", "localhost", False, True, True, False),
            ("tls", "127.0.0.1", True, True, True, False),
            ("ssl", "127.0.0.1", True, True, True, False),
            ("tls", "localhost", True, False, True, False),
            ("tls", "localhost", True, True, False, False),
        ]:
            with socket.socket() as listener:
                listener.bind(("127.0.0.1", 0))
                listener.listen(1)
                listener.settimeout(10)
                port = listener.getsockname()[1]
                evidence = {"auth": 0, "envelope": [], "messages": []}
                worker = threading.Thread(target=owned_server, args=(listener, context, mode, evidence),
                                          kwargs={"allow_upgrade": upgrade, "correct_password": password}, daemon=True)
                worker.start()
                args = [
                    str(program), "--no-format-patch", "--no-validate", "--confirm=never",
                    "--no-thread", "--suppress-cc=all", "--from=" + SENDER, "--to=" + RECIPIENT,
                    "--smtp-server=" + host, f"--smtp-server-port={port}", "--smtp-encryption=" + mode,
                    "--smtp-user=" + USER, "--smtp-auth=PLAIN", "--smtp-debug=0",
                ]
                if trusted:
                    args.append("--smtp-ssl-cert-path=" + str(root / "ca.pem"))
                result = subprocess.run([*args, str(patch)], cwd=root, env=env, stdin=subprocess.DEVNULL,
                                        capture_output=True, timeout=12, check=False)
                worker.join(7)
                label = (mode, host, trusted, upgrade, password)
                assert not worker.is_alive() and "error" not in evidence, (label, evidence)
                assert (result.returncode == 0) is expected, (label, result.stderr.decode(errors="replace"))
                if expected:
                    assert evidence["auth"] == 1 and len(evidence["messages"]) == 1, label
                    assert "rcpt to:<" + RECIPIENT + ">" in [value.lower() for value in evidence["envelope"]], (label, evidence["envelope"])
                    assert evidence["messages"][0]["Subject"] == "[PATCH] owned SMTP"
                    assert "Fixture only." in evidence["messages"][0].get_body().get_content()
                else:
                    assert not evidence["envelope"] and not evidence["messages"], label
                    if password:
                        assert evidence["auth"] == 0, label
    print("Passed: STARTTLS and implicit TLS, certificate and hostname checks, failed upgrade, and AUTH refusal.")


if __name__ == "__main__":
    main()
