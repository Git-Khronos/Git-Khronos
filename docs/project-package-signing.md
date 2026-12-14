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

Run one command in a terminal:

```bash
task sign -- windows
task sign -- macos
```

Paste the package path without quotes, then the approved lowercase SHA-256.
Enter the signing passphrase only at the hidden prompt. Alternatively,
supply the path and digest as arguments, for example:

```bash
task sign -- windows "$package" "$approved_sha256"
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
