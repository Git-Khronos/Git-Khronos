# Standard Git authentication

Git Khronos uses system Git for HTTPS and OpenSSH for SSH. Existing Git credential
helpers and SSH agents are tried normally. Git Khronos does not keep credentials
in application settings or its activity history.

## Explicit operations

Fetch, Pull, Push, publish, clone, submodule transport and LFS transport can request
a username, password, or SSH key passphrase. A focused, keyboard-accessible modal
identifies the operation and repository. Paste and password-manager autofill work.
Submitting an answer permits Git to continue; only Git's configured credential
helper decides whether to save it. SSH agent persistence remains external.

Cancel or Escape requests cancellation. Requests also expire after 110 seconds.
Accepted cancellation terminates the Git process tree using the existing platform runner;
it does not roll back remote changes or promise to remove partial clone data.
Repository mutations retain the existing failure/cancellation refresh lifecycle.
Retry the original operation after a rejected credential. If a Git credential
helper explicitly stops the request, check that helper before retrying.
Git Khronos reports an authentication problem rather than a network error
and does not display the helper command.

A credential prompt alone does not imply that authentication failed. If Git
authenticates and then rejects a push, the error directs you to inspect remote
history rather than re-enter credentials. Recognized TLS failures likewise retain
their certificate-verification guidance. Explicit authentication failures still
take precedence over these diagnostics; unrecognized failures after a prompt
retain authentication guidance. Raw transport output is never displayed.

TLS guidance requires a recognized failure diagnostic, including Git's OpenSSL
verification-result errors, not just `ssl` or `certificate` in a repository name
or quoted URL. Unknown transport diagnostics retain general remote/network
guidance; certificate checks are never disabled as a workaround.

For recognized Git message formats, quoted missing-repository names and URL
targets are excluded from diagnostic matching. A name such as
`authentication failed.git` must not turn a missing local repository into an
authentication or host-trust failure. Push-rejection guidance is scoped to Push;
genuine authentication, SSH trust and TLS failures retain their specific guidance.

Bounded LFS server lock JSON reads use the same transport configuration as their verification
requests, including any active authentication scope. A later authenticated probe
must not turn an earlier unauthenticated failure into an empty lock list. Output
limits remain enforced; cancellation and size refusal terminate the owned process
group, including descendants holding output pipes open. The native lock-list and
lock/unlock commands currently use saved Git credentials rather than opening an
interactive authentication scope; the core scoped-authentication regression does
not establish native dialog support for those commands.
Local `lfs env` and `lfs ls-files` metadata reads do not receive transport-only
configuration; effective-settings fingerprints remain comparable before and
inside an authenticated fetch.

If the cancellation request fails, the dialog dismisses that prompt and shows a
nonblocking warning that cancellation could not be confirmed. The Git operation
may still be running: check its status before retrying. Other queued prompts keep
their own submission and error state; a late reply cannot unlock a newer pending
answer. Listener ownership is released even if initialization stops partway
through registration or the component is destroyed before a reply arrives.

The authentication interface loads immediately after the main view renders.
Its pending-request lookup recovers requests created before its listeners connect.
A failed interface download shows a dismissible warning to preserve drafts and
restart before retrying operations that require authentication.

## Hosted qualification

For installed-package qualification, a public fetch or loopback fixture is
not proof that hosted private reads or hosted SSH work. Use a designated
private test repository and a test identity authorized for that repository;
never use a production remote or put credentials in the URL or report.
From the installed app, fetch a remote-only commit over HTTPS and compare its
tracking ref with the expected OID. In a fresh session, fetch over SSH using
an independently verified host key, then push a disposable branch and check
the server-side tip. Repeat from a new process and remove only the test ref.
Retain the archive checksum, transport, expected and actual OIDs and results,
not the contents of the credential helper or agent.

### Private HTTPS verification (#15)

Two fresh processes launched through the installed desktop entry on
Ubuntu 26.04, using a disposable dpkg root, private mount namespace,
D-Bus session, display and application profile. The local Debian 0.2.3
archive SHA-256 was
`89840cbb358a58995cde7534450f8c5e920d3afb2e7135250fb86265fa3e6e08`.
The running executable matched the installed archive in each session.
The test used Git 2.56.1, the GitHub CLI credential helper for the host
and a private repository containing only synthetic data.

