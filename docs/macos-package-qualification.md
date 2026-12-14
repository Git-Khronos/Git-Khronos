# macOS distribution check (#93)

**Not qualified.** Proposed first matrix: macOS 26 on native Intel
(`x86_64`) and Apple Silicon (`arm64`), using one Developer ID disk
image per architecture. This does not declare support. Add a clean run
for every other advertised OS and architecture before claiming it.

See [project checksum signatures](project-package-signing.md) for independent
verification. They do not satisfy the Developer ID or notarization gates.

## Checking the Rust notices

Run [macOS notice diagnostics](../.github/workflows/macos-notice-review.yml)
from Actions on the proposed commit. Check **both job summaries**: green
means the inspection completed, not that packaging is allowed. The jobs
use the packaging collector in memory. A missing-file report is a warning
in this diagnostic only; the package build still fails without a complete
catalog. The counts cover normal and build dependencies, not an app SBOM.

At [7c8aaaf3](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49314582408)
both native checks ran on macOS 26.7.3 with Xcode 26.6.
[Intel](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49314582408/job/151740979832)
found 13 missing notices among 383 packages and
[Apple Silicon](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49314582408/job/151753232580)
found the same 13 among 382. All names and versions matched the Linux
cross-check. See the [archive and upstream revision checks](provenance/sources.md#macos-rust-notice-review-93)
before reviewing replacement versions or proposing any notice exception.

## Native application smoke

The [hosted desktop workflow](../.github/workflows/native-desktop-smoke.yml)
tests a local executable on both architectures. It checks the Rust host,
runs Git core's stage, commit and branch scenario on an owned checkout,
then builds with `--no-bundle`. The probe requires the Mach-O architecture
to match the runner, observes a normal on-screen window belonging to the
launched PID, requests termination and checks for normal exit. It compares
the executable hash before and after the probe. It does not assert rendered
content, automate the Git workflow through that window or test Gatekeeper.

The [notice rerun](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49378995851)
on `fe4871af` reported the same 13 missing notices on both architectures.
The first application probes failed before launch because the harness
passed the binary path as a `lipo -verify_arch` argument. The corrected
check compares `lipo -archs` output with `uname -m`.

Both macOS 26.7.3 jobs on `23a7556d` passed the Git scenario, visible
window check and normal termination. These hashes identify only the
local builds, not a signed or notarized package.

| Architecture | Local executable SHA-256 |
| --- | --- |
| [Intel](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49386301848/job/151998165425) | `826aaaf7d77a195cfadabd70c4290b9c73e0da3f367a76368d574e3dacc434b4` |
| [Apple Silicon](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49386301848/job/151998166290) | `5af1ca9084ceb9e9c6619f5fdd0f9b85cb1a06faf3c0fe43c477ab82d8cebe30` |

## Before distribution

- Resolve the [objc2 notice and SDK review](https://github.com/Git-Khronos/Git-Khronos/issues/93)
  first. Do not remove the packaging hook or use a catalog from another
  platform. Check that the
  actual application contains the reviewed notices, source information
  and license, not just that those files exist on the builder.
- On the same commit, run both [native preflights](production-readiness.md#native-terminal-checks-on-macos-104).
  Passing library tests do not establish that the packaged window opens.
- Keep the final signed and stapled DMG, signed app executable digest,
  bundle version and identifier, target architecture, source commit,
  builder and toolchain details, approved Team ID and notarization
  submission record. Review the notary result and resolve warnings.
  Record the final DMG SHA-256 **after** stapling. Do not assume it
  equals the digest submitted to the notary.

## Automated identity checks

Use a reviewed copy of [the verifier](../tools/check_macos_identity.py)
outside the download, with Xcode tools available. Supply the Team ID,
target, version and both lowercase SHA-256 values from the approved release
record, **not** from the download. Run the first command before opening
the DMG. Run the second after copying the app and ejecting the volume,
before launching it. Stop on any error.

```bash
/usr/bin/python3 -I tools/check_macos_identity.py image "$dmg" \
  --team "$team" --arch "$arch" --sha256 "$dmg_sha256"

/usr/bin/python3 -I tools/check_macos_identity.py app "$app" \
  --team "$team" --arch "$arch" --sha256 "$executable_sha256" --version "$version"
```

The first check verifies the signed image and stapled ticket, not its
contents. The second requires a signed Git Khronos bundle with the expected
version and a single executable architecture matching the test process.
Neither command launches the app, changes quarantine, checks the notary
submission record or proves that Gatekeeper permits first launch.

The [native fixture run](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49316820908)
on Intel macOS 26.7.3 with Xcode 26.6 accepted the signed universal
CMake app but rejected its unsigned disk image. It also rejected wrong
team, digest, version, identifier and architecture inputs. The separate
MacVim image passed signature and stapled ticket checks and failed with
a different Team ID. These [test inputs](provenance/sources.md#macos-identity-fixture-93)
exercise the verifier, not the Git Khronos release or first launch.

## First launch

Use a fresh, owned Mac or licensed guest on Apple hardware for each row.
Record the build from `sw_vers`, `uname -m`, and `git --version`. Start
with no previous install, running instance or prior approval. Use a
standard user with stock Gatekeeper settings. Download the final image
through Safari from the controlled distribution endpoint. Require the
normal download quarantine; do not strip it, override a denial or launch
the binary directly. Record the download and first-open result.

1. Compare `shasum -a 256 "$dmg"` with the independently approved
   release record. Require `codesign --verify --strict --verbose=2 "$dmg"`
   and `xcrun stapler validate "$dmg"` to succeed. Check the image signer
   using `codesign -dv --verbose=4 "$dmg"` against that record, not a
   value derived from the download.
2. In Finder, open the disk image, copy the app to the intended
   Applications folder and eject the image. Set `app` to the installed
   bundle path. Require `codesign --verify --deep --strict --verbose=2 "$app"`
   and compare `codesign -dv --verbose=4 "$app"` with the approved
   Developer ID, team and `org.gitkhronos.desktop` identifier. Use
   `CFBundleExecutable` from `Contents/Info.plist` to locate the binary
   under `Contents/MacOS`. Match its SHA-256 to the approved executable,
   and its `lipo -archs` output to the target.
3. Double-click the installed app in Finder. Require a normal first
   launch without an exception. Confirm the visible window belongs to
   the installed executable, not the mounted volume, a development
   server or an old process. Check the process architecture in Activity
   Monitor. An Intel process under translation is not an ARM result.
4. Perform the owned checkout test below. Retain the identity and
   checkout results with the exact image and a dated pass/fail for each
   row. Missing evidence is not a pass. Any rebuilt image needs a new run.

See Apple's [packaging guide](https://developer.apple.com/documentation/xcode/packaging-mac-software-for-distribution)
and [notarization guidance](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution).

## Owned checkout test

Run in a fresh Bash shell on the test machine (Git Bash for Windows).
Keep this shell open. Use an ordinary test profile without custom Git
filters, templates, hooks or repository environment overrides. The
fixture lives outside the application. No network or account is needed.

```bash
set -euo pipefail
fixture=$(mktemp -d "$HOME/Khronos test.XXXXXXXX")
repo="$fixture/owned checkout"
git init -q -b main "$repo"
cd "$repo"
git config core.autocrlf false
printf 'original\n' > 'selected file.txt'
printf 'control\n' > control.txt
git add --chmod=-x -- 'selected file.txt' control.txt
git -c user.name=Tester -c user.email=tester@example.invalid \
    -c commit.gpgsign=false commit -qm 'Owned baseline'
head=$(git rev-parse HEAD)
original_control=$(git rev-parse HEAD:control.txt)
printf 'selected edit\n' > 'selected file.txt'
printf 'other edit\n' > control.txt
selected=$(git hash-object --no-filters 'selected file.txt')
control=$(git hash-object --no-filters control.txt)
printf 'Checkout: %s\nHEAD: %s\n' "$repo" "$head"
git status --short
```

Open that folder through the **installed app's folder picker**. Match
the branch, commit and both unstaged edits. Stage only `selected file.txt`
with the visible file control. Leave the other edit unstaged. Do not use
a terminal to stage the edit. Back in the same shell:

```bash
verify_checkout() (
  set -euo pipefail
  cd "$repo"
  test "$(git symbolic-ref HEAD)" = refs/heads/main
  test "$(git rev-parse HEAD)" = "$head"
  test "$(git hash-object --no-filters 'selected file.txt')" = "$selected"
  test "$(git hash-object --no-filters control.txt)" = "$control"
  expected_index=$(printf '100644 %s 0\tcontrol.txt\000100644 %s 0\tselected file.txt\000' \
      "$original_control" "$selected" | git hash-object --stdin)
  actual_index=$(git ls-files --stage -z | git hash-object --stdin)
  test "$actual_index" = "$expected_index"
  expected_status=$(printf ' M control.txt\000M  selected file.txt\000' | git hash-object --stdin)
  actual_status=$(git status --porcelain=v1 -z --untracked-files=all --ignored | git hash-object --stdin)
  test "$actual_status" = "$expected_status"
  printf 'Verified HEAD %s, staged %s, working control %s\n' "$head" "$selected" "$control"
)
verify_checkout
```

Run the function as a standalone command, not inside a conditional that
suppresses Bash error handling. The first comparison of NUL-delimited
records checks the entire index (paths, modes, stages and object IDs).
The second requires exactly one unstaged control edit and one staged
selection, without additional untracked or ignored files.

Quit normally. Confirm the process exited. Remove the test installation
through its normal OS mechanism and repeat `verify_checkout` in the same
shell. Retain both results. A fixture check proves Git state, not the
source of the user action; retain the corresponding UI observations.
