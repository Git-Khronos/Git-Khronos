"""Drive the packaged mail UI against a loopback TLS server."""
from pathlib import Path
import runpy
import socket
import ssl
import threading


def packaged_smtp_journey(driver, certificate_dir, report):
    interfaces = {
        line.split(":", 1)[0].strip()
        for line in Path("/proc/net/dev").read_text().splitlines()[2:]
    }
    assert interfaces == {"lo"}, "Refusing to test SMTP outside an isolated loopback namespace"
    certificate_dir = Path(certificate_dir)
    assert Path("/etc/ssl/certs/ca-certificates.crt").samefile(certificate_dir / "ca.pem")
    harness = runpy.run_path(str(Path(__file__).with_name("check-send-email-smtp.py")))
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(certificate_dir / "server.pem", certificate_dir / "server.key")
    panel = "gk-mail-patch-panel"
    if not driver.script("return !!document.querySelector('#mail-submission-version')"):
        driver.click_scrolled_text(f"{panel} fieldset label", "Format for email submission", wait_for_ready=True)
    if not driver.script("return !!document.querySelector('[aria-label=\"Mail-patch export review\"]')"):
        driver.click_scrolled_text(f"{panel} button", "Review series", wait_for_ready=True)
    driver.click_scrolled_text(f"{panel} summary", "Review sender and recipients", wait_for_ready=True)
    driver.click_scrolled_text(f"{panel} summary", "Direct SMTP delivery", wait_for_ready=True)
    cases = (
        ("tls", "startTls", "accepted"),
        ("ssl", "implicitTls", "accepted"),
        ("tls", "startTls", "relay-without-auth"),
        ("tls", "startTls", "bad-certificate-name"),
        ("ssl", "implicitTls", "auth-refused"),
        ("tls", "startTls", "auth-cancelled"),
        ("tls", "startTls", "partial"),
        ("tls", "startTls", "revision-notes"),
    )
    revision_notes = "Changes in v2:\n- Clarify the café example."
    for case_index, (mode, tls, outcome) in enumerate(cases):
        host = "127.0.0.1" if outcome == "bad-certificate-name" else "localhost"
        require_auth = outcome != "relay-without-auth"
        accepted = outcome in ("accepted", "relay-without-auth", "revision-notes")
        if outcome in ("partial", "revision-notes"):
            driver.script("""
                const count = document.getElementById('mail-export-count');
                count.value = arguments[0];
                count.dispatchEvent(new Event('change', {bubbles: true}));
                if (arguments[0] === '1') {
                    const version = document.getElementById('mail-submission-version');
                    version.value = '2';
                    version.dispatchEvent(new Event('change', {bubbles: true}));
                }
            """, "2" if outcome == "partial" else "1")
            if outcome == "revision-notes":
                driver.wait("return !!document.getElementById('mail-submission-notes')")
                driver.script("""
                    const input = document.getElementById('mail-submission-notes');
                    input.value = arguments[0];
                    input.dispatchEvent(new Event('input', {bubbles: true}));
                """, revision_notes)
            driver.click_scrolled_text(f"{panel} button", "Review series", wait_for_ready=True)
            driver.click_scrolled_text(f"{panel} summary", "Review sender and recipients", wait_for_ready=True)
            driver.click_scrolled_text(f"{panel} summary", "Direct SMTP delivery", wait_for_ready=True)
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            listener.listen(1)
            listener.settimeout(20)
            port = listener.getsockname()[1]
            evidence = {"auth": 0, "envelope": [], "messages": []}
            worker = threading.Thread(
                target=harness["owned_server"], args=(listener, context, mode, evidence),
                kwargs={"allow_upgrade": True, "correct_password": True,
                        "require_auth": require_auth,
                        "accept_limit": 1 if outcome == "partial" else None}, daemon=True,
            )
            worker.start()
            driver.script("""
                const [tls, port, username, host] = arguments;
                const set = (id, value, event = 'input') => {
                  const input = document.getElementById(id);
                  input.value = value;
                  input.dispatchEvent(new Event(event, {bubbles: true}));
                };
                set('mail-delivery-sender', 'sender@example.test');
                set('mail-smtp-host', host);
                set('mail-smtp-tls', tls, 'change');
                set('mail-smtp-port', port);
                set('mail-smtp-user', username);
            """, tls, str(port), harness["USER"] if require_auth else "", host)
            driver.click_scrolled_text(f"{panel} button", "Prepare SMTP delivery", wait_for_ready=True)
            driver.wait(f"""return document.querySelector('[aria-label="Verified submission addresses"]')
                ?.textContent.includes('{host}:{port}')""")
            assert not evidence.get("connected"), "Preparing SMTP review must not connect to the relay"
            if not require_auth:
                assert driver.script("""return document.querySelector('[aria-label="Verified submission addresses"]')
                    ?.textContent.includes('No SMTP authentication')""")
            if case_index == 0:
                review_region = '[aria-label="Verified submission addresses"]'
                driver.wait(f"return document.activeElement?.matches({review_region!r})")
                driver.click_scrolled_text(f"{panel} button", "Cancel delivery review", wait_for_ready=True)
                driver.wait("""return !document.querySelector('[aria-label="Verified submission addresses"]')
                    && document.activeElement?.textContent.trim() === 'Prepare SMTP delivery'""")
                assert not evidence.get("connected"), "Cancelling the review must not contact the relay"
                assert driver.script("return document.querySelector('#mail-smtp-port')?.value") == str(port)
                driver.click_scrolled_text(f"{panel} button", "Prepare SMTP delivery", wait_for_ready=True)
                driver.wait(f"""return document.activeElement?.matches({review_region!r})
                    && document.activeElement.querySelector('button[disabled]')?.textContent.trim() === 'Send reviewed patches'""")
                report["scenarios"].append("native-kernel-smtp-cancel-review-preserves-draft-without-contacting-relay")
            driver.click_scrolled_text(f'{panel} [aria-label="Verified submission addresses"] label',
                                       "I reviewed the sender, recipients and messages and want to send them",
                                       wait_for_ready=True)
            driver.click_scrolled_text(f"{panel} button", "Send reviewed patches", wait_for_ready=True)
            if require_auth and outcome != "bad-certificate-name":
                driver.wait("return document.querySelector('gk-authentication dialog[open] #authentication-value')?.type === 'password'")
                assert evidence["auth"] == 0
                if outcome == "auth-cancelled":
                    driver.click_scrolled_text("gk-authentication dialog[open] button", "Cancel operation", wait_for_ready=True)
                else:
                    driver.script("""
                        const input = document.querySelector('gk-authentication dialog[open] #authentication-value');
                        input.value = arguments[0];
                    """, harness["PASSWORD"] if accepted or outcome == "partial" else "owned-rejected-password")
                    driver.click_scrolled_text("gk-authentication dialog[open] button", "Continue", wait_for_ready=True)
            if accepted:
                driver.wait(f"return document.querySelector({panel!r})?.textContent.includes('1 message(s) accepted by SMTP server')")
            else:
                driver.wait(f"""return [...document.querySelectorAll({panel!r} + ' [role=alert]')]
                    .some(error => error.textContent.includes('Some messages may already have been accepted'))""")
            worker.join(6)
            assert not worker.is_alive() and "error" not in evidence, evidence
            assert driver.script("""return !document.querySelector('gk-authentication dialog[open] #authentication-value')
                && ![...document.querySelectorAll('gk-mail-patch-panel button')].some(button =>
                    button.textContent.trim() === 'Send reviewed patches')""")
            if outcome == "partial":
                assert evidence["auth"] == 1 and evidence.get("refused_data") == 1
                assert len(evidence["messages"]) == 1
                assert [entry.lower() for entry in evidence["envelope"]].count("rcpt to:<reviewer@example.test>") == 2
                assert str(evidence["messages"][0]["Subject"]) == "[RFC PATCH 1/2] kernel: first patch"
                report["scenarios"].append("native-kernel-smtp-partial-acceptance-is-unconfirmed-and-does-not-resend")
                continue
            if not accepted:
                assert not evidence["envelope"] and not evidence["messages"]
                assert evidence["auth"] == (1 if outcome == "auth-refused" else 0)
                assert driver.script(f"return !document.querySelector({panel!r})?.textContent.includes('owned-rejected-password')")
                report["scenarios"].append(f"native-kernel-smtp-{outcome}-retires-review-without-delivery")
                continue
            assert evidence["auth"] == int(require_auth) and len(evidence["messages"]) == 1
            assert [entry.lower() for entry in evidence["envelope"]] == [
                "mail from:<sender@example.test>", "rcpt to:<reviewer@example.test>",
            ]
            message = evidence["messages"][0]
            assert str(message["From"]) == "sender@example.test"
            assert str(message["To"]) == "reviewer@example.test"
            body = message.get_body().get_content().replace("\r\n", "\n")
            assert "diff --git" in body
            if outcome == "revision-notes":
                assert str(message["Subject"]) == "[RFC PATCH v2] kernel: second patch"
                assert f"\n---\n{revision_notes}\n\n" in body
                report["scenarios"].append("native-kernel-smtp-delivers-reviewed-utf8-revision-notes-below-divider")
                continue
            assert str(message["Subject"]) == "[RFC PATCH] kernel: second patch"
            authentication = "authenticated" if require_auth else "unauthenticated"
            report["scenarios"].append(f"native-kernel-{authentication}-smtp-{tls}-through-ui")