- Without the helper, cancelling the private Fetch challenge preserved
  the checkout. A helper returning `quit=true` stopped the request with
  `authenticationRequired` and no pending prompt. Before the fix the same
  refusal produced `gitTransportFailure`. The separate loopback test
  exercised server rejection without sending invalid credentials to GitHub.
- With the helper, the tracking tip matched the remote-only commit. A
  native push to a new disposable branch and a subsequent LFS commit each
  matched the independently queried server ref. Removal required the
  expected final tip. Only the original main ref remained.
- After shutdown no credential markers appeared in the 24 owned files
  checked per session, including profile files, Git configuration and
  driver log. The check covered recognizable token, URL, password and
  authorization-header forms, not arbitrary encodings or external stores.
- Git LFS 3.7.1 restored a 4,096-byte object after cancelling a fetch
  while Git LFS was running. A fresh review and retry matched the original
  SHA-256 and preserved a separate local control. This does not establish
  how many bytes had transferred before cancellation, or qualify SSH.

Private evidence: `target/local-review/hosted-git-eawR6D/patched/`
(`verify1`, `verify2`, package receipt and cleanup checks). Do not publish
profile files or helper output.

### Private SSH verification (#16)

Two fresh launches through the same installed Debian 0.2.3 desktop entry
and archive as the [HTTPS check](#private-https-verification-15) used an
SSH remote on the private GitHub fixture. Both live executable hashes
matched `4e34c8c306782563aff6bd83e91488c972db3598bc904613faa9318e5978cee9`.
A temporary write-enabled deploy key was authorized on that repository
only. No personal identity or SSH agent was used.

The first setup failed before qualification: the user namespace could
not preserve ownership of a system SSH configuration include. Stock
OpenSSH 10.2p1 reproduced the configuration error outside the app.
For the two successful sessions a fixture launcher selected a private
configuration with OpenSSH's `-F` option, retaining strict host checking.
This tests that configuration, not the machine's default SSH profile.

1. With an empty known-hosts file and then a mismatched fixture key,
   Fetch returned `sshHostTrustRequired`. No pending prompt, trust file
   change or checkout change was observed. Verify the Ed25519 host key
   against [GitHub's published fingerprint](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints)
   independently before supplying the correct entry.
2. Cancel a native fetch with a live SSH child. Require
   `operationCancelled`, no remaining SSH child and identical checkout
   state. Retry from the visible Fetch control. The tracking ref matched
   the seeded remote-only commit in both runs.
3. Push the exact local HEAD to a new disposable branch through the
   installed app's native command. Verify the server ref independently
   through the hosting API, including after the LFS push. All four
   observations matched. The pinned host entry remained unchanged.
4. Neither session showed credential markers in the 23 owned files
   checked after shutdown, including the driver log and Git configuration.
   This checks recognizable forms, not every possible encoding.

The organization policy was temporarily enabled with owner approval,
then restored to disabled. The repository reported zero deploy keys
after revocation. The local temporary key was discarded. Both branch
deletions required the verified final tips; only the original main ref
remained. See `target/local-review/hosted-git-eawR6D/ssh-current/`
(`hosted2`, `hosted2-repeat` and `evidence.sha256`). These checks do
not qualify personal agents, MFA, proxies or other hosts.

### Private Git LFS transfers (#76)

The four installed sessions above used Git LFS 3.7.1 with the same
private GitHub repository. Each push used the normal pre-push hook.
The HTTPS runs used the GitHub CLI helper scoped to the host. An earlier
repository-path-specific helper attempt timed out; its cause was not
established. SSH runs used only the scoped deploy key for Git access,
with no HTTPS Git credential helper. These are Git remote transports;
an SSH remote does not imply that LFS object bytes traveled over SSH.

| Git remote | Bytes | SHA-256 verified after download |
| --- | ---: | --- |
| HTTPS | 4,096 | `30c547acd57337327b197638b30f434a52adf279232a30f4fc5c5140cf654645` |
| SSH | 3,968 | `cd2bf39b58acd55286cc368af8d3dba0f4f1f6399ed5fc3986f2b730f853cb31` |

For each run, check the committed pointer and published tip, remove
only that fixture object's local cache entry, then cancel a reviewed
fetch. The HTTPS check observed a live Git LFS process; the SSH check
observed a live SSH child. Neither left a complete cache entry. A fresh
review and retry restored the exact bytes without changing the working
file or unrelated cached object. These cancellations do not establish
a byte offset. The [loopback checks](linux-acceptance.md#git-lfs-transfer-cancellation-and-retry)
separately exercised a partial download, withheld upload acknowledgement
and HTTP 403 responses.

After SSH key removal and branch cleanup, an independent Git LFS client
with a new empty cache retrieved both synthetic objects over HTTPS. Both
sizes and hashes matched, including the earlier HTTPS object after the
SSH test. Removing a branch does not remove hosted LFS data. See
`ssh-current/oracle.sha256` under the private evidence directory.
Hosted locking, other providers and other platforms were not tested.

## Background fetch

Background fetch never opens the authentication modal. It uses available saved
credentials and SSH agent keys, disables interactive Git/GCM authentication and
uses OpenSSH batch mode. A failure remains visible in the existing fetch-status
control; automatic retries pause until an explicit successful Fetch. Clicking the
status control performs an explicit fetch, which can request credentials.

Custom credential helpers are user-configured external programs. Git Khronos
cannot prevent a helper which ignores Git/GCM's noninteractive controls from
launching its own interface. Use helpers supporting noninteractive retrieval for
background fetch.

## SSH trust and supported configuration

OpenSSH receives `StrictHostKeyChecking=yes` for every transport. Unknown and
changed keys are rejected, never accepted through askpass. Verify the server's
fingerprint independently and establish trust outside Git Khronos before retrying.

Standard password and encrypted-key passphrase prompts are supported. SSH agent
keys and `~/.ssh/config` host/identity/proxy settings remain available. Arbitrary
keyboard-interactive/MFA prompts, PuTTY/Plink, custom `GIT_SSH` executables and
`core.sshCommand` overrides are not supported by this bridge. The transport
explicitly selects OpenSSH; put supported identity/host settings in SSH config.
HTTPS URLs containing user information and SSH URLs containing passwords are
rejected, including configured remote URLs and URL rewrite bases. Remove embedded
credentials and use a helper or the modal instead.

Endpoint review also covers `lfs.url`, `lfs.pushurl`, and per-remote LFS endpoint
settings at network boundaries. Git parses the ordinary configuration and the
documented `.lfsconfig` source: the working file, then its index entry, then HEAD;
bare repositories use HEAD. Ordinary Git configuration overrides the same file
key, and later values retain Git's precedence. A configured safe override remains
usable. Each endpoint-configuration query captures at most 512 KiB of matching
output, whether it comes from ordinary Git configuration or the selected file.
Inspection remains cancellable; oversized output is refused before transport,
with guidance to reduce matching URL configuration. An unreadable or invalid
selected file is not treated as proof that configuration is safe.
Local LFS metadata commands do not gain endpoint preflight or transport settings.
Lock-list errors retain credential-policy, TLS, and SSH-trust guidance instead of
replacing them with a generic server-unavailable message.

This qualifies preflight of existing repositories. Configuration introduced by
clone templates or a newly checked-out nested repository remains a separate
acceptance boundary; it is not established by the existing-repository tests.

Before cloning, Git Khronos asks Git to expand the requested URL with
`ls-remote --get-url`, which does not contact the remote. This review uses the
new destination's configuration context, including matching `gitdir` and
`hasconfig:remote.*.url` includes; unrelated settings local to the launching
repository do not govern the clone. The selected expanded URL must pass the
same embedded-credential check. Configuration review remains cancellable.
If review refuses the clone, only its newly reserved empty directory is removed;
nonempty partial clones and existing destinations are never recursively deleted.
The pre-creation review does not inspect configuration copied into the new
repository by a custom Git template. Actual transport commands additionally force
Git's `transfer.credentialsInUrl=die` safeguard, so password-bearing template
rewrites are refused even when global configuration requests `allow`. The refusal
is classified without forwarding Git's URL diagnostics. Safe templates and their
files remain supported. HTTP username-only URLs supplied by templates are still
an unqualified policy boundary: Git's password guard does not cover that case.

## Runtime and verification boundary

The shipped desktop executable contains an early askpass entry point before Tauri
startup. Git/OpenSSH execute that same binary; no generated scripts, separately
unshipped helpers, global environment updates or helper shell files are required.
Each operation receives an ephemeral loopback listener and an OS-random capability
token via its child environment. Responses travel over that socket, then the
helper's stdout to Git/OpenSSH. Secrets never appear in application-generated
command arguments or authentication events. Raw transport stderr is deliberately
not sent to the renderer: classified errors avoid arbitrary helper/remote secret
disclosure.

Tests exercise real Git HTTP and loopback HTTPS smart-Git authentication, the shipped executable helper
(including an executable path containing spaces), helper-owned credential
persistence, rejection/cancellation and quiet background failure. The SSH helper
entry point and refusal of host-trust prompts are exercised natively; strict SSH
options are asserted. Renderer tests qualify modal interaction and clearing.
The HTTPS fixture generates an ephemeral certificate with OpenSSL, trusts it only
in the fixture repository, and serves actual `git-http-backend` negotiation through
Python's standard-library TLS server. It verifies untrusted-certificate refusal,
shipped askpass prompts, rejected credentials, retries, cancellation, quiet
background failures and helper-owned saved-credential background success. No TLS
verification bypass, global configuration or external service is used. These
tests require existing OpenSSL, Python SSL support and `git-http-backend`; missing
tooling is a test failure, not a simulated success.

An optional live SSH fixture starts a disposable, unprivileged OpenSSH `sshd` on
loopback with generated host and passphrase-protected client keys, then drives real
`git-upload-pack`/`git-receive-pack` sessions. It verifies that unknown and changed
host keys are refused without prompting or rewriting `known_hosts`, quiet background
failure, rejected passphrases through the shipped askpass, cancellation, and
successful fetch and push. A divergent push after successful passphrase entry must
report a push rejection and preserve the remote tip, local HEAD, index and working
file. Fixture trust comes from a fixture-only SSH config added
by a test `ssh` wrapper; the app's forced OpenSSH options stay in effect and the
user's SSH directory and agent are not used. Run it with
`GIT_KHRONOS_SSHD=/absolute/path/to/sshd pnpm nx run desktop:test-ssh`;
a missing `sshd` is a test failure.

The fixture creates a fresh private directory exclusively; it never removes a
pre-existing directory to prepare a run. An OpenSSH server extracted into a
local tools directory can be selected with `GIT_KHRONOS_SSHD`; installing a
system service is not required. Recent OpenSSH packages must also include their
`usr/lib/openssh/sshd-session` and `sshd-auth` helpers, which the fixture selects
from the same extracted prefix. Host prerequisites still apply: a startup
failure is not a passing qualification and must not be worked around by changing
personal SSH configuration or starting a system service.

Both transport suites can drive a packaged executable as the askpass helper in
place of the test build. Set `GIT_KHRONOS_PACKAGED_BINARY` to the
`usr/bin/git-khronos` extracted from a built Debian package
(`dpkg-deb -x`), then run
`cargo test -p git-khronos-desktop --test authentication_transport --test ssh_transport -- --include-ignored`.
A locally built `.deb` has passed both suites this way. That shows the shipped
binary contains the askpass entry point. It does not qualify installation through
a package manager.

The standalone SSH regression also passed using the APT-installed executable
from package SHA-256
`41d840918358c29dfe39ed1ee9cfafaa158b8504b21f4d7998b5936054da5579`
in a disposable Ubuntu 24.04 container with only loopback networking. The
standalone test executable and log are recorded by checksum and path in
`target/local-review/pagination-checkout-41d84091/`. No host SSH service or
personal SSH files were required.
The compiled authentication transport tests embed their HTTPS server fixture
instead of depending on the source checkout path. The server must publish
its listening port within ten seconds; a timeout or early exit fails the
test and reaps the server. All 16 HTTP, HTTPS, LFS, and fixture-startup cases
passed with the same installed executable in a separate container without
mounting the source checkout; see `rust-https-lfs-installed-bounded.log` in the
same evidence directory.

Production HTTPS servers/proxies, production SSH servers (agents, MFA, proxies),
broader installed Linux transport coverage, macOS and Windows still require
acceptance qualification.
