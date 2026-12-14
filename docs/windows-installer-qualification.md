# Windows installer release gate

Status: **not qualified**. [Issue #63](https://github.com/Git-Khronos/Git-Khronos/issues/63)
remains open. The default Windows CI checks exercise Git core behavior
and package inputs, not an installed application. Linux, WSLg and renderer preview runs cannot satisfy this
gate.

See [project checksum signatures](project-package-signing.md) for independent
verification. They do not satisfy the Authenticode gate below.

## Hosted application checks

The [native desktop smoke workflow](../.github/workflows/native-desktop-smoke.yml)
uses Windows Server 2025 x64 and Windows 11 ARM64. Each runner must match
its Rust host, exercise Git core against a temporary repository, then
build a local executable without an installer. The Git test checks stage,
commit and branch state directly; it does not click those actions in the UI.
The Windows probe tracks the executable hash and WebView2 browser and
renderer descendants. It looks for a top-level window owned by the
launched PID with an enabled, visible **Open repository** button. It
requests close on that specific window using UI Automation and requires
a normal process exit. A noninteractive session fails
the probe. Neither runner is Windows 11 Pro x64.

The first [Server](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49378942680/job/151971975932)
and [ARM64](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49378942680/job/151971975412)
runs on `fe4871af` reached a window and WebView2 158.0.4370.61, but
neither process exited within 15 seconds of the close request. This
observation alone does not distinguish an application issue from a probe
targeting the wrong window or closing during startup.

The [next x64 check](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49382275803/job/151983862713)
identified a concrete probe problem: `Process.MainWindowHandle` selected
`org.gitkhronos.desktop-siw` with zero buttons. On [Windows 11 ARM64](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49382275803/job/151983862907),
the same lookup selected the actual Git Khronos window and the process
closed normally. Do not rely on the first handle or on a renderer process
alone to establish UI readiness.

The corrected probe on `23a7556d` passed on both hosts. Each run
observed the enabled Open repository action in a Tauri window, a
WebView2 158.0.4370.61 renderer and a normal close.

| Hosted build | Local executable SHA-256 |
| --- | --- |
| [Windows Server 2025 x64](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49386301848/job/151998166364) | `ebb597f40f3ddfe287fe6acea697b9b109b28e5ebeb579e850a2480d672ade6a` |
| [Windows 11 ARM64](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49386301848/job/151998166069) | `f7baf64bf740b2ceb735c053d5d57f4e987d1f33a0f2ab1d6affad993f9f65e4` |

The separate [x64 NSIS inspection](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49378988424/job/151972150962)
on the same revision passed the expanded notice checks. Installer SHA-256
was `59f5e8671a31c8f635f5eb5154ea0edf95ce31f660c66d4b13e0c02f1f9e4084`;
the bundled application matched its input
`73e1ca3c0f07a0d86cb89b107d996797bc50a9ffd03246da1d84da9a768ce39b`.
It was a different build from the window probe. The installer was
neither run nor published.

## Proposed first support matrix

Qualify the native x64 installer on fully patched Windows 11 Pro 25H2 and
26H2, with a standard user and the production WebView2 runtime. Record the
edition, build and revision, architecture, WebView2 version, and Git for
Windows version in every receipt. Treat this as a proposed qualification
matrix, not a statement of current support. Recheck
[Microsoft's Windows release information](https://learn.microsoft.com/en-us/windows/release-health/windows11-release-information)
before publishing. Windows 10, ARM64, Server, and untested editions or
installer formats are outside this first qualification.

Prefer one installer format for the first gate, the release-configured x64
NSIS bundle, and test the same WebView2 provisioning mode advertised to users.
The [Tauri Windows installer guide](https://v2.tauri.app/distribute/windows-installer/)
describes the bundle and WebView2 options. Do not silently substitute a
developer installation, another bundle, or an already configured desktop.

## Package notice preflight

Run **Windows package notice preflight** on the exact candidate revision.
It builds the production renderer on a disposable Windows Server runner,
fetches locked MSVC target dependencies and runs the same pre-bundle hook
as Tauri. Check the source revision, Rust host and target, both catalog
hashes and the WebView2 Rust binding notices in the log. The separate
signature job tests the verifier on a fixture. Neither job qualifies
Windows Server as a desktop target.

Keep the exact notice bytes when checking out on Windows. The source
availability notice for selectors and retained upstream license files
are pinned by SHA-256. Do not repair a mismatch by normalizing the notice
in the verifier. Check the installed payload for the actual notices and
review the separate loader and runtime terms before signing.

The shared pre-bundle hook checks each frontend notice against the
reviewed package version, license and text digest in
`tools/frontend-notice-pins.json`, including separate checks for the
supplement and vendored helper. The bundler may reorder whole blocks;
do not infer equivalence or a change in terms from gzip hashes alone.
Within one build, still require byte-identical catalogs in the installer.

For x64 MSVC, the Rust catalog's `webview2Loader` record identifies the
static library in the binding crate, separately from its MIT notice.
The NSIS inspection checks the same digest in the single Cargo build
script output and compares that record with the catalog shipped in the
installer. Use a fresh release target directory. If the digest changes,
repeat the [SDK comparison](provenance/third-party-code.md#windows-x64-webview2-loader-input-63)
and review its terms before updating the pin. Absence of a separate loader
DLL in the installer does not establish absence of the static library.

### Disposable NSIS inspection

For an explicit packaging rehearsal, dispatch the same workflow with
`inspect_nsis=true`. This adds a locked release build without bundling,
followed by a separate NSIS bundle step. The bundle-only overlay
`packaging/windows/nsis.conf.json` uses Tauri's
[resource mapping](https://v2.tauri.app/develop/resources/) to place the
project license, attribution file, both generated catalogs and four
[installer notices](provenance/third-party-code.md#windows-installer-components) in `notices/`.
A plain build without this overlay does not prove that the files shipped.

For this single-format NSIS profile use Tauri's
[`--no-binary-patching`](https://v2.tauri.app/reference/cli/#bundle)
when bundling. Otherwise the packager can rewrite the executable to
indicate the installer type, changing its digest and invalidating an
existing signature. This selection forgoes per-format updater behavior;
revisit it before supporting multiple Windows installer formats. Record
the application hash before bundling, then require both the remaining
release file and extracted application to match that exact hash.

Only run this on a clean, disposable Windows runner. The inspection reads
the freshly built unsigned installer with 7-Zip, records its SHA-256 and
the extracted file hashes, then compares the executable and original four
notices with the build inputs. The other four notices, five DLLs and
wizard image must match [reviewed hashes](../packaging/windows/nsis-inputs.json).
Require the generated uninstaller and record its hash without comparing
it to a fixed input. Reject any other extracted file. This checks files
visible to 7-Zip, not the bundler download, embedded compression code,
static dependencies or SDK terms. It does not run the installer or upload the
package. A match proves neither installation paths nor a complete SBOM.
This is not a signing job; never publish the rehearsal output.

The separate [private project handoff](project-package-signing.md#windows-no-paths-or-checksums-to-enter)
requires installation mode and a one-time delivery certificate on main.
It smoke-tests the pre-install executable, runs the installed workflow
below, then delivers only encrypted installer bytes and a public receipt.
Inspection-only mode never installs or delivers a package. Neither mode
grants release approval.

#### Verified rehearsal, not Windows 11 acceptance

The [Windows Server 2025 x64 rehearsal](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49209871260)
at `6b69783ea3dc38a5ad0571c49e17841555ad762c` passed. The previous
[inspection failure](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49207407267)
was a lookup error. In the pinned Cargo 1.100.1 layout, the build script
compiler, script execution and library each have an output directory.
The verifier requires a single script execution unit and matches its
static loader against the SDK pin and Rust catalog.

| Unsigned rehearsal output | SHA-256 |
| --- | --- |
| NSIS installer | `192105f73e871a59c72ad1f8f98eb007060f3e6e8c903dd63b19e1a3f903c5b0` |
| Application before bundling, after bundling and inside NSIS | `e01b38dfebd433c8195da1385f0cc0ce1c2367deab9179abd7c79adfc3a3665e` |

Both catalog hashes matched the separate [preflight](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49209870408)
at the same commit. The installer copies of `LICENSE` and
`THIRD_PARTY_NOTICES.md` matched the Windows checkout with CRLF endings.
Neither the installer nor the application was launched.

A subsequent comparison matched all six installer helpers from that log
to the [upstream release files](provenance/sources.md#windows-installer-input-identification)
by SHA-256. That package predates the four added installer notices and
does not satisfy the expanded check.

The [expanded rehearsal](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49241593553/job/151489193162)
at `578a8efd` passed the 16-file check, including all four additional
notices. The unsigned installer SHA-256 was
`2d8e2cecf5b3273c5bd82818c2aa2955bd59ddf717a388861e6695a23787411b`.
The original, post-bundle and extracted executable hashes all matched
`9622d729b53c732d602b85baa5dc48147543198309bc776663dcda3e59578e47`.
These are not publisher pins or results for a later build.

### Disposable installed workflow

Dispatch **Windows package notice preflight** on `dev` or `main` with
only `install_rehearsal=true`. Leave inspection-only mode unchecked and
the delivery certificate empty. This mode builds and inspects a new NSIS
installer in the same Windows Server 2025 x64 job. It accepts no installer
path or URL, uploads no package and does not test a previously signed file.

The [runner](../tools/rehearse-windows-install.ps1) checks the source,
run, attempt and hashes before silent installation. It expects no previous
installation, checks the per-user registration, executable and notices,
then launches the installed Start menu shortcut. The
[UI probe](../tools/windows-owned-checkout.ps1) looks for the fixture's
unique commit and both modified files before staging just one. After the
window closes, Git must confirm the index, branch, HEAD and working files.
The same checks run again after uninstall, along with checks for leftover
shortcuts, binaries and uninstall registration.

Keep the job log with the source and installer hashes. A pass exercises
the installed workflow on Server, not publisher identity, a standard-user
Windows 11 session, or the exact bytes from a separate signing handoff.

The [first install](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49410360968/job/152083645958)
launched the expected executable but the probe timed out looking for the
picker among top-level windows. The [rerun](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49413601455/job/152095202823)
at `b4ba3e440a285939acd3983e5e252085bb43ff62` also searched under the
disabled application window. It found the enabled picker and passed on
Server 2025 Datacenter build 26100 with Git 2.56.1.windows.2.
Only `selected file.txt` was staged; `control.txt` stayed modified but
unstaged. Git confirmed both states before and after uninstall.

| Installed rehearsal artifact | SHA-256 |
| --- | --- |
| NSIS installer | `44b5a1f4b14b200d801d7424b404caf2424f084927457d4fc7b685cc0b3393e5` |
| Installed application | `489736bec670b7489b7b4a249d286413f06928d6230803224935f56bbb8f9ca5` |
| Installed uninstaller | `958bb733428bd8c98ef70a181b47e8cce8ded9fa19731528d3da104b25375470` |

## Identity and signing

1. Build on a pinned Windows runner from a reviewed commit and locked
   dependencies. Retain the source identity, target, toolchain, installer
   version, and payload manifest.
2. Sign in a protected publisher environment, separate from ordinary CI.
   Record the approved publisher identity and certificate policy through an
   independent release record. Never take the expected signer from the
   installer itself.
3. Before executing the installer, check its SHA-256 against the authenticated
   release record. Verify its timestamped Authenticode signature with the
   Windows SDK (for example, `signtool verify /pa /all /v /tw <installer>`).
   Treat warnings, missing timestamps, unexpected signers, and trust
   failures as a closed gate. Use the same policy for installed executables
   expected to carry signatures. See [Microsoft SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool).
4. Record the installed executable hashes and compare them to the signed
   payload manifest. A matching version number or a valid signature from an
   unapproved signer is not an identity check.

### Read-only identity check

From a trusted checkout on Windows, use the absolute path to the
installer and then repeat for each signed installed executable. For
each file obtain its approved SHA-256 and the SHA-256 of the publisher's
DER-encoded leaf certificate independently of the download. Supply the
version of the trusted x64 Windows SDK installed on the test machine.
Use a new receipt path for each run:

```powershell
$ErrorActionPreference = 'Stop'
$receipt = & ./tools/check-windows-signature.ps1 -FilePath $exe `
    -FileSha256 $approvedFileHash -SignerCertificateSha256 $approvedCertificateHash `
    -SdkVersion $sdkVersion -Verbose 4> $verificationLog
$receipt | Set-Content -LiteralPath $receiptPath -Encoding utf8
```

Require success, retain the verbose SDK log and check the receipt against
the release record. The script holds the file open for reading, checks
its digest and the embedded signer selected by Windows, requires a
timestamp certificate, runs SignTool for all signatures and rejects
warnings. It rejects catalog results. It does not pin every additional
signer on a multiply signed file: review every signature in the log and
stop on any unapproved identity. It neither installs nor launches the
file. Recheck if the file or path changes after the handle closes.

The [Windows Server 2025 fixture](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49312810056/job/151734643810)
at `105133f8` verified the runner's signed Git for Windows executable
using SDK 10.0.26100.0 with zero warnings and errors. It rejected a wrong
file hash, wrong certificate hash, missing SDK and unsigned file. The
fixture derives its own expectations solely to exercise the checker;
it supplies no independent publisher evidence for Git Khronos.

## Owned native install journey

Restore a clean, licensed and owned Windows VM snapshot for each matrix
entry. Retain its image provenance and updates. Use the shared
[owned checkout test](macos-package-qualification.md#owned-checkout-test)
in Git Bash for the Git checks below. Do not install on a user's
desktop. Keep the fixture repository outside the installation directory.

1. Install the exact signed archive as a standard user using the advertised
   installation flow. Record the install result, installed launcher, payload
   path and hashes, and the WebView2 version. A runtime prerequisite that
   cannot be supplied by the documented flow fails the gate.
2. Launch from the installed Start menu entry. Open an owned local repository
   through the native picker, verify its exact checkout and graph, then
   stage a single modified tracked file via the visible native control.
3. Use stock Git to verify the exact staged path and blob, unchanged HEAD,
   unchanged working files, and untouched control file. Quit the app normally.
4. Uninstall using the registered Windows entry. Independently check removal
   of the app executable and launcher, no app process left running, and the
   original repository, working files and staging still intact. Document
   any intentionally retained preferences. Do not remove the shared WebView2
   runtime as part of this test.
5. Retain the signed archive and its checksum, signer and timestamp
   verification, installed hashes, VM and tooling versions, native journey
   evidence, and uninstall result. Publish only the already-qualified bytes.

### Match the shortcut, process and uninstall result

Use PowerShell 7 on the clean test VM. Retain the launch receipt outside
the application directory. Obtain the expected executable hash from the
independently approved release record. Use absolute paths to the installed
executable and its Start menu Programs shortcut, not a desktop shortcut.
Run the [signature check](#read-only-identity-check) first.

1. With no existing app process, record `$before = [datetimeoffset]::UtcNow`
   immediately before the Start menu click. Identify the visible window's
   owning PID in Task Manager; do not select a WebView2 child. Use it as
   `$windowPid` in the same shell:

   ```powershell
   $ErrorActionPreference = 'Stop'
   $launch = & ./tools/check-windows-launch.ps1 -Executable $installedExe `
       -Shortcut $startMenuLink -ProcessId $windowPid -NotBefore $before `
       -FileSha256 $approvedExecutableHash
   $launch | Set-Content -LiteralPath $launchPath -Encoding utf8
   $launchHash = (Get-FileHash -LiteralPath $launchPath -Algorithm SHA256).Hash
   ```

2. Check the recorded paths, start time, PID and digest. Keep this receipt
   and its original digest unchanged. Complete the checkout test, quit
   normally and uninstall through Windows. Then use that same receipt:

   ```powershell
   & ./tools/check-windows-launch.ps1 -LaunchReceipt $launchPath -ReceiptSha256 $launchHash
   ```

Retain both outputs. Never recalculate the expected digest after uninstall.
A shortcut with arguments, a stale PID, a different
executable path or a digest mismatch fails the launch check. The removal
check requires both recorded paths to be gone and no process named
`git-khronos` to remain. It does not search for other shortcuts, inspect
the uninstall registration or validate repository contents. Check those
separately. The tool observes the process and link, not the click itself;
it never launches, modifies or removes the application.

The [Server 2025 fixture](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49318546257/job/151755101216)
at `3fa93c15` matched a temporary link to the test process. Windows
reported `pwsh.EXE` for the process and `pwsh.exe` for the shortcut.
The checker compares paths without regard to case and verifies the hash
of each distinct spelling. It rejected stale, mismatched and surviving
fixtures and a changed receipt. The removal command used synthetic absent
paths. No Start menu entry was created or application installed.

No signing credential, signed Windows archive, or owned Windows VM result
was used to draft this gate.
