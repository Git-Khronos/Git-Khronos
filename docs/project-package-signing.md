# Project signatures for Windows and macOS

These detached signatures let someone with the trusted Git Khronos public
key check a package's exact name and bytes. They do not modify the package,
establish Microsoft or Apple trust, certify safety, enable automatic updates
or authorize publication. Do not ignore OS warnings. The
[Windows](windows-installer-qualification.md) and
[macOS](macos-package-qualification.md) distribution checks remain separate.

## Publisher: sign an approved build

Use the trusted Linux checkout with its locked dependencies installed,
Python 3, Minisign and the existing password-protected Tauri key used by
`task sign`. Do not export the key to CI or generate another key.

First complete the package and notice review. Use the final package and
an independently reviewed SHA-256 from the same build. A local executable
smoke test, a disposable NSIS inspection, or the hash of a different build
is not sufficient. In particular, do not sign a DMG while its notice review
is blocked. The signer checks the file name, a basic format marker and the
digest; it cannot establish that the review took place.

### Windows: no paths or checksums to enter

Use a clean checkout matching the reviewed GitHub `main` revision. You
need GitHub CLI access to dispatch Actions, a recent `gh` that returns the
run URL and supports binary API downloads, Node and OpenSSL 3 with CMS.
Run:

```bash
task sign -- windows
```

With no prepared candidate this requests a new build, waits for completion
and verifies the handoff below. Leave the terminal open. Only enter the
publisher passphrase at the local hidden prompt after reviewing the run.
To do all the preparation without using a signing key, run
`task release:prepare-windows` first. The signing command rechecks that
candidate instead of dispatching another build.

- The workflow checks the x64 NSIS contents and smoke-tests the executable.
  On the same disposable Windows Server runner it then installs that NSIS
  file, launches the Start menu shortcut, opens an owned repository, stages
  one of two files and verifies Git state before and after uninstall.
  Delivery requires the [installed test](windows-installer-qualification.md#disposable-installed-workflow)
  to pass and the installer hash to remain unchanged. The project signature
  is detached and does not change the tested bytes.
- The checkout sends only a one-time **public** delivery certificate.
  GitHub stores an encrypted installer and a public inspection receipt for
  seven days. The local transport key is temporary and unrelated to the
  project signer. An interrupted preparation may require another build.
- The downloader checks the repository, workflow, commit, successful
  first attempt, artifact SHA-256, exact archive entries, installed test record,
  installer and executable hashes, launch receipt digest and payload pins, then compares the decrypted installer with its recorded
  digest. This trusts the reviewed workflow and GitHub, not an arbitrary
  download or a checksum supplied by an installer.
- The local directory is `target/local-review/windows-signing/<commit>/`.
  Reuse requires network access to the matching unexpired artifact metadata.
  If expired, preserve the complete old directory elsewhere before preparing
  a fresh build. Never combine files from different runs.

This is a private project checksum candidate, not an approved public
release. No publisher key or passphrase goes to Actions.

### macOS and manual inputs

`task sign -- macos` reports the packaging blocker without prompting.
There is no approved DMG download while #93 is unresolved. For previously
reviewed, independently supplied packages, use the explicit form:

```bash
task sign -- windows "$package" "$approved_sha256"
task sign -- macos "$package" "$approved_sha256"
```

Keep the directory private and unchanged. Supported names (replace the
example version with the stable build version):

- `Git Khronos_0.2.3_x64-setup.exe`
- `Git Khronos_0.2.3_x64.dmg`
- `Git Khronos_0.2.3_aarch64.dmg`

Signing creates only `<package>.sha256.minisig` beside the file. The task
verifies the signature against the pinned key and rechecks the package
before placing it. It refuses to overwrite a signature. Keep the two
files together; never rename them. No upload occurs.

## Recipient: verify before opening

From a trusted checkout on Linux or macOS with Task, Python 3 and
Minisign installed, use the matching command. No signing key is needed.

```bash
task verify -- windows './Git Khronos_0.2.3_x64-setup.exe'
task verify -- macos './Git Khronos_0.2.3_aarch64.dmg'
```

Require exit zero and compare the version with the one you intended to
download. The public key comes from the trusted checkout's
`packaging/debian/updater-publisher.key.pub`, not from the package.

For independent verification with Minisign, the signed message is one
UTF-8 checksum line: lowercase SHA-256, two ASCII spaces, the exact base
filename and one LF. No path, BOM or CR. From the package directory with
an independently trusted raw Minisign public key and GNU sha256sum:

```bash
set -eu
name='Git Khronos_0.2.3_x64-setup.exe'
line=$(mktemp)
trap 'rm -- "$line"' EXIT
sha256sum -- "$name" > "$line"
minisign -V -H -p "$trusted_public_key" -m "$line" -x "$name.sha256.minisig"
```

A direct Minisign check against the installer instead of the checksum line
will fail. The detached signature is not a Debian updater signature.
