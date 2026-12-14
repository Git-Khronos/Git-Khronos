# Application updates

Status: [0.1.11](https://github.com/Git-Khronos/Git-Khronos/releases/tag/v0.1.11)
is the published, publisher-signed Debian release as of 2026-12-02.
The live feed and both publisher signatures verified. On a disposable Ubuntu
26.04 XFCE desktop, exact installed public 0.1.10 verified and installed
0.1.11 through the app and a real OS authorization prompt, then restored the
workspace on relaunch. Dismissing an earlier authorization left 0.1.10 intact
and allowed manual retry. Separate [installed VM evidence](#installed-upgrade-and-interruption-after-dpkg-starts)
covers automatic installation and a pre-unpack interruption. See
[production readiness](../production-readiness.md#december-stabilization-gate--2026-12-02)
for the archive identities and remaining gates. The earlier
[app-driven WSL rehearsal](#published-018-and-app-driven-wsl-rehearsal)
used a development baseline and remains historical evidence.

## User-facing requirements

- Provide an application-level **Updates** menu entry with a manual check and
  explicit download/install controls. It must work without an open repository.
- With a repository open, searching the command palette for **Application
  Updates** or **check for updates** opens the same dialog. Opening it does
  not check for updates or change automatic consent.
- Provide an **Enable automatic updates** setting, disabled by default. Turning
  it off must not remove manual checks or install an already downloaded update.
- Automatic mode may check/download/verify in the background and install only at
  an explicitly safe application lifecycle boundary. It must not interrupt Git
  operations, terminal work, or unsaved editor intent. Restart requirements and
  any OS authorization must be disclosed before enabling it.
- Show installed/available versions, progress, no-update results, retryable
  failures and restart-needed state. Never report successful installation from
  a successful download alone. Do not replay an uncertain installer invocation.

## Trust and native authority

- Use signed packages verified against an application-pinned publisher key.
  Missing publisher configuration must make installation unavailable with a
  clear explanation, never accept the server's own key as trust establishment.
- Production checks/downloads use the configured official HTTPS source. Test
  endpoints and ephemeral keys must be isolated from distributable release trust.
- Require a signature-bound artifact version and reject a manifest/version
  mismatch or downgrade. A valid old package signature alone is not proof that
  it is the newly announced version.
- Private signing keys must not enter source control or frontend configuration.
  Publishing signed assets and managing release secrets are separate release
  operations; implementing this feature does not authorize a release.
- Native state owns the offered update, verified bytes, install intent and actual
  installer outcome. The renderer cannot submit arbitrary package URLs or paths
  as an installation capability. Manual/automatic modes share these gates.
- Debian/RPM installation must preserve package-manager ownership and use OS
  authorization. The application must not collect administrator passwords or
  silently try another privilege mechanism after authorization is cancelled.

## Verification requirements

Exercise manual and automatic modes, opt-out during pending work, malformed or
missing manifests, same/older versions, failed downloads, invalid signatures,
wrong package formats, concurrent Git/terminal work, stale UI completion,
installation refusal/uncertainty and restart handling. Retain actual package
hashes and distinguish installed-host testing from extracted-package fixtures.
Do not run a privileged installer or modify the developer's installed app merely
to test the updater; use explicit owned fixture adapters for unsafe boundaries.

## Implementation research

The current Tauri updater candidate supports signed update verification and
Debian/RPM formats in addition to AppImage/macOS/Windows. Its default Linux
privilege fallbacks need review against the no-password-collection requirement.
The verified upstream candidate is `tauri-plugin-updater` 2.14.1. It provides
cached-byte verification and a `requireSignedVersion` policy. The installed
workspace Tauri CLI 2.12.1 supports `signer sign --app-version` for version-bound
signatures; this was checked locally with `--help`, not inferred from old docs.
The `cargo tauri` subcommand is not installed here; use the workspace's
`pnpm exec tauri` CLI. The desktop manifest now pins updater 2.14.1 with the
existing native-TLS stack, without granting guest JavaScript updater permissions.
The initial desktop `cargo check` passed. Cargo added six packages without
upgrading or removing existing locked packages; their canonical repositories and
MIT/Apache-2.0-compatible license expressions were verified from Cargo metadata
and retained at `target/local-review/updater/new-dependency-provenance.json`.
The native runtime, typed commands/events and deferred Updates dialog are now wired.
Later checkpoints below cover packaged runtime qualification.
See [sources](../provenance/sources.md) for primary references. Implementation
must remain independently designed; upstream code is not an implementation
transcription specification.

## Native policy implementation checkpoint

`application_update_model.rs` now owns the runtime policy, separately from the
native transport/installer and the renderer. Application-level Updates entries
are present in the main menu and welcome launcher. Manual checks and explicit
download/verify/install do not require automatic consent. The native preference
is opt-in, persisted atomically, and never duplicated in renderer local storage.
The background scheduler checks every six hours after opt-in when it has no
verified package awaiting a decision. A check cannot replace a verified package
just because automatic mode was enabled or re-enabled, or while an authorized
update is waiting for idle native work. An explicit manual check can replace
the current offer. Automatic installation still requires a current
automatic-origin lease and an idle native activity snapshot.
Linux package installation does not forcibly exit this window. Windows checks
and signature verification are wired, but self-installation is deliberately
unavailable until a safe restart boundary is implemented. That platform work
remains part of the requested capability, not a completed substitute.

Current source validation includes policy, real signature/version-binding,
bounded owned-loopback response consumption, real signed inert Debian metadata,
and receipt-admission fault tests. Public fixtures are independently generated
under `application_updates/fixtures`; no private key is committed and no test
invokes a privileged installer. Renderer coverage exercises manual flow with
automatic mode off, confirmed preference state after refusal/lost reply, absent
trust, one-shot install and stale dialog control retirement. These results are
not packaged updater, privileged-installer, Windows or macOS acceptance.

The production builder uses a compile-time
`GIT_KHRONOS_UPDATER_PUBLIC_KEY` (public verification key, never a private key).
Local Debian packaging defaults to the checked-in official public key in
`packaging/debian/updater-publisher.key.pub`; keep it in sync with the release
configuration when rotating publisher trust. Release qualification still
requires the key explicitly. An intentionally empty local build override
preserves the missing-trust test path.
Without this key the UI clearly reports unconfigured trust and cannot check,
install or enable automatic updates. Native status may also be slow or unavailable:
the dialog keeps **Refresh status** and the fixed **Browse official releases**
action available without waiting for that status. Browsing opens the official site;
it does not install anything or enable automatic updates. If a refresh fails
after a known status, the dialog labels it as last known and blocks new checks,
downloads, installations and opt-in until a valid native reply or event arrives.
The user can still turn off a previously confirmed automatic preference.
For a verified package that cannot be installed yet, native status explains
the current blocker separately from the earlier outcome: open editors, diff
or merge tools, terminal sessions, Git work, or unavailable system package
authorization. The button stays disabled until native readiness changes.
An older read or action reply cannot override a newer valid native event at the
same revision. Native activity can change whether installation is available
without incrementing the update model's revision, so a newly started poll can
still report that the app is idle again. The release publisher must separately
configure this key, sign artifacts with version-bound signatures and publish
`latest.json` at the approved official release endpoint. An encrypted publisher
key has been generated locally, but neither the key nor the manifest is
provisioned in the public release workflow. Debian Task build
receipts now bind the public-key fingerprint as well as source/output hashes,
so enabling, rotating or removing trust cannot reuse an older compiled binary.


The OS adapter must persist a prepared receipt before accepting it and invoking
an installer, then recheck its still-current offer and native-idle state.
An uncertain receipt blocks replay across restart. Disabling automatic mode
immediately revokes future automatic intent even if saving preferences fails;
it never discards an already accepted install's actual outcome. Enabling requires
confirmed preference persistence. Rename/flush uncertainty is reported rather
than represented as proof that no preference write occurred.

## Exact-artifact checkpoint and remaining qualification

The first local unconfigured-key Debian candidate passed 44 focused native and
272 full environment scenarios (the latter includes the former). Its SHA-256 is
`f44a6066d6e47062e1ec36193f88a7876233e6d3da4ffa8f8306f2f63847ff67`.
This proves the missing-trust UI/backend refusal path and existing native
workflows for that artifact, not a privileged updater installation or other
platforms. A Python-only pre-click readiness correction was required; the first
failed report is retained separately. No click or uncertain write was replayed.

Subsequent source refinements address compact layout/menu regressions,
indeterminate progress, no-repository entry coverage, bounded inspector process
groups, Debian authorization refusal and installer-worker failure. They require
a newly built/qualified artifact; the earlier artifact's result must not be
presented as qualification of these later source edits. Publisher trust/release
configuration, Windows safe self-installation and other platform acceptance
remain pending.

Restart reconciliation also requires native package-database proof for Debian
and RPM. A running binary cannot substitute for missing or unconfigured package
state. Pending receipts are inspected off-thread on startup; confirmed retirement
while already running that version resumes checks without a second restart.
Unconfirmed persistence continues to block replay. Tests reproduced both the
missing-database fallback and second-restart problem before fixing them.
The controller tests now pass real signed inert Debian payloads through the
production download verifier and state settlement. They verify that opt-out
keeps the accepted bytes available for an explicit manual install, that a
signed package with incorrect metadata never becomes ready, and that a
retired read cannot attach bytes to a newer offer. These tests do not start
HTTPS delivery or invoke an installer. Cross-installation receipt ownership,
public feed qualification and remaining platform install/restart acceptance
still need verification.

The rebuilt Debian checkpoint containing the restart reconciliation passed all
272 extracted-package native environment scenarios. Debian SHA-256:
`476ff5a913b25079c7d21e5e7b0bfd7b6bb8f5388004b7dbfe23012227f7dc76`.
This also rechecks the packaged menu and native fail-closed behavior without a
publisher key. It does not qualify a live signed download or privileged install.

## Preparing signed Debian release assets locally

A release-key custodian should keep the encrypted private key and its passphrase
outside Git and arrange separately protected recovery copies before distributing
builds that pin the public key. Never commit the private key, pass it on a command
line, or put it in the build environment. Set `GIT_KHRONOS_UPDATER_PUBLIC_KEY`
from the public key when building; the Debian build receipt binds that value to
the resulting package. Check the release version, pinned key, and exact-artifact
qualification before signing. Provide the passphrase through the signer's
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` environment only for the signing process.

For the Ubuntu release artifact, run `pnpm nx run desktop:package-ubuntu`
on Ubuntu 22.04 amd64. The task records the completed build receipt at
`release/.git-khronos-package-build.v1.json` under the selected Cargo target
directory only after the package and its Jammy ABI have been checked. A generic
local Debian build is useful for testing but is not a substitute for this
release build.

Retain the package build receipt and the completed native environment report
alongside the exact package. For a publisher-key-enabled Debian build, the
report must include the configured-trust scenario
(`GIT_KHRONOS_NATIVE_EXPECT_UPDATE_TRUST=1` selects its expected outcome).
Before preparing assets for publication, run the strict preflight. It also
requires the Jammy build profile, an **installed** environment report with
passing initial and final Git integrity checks, and matching hashes for the
installed executable and desktop entry. It repeats the release ABI check on a
private snapshot of the exact package and matches its version to the running
version in the report:

```sh
QUALIFIED_PACKAGE_SHA256=$(node tools/check-debian-update-evidence.mjs \
  --release-package "$PACKAGE" "$BUILD_RECEIPT" "$NATIVE_REPORT" "$PUBLIC_KEY_FILE") || exit 1
```

These are operator-owned local records, not signed provenance attestations.
For a local test build only, omit `--release-package` to check the matching
build and runtime evidence without asserting installation or the Ubuntu ABI.
An extracted-package report cannot qualify a release. The release stager
separately verifies the actual package bytes.

After offline staging, you can rehearse manifest consumption using the real
updater library in a mock app runtime. Supply the prepared assets, the same
public key, the qualified digest and an older baseline version:

```sh
GIT_KHRONOS_STAGED_RELEASE_DIR="$STAGED_DIRECTORY" \
GIT_KHRONOS_STAGED_PUBLIC_KEY="$PUBLIC_KEY_FILE" \
GIT_KHRONOS_QUALIFIED_PACKAGE_SHA256="$QUALIFIED_PACKAGE_SHA256" \
GIT_KHRONOS_STAGED_BASELINE_VERSION="$BASELINE_VERSION" \
  cargo test --locked -p git-khronos-desktop --example stage-debian-update \
  qualified_release_can_be_consumed_offline -- --ignored
```

The test requires no private key. It verifies that the older runtime
accepts the offer and package signature, and that the offered version
receives no upgrade. It does not fetch, authorize or install an update.

With `PACKAGE` (absolute path), `VERSION`, `PRIVATE_KEY_FILE`, `PUBLIC_KEY_FILE`,
`STAGING_PARENT` (existing directory), and `QUALIFIED_PACKAGE_SHA256` set:

```bash
bash tools/sign-qualified-debian.sh --prompt "$PRIVATE_KEY_FILE" \
  "$PACKAGE" "$QUALIFIED_PACKAGE_SHA256" "v$VERSION" || exit 1
cargo run --locked -p git-khronos-desktop --example stage-debian-update -- \
  "$PACKAGE" "$PACKAGE.sig" "$PUBLIC_KEY_FILE" "$STAGING_PARENT" \
  "$QUALIFIED_PACKAGE_SHA256"
```

The signing helper refuses a checksum mismatch or an existing sidecar. The
passphrase is entered without echo and stays in the signing process and its
signer child; do not paste it into GitHub or chat.
Only the resulting public `.deb.sig` is needed by the publication workflow.

The stager prints a new directory containing the verified package, a
`latest.json` manifest, and `update-assets.sha256`. It streams the signed bytes
into owned staging, checks the exact qualified digest, and rejects mismatched
package metadata, architecture, and signed version. No signing secret is needed
for staging. Neither qualification nor local staging publishes anything. The
separate **Publish signed Debian release** workflow can publish only when
publication is explicitly enabled and the protected environment approves it.
The release tag and asset name must match the staged URL.

### Optional release signing in CI

Release signing may be automated without giving ordinary PR, dev, or
qualification jobs access to the key. Offline signing remains the default.
Hosted mode has two separate review checkpoints per stable release: one for
signing and the existing one for publication. Neither applies to ordinary
builds.
Moving the key into an environment secret changes its custody: the approved
runner can read it. A separate signing service is needed if the key must
remain outside GitHub Actions. After the updated workflow lands on `main`,
configure a `signed-release-signer` environment with required reviewers and
exactly one allowed branch (`main`). Add `TAURI_SIGNING_PRIVATE_KEY` and, if
needed, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` as secrets **only** in that
environment. Use `GIT_KHRONOS_HOSTED_SIGNING_ENABLED=true` to opt in and set
`hosted_signing=true` when dispatching publication, leaving `signature` empty.
Run `task release:preflight -- --hosted v0.1.6` to check the GitHub configuration.
It checks the signer secret name only, not its contents or correctness.
Set `verification_only=true` for a signing-and-verification rehearsal. It
prevents publication even if the repository publication switch is enabled.
As with offline mode, the separate publication switch and `signed-release`
approval are required before anything goes live.

Before the signing job opens the signing secrets, a read-only job must
verify the successful candidate attempt, the tag commit, the complete
qualification evidence, and the archive digest. The signer must recheck that
digest before signing. It must have no repository write permission, must
not rebuild the package or run the candidate executable, and may hand off
only the exact archive and its public signature or their immutable artifact
references. The publishing job must not receive the private key. It must
reverify the public signature, tag, version and asset digests before
publishing. Do not enable this path until test-key acceptance proves that a
wrong digest, wrong key, moved tag, or failed qualification cannot publish.

Installations built without the public key need a one-time manual upgrade to a
trusted build. They cannot use a release manifest to establish trust in its own
signer. Automatic updates remain off until the user opts in.

Debian packages built with the packaging task show a **Running build ID** in
Updates. It identifies the package build inputs, flavor, and compiled publisher
configuration, so local builds with the same version can be told apart. It is
not a package checksum or a trust check; use `task install:linux:status` to
compare the installed files with an exact reviewed archive. Older builds and
builds without this metadata omit the row.

A local publisher-key-enabled Debian candidate passed 271 native environment
scenarios and was signed and staged unchanged. Debian SHA-256:
`157db654c7759d9a99bbf55d59ad56b33efcd21336d37a3a8eb18c841d24ce00`.
The configured-trust scenario replaces the two unconfigured-trust cases for
this variant. It verifies that automatic updates remain off and that a pinned
key alone does not create an installable offer. No release was published and
this qualification did not exercise a live download or privileged install.

### Ubuntu 22.04 reference candidate

A publisher-key-enabled `v0.1.6` amd64 Debian candidate built on Ubuntu 22.04
from source commit `7ce41a0` passed the release ABI check and 271 extracted-package
native environment scenarios. The package declared the glibc 2.35 baseline and
its highest required version was GLIBC_2.34. The same bytes passed 45 separate
packaged GitLab scenarios, including the catalogue.

The installer passed APT and package database checks in disposable Ubuntu
22.04, 24.04 and 26.04 and Debian 12 and 13 containers. The installed executable
and desktop entry matched the archive and the executable's shared libraries
resolved in every case. Stock Ubuntu 22.04 correctly refused the package with
Git 2.34; its successful test used the newer Git from the upstream-documented
Git PPA, configured only inside the disposable container. These are local
installation checks, not per-distribution installed WebDriver results.

The strict preflight matched the build receipt, ABI, native report and publisher
key before signing Debian SHA-256
`e430d3248f54017b8044191e17e1fa462cd5cfb3b832f8b6887c918f97db2411`.
The local staging set contains the signed manifest, unchanged package, package
and exact-source CycloneDX inventories, and verified `SHA256SUMS`. This is local
release evidence, not a published release or a verified live self-update.
Publication must preserve the exact package bytes behind the manifest URL and
must not substitute a rebuild or skip the release runtime matrix.

Before publication, verify the final staging directory again. Once the build
dependencies are cached, this needs neither the private key nor network access.
Pass the independently qualified digest
from the preflight above, **not** a digest read from the eventual upload's
`SHA256SUMS`:

```sh
cargo run --offline --locked -p git-khronos-desktop --example stage-debian-update -- \
  --verify-release "$RELEASE_DIRECTORY" "$PUBLIC_KEY_FILE" "$RELEASE_TAG" \
  "$QUALIFIED_PACKAGE_SHA256"
```

This requires the amd64 installer, canonical `latest.json`, both CycloneDX
inventories, and one exact checksum entry for each. It verifies the manifest's
version-bound signature and version-specific official URL against the same
package. The inventory checks are local integrity and format checks, not
signed provenance. The verifier does not create a tag or upload anything. The manual workflow
below runs the same verifier on the assets it will hand off for publication.

### Key custody and contributors

Contributors can build, test, and submit changes without any production key.
A local build without a publisher key can open the official releases page but
cannot install an unsigned update. Use a separate fixture key to test signing
and verification locally. A fork that distributes its own updates needs its
own publisher key and release configuration; official installations do not
trust that key.

Keep the production private key and passphrase in offline publisher custody.
Contributors can prepare a candidate and its evidence without signing it. The
publisher signs the exact qualified package and hands off its public
`.deb.sig`; the publication workflow verifies the signature and does not
receive the private key. Official builds embed only the public key from the
repository Actions variable.

Generate the production key pair **once**, on the machine used for offline
signing. From a Linux or macOS checkout with the pinned Node and pnpm
dependencies installed:

```sh
task signer:generate
```

The task writes the pair to `$HOME/.config/git-khronos-signing/` and refuses
to replace either existing key file. Enter a strong passphrase when prompted.
Back up the encrypted
`git-khronos.key` privately and keep the passphrase separate. Set
`GIT_KHRONOS_UPDATER_PUBLIC_KEY` to the **contents** of
`git-khronos.key.pub`, not to its path. Do not regenerate the pair for each
release: already-installed builds continue to trust the key they shipped
with. See [Tauri's updater signing guide](https://v2.tauri.app/plugin/updater/#signing-updates)
for signer behavior.

### Publishing the signed GitHub release

The release and publication workflows are separate, manual runs on the
official repository's `main` branch. Creating a tag no longer builds or
publishes a release from the updated workflow. Ensure the tag is on a commit
containing the updated workflow: a tag pointing at an older commit can still
select its old tag-triggered workflow. Protect stable version tags against
changes and deletion.

1. Set the repository Actions variable `GIT_KHRONOS_UPDATER_PUBLIC_KEY`
   to the publisher **public** key file contents. Before allowing publication,
   configure the `signed-release` environment to allow only `main` and require
   release reviewers. Set repository variable
   `GIT_KHRONOS_SIGNED_PUBLICATION_ENABLED` to `true` only after configuring
   those protections. The private key and passphrase never enter GitHub.
2. Dispatch **Qualify Debian release candidate** on `main` with a stable
   tag containing the inventory digest check. Wait for the whole run to pass.
   Download `debian-candidate-<attempt>`, `debian-candidate-evidence-<attempt>`
   and `debian-notice-coverage-<attempt>`
   plus all `debian-runtime-reports-<attempt>-*` artifacts from that run.
   The package is built once and qualifies unchanged on five Linux baselines.
   The Jammy publisher suite runs separately from Jammy smoke and GitLab.
   If a rerun does not produce the complete artifact set under its own
   attempt, start a fresh candidate run rather than mixing attempts.
   Older tags whose checker does not emit `artifactInventorySha256`
   cannot qualify this way. Do not move a tag or fill in a digest by hand.
3. On the publisher's Linux checkout, use the same command for each release:

   ```sh
   task release:sign-and-submit -- "$RELEASE_TAG" "$RUN_ID"
   ```

   The command downloads and verifies the successful attempt, signs the exact
   qualified archive using the offline key, then submits only the public
   signature to the protected workflow. It uses the verified directory
   automatically, and can reuse an existing signature after a failed submission
   (the submit command verifies it again). It does not approve or publish the
   release. To perform the steps separately, start with:

   ```sh
   task release:download -- "$RELEASE_TAG" "$RUN_ID"
   ```

   The default uses the locally trusted public key created by
   `task signer:generate` and stores the download where `task sign` looks for
   it. Repeating the default command rechecks and reuses the same qualified
   attempt instead of creating a second copy. To override both, append `"$PUBLIC_KEY_FILE" "$OUTPUT_PARENT"` to the
   command and give it an existing output directory. The task prints the package path and qualified digest only after checking
   the tag, workflow attempt, package evidence, both inventories and installed matrix. It
   does not sign, install, or publish. If downloading manually, use the
   downloaded `.deb`, `build-receipt.json`, and evidence
   `report.json` for the strict preflight and offline signature command above.
   Keep the package, both CycloneDX files and `SHA256SUMS` under `candidate/`
   and the separate builder report under `candidate-notices/`. For a manual
   download, verify this handoff before signing:

   ```sh
   node tools/check-debian-candidate-run.mjs --inventories candidate \
     candidate-notices/debian-notice-coverage.json "$RELEASE_TAG"
   ```

   The result is the SHA-256 of the three-file checksum manifest, not the
   package digest. This checks transfer consistency, not license obligations.
   Preserve the runtime artifacts under `candidate-matrix/` in separate
   directories named exactly like the downloaded artifacts. Keep
   `candidate/candidate.json` from the matched attempt. Before signing,
   verify the installed matrix including the five hosted lifecycle checks:

   ```sh
   node tools/report-installed-acceptance.mjs --verify-release "$BUILD_RECEIPT" "$PUBLIC_KEY_FILE" \
     --hosted-candidate candidate/candidate.json "$PACKAGE" --reports-dir candidate-matrix
   ```

   Check `hostedLifecycle` in the output. Local application reports alone
   cannot substitute for the ABI, launcher and removal evidence in those
   five artifacts. Older attempts missing these files require fresh
   qualification; do not merge in logs from another run.
   Sign those exact package bytes without rebuilding. The artifact is retained
   for seven days; preserve it and the evidence separately for longer reviews.
   On the publisher's Linux checkout, run `task sign` from a terminal to sign
   the sole unsigned qualified download under
   `target/local-review/hosted-release-integration`. Already signed downloads
   are left alone. Use `task sign -- v0.1.7` to select a version, or
   `task sign -- /path/to/qualified-release-directory` if it has multiple
   qualified attempts or lives elsewhere. The task displays the reviewed
   release and digest before asking for the passphrase. It writes only the
   public sidecar; it does not publish.
4. If you did the steps separately, run
   `task release:submit -- /path/to/qualified-release-directory` to verify
   the signature with Minisign and submit the public sidecar for approval.
   You can also dispatch **Publish signed Debian release** on `main` with the
   tag, candidate run ID, and only the **public** `.deb.sig` content.
   The read-only verification
   job checks the successful run, attempt, exact tag commit, qualification
   digest, installed matrix, and publisher signature before creating
   `latest.json`. Reviewers can download the verified matrix separately
   from the signed assets. With
   publication disabled, the workflow stops after retaining the verified
   assets for review. To approve an enabled release, review the workflow inputs
   and verification outcome in the protected deployment.
5. The write job rechecks the transferred files and tag and refuses to replace
   the current stable release with an equal or older version. It publishes only
   the installer, its public `.deb.sig`, signed manifest, two inventories, and
   checksums. The sidecar repeats the exact signature in `latest.json` for
   offline verification of a manually downloaded package. Confirm the
   public manifest matches the staged manifest. In a disposable supported
   installation with an **older version and the same pinned production key**,
   check for the offer, verify the signed download, install it, restart, and
   confirm the new version reports no further update. A baseline without that
   key must be upgraded manually; a check from the just-published version
   cannot prove upgrade behavior. If this is the first release with that key
   and no trusted older baseline is available, record the live upgrade as
   unverified rather than substituting the offline rehearsal. An already
   published tag is not a repair target for this workflow.

### Verify a manually downloaded Debian installer

For releases with a `.deb.sig` asset, use the publisher's public key obtained
from a source you already trust—not a key furnished alongside an untrusted
download. The Tauri key and sidecar are Base64-wrapped
[Minisign](https://jedisct1.github.io/minisign/) files. Install Minisign through your trusted package manager and put the
downloaded `.deb.sig` beside the `.deb`. For example:

```sh
task release:verify-installer -- v0.1.7 "$PACKAGE" "$PUBLIC_KEY_FILE"
```

This verifies the signature and requires the authenticated filename and version
to match the requested release. It checks publisher authenticity, not just
whether a download matches a checksum listed on the same page. It does not
install the package. Without a source checkout, decode the Tauri public key
and sidecar using `base64 -d`, then run
`minisign -Vm "$PACKAGE" -x "$DECODED_SIGNATURE" -p "$DECODED_PUBLIC_KEY"`.
Check that the verified comment identifies the intended filename and version.

### Verify automatic updates after the first signed release

Before a newer release exists, opt in to the read-only live baseline check
with `GIT_KHRONOS_NATIVE_CHECK_PUBLIC_BASELINE=1` and
`GIT_KHRONOS_NATIVE_EXPECT_UPDATE_TRUST=1` when running
`desktop:native-application-updates` against the exact current signed release.
It checks the public feed with a temporary profile, without changing automatic
consent, downloading an installer, or installing anything. It expects no
newer release and is not a replacement for the two-release test. If the
checkout version differs from the public baseline, pass the original archive,
its reviewed SHA-256, and its exact version:

```sh
GIT_KHRONOS_NATIVE_CHECK_PUBLIC_BASELINE=1 GIT_KHRONOS_NATIVE_EXPECT_UPDATE_TRUST=1 \
  pnpm nx run desktop:native-application-updates -- \
  --package "$archive" --expect-package-sha256 "$sha256" --expect-package-version "$version"
```

This version override is restricted to the extracted application-updates suite.
Other qualification suites still require the checkout's package version.

**Published feed qualification ([#40](https://github.com/Git-Khronos/Git-Khronos/issues/40)).**
The [v0.2.0 release](https://github.com/Git-Khronos/Git-Khronos/releases/tag/v0.2.0)
at `6bf54407d8d463118763c16e141b0471dec37fbd` was verified against the
tracked publisher key. The live feed matched the tag's manifest before
and after the client runs. Its version, URL, and signature matched the
published assets, and downloading from that URL returned the same archive
(SHA-256 `a821c7bc502501005eaddb8b2cb0aa56d2fc563665504be483490258c9ab433c`).
The detached signature and the release inventory/checksum verification
both passed.

On disposable Ubuntu 24.04 with private Xvfb and no `pkexec`, the retained,
signature-verified 0.1.11 client automatically downloaded and verified the
8,322,690-byte 0.2.0 offer. It could not invoke an installer.
Separately, APT installed the exact verified 0.2.0 archive in that container.
The installed executable and desktop entry matched the archive; the
running app reported 0.2.0 and offered no downgrade or reinstallation
from the live feed. Both profiles were isolated and the container was
removed. This is not a new app-driven installation or interruption test.
The archive, manifests, signature check, tagged harnesses and container
reports are retained under `target/local-review/published-update-feed-40-f40Bmf/`.

**Interrupted transfer and stale release metadata ([#41](https://github.com/Git-Khronos/Git-Khronos/issues/41)).**
The native updater tests feed the production response reader and controller
from an owned loopback server and a test-only publisher. A truncated 0.2.0
response fails without producing installable bytes or a receipt. Retrying
downloads the complete signed 0.2.0 archive under the same reviewed offer.
A complete, separately signed 0.3.0 archive cannot satisfy the old digest.
A fresh check creates a new 0.3.0 offer, retires the old offer, and ignores
an earlier verified response delivered late. Only the exact new archive
becomes eligible for installation. The tests inspect Debian metadata but
do not install either fixture or change production publisher trust.

All 51 updater unit tests and 30 renderer updater scenarios passed; the two
new recovery tests also passed 20 repeated runs. Separately, the extracted
Debian build from `325bbc2b` (SHA-256
`0c56755613f273497490ee5ce551f75de83f96bf229aeb991ea56fa51c835bc7`)
passed all five offline WebKitGTK updater checks on private Xvfb, including
automatic updates off and no installable offer by default. The packaged
check does not inject the loopback feed or test a live installer. Logs,
source and package receipts, and the archive are retained under
`target/local-review/updater-recovery-41-qDLG9O/`.

After a newer signed release is published, you can separately check whether
the older app sees the exact offer without installing anything. Run the same
command against the older archive, replacing
`GIT_KHRONOS_NATIVE_CHECK_PUBLIC_BASELINE=1` with
`GIT_KHRONOS_NATIVE_EXPECT_PUBLIC_UPDATE=x.y.z` (the newer version).
It checks the displayed offer and confirms that no download or installation
started. This tests the feed and offer, not automatic installation.

The signed publication workflow runs this check after publishing. To repeat
the whole read-only smoke check, including both release signatures and the
live manifest, run:

```sh
bash tools/check-public-debian-release.sh v0.1.8 v0.1.9 /path/to/new-evidence-directory
```

This requires GitHub CLI access and the local native acceptance prerequisites
(including Minisign and Tauri/WebKit WebDriver). It extracts, rather than
installs, the previous package. A smoke failure flags the workflow for review;
it does not roll back or replace the public release.

To verify automatic **download and signature verification** separately, run
the extracted `application-updates` suite in a disposable Docker container
without `/usr/bin/pkexec`. Pin the older archive with `--package`,
`--expect-package-version`, and `--expect-package-sha256`; pass `--headless`
and set `GIT_KHRONOS_NATIVE_EXPECT_UPDATE_TRUST=1`,
`GIT_KHRONOS_NATIVE_EXPECT_PUBLIC_UPDATE` to the newer stable version, and
`GIT_KHRONOS_NATIVE_PROVE_AUTOMATIC_DOWNLOAD=1`. The harness enables automatic
updates in a disposable profile without clicking Check, Download, or Install.
It checks the exact offered version, verified bytes, and blocked installation.
The mode refuses normal host runs and containers with the authorization
launcher present.

The published 0.1.6 archive automatically fetched and verified the
8,121,504-byte public 0.1.7 package in a disposable Ubuntu 24.04 container.
Native status reported automatic mode on, version 0.1.7 verified, and no
installed update. This establishes the live scheduler, feed, download, and
signature path, not system authorization or installation.
The published 0.1.7 archive also automatically fetched and verified all
8,133,598 bytes of the signed public 0.1.8 installer in an Ubuntu 24.04
container without `pkexec`. Native status showed the verified offer and
no installed update. The local run is retained in
`target/local-review/public-auto-download-noble.Ga7gqm/`.

The same check passed on 2026-12-04 for public **0.1.10 → 0.1.11**.
After opt-in, the extracted 0.1.10 app on Ubuntu 24.04 automatically
downloaded all 8,344,504 bytes. Its native status reported the 0.1.11
signature verified, `canInstall: false`, and no installed version.
The [installed cases below](#installed-upgrade-and-interruption-after-dpkg-starts)
are separate. Local report: `test-results/public-autodownload-010-011-20261204/application-updates-1796342577645142948/report.json`.

Use a disposable supported Debian or Ubuntu desktop with working polkit.
Install the first official signed Debian release once from its GitHub release
assets. Leave automatic updates off until a **strictly newer** signed Debian
release with the same pinned key is public and its `latest.json` is available.
Then, in the older installation:

1. Open **Updates** and confirm the old running version. Enable automatic
   updates without pressing **Check for updates**, **Download**, or **Install**.
   Enabling resets the next-check deadline. The running app checks on a
   scheduler tick (about 15 seconds), then about every six hours. Fully
   quitting and reopening with automatic updates enabled makes a fresh check
   eligible immediately, without pressing the manual check button.
2. Keep Git operations, terminal sessions, and editors idle. Observe the offer
   and verification; approve only the OS authorization for the expected
   update. An authorization prompt is compatible with automatic dispatch.
3. When the app reports that a restart is needed, quit and relaunch. Confirm
   the newer running version and the installed package version with
   `dpkg-query -W git-khronos`. Record the baseline, both release tags, the
   published package checksum, and whether any manual action besides consent,
   OS authorization, and relaunch was required.

Downloading or installing the second release by hand does not pass this check.
Neither does validating just the manifest or testing the offline updater.

#### Installed upgrade and interruption after dpkg starts

**Retained installed results (public 0.1.10 → 0.1.11).** Independent Ubuntu
26.04 XFCE VM overlays exercised automatic installation and interruption.
The automatic case required only opt-in and normal OS authorization. After
restart, the running binary matched the installed binary and the open
workspace and Git fixture were preserved. In the second case dpkg had started
but was stopped before unpack. The old package remained configured, and the
reopened app did not replay the attempt during 59 seconds of observation.
After explicit OS repair, inspection retired the receipt and the Git fixture
still matched. Local evidence: `target/local-review/signed-automatic-upgrade.X6JOLm/`.
This is not a power cut during unpack or configuration; steps 3–4 below
remain outstanding for that case.

**2026-12-04 preflight; neither installed case ran.** Both retained public
amd64 archives (0.1.10 and 0.1.11) matched the [published
digests](../production-readiness.md#december-stabilization-gate--2026-12-02).
Their signatures authenticated the expected filenames and versions with the
checked-in publisher public key. An anonymous fetch of the live manifest
matched the retained 0.1.11 manifest and its archive signature. QEMU and KVM
were available. The missing prerequisite was an authorized operator at a new
guest's normal polkit prompt: the 0.1.10 installer calls `pkexec` for `dpkg`,
and the stock Ubuntu 26.04 `org.freedesktop.policykit.exec` action requires
administrator authentication even for the active desktop. No credentials were
used and no VM or package database was changed. A root-launched app, a polkit
exception, or an extracted download test would not qualify either case.
Local receipt: `target/local-review/public-upgrade-preflight-20261203T231020Z/preflight.json`.

**2026-12-11 control (signed 0.1.11 → 0.2.0).** A fresh owned
Ubuntu 26.04 XFCE VM used a private framebuffer, a separate package
database, and an owned dirty Git checkout. Both releases matched their
SHA-256 digests and publisher signatures. The prepared update in the
guest matched the public 0.2.0 archive
(`a821c7bc502501005eaddb8b2cb0aa56d2fc563665504be483490258c9ab433c`)
before authorization.

An initial app launch in an SSH session could display the window but
could not obtain desktop authorization. The app reported the installer
had not started and kept automatic retry paused on relaunch. Relaunching
the desktop entry from the active guest XFCE seat and using the app's
explicit manual retry displayed the normal polkit prompt. After that
authorization, dpkg configured 0.2.0. The installed and relaunched
executable matched the archive and the app restored the checkout
without reopening it by hand; HEAD, status, and the changed-file hash
all matched. This was a **manual retry control**, not a successful
automatic upgrade or a power cut.

During the uninterrupted control dpkg logged `half-configured` for the
old version at the start of upgrade, and again for the new version
after its `configure` event. Both are in the same one-second log
timestamp as the rest of the transaction. An interruption trigger
must distinguish the old-version transition from the new configurator
and prove the selected boundary before counting a run.
The powered-off baseline and separate control overlay, archive
checksums, guest screenshots, and package/fixture receipts are retained
in `target/local-review/p0-upgrade-vm-DlgbYL/`.

**2026-12-11 power-cut qualification ([#7](https://github.com/Git-Khronos/Git-Khronos/issues/7)).**
Two independent writable copies of that powered-off baseline ran the
same signed 0.1.11 → 0.2.0 upgrade through automatic opt-in and normal
guest polkit authorization. No manual download or install action
started either interrupted upgrade. A guest-only observer held the
exact `dpkg` process at a verified boundary; the host then killed
only that guest's running emulator. Each recovery booted the same
interrupted disk.

| Cut boundary | State after reboot, before repair | Explicit guest OS repair |
| --- | --- | --- |
| During unpack, after a 32 KiB write to the new executable, before version 0.2.0 was marked unpacked | 0.1.11, `install reinstreq half-installed`; old executable still ran | Reinstall the exact signed 0.2.0 archive |
| During configuration, after the new version's own `configure` and `half-configured` messages, before its `installed` message | 0.2.0, `install ok unpacked`; new executable already ran | `dpkg --configure git-khronos` |

Both apps reported that the installation could not be confirmed and no
installer was replayed. With automatic updates still enabled, each
case was observed for 22 one-second polls on each of two app processes:
no new authorization prompt, `dpkg` log change or `pkexec` journal
entry was observed. After explicit OS repair, `dpkg --audit` was clean
and the installed desktop entry, installed executable, and relaunched
executable matched the signed archive. The saved checkout reopened
without manual selection, and HEAD, Git status and dirty-file SHA-256
matched the baseline. This qualifies the two observed interruption
boundaries on this Ubuntu guest and signed pair, not every possible
crash window or platform. The observer, screenshots, replay and repair
receipts, and evidence checksums are retained with the control above.

1. Prepare a **new, exclusively owned** supported desktop VM with its own
   disk, display, and system bus; do not attach a host home or package database.
   Verify both signed releases as above. Install **only the older** archive
   and check it with `node tools/check-installed-deb.mjs "$old_archive"`.
   Start it from its desktop entry as the ordinary guest user and open an
   owned repository with a tracked, modified file. Record `git rev-parse HEAD`,
   `git status --porcelain=v1`, `sha256sum` of that file, and the open tab.
   With automatic updates off, quit the app and take a powered-off snapshot.
   Start each case from an independent writable copy of that snapshot.
2. **Automatic:** Follow the opt-in steps above. Record UI states and the
   guest's `/var/log/dpkg.log` transition for `git-khronos`. After restart
   from the desktop entry, `node tools/check-installed-deb.mjs "$new_archive"`
   must match both installed files and package state; check the relaunched
   app PID's `/proc/<pid>/exe` against `/usr/bin/git-khronos`. Confirm the
   restored tab, HEAD, status, and dirty-file hash without reopening the repo
   by hand.
3. **Interrupted:** On the other copy, monitor the guest from a separate
   console **before** opting in. Capture the live `/usr/bin/dpkg` invocation
   and its `upgrade git-khronos:amd64 OLD NEW` log event to an observer log
   outside that guest disk. Cut power to **only that copy**, using its private
   VM controls, while the transaction is in progress. A prompt, download,
   or closed app is not evidence that dpkg started. If the upgrade finished
   first, record a missed interruption; start again from a fresh copy.
4. Boot the **interrupted disk**, not the baseline snapshot. Before any repair,
   save `dpkg --audit`, `dpkg-query -W -f='${Status}\t${Version}\n' git-khronos`,
   the dpkg log, and the updater state. Relaunch from the desktop entry if
   possible. Record whether the app reconciles a fully installed version or
   reports an unconfirmed outcome. Watch through a scheduler tick and a fresh
   launch: there must be no second authorization or installer invocation for
   the uncertain attempt. If package repair is needed, record the failure
   first; let the guest operator repair it with the distro tools and record
   that separately. Recheck installed/running bytes, the restored tab, and
   the original Git and file measurements. Retain the observations for both
   cases with the archive digests and release commits before deleting the VMs.

#### Local unsigned Debian build to official signed release

Use a disposable amd64 Ubuntu desktop VM with working polkit. Build and install
a local Debian package from a revision that defaults to the official publisher
key, with a package version strictly lower than the current signed release.
Do not pass an empty key override. Keep the local archive and record its source
commit and build command. Launch the installed app as the desktop user.

Download the latest stable official release's `.deb` and adjacent `.deb.sig`
from GitHub into the same directory, **without installing them**. With Node and
Minisign installed, run in the VM as the desktop user:

```bash
task release:check-local-upgrade -- --disposable-desktop \
  /path/to/local.deb vX.Y.Z /path/to/Git-Khronos_X.Y.Z_amd64.deb \
  /path/to/new-evidence-directory
```

The command verifies the official publisher signature, checks the installed
files and running executable against the local archive, and waits while you
check for the expected version, download it, and install it through **Updates**.
Approve only the expected OS authorization. Save screenshots of the verified
offer and the restart-required result. After you quit and relaunch, the command
checks the package database, installed files, and running executable against
the signed archive. Retain the evidence directory and both archives. The
command does not invoke an installer; the operator and screenshots are the
evidence that the app, not a manual package-manager command, performed the
installation. A download, an offer, or a headless check does not pass.

On Linux, a verified package can be downloaded even if the desktop cannot
authorize an in-app installation. For Debian and RPM, a missing or unusable
`/usr/bin/pkexec` disables the install action and suppresses automatic installer
dispatch; checking and signature verification still work. The Debian package
recommends `pkexec`, but it is not required for using Git Khronos. On systems
where the recommendation was skipped, install the distro's `pkexec` package
and select **Refresh status** in the app without restarting or discarding the
verified download. The official release package can also be installed with
the system package manager. Having `pkexec` does not guarantee a functioning
polkit session, and there is no password-collection or `sudo` fallback. If authorization
is refused, the updater will not retry that version automatically. If a
Debian offer is refused by polkit, Updates distinguishes a dismissed prompt
from authorization that could not be completed. If the same release is
offered again after restart, Updates explains the saved deferral
and identifies the manual retry path. The setting stays on for newer offers.
On a minimal desktop or WSL session where no authorization prompt appears,
check that a session authentication agent is running before retrying manually.
On WSL with a supported Linux terminal, the updater opens the system's
authorization terminal itself; no command or terminal-agent setup is needed.
The password is entered into the system prompt, not into Git Khronos.
The app directly connects to its own terminal helper over a private socket and
only dispatches the verified package after authenticating that process. If the
window closes after dispatch and the package database does not confirm the
version, the outcome remains uncertain and is never replayed automatically.
The helper starts a non-fallback, process-scoped system polkit agent before
invoking `pkexec --disable-internal-agent`. The built-in fallback can show a
prompt but fail with “No session for cookie” outside a desktop login session.

In disposable Ubuntu 24.04, the production transport opened the distro's
XTerm through `x-terminal-emulator`, displayed a real non-echoing polkit
prompt, received a successful installer exit, and installed the exact public
0.1.7 executable and desktop entry from 0.1.6. The test used an owned fixture
calling the production transport; it did not test the full packaged WSL
app against a newer offer containing this transport.
Set `GIT_KHRONOS_NATIVE_EXPECT_UPDATE_TERMINAL_HELPER=1` on a checksum-pinned
`application-updates` acceptance run for builds with this transport. The
harness invokes the packaged helper on a private socket owned by an unrelated
executable and verifies that the helper refuses before it receives any
package path or starts authorization.

A separately registered [polkit terminal agent](https://manpages.ubuntu.com/manpages/resolute/man1/pkttyagent.1.html)
is a troubleshooting option for a terminal-based session, not a required
step for supported WSL installs. On Linux, run
`task updates:authorize` from an interactive terminal and keep it open.
Wait for the task to say the agent is ready, then retry in the installed app.
The task registers a process-scoped agent without `--fallback`: a fallback
agent registered successfully in testing but was not selected by `pkexec` for
a process outside a desktop login session.
If the app restarts before authorization, rerun the task: the old agent is
bound to the previous process. If multiple instances are running, use
`task updates:authorize -- --pid PID` to select the intended process.
Use `task updates:authorize -- --check` to identify the app and agent
without starting an agent or requesting authorization.

The updater rechecks the installed version before starting authorization.
For Debian it also passes `--refuse-downgrade` to the actual dpkg
transaction, so another update completing while authorization is pending
cannot turn the older reviewed offer into a downgrade. Installer exit status
alone never confirms the offered version.

### Published 0.1.8 and app-driven WSL rehearsal

The 52-check installed matrix in GitHub run `46098433266` qualified the
Debian archive from tag `v0.1.8` (`7435788`), SHA-256
`3429ae0d7ee0bb2c0c69bec169b0e6e797a90dc8bf3054ce49d1134f7b717a67`.
Protected publication run `46100144513` published it under the title
`0.1.8`. The public archive, signature and manifest matched the qualified
bytes and the latest-release feed; the publisher signature was independently
verified. The official 0.1.7 executable offered 0.1.8 in a read-only check
without downloading or installing it.

In a disposable Ubuntu 24.04 environment with the WSL path selected, an
installed **development** 0.1.7 build containing the new transport (source
`600fbf0`, archive SHA-256
`d19e3b255e4bbe00fdf10082fd05425a0a43c3fdf2adb47986130e7c961b7d2b`)
enabled Automatic updates through the app UI. Without a Check, Download, or
Install click, it retrieved the public 0.1.8 offer, opened a system
authorization window and installed after approval. The staged and untracked
fixture files, index and refs did not change. The installed executable and
desktop entry matched the signed archive and a fresh app session reported
running version 0.1.8. The official 0.1.7 build lacks this transport;
this rehearsal does not establish that older builds can open the new prompt,
or that the user's Windows-pinned shortcut rendered it.

At `c0f6fd8`, all 54 Chromium/WebKit updater UI cases passed, including
unconfigured trust, consent, native-status failures, one-shot install,
and the restart guidance shown only after a confirmed version change.
Separately, a read-only verification matched the installed 0.1.8 executable
and desktop entry to the public signed Debian archive and validated the
publisher signature and release checksums again. Neither check installed
anything or qualified an upgrade to a later public version.


### Sharing update diagnostics

In **Updates → Update diagnostics**, watch the update log and choose **Copy update
diagnostics**, even while the installer is waiting. The clipboard includes
the latest 32 timestamped events from the current app session and the status
summary. It includes the running build and version, installed/offered
versions, update phase, verification, authorization availability indicators,
and WSL status. After an installation attempt, the same app session also
reports the last installer handoff result, such as a missing helper response,
polkit registration failure or a numeric installer exit status. On WSL
the log reports when terminal launch is requested, the helper connects,
and the polkit agent registers, without waiting for the installer to finish.
With Alacritty on WSLg, the updater prefers the local X11 display for
the authorization window when its socket is available. If no trusted helper
connects, it can open the configured display instead. It never switches
terminals after a trusted helper has connected, and it does not change the
desktop session or terminal settings.
Inspecting the installation does not replay it and reports the native package version
even when it is still the older version. Raw errors, release notes, and
repository paths are left out.
Nothing is uploaded. If clipboard access fails, the summary is selected for
manual copying.
