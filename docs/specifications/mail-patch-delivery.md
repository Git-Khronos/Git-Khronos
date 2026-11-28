# Reviewed mail-patch delivery

The local development build supports explicit delivery through Unix system
sendmail or direct SMTP using Git's STARTTLS and implicit TLS transports.
The app reuses its operation-scoped credential prompt for SMTP authentication.

Preview delivery for a reviewed series, choose an explicit sender and mail
transport, and inspect the final To/Cc and subject for each message. A separate
**Send patches** confirmation authorizes that specific delivery once. Neither
preview nor exporting requests delivery. No mail credentials should appear
in the preview or reports. Editing or closing a review retires its native
approval and deletes its staged message snapshot when the bridge is reachable.
The short expiry is a fallback if the app is shutting down.

Stage the reviewed message bytes privately. Do not accept editable paths or
shell fragments from the renderer. Recheck the fingerprint and transport
selection before delivery. Do not rely on checkout-local mail configuration,
alias commands, recipient helper commands, or validation hooks to determine the
delivery envelope. An executable transport needs separate explicit trust; SMTP
must not silently weaken certificate validation.

Verify actual recipients, not just the command arguments. Git can add recipients
from message headers as well as configuration. Refuse if the envelope cannot be
verified. Preserve the inline patch contents. Report acceptance by the configured
transport on success, not publication. After timeout, cancellation, failure, or
a lost response, some messages may already have been accepted: never retry
automatically.

## Owned transport check

The opt-in fixture invokes real git-send-email using only a private local
capture executable. It never opens an SMTP socket or consults the user's Git
settings. Run the desktop:send-email-transport-test Nx target. It discovers
git-send-email in Git's execution directory or PATH; GIT_KHRONOS_TEST_SEND_EMAIL
can explicitly select an extracted absolute executable. This verifies no transport invocation on dry-run, unreviewed To
detection, exact envelope/header capture, and a partial failure. Core tests
also use the app’s prepared-plan implementation with that kind of local capture.
Never use a live list to qualify the GUI. On Linux with Bubblewrap and user
namespaces, run the packaged bridge test with an extracted Debian package
(and a separate directory under target/local-review for retained evidence):

    bash tools/test-packaged-system-sendmail.sh "$archive" "$sha256" "$evidence" "$git_send_email"

It makes the fixed system sendmail path an owned capture inside a loopback-only
network namespace. It exercises the packaged native review, rejects an incorrect
token, captures the approved series, and verifies replay cannot resend it.

References: [git-send-email](https://git-scm.com/docs/git-send-email)
and the [Linux kernel submission guide](https://docs.kernel.org/process/submitting-patches.html).

## Direct SMTP acceptance criteria

Direct SMTP is a second transport in the same prepare/confirm flow, not a
separate send path. The review must show and bind server, port, TLS mode,
authentication identity, sender, and exact recipients. The server field accepts
a hostname, never a URL, local executable, or command. Support STARTTLS and
implicit TLS with normal certificate and hostname verification; do not offer
plaintext or a certificate bypass.

Obtain SMTP passwords or provider-issued app passwords during the explicit
send using the native authentication bridge and Git's credential protocol.
Never pass a password in command arguments or store it in repository config,
logs, review tickets, or diagnostic output. Keep Git's ambient credential
helpers and mail settings out of the isolated child. An offline preview must
not contact the SMTP server or request credentials.

Before release, qualify both TLS modes against an isolated test server with
an owned test CA. Test rejection of an untrusted certificate, hostname
mismatch, wrong credentials, and a failed required STARTTLS upgrade before
any message is accepted. Confirm the captured envelope and inline message,
and cover partial acceptance, timeout, replay, and credential cleanup. Provider
OAuth and replies in existing mail threads are distinct workflows; support
claims must state what is actually implemented.


Run the owned loopback SMTP protocol check with the
desktop:send-email-smtp-test Nx target. It uses the same executable discovery. This exercises Git with an owned test CA and
test-only credentials; the application requires the normal OS trust store.

Run the packaged GUI against both authenticated TLS modes and a STARTTLS
relay that does not require authentication with:

    pnpm nx run desktop:native-kernel-smtp -- "$archive" "$sha256" "$evidence" "$git_send_email"

For the system sendmail path, run the equivalent profile against a capture
executable mounted in place of the host MTA:

    pnpm nx run desktop:native-kernel-system-sendmail -- "$archive" "$sha256" "$evidence" "$git_send_email"

Both targets require Bubblewrap, an exact Debian archive and its reviewed
SHA-256, an existing evidence directory under `target/local-review`, and the
absolute path to the installed or privately extracted `git-send-email`
executable. The sandbox mounts the archive and helper read-only, so either
may be supplied from the host's temporary directory. Quote paths as shown.

The wrapper keeps the host trust store untouched, mounts the owned CA only
inside Bubblewrap, and gives the packaged app no interface except loopback.
The journey confirms preparing or cancelling a review does not connect to the relay,
and that cancelling preserves the draft and requires fresh consent. It also checks that
authentication is skipped when the username is blank, and the delivered SMTP
envelope and inline patch match the review without changing the checkout or
sending public mail. The suite exercises the credential prompt and verifies
that certificate-name mismatch, authentication rejection, and cancellation
accept no messages and retire the review without retrying. A two-patch
series whose second message receives an SMTP 451 leaves exactly one accepted
patch and an unconfirmed result in the UI; the app never resends it.
