# Linux packaged acceptance

## Recovering an existing window

If an installed Git Khronos window disappears after reconnecting to WSLg,
launch it again. On an inactive WSLg Wayland window this also remaps the
existing surface. For an explicit remap on Linux use
`git-khronos --recover-window`. This keeps the WebView and editor alive and
gives an open modal dialog priority. It requires a responsive original
process and display connection; it cannot repair a dead compositor.

If the running `/usr/bin/git-khronos` has been replaced, an ordinary second
launch offers to reopen the new installation. Use `git-khronos --restart`
to request the same choice manually. **Reopen after close** does not close
anything. Save edits, finish terminal work and close normally. To disarm,
repeat the command and select **Stay closed on exit**. The replacement
receives no original arguments. Neither flag is combined with a repository
link. With no existing instance, both commands simply launch the app.

A missing AT-SPI socket warning is a separate accessibility issue, not proof
of a launch failure. Check `systemctl --user status at-spi-dbus-bus.service`
on a systemd user session. Restarting that service can interrupt assistive
tools; the app never restarts it automatically. For private display tests
isolate the runtime directory **before** starting a private session bus.

## Exact renderer test caches

Trusted pushes and manual runs on the official `dev` branch can reuse a
successful renderer **unit-test** result when source, test fixtures,
configuration, lockfile, toolchain and runner image match. The cache stores
only an exact-key success marker, not executable output.

On the same trusted branch, browser shards can reuse a JSON receipt for the
exact Git tree, Node and pnpm versions, Ubuntu runner image and relevant
installed packages, worker count, and shard. The Ubuntu 24.04 fingerprint
excludes only the AWS/Azure VM provisioning package differences identified
by the [runner inventory probe](https://github.com/Git-Khronos/Git-Khronos/actions/runs/46537372484).
Browser libraries, fonts, and unrecognized package changes still invalidate
the receipt. Each runner still launches Chromium
successfully and resolves its current case list before it checks the receipt.
Only a completed run where every planned case passed once can publish one.
The receipt binds the resolved case list and identifies its original run and
attempt; missing or invalid receipts fall back to the full shard. A different
tree, even a documentation change, intentionally runs the browser tests fresh.
Pull requests, the renderer benchmark, native package and ABI checks, and
signed-release qualification do not use browser result receipts.

The **Desktop CI run summary** reports verified reuse versus execution for each
renderer shard, whether the Jammy package was rebuilt or restored and
ABI-verified, and the longest completed job's runner time. It is diagnostic
only; the existing acceptance jobs still determine whether the run qualifies.

Desktop CI uses eight Chromium shards with two workers each. Hosted
[run 46534671250](https://github.com/Git-Khronos/Git-Khronos/actions/runs/46534671250)
passed the same 3,024 case IDs as the six-shard baseline, once each, in
8 min 33 s from the first job start to the last finish. The longest job
took 7 min 55 s. In the separate
[worker comparison](https://github.com/Git-Khronos/Git-Khronos/actions/runs/46534018504),
four workers sped up three matched six-shard jobs, but eight shards with
two workers provided a faster measured renderer gate without increasing
browser concurrency on each runner. These timings are renderer-only.

## Fast feedback

The **Fast feedback** workflow runs contract TypeScript and adapter checks, renderer unit tests and
type checks, and fourteen daily-driver Chromium smoke cases in two independent
jobs. Docs-only changes do not trigger it. Each job has a ten-minute
timeout; a timeout is not a pass. It runs
alongside full Desktop CI and is not a substitute for any promotion or
release check. Only the full workflow regenerates IPC from Rust and runs
the complete Chromium, Rust, and installed-package matrices.

On a manual full Desktop CI run, `diagnose-rust-cache=true` skips the finished
Jammy package cache (both restore and save) but keeps the dependency cache.
The cold package step also logs Cargo fingerprint invalidations automatically
when the dependency cache reports an exact hit, so a cache restore can be
distinguished from actual compiler reuse. Logging does not change compiler
flags or the package and ABI checks.
The dependency cache is segmented by the installed Jammy package versions
and by native discovery variables, including `PKG_CONFIG_*` and `OPENSSL_*`.
In hosted run 46534301769, Cargo reported that 17 build units were invalidated
by the old hosted Python `PKG_CONFIG_PATH` even though the archive cache hit.
The old cache namespace is not reused for new dependency builds.

Linux Desktop CI runs the filtered LFS, signing, and large discard tests
with the same locked Cargo workspace selection as the ordinary Rust suite.
The tests still run fresh, including ignored tests selected explicitly and
the single-threaded integration fixtures. This reuses the already built
test binaries instead of compiling the Git core again with a package-only
dependency graph. The narrower local Nx targets are unchanged.

## Download hosted CI evidence

Desktop CI prioritizes the latest `dev` push and pull-request revision:
a superseded automatic run is cancelled instead of delaying its replacement.
Manually dispatched runs have a separate group per ref; an active manual
run is not cancelled by pushes or another dispatch, and only the latest
pending manual run is kept. Signed release workflows are unaffected. See
[GitHub Actions concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency).

For Desktop CI, download `ubuntu-package` for the tested Debian archive,
`SHA256SUMS`, and the build ABI report. Verify the archive with
`sha256sum --check SHA256SUMS` from the download directory. The
`packaged-native-<suite>-<run-id>-attempt-<attempt>-<lane>` artifacts contain
the native reports and failure diagnostics, not a second copy of the archive.
Download the failing lane and the build artifact from the same run. Older
runs used a single `packaged-native-<suite>-<run-id>` artifact.

On trusted `dev` runs, the Jammy producer may restore only an exact match
for Task's package source checksum, the build recipe and the provisioned
toolchain and system package versions. Renderer and downstream test job
edits alone do not invalidate it. It saves completed package outputs and their build
receipt, not Cargo intermediates. Reuse requires the current source,
build configuration, and output digests to match the receipt. CI still
checks the package ABI and creates fresh runtime reports. A miss or
failed verification restores Rust dependencies, prefetches Cargo metadata,
and triggers a fresh build. A verified hit skips that dependency work.
The Desktop CI producer uses the distro Git for checkout; native lanes
still provision and test Git 2.39 or newer. The signed release workflow
does not use this CI output cache and keeps its own provisioning.

The Jammy extracted-package tests and the installed Ubuntu/Debian matrix
start independently after the package build uploads the verified archive.
The primary Jammy lane runs WebKitGTK smoke and, on full runs, the standalone
worktree, setup, and remote-review workflows. The full toolkit splits
editing and discovery, workspace reviews, and Git operations into three
lanes; each starts with the same smoke setup in a private fixture session. Three
other lanes cover launcher and file tools, signing and reviews, and GitLab.
Every lane verifies the same archive independently. The existing **Jammy
package and native acceptance** status requires the build, every lane,
and package regressions. Unsplit local and release acceptance remain available.
CI fetches the pinned Git LFS archive once in parallel with the build;
each native lane verifies the digest and JSON listing support before using it.

In the first hosted comparison of `dev` push runs (`46034264516` before
the split, `46044831941` after), the first installed lane started **13 s**
after artifact upload, down from **12 min 8 s**. All eight installed
lanes finished in **3 min 23 s** after upload, down from **14 min 59 s**.
These numbers measure time to installed-matrix feedback, not the whole
workflow: the Jammy native run and renderer shards can still finish later.

The first green split Jammy run ([46058006158](https://github.com/Git-Khronos/Git-Khronos/actions/runs/46058006158))
reached the aggregate check **9 min 13 s** after archive upload, versus
**13 min 2 s** in the previous green run ([46055239553](https://github.com/Git-Khronos/Git-Khronos/actions/runs/46055239553)).
That is **3 min 49 s earlier** for Jammy acceptance on this pair of runs.
It is not a whole-workflow timing or a guaranteed saving; the two lanes
each provision their own runner.

The Debian package regression fixtures run on an Ubuntu 24.04 runner while
the CI and signed-release Debian archives build in a digest-pinned Jammy
container on an Ubuntu 24.04 host. Both builds still gate the emitted Jammy
ABI. The extracted-package native lanes also use that Jammy container and
drop to a dedicated unprivileged user before running the Python harness
against the pinned package checksum. They do not install JavaScript
workspace dependencies. The separately installed runtime matrix retains
its own provisioning and acceptance gates.

An isolated [Jammy-on-24.04-host rehearsal](https://github.com/Git-Khronos/Test-Repo/actions/runs/46875781980)
installed the public, signed 0.1.11 archive (SHA-256
`e5738b2298d31a68307048dfc209615597e1bdece94a71a5e8f307f1aeabddba`)
in a digest-pinned Jammy container. The publisher signature, Jammy glibc
2.35 baseline, and installed runtime smoke passed. The full publisher
environment rehearsal did not pass: the historical archive failed the
current harness's SVG after-side preview check in `toolkit-links-and-media`.
The 0.1.11 source expected SVG to be presented as text; SVG image comparison
support landed after the release. The [matching-tag rehearsal](https://github.com/Git-Khronos/Test-Repo/actions/runs/46877026584)
then passed 21 installed runtime checks and 341 publisher environment checks,
including the running app's recognition of publisher trust. Both reports and
ABI checks bind to the same archive. That run rehearsed the setup; it did
not qualify a new release.

The installed Jammy runtime and publisher jobs use the same digest-pinned
Jammy image on an Ubuntu 24.04 host. Only those two jobs run in the container;
the Ubuntu 24.04 and 26.04 installed jobs stay on their original host images
and in the same fail-fast matrix. Jammy verifies the container's glibc 2.35,
installs the unchanged ABI-checked archive, and runs its native checks and
desktop launcher as a dedicated unprivileged user. Runtime smoke still uses
the distribution's Git LFS; release-only snapshot and publisher tests use
the pinned JSON-capable Git LFS. The release evidence artifact names and
the package checksum requirement are unchanged.

### Hosted Debian removal check (#9)

The five installed runtime jobs now require removal after the launcher
and application checks, before uploading successful release reports.
This is **destructive and only for disposable GitHub-hosted runners**.
The check rehashes the original archive, matches dpkg identity and compares
installed bytes against the extracted payload. Some slim images omit
documentation and manual pages by policy. Record these missing paths
separately; require the copyright, launcher, executable and icons.

Remove only `git-khronos` with dpkg. Check APT consistency, package
status and absence of every archive file (including dangling symlinks).
Compare the working file, index and staged blob of a disposable user's
repository across removal. This is not a purge or a settings migration
test. Inspect `runtime/removal.log` in CI or `ubuntu-package/removal.log`
in the release runtime diagnostics alongside the launcher and ABI reports.

Offline Debian 12 rehearsal with CI archive SHA-256
`7675ebf64af45006b607c5e5523094945f0b41f9a9e711609452ad4dd26558d6`:
both slim and full documentation installs passed all 11 removal path
checks. A wrong archive digest and a changed installed notice stopped
before removal. An unchanged installed database record, a dangling
executable symlink and a changed user file each failed afterward.
Local logs: `target/local-review/removal-9-tXHMa1/`. This is not
qualification of the next publisher archive.

#### Recheck hosted lifecycle evidence in the release handoff

The five successful runtime lanes include `abi-runtime.json`,
`installed-launch.log` and `removal.log` alongside native reports in
their attempt-specific release artifacts. The [release handoff](specifications/application-updates.md)
checks these on download and reuse, before offline signing via `task sign`,
and before publication staging. The ABI report must match the candidate
except for its local archive path. Require both rendered launch modes,
the distribution and version, package and installed file digests, and
the final removal and repository-preservation result. These checks do
not replace selection of the successful workflow run and attempt.

All five runtime jobs in [Desktop CI 49254298977](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49254298977)
passed before the overall run was superseded. Their diagnostics and
12 installed reports matched the archive above. Replaying those files
in a simulated release directory passed on all five systems. This was
not a release workflow or signature check. Retained ZIPs and replay:
`target/local-review/removal-9-tXHMa1/hosted/` and
`target/local-review/receipt-9-54mQ82/`.

### Publisher candidate 0.2.3 install, launch and removal

[Run 49293279906, attempt 1](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49293279906/attempts/1)
qualified the unsigned amd64 archive built from
`ad5def68469df7bb087184b2a5d0175cff6ccf96`. The download verifier accepted
the publisher preflight and all 53 reports. The
[notice and source review](debian-candidate-review.md#publisher-candidate-v023)
used the same bytes.

- Archive SHA-256: `9f5f54df0f5701352c6f7f3b5190631261c525164ba054a8bc1a0d1f64d183f4`.
- Executable SHA-256: `2673ec01f5fde5bb54e158e6215576f717bfe930cc3073b3ac0e5c00a8f93ad9`.

| Container baseline | Passing reports | ABI and installed identity | Desktop and command launches | Removal and checkout preservation |
| --- | ---: | --- | --- | --- |
| Ubuntu 22.04 (Git PPA) | 7 | Pass | Pass | Pass |
| Ubuntu 24.04 | 38 | Pass | Pass | Pass |
| Ubuntu 26.04 | 4 | Pass | Pass | Pass |
| Debian 12 | 2 | Pass | Pass | Pass |
| Debian 13 | 2 | Pass | Pass | Pass |

Each runtime lane supplied `abi-runtime.json`, `installed-launch.log`
and `removal.log`. All five removal logs confirmed 11 paths checked and
the owned repository preserved. These checks do not qualify another
build of the same version, a signature, or an upgrade from a prior release.

### Published 0.2.0 install, launch, and removal

The [hosted v0.2.0 candidate run](https://github.com/Git-Khronos/Git-Khronos/actions/runs/47716236498)
passed all 52 installed checks. Each required scenario's receipt
identifies that installed package, not an extracted or test-key build.
The installed archive's SHA-256 matches the publisher-signed release:
`a821c7bc502501005eaddb8b2cb0aa56d2fc563665504be483490258c9ab433c`.

A second, independent run verified the publisher signature and used
that unchanged archive for the complete package lifecycle. Debian 12
and 13 and Ubuntu 24.04 and 26.04 passed on disposable containers.
Ubuntu 22.04 passed in the documented conditional Jammy environment
with the distribution WebKit and newer Git 2.56.1 from the
[Git project's signed PPA](https://git-scm.com/install/linux).
The stock Jammy image could not satisfy the dependencies. Do not list
this as an unconditional Jammy install or change a user's repositories.

Each passing lane checked the installed executable and desktop entry
against the archive, validated the launcher, and observed rendered
windows from both the desktop-entry and command-line paths on a
private Xvfb display. The installed ELF resolved its required libraries
to packages in the container; this was not a license or corresponding-source
review of those OS libraries. APT removal removed the executable,
launcher and package notices; `dpkg --audit` was clean. The owned
checkout's HEAD, status, index and dirty file matched before launch
and after removal. No host package state or display was used.

Exact archive, container image IDs, logs and retained scripts:
`target/local-review/publisher-installed-lifecycle-iPVkV2/`.
This verifies the lifecycle portion of
[#9](https://github.com/Git-Khronos/Git-Khronos/issues/9) on the already
published bytes. Source and notice review under
[#8](https://github.com/Git-Khronos/Git-Khronos/issues/8) is separate
and was not established by that run. Each future archive needs its own checks.

Desktop CI compiles the pinned Tauri WebDriver bridge once in the same Jammy
image, in parallel with the package. Each extracted-package lane requires the
tool job to pass, verifies the downloaded bridge against its SHA-256 manifest,
and installs it before launching WebKit. Desktop CI's installed Ubuntu and
Debian lanes use the same verified bridge when it is available. If the bridge
job fails, the installed matrix can still build its own pinned bridge for
diagnostics; the Jammy native gate cannot pass. All installed lanes still
provision and verify their own matching WebKitGTK and WebKitWebDriver.
Signed release qualification always builds its own pinned bridge.
The aggregate gate also runs on Ubuntu
24.04; it does not build or execute the package. It still requires
the build, every Jammy lane, and the fixtures to succeed. In run
46067064552 the fixture action took 52 seconds on the build's critical path;
that time is now overlapped, not removed from validation. Measure the
end-to-end effect in hosted CI; the slowest renderer shard may still finish
after all Jammy jobs.

The first hosted split run (46071498371) passed the dedicated fixture job.
Its Debian build step started at 21:39:24 UTC while the fixture action was
still running (it passed at 21:39:45 UTC). This confirms the dependency was
removed without dropping the check. It does not by itself measure a
whole-workflow speedup.

From the package build job's start to the verified artifact upload, run
46067064552 took 9 min 10 s and run 46071498371 took 7 min 10 s. The
earlier in-job fixture step accounts for 52 seconds of the baseline time;
provisioning and compilation also differed. This is a two-run observation
of artifact availability, not a guaranteed two-minute improvement.

In run 46058006158 the primary native report contained 335 distinct
scenarios. All named scenarios from the focused file-tools, merge-preview,
and working-tree-recaps reports also appeared in that primary report.
Those three focused runs took 60.5 s, 17.7 s, and 18.5 s respectively.
For a full Jammy CI run, the primary lane can delegate the duplicate
file-tools workflow to the required supplemental lane, which tests the same
verified package. Its report is labeled `full-with-file-tools-delegated`
and lists `file-tools` in `delegatedSuites`; it is not a standalone full
acceptance receipt. The default local and release full suites retain
file-tools. The merge-preview and working-tree-recaps coverage is unchanged.

In a local extracted-package rehearsal, both lanes passed against identical
Debian archive bytes. The primary reported 332 scenarios; the focused
file-tools lane reported 23. Comparing unique names against the 335-scenario
hosted baseline showed four scenarios removed from the primary; all four
passed in the supplemental lane. One new worktree scenario passed in the
primary. This proves named coverage on that package, not a wall-clock saving:
measure that on GitHub runners after the change lands.

Hosted run 46071498371 then passed both Jammy lanes against one archive:
333 reported primary scenarios, 24 in the focused file-tools report, and
every scenario name from the 335-scenario baseline present in at least one
lane. The primary was no longer the last lane to finish. From artifact upload
to the required Jammy gate, this run took 7 min 58 s versus 8 min 20 s in
run 46067064552. Different runner and case timings prevent attributing all
of that change to delegation. The supplemental lane is now the longer one
in this pair; moving more work there is not an established speedup.

The installed-matrix job summary lists which suites passed, failed, or were
interrupted. For an ordinary failure, the job log also prints the command
to rerun just the failed suites in the same environment.

## Focused Git command reference

```sh
pnpm nx run desktop:native-git-documentation -- --package "$archive"
```

The packaged app opens contextual Fetch help, moves from the selected topic
to its manual link by keyboard, and restores focus on Escape. A disposable
`xdg-open` fixture records the exact URL for each explicit request without
starting a browser or contacting an external site. It also refuses one
request so the suite can verify that an error is focused and retry works.
Git independently verifies that HEAD, refs, index, config, and working files
stay unchanged.

The updater has a separate focused check:

```sh
pnpm nx run desktop:native-application-update-release-link -- --package "$archive"
```

The owned launcher refuses the official release address first. The test
uses keyboard copy and paste on a private Xvfb display to verify the exact
fallback address, then retries the launcher. It does not install an update,
contact a release server, or read the host clipboard.

`pnpm nx run desktop:native-file-manager-launch -- --package "$archive"`
uses the same owned Linux launcher to verify that the app reports an
immediate file-manager refusal. Retrying hands off one absolute checkout
path, including spaces, without changing repository state.

## Renderer recovery evidence

The installed X11 recovery probe requires the replacement renderer to
respond to Ctrl+P and Escape on a private Xvfb display before inducing
another crash. A nonblank frame alone is insufficient: X11 can still show
the previous renderer's frame while WebKit starts its replacement. The
probe exercises only the read-only command palette, never a Git action.

## Reproduce the reviewed stash workflow

Use the exact fixture-key build or production candidate selected for review.
Run this focused suite in a prepared Linux acceptance environment:

```sh
pnpm nx run desktop:native-stash-review --output-style=stream -- --package "$PACKAGE" --expect-package-sha256 "$SHA256"
pnpm nx run desktop:native-stash-selection --output-style=stream -- --package "$PACKAGE" --expect-package-sha256 "$SHA256"
```

The review suite reuses the toolbar, staged/working/untracked content, and
keyboard checks from the publisher-environment suite. The selection suite
covers exact path scope, filtering, pagination, and apply collisions. Neither
replaces the required release check. They extract the reviewed package into
isolated fixtures without installing it.

### Stash restore conflicts and untracked obstructions

```sh
pnpm exec nx run desktop:native-stash-restore --skipNxCache -- \
  --package "$PACKAGE" --expect-package-sha256 "$SHA256" --output "$EVIDENCE"
```

The `55aad8d7` Debian archive (SHA-256
`f021e91c951c4f7c7a4bb641ad617da1d84e8e784bc9e0221623a1957c4199aa`)
passed six scenarios on private Xvfb with packaged WebKitGTK. Each stash
contained staged, unstaged, and untracked changes:

- Pop and Apply with staged-state restoration both leave a conflicted stash
  intact. The UI directs the user to the exact conflicted file. Their partial
  results match separate stock Git fixtures, including index entries,
  conflict markers, and the untracked file already restored by Git. Neither
  action starts a merge operation.
- An occupied untracked destination instead shows that nothing was applied.
  The index, working bytes, and refs stay unchanged. After the test explicitly
  moves the local file, the user-initiated retry restores the expected scopes.
  Apply restores the saved staging and keeps the stash; normal Pop restores
  working changes without restoring staging, removes the applied stash from
  the stash list, and preserves its object in Recovery History.

The package and original build receipt are under
`target/local-review/nested-submodule-48-9EZ5y3/candidate-rID18M/`.
Independent Git observations and the local run reports are under
`target/local-review/stash-apply-pop-49-sOIA3l/`. No production behavior was
changed for this qualification.

## Latest 0.1.6 local qualification

The newest worktree-focus test-key archive has SHA-256
`46247c359ff192d6e2e04183e583f671d5232b968ae42092e5013d03e815765f`.
It passed all 52 installed reports in one clean run across Ubuntu 22.04,
24.04, and 26.04 and Debian 12 and 13. The Ubuntu 22.04 publisher
environment passed all 331 scenarios, and the strict test-publisher
verifier accepted reports for this exact archive. The offline test-key
updater rehearsal also accepted the verified bytes and rejected a modified
body.

The same exact archive was then installed as an APT upgrade from public
0.1.5 on all five baselines. Each upgrade preserved a dirty checkout's
branch, index, staged and unstaged changes, and untracked file; both X11
launch paths and repeated renderer recovery passed, followed by a fresh
interactive launch. Logs are under
`target/local-review/current-exact-upgrade-launch-20261126T133118Z/`.
The clean acceptance matrix and verifier are under
`target/local-review/jammy-worktree-qualification-low-load.RIvp3O/`.
The test-key artifact is not production-signed or published; these checks
do not qualify the actual Windows-pinned WSLg shortcut or a hosted release.

The preceding test-key archive includes the changed-files focus fix, the
toolbar keyboard recovery fix, and the earlier discard, recap, workspace,
and GitLab changes. Its SHA-256 is
`1415e37857fea3f57a2dd5f58f87f6fab05e5404c91f5a383a05a5d741e6a5b7`.
It passed all 52 installed reports in one run across Ubuntu 22.04, 24.04,
and 26.04 and Debian 12 and 13. The Jammy publisher-environment report
passed all 330 scenarios, and the test-key trust verifier matched the
exact archive. The focused installed recap suite also passed all 28
scenarios, including final-page focus with animation frames suppressed.

See `target/local-review/jammy-pagination-focus.Mw4Urs/HANDOFF.md` for
the preview command, the build receipt, inventories, and exact-artifact
reports. This archive is not production-signed. Upgrade, launch, or
signing reports for the older digests below do not qualify its bytes.

### Earlier per-file discard qualification

The earlier test-key archive includes the per-file discard button's busy
state. Its SHA-256 is
`2fc9a868cfbb1390e37f9728d498631d5e6400f093635795d1a6b63a4550b9d9`.
It passed all 52 required installed reports in one local run across five
Linux baselines, including all 329 scenarios in the Ubuntu 22.04 publisher
lane. The strict package and test-publisher verifiers passed. The focused
busy-discard test failed on the prior archive on WSLg and passed on the
new archive on both WSLg and Ubuntu 22.04. The new archive also passed the
no-install preview check, and a manual APT upgrade from public v0.1.5 on all
five baselines preserved the dirty checkout and index. Both X11 launch paths
and repeated renderer recovery passed after these upgrades.
See `target/local-review/jammy-row-discard-preview.s2HjIw/`
for receipts and the package and source SBOMs. This archive has not been
signed for release or published; the offline updater rehearsal below
applies to the previous archive.

### Previous 0.1.6 local qualification

The test-key archive including the working-tree keyboard and scroll fixes
and the stash-review refresh fix has SHA-256
`8ca22c68d893436cb25631d9d94c2ace07b02b1a7aff1f5acbe5b9ef5f55a926`. All 52 installed release checks passed in one local matrix
across the five Linux baselines, with no report substitutions. The
required Ubuntu 22.04 environment suite passed all 329 scenarios. The
package also passed the focused stash review, three live WSLg XWayland
launch probes, and APT upgrade from public 0.1.5 on all five baselines
without changing the dirty Git fixture. Both X11 launch paths and three
responsive renderer recoveries followed by a fresh launch passed on
each baseline.

Evidence is under `target/local-review/jammy-stash-refresh.tR8W4jlN/`.
The initial qualification and WSLg and upgrade checks are there. A later
rerun with the catalogue and editor harness fixes passed all 52 reports
again, with 329 scenarios in the publisher lane and no report substitutions.
See the directory named by `repaired-harness-matrix.path` for the exact-package
and publisher verifier results and `updater-rehearsal-final.log` for the
offline update check. The interim `latest-harness-matrix.path` run that
passed 48 of 52 reports remains separate. No production signing, hosted
qualification, or publication was performed.

## Earlier 0.1.6 keyboard navigation qualification

The Jammy-built test-key archive containing the WSLg fix and the
expanded file-list Home/End fix has SHA-256
`312a7de8c679928cf03754a7c9ce57f2154032da1997444da3485294874a4976`. All 52 installed release checks passed across five Linux
baselines in the selected evidence set; this was **not** one clean matrix
attempt. The failed Debian 12 incoming-link, Ubuntu 26.04 GitLab and Jammy
publisher reports are retained alongside their passing isolated reruns.
The Jammy rerun exercised 328 scenarios, including the stricter reviewed
prune check. Ubuntu 24.04's 35 review suites passed in three parallel
groups. Each required suite is backed by one complete passing report;
none combines scenarios from separate attempts.

Evidence is under `target/local-review/jammy-working-tree-nav.espDUuED/`:
`current-verified-release-matrix.json` and `selected-report-paths.txt`
record the selection, and `signed-rehearsal/` records offline signature
and updater verification with a fixture key. End reproduced the last-row
failure on the earlier archive; both Home and End passed without writes
on this archive on Ubuntu 22.04 and 24.04. Three WSLg XWayland launches
painted with the automatically routed accessibility address. The public
0.1.5 upgrade preserved a dirty fixture on all five baselines. Both
launch paths and forced renderer recovery also passed on each baseline,
with Debian 12's initial parallel recovery failure retained and a
passing isolated run. This is not production signing or publication.

## Earlier 0.1.6 WSLg release-notes qualification

The archive with the WSLg fix documented in its packaged changelog has
SHA-256 `2dae2bcb1632957cb6fed701a2717c3f8fa2deabe3f90ecf7034d142c2facd95`.
All 52 installed reports passed in the same local matrix run across the
five Linux baselines, with no substituted reports; Ubuntu 22.04 passed
all 327 environment scenarios. The strict verification, the three
WSLg XWayland launches, and the fixture-key offline update rehearsal
are in `target/local-review/jammy-wsl-release-notes.8EXlzRZm/`.
The executable hash matches the prior WSLg-fixed archive; only the
changelog and its packaging checksum entry differ in the extracted data
and control files. With these exact updated bytes, the APT upgrade
from public 0.1.5 preserved a dirty checkout on all five baselines;
both X11 launch paths and renderer recovery passed
(`upgrade-launch-baselines/`). The publication workflow's local
notes extraction includes the WSLg mitigation
(`signed-rehearsal/release-notes.md`). No production signing or
publication was performed.

## Earlier 0.1.6 WSLg mitigation qualification

The Jammy-built test-key archive with the WSLg startup mitigation has
SHA-256 `9dfa58867a77315399a2531adcc2ee0e371f8865b98e59e2c6f276ee07dc2293`.
Its passing 52-report matrix is in
`target/local-review/jammy-wsl-accessibility.teiVXWF6/verified-release-matrix-with-reruns.json`.
The uninterrupted matrix had two early, unclassified GitLab connection
failures; both passed when rerun in fresh containers against the identical
archive. The verifier rejects the original failing set. Both attempts
and the replacement rule are retained. The Ubuntu 22.04 environment
suite passed on the first attempt with this archive.

The same bytes passed WSLg XWayland launch with the automatic accessibility
address, native Wayland and explicit-address controls, fresh install and
launch on five Linux baselines, the Ubuntu 24.04 manual upgrade and
renderer recovery, and the offline signed-update rehearsal with a test key.
The existing Windows pin, production key, and hosted release are not
qualified by these local tests.

## Earlier 0.1.6 keyboard-focus qualification

The Jammy-built package
`e62c2674d6be4ada7f957326cc012ea9a48c464251b6db9e7ff8ae2c7058ea61`
passed the Ubuntu 24.04 installed clipboard checks, including opening a
branch menu with Shift+F10, navigating with the arrow keys, and pressing
Enter to copy. Focus returns to the branch. The previous archive failed
that focus assertion. Both clipboard checks also passed on Ubuntu
22.04 and 26.04 and Debian 12 and 13 (`reference-copy-baselines/`).
Evidence is in
`target/local-review/jammy-ref-copy-focus.duLp0tGX/`.
The exact archive passed all 52 installed release checks across Ubuntu
22.04, 24.04, and 26.04 and Debian 12 and 13
(`verified-release-matrix.json`). The initial Ubuntu 22.04 environment
run failed while waiting for a configured-tool control; the same archive
passed all 327 scenarios after the harness waited for that control to
be ready. Both attempts are retained. Replaying the original report set
without the replacement fails the strict verifier
(`original-matrix-rejection.log`); the passing set substitutes only the
Ubuntu 22.04 environment report. The exact archive also passed the
APT upgrade from public 0.1.5, both X11 launch paths, and renderer
recovery on all five baselines (`upgrade-launch/` for Ubuntu 24.04;
`upgrade-launch-baselines/` for the other four). The upgrade preserved
the owned dirty checkout, including its branch, index and working files.
The offline signed-update rehearsal with the fixture key also passed.
The three installed update-consent scenarios passed per baseline
(`matrix-noble/reports/application-update-consent-*/` and
`update-consent-baselines/`). Manual checks worked without automatic
consent, and opt-in and opt-out persisted after restart. Those isolated
checks did not contact the production updater endpoint.
The exact archive passed all 22 installed file-history checks on each
baseline (`current-file-history/` for Ubuntu 24.04 and
`file-history-baselines/` elsewhere). The suite covers deleted paths, full
commit ID copying, starting revision changes, and keyboard navigation.
All 26 installed working-tree recap checks passed on each baseline
(`current-working-tree-recaps/` for Ubuntu 24.04 and
`working-tree-recap-baselines/` elsewhere). They cover index-relative line
counts, compact bulk actions, and the collapsed Staged header docking at
the bottom. The four installed large-discard checks passed on each
baseline, including recovery of CTI-shaped paths and sizes after
restart and preservation of the staged-only sibling
(`matrix-noble/reports/discard-large-*/` and `discard-large-baselines/`).
All seven installed selective-discard checks also passed on each
baseline, including the tracked nested lockfile, unchanged index and
sibling edit, and restored working bytes after Undo
(`matrix-noble/reports/discard-subset-*/` and `discard-subset-baselines/`).
The nested-deletion, stale-review and size-limit suites passed on all
five baselines (Ubuntu 24.04 release reports and `discard-safety-baselines/`).
These checks cover Undo/Redo for a nested deletion, refusing changed
review scope without discarding, and an actionable size limit without writes.
The fixtures use synthetic data; the real CTI checkout was not modified.
All 25 installed worktree checks also passed on each baseline
(`matrix-resolute/reports/worktrees-*/` and `occupied-worktree-baselines/`).
They verify that double-clicking an occupied `dev` branch opens its
registered primary checkout from a linked checkout without detaching HEAD
or altering dirty work, and that a stale owner is not used as a fallback.
The same archive also passed fresh APT install, both X11 launch paths,
and APT removal on all five baselines (`x11-launch-baselines/`). Both
launches rendered a nonblank window, and removal preserved the test
user’s file. The initial probe runs lacking Node are retained separately;
Xvfb does not qualify a Windows-pinned WSLg shortcut.
A separate local WSLg XWayland command launch of the exact extracted
executable, with a private profile, rendered a nonblank window
(`wslg-xwayland-exact/`). The probe matched the window to the owned process
and counted 544 sampled colors. Launching the unmodified desktop entry
with a private PATH wrapper pointing to the exact extracted executable
also rendered a nonblank XWayland window (`wslg-desktop-entry-exact/`). A private-profile native Wayland launch also committed a non-null buffer
for the app's toplevel and received a compositor frame callback
(`wslg-native-wayland/`). This is protocol evidence, not a pixel or
Windows-pinned shortcut check. The user's existing profile was not used.
A read-only check of the workstation's Start menu and taskbar links
found identical `wslg.exe` targets and Git Khronos launch arguments
(`wslg-desktop-entry-exact/windows-shortcut-metadata.json`). Neither
Windows link was started or modified. A separate launch through the same
Windows `wslg.exe` target and distribution rendered nonblank XWayland
pixels from the exact extracted app (`wslg-windows-launch-bridge/`).
It passed a private test command in place of the original shortcut
arguments, not a click on the existing pin with the user's profile.
A follow-up found a visible, nonminimized 1011 × 665 Windows window
during that launch (`wslg-windows-visible-window/`). An in-memory
Windows capture of only the owned window found 377 distinct sampled
colors; no image or full-desktop capture was saved
(`wslg-windows-window-only-paint/windows-paint.json`).
The same Windows capture API returned a uniform image for a visible
native Wayland launch (`wslg-windows-native-wayland-paint/`). A separate
screen probe checked window ownership at each sampled point and found
153 colors across 920 visible points of the app window
(`wslg-native-wayland-screen-sample/`). Only aggregate counts were
retained. The uniform off-screen capture did not mean the native
Wayland window was blank on the Windows desktop.
The two successful XWayland pixel checks emitted the reported DRI3
warnings. The native Wayland trace emitted the reported Mesa/Zink and
DRI2 warnings before successful buffer commits and a frame callback.
These observations show that the warnings alone do not indicate a
failed launch; they do not prove GPU acceleration or explain a blank
Windows window.
Two additional private XWayland launches exited with SIGSEGV before
window interaction, both after reporting a missing accessibility-bus
socket (`wslg-owned-window-lifecycle*/`). The matching kernel messages
placed both faults at the same offset in the workstation's ATK
accessibility bridge (`libatk-bridge-2.0.so.0`, local symbol
`spi_register_object_to_path`); this locates the fault, not its cause.
Supplying the address from the
test's own D-Bus session preserved accessibility and produced a rendered
window that Windows resized, minimized, and restored
(`wslg-owned-window-private-accessibility/windows-lifecycle.json`).
This isolates a potential test-environment factor; it does not establish
an application fix or explain the original taskbar-pin incident.
An isolated Ubuntu 26.04 Xvfb launch with a deliberately missing
test-owned accessibility socket emitted the same warning but still
rendered (`owned-x11-accessibility-container/stale.log`). So the warning
alone is insufficient to reproduce the WSLg crash. The control lane
lacked an accessibility service in that container and did not qualify
private-bus routing there.
A paired WSLg launch check used the live session bus and fresh private
profiles. The exact app crashed in all three XWayland launches with
automatic accessibility-bus selection. Passing the accessibility address
queried from that same session made all three render
(`wslg-default-session-sample/` and
`wslg-default-session-explicit-accessibility/`). No accessibility service
was disabled and no system setting changed.
The GNOME bridge's published [ATK registration source](https://gnome.pages.gitlab.gnome.org/at-spi2-core/coverage/atk-adaptor/accessible-register.c.html)
and [bus initialization source](https://gnome.pages.gitlab.gnome.org/at-spi2-core/coverage/atk-adaptor/bridge.c.html)
are consistent with a failed initialization leaving no bridge state for
later registration. They are not a backtrace of this particular build.
For an app-side mitigation, preserve explicit accessibility settings and
query the live session's accessibility service before GTK on the affected
WSLg X11 launch path. Bound that query, pass the address only to the app
process, preserve launch arguments, and do not disable the bridge or write
the global X11 property. Keep the original launcher and the signed-package
identity checks intact. Qualification needs a fresh package and controls
for native Wayland, non-WSL Linux, and an unavailable service.
The startup mitigation now queries the existing local session over GIO
with a 600 ms deadline, then re-executes the same app image with the
resolved address if needed. The WSL X11 debug build rendered in all
three fresh-profile attempts; the probe verified that the app received
the live address without a caller override (`wslg-debug-routing-validation/`).
The follow-up Jammy archive (SHA-256
`9dfa58867a77315399a2531adcc2ee0e371f8865b98e59e2c6f276ee07dc2293`)
passed three real WSLg XWayland launches with the live address and original
argument vector confirmed. On the same archive, native Wayland committed
its window buffer without the X11 routing, and an explicit caller-supplied
address was preserved.
Launching the same archive via the Windows WSLg bridge with its default
environment selected native Wayland and produced 143 distinct colors
across 920 sampled Windows points (`wslg-windows-default-backend/`).
That test used a temporary profile and did not click the existing pin.
It does not connect the X11 accessibility crash to the original pin issue.
A Windows bridge launch forced through XWayland also passed with the new
archive: it obtained the live address without a caller override and drew
159 colors across 976 owned Windows points
(`wslg-windows-x11-repaired/`).
The repaired executable also appeared in the live AT-SPI registry with
its accessible window under the owned process ID
(`wslg-accessibility-tree/`). This verifies that accessibility was not
merely left configured; it does not substitute for screen-reader review. Its evidence is in
`target/local-review/jammy-wsl-accessibility.teiVXWF6/`. The prior 52-check
matrix does not qualify these new archive bytes; use the new 52-report matrix above.
An isolated Ubuntu 26.04 X11 control with the WSL marker and no
accessibility service still drew a window and did not set an address
(`wslg-no-accessibility-service-control/`). The new archive, build
receipt, software inventories and checksums are staged locally for
verification after the exact-artifact matrix; nothing is signed for
production or published.
Fresh install, desktop-entry launch, terminal launch, and removal of the
new archive passed on all five Linux baselines (`x11-launch-baselines/`).
Removal preserved the owned user's file. Ubuntu 24.04 also preserved
a dirty checkout while upgrading from public 0.1.5 and relaunched after
induced renderer crashes (`upgrade-launch/`).
No public release or production-key qualification was performed.

## Manual Windows taskbar pin check

### Installed 0.2.0 launch from the Windows pin (#51)

On 2026-12-13 the user launched Git Khronos from the existing Windows
taskbar pin with no Git Khronos process running in the DEV WSL distro.
The user confirmed that a menu opened with a click, Esc dismissed it,
and resizing, minimizing and restoring the window worked. These are
manual observations, not synthetic input or a Start menu launch.

The retained local Debian build came from clean commit
`71667af783ebbd6ddad881b06a28f84d0ab877d2`. Windows `Get-FileHash` and
Linux SHA-256 agreed on all three files:

| File | SHA-256 |
|---|---|
| Installed build's retained Debian archive | `b9ba8e8444ca8899f9b79b339943825589e9003fcc8201e658bd230a8fcefbce` |
| `/usr/bin/git-khronos` | `62a337b6838b0fd17eade385d13e578fc1cdd63531884b8b0f4b89f21313c438` |
| `/usr/share/applications/git-khronos.desktop` | `9139aac29a7a8e4013f94938382cdf64a7920447ea1a3f9cd2264e5e637ed6b3` |

The archive matched the retained package receipt and checksum from
the installation run. Both installed files matched their archive members;
`task install:linux:status` and `dpkg -V git-khronos` passed. The new
process in DEV started under a WSL relay and its executable matched
the installed file by device, inode and digest. Windows shortcut metadata
included an implicit WSLg link targeting DEV and `git-khronos`. The user
identified the launch path; shortcut discovery alone cannot prove a click.
This result applies to this local archive, not the publisher build, a
native Windows installer or every WSLg pin. Local receipts:
`target/local-review/windows-pin-live-yieBVo/` and
`target/local-review/windows-terminal-QlspgD/`.

### Earlier diagnostics and repeat procedure

The qualified `v0.1.6` Debian candidate from GitHub run `46037054803`
(SHA-256 `b5a0ca5aea4d6cebc04ae6c530a02aa5c093776828ad715620024a97856e6590`)
was also extracted and launched on WSLg with a disposable profile and
private session bus. Native Wayland committed a non-null buffer to the
Git Khronos top-level surface despite Mesa/Zink and EGL warnings. XWayland
mapped an owned window and returned 412 distinct colors from that window
despite DRI3 warnings. These checks show that those messages alone do not
establish a blank-window failure. They did not exercise the Windows pin,
the user's existing profile, or the Windows desktop compositing path.

Use the installed build and profile you intend to qualify. First compare
the installed files with the reviewed archive using
`task install:linux:status -- "$archive"`. This compares installed payloads;
it does not recover the digest of the archive used by an earlier install.
Different Debian archives can have identical installed executable and
desktop-entry bytes. Record the SHA-256 of the exact archive from the
installation record as well as the two installed-file checksums. If the
install record is missing, qualify a new checksum-pinned installation in an
approved Windows/WSLg setup rather than assigning a digest to the old one.

Save work, quit Git Khronos,
then open it from the existing Windows taskbar pin. Verify that the
window opens, redraws after a resize, and can minimize, restore, and close.
Repeat from the Windows Start menu and the Linux terminal only if the pin
fails, closing the app between attempts so an already running process
does not satisfy a launch check. Record the failing path and whether
the window was missing, blank, or unresponsive. From the affected WSL
distribution, run `task doctor:wslg` before changing the shortcut or
restarting WSL. This reads the compositor log without starting or stopping
anything; its result is not a window visibility check. It inspects complete
lines in the last 1 MiB of a regular log, not older sessions outside that
window. Run
`task doctor:wslg -- --log "$saved_log"` to inspect a previously captured log.
Add `--endpoints` when diagnosing the current shell to check the local Wayland
and X11 sockets. This does not connect to the display or verify that a window
can render.
Add `--app-log "$captured_stderr"` to classify DRI3, EGL and Zink warnings
without printing the app log. These warnings are not on their own evidence of
a blank window and do not trigger the WSL restart recommendation.

If the window is actually blank or missing, quit the existing instance and
run `LIBGL_ALWAYS_SOFTWARE=true git-khronos` as a one-launch comparison.
[Mesa documents this EGL software-rendering switch](https://docs.mesa3d.org/egl.html#bootstrapping).
Do not persist the flag merely to hide a warning. This test does not change
the pinned shortcut, repair WSLg, or affect installer authorization.

The Debian desktop entry also offers **Launch in Graphics Compatibility
Mode** where the Linux launcher exposes desktop actions. Quit an existing
instance first; the action only affects a new process. It runs the same app
with WebKit compositing disabled for that launch, without editing settings,
changing the normal launcher, or changing URI handling. Use it for diagnosis
of rendering trouble, not as a default. Windows-pinned WSL shortcuts may not
expose Linux desktop actions.

A follow-up probe on the installed public 0.1.6 executable and desktop entry,
verified byte-for-byte against the archive above, rendered both launch paths
on private Xvfb (544 sampled colors each) despite DRI3 warnings. The live
WSLg diagnostic reported both local display sockets present and redirection
enabled. Those observations isolate the checks: Xvfb proves the installed app
can render in a controlled X11 session, and the socket probe does not prove
that the actual Windows-pinned window renders.

For [#51](https://github.com/Git-Khronos/Git-Khronos/issues/51), a read-only
check of the installed 0.2.0 build in `DEV` matched both the executable and
the desktop entry from two archives with different SHA-256 digests
(`11de4a9e…` and `cf822361…`). The session had no working Windows executable
interop, and an existing Git Khronos process was left running. No pin was
activated or independently identified and no input was sent; the Windows
launch and input checks remain open. Local checksums and interop observations
are in `target/local-review/windows-pin-51-Q7aswB/`.

A later read-only check with interop working used the retained package
from the `71667af7` install. Windows `Get-FileHash` read the archive,
installed executable and desktop entry through `\\wsl.localhost\DEV`.
Linux independently checked the archive against the build receipt,
compared the two archive members to the installed files and verified
that the running process used the same executable inode and bytes.

| Item | SHA-256 on both systems |
|---|---|
| Debian archive | `b9ba8e8444ca8899f9b79b339943825589e9003fcc8201e658bd230a8fcefbce` |
| Installed executable | `62a337b6838b0fd17eade385d13e578fc1cdd63531884b8b0f4b89f21313c438` |
| Desktop entry | `9139aac29a7a8e4013f94938382cdf64a7920447ea1a3f9cd2264e5e637ed6b3` |

The Windows shortcut scan found a Start Menu entry and an implicit
shortcut targeting an existing WSLg bridge with `DEV` and the relative
command `git-khronos`. No matching TaskBar-folder link was found. This
does not exclude a pin or identify the origin of the running process.
No shortcut was changed or activated. For #51, repeat the identity
checks around a witnessed launch from the actual pin, with no existing
instance, and verify pointer and keyboard input in that same window.
Local records: `target/local-review/windows-pin-recheck-ytAN88/`.

## GitLab catalogue stale-element regression

The exact archive passed 48 installed GitLab scenarios on each of the
five baselines. Each report includes three real WebDriver checks: recover
from an explicit stale-element refusal, ignore a disabled duplicate, and
wait for delayed navigation before clicking exactly once. The recovery
is limited to local navigation; it does not replay a provider operation
or a click whose outcome is unknown. The latest fork catalogue test
captures ready controls before clicking instead of doing a second lookup.
All five installed suites passed again after that change
(`gitlab-single-capture-baselines/`). The strict checker accepted the
52-check matrix with these five same-archive replacements
(`verified-release-matrix-latest-gitlab.json`); the original reports
remain under `matrix-*/reports/gitlab-*/`.

The navigation harness also verifies that a live WebKit page without
animation frames still completes the scroll and hit-target check. The
normal paint wait remains in use when frames arrive; a timer only bounds
that wait. The test suppresses frames in the owned page and counts actual
clicks on the intended control and its disabled duplicate. The installed
release verifier requires this evidence on each GitLab baseline. A lost
WebDriver reply is still reported as uncertain, not retried.

To run the entire suite against an extracted archive in a prepared
test environment, use `pnpm nx run desktop:native-gitlab -- --package
"$archive"`. This includes the loopback SSH clone fixture and requires
a working OpenSSH server executable and helpers. An extracted server also
needs the helpers' runtime libraries; an executable `sshd` alone does
not prove its session helper can start. For the original fork catalogue regression, use
`pnpm nx run desktop:native-gitlab-fork-ui -- --package "$archive"`.
It exercises the actual catalogue transition and the WebDriver readiness
and refusal regressions without SSH. The focused target opens a small
owned repository directly rather than running the general smoke suite first.
It passed the same ten fork and WebDriver assertions on the workstation
(`direct-nx-gitlab-fork-ui-focused/`). The full installed release check
is unchanged.

## Trying the exact local candidate

`task install:linux` builds from the checkout. To try the exact archive
from the acceptance run without changing your installed app, set `archive`
to its absolute path and `reviewed_sha256` to the qualified digest above:

```sh
bash tools/preview-linux-package.sh "$archive" "$reviewed_sha256"
```

The preview needs the runtime libraries already on your system. It shares
your display but uses a temporary profile, session bus and runtime directory.
A separate bus alone would let services such as AT-SPI reuse desktop socket
paths. Git repositories are not isolated; use a disposable checkout.
To test the actual system installation instead:

```sh
sha256sum "$archive"
task install:linux:dry-run -- "$archive"
# Only install if this is the archive you intend to test.
sudo apt-get install --reinstall --no-remove "$archive"
# Quit all running Git Khronos windows and relaunch before testing.
task install:linux:status -- "$archive"
```

Two local builds may both report `0.1.6`. The status task checks the
installed files against the selected archive rather than relying on the
version string. The candidate trusts a test publisher, not the
production update service.

## Rerun the working-tree and reference regressions

On a disposable Linux test system with the reviewed archive already
installed, run the affected suites as one batch:

```sh
GIT_KHRONOS_NATIVE_OUTPUT=/absolute/path/to/new-results \
  bash tools/run-native-suites.sh "$archive" \
  working-tree-recaps discard-subset discard-large worktrees reference-copy
```

The Ubuntu 24.04 batch passed all five suites against the exact archive
(`user-regressions-batch-with-subset/`). Each suite also passed separately
on all five baselines. The harness uses owned temporary
repositories, not the open app or the user's CTI checkout.
For extracted-package checks from the checkout, the matching Nx targets
are `desktop:native-working-tree-recaps`, `desktop:native-discard-subset`,
`desktop:native-discard-busy`,
`desktop:native-discard-large`, `desktop:native-worktrees`, and
`desktop:native-reference-copy`.

## Focused configured-tool acceptance

To exercise configured program profiles and custom actions without
rerunning the full toolkit:

```sh
pnpm nx run desktop:native-configured-tools
```

To test an extracted archive, use `python3 tools/native_acceptance.py
--suite configured-tools --headless --package PATH`. The focused run passed the same
three configured-tool scenarios on each of the five baselines without
first running the generic smoke suite (`configured-tools-focused-trimmed/`
for Ubuntu 22.04 and `configured-tools-baselines/` elsewhere). It covers profile deletion after
its control becomes ready; it does not replace the full environment suite.

## Earlier 0.1.6 full-ref qualification

The Jammy-built 0.1.6 package with **Copy full ref** has SHA-256
`731adcc947de13f7caeb56be7b9ee8678b5b420a2def5a4a77809adbbc67744c`.
The installed `reference-copy` suite opens the real local
branch, remote-tracking branch, and tag menus with overlapping names,
pastes each clipboard value into an owned X11 field, and checks that
HEAD, refs, index, and working state are unchanged. It passed on all
five Linux baselines. The 78 focused Chromium reference-action tests
also passed. Evidence is in `target/local-review/jammy-copy-full-ref.z9TkUS7v/`.
The same archive passed all 22 installed file-history checks on Ubuntu
24.04, including a real root-commit blame action: **Parent** explains
that no parent exists and leaves the displayed file, HEAD, and index
unchanged (`history-root-parent/`).
Ubuntu 24.04 also upgraded from public 0.1.5, preserved a dirty checkout,
and passed both X11 launch paths and renderer recovery. The first run
passed the application checks but reported a cleanup error when a Mesa
shader-cache write overlapped removal of the private test profile. A
bounded cleanup retry fixed the harness failure; both logs are retained
under `upgrade-launch/`.
The current archive also passed fresh install, desktop-entry and command
launch, and APT removal on all five baselines. The executable and launcher
matched the archive before launch; removal left the owned test-user file
untouched (`x11-launch-baselines/`).
The same archive passed all 51 checks in the first matrix run. The
Ubuntu 24.04 clipboard test is now a release requirement; the strict
verifier accepts all 52 checks with that same-package report
(`verified-release-matrix-with-ref-copy.json`). To run the focused check:

```sh
pnpm nx run desktop:native-reference-copy -- --installed --package /path/to/package.deb
```

The fixture-key rehearsal verified all
five staged files and the real updater library accepted the signed offer
in a mock runtime set to 0.1.5. These are local checks, not production
publication or a live in-app upgrade.

## Earlier Blame input candidate

The local Ubuntu 22.04 package with the Blame line-input fix and updated
release notes has SHA-256
`d7aeb70d5809e98be3332d26ddc4114d8a044a6fc9855ac84f0abdeebe65ec13`.
On Ubuntu 24.04, all 21 installed file-history scenarios passed. The new
empty-input check keeps focus and the current page, shows an input error
without offering a retry, and then accepts a valid jump. The previous
package failed that check. The embedded changelog matches the source and
the host APT dry run would replace only Git Khronos. In a disposable
Ubuntu 24.04 install, the upgrade from public 0.1.5 preserved a dirty
checkout. Both X11 launch paths and bounded renderer recovery passed.
Fresh installation, both X11 launch paths, and APT removal passed on
all five Linux baselines without changing an owned file in the test
user's home (`x11-launch-baselines/`).
The Ubuntu 24.04 same-version reinstall also proved that the status tool
identifies the exact still-running old executable by PID; the warning
clears after exit and both fresh launch paths render the new package
(`running-same-version-reinstall/`). The command launch still emitted
DRI3 warnings in this Xvfb setup while rendering a nonblank window. This
does not qualify WSLg or a Windows taskbar pin.
All 51 installed release checks passed on the first matrix run across
Ubuntu 22.04, 24.04, and 26.04 and Debian 12 and 13. The strict verifier
bound all reports, including the 326 Jammy environment scenarios, to the
same archive. The fixture-key rehearsal staged and verified all five
release files; the actual updater library accepted the signed offer in a
mock runtime set to 0.1.5. A fresh Ubuntu 26.04 worktree run on these bytes
also proved that double-clicking `dev` from a linked worktree returns to
the registered primary checkout without detaching or modifying either
checkout. A focused Ubuntu 24.04 run also confirmed that bulk discard,
Undo, Redo, and post-restart recovery of the four CTI-sized paths leave a
staged-only file and the index entries unchanged. The Ubuntu 26.04
GitLab rerun passed 48 scenarios, including a real WebDriver probe
that waits for a delayed control and clicks it exactly once. The stricter
matrix recheck requires these scenarios and incorporates the fresh reports
(`verified-release-matrix-delayed-navigation.json`).
These local results are under
`target/local-review/jammy-blame-input.9c2x7bYY/`. They do not replace a
hosted production-key candidate or a live update check.

## Earlier minimap candidate

The Ubuntu 22.04 build with the dense-diff minimap cap has SHA-256
`c9d1a799e54b360164d6086ababb2c300e96d83d397327c3b15afb83a5a71955`.
The focused native history suite passed 21 checks on Ubuntu 24.04, including
clicking **Parent** on a line introduced by a rename and verifying that the
pre-rename path opens at the parent commit without touching the checkout or
index. The same
large-diff fixture rendered 512 decorative marks, down from 8,567 on the
previous package; hunk buttons still navigate to exact changes. The host's
APT dry run would change only Git Khronos. A separate Ubuntu 24.04
container upgraded from public 0.1.5 without changing a dirty checkout,
rendered both X11 launch paths and passed the renderer-recovery check.
These records are under `target/local-review/jammy-diff-minimap.HX1pBqJW/`.
The first Ubuntu 26.04 GitLab lane stopped before dispatching the Browse
GitLab projects click: the Clone tab was visible before its Browse control
was eligible. The harness now waits for the eligible control and captures
it in the same read. A fresh smoke and GitLab run using the unchanged
archive passed after the harness fix; the failing run is retained in
`matrix-resolute/` and the passing run in `resolute-catalogue-readiness/`.
This was distinct from the earlier pre-TCP connection failure.
The strict verifier rejected the original set containing the failure. With
only that lane replaced by the documented rerun, it verified all 51
installed checks, including 326 environment scenarios on Ubuntu 22.04.
`verified-release-matrix.json` binds those reports to the archive. The
fixture-key rehearsal then staged five verified files, and an offline
mock 0.1.5 runtime accepted the signed offer using the real updater
library. No production key, production release, or live updater install
was used.

## Earlier theme-token candidate

The later theme-token cleanup package, SHA-256
`96d88cc6ceea47a1292a32c9b0849a5d9e2bfa571bc0ef12dd84abfa4bfe1c94`,
passed strict verification for all 51 installed lanes. The first run passed
50 lanes; Ubuntu 26.04 GitLab reported an unclassified connection failure
before the fixture accepted TCP. A fresh installed run with the same bytes
and socket-only tracing passed all 47 GitLab scenarios. The failure was not
a WebDriver stale-click refusal, and its cause is not established.
`target/local-review/jammy-theme-tokens.uhYhdqAC/test-publisher-verified.json`
binds the 50 original successful reports and the new GitLab report. The
initial failure is retained in `matrix-resolute/`; the rerun is in
`gitlab-connect-diagnostics/`. The exact archive also passed the
Ubuntu 24.04 APT upgrade and renderer recovery probes in `upgrade-and-render/`.
Four further Ubuntu 26.04 samples in `gitlab-connect-samples/` exercised
the first owned connection after smoke under a two-CPU quota. All negotiated
TLS and recorded exactly one fixture TCP accept and one API request. The
traces cover only `connect` and `getsockopt` in loopback-only containers;
the failed connection was not reproduced with tracing enabled.
Four otherwise comparable runs without tracing also passed
(`gitlab-connect-untraced/`), with one TCP accept and one API request each.
This does not isolate tracing or CPU load as the cause of the first failure.
The fixture-signed assets in `signed-rehearsal/` passed offline updater
consumption from a mock 0.1.5 runtime and rejected changed package bytes.
No production signature or hosted update was used.
Fresh installation, both X11 launch paths and APT removal passed on all
five baselines for this archive (`exact-launch/`). The workstation dry run
(`host-apt-dry-run.log`) would replace only `git-khronos`; it neither
installed the package nor tested the Windows pin.
In a disposable Ubuntu 24.04 system, `same-version-reinstall/run.log`
also proves that reinstalling this archive over a different 0.1.6 build
replaced the executable. The installed-byte checker detected the older
build beforehand, and both launch paths rendered afterward with the dirty
fixture checkout unchanged.
`running-reinstall/run.log` covers a different case: the old app was still
running during same-version replacement. Its executable was unlinked on
disk and the status command identified the old process by PID. After
quitting that owned process, both launch paths rendered the new build.
`final-release-matrix-replay.json` records a fresh strict verification.
Separate negative replays refused both a passing report from the previous
0.1.6 archive and the original failed GitLab report supplied alongside its
passing rerun. A previous version string or a passing replacement does not
make the supplied report qualify.

### Previous theme-recap candidate

The portable package with theme-aware recap labels has SHA-256
`4e84847806319c7c920a66166c797b1319fa40ff3e17b610bdb9bd177dd0fdd8`.
All 51 installed checks passed on Ubuntu 22.04, 24.04 and 26.04 and Debian
12 and 13 in the original matrix run. Ubuntu 22.04 passed 325 environment
scenarios; Ubuntu 24.04 passed 26 recap scenarios including both themes.
The GitLab catalogue, occupied branch, updater consent and discard checks
used these same bytes.

In `target/local-review/jammy-theme-recap.MCkDSylQ/`,
`test-publisher-verified.json` binds the exact package, build receipt and
fixture key to all reports. `upgrade-and-render/run.log` records the Ubuntu
24.04 APT replacement of public 0.1.5, both launch paths, renderer recovery
and unchanged dirty-checkout files. `signed-rehearsal/` contains the locally
verified release assets. The offline updater library accepted the offer and
original package, refused corrupted bytes and offered nothing at the
current version. No production signing, GitHub publication or live
in-app installation was performed.

`exact-launch/` has fresh-install evidence for the same bytes on all five
baselines. The desktop entry and terminal command both drew a nonblank
window. Removal took out the executable and desktop entry and preserved
the test user's file. This does not verify a Windows taskbar pin.

## Earlier 0.1.6 local qualification

The Ubuntu 22.04 baseline test-publisher package with SHA-256
`12d5d9a02e7c8f12b8ac3d4d1a2a0bfaa459ffeb48f2489861554969686eba64`
passed all 49 installed matrix checks on Ubuntu 22.04, 24.04 and 26.04
and Debian 12 and 13, with no retries. The Ubuntu 22.04 environment lane
ran 321 scenarios, including the automatic-update consent description
in the packaged WebKitGTK app. GitLab catalogue and CTI-style discard
checks used the current harness. The production renderer was 292,329 bytes
with no budget warning.

Local evidence: `target/local-review/jammy-current-consent.KebefH/`.
Its `test-publisher-gitlink-gate-verified.json` binds the reports to this
archive, its build receipt and the fixture public key. The release verifier
requires explicit evidence of the packaged consent check and of staging and
unstaging exact binary bytes, executable-bit changes, and a parent gitlink
without touching a dirty submodule. This is not evidence
of production publisher signing, public release, or a signed in-app upgrade.

The `apt-upgrade.QVDULY/run.log` in the same evidence directory records an
offline Ubuntu 24.04 APT upgrade from the checksum-verified public 0.1.5
asset to that exact candidate. Both launch paths rendered after replacement,
and the fixture's HEAD, index, unstaged contents and untracked file retained
their original bytes. This exercised the system package upgrade, not the
in-app installer.

The later host-local build containing the file-history clipboard fix is a
different package (`35deb3edd672f094fac7f5c2ad98e30219f4a6377949f632e086169a754b1481`).
It passed file history (18 scenarios), application updates (23) and discard
subset (7) when installed on Ubuntu 26.04. The package without the fix fails
the new clipboard assertion after switching history revisions. Local evidence
is in `target/local-review/history-feedback-fixed.3ISRj5/`; these focused
results do not transfer the earlier portable package's matrix qualification.

The subsequent Ubuntu 22.04 baseline package containing that fix
(`74b42079472fd17ed21e1b8c2d20ced1b72d52a774de134f41fc68b03ade2929`)
covered all 49 release checks with the receipt selection in
`target/local-review/jammy-history-feedback.mRldMk/test-publisher-clipboard-gate-verified.json`.
The standalone signing preflight and the matrix verifier both require the
installed updater consent scenario. The matrix also requires evidence that
creating a branch from a stash refuses to overwrite ignored local contents
and retains the source stash when restoration succeeds.
The initial reports are retained: Debian 12 incoming-link activation and
Ubuntu 22.04 GitLab passed on rerun without a verified root cause; the
Ubuntu 24.04 working-tree and Ubuntu 22.04 environment lanes passed after
the harness was changed to await Git's authoritative index rather than
only optimistic UI rows. The focused Ubuntu 24.04 file-history suite also
passed all 18 scenarios against this same archive.
Its `apt-upgrade-smoke/run.log` records a fresh check from the public
0.1.5 package to this exact candidate on Ubuntu 24.04: both launch paths
rendered and the dirty fixture's HEAD, index and files kept their bytes.

The host-local 0.1.6 build with the expanded Debian changelog is
`cf5be1c8bc51fef6b4f875ca50aede7ce3f465c5c05746103e7e5b8f230450d4`.
Compared with the preceding host-local build, the extracted changelog is
the only changed payload file and `Installed-Size` is the only changed
control field. The new archive passed 23 installed updater and seven
discard checks on Ubuntu 26.04. Evidence is under
`target/local-review/release-notes-local.SfcHzS/`.

The newer host-local build that adds File History's full commit ID action
(`e7a9132c3729b9bb073078da40afc88c548e4342c263fe07ffa9998cc251c149`)
passed 56 installed checks across tracked-file search, file history, updater
and discard on Ubuntu 26.04. Evidence is in
`target/local-review/history-id-local.Ks9HSq/`.

The matching portable test-publisher build
(`05bd4248033360044b40631c2bd2945bd574fe85e3cf2bcac82e9c409b061c0b`)
passed all 49 checks under the gate that now requires the full commit ID
action. The Ubuntu 22.04 environment lane covered 323 scenarios. Two initial
failures are retained: Debian 12 GitLab passed after the fixture waited for
native capture removal; Ubuntu 26.04's TCP refusal check passed on rerun with
no verified cause for the earlier generic error. See
`target/local-review/jammy-history-id.oq7Ww4/test-publisher-with-rechecks-verified.json`.
The same archive passed an Ubuntu 24.04 APT upgrade from the checksum-verified
public 0.1.5 package, including exact installed executable/launcher matching,
rendering from both launch paths, and unchanged dirty fixture files and index.
See `public-apt-upgrade/run.log` in the same evidence directory.

The host-local 0.1.6 package with the clearer **Excluded** line-recap label
(`516e662e6e366b6ea1735c246b7b51d301df6cd0436ec889ab6478cfc619e557`)
passed 38 installed checks on Ubuntu 26.04, including visible totals,
comparison-base tooltips, tracked-file search and discard recovery.
Evidence is in `target/local-review/recap-label-local.vv7tZ2/`.

The corresponding portable **Excluded** build
(`0636923d0414c31fd6707304bab671e25a8f239a30555b39cf0e4051796789d1`)
passed all 49 installed checks on the first attempt. That includes
323 Ubuntu 22.04 environment scenarios and all 24 Ubuntu 24.04 working-tree
recap scenarios using the updated label and tooltip checks. Its build
receipt, test publisher key, and exact reports are bound by
`target/local-review/jammy-recap-label.WgWuwd/test-publisher-verified.json`.
The same archive passed an upgrade from the public 0.1.5 package on Ubuntu
24.04; see `public-apt-upgrade/run.log` in that evidence directory.
Its `offline-update-consent/` run separately passed a manual check without
opt-in and verified that both opting in and opting out survive restart.
It did not exercise signed download or installation.
On Ubuntu 26.04 the same archive passed 24 focused worktree checks and
20 performance checks. On the 100,000-commit fixture with 64 branches
and 36 linked worktrees, the graph opened in 1.75 s and the working-tree
totals appeared in 2.23 s while renderer tests also ran. At most 57 graph
rows were rendered. See `focused-worktrees/` and `focused-performance/`.
After extending stale-element handling to the local Clone and Browse
GitLab projects controls, the same archive passed all 46 GitLab scenarios
on each of the five baselines. The harness still sends provider connections,
reviews and writes only once. The strict
`test-publisher-catalogue-navigation-verified.json` binds those five fresh
reports and the 44 unchanged lanes to the same archive.
The refreshed Ubuntu 24.04 recap lane passed all 25 scenarios, including
an installed WebKitGTK check at 820 px that keeps the totals, Stage all and
Discard all visible without overlap or checkout changes.
`test-publisher-compact-recap-verified.json` binds that updated report,
the five refreshed GitLab reports and the other 43 lanes to the same archive.

A newer host-local package
(`f83d331b3e9800b6ecffca6adfee8486a4ffa5d7225c50c8f10e3417b78b2191`)
adds ellipsis for long File History subjects. All 20 extracted-package
File History scenarios passed on Ubuntu 26.04 under WSL2, including a real
commit with a long unbroken subject at 820 px and both copy actions.
See `test-results/native/file-history-1795558474486384040/report.json`.
This focused result does not transfer the portable archive's matrix to the
newer package or verify the pinned shortcut.

The corresponding new portable Ubuntu 22.04 archive
(`f484d494084faeee98d6bb72b6cb9206f38e4d53d030df809b434a7e0219da2b`)
requires at most GLIBC_2.34. In an offline Ubuntu 24.04 container, APT
upgraded the public 0.1.5 package to these exact 0.1.6 bytes. Both installed
launch paths drew a nonblank X11 window, and the fixture HEAD, index,
modified file and untracked file still matched their pre-upgrade hashes.
See `target/local-review/jammy-compact-history.rhdw0RLS/public-apt-upgrade/run.log`.
Fresh installations of the same archive also rendered from both launch
paths on all five baselines. APT removal took out the executable and desktop
entry without removing the test user's marker file. See `exact-x11/`;
use `jammy-with-harness-path.log` for the Jammy result, since the first
probe lacked the harness Python path.
An additional Ubuntu 24.04 experiment used private Xvfb and D-Bus to
terminate only the freshly launched app's verified WebKit child. After each
of three crashes the same app process started a replacement renderer and
drew nonblank content. A fourth crash closed the app, and a new launch drew
normally. See `native-renderer-recovery/run.log` in the same evidence
directory. This is not a WSLg compositor or pinned-shortcut test.
Repeat the experiment with
`bash tools/check-installed-x11-launch.sh --renderer-recovery PACKAGE.deb`
as an unprivileged user after installing the exact archive in a disposable
Linux environment. The probe uses its own profile, display and session bus,
and signals only a verified WebKit child of the app it starts.
The Ubuntu 24.04 installed-acceptance job now also runs this probe and
retains `renderer-recovery.log` with the archive digest.
This uses a test publisher key and verifies manual APT replacement, not a
signed in-app update.

The same archive passed all 49 installed matrix checks on the first run,
including 324 environment scenarios on Ubuntu 22.04 and the compact
File History check on Ubuntu 24.04. The exact package, build receipt,
fixture public key and installed results are bound by
`target/local-review/jammy-compact-history.rhdw0RLS/test-publisher-verified.json`.
An offline signing rehearsal then staged and reverified the unchanged
package, canonical manifest, two CycloneDX inventories and checksums.
Negative checks on those bytes refused a different public key, a
valid fixture signature for the wrong version, and a changed manifest
download URL even after updating its checksum. The original set still verified.
It did not publish assets or test an in-app install.
The same installed bytes passed all three checks in
`offline-update-consent/` on Ubuntu 24.04. A manual check ran with
automatic updates off; an opt-in survived restart and triggered an automatic
check; and a subsequent opt-out survived restart and kept the manual check
available. The disposable container had no external network, so it could not
receive an offer or install an update.
All 24 focused installed worktree scenarios also passed on Ubuntu 26.04
(`focused-worktrees/`). Opening an occupied branch went to its registered
worktree without detaching or modifying either checkout. Cancel and a changed
owner both left the dirty checkouts intact.
The Ubuntu 26.04 worktree suite is now a required release lane.
`test-publisher-worktrees-gate-verified.json` binds all 50 required lanes
to the same archive and fixture publisher key.
The Ubuntu 24.04 offline consent suite is also now required for
publisher-enabled candidates. The hosted lane isolates networking before
running the app as the unprivileged runner.
`test-publisher-consent-gates-verified.json` binds all 51 current lanes.
The hardened initial navigation check also passed in all 47 fresh GitLab
scenarios on each baseline. `test-publisher-initial-navigation-verified.json`
binds those five refreshed reports and the 46 unchanged lanes.
The separate Ubuntu 26.04 installed performance run (`focused-performance/`)
passed 20 scenarios with a two-CPU container quota. On the fixture with
100,000 commits, 64 branches and 36 linked worktrees, the graph opened in
0.99 s, working-tree totals appeared in 1.70 s and at most 57 graph rows
were rendered. These are local measurements, not hosted-CI timings.

By default, the native acceptance harness tests the production WebKitGTK
application extracted from the Debian package. It does not install the package, alter a
personal Git configuration, reuse personal repositories, or expose a
development-only application endpoint.

The harness inspects, hashes, and extracts one private copy of the selected
archive. A concurrent rebuild at the original path cannot change the package
bytes midway through those checks.
Run the harness with Python assertions enabled. It refuses `-O` or
`PYTHONOPTIMIZE` rather than treating skipped assertions as passing checks.

The optional `--installed` mode checks both the installed executable and the
`git-khronos.desktop` launcher against the reviewed package before starting
WebDriver. It records the installed launcher's SHA-256. This catches a missing
or stale launcher (including altered link arguments or window identity);
it does not test host-specific pinned shortcuts.

To verify that both normal launch paths actually draw a window, install the
reviewed Debian package in a disposable Linux environment and run
`bash tools/check-installed-x11-launch.sh` as an unprivileged user. It uses
separate Xvfb displays, D-Bus sessions and temporary homes for the desktop
entry and direct executable. It samples a rendered window rather than
relying on a successful launch command, and needs no WebDriver or xauth.
Pass the reviewed `.deb` as its only argument to first verify that the
installed executable and desktop entry match that archive (requires Node).
This is an X11 smoke check, not a WSLg or pinned-shortcut test.

The main-menu smoke journey waits for the actual deferred menu content and its
focused Manage Repositories action before Tab dismissal. A loading/error escape
does not qualify the finished menu. The report records header/scroll-area layout
and checks that the menu remains inside the native viewport. Renderer checks
separately hold/fail its module request and exercise compact-height scrolling.

The full and inherited-environment suites check the fixture Git and Git LFS
toolchains before launching WebDriver; the LFS-only counts/timeout suites also
require Git LFS. A missing executable is reported during preflight rather than
surfacing later as a misleading transport failure. The report records the executable, Git's helper
directory and the outcome of `git fsck` on a fresh fixture. If using a custom
Git in `PATH`, provision its matching helpers where that executable looks for
them; the fixture intentionally discards inherited `GIT_*` overrides. This
preflight does not replace the application's initial and final integrity checks.

Headless right clicks use the application owner on that test's private D-Bus
session, verified against the packaged executable and the target Xvfb window.
A second process using the same installed executable does not become a click
target. The owner is checked again before dispatch, and input is never replayed
after an uncertain reply.
The packaged restart checks use the same owner instead of counting processes
with matching executable paths. They wait for the old process and bus owner to
exit, launch once, and verify that the new bus owner is the reviewed executable.

The `editor-close` suite exercises the real X11 window-close request in
isolation. It binds the visible, close-capable window to the application PID
on the fixture's private bus and checks that owner again before sending one
`WM_DELETE_WINDOW`. A process briefly sharing the executable does not become
the target. On private Xvfb the final Save and Discard decisions use a
single native pointer press on the verified button. The harness observes
a trusted press before release, so it needs no click reply from a window
that is closing. It still requires the original process to exit, a new
process to open, and the expected disk contents and unchanged Git metadata.
An uncertain decision is never replayed.

For watcher diagnosis, run `watcher-checkout` for just the external-checkout
and untracked-file case shared by smoke and GitLab acceptance. Set
`GIT_KHRONOS_NATIVE_TRACE_WATCHER=1` to record native events, Git status read
modes and checkout milestones. `watcher-refresh` also records untracked-file
disappearance. If the rendered branch or status fails to converge, the
report captures Git, rendered and native read-only status after the timeout;
the check still fails. The success path never forces a refresh and the
timeout is unchanged.

On a Git version with reftable support, use `watcher-reftable` to create and
delete a branch externally without changing the checkout's HEAD or index.
The renderer must update the branch list in response to real watcher
notifications. Run this focused suite on Git versions that can initialize
a reftable repository; it is not part of the Git 2.39 compatibility gate.

Use `--suite watcher-shallow-history` to open a detached linked checkout and
deepen its shared history from the primary checkout using an owned file
remote. HEAD, refs, index, config and working files must stay identical.
The rendered boundary moves as history arrives and disappears after
unshallowing. A legacy graft on the root keeps its ordinary Git decoration
unchanged, so the final check distinguishes shallow metadata from commit
identity. The harness observes the actual watcher; it does not refresh
the renderer itself.

`--suite watcher-worktree-reopen` opens the original checkout before its
first linked worktree exists, then reopens it in the same native process.
External lock and unlock must each deliver a repository notification and
change the visible worktree row without a manual refresh.

Use `--suite conflict-navigation` to start a real conflicting merge and
move from the commit inspector to the focused **Conflicted Files** section
with **Show conflicted files**. Independent Git reads verify that
`MERGE_HEAD`, refs, index, config and working files do not change. The packaged
Merge Tool is then opened for seven conflicted paths: **Take Incoming**,
**Take Current**, edited output, a binary conflict, modify/delete and
rename/modify conflicts, and a submodule gitlink conflict. On a text conflict
with reuse and autostaging configured, **Check resolution reuse settings**
must report the policy without creating `rr-cache`, modifying the config,
staging anything, or writing to the working file. Independent Git
reads verify exact staged blobs and removal; the submodule choice changes only
the parent gitlink, not the checked-out submodule's HEAD or status. The merge
remains active until all unmerged index entries are cleared, with `MERGE_HEAD`
preserved for the user's next merge action.

Use `--suite conflict-reuse-preferences` to verify the separate reviewed local
setting in Preferences: Escape restores focus without saving, an external
configuration edit prevents confirmation, and each action writes only its
reviewed key. Turning off automatic staging preserves the reuse setting.
All three actions preserve HEAD, index, working bytes and absent `rr-cache`.

The focused `desktop:native-file-tools` target also exercises an external
merge profile in the installed package: the tool receives exact base/current/
incoming bytes in private copies, its binary output is explicitly reviewed,
the saved worktree result is separately reviewed before staging, and cleanup
retires the private tool session without modifying repository configuration.

Read-only readiness checks tolerate WebKit's exact transient result-parsing
error within the original deadline. Direct scripts, clicks and Git
operations are not retried after an uncertain reply.
The private headless display stays initialized between app processes so a
WebView restart doesn't also race an X server reset. If a restart fails,
inbox cleanup must not replace the original error with an invalid session ID.

For a long run under Nx 24, use `--output-style=stream` before the
Playwright or native arguments separator. For example:

```sh
pnpm nx run desktop:native-full --output-style=stream -- --package "$archive"
```

This prints the evidence directory as soon as the worker starts, even when
redirecting output to a log. Read that directory's `progress.json`. It identifies
the acceptance worker PID in its process namespace, current phase, phase start (seconds into the
run), and last completed scenario. The full toolkit identifies the active
group, such as file tools, hosted reviews, Git transport, history, or
working-tree recovery. `completedPhases` records elapsed wall time and
scenario counts for phases that have ended, including a phase that failed.
Phase transitions are not completed tests. A failure retains its first failing phase through cleanup, also
recorded as `failurePhase` in `report.json`. Only the final report qualifies
the package; a stale progress file alone is not proof the worker is alive.
When the run finishes, the console shows elapsed time, scenario count, and
the three slowest phases. This is diagnostic output, not release evidence.
Hosted and workspace steps now report fork discovery, branch workflows,
hosted decisions, and workspace/reference work separately. History pagination,
stash-stack operations, commit previews, blame, and stash dialogs likewise
have separate timings. Both the full toolkit and the focused file-history
suite report responsiveness, output-limit enforcement, and the intentional
deadline separately. A slow intentional-deadline phase is expected: that
test holds Git until the application times out and reaps the child.
Splitting phases does not skip or reorder scenarios.
To retest branch/tag column hover and focus without running the full toolkit:
`python3 tools/native_acceptance.py --suite reference-hover --headless --package /path/to/package.deb`.
It runs the same real-pointer and keyboard-focus checks at all three widths.

Use `--suite checkout-snapshot` to reproduce a same-tip branch switch
while the application opens a repository. The fixture pauses only the
app's Git reference read. Independent Git switches branches at the same
commit, then the native command must retry and agree on the branch in
porcelain status, the branch list, and the active worktree. The retry must
not change Git state. A passing smoke run alone cannot satisfy this check.

Use `--suite worktree-reservation` to exercise branch checkout while a
linked checkout has a real stopped rebase. The linked checkout is detached,
but Git still reserves its original branch. The test selects Checkout
branch in the packaged UI, checks that the error names the owning path
and explains what to do, then verifies that both checkouts and the pending
conflict are unchanged.

Use `--suite comparison-line-budget` to open a real working-directory
comparison containing tracked edits, a small untracked text file and a
large untracked text file. The installed UI must show partial line totals,
keep the uncounted file selectable, and still open the small file's diff
without modifying Git state or any fixture file.

Use `--suite comparison-responsiveness` to hold Git during the packaged
commit and working-directory comparisons, at both list and file level,
and during the commit-count phase of a local branch comparison.
An unrelated native status query must finish before the held comparison
is released, and the finished comparison must still return the correct
file, patch, or branch tips and counts without changing the repository.
The Ubuntu 24.04 installed-package release check requires both results.
The optimized branch counter and unknown LFS toolbar badge passed the
comparison and LFS-timeout suites against extracted local package
`660ea2422d781e56f8e690d0b201955540287b8cec71a8eddf640e118ec27dca`
(`test-results/native/comparison-responsiveness-1795517672155477041/report.json`
and `test-results/native/lfs-snapshot-timeout-1795517677073296969/report.json`).
Both comparisons passed in an offline Ubuntu 24.04 installation of
`827a2780486716684474c8f01d8edcf733990ff5176191f7d8419891d5db3f88`,
alongside the four merge-preserving rebase checks. See
`target/local-review/noble-branch-comparison.s0OW6arn/reports/`.

`--suite stash-responsiveness` uses the same check for stash details and
an individual saved file. It verifies the exact saved patch while both
the stash ref and the different live working changes remain untouched.

`--suite checkout-responsiveness` holds Git separately during local branch
switching, explicit remote-tracking branch creation, and reviewed detached
checkout. Native status must respond while each switch is paused. The suite
also verifies the resulting HEAD and tree, upstream, and unrelated local
file against Git.
The Ubuntu 24.04 release check requires this result separately from
detached-checkout safety and snapshot coherence. All three passed after
offline APT installation of
`7f27ceb3685085535da9222066409815226353198ace26ba5f5afb5bf757a9f6`;
see `target/local-review/noble-checkout-responsiveness.lkrnflb1/verified.json`.

`--suite history-control-responsiveness` uses the same held-Git check for
interactive rebase preparation and replay, as well as Continue and Abort
for both rebase and merge. It checks branch, commit parents and working
tree after Git settles. The detached-checkout safety suite separately
exercises ignored-file obstructions during rebase Skip and Abort.

`--suite local-mutation-responsiveness` holds stash save, apply and pop,
then cherry-pick and revert, while an unrelated native status request runs.
It checks the exact restored file bytes, stash retention versus removal,
and the resulting Git history and trees.

`--suite commit-responsiveness` also holds message-only amendment and
ancestor editing at their real Git commands. Native status must respond
before the hold is released. Both operations preserve staged and
unstaged contents, the existing commit trees, and the sibling branch.
The Ubuntu 24.04 installed gate requires commit responsiveness separately
from the commit editor's stale-review and rewrite correctness checks.
The old local package needed the watchdog to release the held Git command
before native status could respond. Package
`fca18fa7966c7cda2e0088c0abd78311e6392a18fa5ec78594abe94b41a86fd7`
passed both commit suites, all five scenarios, after offline installation
on Ubuntu 26.04. Each held mutation left native status responsive without
the watchdog. Evidence is in
`target/local-review/commit-rewrite-responsive.ZsCTuj/`.
The Ubuntu 22.04-built test-key archive
`9f41ae58b44d48ec6280735e59a4ca1b90fa3f75c86343d0d5335b7740e4da63`
also passed both focused installed gates on Ubuntu 24.04. Its receipt
is under `target/local-review/jammy-direct-commit.yyAzpE/noble-focused-commit/owned/run/`.
The same archive satisfied all 48 installed matrix checks after an Ubuntu
26.04 GitLab rerun with socket tracing. Both earlier failures are retained
in `release-progress-all-attempts.json`; the strict
`test-publisher-verified.json` selects the passing evidence and verifies
the exact archive, build receipt, and test public key.

For GitLab connection triage, use `--suite gitlab-connect` for only the
private TLS Connect flow, or `--suite gitlab-connect-after-smoke` to run it
after the smoke and SSH setup that precede it in full GitLab acceptance.
`--suite gitlab-connect-refused` instead reserves a loopback port without
listening. It checks for the specific TCP-refused diagnostic, a cleared
token, no HTTP requests, and unchanged Git state. A passing refusal test
does not establish the cause of a prior intermittent failure. Ubuntu 26.04
release qualification now requires this refusal test separately from the
full GitLab suite.
The local package
`d39cdc90e190c274590c8b03e4f49193845306265df8477bcec130a0c681319c`
passed both the refusal test and all 19 Connect-after-smoke scenarios
after installation in offline Ubuntu 26.04 with a 1.5 CPU limit.
See `target/local-review/gitlab-connect-diagnostics.MlQQRK/offline-installed.OzaxM5/`.
This is focused evidence, not a new portable release-matrix result.

On the subsequent portable candidate
`43b2fb1fe32567c156963224e1bf931d5e465b4a1de99105633c4f96ced5f59a`,
Debian 13 reported `connect-unclassified` with zero fixture TCP accepts
and zero HTTP requests; an independent TLS handshake immediately afterward
succeeded. A socket-traced rerun of the same package passed all 45 GitLab
scenarios, including one accepted TCP connection and one authenticated
request on its initial Connect. The tracing covered only `connect` and
`getsockopt`; it did not reproduce the failure or identify its cause.
Both attempts are retained under
`target/local-review/jammy-connection-stage.xwCMYI/`.
The same archive satisfied all 49 installed checks across five Linux
distributions. In that directory, `expanded-release-progress.json`
retains the failed attempt, and `expanded-test-publisher-verified.json`
binds the selected passing reports and build receipt to the exact archive
and disposable publisher key. This verifies the test-key candidate only;
it does not qualify an actual production-signed upgrade.
The same package passed 20 performance and three update-consent scenarios
after offline installation on Ubuntu 24.04. With 100,000 commits, 64
branches and 36 linked worktrees, the graph opened in 797 ms and working-tree
recaps were ready in 1.67 seconds; at most 57 rows were rendered. The consent
tests verified manual checks and durable opt-in and opt-out across restart
without any installable offer. See `installed-extra.Y53kmb/verified.json`
under the same evidence directory.

The Ubuntu 22.04-built test-key package
`09ac6dce1a155300340b899ccb8b500f1ba30060621c981fa92856d0016852e9`
passed the installed performance suite with 20,000 and 100,000 commits,
64 branches and 36 linked worktrees per fixture. With other acceptance
containers running, both graphs opened within 1.74 seconds, working-tree
recaps within 2.26 seconds, and no more than 57 rows were rendered.
See `target/local-review/jammy-local-mutations.GZVhMo0V/installed-performance/`.
The same archive passed the full 47-check installed matrix on its first run,
including 316 Jammy environment scenarios. The strict
`target/local-review/jammy-local-mutations.GZVhMo0V/test-publisher-verified.json`
binds the matrix, archive and build receipt to the fixture public key.
The separate offline consent suite passed all three checks; it did not
offer or install an update. These are not production-signing or publication
results.

The next portable test-key package,
`49318f97a076904bc3bd419b427a76fad5879cb11727676480995725b857e3e4`,
was built offline on Ubuntu 22.04 with the selected-file discard fixes.
The ELF requires glibc symbols through 2.34, below the declared 2.35
baseline. The installed offline consent suite passed all three checks
against these exact bytes again. The build, checksum, snapshot, ABI check,
and consent run are under `target/local-review/jammy-discard-scope.skNzLH/`.
The same archive passed all 47 installed matrix checks after the successful
Ubuntu 24.04 GitLab rerun. The strict `test-publisher-verified.json` binds
the passing reports to the exact archive, build receipt, and test public
key. `release-progress-all-attempts.json` retains both initial GitLab
failures; they were not treated as passing reports. This package predates
the renderer's rejected-status retry backoff and the per-path oversized
discard labels.

Its successor `fe1936f835d964d0b536c2635f1e8199e2369ff0b2443712007042d4bd6d6aad`
passed all 20 installed performance scenarios on Ubuntu 22.04. In the
20,000- and 100,000-commit fixtures (64 branches and 36 linked worktrees
each), history opened in 1.37 s and 1.01 s, and working-tree recaps became
ready in 2.14 s and 1.79 s. No more than 57 graph rows were rendered.
These are observations from this exact run, not timing guarantees.
See `target/local-review/jammy-oversized-discard.A9HBeW/installed-performance/`.
The same portable archive passed all 47 installed matrix checks on the
first attempt. The strict `test-publisher-verified.json` binds those
reports to this archive, the build receipt, and the test public key.
The newer commit-rewrite worker change was verified only on the separate
local package above.

## Fedora RPM acceptance

The supported RPM baseline is **Fedora 44 x86-64 with Xfce on X11**,
limited to DNF installation and upgrade, desktop launch, opening and
restoring a local checkout, staging and unstaging a file, and removal.
This does not extend to other desktops, Wayland, other distributions,
automatic updates or signed distribution. Recheck the exact RPM before
release. No publisher-signed RPM was tested or published here.

### Version upgrade verified on 2026-12-14 (#95)

The offline KVM snapshot ran LightDM, Xfce 4.20.3, Git 2.53.0,
GTK 3.24.52, WebKitGTK 2.52.1 and OpenSSL 3.5.5 with SELinux enforcing.
The new RPM was bundled from the Jammy build of
[`v0.2.3`](https://github.com/Git-Khronos/Git-Khronos/commit/ad5def68469df7bb087184b2a5d0175cff6ccf96).
Both decompressed notice catalogs matched the reviewed Debian candidate;
the RPM and executable identities below are specific to this run.

| Version-release | RPM SHA-256 | Installed and running executable SHA-256 |
| --- | --- | --- |
| 0.2.0-1 | `b94c46c518eacb1abd7a385430d01d9e91a0a8722f0b0cb93c4e30ed33401421` | `154f7b9e64d50138ccc0ce7e30dad896e6824b1ca922299e22cfd997a846ea51` |
| 0.2.3-1 | `6e066e77f8086da08cd2088295b45c83a0208c8fbae29fbbd45f11024fa94dc0` | `7c074cc33f986e7b9af73fde742e7e2c2fcbf7c47ab21687f115944ece135ede` |

With repositories and weak dependencies disabled, DNF installed the
new RPM on its own, then, after removal, installed the old RPM and
upgraded it to the new version. All three transactions passed the
nine-file identity check, desktop file validation and shared library
resolution. Prerequisites were already installed in the guest.

The desktop entry launched both versions as an ordinary user. A window
kept open through the upgrade failed the new executable check as expected;
the relaunched window passed. Separate WebDriver sessions staged and
unstaged the owned change on both versions. The second session restored
the checkout. Removal left no package record or payload files and
preserved HEAD, the index tree, the modified file and an untracked file.
Virtual GPU initialization warnings appeared; hardware acceleration
was not assessed. Private receipts and logs:
`target/local-review/migration-95-OT1Zcf/` (`evidence.sha256`,
`inputs.sha256`, `migrate1.log`, `migrate1.audit`).

### Repeating the RPM checks

Use an owned Fedora 44 x86-64 guest, not the user's installation. Retain
the source identity, package hashes, raw RPM requirements, transaction
logs and executable and launcher hashes for each build.

1. Before installing test tools, record whether Git, GTK and WebKitGTK
   are present. Inspect the built RPM, not just its JSON configuration:
   `rpm -qp --qf '[%{REQUIRENAME}|%{REQUIREFLAGS:depflags}|%{REQUIREVERSION}\n]' "$rpm"`.
   The bundler wrote the former `git-core >= 2.39` as a single name with
   no comparison flags or version. Even with Git 2.53 installed this
   failed. The parenthesized expression must be a rich dependency;
   verify DNF can resolve it with weak dependencies off. Check the
   installed files with `rpm -V git-khronos` and check for unresolved
   libraries before adding test dependencies.
2. With the network disconnected, validate and launch the installed
   desktop entry as an ordinary user. Match the mapped window's executable
   to the installed path and hash. Open an owned checkout with spaces in
   its path, stage and unstage one modified file, and compare the index
   blob after each action. Verify the original index tree, HEAD, working
   bytes and an unrelated untracked file.
3. Upgrade to a higher release, verify identity and launch again. Remove
   the package. Check that the executable and launcher disappeared and
   the checkout survived.

Local evidence: `target/local-review/fedora-95-SjvkN8/`. The solver test
used a configuration overlay on the retained `c9380aac` build. The offline
workflow used the same build rebundled with the changed configuration
directly (RPM SHA-256
`b94c46c518eacb1abd7a385430d01d9e91a0a8722f0b0cb93c4e30ed33401421`).
The later LightDM/Xfce run (`rpmverify5.log`) recorded **different**
executables for local 0.2.0 releases 1 and 2 (`154f7b9e…` and
`91971990…`). The earlier private Xvfb test alone does not demonstrate
desktop integration. Neither test establishes a version migration or
publisher qualification.

### Verify the RPM at each transaction boundary

Run the following read-only checks as an ordinary user in the guest,
with an independently recorded RPM SHA-256. Keep a separate trusted
`build_root` for each release. Preserve the paths of the nine inputs
listed in `SOURCE_FILES` in the checker, including the generated icons
in `apps/desktop/src-tauri/icons/`, both compressed catalogs in
`target/package-assets/` and the unpatched `target/release/git-khronos`.
Do not reconstruct these inputs from the RPM under test. Without
`--build-root`, the checker looks in its own project tree.
Check **each** release before and after the transaction, then check the
PID obtained from the visible desktop window, not the launcher command.
Use the removal check only after final uninstall.

```bash
python3 tools/native_rpm_identity.py "$rpm" "$sha256" archive --build-root "$build_root" > archive.json
# After installing or upgrading:
python3 tools/native_rpm_identity.py "$rpm" "$sha256" installed --build-root "$build_root" > installed.json
# With the window still open, as its owner:
python3 tools/native_rpm_identity.py "$rpm" "$sha256" installed --build-root "$build_root" --launcher-pid "$pid" > window.json
# After uninstalling the final version:
python3 tools/native_rpm_identity.py "$rpm" "$sha256" removed --build-root "$build_root" > removed.json
```

Keep each successful report separately. The Fedora 44 checker uses
`PAYLOADSHA256` and `SHA256HEADER` as well as package name, epoch, version,
release and architecture. Two local builds reported the same
`git-khronos-0:0.2.0-1.x86_64` but different header and payload hashes.
Do not accept an already-installed copy on version alone.

The checker matches the nine RPM header file hashes to the build inputs.
Only one change is allowed: Tauri's `__TAURI_BUNDLE_TYPE_VAR_UNK` marker
becomes `__TAURI_BUNDLE_TYPE_VAR_RPM` in the executable. This comparison
is in memory; the original stays unchanged. Each phase requires
`rpmkeys --checksig` to succeed under the guest's policy. It also uses
`rpm2archive -n` to decompress the same private RPM copy into a temporary
tar stream. The nine regular members must each occur once and match the
header hashes. No member is written to its destination. On the Fedora
44 test image `rpmkeys` accepted valid digests on unsigned local builds;
this is not a publisher identity check. Installed verification also compares the
RPM database with the archive, runs `rpm -V --noscripts` and hashes every
installed file. Removal requires both database and file absence. These
checks do not establish publisher signatures, catalog completeness,
dependency resolution or behavior of the running application. Keep the
DNF, desktop launch and checkout checks above.

The optional PID check reads the live executable through procfs, verifies
its path and file identity against the installed binary and checks its
SHA-256 against the RPM. It does not discover the window. An application
left open across an upgrade may still run the deleted executable. Reject
that PID as evidence of the upgrade, then close and relaunch normally.

Two offline Fedora 44 KVM snapshots with SELinux enforcing and LightDM/Xfce
upgraded the release 1 archive above to local 0.2.0-3 (RPM SHA-256
`80dedbfca46d77729550abc5d1afc5d5f62fe80b346028418d7f5005bd122576`).
The latter used the retained Jammy build of `cc38ad9b` with the RPM release
field set to 3. Both verified all nine installed files and the mapped
launcher PID at each release, rejected an unrelated shell PID, restored
the checkout, staged and unstaged a file in separate WebDriver sessions,
and removed the package without losing the dirty checkout. The second
also kept a release 1 window open through DNF upgrade: its running hash
stayed `154f7b9e…` and failed the new check. The relaunched window matched
release 3 (`a34f563c…`). Private evidence:
`target/local-review/upgrade-95-FhXRE6/` (`evidence.sha256`, `bundle`,
`check1.log`, `check2.log`, `audit.py`). These are unsigned local builds.

Repeated that upgrade on another offline Fedora 44 snapshot with the
nine-input check. The unbundled executables (`c7dcb484…` and `8807c1af…`)
reproduced the two running hashes above after changing only the marker.
Both archives failed against the other release's inputs. Release 3
also failed with **only** the Rust notice catalog replaced by release
1's. The matched inputs passed both installed checks, the mapped-window
and stale-process controls, stage/unstage, checkout restore and removal.
Evidence: `target/local-review/assets-95-D0ggTW-all/` (`inputs.sha256`,
`check2.log`, `audit.py`). That earlier check covered two builds of one
version, not the version upgrade above.

On Fedora 44 (RPM 6.0.1), the previous archive check accepted only the
first 100,000 bytes of the release 3 RPM when supplied the checksum of
that fragment. The original whole-file checksum would have rejected it.
The payload check rejected both the fragment and a one-byte change in
the middle of a separate copy, even with their own checksums. Neither
copy was installed. Both intact RPMs passed in a fresh offline Xfce
snapshot, including the upgrade, stale-window rejection, checkout restore,
stage/unstage and removal checks. Private evidence:
`target/local-review/payload-95-Cq1hU5/` (`probe.log`, `check2.log`,
`check2.audit` and `evidence.sha256`).

## Experimental AppImage launch

The already-built Ubuntu 22.04 candidate executable was bundled separately
through Tauri after provisioning the builder's `file` package. The resulting
86 MiB amd64 Type 2 AppImage
`34f4a96655bf27cfbf408d600a95f78b1c92ffe49866ffce339b85586228900a`
mapped a 1440 × 900 Git Khronos window in offline Ubuntu 22.04 using
extract-and-run and a disposable unprivileged profile. Evidence is under
`target/local-review/jammy-appimage.Eor485hB/`. This was a window startup
check only, not full runtime qualification. The bundler warned about missing
copyright files for some bundled libraries; review redistribution and
notices before distribution.

A read-only audit of the extracted archive matched all 174 ELF files under
`usr/lib` to the Jammy build packages by ELF build ID. There were 161 files
with the owning package's copyright notice present and 13 from 10 packages
whose notices were present on the builder but missing from the archive.
`payload-notice-audit.tsv` in the evidence directory records the file paths,
build IDs, package versions, and notice results. This is scoped to that
payload directory; it neither covers every non-ELF asset nor clears the
AppImage for distribution.

The rebuilt AppImage
`77ece1e770e9ad910ad5868c629fd6b323fb3a7da2d47284bef17fdc9945689b`
includes the ten missing Ubuntu notices and all four project notice files
through `packaging/linux/appimage-notices.conf.json`. It mapped a
1440 × 900 Git Khronos window in the same offline Ubuntu 22.04 environment.
The extracted archive had 176 regular ELF files: all 174 library and
helper files from the original audit retained their build IDs and now had
byte-matched Ubuntu copyright notices. The other two, `AppRun.wrapped`
and `usr/bin/git-khronos`, are listed separately in
`notices-elf-inventory.tsv`; the AppImage runtime itself is outside the
embedded filesystem. See `notices-verified.tsv` and
`notices-appimage-window.log` in the evidence directory. This closes the
known library notice gaps, not the review of redistribution obligations
for the runtime, launcher, and non-ELF assets.

The packaged `AppRun.wrapped` is byte-identical to the cached Tauri
`AppRun-x86_64` downloaded from the `apprun-old` release, as recorded in
`retry-build.log`. The outer runtime came from the AppImage Type 2
`continuous` download, as recorded in `notices-build.log`, and its ELF
contains a reference to upstream revision `fedfad5`. The file hashes and
ELF build IDs are in `launcher-provenance.txt`. These observations identify
the bytes in this build, but they do not verify upstream signatures or pin
either download. Keep AppImage distribution experimental until the launcher
and runtime sources, redistribution requirements, and pinned build inputs
are verified.

A later read-only audit matched the embedded runtime to the
[upstream continuous asset](https://github.com/AppImage/type2-runtime/releases/tag/continuous)
for commit `fedfad51acc2860b2916a1eef32ba4a500ff31ef`. The downloaded
asset matched GitHub's reported SHA-256; all 16 bytes that differed from
the embedded runtime were inside the ELF `.digest_md5` section.
The [Tauri mirror](https://github.com/tauri-apps/binary-releases/releases/tag/apprun-old)
also reports the exact SHA-256 of the embedded `AppRun.wrapped`. Both
release records are mutable. The Tauri release names the upstream
project but does not identify the launcher's source revision.
These comparisons establish byte provenance for this test artifact, not
pinned downloads, upstream signature verification, or redistribution clearance.

The detached signature of the downloaded Type 2 runtime was subsequently
verified against the [public key committed at that same upstream revision](https://github.com/AppImage/type2-runtime/blob/fedfad51acc2860b2916a1eef32ba4a500ff31ef/signing-pubkey.asc),
using a fresh local GPG keyring. The signer fingerprint was
`570C77ACEA40C0F1B758902CBF96CCA56490F695`. This proves the original
runtime asset verifies against the project's published key, not an
independently certified identity or a signature on our AppImage. The
[upstream license file](https://github.com/AppImage/type2-runtime/blob/fedfad51acc2860b2916a1eef32ba4a500ff31ef/LICENSE)
lists the MIT-licensed runtime and its statically linked dependencies
separately, including libfuse under LGPL terms. Review those components'
distribution requirements separately from the runtime's MIT notice.
The Tauri launcher mirror and a pinned build remain open.
Evidence: `target/local-review/appimage-runtime-audit.PEdvsX6b/`.

### AppImage non-ELF notice inventory and minimal runtime checks (#94)

A fresh extraction of the **0.1.6** Jammy experiment (SHA-256
`77ece1e770e9ad910ad5868c629fd6b323fb3a7da2d47284bef17fdc9945689b`)
reproduced the 174 audited library/helper build IDs. The new CycloneDX
1.7 file inventory covers all 376 regular payload files plus the outer
runtime (inventory SHA-256
`d24dae34a2d050b97c43d9bf46e62baea7929ad8f58253289b7d48e557461daa`).
All 33 symlinks resolve inside the payload and are listed
separately. Schema validation (without format checks) passed. Comparing
the inventory to the extracted files rejected a missing entry, a
duplicate entry and a substituted digest. This is not a complete
dependency SBOM.

The **non-ELF** check found an additional notice gap. All 40 typelibs
and 36 schema inputs matched files from 19 Ubuntu 22.04 packages
downloaded without installation and verified against APT metadata.
For 21 assets the corresponding package copyright text matched an
embedded Ubuntu notice. For the other 55, nine packages supplied eight
distinct copyright texts not found as complete texts in the bundled
documentation, even after normalizing whitespace and decompressing
the two notice catalogs:

- `gsettings-desktop-schemas` (31 files);
- `gir1.2-freedesktop` (12) and `gir1.2-glib-2.0` (5), sharing a text;
- `gir1.2-polkit-1.0` (2), and one each from
  `gir1.2-ayatanaappindicator3-0.1`, `gir1.2-ayatanaido3-0.4`,
  `gir1.2-dazzle-1.0`, `gir1.2-dbusmenu-glib-0.4` and `gir1.2-json-1.0`.

These are byte matches, not proof of unique historic source versions
or a legal assessment. Reconcile notices against the actual files
included in the next build; don't assume the same package set.

The outer ELF's signature and key sections were all zero and no
detached signature accompanied the retained artifact. A signature on
the upstream runtime is not a signature on this archive. In offline
minimal Ubuntu 22.04/24.04/26.04 and Debian 12/13 slim images, the
dynamic loader's `--list` check on the extracted executable with
the payload's `usr/lib` stopped at missing `libfontconfig.so.1`;
Git was also absent. These are negative controls, not desktop launch
tests or a complete prerequisite list. No new AppImage was built or
installed. Keep distribution experimental pending current-artifact
checks, including signatures, launcher provenance, notices, actual
desktop launches and repository/file workflows.

Evidence: `target/local-review/appimage-review-94-Nw7tfU/` (inventory,
checksums, versioned package/notice comparison, image IDs and loader logs).

#### Reproduce the AppImage file inventory (#94)

Use an owned Linux builder with `unsquashfs` and mounted `/proc`. Start
with a trusted local build and its independently recorded SHA-256. Keep
the original filename. The package task writes a CycloneDX 1.7 file
inventory beside the image. Verify the binding receipt against the
independently recorded digest and replay the inventory:

```sh
receipt="$image.asset-notices.json"
test "$(jq -er .archiveSha256 "$receipt")" = "$sha256" &&
test "$(jq -er .inventorySha256 "$receipt")" = "$(sha256sum < "$image.cdx.json" | cut -c1-64)" &&
node tools/appimage-file-inventory.mjs "$image" "$sha256" "$image.cdx.json"
```

The checker hashes the archive before extraction. It reads the outer
runtime and SquashFS through the same open file, without launching either.
It records a hash for every regular file and relative link pairs in
`gk:symlink` properties. Links must resolve through known directories to
inventoried files. Replay compares the entire generated document, including
the incomplete composition. Retain the inventory with the notice receipt,
archive and source identity. This is not a dependency SBOM, a signature
check or evidence of license coverage.

On the retained `77ece1e7…` archive the new inventory matched all 377
previously recorded hashes and 33 links. A replay with a missing file
entry failed. The same historical build also passed a repository restore,
stage and unstage on Ubuntu 26.04.1 in separate offline KVM snapshots
using FUSE 3 and `APPIMAGE_EXTRACT_AND_RUN=1`. The process executable
and mount table distinguished the modes. Native Git confirmed the index
blob after each click, the restored tree, unchanged HEAD and unchanged
worktree bytes. These Xvfb checks do not qualify a new build.

#### Replay versioned AppImage asset provenance (#94)

Record the final `.asset-notices.json` SHA-256 separately in the trusted
build record. With that digest and the archive digest from the same build:

```sh
node tools/qualify-appimage-notices.mjs replay "$image" "$sha256" "$receipt_sha256" > asset-provenance.cdx.json
```

Use a new output file and accept it only on exit zero. Replay checks both
sidecar digests and regenerates the base inventory from the image. It checks
configured notice bytes and links each bundled typelib and schema input to
its Debian package, version, architecture, source path and inventoried
copyright file. Package identity comes from the independently pinned receipt.
The generated schema cache, application and runtime are not attributed to
those packages. The composition stays incomplete: this is neither a complete
dependency graph nor signature verification.

On the retained inert image `553bf12567cc…` and receipt `4cfc47c317f6…`,
the enriched output `438989c65d2f…` passed the CycloneDX 1.7 JSON schema
check (formats not evaluated). An independent offline comparison against
19 checksum-pinned Ubuntu archives matched the package metadata, all 76
asset hashes and the corresponding copyright bytes. No image was run.

#### Check the AppImage launcher separately (#94)

The current builder and replay also require a regular `AppRun.wrapped`
and its file-specific notice. Compare both SHA-256 values with
`packaging/linux/appimage-launcher.json`. Replay annotates the launcher
with the upstream asset, notice source and inventory reference. This
checks the final files, not downloads before bundling. If the launcher
changes, independently establish its origin and applicable notices
before replacing either pin. The observed legacy launcher is
[obsolete upstream](https://github.com/AppImage/AppImageKit/releases/tag/continuous);
evaluate a supported replacement before distribution.

Builder verification and replay also pin the generated `AppRun` wrapper
and its sourced `apprun-hooks/linuxdeploy-plugin-gtk.sh` by SHA-256.
Both must be regular files. Check read and execute bits for owner, group
and others on the wrapper, wrapped launcher and `usr/bin/git-khronos`;
the sourced GTK hook needs only read access. These checks use the extracted
files, not mode claims from a receipt. They do not establish script
licensing, host runtime availability or successful startup.

On local images `489b5bb4…` and `54be9987…` both script hashes matched
and replay reproduced the previous enriched inventories byte for byte.
Three separate repacks of the latter removed the wrapper, cleared the
application execute bits or appended a newline to the hook. With fresh
matching sidecars, replay at `6edc556e` accepted all three; the new checks
rejected each for the corresponding change. No repack was executed.
Private evidence: `target/local-review/entry-94-h2cqR7/` (see `negative`,
`recheck`, `base.log` and `result.log`).

The historical `77ece1e7…` launcher matched the upstream release asset
and Tauri mirror. Neither of the launcher header's named attributions
was found in the 376 regular payload files, including decompressed gzip
contents. The old inert fixture above now fails the launcher notice
check. Adding only that notice produced inert image `71ec60a92c8c…`,
receipt `1a2226d20dc3…`. All previous file hashes and links matched.
The enriched inventory passed CycloneDX 1.7 JSON schema validation
without format checks. This was not a new executable build, signature
or launch qualification. See [provenance](provenance/third-party-code.md)
and `target/local-review/apprun-94-1mFcFx/`.

#### Offline AppImage build and guest checks (#94)

The following results apply only to the experimental amd64 build from
`0e053cc49c9636d3331ddcefcf33c8957ddf0f6f`, not the published 0.2.0 release.
An unprivileged builder ran `pnpm nx run desktop:package-appimage` in a
disconnected Jammy container with locked dependencies, cached bundlers
and a pinned [runtime](provenance/sources.md#offline-appimage-runtime-94).

| File | SHA-256 |
| --- | --- |
| AppImage | `489b5bb4627b48792715f6e8d401b940fedf3f00915662290efd628f8f1e078e` |
| Inventory | `bb25d126876d63371fcf8315c68e624b6c60f3b3d79107b02acf3945211546b0` |
| Asset receipt | `2320f048b4910c72fc173bbcb59e318cfcf52156e0dc7485e8906e4f9a427ed2` |
| Bundled executable | `5a18caf37ed815b668b2ea1d2a098383ac211fb0223aa61ae96878e7517c2a91` |

Replay passed the launcher and notice checks. The 76 typelib and schema
inputs and their notices matched 19 pinned Ubuntu archives. Separately,
all 174 ELF libraries and helpers under `usr/lib` matched builder files by
build ID. Their **pre-bundle** bytes matched 109 versioned Ubuntu packages.
All 174 had matching copyright bytes in the image: 173 directly from
the owning archives and one via the `libatomic1` documentation link to
`gcc-12-base` (12.3.0-1ubuntu1~22.04.4). A build ID is not a hash of the
patched payload. The local enriched inventory records both hashes and
passed CycloneDX 1.7 JSON schema validation without format checks.

Offline KVM guests ran the image unprivileged via read-only FUSE and
again with `APPIMAGE_EXTRACT_AND_RUN=1`. All four live executable hashes
matched the bundled executable. Each launch opened a dirty fixture and
staged and unstaged a file. Git confirmed the index contents and restoration;
HEAD and a control file stayed unchanged.

- Ubuntu 26.04.1: separate snapshots with private D-Bus/Xvfb and WebDriver,
  WebKitGTK 2.52.6. Mesa device warnings were nonfatal.
- Fedora 44: Xfce 4.20 with SELinux enforcing, WebKitGTK 2.52.1. Pointer
  actions also previewed, edited and saved a file without committing.
  The second launch restored the checkout.

Both had Git 2.53.0, FUSE 3.18.2 and no FUSE 2 library. These are observed
configurations, not minimum versions. Local evidence:
`target/local-review/jammy-appimage-94-1mvQVM/` (including
`outputs.sha256`, `evidence.sha256`, guest logs and `elf-provenance.cdx.json`).
This does not establish a complete dependency SBOM, source obligations
review (#8), publisher signature or approval to distribute the launcher.

#### Host Git and alternative AppImage launchers (#94)

The local stage/unstage checks above missed a host Git failure. With the
library path observed in the running `489b5bb4…` application, the system
`git remote-https` helper failed to load on Ubuntu 26.04.1 (nghttp2 symbol
missing) and Fedora 44 (OpenSSL 3.2 unavailable). The host environment
reached the normal usage diagnostic. This probe takes **no arguments**,
requires no remote, and runs offline. Compare the diagnostic, not just
the exit code: on Fedora both paths exited 1.

The native Git command builder now excludes bundle library directories
and empty entries from the child's loader path when the running executable
matches the AppDir. It leaves WebKit's environment alone. A diagnostic
image replaced only the application executable with a Rust probe compiled
with the project's `host_git.rs`. With the original launcher on each
guest, mounted and extracted, the plain child reproduced the loader error
and the corrected child reached the usage diagnostic in the same process.
Probe SHA-256: `deee963d155ca39ccd23a5384b66c7a7a2f4f31e7454af4ff95a8a1e152154c6`.
This verifies helper startup, not HTTPS transfer or a full rebuilt release.

Separately, experimental repacks retained the runtime and GTK hook:

* Executing the application directly failed to locate WebKitNetworkProcess
  under the relative `lib` directory. Adding the bundled library search
  path alone still failed on mounted Ubuntu. Starting in the bundle's
  `usr` directory alone timed out before UI readiness.
* Combining both passed all four UI runs but reproduced the Git loader
  failures. Moving the two WebKit process executables into `usr/lib` and
  linking their old locations there instead, with the working directory
  change and **no** library path override, passed all four UI runs and
  the helper startup checks. GIO proxy module load warnings remain.
  That layout is not enabled. Reconcile its new paths, module dependencies
  and notices before considering it for the builder.

Local evidence under `target/local-review/`: `child-94-pA9W4G` (original),
`git-env-94-pehxaq` (Rust probe), `direct-94-LAC1xk`, `libpath-94-7mSRv9`,
`cwd-94-Rrvl5e`, `both-94-HQbkzD`, `child-94-iSrwFz` (combined launcher
helper check) and `isolated-94-xX6snX` (relocated helpers). These are
diagnostics only; never apply the original receipt to a repacked image.

#### Full application Git child check and runtime pin (#94)

An unprivileged, offline Jammy rebuild from `4869523fe56e9323164fea756eaf4a2767badf26`
used the same package list, tool versions and bundler hashes as the
`489b5bb4…` control. SHA-256 values for the new build:

| File | SHA-256 |
| --- | --- |
| AppImage | `54be99873f35bbb1afb2a749769910cb5dc871dc9e1d384dbae476382c31f2ef` |
| Inventory | `d5e246d0f16eb6ab2a86e0f08d5fea1f6c53fdb4a930cb07dfd1fb5026982c2e` |
| Asset receipt | `8dacde0290147d2998892b72c4ef69db7641bbd1e8fd4e97cd40c9fad8006ecc` |
| Live executable | `02b9aaab37015217ed56e29cd1c1b86f9c878fc8ce59ffde827d5eb8bb7ca272` |

Both images ran mounted and extracted in offline Ubuntu 26.04.1 and
Fedora 44 KVM snapshots. A temporary Git wrapper on the driver's PATH
ran the system HTTPS helper once without arguments, then forwarded Git
commands unchanged. Each probe matched its parent PID's executable to
the running app and checked the live hash. The control reproduced the
library errors in all four launches. The rebuild reached the normal
usage message in all four. Both images passed stage/unstage with an
unchanged HEAD and restored index, plus preview/edit/save and checkout
restore on Fedora. No remote, account or transfer was tested.

The extended builder check and replay require the
[reviewed runtime](provenance/sources.md#offline-appimage-runtime-94)
in `packaging/linux/appimage-launcher.json`. To update it, verify the
upstream signature and SHA-256, inspect the ELF section table and confirm
the file size and zero-filled 16-byte `.digest_md5` location. Only that
field is restored for upstream comparison. The inventory still hashes
the runtime **as shipped**. A one-byte change just before the field
failed even with a recomputed inventory and receipt. Running the new
builder check on the finished image reproduced both original sidecars.
The upstream signature does not sign the AppImage or pre-verify downloads.

The 76 assets and 174 ELF inputs passed the same archive and notice checks
described above. The enriched inventory passed schema validation without
format checks. Publisher authentication, complete dependency and source
review and the launcher decision remain open. Local evidence:
`target/local-review/git-control-94-ecHxYl/` and
`target/local-review/git-jammy-94-A3RNVb/` (see `evidence.sha256`).

#### Reconcile the bundled Jammy libraries (#94)

For distribution review, run this **additional** check after the builder
has produced the inventory and receipt. Use a private, stable Linux amd64
directory, Python 3.10+, Node, binutils, GNU patch, squashfs-tools and dpkg. Obtain
the exact Ubuntu packages in `packaging/linux/appimage-library-archives.sha256`
from independently verified Jammy indexes, keeping the listed `pool/…`
paths under `$mirror`. This is an offline check, not a downloader.

Also populate `$mirror/runtime/<input>/` from the reviewed URLs and
digests in `packaging/linux/appimage-launcher.json` under `runtime.inputs`:

- For libfuse, squashfuse, mimalloc, musl, zlib, zstd and gcc, store the
  original compressed archive as `source.tar` without recompression.
- For libfuse, add `mount.c.diff`. Replay checks the original source,
  applies the pinned diff privately without fuzz or offsets and checks
  the result.
- For mimalloc, musl, zlib, zstd and gcc, add the pinned `APKBUILD` and every
  file after the archive in its SHA-512 list, using the listed basenames
  from the same recipe directory. Recipes are read as data, never run.

```sh
python3 -I tools/reconcile-appimage-libraries.py \
  "$image" "$archive_sha256" "$receipt_sha256" "$mirror" > libraries.cdx.json
```

Only retain the output on success. Keep the original inventory and
receipt unchanged. The command replays the archive and both sidecars,
then compares every ELF under `usr/lib` to a unique package input by
GNU build ID and executable LOAD segments. It checks the owner's
copyright bytes, including the version-matched `libatomic1` documentation
link to `gcc-12-base`. The output links each file to the package archive,
original binary, final binary and notice. No AppImage or package code runs.

The aggregate pin also covers changes outside executable segments. Before
updating it, review the complete set of differences against authenticated
package contents and the bundler's changes. Reconstruct the digest from
sorted rows of destination, packaged SHA-256, package, version, original
path, original SHA-256, build ID and copyright SHA-256, encoded as compact
JSON arrays. Do not accept a replacement hash solely from a failure message.

Both `489b5bb4…` and `54be9987…` above passed: 174 files from 160 distinct
source paths in 109 packages, plus the linked notice package. All 174
whole-file hashes differed from their respective Ubuntu inputs but all
executable segments matched. The two WebKit process helpers had identical
executable segments and distinct build IDs. Both enriched inventories
passed CycloneDX 1.7 schema validation without format checks. Evidence:
`target/local-review/elf-sections-94-XbAmnL/`. This is a file attribution
check, not verification of the full dependency graph, source obligations
or publisher signature.

#### AppImage 0.2.3 review

The [0.2.3 source](https://github.com/Git-Khronos/Git-Khronos/commit/ad5def68469df7bb087184b2a5d0175cff6ccf96)
was built in an isolated Jammy container. The updated builder verifier
then regenerated both original sidecars byte for byte from the same
image and inputs. It and offline replay now require the project license,
third-party notices and both compressed catalogs, even if the configuration
or receipt omits one. Replay links the four files to the application in
the enriched inventory. The original file inventory remains unchanged.

| Unsigned local evidence, 2026-12-14 | SHA-256 |
| --- | --- |
| AppImage | `7af76b7f152e519474d92b62a76b170ab80c4ee758895c31e3e646157bdbe379` |
| File inventory | `3e080a021b14969f60a00b705be5b335af64fdba7a16e6c5e3bb021538571559` |
| Notice receipt | `93a89195ae2ca4716bc7a6ead2154851a1847a75d01b1afcd712e5b3c6a152ad` |
| Earlier library inventory without source replay | `37755a488320cc3edc85b8adadb1a3078b72fc96fc24902a64c38cb31f46c35c` |
| Library inventory with runtime source replay | `5e3ba979e632950ba81095d1feb91a0cdaa9eaa741801c374d5b0a69a02d3149` |

Offline replay matched seven notices in six archives, the libfuse patch
and its result, and all four Alpine recipes including 12 patches and
five auxiliary files. Only 28 runtime properties were added. The result
passed CycloneDX 1.7 schema validation without format checks. This does
not demonstrate a reproducible build or satisfy relinking obligations
by itself. Evidence: `target/local-review/static-replay-94-AY89ig/`.

For `projectNotices` in `packaging/linux/appimage-launcher.json`, the
two text files matched the tag. Both gzip files matched the independently
[reviewed catalogs](debian-candidate-review.md#publisher-candidate-v023).
Recheck the source texts and the full catalog contents before changing
these pins, including when compression changes. A diagnostic receipt
without the Rust catalog entry passed the old replay given its own
digest; it failed the new check. This did not test a publisher signature.
Regenerate the enriched inventory before signing; do not edit a signed set.

All 405 file hashes matched. The 76 assets and corresponding notices
matched 19 Ubuntu archives. Of 174 library and helper files, nine
destinations changed with the Pango update. Their build IDs and executable
segments matched the three [verified packages](provenance/sources.md#appimage-library-attribution-94).
The other 165 retained their file hashes. The application executable's
text section matched the unbundled build; the complete ELF did not.
Do not transfer Debian link attribution to this executable.

Offline Ubuntu 26.04.1 and Fedora 44 KVM snapshots each passed mounted
and extracted launches. All four running executables matched
`247c07ee69611ff7b486fa72100612614aafbff52e2f1ee3a91930636182b61c`.
Each ran the local Git helper, opener and editor checks and restored the
index after staging and unstaging. This is not a hosted transfer,
complete native or static dependency review, or signed release.
Private evidence: `target/local-review/v023-94-XXrX1l/`.

#### Attribute the application inside the AppImage (#94)

Use an isolated, trusted Jammy builder. Before the forced AppImage build,
export `GIT_KHRONOS_LINK_EVIDENCE` as a fresh absolute directory name under
a private parent. The Cargo runner creates it. Keep the builder, renderer
outputs, installed build dependencies and original executable until review
finishes. Never run the linker replay on a downloaded evidence directory.
The map, compiler messages, reproduction archive and line tables are private.
This does not use or create a Debian build receipt.

Generate a CycloneDX source inventory with the release workflow's pinned
Syft and source scan options, excluding the private evidence directory.
Use Python 3.11+ for the Cargo source comparison. From the same checkout,
with the [reviewed linuxdeploy input](provenance/sources.md#appimage-link-replay)
and a new private output directory:

```bash
set -euo pipefail
printf '%s  %s\n' bd9521cd5ff3ca351fecb78cd9b236a4e37b3621014ac05cac0c2d767ffa0474 "$linuxdeploy" | sha256sum -c -
unsquashfs -o 944632 -cat "$linuxdeploy" usr/bin/patchelf > "$out/patchelf"
node tools/check-appimage-link.mjs "$image" "$archive_sha256" "$receipt_sha256" \
  "$source_inventory" "$GIT_KHRONOS_LINK_EVIDENCE/report.json" \
  "${CARGO_TARGET_DIR:-target}/release/git-khronos" "$out/patchelf" \
  "$out/native.cdx.json" > "$out/coverage.json"
```

The verifier repeats notice replay and reproduces the complete packaged
executable from the original link, changing one bundle marker and setting
the runpath with a private copy of the pinned builder tool. It checks the
link map against the original executable and embedded renderer ranges
against the packaged executable. A matching build ID or text section alone
is insufficient. The native inventory lists positive Cargo text origins
and production npm inputs; no separate range does not mean a crate was
absent after ThinLTO. Keep the conservative notice catalogs.

Keep both outputs with the source inventory. They supplement rather than
replace the offline library inventory. Include all three in the signed
set below. Do not include private link inputs.

For the 2026-12-14 isolated review, the build used `19a75aa7` plus the
two-file builder patch (SHA-256
`23e2fb46255c12f20c299a5b7acafd02be011d6398a5dd3db3b105b6e45e35c3`).
The three inventory checkers ran after packaging in that same offline
builder. Private evidence: `target/local-review/appimage-link-94-txcI9a/`.
This is a different local 0.2.3 build from the earlier unsigned review.

| Unsigned link review | SHA-256 |
| --- | --- |
| AppImage | `74e82c296b132031c72faebd5babd5d55fcf4e4a69f2a86c9b16423419270733` |
| Original executable | `69594e70eb42f47f4ee517f44bad63b4123c78c4d3a7e5fc11e14a858725506c` |
| Packaged executable | `8bf8ee13a25c4b3f00c66fd195ea9d349a7347a7583f6fec47dbbeff45cbda35` |
| Source inventory | `3146858b224aa985a6154c8e09b8abd14c528447d807c15da6a0d6a64754d5d5` |
| Native inventory | `0f1671d87fb57e52333b8a966ce6c348daf866abbfe6c25e8a35a0049e0cb773` |
| Coverage | `9dda4d146304511ce3f954edcfcdcbdb4f664cf642765c319ce5faef745be680` |
| Offline library inventory | `16027a7101fd7d4d25d9d6a42a4cecb4ea4d1e44479b1895b78c339bf80f3a91` |

Two native replays agreed byte for byte. An extra byte appended to a
private copy of the input executable failed packaging replay. Both the
native and offline library inventories passed CycloneDX 1.7 schema
validation without format checks. Of 459 catalogued registry crates,
166 had direct text ranges and 239 more were archive inputs without
separate ranges. The 115 launcher ranges (321,651 bytes) traced to two
compilation units; 11,795 bytes lacked line observations. This is not
per-crate ownership. Both startup objects and 13 toolchain archives
matched. All 111 embedded renderer chunks, 87 reviewed input files and
24 production npm identities passed.

Offline KVM snapshots of Ubuntu 26.04.1 and Fedora 44 each passed
mounted and extracted launches on this image. All four live application
hashes matched the packaged executable above. Each restored the index
after staging and unstaging and passed the local Git helper, opener and
editor checks. This did not test a private remote or a publisher signature.

#### Jammy GCC package refresh (#94)

The Ubuntu 22.04 security update to GCC 11 and GCC 12 from
`~22.04.4` to `~22.04.5` changed two inputs. Use the matching source revision
for older artifacts. Do not mix the previous startup notice or library
manifest with the new packages, even if a version string for Git Khronos
has not changed.

For the December 14 review the signed [Ubuntu index](provenance/sources.md#debian-startup-objects-8)
identified the replacement packages. The new `crtbeginS.o` differed only
at offset 316 (compiler comment). The new `libatomic.so.1.2.0` differed
at 56 bytes confined to the build ID and debug link. Copyright files
matched. Applying the reviewed linuxdeploy patchelf to the old and new
libraries separately reproduced the old packaged library and predicted
the new packaged SHA-256
`3f4e393d68b051412288a6a72cbaabaa12d3c5f3973fe4f0c878a7f2a38531bd`.
Replacing only that row in the previous 174-library inventory predicted
the new aggregate before inspecting the finished image. Offline replay
matched both predictions.

The isolated Jammy builder used `bc4f34c0` plus the four-file packaging
patch (SHA-256 `5db8c4b0f7914bb19187d9ea7d0ca8c7495f21326f9cb3251bd6bbe481a8aea7`).
The aggregate verifier pin was updated outside the builder. Both native
replays produced byte-identical coverage and inventories. The native
and library inventories passed CycloneDX 1.7 JSON schema checks without
format validation. Private evidence: `target/local-review/gcc14-build-94-Rg0X70/`.

| Local 0.2.3 review | SHA-256 |
| --- | --- |
| AppImage | `b546b5b1116e127d73bc7867df2865b36ec76cbe12da6adc442e2ae1d92005bb` |
| cdx.json | `485e090a90d0bcd94c4342a3e755d9f188dbfbea83667d8ff4ae02fc8ecb9c2b` |
| asset-notices.json | `4f96fcc67a41ef39a5531ea8082f6d749971ac93677a8e669e1849d0a69dea8f` |
| libraries.cdx.json | `d83d5ddf80743e4cb1cf300202da56d2d1d79a0b04b90ae9934281d59c7d0dd2` |
| source.cdx.json | `8bfe92a58b268d26e6de1bee22f1b7852af5e677ddeb3c2d910d23e695107c00` |
| coverage.json | `f8ad3a787bf8d3ca02bbdd629984a1bf00e7d92dba50fe24cfc2588e00d8b87c` |
| native.cdx.json | `7a21255dc95e7340c14df9cab5f4e4a1e691c19c35aa7c9aafb15c1adaaee515` |
| Original executable | `5e523ef338e95ab9519bb010461c120f298ef90633e8ab3acfe5d70c46188a36` |
| Packaged executable | `43bfd7e68d827eeebea23da5e683de2736e6fc14a25b6db8dbc249646e856742` |

The seven-file check passed with a disposable test key only. It rejected
the earlier four-file manifest and individual changes to the source
inventory, link-map digest and native inventory. This is not a publisher
signature.

In offline KVM snapshots the Ubuntu 26.04.1 mounted and extracted
runs and Fedora 44 Xfce mounted run passed on the first attempt.
The first Fedora extracted run restored the repository and matched the
files but timed out in WebDriver waiting up to three seconds for hover
on the working-changes button, before the click. Both Fedora modes
passed on a fresh snapshot with the identical guest ISO and timeouts.
Retain the initial failure; its cause is unknown. This does not establish
a startup timing guarantee.

Each completed path matched the live executable and 18 files beside it
(16 project, launcher and runtime notices plus libatomic and its
copyright file). Each restored the index after stage and unstage and
verified the local Git helper, opener and editor. This does not replace
redistribution review, authorization or final publisher acceptance.

#### Unsigned AppImage publisher handoff (#94)

The private `target/local-review/publisher-ready-94-YFxq3d/unsigned/`
directory originally held seven files and a checksum manifest. It now
also holds the publisher's detached signature. This is **not a release**.
The isolated Jammy build used an unpatched export of
`609b100a7ec110e96acb403fae8c850db1b82e06` (0.2.3). The builder was
offline during compilation. Compared with the preceding Jammy build,
only libwavpack1 changed in the builder package list; the 408 inventory
entries differed only in the application and outer runtime hashes.
The runtime differed from the pinned input only within its 16-byte
digest field.

| Item | SHA-256 |
| --- | --- |
| AppImage | `b9f990f9b2c2f593a6520982303941e7795c121d47dbde98f641dca0765f1343` |
| Packaged executable | `26a5c6f04904dea64c3f3404a77b912a9c83e86bc132e95e236ec00606d9c093` |
| SHA256SUMS | `eaa1533281643db93a43fb091c4513cab59eb4337465c0297ee670dabc07e7f3` |

Two native replays produced identical coverage and inventory bytes.
The checks covered 459 Rust packages, 835 Rust notices, 13 toolchain
notices and 24 frontend packages. Both native and library inventories
passed CycloneDX 1.7 JSON schema checks (formats excluded). The builder
manifest step below replayed the reports and all seven checksums matched.

Offline Ubuntu 26.04.1 and Fedora 44 Xfce snapshots passed mounted and
extracted launches. All four matched the live executable and 18 supporting
files, restored the index after staging and unstaging, and checked the
local Git helper, opener and editor. Both Fedora paths also verified
editing and saving a preview without committing. No hosted transfer was
tested. Both guests had Git 2.53.0 and FUSE 3.18.2 with accessible
`/dev/fuse`. Ubuntu had WebKitGTK 4.1 (2.52.6) without `libfuse2t64`;
Fedora had WebKitGTK 4.1 (2.52.1) without `fuse` or `fuse-libs`.
These are observed configurations, not minimum versions.

#### Publisher verification for the 0.2.3 AppImage (#94)

Using the trusted public pin at `229becd9`, Minisign verified the
prehashed signature and trusted comment for `SHA256SUMS`, version
`0.2.3`. The signed manifest matched the reviewed digest above.
`--verify-signed-set` passed on all seven files, including offline
notice, library and native inventory replay. The signed AppImage hash
matches the archive tested in all four guest paths. The receipt is in
`publisher-verification-BQTyM5/verified-set.json` beside the staging
directory, separate from disposable-key rehearsals.

| Item | SHA-256 |
| --- | --- |
| Decoded publisher public key file | `4acf2c4b3a13182739f6279cb6a55ae495dad7057ae879b17f37fbf2070668bf` |
| SHA256SUMS.minisig | `9ba1a130f373dd09b5422a3e938cf1f05eed79f5eed4333db9bc92448facfc85` |
| verified-set.json | `6e6a87a804f397976d06f623662d29a24c411da7c5b7332148a61a527ef74e57` |

This qualifies only these bytes. It does not publish an artifact,
establish redistribution clearance or enable AppImage updates.
A rebuild requires fresh evidence.

#### Check a detached AppImage signature (#94)

Use a new private staging directory for one stable version. Start with the
unchanged locally built image, raw inventory and asset notice receipt. With `tag` set
to that version (including the leading `v`), copy the exact review outputs
without reformatting JSON. Use absolute input paths. From the trusted
checkout, prepare the manifest **only for your own build**. Never use
this unsigned builder step to check downloaded files.

```bash
set -euo pipefail
name="Git Khronos_${tag#v}_amd64.AppImage"
cp -- "$library_inventory" "$staging/$name.libraries.cdx.json"
cp -- "$source_inventory" "$staging/$name.source.cdx.json"
cp -- "$out/coverage.json" "$staging/$name.coverage.json"
cp -- "$out/native.cdx.json" "$staging/$name.native.cdx.json"
python3 -I tools/reconcile-appimage-libraries.py --prepare-manifest \
  "$tag" "$staging" "$mirror" > "$out/unsigned-manifest"
cp -- "$out/unsigned-manifest" "$staging/SHA256SUMS"
(cd "$staging" && sha256sum --check --strict SHA256SUMS)
```

Keep `out` outside staging. Preparation accepts only the seven inputs
and rejects any old signature or manifest. It replays the native and library
checks on private copies before emitting any checksums. Stop on any error.
This does not authenticate the files or approve redistribution.

After redistribution review, the authorized publisher can use the existing
Debian signing task and key. From the trusted checkout on Linux, supply
the manifest SHA-256 from the independent review, **not** a digest read
back from staging. Keep the staging directory private and unchanged.

```bash
task sign -- appimage "$tag" "$staging" "$mirror" "$reviewed_manifest_sha256"
```

Only the explicit `appimage` mode selects this path. It repeats offline
replay before prompting for the existing Tauri key passphrase. It signs
a private copy of SHA256SUMS, decodes the public signature, verifies it
against the checkout's pinned publisher key and rechecks the input bytes
before adding `SHA256SUMS.minisig` without replacement. It does not publish,
submit to the Debian updater or certify redistribution approval.

Recipients need a raw Minisign public key from an independent trusted
source, not the download being checked. For this signing task decode the
public pin from the matching trusted checkout, **not** the private key:

```bash
base64 --decode packaging/debian/updater-publisher.key.pub > "$out/publisher.pub"
trusted_public_key="$out/publisher.pub"
```

With the Ubuntu packages and runtime sources above, run:

```bash
python3 -I tools/reconcile-appimage-libraries.py --verify-signed-set \
  "$tag" "$staging" "$trusted_public_key" "$mirror" > verified-set.json
```

Require exit zero. The verifier authenticates the manifest before
unpacking, checks private copies of all seven files and repeats the
notice and library checks without launching the AppImage. It matches
the packaged executable hash and uses readelf to locate the packaged
`.text` section. Its digest and length must match the link report, and
the byte categories including alignment gaps must sum to that length.
The verifier checks the notice catalogs against the source inventory
and reconstructs the native inventory byte for byte
using the signed builder observations. It does not rerun the linker,
patchelf or renderer build. The publisher remains responsible for the
private build evidence. Keep the receipt with the exact files and
signature. It records the public key file hash, manifest hash and seven
file hashes, not unrelated files or later changes to the originals.

A disposable test key over the local `74e82c29…` set passed. The old
four-file manifest failed even with the three additional files present.
Separate test signatures over changed source inventory bytes, a different
link map digest and changed native inventory bytes also failed replay.
Evidence: `target/local-review/native-set-94-49t70M/`. This tested the
verification procedure, not publisher identity or release approval.

On the local `b546b5b1…` build, an independent objcopy extraction
matched 23,002,390 bytes of code (SHA-256
`c87f9a490a9e79ba56f021eddd145b622ebc2a1ff489ab61b205039e901f4bb4`).
The former native replay accepted an incorrect section digest in
mutually consistent **unsigned** copies of the report and inventory.
The revised replay rejected those copies; the original seven-file
test-signed set returned the same receipt. This checks section identity,
not the attribution of individual ranges to dependencies. Evidence:
`target/local-review/schema-94-f83h3o/`.

#### Repository and external terminal host libraries (#94)

The `54be9987…` control passed direct Git startup but still broke the
system HTTPS helper inside terminals. In offline KVM snapshots, use a
temporary `SHELL` program for the repository terminal and a separate
`TERMINAL` program for the system-terminal button. Check that the former
has a PTY and that both run in the selected checkout with the verified
application as parent. In each, run the same no-argument system Git helper
probe as above. Require the Git usage diagnostic, not just status 1.

| Guest (mounted and extracted) | Control, both terminal paths | Rebuild, both terminal paths |
|---|---|---|
| Ubuntu 26.04.1 | nghttp2 symbol missing | Git usage |
| Fedora 44 | OpenSSL 3.2 unavailable | Git usage |

The rebuild applied the Git child library policy to the PTY, external
terminal and private tmux command builder. All four launches also passed
direct Git startup and stage/unstage with index restoration. Fedora passed
preview/edit/save and checkout restore. These checks cover the launcher
handoff to an owned program, not a graphical terminal emulator, surviving
tmux jobs, a remote transfer or release approval.

The disconnected Jammy build used `361d128f32cd2f09af4406f45f7a5e51b356db6f`
plus production patch SHA-256
`92e78ce8feda41b218958ed5ae1d4d5d789d2a397129e0a98d1874ef8c89135c`
(before the regression test and documentation). The package list, tool
versions and bundler hashes matched the control. Library reconciliation
and CycloneDX 1.7 JSON schema validation passed (formats excluded).

| File | SHA-256 |
| --- | --- |
| AppImage | `bc9c64c244fe294d4f2da9d86c2948561dff72acb4bb2fc8e3b1160153f50227` |
| Inventory | `662f7c58aa8030c8222e785f49a9a2550b9af8a3fb58f1257282bc3f0f32b5e9` |
| Asset receipt | `d14704d214ae8ad9980bad90479fa6949ec680897f3314c6833371f7a8ac963f` |
| Live executable | `7950cb7756224a248a12902afa5258fabf2bcee8bf7f4f59f73b25880cf67aa5` |

Retained under `target/local-review/`: `terminal-both-94-kUrjBm/`
(control) and `pty-jammy-94-cRo5kO/` (rebuild), including `evidence.txt`,
`guest.sh`, `child.py` and `assert-child`.

#### Host desktop openers and reviewed editors (#94)

The `bc9c64c2…` terminal fix still left the bundled loader path in
desktop openers and reviewed file programs. In offline Ubuntu 26.04.1
and Fedora 44 snapshots, select **Open in File Manager** with an owned
`xdg-open` recorder on PATH. Configure an owned editor profile, preview
the working file via a context-menu event, then review and start the
editor. Verify each recorder's parent executable and exact path argument.
Run host `gio info` on that argument and the no-argument system Git helper
probe from each recorder. This tests program launch, not a particular
graphical file manager or remote transfer.

| Mounted and extracted, both guests | Correct GIO file type | Git helper usage |
| --- | ---: | ---: |
| Terminal-only fix | 0/8 | 0/8 |
| Host commands and GIO module correction | 8/8 | 8/8 |

Initially GIO exited 127 with a missing `g_unix_mount_entry_get_options`
symbol. The first rebuild (`ccdcdaed…`) fixed startup but mounted Fedora
still tried to load the bundle's `libgiolibproxy.so`. In each recorder,
run GIO four times: inherited, unset only `GIO_MODULE_DIR`, unset again,
inherited. The warning appeared on both inherited calls and neither
unset call. The extracted Fedora launch did not reproduce that warning.
The final build drops the override for host children only if it identifies
the current AppDir's GIO module directory. All eight GIO probes then
reported the expected directory or regular file without that warning.
All four launches passed stage/unstage with index restoration. Fedora
also passed checkout restore and preview/edit/save. A separate rerun of
the terminal checks on this same package passed all eight launches of
the PTY and external terminal programs (`gio-term-94-Mb1sfR/`).

The disconnected Jammy build used `b5ea6f65459fc430f67a5a58d8ffab3a21b4d559`
plus Rust patch SHA-256
`116ead5c1eeead6df330ce1c45244af4645389a377f9712e03e5c6bacff8feae`.
The file inventory, runtime, asset notices, library reconciliation and
CycloneDX 1.7 JSON schema checks passed (formats excluded). This is
not a signed publisher build or full dependency review.

| File | SHA-256 |
| --- | --- |
| AppImage | `c808ff303954475a5fe29429839d65f3e0179ce2f99b9317c3c3144d870cb6b9` |
| Inventory | `b8b7b744fdf2b029b20f78850cb45fd50a784d71ffaa750360b94ab565c34425` |
| Asset receipt | `549f1c90d3c994c66badb9e96b8cdc8aed0848f067c18e6cd94d3b842111bfc7` |
| Live executable | `6f92db7b2f0948ef0e978a1669840df842fb6ecfcb77e89cb9eef4a2efbd69ec` |

Retained under `target/local-review/`: `tools-host-94-vUhSBQ/` (control),
`tools-jammy-94-VmTuKD/` (first rebuild), `tools-gio-94-X7djn8/` (module
selection) and `gio-host-94-6vl4JQ/` (final build and `compare.py`).

#### Type 2 runtime notice verification (#94)

The `c808ff30…` archive above predates the separate
[Type 2 runtime notice](provenance/third-party-code.md#type-2-runtime-notice-experimental-linux-appimage).
Neither the upstream runtime nor the 396 regular payload files (including
decompressed gzip contents) contained the exact runtime copyright line.
Rechecked the upstream asset signature against the key at the release
revision and the license bytes against its Git tree. The AppImage overlay
now installs that notice separately from the launcher attribution. Both
the builder and offline replay require the pinned digest in the configured
mapping and the final filesystem. Replay links the inventory's runtime
entry to the notice and its upstream source.

The previous image now fails this check. A non-executed diagnostic repack
adding the notice (`4b007953f7166b0966992f6066e9969ef41fa49ba46f3a97f81273b148f5238d`)
passed the builder check using the retained asset inputs, offline replay,
library reconciliation and CycloneDX 1.7 JSON schema validation (formats
excluded). All 397 earlier file hashes matched. This is not a freshly
built or signed candidate. Do not reuse the previous launch results for
the repack. Static dependency review and publisher verification remain
open. Evidence: `target/local-review/runtime-notice-94-IYGVOj/`.

#### Static runtime input notices (#94)

The [build and debug evidence](provenance/sources.md#appimage-static-inputs)
also identifies mimalloc, absent from the upstream list. Builder and
replay initially required seven pinned notices for six static inputs. Replay
adds source identities and notice references to the runtime component,
not six fictitious standalone files. The preceding 398-entry repack
fails the new check at libfuse.

A second non-executed diagnostic repack
(`eb3330eb4a35ec67c4389ac694b4b8b94f590f27f0d3da9042bcde5ba3559d71`)
retained all 398 hashes and added only the seven notices. The builder
check, offline replay, library reconciliation and CycloneDX 1.7 JSON
schema check (formats excluded) passed for 405 entries. Evidence:
`target/local-review/static-94-ieachV/`. This is not a full dependency
audit, source or relinking offer, publisher signature or launch test.
Repeat acceptance on the exact new publisher build.

#### GCC startup objects in the Type 2 runtime (#94)

The [debug and link evidence](provenance/sources.md#appimage-static-inputs)
also identified GCC startup objects. The pinned runtime now requires ten
notices across seven inputs. The three additions are the original GCC
14.2.0 license, runtime exception and startup copyright notice. The
offline check verifies the 92,306,460-byte archive before reading those
members. The larger size limit applies only to that input. Supply all 39
additional recipe files in `$mirror/runtime/gcc/`.

The previous `74e82c29…` archive failed the new GCC notice check. An
unsigned, non-executed diagnostic repack (SHA-256
`93bd6bb543bfc43520ff68ab654abb99b619a748b110cd369f0cd0158d5169e0`)
retained the 405 prior hashes and added only these three notices. The
builder notice check, offline replay, library reconciliation and CycloneDX
1.7 JSON schema validation (formats excluded) passed. All 40 GCC source
digests matched the inventory. Changing the expected source or exception
digest failed replay. Evidence: `target/local-review/gcc14-94-tqIGx4/`.

This is not a new qualified build. Do not apply the earlier launch,
link or signature results to the repack. The compilation and
redistribution review, exact publisher build and its acceptance are
still required.

#### Relink the Type 2 runtime with modified libfuse (#94)

This is a **builder-only experiment**, not an installer or release
verifier. It compiles open-source inputs and runs two new local readers.
Never use an installed image, run it as root or put these diagnostic
images in the distribution directory. They have different runtimes,
offsets and hashes; neither inherits the publisher's evidence.

1. Start an isolated Alpine x86-64 builder with no host mounts. The test
   used `alpine@sha256:ce64758a109eb420d874a118f87920e625e12d3634e03b4a5573fd9f6e5d3507`.
   In that disposable builder only, install the following from the
   distribution repositories and retain the resolved package list:

   ```sh
   apk add --no-cache bash alpine-sdk util-linux strace file autoconf automake \
     libtool xz eudev-dev gettext-dev linux-headers meson zstd-dev zstd-static \
     zlib-dev zlib-static clang musl-dev mimalloc-dev
   apk info -v > /tmp/relink-packages.txt
   ```

2. Disconnect the network. Give an unprivileged user a new private
   directory such as `/work`. Copy in the [relink check](../tools/check-appimage-relink.sh),
   the [runtime source snapshot](provenance/sources.md#appimage-static-inputs)
   as `inputs/runtime.tar.gz`, and the two verified archives from
   `$mirror/runtime/{libfuse,squashfuse}/source.tar` as `inputs/fuse.tar.xz`
   and `inputs/squash.tar.gz` respectively. Do not copy caches or keys.
3. Use a separate private copy of the exact reviewed archive. After
   verifying its SHA-256 and runtime layout, copy only the SquashFS
   bytes into the builder as `payload`. For the `74e82c29…` review,
   `tail -c +944633 "$image" > payload` skips the 944,632-byte runtime.
   The following command uses that payload's SHA-256 and the expected
   application hash from the native review. Run it in the new directory:

   ```bash
   bash check-appimage-relink.sh \
     6cda8df06b16c9307b3e873d2c98e6d9be99d7fa85b4588b035bda9ca38fd161 \
     8bf8ee13a25c4b3f00c66fd195ea9d349a7347a7583f6fec47dbbeff45cbda35
   ```

The check verifies source archives before extraction, applies the
reviewed mount patch, then builds libfuse, SquashFS libraries and one
runtime object. It links once, adds an inert retained marker to libfuse's
mount translation unit, rebuilds that library and links again. Require
the marker only in the second reader, unchanged hashes for all other
linker inputs, identical payload bytes at each reported offset and the
same extracted application hash. Keep both maps and hash lists under
`review/{control,modified}/`. A changed libfuse archive failed before
the build directory was created.

The local control and modified readers both measured 870,904 bytes.
Fifteen of sixteen linker inputs were identical. The distribution
repositories had moved from musl-dev 1.2.5-r11 to r12, zlib-static
1.3.2-r1 to 1.4-r0 and zstd-static 1.5.6-r2 to 1.6.0-r1 despite the
unchanged base image digest. This demonstrates replacement, **not**
byte reproduction of the pinned runtime. Do not change its pins or
distribute these test images. Evidence:
`target/local-review/relink-build-94-Ftl0RL/`.

| Private relink diagnostic | SHA-256 |
| --- | --- |
| Control reader | `56dfe63b2f46d14532b76ff8b503ecdf64d021cc17b6a34e5cded644eb255ab1` |
| Modified reader | `5978ca44f7c3b95ff10b639d9d314bdf967381f8b6d3d78e1d91d3debcc71d01` |
| Modified reader plus unchanged SquashFS | `5cb6eea5a1ace8d9c039045b79d24a4f913ef0a162868dfa0985b218e9ef8405` |

In a separate acceptance step, the modified image above passed mounted
and extracted launches on offline Ubuntu 26.04.1 and Fedora 44 KVM
snapshots. All four live application hashes matched `8bf8ee13…` and all
four runs restored the index after staging and unstaging and passed the
local Git helper, opener and editor checks. These results apply to the
diagnostic image only.

A separate experiment used the earlier verified source archives and
Alpine patches for musl, zlib and zstd instead of those three current
static libraries. All nine zstd training tests passed. Both links again
extracted the expected application, but the control was 944,776 bytes
(SHA-256 `f521e9c9430453afb832b030472d43527ee2ac319e38acae7b3fc9a1cc567ced`),
144 bytes larger than upstream. Comparing the two debug symbol tables
by text symbol name and size found 244 differences, 218 with compression
prefixes. This does not isolate a cause. The original signed Alpine
package inputs and profile data were not recovered. Neither experiment
is a source offer or approval to redistribute the pinned build.

#### Host Python and desktop settings (#94)

The Git and GIO probes above did not exercise the host interpreter
or ask for a newer desktop setting. Reused the same two offline KVM
guests, owned editor and file-manager recorders. Check the live process
hash, the recorders' parent, selected file or checkout and unchanged
index. Run the system Python interpreter and query
`org.gnome.desktop.interface accent-color` using the memory settings
backend. On Ubuntu also exercise `GLib.utf8_truncate_middle` through the
host Python bindings; these bindings were absent in the Fedora guest.

With `c808ff30…`, Python failed before executing even a print command.
Unsetting only `PYTHONPATH` did not help. Unsetting only `PYTHONHOME`
restored interpreter startup, but the Ubuntu bindings still exposed
an older GLib API until the bundle's typelib override was removed.
The settings lookup failed with either the injected desktop data
path or the schema override alone. Removing both restored it.

The child-only fix strips leading bundle paths (including repeated
entries) and the GTK hook's extra system data prefix, not the remaining
host list. The launcher had overwritten Python home, so its original
value is unknown; remove only the exact bundled value to allow host
discovery. This does not change the parent process or existing shells.

On the new archive, host Python startup and settings lookup each
improved from 0/8 to 8/8 (two tools × mounted and extracted × Ubuntu
26.04.1 and Fedora 44). The Ubuntu Python binding probe improved from
0/4 to 4/4. The Git helper and GIO file types still passed. A separate
mounted Ubuntu test through both the repository PTY and external terminal
changed each of the three probes from 0/2 to 2/2. These are command
probes in owned launchers, not interactive acceptance of third-party GUIs.

| Local Jammy build | SHA-256 |
| --- | --- |
| AppImage | `fa8dd6e2fe2fb9ee5d6cab7b46942807fe5816967f0ee58eccb9124f1039f6fd` |
| Live executable | `f8587defd4b3a46a67caa06bfda27079fe8816446390a20e5a0e87cff9ccd340` |
| Inventory | `8d61af1dc54dff9c2a68ed1870c27843ef7da5d12779f8468becadd19b810910` |
| Asset receipt | `b354fbe3d0b2e9024997e97af4e6136b097a240ac51d570efb2e0d4eb2614a72` |

This fresh build includes the static runtime notices. The 405-entry
inventory passed offline replay, library reconciliation and CycloneDX
1.7 schema validation (formats excluded). It is not a publisher build.
Retained under `target/local-review/schemas-94-EFLWzk-`: suffixes
`python`, `candidate`, `pty` and `pty-new`. The candidate records the
base commit, exact source patch, checksums and paired probe scripts.

#### Host image loader discovery (#94)

The GTK hook's `GDK_PIXBUF_MODULE_FILE` also reached host applications.
Compare two fresh processes in each owned file-manager and editor probe:
enumerate GdkPixbuf formats and load an original SVG, then repeat without
that variable. Use the same offline VM snapshots, mounted and extracted.
Compare the sorted lists **including multiplicities**, not a set of names.

| Guest | Registrations with fa8dd6e2… | Without the override | Fixed build |
| --- | ---: | ---: | ---: |
| Ubuntu 26.04.1 | 34 | 22 | 22 |
| Fedora 44 | 29 | 18 | 18 |

All eight child environments previously added a second SVG registration.
All eight now match the host; SVG decoding worked before and after.
Ubuntu's own repeated XBM and XPM entries are unchanged. This measures
format discovery, not a crash, visible application menu or speedup.
Remove only the exact cache path injected by the current bundle. Preserve
custom host cache paths and leave the application's own loaders alone.

Local offline Jammy build on `578a8efd` plus the retained Rust patch:
AppImage SHA-256 `7002201772a2561a002676730039b1edfbc4aee0a128dd6770fa57e7e8c2af3b`,
live executable `5d7533e42cfe4fc5da2814819f44c74ad8f3d7d4880a1733025a23cbd17e3556`.
The 405-entry replay, library reconciliation and CycloneDX schema check
(formats excluded) passed. Private evidence: `target/local-review/pixbuf-94-EbaDVc`
(Fedora and extracted Ubuntu), suffix `-control` (mounted Ubuntu and
combined logs), and `-new` (build, receipts, comparison and guest checks).
This does not qualify a publisher image.

#### Host GTK input methods (#94)

The GTK hook redirected both the input method cache and the executable
prefix into the AppImage. On Ubuntu 26.04.1, a host GTK 3 client launched
via either the file opener or the reviewed editor silently produced Latin
`a` (U+0061) instead of Cyrillic `а` (U+0430). Drop each redirect only
when it matches the current bundle. Do not select an input method for
the user or change Git Khronos's own GTK environment.

On offline KVM snapshots, launch the mounted image and repeat with
extract-and-run. Use an owned checkout, stage and unstage, then invoke
both tools through the UI. Verify the live executable hash and the parent
and path received by each owned helper. In a fresh GTK 3 process, select
`cyrillic_translit`, pass synthetic key presses for `a` and space to the
input context and record committed code points and module origin.
Compare with a separate process outside the application. This exercises
GTK conversion, not physical keyboard delivery.

With `70022017…`, neither clearing just `GTK_IM_MODULE_FILE` nor clearing
just `GTK_EXE_PREFIX` restored the Ubuntu system module. Clearing both
worked. The rebuilt image matched native Ubuntu in 4/4 cases (previously
0/4). Fedora 44 Xfce lacked that module even outside the app; all four
cases matched the host fallback before and after. The test did not change
`GTK_PATH`.

Local Jammy build at `be80108e` plus the recorded patch: AppImage SHA-256
`57580a95450921eff534cb827b2b3021f783ff9b604970784391ea62a81e2959`,
live executable `9a0209de0557774022c0e25f0119b342d0a6aa62e38c76b2f4b34399b506187c`.
All 405 inventory entries matched. Library reconciliation and CycloneDX
1.7 schema validation passed (formats excluded). Local evidence:
`target/local-review/input-94-NYEMYU` (before), suffix `-host` (controls)
and `-new` (build, receipts and paired results). Not publisher acceptance.

#### Replay the AppImage asset notice check

On Linux with `/proc` mounted, use stable, private extraction directories.
First authenticate the AppImage and Ubuntu packages independently and
record their hashes. Extract the SquashFS payload without running it.
Unpack each Jammy amd64 or architecture-independent Debian package into
its own directory under `$packages`, named for its binary package (for
example, `$packages/gir1.2-glib-2.0/usr/...`). Use one version per package.
Keep the original archives and APT metadata outside those directories.

```sh
node tools/appimage-asset-notices.mjs "$payload" "$packages" > asset-notices.json
```

This offline check reads the extracted files, not the installer or host
package database. Each typelib under `usr/lib/girepository-1.0` must match
the name and SHA-256 of exactly one file under a package's
`usr/lib/x86_64-linux-gnu/girepository-1.0`. Schema XML, DTD and override
files must match at `usr/share/glib-2.0/schemas` on both sides. The generated
`gschemas.compiled` cache is excluded. Each matched package's
`usr/share/doc/<package>/copyright` must have a byte-identical copy under
a payload `usr/share/doc/*/copyright` path. Identical texts can share a copy.

Exit 0 means these assets are covered. Exit 1 writes a report with gaps,
including unmatched or ambiguous owners; check each asset's status, not
just the missing-notice count. Exit 2 indicates invalid input or a read
failure, including symlinks on inspected paths or exceeded inventory limits.
This does not validate package authenticity, other payload classes or
distribution readiness.

Against the retained `root/` and `debs/` trees above, `check-before.json`
reproduced the 55 missing notices by asset (exit 1). Adding only the eight
distinct missing texts to a separate private `notice-copy/` tree gave
76/76 covered in `check-after.json` (exit 0). That positive control did
not modify the historical archive or qualify a rebuilt one.

#### Build-time AppImage notice gate (#94)

`task package:appimage` on Jammy amd64 needs `unsquashfs` from
`squashfs-tools` and a mounted `/proc`, in addition to the packaging
prerequisites. Under the workspace lock, the planner reads the builder's
actual typelib and schema trees, not a list of historical package names.
It requires one installed owner per input and that same owner for its
copyright file. Tauri receives an extra mapping for each owner. Two
packages with the same notice text each get their own copy.

After bundling, the task checks that the plan is unchanged. It extracts
only the asset and documentation directories from the open image at
the checked Type 2 offset, without running it. It compares all asset
paths and SHA-256 values, owner notices and the separate configured
library and project notices. The schema cache is regenerated and is not
an input. A second pass inventories the full payload against the same
archive digest. Retain both `*.AppImage.cdx.json` and
`*.AppImage.asset-notices.json` with the image, build log and source
identity. The receipt is written last. An interruption can leave mismatched
files, so verify both hashes as shown above.
Local dpkg ownership does not authenticate source archives. Still run
the independent check above with authenticated packages.

Offline replay used a private dpkg database from 22 Jammy packages
verified against retained APT indexes. Jammy dpkg-query 1.21.1 identified
19 owners (17 different notice texts) for 40 typelibs and 36 schema
inputs. Architecture-independent packages supplied 35 of those files.
The new gate rejected the unchanged 0.1.6 archive above. A non-runnable
Type 2 fixture containing the same asset trees, all 19 owner notices
and the 14 unchanged historical mappings passed. The generated inventory
preserved all 376 regular payload hashes and 33 links; the only additional
files were the 19 owner notices. Changing one owner
notice failed. The historical mappings were compared with an independent
extraction, **not** today's project files. No package was installed.
This tests the planner and final-filesystem check, not a current Tauri
build, signature, complete SBOM or desktop acceptance.

Evidence and replay: `target/local-review/asset-notice-selection-94-ZIRkj5/`
and `target/local-review/appimage-gate-94-zYiNA5/`.

### Installed commit co-authors

Use `--suite commit-coauthors` to add a suggested and a manual co-author
through the installed composer. The scenario verifies that editing the
draft makes no Git changes, then reads both exact trailers from the single
new commit and verifies that the separate unstaged edit was not committed.

Use `--suite working-tree-recaps` to check staged and unstaged line totals
without running all setup workflows. It checks the displayed counts and
their accessible labels together, including singular counts and exclusions.
It covers staging, rename previews, and updates after an external edit with
unchanged porcelain status.
The suite also checks discard selection guidance when Unstaged Files is
collapsed or a filter hides all loaded unstaged files, without changing Git
state. The previous portable package timed out at the missing guidance;
the rebuilt local Debian package passed all 22 recap scenarios and five
discard-subset scenarios after offline installation on Ubuntu 26.04. See
`target/local-review/discard-selection-guidance.lQp8xh/` for the exact
package checksum and both runs.

The portable test-key package
`eb958f51abb7aa5f7c64f8f0e9f56b71b0c151fd9a44b7d15b05aced82325037`
also passed the discard guidance check on Ubuntu 24.04 and satisfied all
49 installed matrix checks across five distributions. A Debian 12 GitLab
rerun passed all 45 scenarios. The original unclassified connection
failure had no accepted TCP connection or HTTP request, and an independent
TLS probe succeeded immediately afterward. Three socket-traced follow-up
trials passed and did not reproduce it. See the all-attempts and strict
publisher reports under `target/local-review/jammy-discard-guidance.4t239p/`.
This package predates the Updates dialog keyboard fix.

## Focused offline update consent check

The separate `application-updates` suite checks keyboard recovery in the
Updates dialog without contacting an update feed. Run
`pnpm nx run desktop:native-application-updates -- --package "$package"`
to exercise the updater directly, without running the unrelated native smoke
scenarios first. Keep `desktop:native-smoke` as a separate general package check.
Always pass `--package` when reviewing a copied archive: several development
builds can have the same version, and the default selects the workspace bundle,
not the reviewed copy. Add `--expect-package-sha256 "$sha256"` to refuse a
different archive before extraction or launch. Use the checksum from the
reviewed evidence, not a new checksum calculated from a possibly replaced file.
The profile distinguishes the two builds: an unconfigured archive must explain
manual installation and refuse update checks; a trusted archive must explain
automatic-update consent while leaving it off by default. Use
`GIT_KHRONOS_NATIVE_EXPECT_UPDATE_TRUST=1` for the latter. This option alone
does not contact the public feed or start an installer.

The local Debian build from `0455ecb` passed the focused suite with and without
an independently derived expected **Running build ID** (`d78ec63e86a0`).
An older archive of the same version passed with the row absent. The new
archive's SHA-256 is
`9792e29c69ef7cc480e1924b6173c0159750133047b3d5dfa040101bbd704535`.
The archive, source commit, packaging receipt and matching reports are retained
under `target/local-review/build-id-0455ecb/`. This was extracted-package
validation on Ubuntu 26.04 under WSL2, not a host install or signed release.

The rebuilt local package
`9ec4da38b0c1103ce691e9da7c0abe8f45f51a81a3a4fd19a0149ccac9733aee`
passed all 22 installed scenarios in offline Ubuntu 26.04. WebKitGTK reported
Shift+Tab with `key: Unidentified` and `code: Tab`; focus reached the last
enabled action without changing Git state. The preceding local build let
focus leave the dialog on that same input. See
`target/local-review/updater-webkit-tab.U6Z3WN/` for the passing report.

The portable candidate
`162c7a8ff663788c91ff0c14816768fc0558aedfcfd967eb8a71e4a208ca6768`
passed all 49 installed release checks on the first attempt, with no
rejected reports. The 318 Ubuntu 22.04 environment scenarios include the
keyboard fix and discard guidance. The same candidate passed 24 focused
Updates and offline consent scenarios on Ubuntu 22.04. See
`target/local-review/jammy-updater-webkit.3dqDw0/test-publisher-verified.json`
and `jammy-focused-updates.1JLhSe/verified.json` under that directory.
This qualifies the exact disposable test-key build, not a production-signed
upgrade.

A follow-up local package
`4d89383816ffa2acbd523cd3b9477270f7a4ad51993bce55817b7e2e8a31f1ce`
extended the WebKitGTK Shift+Tab fix to the shortcut reference and shared
confirmations. Offline Ubuntu 26.04 passed 76 setup-keyboard and six
discard-subset scenarios. The tests preserved the repository and commit
draft, and moving focus to a discard action did not apply it or create a
capture. See `target/local-review/shared-webkit-tab.FUQlW5/verified.json`.
This follow-up is not part of the portable candidate above.

The subsequent portable package
`ef5a72e1db985a29edd22a3d2dcd450676ae75ffaabd6aa6921d08908054c026`
passed all 49 installed release checks on the first attempt across five
distributions, including 320 Ubuntu 22.04 environment scenarios. The
occupied-branch review, discard confirmation, and shortcut reference each
verified the Shift+Tab behavior. The same archive passed the focused
installed worktrees and 20-scenario performance suites on Ubuntu 26.04.
With 100,000 commits, 64 branches and 36 linked worktrees, the graph
opened in 1.96 seconds and working-tree totals in 2.33 seconds while
other qualification lanes were running. See
`target/local-review/jammy-shared-webkit.A2fc6Y/` for the strict test-key
publisher report and focused evidence. There were no GitLab retries or
rejected reports.

For the same portable archive, independent X11 window checks in disposable
Ubuntu 24.04 and 26.04 containers rendered the installed desktop entry
via `gio launch` and the installed executable directly. APT removal
removed both the launcher and executable in each container. See
`desktop-entry-launch.UrGSOC/` in the same evidence directory. These checks
do not exercise WSLg or Windows pinned shortcuts.
The equivalent launch and removal checks also passed on Ubuntu 22.04 and
Debian 12 and 13; see `desktop-launch-baselines.GSNT7B/`. Those containers
needed an explicitly managed Xvfb rather than assuming `xauth` was installed.

A separate offline Ubuntu 24.04 run replaced the preceding portable
0.1.6 package with this build using APT. Both archives have the same
version but different executable bytes. The installed executable and
desktop entry matched the replacement, its launcher rendered a window,
and an owned repository kept its staged index, HEAD and working file
byte-for-byte. See `apt-replacement.DDtSzY/run.log`. This is a same-version
APT replacement, not a cross-version or signed in-app upgrade.

After adding the real stale-element probe to the release gate, all five
installed GitLab lanes passed 46 scenarios each against the same archive.
The strict verifier combined those new reports with the retained passing
reports for the other 44 checks. All 49 checks passed with no failures or
rejections. See `stale-gate-requalification.HR5ut1/verified.json` inside
the same evidence directory.

In a disposable Linux container with only the loopback interface (for
example Docker `--network none`), run a test-publisher installer with
`--suite application-update-consent --installed --headless`. This is separate
from the release publisher-trust preflight. The actual Updates dialog must
attempt a manual check while automatic updates are off, restore opt-in
across a real application restart and then schedule an offline check, and
restore opt-out across a second restart, leaving the scheduler idle past
its first startup tick without removing manual checks.
There is no installable offer, no installer is invoked, and the owned
Git checkout is unchanged.

The local Jammy build with a disposable test publisher key (SHA-256
`b0d13fa9b646ed445fb688a8b79c349e92f66b41ede4ea10f73a4490b7f97a5f`)
passed the ABI gate and this three-scenario installed consent suite
(`target/local-review/jammy-test-publisher.7UueOv/evidence/application-update-consent-1795478483451823651/`).
The temporary private key was removed before the build; only its public
key was embedded. This package is not intended for distribution or
production updater qualification.
The later fixture-public-key Jammy archive
(`5c978e6f5014e9512d98456e9a3308dad2c6bbb4c1c3c48f9095d9781b336c2d`)
also passed all three installed offline consent checks. See
`target/local-review/jammy-fixture-trust-current.avXgjjEA/offline-consent/run.log`.
No production key or installable offer was used.
The same archive satisfied every installed release-matrix lane (42 of 42).
The installed Jammy inherited-environment run passed 316 scenarios, and
the strict verifier matched its raw report, the exact archive, and the
fixture public key to the build receipt. See
`target/local-review/jammy-fixture-trust-current.avXgjjEA/test-publisher-verified.json`.
This qualifies the fixture build only, not a production publisher,
production release manifest, or installer download.
The installed Jammy performance suite also passed on those exact bytes:
the dirty 20,000- and 100,000-commit fixtures opened in 463 ms and 443 ms,
with working-tree recaps ready in 1.31 s and 1.29 s respectively. In each
fixture the graph rendered at most 57 rows. These are local fixture
measurements, not a performance promise. See
`target/local-review/jammy-fixture-trust-current.avXgjjEA/installed-performance/run.log`.
The same installed package also passed all 304 inherited-Git environment
scenarios (`environment-1795478498532508715`), including the default-off
publisher-trust check. The strict evidence preflight matched the package,
its build receipt, the installed report, and the disposable public key.
These receipts cannot be combined with the unsigned package's matrix
because the packages have different checksums.

## Focused wrapped diff rendering check

Run `--suite diff-rendering` with a reviewed installer to check a real Git
working-tree diff in the installed WebView. The fixture keeps a long
unchanged context line between edits. Split, hunk and inline views must
preserve its exact text, number syntax and changed-word highlights while
using only three spans per copy of the context line. The scenario checks
that opening and switching the views leaves HEAD, refs, index, config and
working bytes unchanged.

## Focused setup keyboard check

Use the existing runner with a reviewed package to check that setup inputs do
not dispatch ambient commit/stage or palette shortcuts:

```sh
pnpm nx exec -p desktop --excludeTaskDependencies -- python3 "$PWD/tools/native_acceptance.py" \
  --suite setup-keyboard --headless --package "$PWD/target/release/bundle/deb/Git-Khronos_0.1.6_amd64.deb"
```

This includes the ordinary smoke journeys plus worktree, submodule and remote
setup checks and a branch-deletion confirmation. A disposable repository has both staged and untracked contents
and a background commit draft. A local refusing hook records any attempted
commit; no personal repository or hook is used. Each keyboard chord is sent
once through WebDriver actions. Read-only rendering/readiness observations
precede independent disk/index/config/ref comparisons; shortcuts are never
replayed after an uncertain reply. The full/environment suites include these
checks too. Renderer coverage separately exercises editing, Tab, Escape,
replacement DOM and the pre-render focus gap.

The worktree check also narrows the actual window while the Branch name field
has focus. Escape must return focus to the visible references launcher, not
the now-hidden opener. The window returns to its usual size for the remaining
checks. The resize and dismissal must not change the checkout or commit draft.

The same suite opens the workspace editor on demand, checks input and Cancel
focus, creates and renames an empty workspace, and cancels then confirms
deleting that layout. The original checkout's staged and untracked data,
refs, index and config remain unchanged. Renderer tests separately hold or
fail the lazy module to prove an unrendered editor cannot modify a layout.

Use `--suite workspace-restore` to run the saved-path regression independently
of smoke and the rest of setup. The fixture parks two owned checkouts outside their
saved paths, waits for restoration to fail, and switches away and back using
the workspace menu. It removes one membership and returns the other folder
before explicitly retrying. A fresh WebView load must restore only the
remaining checkout paths; independent Git reads check that each checkout's
refs, index, config, and working files remain unchanged. Setup, full and
environment suites also run this scenario.

The suite then explicitly confirms deletion of the owned test branch. It checks
the remaining branch refs, HEAD, staged/untracked contents, index/config bytes,
commit draft and native recovery receipt. This proves valid reviewed commands
still work; keyboard isolation must not be implemented by refusing all commands.

The branch menu's off-screen Delete action and Recovery History's discarded
changes opener use the existing single-delivery scrolling helper. It waits for
ordinary rendering turns, scrolls normally and verifies the enabled painted hit
target before one native click; it never injects activation or replays a mutation.

The discarded-changes opener opts into a read-only readiness poll that captures
the exact enabled, laid-out, visible, non-inert text match in that same poll.
It replaces a separate DOM-presence wait and second lookup, without extending
the default deadline. Ambiguous matches still fail before clicking; a lost
scroll or click response is not replayed. Runner unit tests cover readiness,
ambiguity, permanent absence and single delivery after an uncertain reply.

## Focused workspace batch stop and Pull checkout

Use `--suite workspace-batch` to exercise **Stop after current repository**
in the installed UI with two owned checkouts and a local Git remote. The
fixture pauses only the first app fetch. Stopping must leave that fetch
running and prevent the second fetch from starting. The first then settles
normally, and a new explicit action proves the skipped checkout can still
fetch. The app-only Git wrapper records dispatch order; independent Git
reads check remote-tracking refs and preservation of HEAD, local refs,
index, config and working files. A second journey holds the first Pull,
switches the queued checkout to another branch at the same commit, and
checks that Pull refuses it before fetching. An explicit retry then
advances only the newly selected local branch. The suite also sets
**Fast-forward only** in the UI, then checks that a batch updates the linear
checkout without merging a divergent checkout. No external transport is used.
The exact-artifact Ubuntu 24.04 CI job runs this suite on the installed package.

To reproduce just this scenario against a verified archive without installing it:

```sh
pnpm nx run desktop:native-workspace-batch -- --package "$archive"
```

## Focused removal of unopened saved paths

Use `--suite workspace-saved-removal` to verify that Repository overview
can remove only the reviewed paths. The test opens one owned checkout and
parks three unavailable ones, then cancels and repeats a review for two of
them. After a fresh WebView load the third path and the open tab must still
belong to the current workspace, and the removed paths must still belong
to a separate layout. Independent Git reads fingerprint HEAD, refs, index,
config and working files before and after.
The exact-artifact Ubuntu 24.04 CI job also runs this suite.

## Focused relocation of unavailable saved paths

Use `--suite workspace-locate --headless` to select a moved checkout through
the app's native GTK folder picker. Use `--suite workspace-bulk-locate --headless`
to select the first folder, cancel the second picker, and check that the third
path is reported as skipped without showing its picker. After a fresh WebView
load, only the successful relocation
must replace its original saved slot; a separate layout and all checkout
footprints must be unchanged.

The test selects the sole visible folder in the fixture's private home.
Keyboard input is restricted to the exact titled window of the owned app on
the runner's private Xvfb display, using the English GTK3 shortcuts. A key sent
is not proof of a successful selection: the test waits for the exact moved path
to become active and verifies saved membership and Git data independently.
The exact-artifact Ubuntu 24.04 CI job runs both suites on the installed package.

For a focused local native dialog check against a chosen Debian archive:

```sh
pnpm nx run desktop:native-workspace-bulk-locate -- --package "$archive"
```

The target selects one folder and cancels the next chooser. It runs on a
private Xvfb display and does not send input to the live desktop.

Use `--suite workspace-locate-nearby --headless` to check the starting folder
when a checkout was renamed in its original parent. The keyboard selects the
sole row in the chooser's starting folder without navigating; only the exact
renamed checkout in the original saved slot is accepted as success.

For saved display names and Recent Repositories, use
`desktop:native-workspace-locate-metadata` with the archive and
`--expect-package-sha256`, or run `--suite workspace-locate-metadata --headless`
with those same inputs. After the native picker and a full process restart,
the moved checkout must have its previous display name and one recent entry
under its canonical path, with no recent entry or alias at the retired path.
An independent saved layout and the Git data must not change.

The previous archive reproduced a lost display name and two recent entries
for one checkout. The Debian archive built from `1ec5c8e9` (SHA-256
`39df2e91a728dedc3349e6dcead27096698fe9da487f1aeab0243b082b068e51`)
passed the metadata, bulk Locate, and nearby Locate suites on private Xvfb.
The installed app and live display were not used for these checks.

Use `--suite workspace-reopen --headless` to exercise session-local tab
history in two saved layouts with a shared checkout. The other workspace
must not inherit the close action. Reopening in the original workspace
restores the exact former saved position, preserves an unavailable slot,
and does not touch Git data. The exact-artifact Ubuntu 24.04 CI job runs it.

## Focused selection from a blocked discard review

Use `--suite discard-subset --headless` to exercise the native preview and
recovery path with staged and unstaged content, a blocked nested symbolic
link, and unselected root and nested tracked files. Returning to the blocked review must clear the selection
and restore keyboard focus. The selected preview must name only the chosen
root file; confirming restores its staged contents and leaves the other paths
unchanged. Undo must restore the files and effective Git state, including staged
entries, flags, refs, and config. Discard and undo must both preserve staging.
The report retains raw index hashes and diagnostics when they differ; Git can
refresh cache metadata without changing staged entries or flags.

The same suite tests the direct **Select files for discard** entry point
against a real nested tracked edit. Cancel returns focus to **Discard
selected…** and keeps the selection. Confirm discards only the reviewed
path, leaves the adjacent symbolic link and unrelated root files intact,
and saves an exact recovery capture. Undo restores the original state.
The Ubuntu 26.04 local package
`c9ba02638822af2ed4fa8ad88651e53a2dfde519aeb14579ace6aed9b38d119b`
passed all five scenarios both from extracted package bytes and after
installation in an offline, disposable Ubuntu 26.04 container. Evidence is
under `target/local-review/discard-scope-local.Ef5Do5/`; the previous
package reproduced the focus failure in the same test. The release evidence
checker now requires the direct-selection scenario on Ubuntu 24.04 as part
of the portable installed matrix. The Ubuntu 26.04 run is not a substitute
for that matrix check.

The suite also checks both bulk and single-file discard and Undo on a tracked
path with spaces and non-ASCII text. Use `desktop:native-discard-deletion`
to exercise the single-file action on a deleted nested lockfile with an intact
parent directory. Confirm must restore the index version, Undo must reinstate
the deletion, and Redo must restore the file again, without changing staging
or HEAD.
After bulk discard leaves only staged changes, the trash control is disabled
and keyboard focus returns to **Unstaged Files**. The renderer also checks
that completion does not take focus back after the user moves elsewhere.

For [#10](https://github.com/Git-Khronos/Git-Khronos/issues/10), run
`tools/native_acceptance.py --suite discard-hunk --headless --package "$PACKAGE" --expect-package-sha256 "$SHA256"`.
The extracted Debian package from `1d3eac425867bde4d4ed71b7456827ac9308819f`
(SHA-256 `942f5e73a6070e5c84fea1f6c5b9d47807e1c7d272b3849743eb060e8a58230a`)
passed three scenarios on Ubuntu 26.04, Linux x86-64, private Xvfb:
discard one nested hunk, recover its exact original bytes through Recovery
History after a process restart, and refuse a stale patch without creating
another capture. All checks preserved the sibling edit, exact index bytes, and
HEAD. The same archive also passed six `diff-line-selection` and twelve
`stash-selection` scenarios. The archive, source ID, build receipt, and reports are retained in
`target/local-review/nested-hunk-discard-FJD5xd/`. No package was installed.

Use `--suite discard-stale-review --headless` to check the single-file
confirmation against an external edit made after preview. The newer edit
must survive, staging and HEAD must remain unchanged, and the stale
attempt must not save a recovery capture. The installed Ubuntu 24.04 release gate also
requires a subsequent fresh review to succeed and Undo to restore the newer
edit. The suite also opens an unsupported nested symbolic link's discard
action by keyboard. The app must return focus to the file, keep the
refusal visible, and not change the checkout or save a capture.

The extracted package with prepared single-file reviews passed both
stale-review scenarios (`discard-stale-review-1795447846986203281`), all four
subset scenarios (`discard-subset-1795447328250276073`), deletion and Redo
(`discard-deletion-1795447342773632872`), and all 18 smoke scenarios
(`smoke-1795447349865517618`). All four reports use package SHA-256
`29ced81f11cc9fd7dbc12b5f59da684019e0fa68d99eaa7100ed786723e26a9c`.
The same extracted artifact also passed all 25 GitLab fork UI scenarios
(`gitlab-fork-ui-1795447413820771654`).
The two `file-review-scope` scenarios also passed: an external checkout to
the same commit blocked the old review, and a fresh review affected only
the newly selected edit (`file-review-scope-1795447543758088136`).
The artifact passed all 303 scenarios in the full extracted-package suite
(`full-1795447384269485830`). This is not evidence for a system installation
or the hosted release matrix.

The later CTI discard candidate (SHA-256
`0c4ce6e54f1f466e2cedb1179cee22f1c48e2d7d96ef7a70451a427c51e59de0`)
passed the native trash-button check: a nested untracked file was discarded
and restored through Undo without changing the index or HEAD
(`discard-deletion-1795463977822584808`). The same artifact passed
`discard-subset`, `discard-stale-review`, and `smoke` for 27 scenarios
across the four suites, and all 303 scenarios in the full extracted-package
suite (`full-1795464015281898663`). `task install:linux:dry-run` offered to reinstall
only Git Khronos. The separate core test
`discard_large_nested_untracked_batch_and_recover_exact_bytes` verified
discard and byte-for-byte recovery on the four CTI file sizes using
disposable files, not the user's checkout. The Linux source-check workflow
runs that test separately with one test thread because of its larger
memory and disk footprint.
After the package was installed locally, the harness verified the installed
executable and desktop entry against the same installer, then passed both
`discard-deletion` scenarios and all three `discard-stale-review` scenarios
using a private profile and disposable repositories
(`discard-deletion-1795464285217644911` and
`discard-stale-review-1795464292344902396`). This did not test a pinned
shortcut or touch the CTI checkout.
The same installed executable passed all 25 GitLab fork UI scenarios against
the local HTTPS fixture (`gitlab-fork-ui-1795464328757616970`); no hosted
workflow was rerun.
An installed rerun also verified that, after discarding the untracked file,
the trash button was disabled and the staged lockfile still appeared in
**Staged Files** (`discard-deletion-1795464906964818050`).

The later memory-bounded serializer build (SHA-256
`aab390222d460db2e8ad0bd8b12b97475d6e55bd0504495ca85b46b50a8a668c`)
passed 27 extracted-package scenarios across
`discard-deletion-1795465178696734516`, `discard-subset-1795465188698207340`,
`discard-stale-review-1795465201163717588`, and `smoke-1795465209497683565`.
The renderer accessibility and confirmation-keyboard suites also passed
all 85 cases locally. None of these checks installed this package.
The same optimized artifact passed all 303 scenarios in the full extracted
suite (`full-1795465253058034448`, 379.1 seconds locally). Phase timing
identified hosted/workspace reviews, file tools, and history/stashes as the
three longest groups in that run.
For a larger scenario, run `--suite discard-large --headless`. It creates
68,584,155 bytes at the four CTI file sizes in a disposable checkout, uses
the trash button, and verifies every SHA-256 after Undo plus unchanged
staging and HEAD. The same extracted artifact passed
(`discard-large-1795465284799313567`); the scenario phase took 17.3 seconds
on this host, including fixture setup and verification. The installed Ubuntu
24.04 lane requires this scenario from the exact release package.
It also requires the same capture to remain discoverable and recoverable
after a real application restart. That round trip passed on the optimized
package (`discard-large-1795465505997031168`).
The installed CTI fix without the serializer optimization also passed
the scenario on this host (`discard-large-1795465345238569898`, package
`0c4ce6e54f1f466e2cedb1179cee22f1c48e2d7d96ef7a70451a427c51e59de0`).

Use `desktop:native-discard-limit` to check both size-limit paths. A single
nested untracked file just above 64 MiB is refused before confirmation.
A bulk request containing only oversized files opens a read-only review
that lists the blockers and can recheck eligibility. Neither changes the
repository or capture store. The fixture uses sparse disposable files and
a separately staged edit.

```sh
pnpm nx run desktop:native-discard-limit --output-style=stream -- --package "$archive"
```

Use `desktop:native-discard-stale-review` with the same archive argument
to check that an intervening file edit invalidates an old preview.

For a mixed request containing otherwise eligible changes, the review
labels each known oversized path and leaves confirmation disabled. The
previous local package did not show those labels. Its replacement,
`8ac462f068de8c18caf78a9b82e7622840fdcb6d080bcd96ab1f71ffda68cbab`,
passed the extracted-package test and all four `discard-limit` scenarios
after installation in a disposable Ubuntu 26.04 container. It also passed
the 21 working-tree recap and 21 unconfigured updater scenarios there.
See `target/local-review/oversized-discard-local.ZD83AT/`. This local
package is not publisher-configured or qualified across the portable
release matrix. The Ubuntu 24.04 installed release gate now requires the
mixed-request scenario in addition to the size-specific refusals.
The portable Ubuntu 22.04-built test-key package
`fe1936f835d964d0b536c2635f1e8199e2369ff0b2443712007042d4bd6d6aad`
passed that exact four-scenario requirement after offline installation on
Ubuntu 24.04; see the focused installed receipt in
`target/local-review/jammy-oversized-discard.A9HBeW/noble-focused-discard/owned/run/`.
The same archive also passed all three installed offline consent checks on
Ubuntu 22.04. The build includes the renderer's rejected-status retry
backoff, but the offline scenario tests manual dispatch and persisted
consent, not transport rejection of status reads. The frozen source and
`snapshot-delta.tsv` show that the newer native commit-rewrite changes
were not part of this archive.

The local package with SHA-256
`f3b3e64986719905e0a426a5be7ee6767cc8dba7e07739e151066c3c9e561ce9`
passed 25 extracted-package scenarios before the bulk limit check was added, across
`discard-limit-1795468324506668628`, `discard-large-1795468333599054722`,
`discard-deletion-1795468366319035074`, `file-menu-copy-1795468377025272393`,
and `smoke-1795468386105488791`. The installation dry run planned to
upgrade only `git-khronos`; it did not install the package.
The same extracted package also passed the 25-scenario GitLab fork UI
suite (`gitlab-fork-ui-1795468517175157824`) and the 45-scenario GitLab
suite with loopback SSH (`gitlab-1795468539013648712`). The latter used a
privately extracted OpenSSH server and its required libraries.
Two later regression checks intentionally failed against that older
artifact: bulk oversized discard returned the generic nested-path
refusal (`discard-limit-1795469566014293064`), and Ctrl+Z in the file
filter triggered repository Undo (`discard-deletion-1795469510502202395`).
The newer source fixes both; qualification requires passing results
against a rebuilt package.

The rebuilt local Debian package (SHA-256
`ebc8d411c0c47fbbba2e4b376ad70184f367f3363b4402ffe53f81e3267369d6`)
passed both size-limit checks (`discard-limit-1795471667565125435`),
both CTI-sized recovery checks (`discard-large-1795471678184736059`),
all three deletion and keyboard checks
(`discard-deletion-1795471801212335714`), and 18 smoke cases
(`smoke-1795471814268437036`). The keyboard check uses a real
Ctrl+Z event and confirms the app does not consume it or mutate Git; the
Chromium test separately verifies the actual text Undo and Redo behavior.
This is extracted-package evidence on Ubuntu 26.04/WSL2, not the
system-installed Ubuntu 24.04 release lane. The install dry run planned
to update only `git-khronos`.
The same rebuilt package also passed 25 GitLab fork UI cases
(`gitlab-fork-ui-1795471870447396710`) and 45 GitLab cases
with loopback SSH (`gitlab-1795471935569381305`).
All 303 scenarios in the full extracted-package suite also passed
(`full-1795472032151361835`).
The same exact local package was installed in a disposable, network-isolated
Ubuntu 24.04 container and passed seven installed checks across
`discard-limit`, `discard-deletion`, and `discard-large`
(`test-results/native-noble-local.N21Mlk/`). APT's dependency check passed,
and the harness verified the installed executable and desktop entry against
the package before launch. This qualifies those local compatibility
scenarios only: this package declares glibc 2.39, so it is not the Jammy
release artifact required for the GitHub Actions matrix.

A separate unsigned local candidate built in Ubuntu 22.04
(`target/local-review/jammy-discard-candidate.fP5Brj/`) passed the glibc
2.35 ABI gate. The unchanged package SHA-256
`f7bf6a773f4901f9ae01818a94cbf037e86eebf0b7b3a5a5232b795d71b580bb`
passed 70 installed checks each in disposable Ubuntu 22.04 and 24.04
containers. The `installed-jammy/` and `installed-noble/` directories
retain the exact-package receipts for `smoke`, `discard-limit`,
`discard-deletion`, `discard-large`, and `gitlab`. This is partial
local release evidence, not a signed updater build or a completed
GitHub Actions release matrix.
On Ubuntu 24.04, another 89 scenarios passed across 24 review suites.
The original tracked-file-search suite failed at a WebDriver click on an
unscrolled File History action; after changing the harness to scroll and
wait for the real hit target, all five cases passed on the same installed
package. The original and focused rerun reports remain in
`installed-noble-reviews/` and `installed-noble-tracked-retest/`.
The unchanged Jammy-built package also passed 63 installed cases on
Ubuntu 26.04, 69 on Debian 12, and 63 on Debian 13. Each platform ran
GitLab with loopback SSH; Ubuntu 26.04 and Debian 13 also ran smoke,
while Debian 12 ran the incoming-link suite. See `installed-ubuntu26/`,
`installed-debian12/`, and `installed-debian13/`.
Debian 12 also passed the required incoming-link variant with deliberately
inherited Git context (`installed-debian12-inherited/`); an ordinary
incoming-link run does not satisfy that requirement. Jammy passed 58
additional watcher and Git LFS tests with the pinned Git LFS 3.7.1 binary
(`installed-jammy-extended/`).
The first full Jammy environment run stopped after 274 cases at a worktree
repair dialog. The focused setup suite passed all 63 cases, and a separate
full rerun of the same installed package passed all 305 cases with
inherited Git context (`installed-jammy-environment-retest/`). The captured
`local-release-progress.json` still accepts only 41 of 42 release checks:
the successful unsigned run lacks the required publisher-trusted startup
scenario. No signing or release publication was performed.

## Copying a path from a file menu

Use `--suite file-menu-copy --headless` to exercise the actual clipboard
write from working-tree and commit menus. The fixture uses spaces, brackets,
and accented characters and checks that copying leaves HEAD, the index,
and the working files unchanged. Renderer tests check the exact clipboard
argument, keyboard focus, clipboard refusal, and out-of-order feedback.
The suite defaults to a centered 2122 × 1414 startup viewport on a
2496 × 1664 Xvfb display, then verifies an actual clipboard copy from a
trusted right click at automatic 130% zoom. The installed release gate
requires this evidence without running another suite or rebuilding the
package. For unzoomed diagnosis pass `--headless-display-size 1920x1080
--expect-startup-size 1632x918`; such a run does not qualify the wide layout.
The extracted Debian build at SHA-256
`5e2e65a808668dd9ed4e4b7c7f75463d742a7d00cc49770f603adf170c90530d`
passed both file-menu clipboard scenarios
(`file-menu-copy-1795466241819729205`), both large-discard scenarios
(`discard-large-1795466248211180086`), and all 18 smoke scenarios
(`smoke-1795466269745656101`). Ubuntu 24.04 installed acceptance requires
both clipboard scenarios for the exact release package.

The broad run on this artifact exposed a timing failure: it queried
**Branch workflows** before the deferred workspace menu made that control
visible (`full-1795466327922033574`). The harness now waits for a visible,
enabled hit target and sends one click. The focused suites passed on the
same package (`branch-workflow-ui-1795466565210836978` and
`branch-workflow-recovery-1795466585928724293`); these do not replace the
original failed broad result. A new full run on the unchanged artifact
passed all 303 scenarios (`full-1795466627874107572`).

The subsequent discard completion-focus build, SHA-256
`a4ed4091c042debe5abcb0a05229fca981bfe53bec464802a388a1a060426233`,
passed 25 focused scenarios in `discard-deletion-1795467030431781591`,
`discard-stale-review-1795467041141688375`, `file-menu-copy-1795467050868963175`,
and `smoke-1795467061919563665`. The deletion suite checks that focus returns
to the Unstaged Files heading when the trash button becomes disabled.
The same package passed all 303 scenarios in the full extracted run
(`full-1795467124615800292`, 349.3 seconds). The harness also uses the
readiness-aware single click for **Repository overview** and **Reviews and
checks**, which are deferred in the same workspace menu.

## Focused initialization of one submodule

Use `--suite submodule-initialize --headless` with an owned local Git fixture.
Opening an uninitialized checkout must focus Cancel in the selected path's
review without initializing anything. Dismissing the review preserves the
parent and returns focus to the row. Confirming explicitly must initialize
only the selected path and its nested checkout, leaving a second top-level
submodule uninitialized. Git independently checks the recorded commits,
parent staging and refs, and the expected scope of local config changes.
The exact-artifact Ubuntu 24.04 CI job runs this suite.

Use `--suite submodule-update --headless` to exercise the separate remote
update review with two local checkouts and an owned upstream. Opening or
cancelling must not fetch. The test introduces a tracked edit after review
and checks the remote-tracking ref is still unchanged after the native
refusal. Confirming a clean selected checkout must move only that checkout,
even when its sibling is dirty, without staging the parent gitlink.
The exact-artifact Ubuntu 24.04 CI job also runs this suite.

## Focused stash selection scope

Use `--suite stash-selection --headless` to check a selected staged-only stash
with three owned files. A mixed-eligibility native request must fail before
creating a stash or changing staged entries or files. The UI then selects all
eligible files, switches to staged-only, and confirms. Independent Git reads
check that only the staged file was saved and that the unstaged and untracked
neighbours stayed unchanged.
The same suite exercises **Stash Hunk** through trusted inputs. It cancels
once with Escape, then confirms the second hunk of a nested two-hunk file and checks
the stored Git tree, remaining hunk, untouched sibling files, index entries,
and unchanged HEAD.
It also copies the support summary to the private session clipboard and
verifies that repository paths and filenames are excluded. If WebKit refuses
the pointer copy and the app offers manual copy, verify the full read-only
selection, copy with Ctrl+C and check an exact paste. Replace the clipboard
with a verified one-character prefix before activating Copy by keyboard.
Automatic success and an exact paste are still mandatory; do not retry an
unknown outcome or count a previous clipboard value as success.
The exact-artifact Ubuntu 24.04 CI job also runs this suite.

## Focused patch export

Use `--suite patch-export --headless` to check the reviewed export paths
against two owned tracked files. The empty scope must not offer a save.
Restoring one selected file outside the app must leave that path visible
as unavailable and block export until it is explicitly removed. The
native command must also refuse the mixed selection without creating a
file. Once the selection is repaired, the test opens and cancels the real
GTK save picker, then verifies the native export independently with
`git apply --numstat`.
The same suite checks directory extraction with real WebKitGTK input on
supported Git: the review must show the exact source commit before creating
only the reviewed branch, leaving checkout, staged entries and dirty file
contents intact. On Git older than 2.56.1 it verifies the compatibility refusal.
The exact-artifact Ubuntu 24.04 CI job also runs this suite.

## Focused GitHub catalogue clone

Run `--suite hosted-clone --headless` with the exact Debian package and
SHA-256. A private GitHub metadata fixture and a local Git transport exercise
selection, review and clone without contacting GitHub. The suite checks that
the selected directories are present, an excluded blob remains missing, and
a remote refusing the partial clone leaves the new repository without checkout.

## Reviewed local branch from a GitHub issue

The extracted Debian package from `0e3005a6` plus the retained tested overlay
(SHA-256 `2638f5a958726acda0a7a7be7dbccde6ee1f012eb83511560b4e26787902e801`) passed `issue-branch`
in packaged WebKitGTK on private Xvfb. The owned GitHub CLI fixture supplied
the issue. The app displayed its exact URL and reviewed an edited branch name
and a non-current local base. No ref changed before confirmation. Real Git
then created exactly one ref at that base without changing HEAD, the index,
configuration or dirty working file. The provider received only the issue-list
read. Core tests cover duplicate names, detached checkouts, stale tips,
changed remote and a different checkout with the same HEAD commit. The
create-only transaction and stale-base refusal were separately checked with
Git 2.39.5 in a disposable Debian container.

Both Chromium and browser WebKit passed 27 hosting cases. The
workspace startup asset budget passed at 1,399,782 bytes (limit 1,400,000);
this was not a startup timing measurement.
The source overlay, archive, receipt and read-only provider evidence are
retained under `target/local-review/issue-branch-69-bYnMNi/`.

## Clone batch from a hosted catalogue

The extracted Debian package from `1a9be060` plus the retained tested overlay
(SHA-256 `cb030172b454960bdee48a378f56cd7612bb634088c422426b0834d3738b7ac2`) passed two
`catalogue-clone-batch` scenarios in packaged WebKitGTK on private Xvfb.
Both providers listed two repositories with the same basename. The queue
offered distinct destinations, made no directory during review, and used
repository-scoped native reviews and real Git for cloning. An existing
checkout installed after the GitHub review retained its refs, index, config
and working bytes while the other reviewed item cloned successfully. Both
GitLab projects cloned to distinct directories. The original active
repository and source checkouts stayed unchanged. Provider API traffic was
limited to owned read fixtures.

Chromium passed all 36 catalogue/clone cases. A broad WebKit run passed 35
cases and a final focused WebKit run passed the three batch cases, including
stop-after-current and retiring an old GitLab account's queue. The targeted
clone-core check passed 31 cases; the pre-existing opt-in Git LFS test was
ignored. Renderer startup assets totaled 1,399,712 bytes (limit 1,400,000);
this was not a startup timing measurement.

Build receipt, source overlay, archive and provider logs are retained under
`target/local-review/hosted-catalogue-bulk-68-8ljtuq/`. The stronger existing-checkout test used the
same archive and a separately retained harness-only patch.

## Reviewed GitLab fork remote attachment

The extracted Debian package from `80ed9aff` plus the retained tested overlay
(SHA-256 `5596a1f3af98808867694cc088889e8bc61640c8602230877b1ccf830bd6177e`) passed three
`gitlab-fork-remote` scenarios in packaged WebKitGTK on private Xvfb.
Using an owned TLS GitLab fixture, the app proved direct upstream ancestry
and personal ownership with a read-only account, showed different HTTPS fetch
and SSH push addresses, and added a local remote. It refused to write after
the provider changed a reviewed URL, then updated only the selected remote
after a new review. The previous upstream, custom fetch refspec, branch
configuration, refs, index and working files were preserved. The provider
saw only GET requests, with no Git fetch or push. Git core fixtures separately
cover group Owner permissions, revocation, provider drift, config drift and
an external Git config lock.

The same archive passed four GitHub fork-remote scenarios and one scenario
each for GitHub pull-request templates and filters. Chromium passed 69
renderer cases and browser WebKit passed 17. The final build kept five
hosting-only IPC wrappers out of the startup module, using the same generated
Rust signatures and safe transport; the workspace startup asset total was
1,399,700 bytes (limit 1,400,000), down from 1,400,083 in the rejected
unsplit candidate. This is a byte count, not a startup timing measurement.
An initial native invocation that selected the preceding archive from the
wrong Cargo target directory was rejected. The matching build receipt,
source overlay, checksums and exact package evidence are retained under
`target/local-review/gitlab-fork-remote-67-jy6RiO/`.

## Paged GitHub pull-request filters

The extracted Debian package from `f72363b5` plus the retained tested overlay
(SHA-256 `912dd226d7ac7d9902016d2e211871524027527eb00f81aa9d3c6e06bd6062f9`) passed `hosted-pull-filters` in
packaged WebKitGTK on private Xvfb. The owned GitHub CLI fixture verified that
combined text, author, source-branch exclusion, destination-branch inclusion,
and closed-state filters kept an exact match on page two after an empty
filtered page one. Excluding a complete branch name did not hide a different
branch sharing that prefix. An account ID change under the same login refused
pagination before any pull-request records were requested. The provider
received only scoped reads, no filter text or write; the local checkout
footprint was unchanged.

The four focused Rust cases were also exercised in the 61-test hosted core
run. Chromium passed 52 cases and browser WebKit passed 25, including
cancellation when a draft filter changes and returns to its former value.
Filtered navigation reads live provider pages; it does not promise a frozen
list when GitHub records change between requests.

Source overlay, build receipt, archive, checksum and provider-request logs
are retained under `target/local-review/pr-filters-66-HvADxR/`. The workspace startup
asset budget passed at 1,399,836 bytes (limit 1,400,000); this was not WSLg
startup qualification.

## GitHub pull-request templates in creation review

The extracted Debian package from `a7cbd07c` plus the retained tested overlay
(SHA-256 `5437a0dcac4c958c55b67ee4660d1b9ee40fbc1af7a7520fb2e3eda87e51bfba`) passed `hosted-pull-templates` on
private Xvfb with packaged WebKitGTK. The private GitHub CLI fixture verified
that a draft from a fork and targeting a non-default base still discovers its
template in the destination repository at the published default-branch
commit. The picker previewed literal HTML-looking text, appended it only on an
explicit action, preserved the existing draft, and produced exactly one
owned-fixture submission with the exact reviewed body. No live GitHub write
was attempted, and the local checkout footprint stayed unchanged.

The first package run used the wrong custom-element tag in a test selector.
The passing rerun used the same archive with only the harness corrected.
Package, source overlay, checksum, receipt and provider-request logs are
retained under `target/local-review/pr-templates-65-LnzXWa/`. The workspace startup
asset budget passed at 1,399,780 bytes (limit 1,400,000); this was not WSLg
startup qualification.

## Focused GitHub inline comments

Run `--suite hosted-inline-comments --headless` with the package and its
expected SHA-256. The private fixture CLI handles all GitHub requests. The
inspection also returns a check run and a combined status for the previous
commit in separate trials while the PR head stays fixed. Only the affected
section may disappear, with a warning and no stale conclusion or summary.
This does not qualify a live GitHub rerun.
The suite exercises the real disclosure and load controls, verifies no comment
request before explicit loading, and checks plain-text content and the
distinction between current and historical line positions. It also exercises
the reply form with trusted input, refuses a changed parent without a POST,
and verifies one exact reply to the reviewed parent. It then publishes a
whole-file comment from the second changed-files page without a line target,
then selects added and removed lines at the same line number by keyboard
and verifies the exact right-side and left-side anchors separately. It also
selects a consecutive added-line range and checks both endpoints and sides.
The same trusted-input flow verifies that a replacement is posted as one
suggestion with the exact code, indentation and range. For an incoming
suggestion, it reviews the exact original bytes, refuses a provider edit
after review, and applies the unchanged suggestion to one real working file
without changing HEAD or the index or writing to GitHub.
Finally, the conversation disclosure makes no GraphQL request until loaded
explicitly. The fixture checks the pinned credential, bounded query and cursor,
and the app shows an open conversation and a resolved, outdated conversation
without presenting its old line as current.
The test then previews reopening that conversation, checks no mutation is
sent if GitHub revokes permission, and verifies that a fresh preview sends
one mutation for the exact provider thread identifier.
The hosted submissions themselves do not change local Git state.

## Focused tracked-file search

Run the focused extracted-package profile:

```sh
pnpm nx run desktop:native-tracked-file-search -- \
  --package "$PACKAGE" --expect-package-sha256 "$PACKAGE_SHA256"
```

The owned repository is in a real merge conflict. The index has three
stages for one path and an ordinary tracked neighbour. A two-path search
must return both exactly once without reporting truncation. A mixed-case
accented query also checks that literal brackets and the original tracked
filename are preserved. The installed palette must show one
history and one blame action for each tracked path, exclude the untracked
file, and leave the merge, index entries, references and files unchanged.
The exact-artifact Ubuntu 24.04 CI job and local release checklist require
both scenarios.

## Check startup maximization and windowed fallback

The app starts maximized, not fullscreen, on Windows, macOS, and Linux.
On a desktop with a window manager, verify that the first window fills the
usable display area without covering the taskbar, panel, or Dock. Restore
should return it to a normal decorated window. Activating an existing
window must not maximize it again.

To verify an exact package on the harness's private 1920 × 1080 Xvfb display,
append `--expect-startup-size 1632x918` to a focused native run such as the
one above. This display has no window manager to honor maximization, so
the probe checks that the visible, unresized fallback webview is centered
on the private Xvfb display, using CSS pixels, before any scenario opens
repositories or changes window geometry. The JSON receipt records the
viewport size and origin, display size, and device pixel ratio,
including on a mismatch. To exercise another private display, set both
values explicitly, for example `--headless-display-size 1600x2000
--expect-startup-size 1360x1700` for portrait. Native title-bar pixels are
not part of the viewport check. At 2496 × 1664, use
`--headless-display-size 2496x1664 --expect-startup-size 2122x1414` to
check initial placement before the workspace applies its automatic zoom.
The file-menu copy suite also exercises a trusted right click after zoom:
the X screen origin stays fixed while the client-pixel offset scales.
The exact-artifact Ubuntu 24.04 file-review lane uses this portrait setting
for the installed tracked-file search suite without adding another build or
running the suite twice.

The private Xvfb viewport check does not exercise real desktop maximization
or WSLg. On WSLg, verify the frame against the Windows monitor work area.
After Restore, normal-window placement remains under the compositor's
control.

## Compact high-zoom diff toolbar diagnosis

The pinned Debian build from `1ec5c8e9` (SHA-256
`39df2e91a728dedc3349e6dcead27096698fe9da487f1aeab0243b082b068e51`)
reproduced a toolbar overlap on private Xvfb at 200% zoom. The web viewport
measured 544 × 340 CSS pixels. Trusted keyboard input selected Split, but
the center of the Split control hit a File view tab instead of Split.
The commit inspector still opened the expected long-named file, and the
graph gave the current branch and tag distinct icons and accessible names.

A diagnostic override moved only the layout controls to a separate grid row.
Computed grid placement confirmed row 3, and hit-testing hit all three
layout buttons. The override was not shipped. A separate baseline run at
the same zoom reached the discard confirmation by keyboard. Its confirm
button was within the viewport and unobstructed; Escape canceled without
changing the checkout.

The viewport-only fallback fixed the 544-pixel viewport, but did not fix an
816-pixel viewport with a 515-pixel docked diff pane. The verified change
uses the measured pane width. Extracted Debian archive SHA-256
`c502b9688b5d84a8ba1ecd298e52026b0f98e20c2764ea40b04fcf4430fbbf96`
passed on 1280 × 800 and 1920 × 1080 private displays at 100% and 200%.
It preserved side-by-side comparison at 1027 CSS pixels, stacked the
before and after views in narrower panes, and passed real pointer delivery
to the previously covered layout controls. With the diff still open,
returning to 100% on the wide display restored the side-by-side view.
Neither the discard review nor keyboard cancellation changed the fixture.

```sh
python3 tools/native_acceptance.py --suite compact-high-zoom --headless \
  --headless-display-size 1920x1080 --package "$PACKAGE" --expect-package-sha256 "$SHA256"
```

Repeat with `1280x800` to cover the smaller display. Neither check is a
physical-monitor test or a WSLg compositor qualification.

## Focused diff line selection

Use `--suite diff-line-selection --headless --installed --package "$PACKAGE"`
in a disposable environment with the exact package already installed.
The packaged viewer must stage the intended later replacement without
staging text that resembles a patch header. It must also keep both sides
of a replacement selected when neither line has a trailing newline.
The suite checks exact index blob IDs and working bytes through native
unstage, discard, recovery, and refusal of a selection that would join
final lines. It also checks discard and recovery when Git omits the space
prefix on blank context lines. Full and inherited-environment acceptance
run the same checks.
The focused reproduction does not replace the release matrix.

## Focused commit rewrite review

Use `--suite commit-rewrite --headless --installed --package "$PACKAGE"`
in a disposable environment with the exact package already installed.
Both native edit commands must reject a review for another branch at the
same HEAD. A subsequent edit through the installed commit inspector must
rewrite only the checked-out branch, select the replacement commit, and
preserve the other branch, commit trees, index, config and working bytes.
Both scenarios are required by the Ubuntu 24.04 workflow and exact-package
release checklist.

## Focused file review scope

Use `--suite file-review-scope --headless --installed --package "$PACKAGE"`
with the exact package installed in a disposable environment. An external
switch to another branch at the same commit must disable an open discard
confirmation without touching files, the index or recovery captures. A new
review must still discard the intended edit and create one recovery capture.
Both scenarios are required by the Ubuntu 24.04 workflow and exact-package
release checklist.

## Focused hosted fork attachment

To isolate the hosted fork attachment journey from the long environment run,
use `--suite hosted-fork-remote`. It uses a local provider fixture, verifies
the separate review and confirmation, and checks that attachment did not
create a remote fork or alter the checkout.

## Focused feature rebase review

Use `--suite merge-rebase-review` to exercise the separate **Rebase
preserving merges** workflow from a local branch menu. The owned fixture
checks the native review against Git's exact source, destination, common
base, and both merge parents. Cancel must leave the checkout and all refs
unchanged. The suite also advances the destination externally to verify that
stale execution is refused before writing, then executes a fresh review and
checks both rebased parents, the untouched side refs, and the recovery tip.
The suite holds the real Git replay while checking that an unrelated native
status request still completes. The Ubuntu 24.04 installed-package release
check requires all five results, including dismissing a held preview.
The first three passed in an offline Ubuntu 24.04 container after APT installed
the existing portable test-key package
`5c978e6f5014e9512d98456e9a3308dad2c6bbb4c1c3c48f9095d9781b336c2d`;
`target/local-review/noble-merge-rebase.92oRAt3V/verified.json` binds the
focused result to those exact package bytes. This does not qualify a
production signing key or a newer package.
All four passed against the newer local Debian package
`ba4fd6793348f8b0a07eb07db406934a5927965ed1527dcd76b0fabcaca04bb1`
in extracted-package mode
(`test-results/native/merge-rebase-review-1795515659672489098/report.json`).
The held Git replay blocked the status request on the older package,
confirming that the new runtime check detects the freeze.
The same newer archive also passed the four rebase checks, 21 working-tree
recap checks, and three stale-discard checks after APT installed it in an
offline Ubuntu 24.04 container. Exact-archive focused verification:
`target/local-review/noble-background-rebase.6yopYQng/verified.json`.
The newer archive
`0a368f487e52ad89da22c4ed0cd5a30deb073cdff2dae7fbe13574f218d91462`
also passed all five extracted-package scenarios, including Escape during a
held native preview and the absence of any late review dialog or Git writes
(`test-results/native/merge-rebase-review-1795517018086063786/report.json`).
The exact same archive passed both installed comparison scenarios and all
five installed rebase scenarios in offline Ubuntu 24.04. See
`target/local-review/noble-rebase-dismissal.QLkEeyIC/verified.json`.

The later Ubuntu 22.04-built test-key candidate
`dafbf25852bc115d449ccadaf5d8b84df8e660d2810a6ada24cb742271988b5f`
passed all 44 required installed checks across the five Linux userspaces.
The Jammy environment retry passed 316 scenarios with the guarded fork
navigation; the Noble GitLab retry passed 45. Both original failed reports
remain in `target/local-review/jammy-current-reviews.JzKGNW9M/`.
Its `test-publisher-verified.json` binds the passing matrix to this package,
build receipt, and fixture key. The separate `offline-consent/` report
records three passing manual and automatic update consent scenarios, not
an actual signed upgrade.

Use `--suite feature-rebase` to verify that Branch workflows opens a
separate rebase review against the configured development branch. The
fixture uses a non-default development branch and enables Git's
`rebase.updateRefs` in the owned checkout. The review and Cancel must
leave Git state unchanged. Confirming must replay the checked-out feature
onto the expected commit without moving production, development or an
unrelated local branch pointing into the old replay range. A fresh Finish
review must refer to the rebased tip.
The exact-artifact Ubuntu 24.04 CI job also runs this suite.

## Renderer acceptance in GitHub Actions

The renderer suite uses Chromium with an isolated development server and mocked
IPC where applicable. It tests UI behavior, focus, and lifecycle decisions. It
does not replace the separate packaged WebKitGTK or installed Linux checks.
For a quick local check, pass a spec or Playwright filter through Task:

```sh
task test:e2e -- e2e/renderer/keyboard-shortcuts.spec.ts --workers=1
```

For a focused cross-browser check, install Playwright WebKit with
`pnpm exec playwright install webkit` if needed. Use a test environment
with the browser's required system libraries, then opt in explicitly:

```sh
GIT_KHRONOS_RENDERER_WEBKIT=1 pnpm nx run desktop:e2e -- \
  --project=webkit e2e/renderer/history-search.spec.ts -g 'blame jump'
```

This adds a local browser project; it does not change the default Chromium
shards or test the packaged app's system WebKitGTK and native bridge.

Desktop CI runs six Playwright shards on independent Ubuntu 24.04 runners,
with two browser workers per shard and no retries. A manual run can select
`renderer-workers=1` for diagnosis without changing the test list or gate.
The manual **Renderer benchmark** workflow uses the same launcher, case
selection, browser and timing reports, without rebuilding a package. It
supports four, six, or eight runners and one, two, or four workers per runner.
Its result is not a full Desktop CI or release qualification.
The [two-worker repeat](https://github.com/Git-Khronos/Git-Khronos/actions/runs/46516681140)
passed on the same commit as the [one-worker baseline](https://github.com/Git-Khronos/Git-Khronos/actions/runs/46512372191),
cutting the slowest of the previous four renderer steps from 18:58 to 10:49.
The [first six-shard run](https://github.com/Git-Khronos/Git-Khronos/actions/runs/46523403434)
passed all 3,024 identical case IDs and further reduced the slowest renderer
step to 7:57. That run's Jammy package job failed on an unrelated upstream HTTP
503; it is renderer evidence, not a green qualification or full CI timing.
Each shard logs its worker and logical CPU counts.
In a sequential local Chromium run, the same 24 menu tests passed in 42.6 s
with one worker and 35.8 s with two. This was a focused sample, with the
single-worker run first and a native package build active in the background.
It does not establish a full-suite or hosted speedup.

A later sequential CI-mode sample at `11a5aa5` used the same 82 Chromium
cases for update controls, conflict lifecycle/safety, and status
pagination. All 82 passed with either worker count. End-to-end time
dropped from 95.5 s to 72.5 s (24%) with two workers, while combined user
and system CPU time rose from 55.8 s to 69.0 s and the median individual
case took 34% longer. Parallel execution helped elapsed time on this host
but added contention. This is another local sample, not justification to
change the hosted default without a comparable hosted repeat. A reverse-order sample at
`5e17082` ran two workers first and one second: the matching 82 cases again
all passed, in 64.9 s versus 100.3 s (35% less elapsed time). On this
development host, two workers are a reasonable default for similar local
renderer retests (`pnpm test:changed --run --workers 2`); do not extrapolate
the result to all suites or the hosted runners.
Failure in one shard does not
cancel the other shards; each failed shard uploads any available report, traces,
and screenshots under `renderer-failure-<run>-attempt-<attempt>-shard-<shard>`.
The hosted Chromium setup uses Playwright's locked system dependency list
with only the signed Ubuntu archive enabled for that APT invocation. It
then downloads Chromium's headless shell as the runner user. Headed local
debugging still requires the regular Chromium install.
The existing **Checks and renderer acceptance** status passes only after the
Linux production renderer build, TypeScript/Rust/harness checks, and all
renderer shards succeed. The production build runs before the Rust tests
and retains its initial-asset report when available, including a recorded
budget failure. Packaged
native and exact-installer acceptance continue in their separate jobs.

Keep round-robin sharding for now. All four Chromium shards in
[run 46047378531](https://github.com/Git-Khronos/Git-Khronos/actions/runs/46047378531)
passed, covering 2,912 cases. Using their per-spec timings,
`tools/compare-renderer-shard-load.mjs` estimated only a 3-second reduction
(0.33%) in the longest shard's summed case durations from weighting the
assignment. Actual job durations ranged from 14:22 to 19:10. The browser
test step alone ranged from 13:19 to 18:22, whereas Chromium provisioning
took 19–35 seconds. The estimate does not explain the test-step gap;
measure per-case duration and runner variance before changing the assignment.

Comparing green runs 46058006158 and 46067064552 by exact case identity,
all 2,914 baseline cases were still present (two cases were added). In the
repeat's slowest shard, the same 729 cases took 1,047 s versus 772 s in the
baseline. The median case took 36% longer, and the 90th-percentile ratio was
1.50. Meanwhile the repeat's third shard took 2% less aggregate case time
than those same cases in the baseline. This points to a broad slowdown in
that shard, not just a few disproportionately expensive tests; it does not
identify the cause. Rebalancing by test titles alone would not address it.

The comparison of [run 46144003368](https://github.com/Git-Khronos/Git-Khronos/actions/runs/46144003368)
and [run 46144497167](https://github.com/Git-Khronos/Git-Khronos/actions/runs/46144497167)
shows the slow shard changing even with identical assignments. Of 2,199
matching cases with complete timings, shard 1's median case was 38% slower
in the second run, while shard 4's was 27% faster. Shard 2's earlier timing
sidecar was unavailable because its renderer step failed on renamed
Abort Merge selectors. The successful run's four browser steps ranged
from 773 to 1,116 seconds despite having exactly 733 cases each. This
comparison supports keeping the assignment for now and measuring runner
conditions before tuning the weights.

For two clean runs of the same Chromium test set, download and unpack the
successful `renderer-progress-<run>-attempt-<attempt>-shard-<shard>`
artifacts into separate directories. Compare **only** their timing sidecars,
in shard order:

```sh
node tools/compare-renderer-case-timings.mjs baseline/*/*.timings.json -- repeat/*/*.timings.json
```

This requires the newer per-case timing sidecars. By default it refuses
different test sets. For diagnosis across test additions or removals,
prefix the report paths with `--shared-only`; the output counts IDs
excluded from each run. Duplicate IDs are always rejected.
A ratio above 1 means the same tests ran slower in the
repeat. Check several runs before attributing a difference to the runner or
to scheduling. Case durations exclude job setup and artifact upload.
The shard step also logs wall, user CPU and system CPU time for the Nx
browser command, plus cgroup CPU allocation when available. Use them
alongside the case timings to distinguish work performed from time spent
waiting. The timing wrapper preserves the command's pass/fail outcome.

Reproduce one shard on a machine with the lockfile dependencies and Chromium
installed:

```sh
CI=true NX_DAEMON=false NX_ISOLATE_PLUGINS=false NODE_OPTIONS=--max-old-space-size=2048 \
  GIT_KHRONOS_RENDERER_OUTPUT_DIR=test-results/renderer/shard-2 \
  GIT_KHRONOS_RENDERER_REPORT_DIR=test-results/renderer-report/shard-2 \
  pnpm nx run desktop:e2e --output-style=static --skipNxCache -- \
    --shard=2/4 --workers=1 --retries=0
```

Use a different `PLAYWRIGHT_PORT` and output/report directory for each
simultaneous local run. The Playwright-managed server builds once without
file watching. By default, local runs also require a fresh server rather than
silently testing anything already listening on the selected port. Set
`PLAYWRIGHT_REUSE_SERVER=1` only when you intentionally want to reuse the
known application server at the selected port; `CI=true` always requires a
fresh server.
Use the Node version pinned in `.nvmrc` (`nvm use`) when reproducing CI.
One local run on Node 26.13.1 hit a V8 abort in the Angular server
(`Lazy deopt after a fast API call with return value is unsupported`).
If the server exits mid-run and subsequent tests report connection refused,
preserve the log and rerun with the pinned version in a separate results
directory. Those connection errors do not establish renderer regressions.

Local renderer checkpoint on Node 24.21.0: the full run in
`test-results/renderer-current.5cLzs7/` finished with 2,771 passes and one
failure. The failure expected regular nested files to be blocked by the
browser discard preview. The corrected test now distinguishes eligible
regular nested files from blocked type changes; the entire file-operation
spec passed (22 tests, `test-results/renderer-file-lifecycle.TZLlAH/`).
The 10 keyboard tests, including changes made after the full run started,
passed separately (`test-results/renderer-recovery-shortcuts.AxpOA4/`).
These runs do not convert the original full result into a pass.

The next full run (`target/validation-runs/renderer-final-1795472569259974852/`)
reported 2,768 passes, five failures and one timeout. It included the
corrected discard preview and keyboard cases. The deferred-menu harness
now drains outstanding routes before teardown; all 28 focused cases passed.
The graph resize fixture now tests flexible and narrow messages separately.
Both variants and the three other affected workspace tests passed three
focused repetitions; the hover case then passed five repetitions with a
controlled clock. The full run overlapped packaged WebKit and Rust work
and the host exhausted swap; prefer running broad suites separately on
this host. No clean full run of these later test changes is claimed.

Local Ubuntu 26.04/WSL2 checkpoint: Debian 0.1.6 amd64, SHA-256
`781eb9bd918dfbf04d5bcb63a1d14de9e5d3a4213675c4a97787917db443c9a2`,
passed package verification and these extracted-package suites:
`smoke` (18 scenarios), `file-history` (16), `gitlab-fork-ui` (25), and
`full` (303).
Their reports are under `test-results/native/` in
`smoke-1795430092845542225`, `file-history-1795430228515747593`, and
`gitlab-fork-ui-1795430417354700883`, and `full-1795430521066694405`,
respectively. The scenario totals overlap. On the same host, the installed
`/usr/bin/git-khronos` also passed all 18 smoke scenarios after the harness
verified the executable and desktop entry against the package
(`test-results/native/smoke-1795438509183321885/report.json`). The same
installed artifact passed all 10 working-tree recap scenarios
(`test-results/native/working-tree-recaps-1795438578236021055/report.json`).
Installed File History also passed all 17 scenarios, including WebKit's
successful clipboard write for a deleted path without a HEAD, index, or
working-file change
(`test-results/native/file-history-1795439218694712576/report.json`).
These focused runs do not qualify the full suite against the system installation, host-specific
pinned shortcuts, or a hosted CI run.

The subsequent extracted Debian build with nested-file discard and the
eligible-file chooser (SHA-256
`5c94ff3df500bc568be59cefaffc3d0876fb01f54e28510c8969a12b458870d2`)
passed all 25 GitLab fork UI scenarios again
(`test-results/native/gitlab-fork-ui-1795445561478311434/report.json`).
The harness reacquires catalogue navigation controls after a confirmed
WebDriver stale-element refusal; it does not replay fork submissions or
clicks with uncertain outcomes.
The same extracted artifact passed `detached-checkout` (28 scenarios) and
`worktree-reservation` (1 scenario), including guidance for a reserved
branch without changes to either checkout
(`detached-checkout-1795445652343155082` and
`worktree-reservation-1795445702084541374` under `test-results/native/`).

The extracted Debian build that adds discard of deleted nested files
(SHA-256
`4e447edcacd8bc254349fa98b78c8d9b2d80556b6436579e89b333674f3b9b3f`)
passed `discard-deletion` (1), `discard-subset` (4), `smoke` (18),
`application-updates` (20), `working-tree-recaps` (10), `file-history`
(17), and `full` (303). See `discard-deletion-1795445796825116566`,
`discard-subset-1795445805185205289`, `smoke-1795445821629681682`, and
`application-updates-1795445917332431919`,
`working-tree-recaps-1795445991232896285`, and
`file-history-1795446011624829028`, and `full-1795445878903713900` under
`test-results/native/`. Counts overlap across suites.
The updater check used the unconfigured-trust mode, not a publisher-signed
release. `task install:linux:dry-run` reused the verified build and offered
to upgrade only `git-khronos`; no installation was performed.

The newer extracted Debian build (SHA-256
`352cc46e302ecc9e59e047250a5ae34b990315ba56e57de9e08888673452356e`)
passed `full` (305), `working-tree-recaps` (11), `application-updates` (21),
and `discard-limit` (2). This covers collapsing Staged Files without changing
the checkout, opening Updates from the command palette without changing
consent, and the large-file discard limit. See
`working-tree-recaps-1795482771581334695`,
`application-updates-1795482782978589331`, and
`discard-limit-1795482804235290981`, plus `full-1795482839887114658` under
`test-results/native/`. The same archive passed the three focused suites
(34 scenarios per distribution) after APT installation in disposable,
network-isolated Ubuntu 24.04 and 26.04 containers. These reports verify
`/usr/bin/git-khronos` against the exact archive; see
`test-results/staged-layout-installed.0MnADn53/`. Both distributions also
passed all 45 installed GitLab scenarios, including the catalogue and
loopback SSH, against the same package
(`test-results/staged-layout-installed-gitlab.XqYe9ptg/`). This is not a
publisher-signed release, and it does not qualify a host's pinned shortcut.

A separate offline Ubuntu 22.04 build from the updated source passed the
glibc 2.35 ABI gate (archive SHA-256
`af6e014906d9bf0cac14ea589fc0a7082791485a9aa2a65cb1fc3062ae28663c`).
The exact unsigned archive passed the same four installed suites (79
scenarios per distribution) in isolated Ubuntu 22.04, 24.04, and 26.04,
and Debian 12 and 13 containers. See `target/local-review/jammy-current.JDhP32pK/`,
including the ABI result in `build.log` and installed reports for `jammy-retest`,
`noble`, `resolute`, `bookworm`, and `trixie`. These results do not qualify the different
glibc 2.39 archive or a future publisher-signed artifact.
The release evidence verifier accepted 41 of its then-required 42 checks for this archive
with no failed or rejected reports. The remaining Ubuntu 22.04 environment
check requires the native updater to recognize an embedded publisher key;
the passing unsigned environment report cannot establish that scenario.
The inherited-environment run completed all 307 scenarios applicable to the
unsigned build. The local verifier output is in `current-release-progress.json`
beside the build log; `--release-matrix` returned exit 1 because the required
publisher-trust scenario is absent.
In a separate isolated Ubuntu 24.04 check, `gio launch` opened the
APT-installed desktop entry from that same archive. X11 pixel sampling
confirmed that the window rendered despite a DRI3 warning, without any
WebKit compositing override. See `launcher-noble/default.log` alongside
the portable build. This does not reproduce WSLg or validate Windows pinning.

The later local Debian build with the bulk-discard palette entry (SHA-256
`dc2c5ca52d5bf759185754a54b5a2366d2403ad6b0185e18250a4aad4bfac798`)
passed all four extracted `discard-deletion` scenarios. This includes opening
the bulk review by keyboard while a filter hides an untracked file, then
cancelling and restoring focus without changing the checkout. See
`test-results/native/discard-deletion-1795485790604513728/`.
The same package passed 12 installed discard scenarios across
`discard-deletion`, `discard-subset`, `discard-limit`, and `discard-large` on
isolated Ubuntu 24.04 (`target/local-review/palette-discard-dc2c5ca5/noble-installed/`).
The complete renderer discard-recovery spec passed all 50 cases.
The subsequent keyboard-focus build (`56c16c8bbff1b98a3ee81063e374c7b0a6b3ce45b5219b192b80c896eacb6a8d`)
passed seven installed checks on isolated Ubuntu 24.04, including both the
successful palette preview/cancel and the oversized-file refusal paths. The
release gate now requires both palette scenarios. This local package has
a glibc 2.39 floor and does not qualify the portable release matrix.

The newer Ubuntu 22.04 portable archive
(`a9ee8e8be03eccb4bb9cedd8becd2dad34d5b7817bb823682fe115ce12b4927a`)
passed the glibc 2.35 gate and 41 of 42 exact-package installed checks across
the five-distribution matrix, including both new keyboard scenarios. Its
Ubuntu 22.04 environment run passed all 307 scenarios applicable to the
unsigned build. The verifier recorded no failed or rejected reports and
identified only the absent publisher-trust scenario. See
`target/local-review/jammy-palette.otam6d9M/current-release-progress.json`
and the raw reports in its `installed/` directory.

The later local archive with the bulk-index pagination fix
(`b014a2b29c4e96aa7e06015a87a1b53d6e77e29d9a2e3027cd8bf804275a64cd`)
passed all 13 extracted `working-tree-recaps` scenarios. The new checks
verify both bulk actions against real changes beyond the initial 1,000
status rows while preserving working files, HEAD, and refs. See
`test-results/native/working-tree-recaps-1795488757138501575/`.
The same archive passed 20 installed working-tree and discard scenarios on
isolated Ubuntu 24.04 (`target/local-review/paged-index-b014a2b2/noble-installed/`).
Its full extracted-package run also passed all 307 scenarios
(`test-results/native/full-1795488998318369806/report.json`).
The combined renderer run for discard recovery, conflict safety, and
application updates passed all 83 cases.

The subsequent full renderer run for the checkout-bound palette actions
passed all 2,783 cases (Node 24.21.0, two workers;
`target/validation-runs/renderer-whole-tree-1795489775417433376/result.json`).
This is renderer evidence, not an installed-package result. It used the
original graph test setup; the optimized setup has a separate run.
The Debian archive with the checkout guard
(`22087b40843289e768c2091eb370682d7f7144859ac96146e1ea9ecbc8defc73`)
passed the extracted `working-tree-recaps` (13), `discard-deletion` (4),
and `discard-limit` (3) runs. See
`working-tree-recaps-1795493036887238169`,
`discard-deletion-1795493049173102525`, and
`discard-limit-1795493058461436040` under `test-results/native/`.

The portable build of the same application changes with the **test publisher
public key** embedded
(`ef1f8d525c0e68fd80571f5d923e8b4a5c4bd7376408bbc5a03eebaa001067ff`)
passed all 42 installed matrix checks. The full Ubuntu 22.04 environment
run passed all 308 scenarios, including configured trust with automatic
updates off and no installable offer. The strict verifier matched the ABI,
exact archive, build receipt, installed reports, and test key. See
`target/local-review/jammy-guard-trust.FA0UrGiW/test-publisher-verified.json`.
This qualifies the test-key artifact only; it was not signed or published.
The same installed archive passed three separate offline consent scenarios:
manual checking without automatic consent, opt-in surviving a process
restart and scheduling a check, and opt-out surviving a restart while
manual checks remain available. See `consent-installed/` beside that report.

The later local pagination-focus package
(`3c01952966652fb1254de6f7f4946ba6c8217c358e08440613efb81edfc41eec`)
passed all 14 extracted working-tree scenarios, including keyboard focus
return after loading the final page and no change to the fixture checkout.
See `test-results/native/working-tree-recaps-1795495972172898851/report.json`.
It predates the separate guard for a late pagination result after switching tabs.
The later archive with that guard
(`41d840918358c29dfe39ed1ee9cfafaa158b8504b21f4d7998b5936054da5579`)
passed 43 installed checks in isolated Ubuntu 24.04: 28 detached-checkout,
one worktree-reservation, and 14 working-tree pagination and recap checks.
See `target/local-review/pagination-checkout-41d84091/noble-installed/`.

The later build with one status-page request per checkout
(`8cc4ff5bf359d216e7555c6fe56e3e111ad8c49e07cf7fcf1ec9aff3cb74f398`)
passed 35 installed checks on isolated Ubuntu 24.04, covering working-tree
recaps and keyboard paging, coherent checkout snapshots, and LFS count
and lock workflows. See
`target/local-review/independent-pagination-8cc4ff5b/noble-installed/`.
The 22-case renderer status-pagination and working-tree lifecycle run
separately exercised overlapping requests in distinct tabs.

The first-status diagnostics regression reproduced a stall with
`8cc4ff5b…`: the fixture began writing 2 MiB to Git's diagnostic pipe but
did not reach the status gate
(`test-results/native/first-status-1795497967766862376/report.json`).
The fixed archive
(`e0e5def4496cb35e07071cee991258ddb8a9878caf2bf2011071afa0357af092`)
passed 18 extracted checks across first status, working-tree recaps, and
checkout snapshots. The exact-packaged first-status report is
`test-results/native/first-status-1795498374880559597/report.json`.
It also passed those 18 checks after APT installation in isolated
Ubuntu 24.04 (`target/local-review/bounded-status-e0e5def4/noble-installed/`).
In a separate network-isolated Ubuntu 24.04 container, the installed-status
checker ran as an ordinary user against that same APT-installed archive.
It produced no advisory for the normal command path, warned about both a
shadowing executable and an older per-user desktop entry, and did not
execute the shadowing file. A symlink to the packaged executable cleared
only the command-path warning. This does not qualify Windows shortcut
resolution or a separate desktop session's environment.
The subsequent local package (SHA-256
`54d55c986e06ef3a578e349cd59e3d2a042ea4d114f3555f1445e303fb090a8c`)
passed all 14 working-tree recap checks both extracted and APT-installed
in isolated Ubuntu 24.04. The staged disclosure test now checks Enter and
Space, retained focus, valid control targets when expanded, and an unchanged
checkout. See `working-tree-recaps-1795501141919357805` under
`test-results/native/` and
`target/local-review/disclosure-54d55c98/noble-installed/run-with-driver.log`.
That package also passed all 308 full extracted scenarios
(`test-results/native/full-1795501167529451434/report.json`). The release
matrix now requires the whole-checkout stash untracked-inclusion scenario
in the focused installed `stash-selection` report.
The next local package (SHA-256
`c420a5ee268e8ed2333cdb680fab53b2ce981bb5957de3f5cec9ef392a25225a`)
contains the count-only preflight for whole-checkout stash. It passed
`stash-selection` (5 scenarios) and `working-tree-recaps` (14 scenarios) after
APT installation in isolated Ubuntu 24.04. See
`target/local-review/stash-c420a5ee/noble-installed/run.log`.
The subsequent stash pagination package (`dc5a8838…`) passed all six
`stash-selection` scenarios both extracted and APT-installed in isolated
Ubuntu 24.04. The release gate now also requires the pagination scenario:
the test selects across two real status pages, verifies loading changes
nothing, and reads the stash tree to confirm it contains only the two
selected paths. See `test-results/native/stash-selection-1795502391636243986/`
and `target/local-review/stash-pagination/noble-installed/run.log`.
The same package passed the full extracted run (308 scenarios, 336.6 s).
The slowest phases were integrity and file tools (64.6 s), history previews
and blame (52.1 s), and workspace and references (44.9 s). These are
local wall times, not CI targets. See
`test-results/native/full-1795502510960089525/`.
With the faster initial WebDriver read-only polling, the same archive
passed extracted `gitlab-fork-ui` (25 scenarios) and APT-installed `gitlab`
(45 scenarios) in network-isolated Ubuntu 24.04. The full GitLab suite
used OpenSSH inside the container, not a host SSH server. See
`test-results/native/gitlab-fork-ui-1795503124108100598/` and
`target/local-review/stash-pagination/noble-gitlab-fast-poll/run.log`.
The next local archive (`d89a8fb794d010b35b07b78364d0f12deb86ff2b7e3df0d8e26ba7317e26f3c8`)
contains the stash dialog's single error announcement. It passed all six
extracted stash checks and 22 installed stash and discard checks, including
the large nested files, stale review, and recovery limits, in isolated
Ubuntu 24.04. See `test-results/native/stash-selection-1795503435989198065/`
and `target/local-review/stash-alert-d89a8fb7/noble-installed/run.log`.
The next archive (`eaf26033036cec579927df9e01a53ba7a337004f85cd4d71c1d4a28f33ca185e`)
passed all 15 working-tree recap checks both extracted and APT-installed in
isolated Ubuntu 24.04. Installed release evidence now requires the added
check that the staged disclosure and extra unstaged space survive a reload
without changing the checkout. See
`test-results/native/working-tree-recaps-1795503959741841312/` and
`target/local-review/disclosure-persistence-eaf26033/noble-installed/run.log`.
The subsequent archive (`3491f3b5264229095c96c4e58786c33dc01ebde652989c55e9caef7e94293f39`)
passed all 16 working-tree checks extracted and APT-installed in isolated
Ubuntu 24.04. The release gate additionally checks that collapsing Unstaged
Files expands the staged viewport and reopening it restores the previous
height without writing to the checkout. See
`test-results/native/working-tree-recaps-1795504668646887892/` and
`target/local-review/symmetric-file-sections-3491f3b5/noble-installed/run.log`.
The stash-filter archive (`8be74c45091fd9038a5e282e3afdce700421741d7f6de1e4d873ba1343f37c4e`)
passed all seven installed stash checks in isolated Ubuntu 24.04.
Release qualification now distinguishes pagination from filter safety:
the latter must show that a hidden selection stays in the exact stash while
an unselected path is left alone. See
`target/local-review/stash-path-filter/noble-installed/run.log`.
The same exact archive passed all 310 full extracted scenarios in 325.6 s.
See `test-results/native/full-1795505327519880371/report.json`. The two
additional full-run scenarios cover retained staged disclosure and the
staged viewport expanding when unstaged files are collapsed. The focused
installed stash suite remains the evidence for filtering hidden selections.
The next local archive (`8f9d36cee5333df172ecf3c1dcb5961e200100835b0984701157124dc72ddff9`)
passed eight stash and 16 working-tree checks after APT installation in
isolated Ubuntu 24.04. The stash gate now explicitly requires that selecting
matching paths adds only loaded matches and retains earlier selections.
See `target/local-review/stash-matching-8f9d36ce/noble-installed.log`.
The next archive (`56cb5421fc052c4234d7c07ccfba5b7ac2233ba83ad289da1a93ee6afd09e0be`)
passed 17 working-tree checks and eight stash checks after APT installation
in isolated Ubuntu 24.04. The release gate now checks that **Filter Changed
Files** opens the inspector, focuses the filter and leaves the draft and
checkout intact. See
`target/local-review/palette-file-filter-56cb5421/noble-installed.log`.
The next archive (`c4eaf04fcda1f2ec81504d5fc2fdda9857a71b7722804be385af57baf9d4bf1b`)
passed 18 working-tree, eight stash, 45 GitLab, and 21 application-update
checks after APT installation in isolated Ubuntu 24.04. The working-tree
gate now requires the palette's two section-specific focus commands.
The update run uses unconfigured publisher trust; it does not verify a
live signed release. See
`target/local-review/palette-file-sections-c4eaf04f/noble-installed.log`.
The next archive (`2567b42419dd099f0a2d1ba4ded0873bd4f9198d6b33867215483dbdac3f7824`)
passed 19 working-tree and 16 discard checks after APT installation in
isolated Ubuntu 24.04. The working-tree gate now also checks that opening
and cancelling the discard picker works with a collapsed unstaged list
and leaves the checkout untouched. See
`target/local-review/discard-picker-2567b424/noble-installed.log`.
The next archive (`7fd07578c7692c037ee5280a1efba47cc1cb589f8b180491d948dd9b29aaf20c`)
passed 20 working-tree and nine discard checks after APT installation in
isolated Ubuntu 24.04. The release gate also checks disclosure of selections
hidden by the filter and keyboard focus after cancelling. See
`target/local-review/discard-count-7fd07578/noble-installed.log`.
The next archive (`ea9017ef83000f723c1b7cc19ce4a5f1be416e299ccf8bd28c02f2be4fb56143`)
passed 21 working-tree and eight stash checks after APT installation in
isolated Ubuntu 24.04. The gate now covers the loaded match counts on
collapsed working-tree sections. See
`target/local-review/section-matches-ea9017ef/noble-installed.log`.
The portable archive built from the retained current development snapshot
(`3ae112598478d4384aa172216a7890d68cbc5278fab4e3cfe21999f4b5c1c6e6`)
declares the Jammy glibc 2.35 floor and passed smoke (18), working-tree
recaps (21), and stash selection (8) after APT installation on each of
Ubuntu 22.04, 24.04, 26.04, Debian 12, and Debian 13. The images were
network-isolated; Jammy used the separately supplied Git in the test image.
The initial Jammy attempt did not dispatch tests because its versioned
Python was not on PATH. See `target/local-review/jammy-current.2EG27MFM/`
for the ABI result, source snapshot digest, and successful installed logs
(`installed-jammy-retry` for Jammy). This unsigned archive has focused
cross-distribution evidence, not complete release or publisher qualification.
The expanded run against those same bytes satisfies 41 of 42 installed
release-matrix checks (`latest-release-progress.json` in the same directory).
Debian 12 incoming links needed the inherited Git environment; Jammy LFS
counts needed the separately supplied JSON-capable Git LFS. Passing retries
are retained alongside the original diagnostics. The missing Jammy
environment lane requires configured publisher trust. The unsigned variant
of that installed suite passed 317 scenarios with inherited Git context,
but the verifier identifies the configured-publisher scenario as the sole
missing case. The unsigned archive is not eligible for publisher
qualification. See `unsigned-environment/run.log`.
The subsequent local LFS-preferences build
(`87e406e6bec05d2000d2ebfe3599308c36f457a4d093ed0be11f1aa5d24b1404`)
passed the installed count/preferences suite (20 scenarios) and the
snapshot-timeout suite (19 scenarios) in isolated Ubuntu 24.04.
The count fixture verifies both displayed totals without a checkout write;
renderer tests separately cover the unavailable-count display.
See `target/local-review/lfs-preferences-87e406e6/noble-installed.log`.
The next local build (`da42a5e9ff5629f402a7f0db97beabc133b6ff8788933e6eb19a635478472866`)
extends the optional LFS deadline to attribute discovery. The owned stalled
scan delayed the earlier build by 12.05 s; the fixed extracted build opened
in 2.03 s, stopped the owned process, and did not report invented counts or
change the checkout. The same archive passed 20 timeout-suite checks
APT-installed on isolated Ubuntu 24.04. This new scenario is required for
the next Jammy release gate; the earlier 41-of-42 result predates it. See
`test-results/native/lfs-snapshot-timeout-1795510993871387946/`,
`test-results/native/lfs-snapshot-timeout-1795511311159713705/`, and
`target/local-review/lfs-attributes-da42a5e9/noble-installed.log`.
The same archive passed all 315 scenarios in the full extracted run
(`test-results/native/full-1795511417947923212/report.json`, 323.5 s).
The next local build (`ca65b85dc8514d5b76b1747f70260fbd94b46d6afea622f051a49e9e7beb6d5d`)
also bounds the version probe before LFS actions. The extracted object-review
test returned the inspection timeout in 2.01 s, stopped its owned helper
and preserved the checkout. The same archive passed 20 count and 21
timeout checks APT-installed on isolated Ubuntu 24.04. The next Jammy
timeout lane requires the new probe check as well. See
`test-results/native/lfs-snapshot-timeout-1795512132370261354/` and
`target/local-review/lfs-version-ca65b85d/noble-installed.log`.
The next local build (`776ecd27c98ae325ce74341638058839bff7e09fdaf32b7223a7cad10ffdda8b`)
bounds LFS Pull's eligibility check, too. The extracted fixture timed out
in 2.02 s before any transfer and retained the exact checkout. All 22
timeout-suite checks passed after APT installation in isolated Ubuntu
24.04. The next Jammy timeout lane includes this scenario. See
`test-results/native/lfs-snapshot-timeout-1795512583130251458/` and
`target/local-review/lfs-pull-preflight-776ecd27/noble-installed.log`.
On the same bytes, explicitly cancelling a running LFS Pull eligibility
check returned `operationCancelled`, stopped the owned scanner before
transfer, and preserved the checkout. All 23 checks passed extracted and
APT-installed on isolated Ubuntu 24.04. The release gate requires this
separately from the timeout. See
`target/local-review/lfs-pull-preflight-776ecd27/noble-cancel.log`.
The earlier `e0e5def4…` archive passed all 308 scenarios in the full extracted run
(`test-results/native/full-1795498473848245981/report.json`).
It also passed the large-history suite
(`test-results/native/performance-1795500149041061614/report.json`).
In this local headless run, the 20,000- and 100,000-commit fixtures opened
in 499 ms and 491 ms, with at most 57 rendered rows and a 96 ms maximum
renderer heartbeat gap in both. These are fixture measurements, not a
startup time guarantee for other repositories or systems.
The richer benchmark records history opening and working-tree readiness
separately. With both a staged and an unstaged edit, the same two fixtures
opened in 511 ms and 497 ms; their exact staged/unstaged totals were visible
in 1.37 s and 1.34 s respectively, with no checkout changes. See
`test-results/native/performance-1795500216294688249/report.json`.
The release gate now requires this diagnostics check and the staged-collapse,
bulk-action pagination, and final-page keyboard checks. Earlier artifacts
do not qualify the expanded gate.
The portable test-key archive with the fix
(`cf641d6777d8438e2aab9879e28240f33c1b3dddd34bd1cdb3b53740cf98c3b2`)
passed all 42 installed checks under the expanded gate. The Ubuntu 22.04
environment run passed all 309 scenarios. The strict verifier matched the
fixture publisher key to the build receipt and exact installed reports:
`target/local-review/jammy-bounded-status.CXoAE62V/test-publisher-verified.json`.
This is an unsigned test-key build, not a production update.
The same archive passed the dirty large-history benchmark after APT
installation on isolated Ubuntu 22.04. Its two fixtures opened in 461 ms
and 447 ms, with exact working-tree totals visible in 1.30 s and 1.40 s.
The run rendered at most 57 rows and did not modify either checkout. See
`performance-installed/` beside the test-key verification report.

Local renderer checkpoint on Node 24.21.0: the full run reported
2,752 passes and nine non-passing cases. The log is
`test-results/renderer-ci-node.J33uDX/run.log`. The two File History
status assertions and six workspace readiness cases passed focused reruns
after test-only fixes. The graph-column resize timeout did not reproduce
in three focused repetitions without a test change. These reruns do not
constitute a clean full run of the updated tests.

The next full run (`test-results/renderer-final.7xYSQt/run.log`) reported
2,751 passes, one failure and nine timeouts. A serial rerun of the rebase
split, reference action and remote cleanup review specs passed all 58
cases without changes to those specs. The Windows launcher and inspector
tests passed three repetitions each after adding explicit mount checks.
The full-run result remains non-green; the focused logs are
`test-results/renderer-timeout-triage.jK9lcr/run.log` and
`test-results/renderer-late-fixes.ttegXX/run.log`.

In renderer tests, navigation completing does not mean the lazy workspace
is mounted. Before sending a page-level shortcut, wait for a control from
the relevant workspace region. Before collecting layout geometry, use a
locator that waits for the measured element to attach. Scope loading and
clipboard assertions to their own status messages rather than assuming
the panel has only one live region.

The subsequent single-worker run on Node 24.21.0 passed all 2,761
renderer tests in 87 minutes, with no retries, failures, or timeouts.
The run log, final progress record, starting HEAD and tracked-worktree
diff are in `test-results/renderer-serial.XkoRze/`. This validates the
renderer and tests loaded at launch; it does not qualify nested discard
or attest to a hosted release run.

For a cold build on a busy machine, set `PLAYWRIGHT_SERVER_TIMEOUT_MS=300000`
to allow up to five minutes for the server to start. This does not change
browser test timeouts or retry counts; the default startup limit is two minutes.
Add `--list` to enumerate a shard without launching a
browser. The first hosted run of this layout is needed to measure elapsed time
and runner-minute costs; no test cases were dropped to reduce wall time.


## Focused remote and LFS review check

```sh
pnpm nx exec -p desktop --excludeTaskDependencies -- python3 "$PWD/tools/native_acceptance.py" \
  --suite remote-reviews --headless --package "$PWD/target/release/bundle/deb/Git-Khronos_0.1.6_amd64.deb"
```

This includes smoke plus real publish, force-with-lease refusal, fresh reviewed
force-push and exact LFS cleanup journeys. All push destinations are owned local
bare fixtures, checked before use; no hosted remote is written. A concurrent
fixture commit advances the bare remote after review, and the original pinned
lease must refuse it. A new review after fetching must succeed, so blanket
refusal cannot pass. The suite also changes an owned push URL after confirmation
opens: both local bare destinations must remain unchanged, even when they share
the reviewed base commit. A fresh review must then write only the explicitly
reviewed replacement destination. The UI shows a redacted label for every
Git-expanded push URL and explains multi-destination partial failure;
native confirmation requires its configuration fingerprint as well as the
commit-ID lease. This is launch preflight, not an endpoint lock.

Git LFS must be available; the LFS fixture is initialized
locally before creating an aged unreferenced cache object. Cleanup must remove
that object without altering unrelated refs, staged/untracked contents, index
or configuration. A refusing commit hook detects accidental background commits.
The full/environment suites include these checks too.

Cold application restarts discard the main menu's loaded module. Editor draft
recovery and the committed-merge palette journey therefore use the existing
visible-target polling helper for their actual menu item, followed by one native
click. Merely opening the menu can expose its loading escape before these items
exist. Missing/ambiguous controls and uncertain click replies remain failures;
there is no injected activation, longer configured deadline or action replay.

## Linux release qualification

The current release qualification target is Ubuntu 22.04 (Jammy), 24.04 (Noble)
and 26.04 (Resolute), amd64, using one unchanged Debian artifact built on
Jammy. Debian 12 (Bookworm) and 13 (Trixie) are additional exact-artifact
qualification targets in the reusable workflow. This change does not itself
establish Debian support: claim it only after both Debian jobs pass on the same
artifact and their reports are retained. GitHub does not provide Debian-hosted
runners, so those jobs run in official Debian container images on an Ubuntu
hosted runner. Retained [local candidate results](production-readiness.md#full-late-clone-package-matrix--2026-11-21)
include passing exact-artifact checks on both Debian releases. These checks
do not establish that a different or publicly released build passed.

Debian's release package data shows Bookworm's glibc 2.36 and Git 1:2.39.5,
and Trixie's glibc 2.41 and Git 1:2.47.3; both meet the package's glibc 2.35
floor and Git >=2.39 dependency. Both releases provide `libwebkit2gtk-4.1-0`.
Bookworm provides `libssl3`; Trixie uses `libssl3t64`. The actual Debian
package installation must confirm Trixie's package satisfies the `.deb`'s
`libssl3` dependency. The WebDriver package name is
`webkit2gtk-driver` on Bookworm and `webkitgtk-webdriver` on Trixie; each
provides `WebKitWebDriver` and depends on the matching-version WebKitGTK runtime.
Debian splits the D-Bus commands between `dbus-daemon` (`dbus-daemon`,
`dbus-run-session`) and its `dbus-bin` dependency (`dbus-send`).

Jammy support is conditional on **separately supplied, maintained Git >=2.39**.
Its official Git 2.34 cannot satisfy the package or the app's safety requirements.
Neither the installer nor the Debian package configures external repositories;
on Ubuntu 22.04, `install.sh` requires a sufficient Git already registered with
dpkg. A newer PATH-only Git binary does not satisfy APT. On other Debian/Ubuntu
releases, APT retains responsibility for installing or updating dependencies,
including Git. Selecting and maintaining an external Git distribution on a
Jammy user's system remains their responsibility.

The explicitly labeled `jammy-git` CI action uses the Git project's documented
`git-core/ppa` only on disposable GitHub-hosted Ubuntu 22.04 runners, with normal
APT signature verification. This is an external maintenance/trust boundary, not
Ubuntu's stock/security archive and not a recommendation to silently configure
user systems. No Git implementation is bundled into Git Khronos.

Before starting a local or release package build, the builder briefly opens
and closes a watcher on the desktop Cargo manifest. If that fails, it stops
before Tauri runs or a pending build receipt is written. Tauri initializes
this watcher even when not running in development-watch mode. Linux reports
both descriptor exhaustion and its per-user inotify instance limit as
`EMFILE`; raising the descriptor limit alone may not help. Close unnecessary
watchers or review resource limits in the disposable build runner. The
preflight does not change user or system resource limits.

### Jammy runner retirement

The Jammy userspace is the Debian package's build baseline; the hosted
runner label is not part of the package ABI. GitHub
[plans to retire `ubuntu-22.04` on April 17, 2027](https://github.com/actions/runner-images/issues/14254),
with brownouts starting March 23. **Desktop CI** and **Qualify Debian
release candidate** already use Ubuntu 24.04 hosts with Jammy containers
for builds. Since `c96e28b9`, the Jammy installed runtime and publisher
lanes in `.github/workflows/linux-package-acceptance.yml` also run inside
pinned Jammy containers on Ubuntu 24.04 hosts.

The host migration does not qualify a new installer. Keep checking actual
Jammy userspace, amd64, declared and imported glibc requirements at most
2.35, and the same installed archive hash in every lane. Exercise the
unprivileged Xvfb/D-Bus session, Git and LFS tool versions, artifact
transfer, and publisher checks for each applicable candidate.
Do not silently build on a newer userspace and lower its package
dependency metadata in place of the ABI check.

CI and release builds use Ubuntu 22.04 with official updates/Universe enabled
for WebKitGTK 4.1. `desktop:package-ubuntu` first requires an Ubuntu 22.04 amd64
build host, then merges `packaging/linux/ubuntu-jammy.conf.json` over the normal
Tauri configuration. Only this release flavor declares glibc 2.35; ordinary
local builds retain the existing 2.39 floor. Tauri's generated runtime
dependencies are not removed or rewritten. A local newer-system executable
was observed to import GLIBC_2.39, so changing only its metadata would be false
compatibility. The separate release gate refuses any higher declared libc
floor, numeric GLIBC requirement above 2.35, unknown/non-numeric GLIBC ABI
requirements, or non-amd64 ELF:

```sh
node tools/check-linux-abi.mjs /path/to/Git-Khronos_VERSION_amd64.deb
```

The check's JSON records the package SHA-256, full Depends, required GLIBC versions
and DT_NEEDED libraries without executing the payload. This static check alone is
not runtime qualification. The shared `linux-package-acceptance.yml` downloads
the build job's artifact for every Ubuntu and Debian release, verifies its
original SHA256SUMS, checks the ABI again, and lets APT install that exact file
without removals.
APT must resolve the actual runtime dependencies successfully. No rebuild or
per-release repackaging is permitted.

Build the release flavor on its required baseline with:

```sh
pnpm nx run desktop:package-ubuntu
```

Each runner then runs native smoke and GitLab HTTPS/SSH catalogue acceptance
using `--installed`. Before launching `/usr/bin/git-khronos`, the harness
requires its SHA-256 to equal the package's extracted executable. Repositories,
profile, Xvfb display and session bus remain private fixtures. Reports retain
the package/executable hashes, actual executable path, runtime platform and
Linux userspace distribution separately (a container may share the host kernel).
The GitLab release check requires both catalogue read-only preservation and
fork recovery after a real app restart without replaying credentials or the
provider request. The installed fork scenario waits for the restored workspace
toolbar before clicking, rather than using the transient startup launcher.
On Debian 12, the incoming-link suite includes smoke and also verifies cold
saved-tab restoration with the distribution's Git 2.39 and an inherited Git
context. Acceptance is not limited to the newer Git used by the Jammy builder.
The ordinary harness default still extracts the package without installing it.
Python 3.11+ is required by the harness. Ubuntu jobs select Python 3.12 instead
of assuming Jammy's system Python has `hashlib.file_digest`; Debian jobs install
their distribution Python and assert the minimum version.
The Ubuntu runtime runners install `webkit2gtk-driver` on Jammy/Noble and
`webkitgtk-webdriver` on Resolute. Debian runtime runners install
`webkit2gtk-driver` on Bookworm and `webkitgtk-webdriver` on Trixie. All provide
`WebKitWebDriver` on PATH and depend on the matching WebKitGTK 4.1 runtime.
Provisioning checks binary discovery and equal installed package versions
before attempting native acceptance. Debian installs `dbus-daemon` and
`dbus-bin`, then checks `dbus-daemon`, `dbus-send` and `dbus-run-session`.
Ubuntu continues to request the release-available `dbus` package and check the
same commands.
Installed runners provision the standard sticky `/tmp/.X11-unix` directory
before starting Xvfb as an unprivileged fixture user. Minimal containers may
not have it even after installing Xvfb.
On WSLg with a read-only `/tmp/.X11-unix` mount, the headless native
harness uses `xauth` and a separate high-numbered Linux abstract display without enabling
TCP or touching the workstation's display socket. The headless run still
uses a private app profile and owned repository fixtures.

Jammy's standard smoke and GitLab checks keep the distro's Git LFS. The full
signed-release qualification uses a checksum-pinned upstream Git LFS fixture
on PATH because Jammy's stock 3.0.2 doesn't support `ls-files --json`.
The full, environment, and LFS-count suites probe this capability in a
disposable Git repository before launching the app. The probe records the
resolved tool version and an actionable failure without counting it as a
scenario.
The same installed candidate must also pass the focused LFS count and
timeout regressions. The fixture is not bundled in the package and does not
change the app's behavior on installations where counts are unavailable.

The release publish job depends on the reusable workflow completing every
Ubuntu and Debian runtime matrix entry successfully. A failed or unavailable
runner, unsatisfied dependency, absent WebDriver, loader failure or scenario
failure blocks publication; it is not skipped support.
The build-job checksums cover the same package and inventories later published.

To summarize retained installed reports against one Jammy-built package:

```sh
node tools/report-installed-acceptance.mjs "$PACKAGE" \
  "$RESULTS"/setup-keyboard/*/report.json "$RESULTS"/worktrees/*/report.json
```

The command checks the package ABI, installer hash, and installed executable
and launcher hashes before reporting each suite and Git version. It exits
nonzero if a supplied suite failed or any report mismatches the package.
Use repeatable `--reports-dir DIRECTORY` arguments instead of shell globs
to discover final `report.json` files under selected results roots. Select
directories for one candidate attempt; empty directories or links are
rejected, and an older or failed report is not skipped. Discovery is bounded
and does not treat `progress.json` or screenshots as release evidence.
Scenario counts are per report and are not added across potentially overlapping
suites. Older reports may not identify the userspace distribution. This
summary is not signing approval; it does not replace the release preflight or
the required runtime matrix.

For a focused installer check, record the expected scope before running the
suites. For example, write the following to `focused-plan.json`:

```json
{
  "version": 1,
  "checks": [
    {
      "distribution": { "id": "ubuntu", "versionId": "24.04" },
      "suite": "setup-keyboard",
      "inheritedGitEnvironment": true,
      "requiredScenarios": [
        "native-stash-branch-refuses-ignored-obstruction-before-creating-branch",
        "native-reviewed-stash-branch-retains-exact-saved-state-and-source"
      ]
    }
  ]
}
```

```sh
node tools/report-installed-acceptance.mjs --verify-focused focused-plan.json \
  "$PACKAGE" --reports-dir "$RESULTS" > focused-result.json
```

The command exits nonzero if any requested lane is missing, split across
reports, incomplete or mismatched, or if any supplied report failed. Both
`true` and `false` require an explicit match for the inherited Git setup.
With no completed reports the result shows the requested lanes as missing.
The output is labeled `focused-installed-acceptance`, includes the exact
package digest and the matched report for each check, and is not a release
qualification or publisher receipt.
Focused checks can also use a local Debian build on a compatible system.
They still verify the exact archive, executable and desktop-entry hashes.
Release matrix and publisher verification continue to require the Jammy ABI.

Inside a disposable, already provisioned Linux runner with the reviewed
package installed, the same plan can drive both dispatch and verification:

```sh
python3 tools/native_acceptance.py --describe-runner
node tools/run-focused-installed-acceptance.mjs focused-plan.json "$PACKAGE" "$NEW_RESULTS"
```

If the prepared image provides a versioned Python executable but no
`python3` on PATH, set `GIT_KHRONOS_ACCEPTANCE_PYTHON` to its absolute path
(for example, `/usr/bin/python3.11`). Both installed test runners accept
this override. The focused runner uses it for capability discovery as well
as every suite.
In a shell batch, add `:inherited` to any lane that needs the inherited Git
fixture, for example `bash tools/run-native-suites.sh "$PACKAGE" smoke
incoming-links:inherited`. The other suites retain their normal context
unless they explicitly require inherited Git settings.
After an ordinary failure, the batch keeps testing the other lanes and
prints a command for rerunning just the failed lanes in the same shell
environment. A rerun helps diagnose a failure; it does not replace the
original batch's result.

To check Git transport error wording without running the full toolkit, use
`bash tools/run-native-suites.sh "$PACKAGE" transport-error-guidance`.
This runs the standard smoke checks, then uses disposable local repositories
and a fixture askpass prompt. It does not authenticate to a hosted provider.

To rerun the full working-file editor scenario, including the Markdown
preview-to-edit transition and unsaved draft, use
`bash tools/run-native-suites.sh "$PACKAGE" working-file-editor`. This is a
focused check, not a substitute for the publisher lane.

For portable Git artifacts, run these suites against an already installed
archive in a disposable test system:

```sh
bash tools/run-native-suites.sh "$PACKAGE" \
  patch-export bundle-incremental-export commit-source-zip comparison-patch
```

The v0.1.6 test-key archive passed all 11 checks on Debian 12 with Git
2.39.5. A comparison patch reconstructed the target tree, an incremental
bundle required its advertised base and imported only the new recovery tip,
and the ZIP contained committed files only. Cancelling the save dialogs did
not create files. This tests local artifact exchange, not remote publication.

Use one distribution per plan. Before starting any suite, the runner refuses
an unknown suite, a different distribution, an impossible Git environment,
or an archive whose resolved filename does not match the workspace version.
Keep the original installer filename when copying it to a test runner.
The runner also refuses a missing installation or mismatched system files
before dispatch, even if the installed version number matches.
It never installs or publishes a package. It requires a new output directory,
retains the validated plan and each lane's evidence, and writes `run.json`
with the package digest, process results, wall-clock durations and scenario
verification. During execution, `progress.json` identifies the active lane,
its evidence directory, and completed lane count. It is diagnostic only
and does not prove the runner is still alive. A green
process exit alone does not satisfy a requested scenario. For example,
`branch-workflow-ui` checks setup/start/finish, whereas
`branch-workflow-recovery` checks a paused merge, conflicts, restart and stop.
To rerun just these scenarios against an archive, use
`pnpm nx run desktop:native-branch-workflow-ui -- --package "$archive"`
or replace the target with `native-branch-workflow-recovery`,
`native-feature-rebase`, or `native-merge-rebase-review`.
The `bisect-voting` suite runs the same custom-term, unique-result, and
inconclusive-result scenarios as the detached-checkout gate, without
running unrelated checkout and recovery scenarios. Use the complete Git
runtime for the target distribution, including the scripted helper on Git
2.39; a copied executable alone is not equivalent.
The `merge-preview` suite checks a conflict that depends on nested
committed attributes, not the dirty checkout's rules; it also verifies
direction, conflict paths, and unchanged working files and index. Clean
fast-forward and disjoint non-fast-forward fixtures prove previews do not
write source-only files or move refs, then compare actual integration parents,
tree contents and checkout bytes to each reviewed outcome. Run it with
`pnpm nx run desktop:native-merge-preview`.

To check whether the retained reports cover every required Linux runtime
suite for one release candidate, add `--release-matrix` before the package
path. The JSON lists the matching report or `null` for each required
distribution and suite; any missing or failed check causes a nonzero exit.
An isolated lane needs a report that explicitly used isolated Git
configuration. A run with inherited configuration, or one that does not
say which mode it used, cannot qualify that lane.
In `--release-progress` output, an unsatisfied check can include
`closestPassingReport`. It identifies one validated receipt and lists
its missing scenario names and whether its inherited Git context matches.
This is a diagnostic only; separate passing reports still cannot be
combined to satisfy a required suite.
To see the current checklist without building an installer or collecting
reports, run `node tools/report-installed-acceptance.mjs --list-release-matrix`.
The JSON lists each distribution, suite and required scenario. It includes
the focused Ubuntu 24.04 workspace and Git workflow reviews as well as
package startup and GitLab catalogue checks. CI runs the Ubuntu 24.04
workspace, file, and history review groups on separate runners, alongside
the main runtime lane. Each group installs the same checksummed archive
and uploads its own reports under the same workflow attempt. The release
verifier still requires every suite; sharding does not add retries or
allow a partial matrix. This reduces serial wait at the cost of three
additional runner setups. The listing is not acceptance
evidence.
Use the original `report.json` from each passing job. The command does not
check the publisher key or authorize publication.

For a running qualification, use `--release-progress` with the built package
and the same `--reports-dir` arguments. This read-only view accepts empty result
directories and reports how many checks are satisfied, failed, missing
required evidence, or awaiting a final report. It checks the same package and
installed-file hashes, and never treats `progress.json` as evidence. Rejected
reports (for example malformed JSON or a different package digest) are listed
by path and reason under `rejectedReports` without hiding verified results from
other lanes. They do not contribute to any check. Missing reports alone do
not make the progress command fail; a verified failure or a rejected report
causes a nonzero exit even though the JSON snapshot is still available. Use
`--verify-release`, not the progress command, for handoff.

To start or resume one distribution's qualification, generate a plan from
the release checklist instead of retyping its suites:

```bash
node tools/report-installed-acceptance.mjs --plan-release-lane ubuntu 24.04 > noble-all.json
node tools/report-installed-acceptance.mjs --plan-release-lane ubuntu 24.04 \
  "$PACKAGE" --reports-dir "$OLD_RESULTS" > noble-retry.json
```

Without an installer or a suite filter, the plan contains every check
for that distribution. Repeat `--suite NAME` before the optional package
path to request only selected release suites; names not required on that
distribution are refused instead of yielding an empty plan. For a
focused working-tree check on Ubuntu 24.04:

```sh
node tools/report-installed-acceptance.mjs --plan-release-lane ubuntu 24.04 \
  --suite working-tree-recaps --suite discard-large-compact > noble-working-tree.json
```

With an installer and retained reports, it skips only checks satisfied by a
passing installed report for those exact package bytes. Failed, incomplete,
and missing checks remain in the plan. Malformed or mismatched reports stop
planning; keep reports for different installers in separate directories.

If `checks` is empty, there is nothing to rerun in the requested selection. Otherwise,
in a disposable runner for that distribution with the same package installed,
run `node tools/run-focused-installed-acceptance.mjs noble-retry.json "$PACKAGE" "$NEW_RESULTS"`.
Keep the original passing reports and the passing retry reports for the final
handoff; don't submit superseded failures. An empty plan does not qualify any
other distribution or replace `--verify-release`.

If an all-attempts progress file contains superseded failures, keep it for
diagnosis and use its exact matched report paths for handoff. In Bash, with
the progress JSON saved from the same archive:

```bash
jq -e '
  (.rejectedReports | length) == 0
  and (.releaseProgress.totalChecks > 0)
  and all(.releaseProgress.checks[]; .state == "satisfied" and (.report | type) == "string")
' "$PROGRESS_JSON" >/dev/null
mapfile -d '' -t passing_reports < <(jq -j '.releaseProgress.checks[].report + "\u0000"' "$PROGRESS_JSON")
node tools/report-installed-acceptance.mjs --verify-release \
  "$BUILD_RECEIPT" "$PUBLISHER_PUBLIC_KEY_FILE" "$PACKAGE" "${passing_reports[@]}"
```

Run this in a shell that stops on errors (or stop if the first command
fails). The strict verifier reopens the reports and validates the package
and publisher evidence; the progress file itself is not proof.

For a strict offline handoff, check the full matrix and publisher preflight
in one command. Supply the original installed reports, not a prior summary:

```bash
node tools/report-installed-acceptance.mjs --verify-release \
  "$BUILD_RECEIPT" "$PUBLISHER_PUBLIC_KEY_FILE" "$PACKAGE" \
  --reports-dir "$UBUNTU_RESULTS" --reports-dir "$DEBIAN_RESULTS"
```

This emits a JSON summary only after both checks pass. The publisher preflight
uses the exact raw Ubuntu 22.04 environment report selected by the matrix
and checks the same package hash. It neither signs nor publishes files.

During longer runs, inspect the adjacent `progress.json` for the last
completed scenario and elapsed time. The harness replaces it atomically
and logs progress periodically when scenarios finish. It is a progress
snapshot, not release evidence; an interrupted run may leave it marked
`running`. Only a completed `report.json` represents the suite outcome.

For incoming repository links, `incomingDirectActivation` retains the
owned secondary PID, its exit status or terminating signal, and the
primary's private-bus ownership before and after launch when observable.
A nonzero exit or timeout still fails the scenario even if the original
primary survives. This diagnostic does not retry delivery or retain argv.

For the bounded Git LFS counts regression, run
`python3 tools/native_acceptance.py --suite lfs-counts --headless --package "$PACKAGE"`.
Use a disposable runner with a Git LFS that supports `ls-files --json` on PATH,
and add `--installed` when
the exact package is installed there. The owned checkout uses a literal
newline in one LFS path, keeps another file as a pointer, and sets a
nonmatching LFS transfer filter. All counts must still match the checkout
and the read must leave its index and working files unchanged.
For the time-budget regression, use `--suite lfs-snapshot-timeout` instead.
An app-only helper stalls the listing for one owned checkout. The real
Git oracle keeps its original PATH; opening the repository must complete
without waiting for that helper, leave the counts unknown, and preserve the
checkout. A separate held attribute scan must not erase the independently
measured LFS executable version. The saved-open variant requests a snapshot
with version availability unchecked, verifies that the held version helper
never starts, then checks that the normal metadata refresh reports the real
version. An explicit LFS object review still runs its own bounded preflight.
A local controlled comparison injected
270 ms into attribute discovery and 180 ms into the version helper. The
median packaged native open went from 487 to 295 ms across ten samples
per package. This measures overlap under intentionally delayed helpers;
it is not typical startup latency.

For watcher contention, run
`python3 tools/native_acceptance.py --suite watcher-refresh --headless --installed --package "$PACKAGE"`
with the exact package on a disposable runner. Jammy signed-release
qualification runs this check with the stock runtime prerequisites. The app-only Git wrapper
holds one read while real Git deletes a packed checkpoint in the owned
checkout. Git verifies the deletion first; the graph must then remove the
row without a manual refresh. A separate loose-checkpoint deletion must
converge while the native watcher is still delivering a continuous event
stream. The fixture arms deletion only after the WebView observes at least
700 ms of continuous notifications; the report still rejects any gap of
450 ms or more from that window through graph convergence. The
local release matrix requires both checks in one passing Jammy watcher
report. The fixture does not modify Git on the host.

The GitLab suite's initial Connect action is clicked once. A refusal records
the rendered error category, the number of TCP sockets the fixture accepted,
owned HTTPS request counters, and whether the fixture saw a TLS handshake.
Evidence includes only aggregate TCP counts and a bounded
handshake outcome and SSL reason identifier, never credentials or raw
request data. A refusal also triggers one credential-free TLS handshake
against the owned loopback listener to distinguish a fixture outage from
an app-side failure. The app's connection and HTTP request are not retried.
The application distinguishes initialization failure, selected OS
connection failures, and otherwise unclassified connection or response
errors using fixed messages. The report records only the corresponding
allowlisted stage label, not the transport error chain.
Use `--suite gitlab-connect --headless` for that exact UI connection
without the preceding toolkit work or SSH fixture. It checks private TLS,
account identity, token clearing and unchanged Git data. It is a diagnostic
shortcut, not release evidence for the full `gitlab` suite.
Use `--suite gitlab-connect-after-smoke` to preserve the full GitLab
suite's smoke and SSH setup but stop after the first Connect result.
Use `--suite gitlab-connect-refused` to exercise the real native refusal
path against a reserved loopback port with no listener. It requires the
specific TCP message, a cleared token, no HTTP request, and unchanged Git
data. Unlike the intermittent symptom, this test's refusal is intentional.
On Ubuntu 26.04 the installed `9f41ae58` archive passed three fresh
Connect-only runs in 5.3–5.9 seconds each. It also passed both
Connect-after-smoke runs (one socket-traced), so these faster probes did
not reproduce the previous refusal. Their reports are under
`target/local-review/jammy-direct-commit.yyAzpE/`.
An additional traced Connect-after-smoke run with the Ubuntu 26.04
container limited to 1.5 CPUs also passed all 19 scenarios. CPU
contention alone did not reproduce the refusal in this run.
The fixture negotiates TLS in a bounded per-connection worker. A TCP
connection that never starts TLS can no longer stall accepts for other
clients. A local harness regression reproduced the stall with the previous
fixture and verifies that a second, credential-free handshake now succeeds.
This does not establish the cause of the separate Ubuntu 24.04 app refusal.
Against portable build `49318f97a076904bc3bd419b427a76fad5879cb11727676480995725b857e3e4`,
the previous fixture's Ubuntu 24.04 runs failed at initial Connect twice.
A clean run of the same installed package with per-connection TLS passed
all 45 GitLab scenarios. Both failures and the successful run are retained
under `target/local-review/jammy-discard-scope.skNzLH/`.
The next frozen package,
`fe1936f835d964d0b536c2635f1e8199e2369ff0b2443712007042d4bd6d6aad`,
passed all 45 installed GitLab scenarios on the first attempt on every
matrix distribution (Ubuntu 22.04, 24.04 and 26.04; Debian 12 and 13).
See the five matrix logs in `target/local-review/jammy-oversized-discard.A9HBeW/`.
On the subsequent `9f41ae58` build, the two Ubuntu 26.04 refusals had
zero TCP accepts and zero API requests; a later credential-free handshake
still succeeded. The traced rerun passed all 45 scenarios and therefore
did not establish why the earlier attempts failed. These logs are under
`target/local-review/jammy-direct-commit.yyAzpE/`. This archive predates
the application-side error-stage descriptions.

Splitting the inherited Ubuntu 22.04 environment suite into its own
container reduced the measured initial-attempt matrix wall time from
820.2 to 685.4 seconds across these two local runs. No required scenarios
were removed, although the isolated environment suite itself took longer
under contention. `matrix-wall-timing.json` excludes build and retry time;
this comparison is neither a controlled benchmark nor a release ETA.

For Pull scope, Ubuntu 24.04 qualification runs two independent suites
against the installed package:

```sh
python3 tools/native_acceptance.py --suite workspace-pull-upstreams --headless --installed --package "$PACKAGE"
python3 tools/native_acceptance.py --suite pull-submodule-scope --headless --installed --package "$PACKAGE"
```

The workspace suite verifies that a multi-upstream repository is skipped
before fetch, a second repository still advances, and an explicit toolbar
Pull integrates only the displayed branch. The submodule suite enables
Git recursion in a fixture and verifies that Pull records the new gitlink
without fetching or checking out the nested revision. Both use independent
Git reads in disposable repositories.

Use `--suite branch-workflow-ui` to isolate packaged workflow setup,
feature, release, and hotfix operations. The same scenarios run in
`environment`. The harness gives each reviewed Apply a bounded 60-second
window, records its elapsed time, and requires the real Git refs, parents,
tags, and recovery artifacts before declaring success.

Use `--suite hosted-fork-ui` to isolate the real hosted fork UI, restart
recovery, and reviewed clone handoff on an installed package. It uses the
owned CLI provider and local Git only. Controls in the scrolling catalogue
must be painted and hit-testable before the harness clicks them once.

The `file-media` suite runs the same native image and file-content checks
as the full toolkit, including actual WebKit decoding. It centers each row
before its click so a partially clipped row under a sticky heading is not
treated as an available hit target.

Native editor, file-tool, and media scenarios wait for the deferred file
action menu to paint before selecting Preview file content. The harness
captures the enabled control in that wait, verifies its hit target, and
clicks it once; menu loading is not mistaken for a missing action.

## Focused linked-worktree navigation acceptance

From the repository root, the `worktrees` suite runs the normal packaged smoke
checks, occupied-branch navigation, and linked-worktree reviews:

```sh
package=$(task --silent package:deb:path)
pnpm nx exec -p desktop --excludeTaskDependencies -- \
  python3 "$PWD/tools/native_acceptance.py" --suite worktrees --headless --package "$package"
```

The same cases are included in `full` and `environment`. They create only owned
temporary linked checkouts and dirty tracked/untracked files. Cancel must leave
both checkouts unchanged. A real double-click in the graph's branch column must
offer explicit navigation. Accepting it must open the registered owner on its
branch, without detaching HEAD or changing Git data, using its exact path with
Unicode, a tab, an embedded newline and a trailing space. A real Git ownership change
after review must be refused, without a fallback checkout. Retained evidence
includes both checkouts' HEAD/ref/config/index/file hashes and before/after Git
status, resolving each linked checkout's actual index rather than treating its
`.git` pointer file as a directory. No personal repository is used, and the
driver uses a private Xvfb display and session bus. The installed Jammy
`environment` release gate now requires all four branch-navigation
receipts, including the graph double-click assertion, from the exact
candidate package.

For Repository Files deletion and restart recovery, run `--suite discard-deletion`
with `--headless`, `--package` and `--expect-package-sha256`. In the linked
checkout it deletes one nested binary, terminates the owned app process, and
recovers the bytes through Recovery History after relaunch. The primary
checkout has a staged change and a different file at the same relative path.
The test compares both indexes and HEADs and verifies capture isolation.
`linkedDiscardRestart` records both process IDs and the sibling footprint.

For the lock and registration review openers, `report.json` includes bounded
`worktreeReviewInput` traces. They show trusted input, focus, and whether the
menu or dialog was present. A timeout waiting for the reason field alone
does not establish that the lock dialog opened. The trace never retries an
activation or relaxes the existing assertions.

After the [Ubuntu 26.04 lock-review timeout](https://github.com/Git-Khronos/Git-Khronos/actions/runs/46867088034/job/143412086796),
19 local runs used the exact failing and succeeding CI archives. The lock
scenario passed every time; four runs then failed to open the registration
review. One trace captured a trusted click on the expected item with the menu
still open and no review. A renderer regression test independently reproduced
that symptom by replacing the repository snapshot before the menu handled the
click. Review opening now accepts an unchanged worktree in the same live menu
after a refresh, without allowing stale actions to unlock anything. The trace
does not prove the cause of the original hosted timeout. Local receipts are
under `target/local-review/worktree-focus-edb0ba44/`.

Local package `8ac462f068de8c18caf78a9b82e7622840fdcb6d080bcd96ab1f71ffda68cbab`
passed all 23 extracted-package `worktrees` scenarios, including
opening the registered owner by double-click without detaching either HEAD.
The run is under `target/local-review/commit-rewrite-responsive.ZsCTuj/baseline-worktree-results/`.

The separate `first-status` suite holds Git's first complete file scan in an
owned checkout. It checks that history is usable while file counts remain
unknown, then releases the read and verifies the exact staged and unstaged
line recaps without changing either the index or the files. To run it, use
the command above with `--suite first-status`.

The same suite moves HEAD on the same branch during a held native scan.
An ordinary snapshot retries; an anchored first-status read instead
refuses the stale checkout. A separate unanchored snapshot can then
recover the new HEAD and file counts. The fixture checks that the app did
not modify Git state or the worktree.

Read-only completion observations are not mutation retries. In particular,
partial-discard refusal acceptance waits for the confirmation to close and the
exact native refusal to render before checking file/index/recovery invariants;
diff disappearance alone cannot complete that gate. Regression tests evaluate
that predicate against pending, unrelated and hidden feedback using the already
required Node runtime. No native write is replayed and no timeout is increased.

## Focused incoming-link restart acceptance

Use `--suite incoming-links --inherited-git-environment --headless --package "$package"`
with `tools/native_acceptance.py` to isolate existing-process delivery and a cold
start from a saved workspace. The restart must render the expected repository
and commit, not merely any graph rows. An owned missing-object control proves
that ordinary Git would call its configured helper; guarded restoration and
patch inspection must not call it. A timeout retains the failing view before
fixture cleanup reopens the original repository. On a disposable installed
runner, add `--installed` to check the same package bytes used by the full suite.

Direct and desktop-scheme delivery must leave the original PID owning the
fixture's private session bus. If a candidate PID disappears or changes
executable between procfs reads, the report keeps that observation separate
from live application processes. A short read-only settling window can
recheck a non-owning direct child on the same bus. The original and settled
observations are both kept. A persistent second process, unrelated process,
unreadable candidate, or changed bus owner still fails. This never resends
a desktop activation.

## Focused publisher trust acceptance

For an offline updater UI and native-policy check, use
`--suite application-updates --headless --package "$package"`. Set
`GIT_KHRONOS_NATIVE_EXPECT_UPDATE_TRUST=1` when the package was built with the
publisher public key; without it, the suite expects the unconfigured-trust
refusal. This checks the running version, default-off preference, and absence
of an installable offer, not a live download or an update installation. The
broad signed-release evidence gate still requires its complete environment suite.

## Prerequisites

- the pinned Node, pnpm, and Rust toolchains;
- `task`, `dpkg-deb`, Python 3.11+, Git, Git LFS, and OpenSSH;
- `readelf` (binutils) and a C compiler for release ABI/package regressions;
- `openssl` for the owned GitLab HTTPS test fixture;
- `fakeroot` for the package regression suite's private dpkg ownership checks
  (not required for normal application use or installation);
- `tauri-driver 2.0.6`, `WebKitWebDriver`, and Xvfb plus `libXtst` for headless
  right-click scenarios;
- `dbus-daemon` and `dbus-send` for the owned private session bus and restart checks;
- `desktop-file-utils` (`desktop-file-validate`, `update-desktop-database`) and
  `libglib2.0-bin` (`gio`) for full/inherited-environment incoming-link checks;
- the Linux libraries required by Tauri and WebKitGTK.

Missing prerequisites are failures. The harness never reports a skipped native
suite as a pass.

For headless context-menu scenarios, WebKitWebDriver's right-button release can
produce a spurious primary click. The harness therefore sends one XTEST right
press and release only to its own live Xvfb display, after checking the exact
extracted application PID and the visible window under the pointer. It verifies
both trusted events and never injects into an inherited desktop display. Visible
runs continue to use WebDriver input and fail if it does not deliver a proper
right-button release. These checks do not modify application menu behavior.

Application restart checks verify that the private single-instance bus name belongs
to the owned executable's PID before closing it. They wait for both process exit and
bus-name release before launching one new WebDriver session. A timeout or different
bus owner fails the check without retrying a session creation whose outcome is unknown.

Read-only WebDriver readiness polls cap each HTTP request by the time
remaining and reject a late positive reply. Opening repository management
from the restored toolbar uses the same deadline for readiness and click.
Only a structured stale-element refusal permits a fresh lookup and click;
a timed-out or lost click reply is never replayed.
For explicit catalogue navigation, the harness waits for one visible,
enabled replacement within the remaining deadline after that refusal.
It does not dispatch another click if multiple controls match. Provider
connections, reconciliation, and fork submissions do not use this recovery.
Both the release `gitlab` suite and the focused `gitlab-fork-ui` suite
detach a harness-owned inert button and check that the real WebDriver stale
response leads to exactly one click on its replacement. This probe never
calls GitLab.

Linux bundling also prepares `rust-dependency-notices.json.gz` from locked,
offline Cargo metadata for Tauri's explicit target triple. It includes the
conservative normal/build dependency closure, upstream notice text/hashes and
versioned source locations, with separately marked project-authored source
availability where explicitly reviewed. It is not an exact linked-artifact
SBOM or a legal approval. Missing or changed license provenance fails bundling.
The Debian verifier rejects a missing, corrupt or mismatched catalog; rebuild
with `task package:deb` if the generated copy is absent or differs. Existing
curated notices remain alongside it. `desktop:package-test` covers collection,
generation and private Debian payload/cache regressions without installing.

The package also carries `frontend-dependency-notices.txt.gz`: Angular's
production-generated notice bytes, followed by the explicitly reviewed full
dialog-plugin terms omitted from that package's SPDX-only published notice.
The generator verifies the package/lock/source identities and retained hashes;
the Debian verifier rejects missing, corrupt or mismatched frontend notices.
The generated file alone is not an exact frontend SBOM or legal approval.

Before creating the candidate checksum manifest, the release workflow
checks the exact Debian file and its two compressed notice members against
the build receipt. Run the same offline check on stable local copies with:

```sh
node tools/check-debian-notice-inventory.mjs "$deb" "$receipt" "$source_cdx"
```

Use the **source** CycloneDX scan from this candidate, not the archive
scan. Each versioned Cargo and emitted npm identity must match a library
component's ecosystem, name, version and package URL. Extra source-only
components are expected. The checker verifies Rust registry and toolchain
notice text hashes; it does not treat the toolchain or an embedded frontend
helper as another registry package. Retain the output digests and counts
alongside the separate linkage and source-availability review for #8.
Use the [independent review worksheet](debian-candidate-review.md) to
join the exact packaged catalog to the builder's path-free evidence.

The link report names registry crates in three disjoint groups:
`positiveRegistryOrigins`, `registryInputsWithoutRange` and
`registryNoticesWithoutArchive`. Only the first group contributes Cargo
components to the artifact inventory. Replaying the archived compiler
messages, maps, packaged executables and catalogs for local builds
`13114b54…` and `34416b14…` yielded the same 166, 239 and 54 identities
respectively. The older `8e09c187…` report lacks the required text-section
digest and offset and was not used. Logs and offline worksheet rehearsal:
`target/local-review/reviewer-8-CzZMhj/`. This is not a publisher review.

For the Cargo registry catalog, the checker compares a single SHA-256
over the reviewed package and notice records. A changed dependency,
license, file set or origin requires a fresh comparison. **Do not copy
the reported digest into the checker.** Reconstruct the expected rows
from the target-specific package selection, lockfile-verified crate
archives, reviewed exceptions and supplemental file list. Check the
manifest's license, each upstream file hash and any separate provenance
fields against those sources. Diff the rows with the previous review
before updating `releasePins.registrySha256`.

The canonical form is one compact UTF-8 JSON array per notice:
`[name,version,license,source,metadata]`. Metadata includes every notice
field except `text`, whose SHA-256 the checker recomputes. Sort object
keys recursively and sort the resulting lines in JavaScript string
order. Use LF after every line including the last. The order of crates,
notices and object keys in the shipped catalog does not matter.

With the fourth argument (the private link report), run on the trusted
builder before removing Cargo registry caches. This mode needs Python
3.11+ and the release checkout. It checks every registry library reported
by Cargo, including libraries without their own linker text ranges. The
separate `registrySources` result covers **all** registry packages in
the Linux catalog. Offline locked metadata locates the builder's unpacked
source and corresponding cached `.crate` files. Missing sources, archive
hash changes and unpacked file differences fail the check. Only the
regular root `.cargo-ok` marker is exempt from file comparison.

The fourth argument also requires `launcher-lines.json` beside the private
report. The Jammy evidence runner requests line tables for the final Rust
target and a private LLD reproduction archive. The build replays only its
**own fresh inputs**: never pass downloaded or untrusted linker arguments
to `report-launcher-lines.py`. The first link must reproduce the pre-bundle
executable byte for byte. Removing only the strip option must preserve the
address, size and digest of the entire text section. Only then does
`addr2line` inspect the remaining ranges. Keep the archive, paths, private
reports and debug data out of release assets.

`link.launcherLines` partitions the existing unattributed byte count by
the number of Rust source lines reported per address: one, multiple
(inline frames), or none. It reports source file counts and registry
identities, not host paths. Do not add these bytes to the other coverage
categories, infer authorship, or remove notices based on missing frames.
File-only guesses, zero line numbers and symbol names are not source lines.
Review changes to the compiler's remapped source paths on toolchain updates.

`link.launcherLines.objects` groups those same ranges by the SHA-256 of
the direct object supplied to LLD. Before removing the strip option, the
builder matches the original and replayed map rows, checks the response
file and verifies that the compilation unit's output and Cargo's release
executable are the same file. Each group reports total ranges and bytes
plus the count and size of **whole ranges** without source lines. The
latter is a subset of `bytes.unknown`, which also counts individual bytes
within partially covered ranges. These are physical input identities,
not claims that the launcher authored every inlined instruction.
Older reports without object records cannot establish this association.

The fourth argument also requires a fresh report with renderer ranges.
Collect it before pruning the Tauri build outputs; older reports without
these ranges cannot qualify. Keep the matching browser directory and stats
through verification. The checker reads the compressed ranges from the
packaged executable and compares the decompressed bytes by file type,
digest and multiplicity with the standalone JS and CSS outputs, the SVG
icon and the packaged form of `index.html`. For the entry point, reproduce
only the reviewed document envelope, whitespace changes and style nonce
placeholder. Inline CSS, script bodies and asset references must still
match byte for byte. Regenerate reports that recorded only JS and CSS.
Review new asset types and changes to HTML serialization before accepting
them; do not strip markup or ignore inline code to make a mismatch pass.
This does not prove runtime URL mappings. Three-argument archive replay
does not run this check.

On the trusted builder, a fifth argument updates the **freshly scoped**
Syft artifact inventory in place before checksumming. Start each replay
from the original scan, not an already enriched copy:

```bash
node tools/check-debian-notice-inventory.mjs "$deb" "$receipt" "$source_cdx" \
  "$private_link_report" "${deb%.deb}.cdx.json"
```

Three- and four-argument checks remain read-only. Only after verification
does the builder add the executable and compressed notice hashes, registry
libraries with positive linker text ranges and production renderer inputs.
The inventory retains the scanner entries and incomplete composition.
Evidence properties distinguish the two kinds of library and reference
the relevant payload files. They do not establish direct dependency edges
or prove unlisted code is absent. Keep the raw link report private.

The fifth argument also requires the two Jammy amd64 startup objects to
match `tools/jammy-startup-pins.json`. A package or source revision change
blocks candidate inventory generation even if the object is unchanged.
Do not downgrade the builder or regenerate pins from the link report.
Use the [signed archive procedure](provenance/sources.md#debian-startup-objects-8)
to review new revisions first. The four-argument check still reports
the observed origins without asserting that their sources were reviewed.
The executable's `gk:debian:startup:` properties record build inputs, not
installed dependencies or a claim that upstream texts are bundled.

To update `releasePins.registrySourcesSha256`, independently obtain the
reviewed archive bytes for each catalog entry and compare their SHA-256
values to the crates.io entries in the root Cargo.lock. Sort compact
JSON lines `[name,version,lowercaseSha256]` by byte value and hash the
UTF-8 stream including LF after each line. Do not derive the reference
from the builder cache alone. A three-argument inventory replay checks
neither the builder sources nor the linked inputs.

For the toolchain, the checker additionally requires the exact file set,
hashes, compiler release, commit and corresponding source URLs recorded
or derived from `tools/rust-toolchain-notice-pins.json`. Use the checker
and pins from the candidate's source revision. When updating
`rust-toolchain.toml`, independently verify the new compiler distribution,
compare `rustc -vV` with its release identity and review the SHA-256 of
`COPYRIGHT-library.html` and every companion text under
`$(rustc --print sysroot)/share/doc/rust/licenses/`. Update the pins
from those distribution files, not from the package under review.

For private Linux link evidence, also review the pinned sysroot archive
digests against the corresponding compiler distribution. The link report
attributes matching archive members by map line, separately from Cargo
origins. For Jammy, also review the two distribution startup objects
(`Scrt1.o` and `crtbeginS.o`) under `link.startupOrigins`. The collector
resolves the actual map paths, checks local drift against dpkg's manifest,
and records the object SHA-256 and installed binary and source package
versions. Match these against the distribution's source archives and
notices independently; local package ownership alone does not establish
source availability. Unattributed text ranges are not evidence of absence.

Review `link.textBytes` alongside the range counts. The registry,
workspace, toolchain, startup and unattributed input sizes plus `gaps`
must sum to the reported ELF `.text` size. On the amd64 Jammy build the
collector now records the section file offset and SHA-256. The builder
replay checks the same bytes in the Debian payload and reports
`link.textSha256`. Both passes require each input to start at the next
aligned address specified by LLD, with only `0xcc` fill between inputs
and no trailing bytes. If that convention changes, inspect the new map
and executable before accepting a different rule. Regenerate private
reports missing the section digest; do not infer it from the package.

Gaps remain separate from attributed inputs. Investigate unidentified
inputs independently; a workspace input does not establish that all
inlined code was authored locally. Keep object paths and symbol names
out of the uploaded coverage report.

`link.workspaceArchives` counts distinct local Rust archive identities
checked against the source inventory, not just those with a separately
attributed text range. The pinned Syft scanner reports these as Rust
libraries from `/Cargo.lock` without a registry package URL. When changing
the scanner or workspace, check these fields as well as registry package
URLs. A matching name in a nested lockfile does not establish coverage.

The same root check applies to registry crates and emitted npm packages.
For each exact package URL the scanner must also identify the expected
package type, lockfile cataloger and at least one root location:
`/Cargo.lock` for Rust or `/pnpm-lock.yaml` for npm. Check these fields
on the same component. Locations from other components do not count.

For the renderer, `tools/frontend-notice-pins.json` identifies the
reviewed production package set. A dependency or bundling change that
adds, removes or changes an emitted package requires a fresh review:

1. Compare the production output metadata with the versioned identities
   and the lockfile. Check the SHA-512 integrity of each upstream npm
   tarball before reading its package manifest and root license file.
2. Record the manifest's license declaration, the selected tar member
   and SHA-256 of its UTF-8 text with surrounding whitespace stripped.
   Keep internal whitespace intact. Review multiple license choices;
   the current Tauri API block uses `package/LICENSE-APACHE-2.0`.
3. Hash the vendored helper's original bytes under its parent identity.
   For the dialog plugin, independently check the full supplement from
   `packaging/licenses/reviewed-frontend-notices.json` and both retained
   license files. The digest covers the complete appended supplement
   including its two leading newlines and final newline, but not the
   subsequent version inventory.
4. On the release builder, retain the exact `browser-stats.json` recorded
   as `outputs.frontendStats` in the package receipt. For each npm input
   with positive `bytesInOutput`, compare the installed source bytes with
   the corresponding member of the integrity-verified upstream tarball.
   Use the package root after the final `node_modules/`, not the pnpm
   peer directory. Check every physical copy; reject differences even
   between two installations of one version.
5. Derive `sourcesSha256` from the upstream bytes. For each distinct
   `name@version/package-relative-path` write that key, one space,
   lowercase SHA-256 of the unmodified member and LF. Sort by key
   (JavaScript string order), concatenate the UTF-8 lines and hash with
   SHA-256. Review changes even when versions are unchanged: importing a
   different submodule can change the set of attributions.

The private-link invocation checks that source digest and the receipt's
metadata hash together. A rebuild with the same dependencies is not a
substitute for the original metadata. Older receipts without that hash
can still be used for artifact-only comparison, not for this builder
check. This checks files on disk against reported contributions, not
the complete transformation from source to machine code.

The checker accepts reordered whole package blocks. It does not infer a
new version from a matching license or treat a matching hash as approval
of a license choice. Do not refresh pins from an unverified output.

The separate `desktop:test-ssh` target requires `/usr/sbin/sshd`, or an absolute
`GIT_KHRONOS_SSHD` path to an already available OpenSSH server. A private extracted
package prefix is supported: keep `usr/lib/openssh/sshd-session` and `sshd-auth`
beside `usr/sbin/sshd` in that prefix. The test selects those helpers explicitly,
uses an ephemeral loopback listener and private keys/trust files, and does not
require installing or reconfiguring the host's SSH service. A missing prerequisite
is not an application transport regression or a successful qualification.

## CI Rust build footprint

The static and behavioral jobs run in parallel, in independent checkouts. The
static job verifies production renderer budgets, generated IPC, TypeScript, and
Rust formatting/lints. The other job runs the workspace tests and focused
integration fixtures. The existing aggregate check requires both jobs and the
Chromium matrix to pass. Each job builds serially with line-table debug information for Cargo's
`dev` and `test` profiles. This retains source-line backtraces without full type
and variable debug information. It does not disable debug assertions, overflow
checks or tests. Local developer defaults and the packaged release profile are
unchanged. See the [Cargo profile reference](https://doc.rust-lang.org/cargo/reference/profiles.html).

The behavioral job keeps the `checks-line-tables-v1` cache prefix, and the static
job uses `static-line-tables-v1` so their compiled targets do not compete for
the same cache entry.
The [Rust cache action](https://github.com/Swatinem/rust-cache) includes Cargo
environment values in its cache identity. Disk availability is recorded before
verification and after releasing checked desktop artifacts. A CI disk-exhaustion
failure is retained as a failed build; it is never reported as passing tests.

## Durable local validation

For a long-running Linux validation command, run the existing Nx targets through
the owned-process wrapper from the repository root:

```sh
mkdir -p target/validation-runs
node tools/run-validation.mjs start target/validation-runs/my-source-check run-many --targets=test,check --projects=desktop --parallel=1 --skipNxCache --output-style=static
```

Use a new run directory every time. The launcher prints a runner PID only
after the worker exclusively creates the directory and writes
`preparing.json`. An existing directory or a missing parent makes
`start` fail immediately, without changing any existing evidence. The
worker goes on to record `started.json`, `output.log`, and a terminal
`result.json`. Use `node tools/run-validation.mjs status <run-directory>`
to distinguish preparation, a running command, and a finished run.
See `node tools/run-validation.mjs --help` for examples. A leading
`desktop:e2e` is shorthand for `run desktop:e2e`; the receipt records the
expanded command.
Use `node tools/run-validation.mjs wait <run-directory>` to wait for an
existing run and return its exit code. Interrupting this observer does not
cancel the detached run. A missing or unverifiable run is not a pass. A stopped
run without a result reports whether the boot differs, the process is no
longer live, or its PID has been reused. It does not infer why it stopped.

For uncommitted changes, opt in to an end-to-end checkout comparison:

```sh
node tools/run-validation.mjs start target/validation-runs/guarded-renderer \
  --guard-source desktop:e2e -- --workers=3
```

Use a run directory outside the checkout or ignored by Git. The guard
compares Git-visible file paths and bytes, executable bits, symlink text,
HEAD, and branch at the start and end. A different or unreadable final
fingerprint prevents an otherwise passing command from being reported as
a pass. Ignored files and edits reverted before the final check are not
covered; use `--snapshot REF` for a run isolated from live checkout edits.

A named validation that includes `desktop:e2e`, `desktop:e2e-quick`, or
`desktop:e2e-webkit` (directly or via an explicit `run-many --targets` list)
also writes optional
`renderer-progress.json` once Playwright knows the test plan. The status
command reports how many distinct tests have returned a result, total
attempts including retries, and the latest outcome for each counted test.
Use `testsRemainingToReport` and `reportedPercent` for case-count
progress; a reported test can have failed or be awaiting a retry.
`reportedPercent` is null when no tests were planned. This is not an
ETA or a pass result.
The wrapper chooses an available loopback port for these renderer runs
unless `PLAYWRIGHT_PORT` is set, and records the chosen port in the receipt.
Named validation never reuses an already running server, even if the parent
shell has `PLAYWRIGHT_REUSE_SERVER=1` set for interactive testing.
Parallel runs therefore need not share the default Playwright port.
Port isolation does not isolate CPU or memory. On a busy WSL2 host,
complete the optimized Rust package build before running a broad renderer
suite. If the development server misses its startup deadline or tests time
out during setup, retain that failed run and rerun in a separate evidence
directory with `--workers=1` after the build ends. Increasing
`PLAYWRIGHT_SERVER_TIMEOUT_MS` only changes the server startup deadline,
not individual test timeouts.
Use `activeAttempts` and `oldestActiveAttempts` to tell what is still running
before the next test result arrives. The latter lists up to five spec
basenames with attempt start times and source line numbers when available;
it does not include test titles or absolute paths.
These are observations, not a percentage of release readiness or a
prediction of the end time. If the runner stops without a result, status
keeps its last valid snapshot for diagnosis; any active attempts shown
there were active at the snapshot time, not necessarily still running.
`result.json` and the retained test report remain the authority. A custom
`--reporter` override can omit this file.

`recentFailureLocations` lists up to eight latest failed or timed-out
cases by spec basename and line. A successful retry removes its previous
failure from this list. Use it to locate cases without opening traces
for every test; the field does not contain error messages or test titles.

For startup overhead, compare `beforeFirstTestMs` between comparable
runs. It measures from loading the Playwright configuration to the first
test attempt, including test discovery, dev-server startup or reuse, and
worker setup; it is not a server-only timer. If no test starts, this field
is absent.

To investigate slow runs, inspect `slowestSpecsByAttemptTime` in
`renderer-progress.json`. It lists up to five spec files ranked by the
sum of their completed test-attempt durations, including retries. These
times can overlap across workers and exclude server startup, so they are
useful for profiling, not as elapsed time or a release ETA.
Each listed spec also reports its number of timed attempts, longest
attempt, and that attempt's source line when available. This distinguishes
a large group of ordinary tests from one slow case. To rerun a case by
that location, use:

```sh
pnpm nx run desktop:e2e -- e2e/renderer/branch-panel-interactions.spec.ts:381 --workers=1
```

The source line belongs to the tested checkout and may move after edits.
The latest full three-worker run passed 2,816 cases in 40 minutes 37 seconds;
the top two specs by summed attempt time were `graph-columns.spec.ts` and
`workspace.spec.ts`. The four CI lists resolve to 704 cases each and cover
the same suite without overlap (`renderer-shard-resolution/` in the local
qualification evidence). That shows balanced case counts, not equal shard
runtimes or a hosted CI speedup.

The graph-column suite now seeds the initial layout before the first app
navigation, without reseeding on a persistence reload. All 270 cases
still ran and passed. Its summed attempt time dropped from 1,091 seconds
in the two-worker full renderer run to 910 seconds in the two-worker
isolated rerun. Those are different run scopes, so the observed reduction
is not a guaranteed speedup for the entire renderer suite.
The layout probe also measures each heading and row cell once per check,
then reuses the rectangle for visibility and alignment. All 270 column
cases and four layout-readiness cases passed a guarded three-worker run
(`graph-layout-single-snapshot/`), including the negative geometry checks.
The graph-column cases used 1,052 seconds in aggregate across the workers;
this focused run was not a controlled speed comparison with the full suite.

A subsequent isolated run identified the partial-column assertion as its
longest test attempt (31.4 seconds). The eight independent column orders
now run separately while each still changes between both scroll modes and
checks every separator. All eight passed in 14.1 seconds of test time with
three workers. The updated CI lists cover 2,823 cases without overlap; each
shard gets two of the partial-column cases and 705 or 706 total cases
(`renderer-partial-columns-split/`, `renderer-shard-resolution-after-column-split/`).
The four window-resize orders in both scroll modes were also split into
eight independent cases. The combined graph-column suite passed all 284
cases in a guarded three-worker run (`renderer-graph-column-split-full/`).
The longest attempt was 16.7 seconds, down from 31.4 in the earlier
isolated run. These observations show smaller individual cases, not a
reduction in total graph-suite or hosted CI runtime.
The final CI test lists resolve all 2,830 cases exactly once, with
707–708 tests per shard. Each shard receives two partial-column cases
and two window-resize cases (`renderer-shard-resolution-after-resize-split/`).



SIGINT or SIGTERM to that verified runner interrupts its owned command group,
waits for cleanup, and records the interruption instead of abandoning children.
Commands get a separate process group; unrelated groups are outside cleanup
scope. Descendants that deliberately leave that group are not chased. This is
validation tooling, not a way to manage personal applications or arbitrary PIDs.
For Playwright, also select a fresh, run-specific `--output` directory to avoid
two runs deleting one another's traces. Do not overlap timing-sensitive suites
with a compiler or a second browser suite.

For a renderer release check, pin the app and test files to the same commit:

```sh
PLAYWRIGHT_PORT=4284 node tools/run-validation.mjs start \
  target/validation-runs/renderer-candidate --snapshot HEAD \
  run desktop:e2e --skipNxCache --output-style=static -- --workers=2 --retries=0
```

Choose an unused port and a new run directory. Snapshot mode resolves the
ref before detaching and exports that commit under the run directory without
registering a worktree. It includes neither uncommitted tests nor untracked
files. The runner installs the snapshot's locked dependencies from the local
pnpm store and makes Playwright start its own server. If dependencies are
missing from the store, setup fails rather than using the live checkout.
`preparing.json` records the pinned commit during setup; `started.json`
means Nx actually started, and both receipts identify the isolated directory.
Use normal mode for Git-history-dependent targets such as `nx affected`.

When an Nx snapshot finishes, including a build-only snapshot, the runner
removes its `node_modules`, Angular/Nx caches, and on Linux, the Cargo
intermediate directories under its own snapshot. It skips symlinks and mounted
cache paths. The exported source, retained packages, build
outputs, receipts, logs, traces, and screenshots are kept. To remove these
caches from a legacy finished snapshot with matching ownership receipts, use
`node tools/run-validation.mjs reclaim <run-directory> --completed`.
After a reboot, reclaim stranded renderer caches
with `node tools/run-validation.mjs reclaim <run-directory>`. This requires
a renderer snapshot receipt from a different boot and refuses a live run.
It also works if the reboot interrupted dependency setup, before a browser
or renderer server started. Use `reclaim <run-directory> --discard-worker-scratch`
to also remove provisional Playwright worker directories after a verified
previous-boot interruption. For runs against the live checkout, this option
removes only that run's worker scratch; it never touches checkout caches or
exported traces.

A new validation snapshot needs at least 2 GiB free on the filesystem
holding its run directory before it exports source and installs dependencies.
This is a start check, not a quota for retained test evidence.
Use `task clean:archives -- --inventory` to see which historical archive
groups actually occupy the most disk space. It reports allocated space,
not a list of files safe to remove. Unreadable paths are reported as an
incomplete inventory; the command never deletes files.
To inspect one group without scanning unrelated runs, use
`task clean:archives -- --inventory --group updater/jammy-builder`.
Archive cleanup skips caches backed by or containing a mount below the
checkout and refuses to remove anything if it cannot read the mount table.

For a smaller cleanup, use `task clean:incremental` to preview just the
local Rust incremental cache. After stopping Rust builds and tests, run
`task clean:incremental -- --apply`. This keeps compiled dependencies,
release bundles and reports.

To reclaim all of the main checkout's regenerable Rust debug output, stop
active builds and run `task clean:debug`; release bundles and reports are retained.
The task refuses a redirected debug path or a mount inside that cache.
Avoid the broader `task clean` when keeping packages or local evidence.

Local Linux packaging refuses to start with less than 12 GiB available on the
Cargo output filesystem or less than 2 GiB available in the checkout. With
an external Cargo target, package staging under the checkout’s `target`
folder is also checked for 2 GiB of headroom. The temporary directory
(`TMPDIR` if set) must have 2 GiB available too. The packager removes Rust
intermediate caches from
its known isolated qualification layouts on completion or ordinary failure;
a normal checkout or explicitly configured shared Cargo target is left alone.
Mounted directories below an isolated checkout are also left alone, including
bind mounts nested within otherwise disposable caches.
Package files, verification receipts and reports are kept. An abrupt host stop
can still leave temporary caches behind.

For Jammy qualification, archive the verified package, its checksum, source
identity, logs, and reports—not the per-run Cargo target, package registry,
pnpm store, or renderer caches. Reuse a shared cache outside the evidence
directory when the host and toolchain are compatible. To reclaim old caches
from the known archived Jammy layout, stop qualification jobs and run:

```sh
task clean:archives                        # Preview eligible caches (seven days old)
task clean:archives -- --apply             # Remove only the listed regenerable caches
task clean:archives -- --older-days 1      # Preview a shorter retention window
task clean:archives -- --explain          # Show why known runs are retained
task clean:archives -- --sizes            # Measure only caches eligible for cleanup
```

`--sizes` is a read-only preview of allocated cache usage, not a guarantee of
how much free space deletion will recover when files are shared.

The cleanup skips a held package build lock, symlinked paths, and paths with
mounted directories. For older archives without a Cargo cache tag, it requires
a matching archived Debian package checksum. Release bundles, source snapshots,
screenshots, and logs are excluded. These commands free space inside Linux; they do not
shrink the WSL virtual disk file on Windows.

The lightweight lifecycle tests include the actual CLI with a private fake
package-manager executable; they never change the user's PATH or launch a build:

```sh
pnpm nx exec --projects=desktop --excludeTaskDependencies -- node --test "$PWD/tools/owned-command.test.mjs"
```

`desktop:owned-process-test` runs the same lifecycle regressions, and
`desktop:graph-test-typecheck` strictly checks all `graph*.ts` renderer test
files without emitting output. Both are dependencies of `desktop:test` so they
also run through the ordinary test gate. The graph check does not claim to type
check unrelated renderer journeys.

### Optional native TypeScript check

For local graph-test type checking only, run:

```sh
pnpm --package=typescript@7.0.2 dlx tsc --project tsconfig.graph-tests.json
```

This downloads the pinned CLI into pnpm's external cache without changing the
workspace dependencies or lockfile. In three runs per compiler on the same
checkout (excluding installation), the median was 0.97 s on 7.0.2 and 4.29 s on
6.0.3; both passed. That is not an Angular build or browser-test benchmark.
Keep the normal Nx gate on the workspace compiler: Angular 22
[requires TypeScript 6.0.x](https://angular.dev/reference/versions).

## Nx targets

Production builds bound both sets of startup assets. The initial renderer
uses the Angular warning limit; initial assets plus the immediate workspace
import, authentication listener, and their static dependencies must stay
at or below 1.40 MB. Optional
dialogs are excluded. The build writes the breakdown to
`dist/apps/desktop/initial-renderer.json` even if either limit is exceeded.

```text
pnpm nx run desktop:package-deb
pnpm nx run desktop:native-smoke
pnpm nx run desktop:native-application-updates -- --package "$archive"
pnpm nx run desktop:native-full
pnpm nx run desktop:native-performance
pnpm nx run desktop:test-lfs
TMPDIR=/tmp pnpm nx run desktop:test-signing
```

The focused updater target tests the extracted package's update UI and
trust boundary without installing it. Actual automatic installation and
restart have a separate disposable installed-package qualification.

For local renderer changes, start with just the affected spec:
`pnpm nx run desktop:e2e -- e2e/renderer/worktree-move.spec.ts`.
For a feature that spans multiple specs, use
`pnpm nx run desktop:e2e:<profile>`:

| Profile | Renderer coverage |
| --- | --- |
| `worktrees` | Linked worktrees, occupied-branch checkout, submodule review |
| `submodules` | Submodule review, commit ID filtering and guarded management actions |
| `working-files` | File editing, draft recovery, external file tools, line counts, working-tree actions, discard and recovery |
| `recaps` | Staged and unstaged additions/deletions, refresh races, and compact headers |
| `editor` | File editing, draft recovery and external file tools without the other working-tree cases |
| `discard` | Discard review, recovery, and whole-file, hunk, and line action lifecycle |
| `branches` | Branch navigation, scoped reference actions, branch workflows |
| `reference-actions` | Tag and remote-branch actions, stale reviews, and deferred focus |
| `sparse-checkout` | Sparse toolbar, exact directory and index review, disable review, and paths left outside the selection |
| `stash` | Stash creation, review, restoration and deletion |
| `transport` | Fetch, pull, push, remote cleanup and authentication UI |
| `gitlab` | Catalogue, clone, fork browsing and creation |
| `graph` | Representative graph layout, connectivity, delayed rendering, scrolling and virtualization |
| `history` | History search, paging, blame, comparison and replay |
| `workspace` | Repository workspace, tab and sidebar interactions |
| `menus` | Main and workspace menu keyboard order, deferred loading, dismissal and focus recovery |
| `keyboard` | Command palette, shortcut reference and review-dialog keyboard handling |
| `updates` | Application updater UI |

Pass Playwright options after `--`; otherwise Nx can consume options such as
`--project`. For example, list the working-files cases or run only that profile
in WebKit:

```sh
pnpm nx run desktop:e2e:working-files -- --list
pnpm exec node tools/check-renderer-browser.mjs webkit &&
  GIT_KHRONOS_RENDERER_WEBKIT=1 pnpm nx run desktop:e2e:working-files -- --project=webkit --workers=2
```

The preflight checks that the installed WebKit revision matches Playwright and
launches successfully, before starting the Angular server or running tests.
After a Playwright upgrade, run `pnpm exec playwright install webkit` if the
preflight reports a missing browser.

If a local profile fails, append `--last-failed` to the same command to run
only the failed cases. Playwright reads the failure list from the previous
run's output directory; reuse that directory and avoid running another suite
into it first. This does not replace a clean full-profile run.

Use `-- --grep='test title'` to narrow further. Profiles group renderer specs,
not all dependencies of a code change.
For shared UI or IPC changes, include adjacent specs or use the full suite.

To plan or run checks based on changed files:

```sh
pnpm test:changed                           # Preview staged, unstaged and untracked changes vs HEAD
pnpm test:changed --base origin/dev         # Compare with the local tracking ref; does not fetch
pnpm test:changed --staged                  # Select from the index; execution still uses working files
pnpm test:changed --run                     # Run the selected local checks
pnpm test:changed --run --no-batch-renderer # Debug profiles with separate browser servers
pnpm test:changed --run --renderer-grep "copies the searched path"
pnpm test:changed --run --webkit --workers=4 # Opt into WebKit and override browser workers
pnpm test:changed --run --native-package "$archive" # Also run mapped packaged scenarios
```

For branch-picker and diff renderer changes, the planner selects the
dedicated `desktop:e2e:branch-picker` and `desktop:e2e:diff-workspace`
profiles and direct unit specs. With an explicit Debian archive it also
selects exact branch checkout, diff rendering, and partial staging as
applicable; it does not build or install the archive. When both tagged
profiles are needed, the same 13 WebKit cases share a browser server.
In one local run, that took about 60 seconds versus 90 seconds when
run separately. Use `--no-batch-renderer` to debug them in isolation.


Recognized renderer components select their profile. Changed browser and
renderer unit specs run directly unless already covered. By default,
compatible Playwright path selections share one server
startup; profiles with their own flags or environment and broad plans are
not merged. Use `--renderer-grep` for a single test-title pattern. It
refuses plans requiring multiple browser invocations. It leaves selected non-browser
checks unchanged and does not replace the full profile before release.
Native harness edits
select the harness unit tests, and edits to registered package-tooling specs
run just those specs together. For edits to
mapped GitLab, remote review, worktree, keyboard, recap, sparse-checkout,
submodule, and discard scenario files, use
`--native-package` to run the affected suites against an explicit Debian archive.
These are representative focused suites, not a transitive dependency analysis.
Use `--native-parallel 2` (up to 4) to run multiple selected packaged suites
concurrently against the same pinned archive. Use the default sequential mode
when diagnosing timing-sensitive failures or working on a constrained machine.
Source and browser checks remain separate. With `--native-output "$evidence_dir"`,
each packaged suite writes a separate report under the same evidence directory.
Place it next to the archive and checksum when retaining a qualification run.
The opt-in `desktop:native-kernel-submission` profile needs Git 2.43+ and Perl.
It exercises reviewed v2 mail output and trusted helper invocation on an
owned checkout, and checks that HEAD and the index do not change. It never
sends mail. Run it against the exact built archive:

```sh
pnpm nx run desktop:native-kernel-submission -- --package "$archive" --expect-package-sha256 "$sha256"
```

For packaged delivery use
[`desktop:native-kernel-smtp` or `desktop:native-kernel-system-sendmail`](specifications/mail-patch-delivery.md#direct-smtp-acceptance-criteria).
These use a private network namespace and never contact a real mail service.

The opt-in `desktop:native-lfs-diagnostics` profile needs Git LFS with
JSON-capable `ls-files` and `track`. It exercises paging, cross-page search
and read-only attribute inspection against real pointers, and verifies that a
missing indexed attribute blob is reported without contacting a promisor.
`desktop:native-lfs-diagnostic-deadlines` checks timeout and retry with three
intentionally stalled reads; allow at least 45 seconds for this separate
profile. For a quick Rust check of the same held-command error paths, run
`pnpm nx run desktop:git-core-unit-test -- lfs_read_budgets`. It uses
shorter deadlines and verifies the owned helpers are reaped on Linux; it
does not exercise the packaged UI or replace the packaged profile. These
targets do not extend the Jammy baseline requirements.

### LFS availability in file details

The `lfs-file-availability` suite needs Git LFS with JSON-capable `ls-files`.
It uses an owned loopback LFS endpoint and a repository with a custom primary
cache. It checks that opening a pointer and opening the fetch review send no
requests; only confirming the selected object sends a request. It exercises
a recognizable access denial and a successful reviewed cache-only retry,
checking the exact object request, the resulting cache bytes, and unchanged
HEAD, references, index and working file. Passive file details leave
configuration unchanged. On the fixture's previously uninitialized repository,
an explicit Git LFS review may initialize the local cache directories and add
its format-version marker; the fixture allows only that config change and no
network activity before confirmation. The size-only cache label is not hash verification. The local image preview
separately verifies eligible cached bytes; neither check queries another cache.
The fixture simulates a missing Git LFS version command independently of the
already cached object. To replace an eligible working pointer with verified
local contents, use the separate Git preferences hydration review. The file
details action never hydrates. This suite does not qualify hosted authentication.

```sh
python3 tools/native_acceptance.py --suite lfs-file-availability --headless \
  --package "$archive" --expect-package-sha256 "$sha256"
```

### GitHub Actions job log preview

The private `ci-runs` suite exercises the explicit job log control and verifies
that an unavailable GitHub CLI credential leaves the validated browser action
available. It does not use a real GitHub account or log URL. Run
`pnpm nx run desktop:git-core-unit-test -- ci_job_logs` to exercise the separate
owned loopback TLS endpoints: exact attempt/job revalidation, bounded text,
no API credential or referer on the download, no further redirect, expiration
and cancellation. The HTTPS tests require Python 3 and OpenSSL on Unix.

### Portable workspace layout

The private `workspace-layout` suite verifies the exact export preview with
only selected portable IDs and labels. It drives two owned folder choosers
to map imported entries to different local checkouts, reviews the preferred
tab, checks that active tabs and repository data are unchanged, then
restarts to verify the inactive layout remains saved. It does not qualify
hosted workspace sync or the folder chooser on another platform.

```sh
python3 tools/native_acceptance.py --suite workspace-layout --headless \
  --package "$archive" --expect-package-sha256 "$sha256"
```

### Verified local LFS images

The `lfs-image-preview` suite reads an owned cached PNG and verifies decoded
dimensions and exact image bytes. Missing, same-sized wrong-hash and oversized
cache objects remain pointers. It checks that neither the local Git/LFS
endpoint nor the working files, index, references or config were touched.
This suite uses an extracted package and private display, not WSLg timing.

```sh
python3 tools/native_acceptance.py --suite lfs-image-preview --headless \
  --package "$archive" --expect-package-sha256 "$sha256"
```

The opt-in `desktop:native-workspace-overview-parallel` profile holds
three owned checkout reads. It verifies two start together, a third stays
queued until a slot is free, and publishing the local counts leaves refs,
indexes, and working files unchanged. It never fetches.

The opt-in `desktop:native-authentication-prompt` profile needs OpenSSL,
Git's HTTP backend and Git's in-memory cache helper. In an isolated
profile, Escape cancels an HTTPS fetch without changing the checkout.
The next fetch submits a fixture value with Enter and verifies the exact
tracking tip. The native push command reuses Git's cache to publish one
new branch, leaving remote main unchanged. The loopback server then
refuses a fetch. Require visible rejection guidance, no pending prompt
and an unchanged checkout.

After shutdown the harness checks the disposable home, XDG data, config
and cache directories and driver log for the literal fixture value and
its HTTP Basic encoding. This does not check other encodings or external
logs, or establish that a private hosted remote works. For installed
checks on a disposable VM, run:

```sh
python3 tools/native_acceptance.py --suite authentication-prompt --installed \
  --headless --package "$archive" --expect-package-sha256 "$sha256"
```

All five scenarios passed on a fresh offline Ubuntu 26.04.1 KVM snapshot
with Git 2.53.0, WebKitGTK 2.52.6 and installed Debian 0.2.3 (SHA-256
`9f5f54df0f5701352c6f7f3b5190631261c525164ba054a8bc1a0d1f64d183f4`).
The post-shutdown check covered 151 files. WebDriver launched the
verified installed executable; the desktop entry was compared, not
clicked. Evidence: `target/local-review/installed-https-15-rovVrM/`.

The `desktop:native-ssh-host-trust` profile uses the catalogue's
read-only loopback OpenSSH fixture, without an agent or personal SSH
configuration. Run as an unprivileged user with an OpenSSH client and
the [fixture server prerequisites](authentication.md):

```sh
pnpm nx run desktop:native-ssh-host-trust --output-style=stream -- \
  --package "$archive" --expect-package-sha256 "$sha256"
```

With the fixture's private known-hosts file empty, then with a different
fixture key, the native Fetch command must report `sshHostTrustRequired`.
The visible Fetch control must also show host verification guidance for
the mismatch. Neither case may emit an authentication prompt, rewrite
the trust file, reach Git upload-pack or alter the checkout.

All three checks passed on extracted Debian 0.2.3 and with `--installed`
in a fresh offline Ubuntu 26.04.1 KVM snapshot (same archive hash as the
HTTPS check above, OpenSSH 10.2p1). The positive control was separate:
the extracted package's GitLab catalogue suite cloned with the pinned
fixture key and recorded one upload-pack request. This does not establish
private hosted SSH access, agent use or an installed push.
Evidence: `target/local-review/installed-ssh-16-GxhwDM/`.

The GitLab catalogue suite needs OpenSSH server or `GIT_KHRONOS_SSHD`;
fork-only edits use the fork UI suite without SSH.
Changes to the shared restored-repository navigation helper select both
repository open/create scope checks and both GitLab suites; its callers
enter through the same toolbar on startup and restart.
Unmapped native scenario or shared harness edits still need manual suite selection.
Shared or unmapped files fall back to broader validation; use
`--run --allow-full` after reviewing that plan. This is a local aid, not a
release gate or a complete dependency analysis.

Edits to named Git core Rust unit-test modules run their module filters
together in one Cargo invocation, without Playwright. The mail-patch
core and panel select their own native or browser checks without pulling
in the unrelated patch and bundle exchange features. Changes to the native
LFS object and tracking diagnostics select the LFS core tests, including
cases requiring a JSON-capable Git LFS installation. This focused check
does not cover authenticated transport or a packaged installation. Other
unmapped Rust implementation edits and removed files still use the broader
fallback. Ordinary module-filter runs do not opt into ignored cases; use the
dedicated targets for signing and LFS qualification. Edits to the
desktop authentication transport test or its local HTTPS fixture select
`desktop:test-authentication`. This does not enable the separate OpenSSH
or ignored Git LFS qualification cases. The selector can read a caller's
alternate Git index, but strips Git-local overrides from the test processes
so fixture repositories use their own indexes and configuration.

For a broader local pass, run `pnpm nx run desktop:e2e-quick`. This skips
the exhaustive five-column order permutations except for the default order
in both scroll modes. The remaining browser cases still exercise SHA placement,
window resizing, and drag-and-drop. Use `--list` to inspect the selection.
The full `desktop:e2e` target is unchanged and remains the release check.

The native targets do not build the application. Without `--package`, they
use the Debian archive in the local build output, which may predate the checkout.
For a source regression, run `desktop:package-deb` first; for a release candidate,
pass its archive explicitly and match the report's `packageSha256` against the
candidate digest. A failing or passing run against an older archive does not
establish the behavior of the current source.

When changing submodule setup or update, choose the corresponding focused
native target. These tests manage disposable repositories and local remotes:

```sh
pnpm nx run desktop:native-submodule-initialize --output-style=stream -- --package "$archive"
pnpm nx run desktop:native-submodule-update --output-style=stream -- --package "$archive"
```

The `c76209d` archive (SHA-256
`e20aa6e6598a23f51e2ac798745439e040c1f1a775417c803b22a006619453b3`)
passed both submodule initialization scenarios and all four update scenarios
after extraction on Ubuntu 26.04. The update report compares the full
recorded and checked-out commit IDs against Git, then filters by the new
checkout ID without modifying the parent or either child. Reports:
`test-results/native/submodule-initialize-1795722022322838731` and
`test-results/native/submodule-update-1795722028728461827`.
The same archive passed all 332 full extracted-package native scenarios
(`test-results/native/full-1795722237227528021`). This run overlapped the
full Chromium suite, so its 970.3-second elapsed time is not comparable to
the standalone native checkpoint.

### Nested explicit submodule updates

Run the isolated, checksum-pinned suite on an extracted archive:

```sh
pnpm exec nx run desktop:native-nested-submodule-update --skipNxCache -- \
  --package "$archive" --expect-package-sha256 "$sha256" --output "$evidence"
```

In the original packaged run, the native guard already refused a staged
edit in a detached nested checkout without changing fixture state, but the
dialog named only the parent. The `55aad8d7` candidate (Debian archive SHA-256
`f021e91c951c4f7c7a4bb641ad617da1d84e8e784bc9e0221623a1957c4199aa`)
passed three packaged WebKitGTK scenarios on Ubuntu 26.04 under private Xvfb:

- A staged edit introduced after opening the review and a real unresolved
  Git merge in the leaf both refused the explicit update and named
  `middle/leaf`. The app preserved all three checkouts' HEADs, refs, raw indexes,
  configuration, and fixture bytes; the child remote-tracking refs did not move.
- After restoring the clean fixture, explicit update advanced both detached
  children to the expected local upstream commits without staging new root
  gitlinks.

The same archive passed all four existing submodule update scenarios.
The focused Rust run also covered nested untracked-file refusal for the
single and bulk entry points (27 submodule tests); 22 renderer submodule
tests passed. The archive, checksum, build receipt, source identities and
reports are retained under `target/local-review/nested-submodule-48-9EZ5y3/`.
This was functional acceptance, not WSLg startup qualification.

### Installed submodule and discard checks

The earlier `c76209d` archive was also installed inside a disposable, network-isolated
Ubuntu 26.04 container. The installed executable and desktop entry passed
smoke (19 scenarios), submodule initialization (2), submodule update (4),
and discard-limit (4). The four reports in
`target/local-review/installed-c76209d/reports/` match the archive SHA-256
above. This did not change the host installation or qualify the WSLg pinned
shortcut or a production signature.

A second isolated Ubuntu 26.04 install of the same archive passed worktrees
(29 scenarios), GitLab fork/catalogue (11), and working-tree recaps (28).
For those installed-executable and desktop-entry reports, see
`target/local-review/installed-worktrees-gitlab-c76209d/reports/`.

Local Ubuntu 26.04 checkpoint: the archive built from `ef415ca` with SHA-256
`48692296e3ef2d05654eee55b7b4c98fa5ea297ab3199e249ce60cfa7a41466e`
passed extracted-package GitLab fork/catalogue (11 scenarios), working-tree
recaps (28), discard subset (7), and large discard (4). The reports are in
`test-results/native/` under `gitlab-fork-ui-1795714904981933760`,
`working-tree-recaps-1795714928016813840`, `discard-subset-1795714861740713503`,
and `discard-large-1795714873612561145`. This predates the Nx 24 update and
does not qualify a system install, production signature, or hosted run.

The Nx 24 rebuild from `6ae7a38`, SHA-256
`4d47dbd5c90dfcfce9505ee0aa6ee35b577626708e194dd70d28ba6ab2870bd4`,
passed extracted-package smoke (19 scenarios), GitLab fork/catalogue (11),
and large discard (4) on Ubuntu 26.04. Reports under `test-results/native/`:
`smoke-1795715312251253602`, `gitlab-fork-ui-1795715330668269925`, and
`discard-large-1795715356509820951`. These reports apply only to the exact
local archive, not an installed or signed production candidate.

The checkout-review rebuild from `36710e0`, SHA-256
`dd6d2b71fc52557a6bd8b6a32184f344f2b1807f083d66599d26c83317ab18d4`,
passed worktrees (29 scenarios), discard subset (7), and large discard (4)
after extraction on Ubuntu 26.04. The worktree run includes a real linked
checkout that disappears during review; opening the registration report does
not switch branches, repair the checkout, or prune the registration.
Reports: `test-results/native/worktrees-1795716532937286489`,
`test-results/native/discard-subset-1795716574626834281`, and
`test-results/native/discard-large-1795716589389053973`.
The same archive passed all 332 full extracted-package native scenarios in
414.2 seconds (`test-results/native/full-1795717017902806780`), after the
missing-checkout regression switched to real keyboard input in `d2fca45`.
The earlier full attempt (`full-1795716630778928124`) stopped when the owned
pointer guard refused the test's right-click. Existing native mouse coverage
remains in the passing run.

The all-blocked discard rebuild from `a7f3126`, SHA-256
`0f2402d5c9955844d3228c55060b27976b5a8092e00a69154f57991863398046`,
passed discard-limit (4 scenarios), discard subset (7), large discard (4),
and working-tree recaps (28) after extraction on Ubuntu 26.04. The limit lane
checks that bulk review lists both oversized paths and can recheck without
writing, while the single-file path still reports its size-specific refusal.
Reports under `test-results/native/`: `discard-limit-1795718233879180603`,
`discard-subset-1795718253665442799`, `discard-large-1795718266387403960`,
and `working-tree-recaps-1795718289364085349`.

The toolbar accessibility and deferred-history rebuild from `ae0157d`,
SHA-256 `bcdba8a5808da71f45c55028834212d29b7047ffb5ac5468c69229574c9da6a5`,
passed all 19 extracted-package smoke scenarios on Ubuntu 26.04
(`test-results/native/smoke-1795720692491891013`). This includes real
keyboard Tab returning from the toolbar menu after a focus gap. The matching
source also passed the production renderer budget check (292,792 initial
bytes) and targeted delayed-history and toolbar accessibility browser checks.

The full Chromium run on the earlier `87cfe17` source snapshot ran 2,843
cases in 47.4 minutes: 2,841 passed and two failed. Both failures passed
the `--last-failed` retest after the stable toolbar menu and history-space
fixes. Local logs: `target/local-review/full-renderer-87cfe17.log` and
`target/local-review/full-renderer-87cfe17-failed-retest.log`. This was not a
clean full Chromium pass on the later revision.

The next full Chromium run started on `306a483` and reported 2,842 of 2,844
passing in 49.4 minutes. The stale force-push test was reaching for its button
before the deferred review was ready; the sparse-checkout test found a
duplicated menu class. Both exact cases passed in 24.2 seconds after
`b120f61` and `705f537`, respectively. Logs: `full-renderer-306a483.log`
and `full-renderer-306a483-failed-retest.log` under `target/local-review/`.
Keep these separate from a clean full result on the fixed source.

The packaged GitLab discovery/clone suite uses the same verified package and
ordinary native IPC with owned HTTPS and loopback SSH services and synthetic
credentials. It requires `sshd` (`openssh-server`) in addition to the client;
set `GIT_KHRONOS_SSHD` to an absolute private server path when it is not installed
at `/usr/sbin/sshd`. For OpenSSH builds with separate `sshd-session` and
`sshd-auth` executables, keep both under the same extracted prefix's
`usr/lib/openssh`; the fixture selects them automatically. The server
and both helpers must be able to load their distribution libraries. Point
`GIT_KHRONOS_SSHD_LIBRARY_DIR` at a private library directory to apply it
only to the fixture server, not the app or the Git client. The
catalogue target checks for missing private helpers and loader errors during
package preflight, before starting the app. To reproduce only the
fork catalogue UI and its HTTPS fixture without SSH, use `--suite gitlab-fork-ui`.

```sh
package=$(task --silent package:deb:path)
pnpm nx exec -p desktop --excludeTaskDependencies -- \
  python3 "$PWD/tools/native_acceptance.py" --suite gitlab --headless --package "$package"
```

On Ubuntu 26.04 amd64, this setup supplies the test server and its
`libwrap.so.0` dependency without installing either package:

```sh
repo=$(pwd)
sshd_dir=$(mktemp -d)
(
  cd "$sshd_dir" &&
  apt-get download openssh-server libwrap0 &&
  dpkg-deb -x ./openssh-server_*.deb extracted &&
  dpkg-deb -x ./libwrap0_*.deb extracted &&
  cd "$repo" &&
  GIT_KHRONOS_SSHD="$sshd_dir/extracted/usr/sbin/sshd" \
    GIT_KHRONOS_SSHD_LIBRARY_DIR="$sshd_dir/extracted/usr/lib/x86_64-linux-gnu" \
    pnpm nx run desktop:native-gitlab --output-style=stream -- --package "$package"
)
```

Using that setup, all 50 GitLab scenarios passed in 58.6 seconds against the
Debian archive built from `99016b7`, including the catalogue and the real
pinned loopback SSH clone. See
`target/local-review/native-gitlab-99016b7-private-ssh.log`.

Its private CA and SSH identity/known-hosts configuration apply only to the owned
application process. The SSH server accepts one read-only test repository command.
It changes no host trust, keys, agent, accounts or system service and contacts no
real GitLab account. Missing prerequisites fail the suite rather than skipping
SSH coverage. Run an unavailable private SSH login in a disposable container
instead of changing host account authentication. The SSH clone acceptance
surfaces visible terminal feedback immediately without issuing another click. See the [GitLab discovery](specifications/gitlab-projects.md) and
[reviewed clone](specifications/gitlab-reviewed-clone.md) specifications.

`test-lfs` runs the normally ignored Rust LFS integration checks serially with
real Git LFS, using disposable repositories and local transfer/locking fixtures.
It covers checkout, selective fetch, object inspection, tracking-rule removal,
and conservative cleanup. It is non-cached and fails if Git LFS is missing. The
CI checks job installs Git LFS and runs this target separately from ordinary unit
tests, so ignored coverage is not mistaken for an exercised integration gate.

The target also runs the desktop `authentication_transport` LFS regressions,
which require real Git LFS and the shipped askpass helper.
`lfs_lock_listing_uses_authenticated_json` uses a private Basic-auth locking endpoint that returns a known held
lock; the scoped core API must return that lock, report quiet authentication
failure instead of an empty list, honor prompt cancellation, and allow an explicit
retry. This is separate from native lock-dialog acceptance. Core bounded-reader
tests also retain complete bytes and exit status below the limit, stop inherited
pipe holders on overflow, and remain cancellable after parent exit.
Endpoint-policy regressions refuse embedded credentials from ordinary endpoint
keys and working/index/HEAD/bare `.lfsconfig` sources before any connection to the
owned server. Safe file-source and ordinary-config overrides still authenticate
and return the held lock without rewriting the configuration or index. Unix path
fixtures include whitespace, newlines, Unicode, and non-UTF-8 bytes. Invalid and
oversized file configuration must fail closed. A separate regression first
authenticates against the held-lock fixture, then repeats safe ordinary endpoint
values beyond the capture limit and requires refusal without another connection
or a change to Git configuration or index state. A Linux core fixture holds a
configuration FIFO open and requires cancellation to finish before the writer
closes, rather than relying on EOF to release the query.

Native full/environment acceptance also calls the packaged lock-list IPC against
a private Basic-auth locking server. Its fixture-only credential helper releases
saved credentials only when noninteractive retrieval is configured. The JSON
listing must retain the known held lock, an unauthenticated read must fail rather
than return an empty list without opening a prompt, and a configured retry must
recover the same lock. HEAD, index, and working contents must stay unchanged.
The packaged endpoint-policy checks refuse credential-bearing ordinary endpoint
keys and a working `.lfsconfig` without another TCP connection or HTTP request.
A safe ordinary-config override must still return the held lock without changing
the selected file or Git configuration. The core parser regression also keeps
distinct non-UTF-8 endpoint names separate when applying configuration overrides.
The native fixture also exceeds the ordinary endpoint-query capture limit with
repeated safe values and requires refusal before another connection or request.
This exercises the shipped command boundary, not a lock-dialog interaction.

Native full/environment acceptance also builds real local branches, remote refs,
and tags with short, medium, and overflowing names on separate commits. It uses the column separator's keyboard controls
at three increasing widths and real WebDriver pointer movement, sampling 30
animation frames on hover and focus. Labels must remain readable without moving
their resting position or the adjacent graph. The application-generated reference
markup is not replaced, and Git refs, index, and working contents must remain
unchanged. This complements the renderer-only reference-hover matrix.

The avatar-side fixture creates a real merge graph, an intervening branch, and a
branch that can be pinned to the left. In expanded/compact and pinned/unpinned
modes, it measures the packaged SVG endpoints in screen coordinates against the
actual avatar bounds. Left/right departures, converging arrivals, and straight
reference connectors must meet the circle's side center within 0.1 px. The
pinned case must exercise an incoming lane relocated to the avatar's right side;
the unpinned case must exercise departures on both sides. These checks use the
release DOM and persisted user preferences, not Angular debug APIs or replacement
markup. Git refs, index bytes, and working-file contents must stay unchanged.

A second fixture reproduces the nine-commit shared-parent/checkpoint topology
reported in Git-Khronos itself, using original fixture commits with deterministic
dates and verifying their actual loaded row order. In both graph densities, the
real parent link must leave the shared commit's right-side center, while
unrelated compacting lanes must remain at least 0.5 px outside the avatar circle.
Every rendered commit edge in this fixture must use only horizontal/vertical
SVG segments and circular quarter-turn arcs, with rounded joins in both modes.
At least one rounded turn must actually be exercised. Avatar lane spacing is
40 px expanded and 32 px compact, leaving room for the rounded side ports.

The renderer merge-direction regression checks adjacent and distant secondary
parents in both densities. Merge links turn beside the upper merge commit,
then follow the branch lane downward; a lane-colored arrow points back into
the merge commit and stops 2 px outside its avatar. Ordinary first-parent
links and unrelated continuing lanes retain their existing routing. Collapsed
same-column links omit the arrow rather than placing it over the avatar.

The report records the checked path count per mode as
`roundedOrthogonalGraphPathCount`; earlier reports without this field do not
qualify the rounded orthogonal routing requirement.
The report records the minimum measured bypass clearance. Parent links must not
be confused with continuing lanes, and this test also preserves refs, index, and
working contents.

On Linux hosts with changing bridge/veth interfaces, Chromium can abort even
loopback development-module requests with `net::ERR_NETWORK_CHANGED`, before
the application shell starts. Renderer-only checks can use a temporary private
network namespace when unprivileged user namespaces and `ip` are available:

```sh
NX_DAEMON=false NX_ISOLATE_PLUGINS=false \
  unshare --user --map-root-user --net -- sh -c \
  'ip link set lo up && exec pnpm nx run desktop:e2e -- --workers=1'
```

This enables only the private namespace's loopback; the host user's privileges,
host interfaces, services, browser flags, assertions, and timeouts are unchanged.
Do not disable host security settings to make this command work. These renderer
checks do not qualify real Git transport: run the separate native, HTTP, SSH,
LFS, and signing gates as described above. Keep heavy concurrent builds out of a
renderer timing requalification, and retain any preceding failure artifacts.

`desktop:check` compiles its development renderer into `dist/checks/desktop`,
separate from `dist/apps/desktop` used for production packaging. A check run
must not delete or replace release assets. It is not a production renderer build;
packaging still runs the production build and its preview-initializer guard.
Ordinary development builds (`desktop:build:development`, or Angular's
development configuration) write to `dist/development/desktop`. Nx's build
output declaration follows the selected `output-path` option, so restoring a
development build from cache must not restore or overwrite release assets.
The production guard reads that same selected output directory.

`test-signing` separately runs the three normally ignored real SSH, OpenPGP,
and X.509 signing tests, serially and without caching. It requires `ssh-keygen`,
`gpg`, `gpgconf`, `gpgsm`, and OpenSSL. Use a short temporary-directory path on
Unix because GnuPG's agent sockets have a platform pathname-length limit.
The CI checks job installs these tools and runs this target explicitly. Keys
and trust stores are fixture-local; personal signing material is not used.
`desktop:native-signed-tag` separately exercises packaged annotated-tag
creation through the UI for lightweight tags and annotated tags signed with
OpenPGP, SSH, and X.509. It verifies all three signatures and checks tag
objects, peeled targets, and unchanged worktree/index state. A missing SSH
key must leave the form open with the requested name, annotation, and signing
intent intact, without changing refs, staged or unstaged content, or config.
Restoring the fixture key allows the same review to be submitted successfully. A signing-tool preflight reports missing `gpg`,
`ssh-keygen`, `gpgsm`, or `gpgconf` before launching the application. The
X.509 fixture generates its key in the owned GnuPG agent and imports only the
public certificate, avoiding Jammy's flaky legacy PKCS#12 import path.
`desktop:native-signed-commit` exercises the explicit Sign commit control with
OpenPGP, SSH, and X.509 test keys. For each format, Git verifies the new
commit's signature; the suite checks its parent, tree content, valid signature
indicator, and unchanged repository configuration. It uses the same
signing-tool preflight as the tag suite and fails before launch if a tool is
missing. A missing SSH identity also exercises Git's real signing refusal:
the draft, sign checkbox, refs, staged changes, working file and Git
configuration remain unchanged. Restoring the fixture key permits an explicit
retry of the same draft, with no unsigned fallback.

### Canceled external signing prompt

For [#46](https://github.com/Git-Khronos/Git-Khronos/issues/46),
`desktop:native-signing-cancel` uses real OpenPGP signing with
`pinentry-curses`, a private pseudoterminal and a disposable protected key.
Both attempts showed the real passphrase prompt while the commit action was
busy. The first selected Cancel in pinentry. The terminal returned to its
original settings and the app re-enabled Commit, preserving the draft,
signing choice, refs, index, config, and working files. The explicit retry
showed a fresh prompt and created exactly one commit with the staged tree
and original parent. Stock Git verified its signature and signer fingerprint.

Both packaged scenarios passed on private Xvfb with the extracted Debian
archive from `a8baddcf` (SHA-256
`e7f6b09ed1cbdfaf4b96a5904f0032fd04465730a82cefeca62951cf472b4229`).
No app change was needed. This is coverage of a signer-side cancellation,
not of canceling every signer implementation or terminating it from the
app's Cancel Operation button. The owned agent was shut down and the
private key, passphrase and terminal transcript were not retained.
Evidence and receipts:
`target/local-review/canceled-signing-46-xxt2oU/`.

### Unavailable OpenPGP and X.509 identities

```sh
pnpm exec nx run desktop:native-signing-unavailable --skipNxCache -- \
  --package "$PACKAGE" --expect-package-sha256 "$SHA256" --output "$EVIDENCE"
```

For [#50](https://github.com/Git-Khronos/Git-Khronos/issues/50), the same
explicit review was submitted first with an absent identity and then, after
restoring the intended signer, with another user action. The extracted
`55aad8d7` Debian archive (SHA-256
`f021e91c951c4f7c7a4bb641ad617da1d84e8e784bc9e0221623a1957c4199aa`)
passed all eight packaged WebKitGTK scenarios on private Xvfb:

- Both signers reported an invalid signer for the exact missing selector on
  commit and annotated tag. The original forms, signing choices, refs,
  raw index, staged and unstaged data, and config remained intact. Git can
  leave a tag message in its internal `TAG_EDITMSG`; the app created no tag.
- Both explicit retries created one signed commit with exactly the original
  staged tree and one signed annotated tag at its reviewed target. Stock Git
  verified the intended fingerprint on every resulting object. Neither flow
  fell back to an unsigned operation.

The scenario used disposable credentials and shut down the fixture agent.
The exact package and original build receipt are under
`target/local-review/nested-submodule-48-9EZ5y3/candidate-rID18M/`;
the signing reports are under `target/local-review/unavailable-signing-50-TQpsEl/`.
No production behavior was changed.

### Merge-parent cherry-pick and revert

For [#47](https://github.com/Git-Khronos/Git-Khronos/issues/47),
`desktop:native-mainline-replay` exercised both parent choices for
cherry-pick and revert in packaged WebKitGTK. Neither action preselected
a parent. Eight clean/conflict scenarios compared the resulting commit trees,
exact conflict stage objects and bytes, and restored state after Abort
with independent stock Git checkouts.

Four refusal scenarios verified unchanged refs, index, config, and working
files: each operation refused unrelated staged work and also refused a
reviewed merge commit whose object disappeared before confirmation. No
sequencer started and no recovery ref was written on refusal.

All 12 scenarios passed with the extracted Debian archive from `a8baddcf`
(SHA-256 `e7f6b09ed1cbdfaf4b96a5904f0032fd04465730a82cefeca62951cf472b4229`)
on private Xvfb. No product change was needed. Eight focused Rust tests and
11 renderer tests also passed. The archive, source/build receipts, oracle
output and package reports are under
`target/local-review/merge-mainline-47-sEUPGq/`.

`desktop:native-empty-commit` verifies that an unchanged-tree commit stays
disabled until the user enables the explicit commit policy, then records an
empty commit without staging pre-existing unstaged edits. It checks the original
index bytes, unchanged commit tree, successful pre-commit hook execution, and
the resulting working-tree status.
`desktop:native-tag-preview` verifies that selecting a tag navigates to its
peeled commit and that branch creation from the tag opens the exact tagged
commit and switches to the new branch without disturbing other refs or leaving
worktree changes.
`desktop:native-file-history` qualifies rename-following file history, bounded
history and blame pages, exact literal paths, timeout/cancellation handling,
and large-file blame navigation against the packaged application. It also uses
the keyboard to jump from a literal changed-line result to a later visible diff
hunk and checks that refs, index, configuration, and working files stay unchanged.
For builds with the **Copy searched path** action, the smaller
`desktop:native-file-history-search-copy` profile checks that a deleted
literal path can be copied and pasted from the system clipboard under a
private X11 display without changing the checkout.

The extracted package from `affe7bd` passed all 28 file-history scenarios.
The new introduction case distinguishes a non-root commit that added the
file from a rename or a root commit. **Parent** leaves the current blame
view open, and the check verifies unchanged HEAD, index and worktree.
The previous package returned a nonexistent parent path and failed the new
case. Both receipts are under
`target/local-review/dev-blame-parent-introduction.QK8mMn`.

The package from `420edba` also opens committed history and blame directly
from the changed-file menu. On a staged rename with a separate unstaged
edit, the native test verifies that both views read the literal source
path at HEAD and that returning to the graph preserves refs, index, and
working files. The complete file-history suite passed 29 scenarios; run
`desktop:native-working-file-history` to repeat only this scenario against
an exact package. Evidence is under
`target/local-review/dev-changed-file-history.a680Ue`.
The package from `efff9a2` adds **Back to changed files**. The focused
scenario verifies that both actions return keyboard focus to the staged
rename without changing the checkout. It passed on the default private
display and on a portrait 1600 × 2000 display, including the 1360 × 1700
startup viewport check. Chromium and WebKit tests also cover restoring
a scrolled list and focusing the list if the original row disappeared.
The exact packaged receipts are under
`target/local-review/dev-changed-file-history-return.iW0REP`.

### Working-file reveal and historical preview

The extracted Debian archive from `24f115b9` plus the retained tested overlay
(SHA-256 `9ad33d8ae1126bf7aac7321fe9f06c275b6d80be5aa323974e32afd0e2f91bdc`) passed one
`file-history-reveal` scenario and all five `working-file-history` scenarios
on private Xvfb with packaged WebKitGTK. Keyboard input opened the active
working diff and asked a private FileManager1 service to select exactly one
eligible file with brackets, a comma, and non-ASCII text in its name.
The history row opened its exact Git revision and literal path read-only,
even though an unrelated working file reused the old name. Symlinks and
absent paths sent no file-manager request. Closing the preview restored
focus, and Git refs, index, config, and tested working bytes stayed unchanged.
The initial harness run used the wrong accessible label for the working-diff
button; both passing suites used the same archive after a test-only fix.

The base commit, overlay hashes, package receipt, archive and both runs are
retained under `target/local-review/file-history-reveal-64-3RvPd7/native-AEPbII/`.
The original failed run and the harness-only correction are retained separately.
The startup renderer budget passed (300,164 initial bytes; 1,399,687 workspace
bytes against the 1,400,000-byte limit). This was not a WSLg startup
qualification. macOS Finder and Windows Explorer behavior was not verified.

### Exact parent versions in File History

The extracted Debian archive from `4e9c14dd` (SHA-256
`4ce78233188e5b3cda2b1bf4811d2c6d10fce01a0f9e44e29b67791f496d467c`)
passed all five `desktop:native-working-file-history` scenarios on private
Xvfb. The keyboard-driven checks opened the pre-rename path from a history
row, two distinct renamed parent paths from the pinned merge revision,
and the last version of a deleted file. A file introduced in the merge was
absent on both parents and offered no preview action. Stock Git checked the
displayed revision, literal path and contents. The preview restored focus
to its action, and refs, index, config and working files stayed unchanged.
The broader `desktop:native-file-history` suite also passed all 34 scenarios
on the same archive.

The pinned diff-revision action does not change paging or try to reconstruct
merge topology from Git's rename-following log. Core tests distinguish missing
shallow parent objects from absent files. Renderer tests cover retiring a
lookup on reload. The package receipts, exact archive, source checksums and
reports are retained under `target/local-review/file-history-parents-42-jwaSvZ/`.
Production initial renderer bytes stayed at 299,932. The workspace startup
closure measured 1,399,848 bytes against its unchanged 1,400,000-byte budget;
these are bundle sizes, not timings.

The CRLF-pointer regression first asks Git LFS to accept the pointer, writes it
as an unreachable Git blob, and verifies that cleanup retains the referenced
object and rejects a stale pre-pointer removal preview without changing HEAD or
index bytes.

LFS reference scanning spools small-blob requests to a private temporary file
instead of retaining every Git object ID in memory. Each Git inventory/content
phase has a 120-second deadline; cancellation and parser failures terminate and
reap its process group before returning. Core tests reject malformed, truncated,
out-of-order, oversized, and extra batch responses, and check inherited-pipe
timeouts and owned temporary-file cleanup. Packaged acceptance separately blocks
each phase in an owned Git wrapper and requires cancellation to finish within
two seconds while the gate remains closed, with the child reaped and cached
object bytes unchanged.
The five preliminary Git/LFS metadata checks use the same monitored process
lifecycle, with a 15-second deadline and a 256 KiB output limit. Native acceptance
blocks each preliminary check separately and requires the same cancellation and
reaping guarantees. Clone settings use complete NUL-framed records: a partial
clone whose remote is named `false` is still refused, valid disabled promisor
booleans remain supported, and a failed configuration query is never interpreted
as proof of complete history. Both preview and reviewed removal must refuse an
owned injected configuration-query failure without changing cached bytes,
HEAD, or the index.
A failed metadata parent must also release any descendant holding stdout open
without waiting for the deadline. Core tests require buffered bytes and the
original nonzero status to survive cleanup, including Git config's exit 1 for no
matches. Packaged acceptance injects an exit-2 parent with an inherited writer;
both preview and reviewed removal must refuse within two seconds, with the
parent reaped, the descendant stopped, and all cached bytes unchanged.
Directory-swap acceptance separately holds Git's object inventory after local
cache discovery, replaces an owned cache directory with a link to an owned
outside sentinel, then resumes removal. The sentinel and the parked reviewed
object must both survive, and the operation must report an explicit refusal.
The outside sentinel has the same size as the reviewed object, so metadata
length checks alone cannot make this test pass.
Unix removal retains a handle to the common Git directory and walks each cache
parent relative to that handle without following links. Leaf metadata must
still describe an ordinary file of the reviewed size. Core regressions exercise
swaps at every cache directory level, replacement of the common-directory path,
leaf links, changed sizes, and directory traversal attempts. Linux regressions
also preserve support for execute-only ancestors and unreadable object bytes.
An additional real-Git regression replaces a stored pointer with an ordinary
blob, proves that normal Git reads hide the pointer, and requires cleanup to
retain its cached content anyway. The packaged scenario also verifies that the
replacement ref, HEAD, index, and all cached bytes remain unchanged.

`native-smoke` checks the production CSP, terminal font and ANSI/true-color
rendering, graph layout, selection, lazy dialog styles, saved-tab restoration,
native snapshot transport, workspace-menu outside
dismissal before mouse-up (without consuming the toolbar action), and asynchronous
untracked-file discovery and removal in the working-tree UI, including changes
made alongside an external branch checkout. It opens an owned repository with
live and already-deleted loose and packed checkpoint refs, shows checkpoint
history, and checks that deleted refs and their otherwise-unreachable commits
are absent. External loose and packed ref deletions must refresh the graph.
Deleting a reviewed live checkpoint through the UI must preserve a sibling
ref, HEAD, the index, working-tree contents and all checkpoint commit objects;
moving a ref after review must refuse the stale deletion. The native harness
waits for the uniquely matching delete control to be visible, enabled and
hit-testable after menu positioning, then sends one click without replay.
`native-full`
adds disposable Git repositories and verifies the implemented staging,
history, recovery, reference, worktree, submodule, patch, bundle, mail,
remote, signing, and LFS workflows, plus retained history pages across metadata
refreshes with an exact Git history comparison. Shallow-history checks retain
older parent objects locally and compare commit IDs and parent edges against
Git across pagination, deepening, and unshallowing, in both the main checkout
and a linked worktree. Missing objects, invalid compressed objects, and malformed
decoded commit objects must produce explicit history
errors, not successful shortened pages. The error persists on retry; restoring
the owned object and explicitly refreshing must recover all commits without
advancing the retained page count on failure. A native UI commit refused by a
hook is explicitly retried without dismissing its error. Commit Undo/Redo is
also exercised through the real toolbar, with Git HEAD, index, and working-file
assertions. `native-performance` uses 20,000- and
100,000-commit histories with 64 branches and 36 linked worktrees.
The report records milliseconds until the harness observes graph rows,
then the file lists, then both working-tree recaps. These sequential DOM
probes are upper bounds, not timestamps from the paint engine. The
`restoreObservationPhases` breakdown reports persisted-tab seeding,
the WebDriver reload command, and the subsequent graph probe separately.
These command intervals can include work that overlaps app startup; they
are not exclusive renderer or Git timings. After
measuring scrolling without an extra native reopen, the harness measures
warm IPC round trips for repeated repository open, status
refresh, line counting and history pagination separately. The extra native
open call retrieves the repository ID only after timing the visible UI.
`graphScrollFrameMs` samples from a programmatic scroll jump to the first
animation frame with a different commit row at the viewport center. It
verifies the new offset, but is not hardware input-to-paint latency.
The fixed jumps fit within the initial graph page; the receipt records
their offsets so comparisons do not mix different scroll workloads.
`graphScrollPhases` separates the offset write, captured scroll event,
first animation frame and destination row so a late first frame is not
mistaken for slow row replacement. The same sample records document
visibility and the next zero-delay timer: a late frame paired with a
prompt timer is evidence against a general JavaScript event-loop freeze,
not proof of a particular compositor cause. The 50 ms heartbeat
independently samples event-loop gaps while scrolling. Record the package SHA-256 and
run comparisons on the same host.

Initial local targets are 500 ms to graph rows, 750 ms to line totals, and
200 ms for standalone status refresh. The goal for visible interaction
response during background work is 100 ms; heartbeat is a proxy, not proof.
These are optimization targets, not CI thresholds.

Treat persisted-tab restore and warm IPC as different workloads. Restore
includes WebView navigation, app startup and WebDriver observation. For
example, a checksum-pinned local checkpoint after deferring LFS inventory
measured the following medians on private Xvfb (two runs per package):

| History | First graph, previous → candidate | Both line totals, previous → candidate | Candidate warm status IPC |
| --- | ---: | ---: | ---: |
| 20,000 commits | 778 → 791 ms | 963 → 979 ms | 14 ms |
| 100,000 commits | 563 → 450 ms | 735 → 571 ms | 8 ms |

These fixtures did not stall LFS; the small samples do not establish a
speedup or regression from the LFS change. The 20,000-commit fixture still
missed both restore targets. A separate trace of the owned 100,000-commit
fixture confirmed that the first metadata refresh read the initial
81-commit window, not an extra history page. First metadata hydration
now includes ordinary untracked discovery in the same status scan rather
than sampling tracked status first. A packaged fixture holds that scan
while the graph remains usable, then checks the real line totals and
checkout footprint. The slowest 20,000-commit trace also had a delay
before repository Git commands began; reducing subprocesses alone will
not solve all restore latency.

A separate packaged experiment delayed graph lane calculation until the
viewport mounted. It was not retained: first-graph medians were
858 → 850 ms for 20,000 commits and 476 → 499 ms for 100,000 commits,
with overlapping ranges and two runs per package. The small samples do
not establish a regression, but they did not justify the additional
renderer state as a startup optimization.

A later paired run compared packaged startup before and after overlapping
incoming-link code loading with system detection, and reading the inbox and
session policies concurrently. With two interleaved runs per package:

| History | First graph, previous → candidate | Both line totals, previous → candidate |
| --- | ---: | ---: |
| 20,000 commits | 968 → 857 ms | 1174 → 1053 ms |
| 100,000 commits | 542 → 533 ms | 713 → 682 ms |

This measures the combined startup change, not either edit in isolation.
The 20,000-commit workload still misses both restore targets. The workspace
startup byte budget includes the incoming-link module even though the
desktop loads it dynamically.

Starting the system probe before the workspace chunk was ready was a
separate experiment. It was not retained: although the 20,000-commit graph
median improved by 33 ms, the 100,000-commit line-totals median moved from
619 to 775 ms in that paired run, and the eager bundle grew by 25 kB.

Local Debian package compilation was also compared with one, two, and
eight codegen units for the two workspace crates. Dependencies and ThinLTO
were unchanged. Cargo's optimized build phase took 4m17s, 3m00s, and 2m16s
respectively on the same host, with dependency caches already populated.
The stripped installed executable grew from 27.0 MB to 40.9 MB and 44.9 MB.
Both variants passed 21 packaged smoke scenarios, but neither consistently
improved restore timings across the two history fixtures. The faster build
profiles were not retained; this comparison does not qualify Jammy release
builds or establish runtime regressions from its small samples.

A local-only build experiment preserved Git core's release cache using a
source-content fingerprint while still recompiling the desktop crate. In
one back-to-back forced Debian build pair, Cargo compiled both workspace
crates in 4m25s on the first build and compiled only the desktop crate in
4m13s on the second. Total times were 298 and 267 seconds, including an
18-second renderer build that hit its Nx cache the second time. Focused
tests verified backdated core edits invalidated the cache, and the warm
package passed 21 native smoke scenarios. The Rust saving was too small
in this sample to add a second cache variant and extra fingerprinting
logic in that experiment.
The candidate patch, timing receipts and verified warm archive are under
`target/local-review/dev-local-core-cache.olF4sF`.

For local Debian builds, the launcher embeds the renderer, build ID and
publisher key. The desktop library owns the runtime IPC handler; the
`export-ipc` feature collects command type metadata for contract generation.
They share one command list. Renderer changes still require an optimized
launcher link, but do not invalidate either native library. Local builds
track native inputs by content, not just modification time. Reuse requires
a completed receipt for the same backend inputs and configuration, and a
matching release executable. Missing or interrupted evidence falls back to
cleaning the desktop crate. Jammy builds still clean both workspace crates.
No alternative release profile or shared writable cache is required.

On one local WSL2 checkout, `task package:deb` took 318 s for a
desktop rebuild and 201 s after removing only a renderer probe asset.
The desktop `.rlib` retained its path and modification time. Cargo still
spent 161 s on the optimized launcher build. The resulting 8,091,638-byte
archive passed extracted-package smoke and updater checks, including its
new build ID and publisher trust. With no further source changes,
`task install:linux:dry-run` took 2.1 s without installing anything.
These are individual observations, not cold-build benchmarks.

Profiling the repeat launcher build attributed 99.7 of 102 s to LLVM
ThinLTO, versus 0.27 s to macro expansion and 0.16 s to the system
linker. Rust incremental compilation alone did not remove the repeated
ThinLTO work. The default local x86_64 GNU/Linux Debian path now runs
ThinLTO in LLD for the launcher only, with a 256 MiB cache pruning budget
under Cargo's `release/incremental/launcher-thinlto`. It keeps one codegen
unit and O3, uses safe identical-code folding, and packs relative
relocations. Do not copy the latter flag to Jammy: its glibc floor is
older. Custom Rust flag, target, linker or release-profile environment
overrides retain the ordinary Cargo build.

On the same checkout, the first build with an empty linker cache took
129 s with existing dependency artifacts. A renderer-only edit then took
48 s end to end (21 s for Angular, 8.7 s for Cargo), versus the earlier
201 s. WebKitGTK displayed the edited text from the checksum-pinned
archive. Restoring the original renderer with an Nx hit took 30 s;
the executable was 25,746,344 bytes (previously 25,890,488) and the
archive was 8,009,594 bytes (previously 8,091,638). The restored archive
passed native smoke and build-ID/publisher-trust checks. These timings
measure local packaging, not APT installation or a clean CI build.

A follow-up profile of a one-component template edit on the same host
measured 27.1 s inside Angular, including 14.6 s for diagnostics; these
compiler counters overlap and must not be added together. The renderer
build retains diagnostics and ignores native `.rs` sources in its Nx
hash; the package and Cargo still track them. Outside compilation,
notice preparation took 0.84 s, Tauri bundling 0.65 s, the Debian naming
and desktop-entry repack step 13.5 s, and final verification 0.35 s.
The repack is the largest measured noncompiler cost, not verification.

A follow-up on Ubuntu compared the complete naming/repack pass twice per mode
in baseline/candidate/candidate/baseline order, starting each time with the
same Tauri archive. Keeping the original gzip archive would have missed the
package-size goal (10.37 MB before the launcher rename). The default repack
took 12.63–12.91 s and produced 8,008,534 bytes; XZ level 4 took 5.77–7.10 s
and produced 7,695,676 bytes with the same executable. Only local Ubuntu
builds opt into that preset, and explicit dpkg compression settings take
precedence. Jammy release packaging is unchanged.

The local candidate (`e288a6f1b653d9c5cb67797ed6a2162b2def953d25ff93069ca5afa5d13c0ca3`)
passed extracted WebKitGTK smoke and a disposable Ubuntu 26.04 APT install
with installed payload checksums verified. Two instrumented 20,000-commit
restores observed first graph at 561–583 ms and both line totals at 796–807 ms.
Repository-open dispatch to readiness accounted for 46–51 ms; from repository
activation to graph DOM took 168–173 ms, then another 149–164 ms to the graph
animation-frame callback (not measured paint). These timings point to renderer
startup as the next profiling target, not a reason to change Git semantics.
Evidence: `target/local-review/deb-compression.lrGRpXpy/`.

With dependencies already installed, APT reinstalled the same-version
candidate over the previous build in 2.8 s in a disposable Ubuntu 26.04
container; the installed executable matched the new archive. This is not
a first install or a timing of the entire Task invocation. One packaged
WebKitGTK diagnostic run observed first graph / both line totals at
687 / 886 ms for 20,000 commits and 527 / 688 ms for 100,000. The
20,000-commit restore still missed both targets; a single run does not
establish a regression or show which startup change would fix it.

A graph-row trial deferred reference-menu content and reused per-row
lookups. In ten interleaved cold-process runs per archive, first graph for
20,000 commits took a median 754 ms (705–928 ms) on the `e288a6f1` baseline
and 823 ms (699–1331 ms) on trial archive
`42ab32a99c203a3c0e2f89e37c81ab71bff8a877075e9898bece1ae374378667`.
For 100,000 commits the medians were 794 and 793 ms. Neither fixture showed
a repeatable gain, so the trial was reverted.

For the focused commit-file preview, wrapped diff, local test-loop and build-time
benchmarks, see [Repeatable performance benchmarks](performance-benchmarks.md).

To run a fresh interleaved comparison of two reviewed packages, use a new
output directory and avoid running package builds at the same time:

```sh
python3 tools/run-native-performance-comparison.py \
  --baseline-package "$BASELINE_DEB" --baseline-sha256 "$BASELINE_SHA256" \
  --candidate-package "$CANDIDATE_DEB" --candidate-sha256 "$CANDIDATE_SHA256" \
  --output target/local-review/performance-comparison
```

This runs only `desktop:native-large-repo-performance` in baseline,
candidate, candidate, baseline order, and retains logs and receipts for
every completed attempt. A failed run stops the comparison without hiding
its diagnostics. To compare existing `report.json` files without rerunning:

```sh
python3 tools/compare-native-performance.py \
  --baseline before/*/report.json --candidate after/*/report.json
```

Use fresh, interleaved runs on the same host. The comparison reports medians,
ranges, and sample counts; it rejects mixed archives within a cohort and
different recorded display or startup diagnostic settings between cohorts.
With startup DOM diagnostics, `rendererWaitAfterGraphForFileListDomMs` and
`rendererWaitAfterGraphForLineRecapsDomMs` isolate the remaining wait after
the first graph row. They are zero if the relevant content was already ready
before that row, and omitted when the observer missed either appearance.
Use `--performance-dirty-files 1000` to exercise the full initial file
list while keeping the commit and worktree counts unchanged. The fixture
edits tracked files, verifies exact staged and unstaged line totals, and
compares the checkout before and after the benchmark. The default remains
two dirty paths. Reports at different dirty-path counts are not comparable.

A 1,000-dirty-path comparison of `57b08a5` and `6d105fd` did not establish
an end-to-end startup improvement. On the first restored repository,
the 20,000-commit file-list DOM medians were 998 → 1115 ms and
1169 → 991 ms with the package order reversed. The corresponding
100,000-commit medians were 1247 → 1502 ms and 1454 → 1307 ms.
The first 100,000-commit comparison overlapped a separate CPU benchmark;
the reversed runs did not. All runs passed the repository and exact
line-recap checks. The differing medians do not isolate any single
renderer optimization. See
`target/local-review/dev-dirty-startup-profile.lzghw1` for the receipts.

The startup probe distinguishes the Changed Files container from its
first mounted file row. It also marks completion of the authoritative
status snapshot publication. The comparison reports IPC reply to snapshot
publication separately from publication to the first file row. These are DOM
observations, not paint timings; earlier receipts may lack the new metrics.

On the checksum-pinned `c6d8242` package with 1,000 dirty files,
publishing the snapshot took 0–5 ms after the IPC reply. The first file
row appeared 209–279 ms after publication in the first fixture of each
order, and 50–70 ms in the second. The file-list container and first row
appeared in the same observer callback in all four samples. Both fixture
orders passed; the full phase summary and receipts are under
`target/local-review/dev-startup-first-file.Wtyg65`. This isolates the
gap to post-publication work or scheduling, but does not distinguish the two.

Graph date formatting in `35273ef` reduced the compact-format median
for 10,000 distinct dates from 36.4 to 21.5 ms in Chromium and from
58.5 to 22 ms in WebKit. This isolated benchmark reads tooltips only for
the first 34 rows and checks identical visible output. With 20 commits
sharing each timestamp, the compact-format medians were 34.5 to 1.4 ms
and 55 to 2 ms. All 12 focused renderer checks passed.

The packaged comparison against `c6d8242` did not establish a startup
gain with 1,000 dirty files. For the first restored fixture in each
order, the first file row medians were 1069 → 1076 ms (20,000 commits)
and 1275 → 1253 ms (100,000 commits), with two samples per package.
All eight acceptance runs passed. The benchmark, packages and
comparison reports are under `target/local-review/dev-graph-date-format.xEezxM`.

The `0b70381` archive splits that interval further. With 1,000 dirty
files, publication to the first file-window computation was 24–38 ms,
the computation took 1–2 ms, and the first file-row DOM followed
40–281 ms later (245–281 ms in the first fixture of either order).
These four observations rule out sorting and slicing that first window
as the main measured cost. The final interval still includes other
renderer work and observer delivery; it is not a pure paint duration.
See `target/local-review/dev-startup-file-window.TbEQpF/phase-summary.json`
and the matching acceptance reports.

The same package also renders a real 1,600-change-line Git patch without
creating syntax-token elements, preserving exact text in Hunk, Inline
and Split layouts and leaving the checkout unchanged. This is a DOM
size result, not an end-to-end diff-render timing claim.

Removing a synchronous scroll-position read from Changed Files mount
preserved list collapse, reopen, resizing and keyboard navigation in 10
renderer checks. The packaged before/after first-file-row DOM medians on
the first restored fixture were 1119 → 1123 ms for 20,000 commits and
1342 → 1185 ms for 100,000 commits, with two samples per package in each
order. The second-fixture medians improved in both orders, but the
post-window interval moved in both directions and the small cohorts
do not establish a general startup speedup. All eight packaged runs
passed. The exact patch, archive and comparison reports are under
`target/local-review/dev-startup-scroll-layout.Ahj5TA`.

Use `--diagnose-startup` on the runner to collect first-row observations for
all four attempts, and `--candidate-first` to repeat in reverse order. The
comparison reports `rendererGraphDomMs` for a fixture only when every attempt
observed newly inserted rows after installing its observer. Use
`--headless-display-size 1600x2000` to compare packages at a fixed non-default
resolution. New receipts record the private display dimensions; do not mix
them with legacy receipts that recorded only the display backend. The runner
cannot verify the host was idle or establish statistical significance. When every receipt
records tab seeding, also examine `graphAfterSeedMs`, `fileListAfterSeedMs`
and `lineTotalsAfterSeedMs`. These exclude the harness's setup write to
localStorage but still include reload and WebDriver observation. In a
same-package control the apparent 20,000-commit graph difference fell
from 490 ms to 41 ms after separating that write; the remaining difference
is a reminder to repeat the comparison, not evidence of a product change.

### Repository Files filter latency

`--suite repository-file-filter --headless` measures the real file browser,
not the tracked-file command palette. Pass the exact archive and expected
SHA-256. The fixture has 25,000 generated tracked files, 5,000 ignored files
and an untracked file. Ten trials alternate ordinary typing with a pause just
past the input debounce. The timer starts at the last trusted input and ends
when the sole matching row appears in the DOM; this is not measured paint.
Git Trace2 records the tracked, untracked and ignored listings separately.

On local archive `4b776efd125d4e2465979ab3ff737fb13768ac0428d828c7e70e6600e1339609`,
the five ordinary trials took 187–189 ms (median 188 ms). The five paced
trials took 187–190 ms (median 189 ms), including the 150 ms debounce. A
second five trials per mode on the shared host gave 208–384 ms (median 255 ms)
and 201–269 ms (median 217 ms), respectively. Each pause started an extra
three Git listings. The earlier scan was still active at the next keystroke
in 7 of 10 paced trials, but in none did its Git window overlap the new scan.
These are local observations, not a latency budget. They do not establish a
responsiveness benefit from cancellation or a persistent path cache; revisit
on slower filesystems or when traces show concurrent scans.

### Tracked-file search on a 150,000-path index

A private Xvfb comparison invoked native search from the packaged webview on
an owned repository with 150,000 synthetic tracked paths. Baseline `ba1c62e`
and candidate `608d1ac` ran in baseline/candidate/candidate/baseline order.
Each launch warmed each query twice, then recorded ten IPC timings per query,
for twenty measured samples per package. The timings exclude palette typing,
its debounce, rendering, and fixture setup.

| Query | Baseline median | Candidate median | Returned paths |
| --- | ---: | ---: | --- |
| No matching filename | 40.5 ms | 28.0 ms | 0 in both packages |
| Unique filename | 40.5 ms | 30.5 ms | 1 in both packages |
| Parent directory with 250 nested files | 44.5 ms | 33.5 ms | Baseline missed them; candidate returned the requested 25 and signaled truncation |

This is a same-host comparison of Git and its IPC round trip, not an
end-to-end UI latency claim. The separate packaged `native-tracked-file-search`
suite checks no checkout mutations and exercises opening a matching
descendant's history through the palette. The timing fixture and exact-package
receipts are retained under `target/local-review/native-150k-tracked-search.Ri5WJZ`.

### Profiling the gap between the first Git reads and visible history

To collect this evidence for another exact package, append
`--diagnose-startup` to a `desktop:native-large-repo-performance` run.
The app's Git Trace2 events are retained beside the receipt, without tracing
fixture generation. The one-shot DOM observer reports its installation time,
when it first saw commit rows, the first following animation frame if it has
occurred, and whether rows already existed at installation. An observation is
not a paint timestamp; exclude late installations from first-row comparisons.
The normal timing run has neither the trace nor the observer.
Diagnostic receipts also split the interval at the history panel and graph
viewport DOM insertions. When either was already present at installation,
the comparator omits intervals that require its insertion time.
It also records the first working-file list and the first populated staged
and unstaged recap elements in the same navigation clock. These timings
do not include the delay until WebDriver next polls. Exact counts and
unchanged checkout state are still verified independently.

Four runs of the same package at `affe7bd` observed a median 101 ms from
repository activation to the history panel, 362 ms from panel to viewport,
and 81 ms from viewport to first commit rows in the 20,000-commit fixture.
Panel-to-viewport ranged from 343 to 596 ms. For the 100,000-commit fixture
the medians were 86, 56, and 93 ms. The 100,000-commit fixture follows the
20,000-commit fixture in the same application session, so these numbers do
not isolate repository size from warm-up. They show where to profile the
first restore, not that all that time was spent loading code. See
`target/local-review/startup-mount-control.rij9Ox`.

To measure the larger fixture first, add `--performance-largest-first` to
the runner or the native suite. In another four runs of that same package
with the order reversed, the panel-to-viewport median was 304 ms on the
first (100,000-commit) fixture and 36 ms on the second (20,000-commit)
fixture. This supports a warm-up effect rather than an effect specific to
the smaller repository. Keep order fixed across the packages within a
comparison and read the two orders separately. The receipts record and
validate the order; see `target/local-review/startup-largest-first-control.q0LgqB`.

A local trace of the package built at `c08ff5f` correlated Git Trace2 timestamps
with the webview's navigation clock. On two separate cold restores of the
20,000-commit fixture, the harness observed the first graph around 0.84 s.
In the correlated run the initial 81-entry Git log took about 4 ms and
the end of the first Git command cluster preceded the graph observation by
more than 650 ms. The first later status cluster started about 0.52 s after
navigation. Direct warm repository-open IPC was about 66 ms in the other run.
This does not attribute the remaining gap to one process: it can include IPC,
renderer scheduling, cold layout, and WebDriver observation. Optimize only
after measuring those phases separately; speeding up the Git log alone cannot
account for the observed delay. Traces and package receipts are under
`target/local-review/current-startup-trace.9d4lbf`.

A later packaged experiment reduced the offscreen row buffer only at the
top of the graph. Chromium and WebKit verified the smaller initial DOM and
the normal scroll buffer, but two counterbalanced native comparisons gave
conflicting startup results. In the repeat, first-row DOM observations for
the 20,000-commit fixture were 866–1010 ms for the candidate versus
1080–1136 ms for the baseline; for 100,000 commits they were 372–547 ms
versus 347–355 ms. The first round did not reproduce that pattern. The
change was not retained: fewer mounted rows did not demonstrate a reliable
startup improvement across both fixtures. The candidate receipt, exact
patch and both comparison rounds are under
`target/local-review/dev-graph-initial-overscan.LGwTmp`.

The retained follow-up fetches the existing lazy graph chunk while a saved
repository is restoring, without mounting it or changing the scroll buffer.
The optimized renderer still emits one graph chunk shared by both import
sites. Over three interleaved exact-package comparisons (six runs per
package), the 20,000-commit first-row DOM median went from 1096 to 755 ms;
the candidate was faster in each round. On the 100,000-commit fixture the
pooled median was 397 versus 414 ms: one round was slower and two faster,
so this is not evidence of a speedup on that fixture. These local DOM
observations are not paint times. The reviewed packages, candidate patch,
per-round receipts and pooled comparison are under
`target/local-review/dev-graph-module-overlap.J1FXcO`.

A diagnostic candidate delayed only the saved checkout's initial metadata
refresh from 150 to 550 ms. The earlier Git traces placed the first status
scan after the graph viewport mounted. In packaged comparisons of both
fixture orders, the delayed scan did not reliably improve first-row
observations. With the 100,000-commit repository first, the median first-row
observation went from 756 to 1082 ms, and line recaps after tab seeding from
1207 to 1611 ms. The delay was removed. The patch, package and both comparison
rounds are under `target/local-review/dev-startup-metadata-isolation.PAfQQE`.
A separate probe on this WebKitGTK/Tauri backend exposed the Resource Timing
entry type but returned no entries for the packaged renderer, so it did not
measure chunk loading.

The follow-up package at `a67b9f4` timed the existing dynamic import
directly. It completed in 30 ms with the 20,000-commit fixture first and
39 ms with the 100,000-commit fixture first, before activating the saved
repository in both runs. The viewport was not observed until another
510 and 761 ms respectively. The panel-to-viewport portion alone was
350 and 518 ms. These are single runs in each order, not a performance
comparison. They rule out waiting for the existing module import in
those samples. `rendererGraphModuleLoadMs` and
`rendererGraphModuleReadyToViewportMs` separate the two phases in
comparisons that have valid marks for both packages. See
`target/local-review/dev-graph-module-phases.L3mPfT`.

The retained direct-mount follow-up uses the already-loaded graph component
on the first workspace render, without a second deferred block. The graph
code remains lazy and the loading and failure states remain available.
In checksum-pinned comparisons, first-row DOM medians for the first
repository were 729 to 329 ms (20,000 commits) and 820 to 432 ms (100,000
commits). Repeating the largest-first comparison in reverse package order
gave 778 to 356 ms. Panel, viewport, and rows were observed in the same
mutation delivery in the candidate; this does not mean layout or paint
took zero time. On the largest-first run the candidate's file list was
about 335 ms slower at the median, driven by one slow candidate run; that
did not reproduce in the reverse-order repeat. There is no established
file-list speedup. All 66 focused Chromium and WebKit checks passed on
the final candidate. The exact patch, archive and comparisons are under
`target/local-review/dev-graph-ready-outlet.uQ7KoV`.

A follow-up after the direct graph mount removed the 150 ms delay before
the initial saved checkout's status refresh. The first-file-list DOM
median improved from 1111 to 965 ms when the 100,000-commit fixture ran
first, but was 1083 versus 1114 ms when the 20,000-commit fixture ran first.
Git Trace2 did not show a reliable 150 ms advance in the first status call:
with 20,000 commits first, it still began 536–589 ms after repository
activation in either build. The small sample did not justify keeping the
timer change. The package passed 58 focused browser tests and five native
first-status scenarios, including a held scan and an external HEAD move.
See `target/local-review/dev-startup-status-next-task.LZpSMI`.

A separate one-run-per-order diagnostic used the normal 150 ms timer and
instrumented the renderer's callback and IPC. On the first restored
fixture, the timer took 569 ms (20,000 commits first) or 483 ms (100,000
first) to fire. It took 194–224 ms on the second fixture. Once the
refresh began, IPC dispatched in the same observed millisecond, and Git
Trace2 recorded the first normal status process another 5–9 ms later.
The complete snapshot IPC took 76–102 ms; its reply preceded the file
list DOM by 194–195 ms on the first fixture and 66–70 ms on the second.
These are phase observations, not a speedup or proof of a specific
slow renderer operation. The next experiment should target first-render
scheduling, not a shorter nominal timer or a faster Git status command.
The checksum-pinned package, reports and derived phase breakdown are
under `target/local-review/dev-startup-status-phases.I7QFxc`.

Starting the initial hydration directly from the saved-tab restoration
continuation (without a timer) began native Git status much earlier.
On the first 20,000-commit trial, the native command started at about
193–213 ms instead of 718–731 ms from navigation. The renderer still
received the reply at 845–924 ms instead of 827–839 ms: during the same
candidate run, the snapshot's early Git command batch finished by
about 259 ms, so speeding up individual Git calls would not explain the
remaining wait. This does not distinguish native post-processing from
WebView delivery or scheduling.

The file-list result changed sign when the package order reversed:
20,000 commits first had medians of 1049 → 1102 ms and 1125 → 968 ms;
100,000 commits first had 1200 → 904 ms and 1074 → 1161 ms.
The candidate passed 40 focused renderer checks and five packaged
first-status scenarios (including a held Git scan and external HEAD
movement), but did not consistently improve cold startup. It was not
retained. The exact candidate patch, package and 16 run receipts are
under `target/local-review/dev-eager-startup-status.3gV9jB`.

With the normal startup scheduler, the next diagnostic aligned native
status markers in `driver.log` with the WebView's navigation clock.
The marker is off in ordinary launches; `--diagnose-startup` enables it
without recording repository paths or request payloads. In one run per
fixture order, the first snapshot took 43–79 ms to build, then took
56–68 ms from native command return to the WebView resolving its IPC
promise. The file-list DOM took another 216–259 ms after that reply.
On the second fixture the corresponding post-reply interval was 47–74 ms.
The measurements support prioritizing renderer work after snapshot
publication, rather than tightening the already fast Git status command.
The exact package, logs and derived `phase-summary.json` are under
`target/local-review/dev-native-status-timing.w2DixD`.

### Large diff opening and scrolling

Run the opt-in `desktop:native-large-diff-performance` target with
`--package "$archive" --expect-package-sha256 "$sha"`. It opens a real
252,127-byte patch with 6,000 changed lines. It checks mounted source text in
Hunk, Inline and Split, verifies the raw patch and clipboard when Full view
is available, and compares the checkout before and after. The renderer
measures trusted click dispatch to the first source row and next animation-frame
callback, not paint. It records edge jumps and six repeated Hunk viewport
scrolls separately from opening.

Add `--performance-diff-first-input` to send trusted Page Down immediately
after the opening observation, before inspecting the full patch. This probe
uses the renderer clock for key dispatch, scroll-event delivery and the next
frame callback. Use the same scenario options for both packages.

For a separate control, `--performance-diff-settled-entry` waits for
two frame callbacks after opening Changed Files before clicking the file.
The report retains both click-to-diff and the end-to-end interval from
before that Changed Files activation, including harness and wait time.
Do not mix settled and immediate receipts or use the control to hide
the cost of the immediate workflow.

For a comparison on one host and private display, retain both reviewed archives
and their source receipts, then run:

```sh
python3 tools/run-native-performance-comparison.py \
  --suite large-diff-performance --samples-per-variant 10 \
  --baseline-package "$baseline" --baseline-sha256 "$baseline_sha" \
  --candidate-package "$candidate" --candidate-sha256 "$candidate_sha" \
  --output "$new_evidence_directory"
```

Two samples per variant are diagnostic only; use at least 10 for a median
decision and at least 30 for the report to include a p95. Keep WSLg session,
private Xvfb, Windows and macOS results separate. Check the packaged
`desktop:native-diff-rendering` and `desktop:native-diff-line-selection`
journeys before treating a faster viewport as usable. Reuse a pinned archive
only when its source receipt covers the code under test; its checksum alone
does not establish source freshness.

For cold startup, pair `--diagnose-startup` with
`--performance-dirty-files 1000 --performance-largest-first` in the
large-repository suite. Separate snapshot publication, the first Changed Files
window, Angular's after-render observation and the next frame callback. A large
interval is not by itself evidence that Git or layout owns it. The existing
500 ms graph and 750 ms line totals goals are optimization targets, not CI gates.
Use `--performance-interactions` on the same large fixture to measure
typing, keyboard graph navigation, tab switching, opening a changed file, and
stage/unstage. The suite
reports visible feedback separately from the confirmed mutation result, and
checks the Git index for stage/unstage. First feedback is whichever is
observed first: the pending state or the confirmed result. A mutation
that completes before the pending state is observed has a feedback
sample, but no progress sample.
The switch probes cover both tab directions plus uncached and cached
workspace visits. For a switch, the destination footer is feedback and the
destination's own visible HEAD row is the result. Counting any visible
commit row could mistake the old graph for the new one.
For opening a changed file, row selection is feedback and the expected added
line in that file's diff is the result. On private Xvfb the probe verifies the
intended target under the native pointer before clicking and checks the
resulting trusted click. This avoids measuring a neighboring control on a
zoomed WebView. These DOM observations are not compositor paint timings.

An interleaved comparison of `e133d8f` and `f133360` found that the
newer package eliminated 6,000 token elements per layout. With two
samples per package, first-row DOM medians were 367 → 348 ms, but
click-to-next-frame medians were 1380 → 1400 ms. The first Hunk
edge-to-edge scroll sample still took 1.2–1.8 seconds; the later
Inline and Split samples took 78–121 ms. These measurements do not
establish a consistent opening improvement. They point to work beyond
token preparation and justify profiling or limiting mounted rows next.
The four reports are under `target/local-review/dev-large-diff-open-profile.Jx1Q7y`.

A second interleaved experiment on the same `f133360` archive changed
only row `content-visibility` at runtime, verified the winning CSS
property in each layout, and kept the same 6,000-line patch. Turning
off containment did not help: the click-to-next-frame median went
from 1216 to 1567 ms, and the first Hunk scroll sample from 1275 to
1487 ms. All four runs still passed exact-text and checkout checks.
This change was not retained. Script and receipts:
`target/local-review/dev-large-diff-css-experiment.tX9Eny`. The next candidate should reduce
the number of independent row layout regions rather than remove
off-screen layout skipping.

Grouping large unwrapped diffs into 64-row containment regions kept
all 6,000 change lines mounted. With two interleaved samples per build,
click-to-next-frame medians moved from 1394 to 718 ms; first-row DOM
was roughly unchanged (457 to 469 ms). The initial Hunk edge jump
took longer in isolation (1506 to 1835 ms), while Inline improved
(128 to 44 ms) and Split was similar (98 to 92 ms). A second
interleaved run found the same trade-off: faster opening (1286 to
682 ms), slower first Hunk viewport scroll (1421 to 1729 ms), and a
much faster edge jump after that first scroll (273 to 15 ms). These
scroll probes include geometry reads; no steady scrolling FPS or
paint-time claim is made. The change retains the faster opening and
subsequent jumps while leaving the first Hunk scroll as a profiling
target. Wrapped diffs still use per-row containment.

All eight packaged runs preserved exact diff text and checkout bytes.
Browser tests verified viewport-end scrolling, distant hunk navigation
in all layouts, and wrap switching. The patch, archive, scripts and
reports are under `target/local-review/dev-diff-row-containment.r7fdkZ`.

The slowdown on the first Hunk scroll is not explained by synchronous
scroll geometry reads. In a four-run phase probe, the grouped package
spent 0 ms reading scroll geometry and about 2 ms writing the offset,
but the scroll event arrived 1367–1585 ms after the probe started.
The old package spent 44–60 ms writing the offset and still took
1143–1279 ms to deliver the event. A trusted Page Down check reproduced
the regression: 1060–1361 ms before grouping versus 1553–1572 ms after.

Two further four-run probes used the same grouped package and changed
only renderer styles. Neither hiding partial-selection buttons nor
replacing max-content grid widths with fixed tracks removed the delay.
These were diagnostic overrides, not product changes. The remaining
delay is between navigation input and scroll/frame delivery, not normal
Git operations or the geometry getter itself. Next experiments should
reduce the number of mounted rows and explicitly verify deep navigation,
line selection, wrapped text, and access to the full patch. The scripts
and all sixteen exact-text-verified receipts are under
`target/local-review/dev-large-diff-scroll-phases.fKqGgU`.

A diagnostic first-mount package kept only the first 384 Hunk rows
mounted, with inert space in place of the rest. It is not an editor:
deep navigation and selection were not implemented. Compared with the
full grouped viewer, first-row DOM was 494 → 98 ms and click-to-next-
frame was 760 → 147 ms (two samples per package). The first trusted
Page Down still took 2670–2996 ms versus 1945–2113 ms on the full viewer.
The key also arrived substantially earlier in the prototype's startup,
so the result does not establish a steady-state scroll regression.
The experiment confirms that a bounded initial mount helps opening but
does not, on its own, fix first input delivery. The diagnostic source
change was reverted and its archive quarantined outside build outputs.

An isolated GTK 3 text widget mounted the same 6,000 change lines, using
addition/deletion colors and verifying exact buffer text. Across four
private Xvfb launches, buffer insertion took 4–7 ms, the GTK after-paint
callback arrived 22–26 ms after insertion began, and advancing one
viewport reached its after-paint callback in 9–23 ms. This is a
read-only feasibility probe, not an app-to-app comparison. It does not
include Git IPC, the packaged shell, split view, partial staging, or the
full diff interaction model. Keep the native surface an experiment
until an integrated candidate can prove those behaviors and a lower
end-to-end latency. Sources, diagnostics and receipts:
`target/local-review/dev-diff-first-mount-prototype.CCUm7s`.

### Windowed large-diff candidate

The windowed viewer mounts a bounded set of rows from the first render.
Hunk, Inline, and Split share source-based navigation; wrapping uses measured
row heights. Full view exposes the entire patch for Find and text selection.
Copy patch and partial staging remain independent of which rows are mounted.
Against `fa185ea`, 10 interleaved runs per archive reduced click-to-first-row
DOM from 434 to 107 ms and click-to-next-frame callback from 703 to 226 ms.
Windowing alone did not fix the first Page Down stall.

The standalone GTK probe in `tools/probe-native-diff-surface.py` uses the same
real patch and private Xvfb. It has no packaged shell, Split view, or staging
workflow, so it does not qualify a native replacement. Review artifacts:
`target/local-review/large-diff-viewport.fE6gFW` and
`target/local-review/dev-copy-diff-patch.G5KjM4`.

### Isolating the first Page Down stall

On the scoped Linux archive (`301ab7cb…`), 30 interleaved runs per mode on
private Xvfb changed only Graphics Compatibility Mode:

| Observation | Normal launch | Graphics Compatibility Mode |
| --- | ---: | ---: |
| Opening callback, median | 138 ms | 121 ms |
| First Page Down, three quarters of a viewport, p95 | 3,505 ms | 159 ms |
| Repeated Hunk scroll, median of per-run medians | 67 ms | 4 ms |

These are animation-frame callbacks, not measured paint. In a separate
10-per-archive normal-mode comparison against the pre-font archive, opening
was 147.5 → 144.5 ms, and Changed Files-to-diff was 230 → 227 ms. Default
first scroll still missed the target. The per-archive and same-archive
comparisons are separate and must not be pooled.

A default-mode stack capture put most work on the Skia paint workers, not the
Angular handler or Rust app: their CPU times were about 1,488 and 1,459 ms
during a 1,961 ms interval. A key-handler timer ran after 4 ms. Most of 575
paint-worker stack samples included LLVM. On this software-rendered host,
private Mesa cache reuse reduced 1,842 ms with eight misses to 230 and
195 ms with eight hits; disabling that cache returned to 2,283 ms.
These are diagnostic samples, not p95s. Tests that reduced the scroll spacer
or simplified the surrounding effects did not remove the cold stall.
A D3D12 control reduced first scroll to 281–353 ms, but increased opening to
293–358 ms. Neither control justifies changing the default graphics path.

Use **Launch in Graphics Compatibility Mode** only when needed. The
compatibility font aliases are also scoped to that opt-in Linux launch:
applying them to default graphics regressed diff opening. No system driver
or cache settings need changing. Keep cold and warm cache cohorts separate;
the harness records active graphics overrides and fingerprints custom cache
paths. See Mesa's [shader cache controls](https://docs.mesa3d.org/envvars.html).

The scoped archive passed packaged first-status and diff-rendering suites,
32 focused Chromium/WebKit startup and diff checks, and native keyboard
diff checks under WSLg in both graphics modes. The WSLg keyboard suite
checks exact Full view text, an unchanged review checkout, and real partial
staging. On an existing display it omits only a final compositor screenshot
that could hang after behavior had passed. These WSLg checks were not p95
samples. Browser OS fixtures verify font-policy selection, not native
Windows or macOS behavior. Native baselines for those OSes are open.

The comparison, exact package, and diagnostics are retained in
`target/local-review/compatibility-font-scope.uhVbgF`, including
`large-diff-requalification`, `default-diff`, `diff-thread-profile`,
`diff-shader-cache-control`, and both `wslg-keyboard-proof-*` runs.

### Startup and ordinary interaction limits

A checksum-pinned diagnostic on the workspace-recovery package
(`7c530b37…`) ran normal → compatibility → compatibility → normal
on the same private display. The first Page Down callback took
1,957–1,961 ms in normal mode versus 17–18 ms in compatibility mode.
These are two samples per mode, not p95 values or measured paint.
Keep the opt-in launch mode; this does not qualify a default switch.

Two cold-process diagnostic runs on that archive, with 1,000 dirty paths
and the 100,000-commit fixture first, observed the destination HEAD row in
122–163 ms when switching back to the large tab, 510–638 ms on the first
workspace visit, and 115–200 ms on a cached workspace visit. Cold graph DOM
arrived at 422–495 ms on the navigation clock, but line recaps at
1,096–1,312 ms. The slow-read stack identified `syncGraphHeader` as the
caller of a `clientWidth` access that took 144 ms in one 20,000-commit
trial. That read can pay for earlier layout work; it does not prove that
the graph header builds an expensive layout itself. The same read took
14 ms on the other fixture. Receipts:
`target/local-review/performance-priority-baseline.fQBzNQZJ`.

On the 100,000-commit, 1,000-dirty-path fixture, the scoped fonts in
compatibility mode reduced median process-to-graph from 1,171 to 792 ms
and authoritative line totals from 1,533 to 1,126 ms (10 runs per archive).
That is still above the 500/750 ms optimization targets. The first render
must report unscanned changes as loading, never clean.

The smaller startup graph buffer didn't help: process-to-graph changed
from 843 to 855 ms and line totals from 1,175 to 1,199 ms. Earlier native
status dispatch cut line totals from 1,208 to 1,079 ms in a separate
comparison, but graph readiness changed from 819 to 824 ms. It missed both
targets and changed startup ordering on platforms without native validation.
Neither experiment was retained. The original Git timer and status behavior
remain in place. Evidence: `target/local-review/startup-graph-viewport.MK0WEz`
and `target/local-review/startup-status-dispatch.Xbbaec`.

For deeper localization, add `--diagnose-startup-dom-costs` with an exact
package in private Xvfb. This includes scroll position getters: like size
reads, they can force layout for earlier DOM changes. The separate `--diagnose-startup-process-cpu` probe
requires a cold-process launch and samples only the owned process tree.
Neither probe measures paint; compare like-for-like samples.

On `--startup-only` runs, `startupProcessCpu.rendererWindows` reports WebKit
main-thread runtime and runnable wait between samples collected entirely
within each phase. Compare these with `sampleSpanMs`, not the whole phase.
Collection and scheduler accounting are asynchronous, so CPU deltas can
slightly exceed the sample span. Insufficient samples, ambiguous process
identity or unavailable counters omit the affected window, not zero it.
With `--diagnose-startup-graph-model`, compare `graphFrameGraphColumnAriaWidth`
and `firstFileRowFrameGraphColumnAriaWidth` under `renderer`. These are the
separator's declared values (or null if absent), not measured pixels.

For late first-status dispatch, `--diagnose-startup-status-timers`
requires an extracted, checksum-pinned `--startup-only` run. It records
the requested delay and callback entry for each observed startup
repository timer, then its first guard result, read intent, or
cancellation. Keep these diagnostic runs separate from qualification.
A report with `statusTimerAlreadyScheduledAtInstall` set, or without
the first timer arm, cannot measure the first arm's lateness.

An earlier archive (`fc0edb77…`) was used for the routine-action comparison:
30 runs per graphics mode, 100,000 commits, private Xvfb. Its event-to-first-
feedback p95 values are useful as a diagnostic, not default-mode qualification
of the final scoped build:

| Action | Normal launch | Graphics Compatibility Mode |
| --- | ---: | ---: |
| Arrow Down in graph | 210 ms | 82 ms |
| Switch repository tab | 123 ms | 63 ms |
| Type into Changed Files filter | 68 ms | 27 ms |
| Stage one file | 125 ms | 71 ms |
| Unstage one file | 91 ms | 52 ms |

These are feedback times, distinct from confirmed Git completion; both
mutations were verified against the index. See
`target/local-review/linux-native-font-stack.qe6sRE/routine-interactions-qualification`.
For the optional local-only package build profile, see
[the README](../README.md#build-a-linux-package).

### Selected stash: scope planning versus Git execution

For 512 selections from a synthetic inventory of 100,000 paths, the
optimized Rust scope builder produced the same literal exclusions in about
25 ms instead of 410 ms. With one selected path, the linear scan was faster,
so the app still uses it for small selections.

Do not infer an end-to-end speedup from that microbenchmark. In a packaged
20,000-path fixture with 512 selected changes, IPC timings varied widely.
A separate Git Trace2 run measured 11.72 seconds of an 11.87-second IPC in
`git stash push` itself. Both packages saved exactly the requested files
and retained unselected tracked and untracked changes. Reducing Git
execution time without weakening path isolation is the larger remaining
opportunity. The fixture, package checksums and receipts are under
`target/local-review/native-stash-scope-performance.ZITQN9`.

An owned follow-up isolated Git's pathspec cost. On a 20,000-path index with
512 ordinary file edits, the existing scope encoded 14,309 exclusions and
`git stash push` took 8.98 seconds. An experimental command with 512 positive
literal pathspecs took 0.47 seconds. Both runs saved the same paths and left
the same staged, unstaged, and untracked state. The experiment is not the
production path: a selected staged deletion proved why Git cannot always use
positive pathspecs. It failed to match the deleted path in the current index,
while the exclusion plan saved it correctly. Any fast path must preserve the
fallback for that case and rule out accidental directory or rename scope
before changing a checkout. The scratch fixture and result are under
`target/local-review/stash-positive-pathspec.QlWPlp`.

The guarded implementation in `cc63871` ran against the previous package
(`e698a01`) in baseline/candidate/candidate/baseline order. In the 20,000-path
fixture the packaged IPC took 1.42–2.48 s before and 361–378 ms after for
64 selected files; for 512 files it took 10.07–10.20 s before and 1.23–1.26 s
after. Each sample independently verified exact stash contents, unchanged
HEAD and index tree, and preservation of both tracked and untracked
neighbors. The package also passed 17 focused native stash scenarios. This
is a synthetic IPC timing, not a guarantee for every repository or stash
mode. The compact path is reserved for ordinary indexed file modifications;
deletions and other complex cases keep the exclusion plan. All 60 scoped
Rust tests also passed using an extracted Debian Bookworm Git 2.39.5
archive, without replacing the host's Git. Evidence is under
`target/local-review/dev-stash-compact-scope.DZTdom` and
`target/local-review/stash-git-239.RQNUvK`.

Shared-reference fixtures create local branches, remote-tracking branches, and
tags with matching names. Under both `core.warnAmbiguousRefs` settings, native
snapshots must retain namespace-relative names and the correct upstream. Tag
inspection and deletion use the returned name, while the local branch, remote
reference, HEAD, index, and working contents must remain unchanged.

The Linux transport-cancellation fixture exits an owned Git wrapper while a
same-process-group child keeps its output pipes open. Cancellation must still
finish in under one second, stop that child, and leave HEAD, index, and working
contents unchanged. Core Unix tests separately retain delayed stdout/stderr and
the original successful or failed parent status when no cancellation is requested.
These checks do not qualify Windows descendant termination after parent exit.

Remote-URL configuration validation is also part of the cancellable operation,
before Git starts a transport. A Linux core fixture blocks an owned configuration
FIFO; native acceptance separately holds the URL-validation query in the owned
Git wrapper. Cancellation must finish while that hold remains active, reap the
query, and leave HEAD, index, and working contents unchanged. No network fetch
or implicit retry is needed to release either fixture.

Clone-policy integration fixtures use private global/system configuration in
isolated subprocesses and allow only file transport. The native fixture blocks
HTTPS before presenting a synthetic credential-bearing rewrite, then requires
`credentialsInUrl` for global, destination, and remote-conditional settings,
without a leftover destination. A safe rewrite must still clone the owned source.
An owned wrapper separately holds clone's `--get-url` review: cancellation must
finish within one second while the hold remains active, reap the process, remove
only the reserved empty destination, and preserve source HEAD, index, and bytes.
Template fixtures separately require HTTP and SSH password rewrites to be
refused despite a configured `transfer.credentialsInUrl=allow`, while a safe
template's rewrite and marker file remain usable. HTTP username-only template
URLs remain outside this qualification; see the explicit boundary in
[authentication.md](authentication.md).

The Linux harness starts its driver and headless display in private process
groups. Teardown stops and waits for surviving group members even after the
leader exits, before deleting owned fixtures. Deterministic tests retain a
SIGTERM-resistant writer and require it to stop; another test refuses to signal
the test runner's group. If shutdown cannot be verified, the harness fails and
retains the fixture instead of racing its deletion. Cleanup errors are not
converted into passing acceptance results.

Native keyboard smoke checks compare ordinary Tab navigation from the main and
workspace menu buttons with Tab dismissal from an open menu. Focus must reach
the same outside control, not a removed menu item. Renderer checks additionally
cover Shift+Tab, the welcome screen's document boundary, reopening menus,
Escape restoration, and pointer-down dismissal without waiting for a click.
Busy-menu regressions additionally disable every workspace action both before
opening and after focus enters the menu, then compare Tab/Shift+Tab with normal
closed-menu focus order. A packaged native fixture starts a real renderer fetch,
holds only its owned Git process, and checks menu dismissal and focus while that
operation is still pending, without patching Angular state or the native bridge.

Core cursor regressions separately verify that failed metadata initialization or
refresh remains an error on subsequent page requests, even after metadata is
repaired, until an explicit refresh successfully initializes the cursor again.
They cover both the in-process and Git CLI initialization paths; these exact
failure points are not injected into the packaged IPC scenarios.

Control-character fixtures create ordinary commits containing field/record
separator bytes in author names, subjects, and bodies, including message text
shaped like a forged history record. Packaged checks compare commit IDs against
independent Git traversal and each affected field against a separate Git query
across initial loading, pagination, and refresh, with non-ASCII author text and
configured UTF-16 log output overridden by the UTF-8 transport. Core tests also
reject truncated,
duplicate, invalid-OID, and unframed records and check that malformed raw NUL
messages cannot inject history. An owned signature helper proves that configured
signature presentation is not executed by history loading or tip discovery.

Stash-label fixtures likewise preserve control characters and Unicode under
configured UTF-16 log output. They compare stack selectors, IDs, and labels with
independent Git queries, retain duplicate stash objects, and exercise rename,
apply, drop, and pop against exact owned contents. Deleting an externally created
long-label stash retains its complete object behind operation recovery; only the
display preview is bounded. Restoring its recovery branch must restore the full
saved file contents. Core checks separately reject malformed stash frames and
verify that stash listing does not execute configured signature presentation.

Stash deletion requires the selected object ID as well as its mutable stack
selector. Core and packaged IPC checks reject a shifted selector before recovery
capture or deletion. The packaged UI scenario uses an owned Git reference lock
to refuse deletion, checks that the confirmation and focused inline error remain,
then removes only that lock and explicitly retries. Renderer checks additionally
cover pending-action dismissal and duplicate-submit guards, repository navigation
before a reply, keyboard focus trapping/restoration, and long labels in a narrow
reduced-motion viewport.

Plain apply/pop and latest-pop IPC also require the displayed object ID. Owned
fixtures reject shifted selectors without changing files or index bytes, apply
an older selected entry without removing it, preserve conflict stages and the
stash on failure, and distinguish successful application from refused removal.
A configured owned merge driver adds a different stash during application; the
selected contents must still be applied and the changed stack must remain intact.
The native Pop button is separately exercised with an owned stash-reference lock:
the persistent warning must explain that changes were applied and must not be
applied again. Only explicit deletion completes removal after repairing the lock.
Renderer checks cover captured menu/palette repository ownership and later
inspection/navigation while an action's reply is pending.

Immutable stash-preview checks read an older selected object after another stash
has moved its ordinal. Message text, tracked/untracked file lists, and patches
must all describe that same object under UTF-16 log output, notes, and forced
colour configuration. A signed-looking owned stash first exercises a configured
verifier to establish the fixture, then proves preview does not run it and does
not label the object unsigned. SHA-256 fixtures separately inspect tracked and
saved untracked files. Core checks also bound large messages and refuse to infer
signature absence from incomplete headers; renderer checks ensure later file
inspection retains the selected object ID after metadata refresh.
The packaged UI separately displays the Unicode stash body, then opens a saved
file after an external stash store has renumbered the stack; the diff must still
show the selected stash's contents without component-state injection.
Older listed stashes absent from the loaded history open directly through the
external-summary path, which also uses explicit UTF-8 and suppresses presentation
output. Renderer coverage checks that this selection does not fetch unrelated
commit pages.

The full suite also exercises bulk-discard confirmation and capture creation,
refusal of partial discard after an external edit followed by reload and explicit
retry, restoring and staging a file
from an earlier commit, and saving edited conflict
output through the production UI. Independent Git/file assertions verify those
results; renderer-only tests separately cover delayed-reply races.
Packaged IPC checks also verify raw untracked-binary discard/recovery without
executing a configured text converter.

The earlier Debian candidate
`1b3c8b5274a25c56e5b52c6ff02bcc7780c209e8875b4be0beb705ef7eb4b180`
passed package verification and the complete headless native suite: 228
scenarios passed, including checkpoint deletion, stale-review refusal, editor
and file-tool workflows, and eight right clicks delivered only to the owned
Xvfb/application window. The candidate built from the source at `10c2866`
`1ce7f469980c33600572f8fec7e628a180e8184cfc750d5f59e28f6847befa46`
passes package verification and the complete headless native suite: 229
scenarios passed, including eight right clicks delivered only to the owned
Xvfb/application window. The report records the same package SHA-256. A later
test-only Clippy correction changes a package receipt input without changing
production code.

The later local Debian candidate associated with commit
`4438e93d15c18a18f6f6b5a7a6b3dd4df0857f96` has SHA-256
`a43736a8008bb57ddee6351361009e4e9a83797c2cf3309172341592337a516a`.
Its full headless report records `passed: true`, 229 distinct scenario names and
eight owned-window XTEST pointer deliveries on
`Linux-7.0.0-42-generic-x86_64-with-glibc2.43`, using Git 2.53.0. The report
sets `inheritedGitEnvironment: false`. Its retained location is
`files/native-4438e93d/full-1794158458131433925/report.json` in the session
artifacts, not a repository or CI artifact. At this review the retained `.deb`
was independently hashed and matches the report and completed Task receipt.
The packaged `usr/bin/git-khronos` bytes also match the report's executable SHA-256
`3f4d5a293f4ea7f117c9a992a6bb37aa0d76043ca9e1c1ecb08ab6ad9191f1a9`.
The session build checkpoint associates the package with the commit; the report
and receipt themselves contain no Git commit ID. The receipt records an input
checksum, not a source-revision attestation. This evidence does not qualify
later source changes or substitute for the separate inherited-environment,
GitLab catalogue and performance suites. It does not qualify the later
descriptor-guarded discard implementation described below.

The later completed
[GitHub run 42504326903](https://github.com/Git-Khronos/Git-Khronos/actions/runs/42504326903)
for that commit passed the focused Windows source-test job, Linux checks and
renderer acceptance, and packaged-native acceptance. At this commit the
Windows ignore selectors shared one PowerShell step, so the step's success
alone does not establish that each selector succeeded.
At this review `nx.json` had neither `nxCloudId` nor `nxCloudAccessToken`;
Nx Cloud monitoring was unavailable.
Because the workflow cancels an earlier run on the same ref, wait for that run
to finish before dispatching another. A new run for a later final commit must
retain its own package, report and source identity.

The subsequent
[run 42520781486](https://github.com/Git-Khronos/Git-Khronos/actions/runs/42520781486)
failed its Windows ignore-publication test and Linux recovery-permission test.
[Run 42521640442](https://github.com/Git-Khronos/Git-Khronos/actions/runs/42521640442)
passed the Windows source job and the Linux recovery-permission test, but its
Linux suite failed an ignore-publication outcome regression; packaged acceptance
was skipped. The follow-up restores the early unsupported-platform refusal and
the uncertain outcome for a destination linked to the staging file. A later
full CI and packaged run must qualify the exact source being released; the
earlier results do not qualify later commits.

A disposable Linux real-Git probe confirmed that replacing a parent directory
can redirect tracked deletion outside the worktree. Tracked deletion is now
refused on non-Windows platforms. Focused native Windows CI tests cover
ancestor-handle rename protection, tracked deletion and working-file previews;
the complete Windows application remains unqualified. An earlier real-Git
regression swaps an untracked file's reviewed parent for a symlink before Git
starts reverse-apply and confirms refusal with the outside file and index
preserved. That timing is not sufficient to qualify discard safety. In a
separate disposable Linux/Git 2.53.0 probe, `strace` delayed Git after reading
the file and immediately before the reverse-apply unlink; the reviewed parent
was then replaced by a symlink to an outside directory. The untracked-discard
case deleted an outside sentinel and Git exited 0; the tracked-discard case
also deleted the outside sentinel and Git exited 128. This is a confirmed race
in the then-current Git `apply` implementation, not a safe outcome. The current
Linux source replaces that mutation path for root-level entries with held
worktree/recovery descriptors and descriptor-relative renames, refuses nested
paths and refuses discard on other platforms. Source regression tests
substitute links at the mutation boundary and check the outside file and index.
The new source is not qualified until final CI and packaged acceptance; the
probe above remains historical evidence for the superseded implementation.
See the capability audit.

Tracked and untracked working-directory comparisons likewise preserve raw text
and binary previews without executing converters. Large comparison previews are
explicitly truncated; the backend bounds collected diff stdout during the read,
rather than buffering the entire diff before trimming the response.
Untracked summary statistics use symlink target-path bytes without opening the
target. Native checks cover external, binary, directory, dangling, and newline
targets, plus non-UTF-8 text, empty/CRLF/binary files, and large streamed counts.
Binary-prefix checks cover NUL bytes immediately before and after Git's 8000-byte
probe boundary and beyond a streamed-read boundary, preserving later text counts.
Attribute scenarios cover forced text/binary, custom diff drivers without running
their text converters, inherited/info rules across a wide path set, and
files immediately below, at, and above a configured large-file threshold.
SHA-256 repositories have a separate native statistics fixture.
Index-only executable attribute files and attributes inside sparse-index trees
are checked without rewriting the original index or hydrating excluded files.
They also refuse linked recovery directories, patches, and existing or dangling
marker links, verify that external bytes and permissions remain unchanged, and
exercise recovery, redo, and deletion after the invalid entries are repaired.
Ignore-file scenarios preserve existing non-UTF-8 rules, refuse linked rules or
another writer's lock, retry after lock removal, untrack only the selected literal
filename, and leave rules unchanged when Git refuses to untrack staged contents.
Operation-storage scenarios retain external data when rebase support is linked,
refuse starting rebase or controlling a split through redirected support, and
keep native Abort available. Linked or dangling no-commit journals refuse before
replay/control; repairing the owned journal permits a normal explicit Abort.
Literal-file scenarios use wildcard-, bracket-, and Git-magic-looking filenames.
They restore only the selected path while preserving dirty neighbours and their
index entries, and isolate commit/stash previews, comparisons, and file history.
Selected-stash scenarios roll back both names of a rename in ordinary and
staged-only modes, including literal pattern and newline filenames. They preserve
unselected staged/working contents, refuse visible or ignored data occupying the
old name, verify keep-index capture and restoration from the original base, and
check that the explicit restore-index option overrides repository configuration.
An unselected non-UTF-8 untracked filename remains in place when selected stashing
includes untracked files; scope exclusions use raw Git filenames, not display text.

The packaged smoke suite also deletes an owned untracked binary file from
Repository files, locates its filename in Recovery History, restores its exact
bytes, and removes the capture through the UI. It checks dialog focus, the
unchanged index and HEAD, and refuses applying or removing a capture changed
after review, without injecting component state. It also checks that a replaced
recovered capture is marked for review and cannot be discarded again.

Each run writes a JSON report, screenshots, and driver output below
`test-results/native/`. Reports include the package and executable SHA-256
digests, platform, Git version, scenario list, and performance timings where
applicable. Repositories, application data, global Git configuration, and
signing material live in a disposable directory.

Native terminal fixtures also use a disposable home and `/bin/sh`, without
inherited `ENV` or `BASH_ENV` startup scripts. Read-only requests and element
lookups have a two-second transport retry window; the initial request retains
its normal timeout. Clicks, navigation, and action scripts are never automatically
repeated after an ambiguous transport failure. Session creation retries only a
refused connection, never a lost response that may already have launched the app.
Read-only wait predicates tolerate
document replacement, and reload waits for a new document identity before
checking restored UI state.
Visible-control actions additionally require a nonzero viewport intersection,
an enabled non-inert control, and a center-point hit test before issuing one
native click. A failed or ambiguous click is retained as a failure, not replayed.

Terminal acceptance executes Git in the actual PTY, checks its selected working
tree and staged bytes, and verifies owned shell PIDs disappear after natural
exit and after explicitly closing a shell that ignores HUP. New shells clear
the shared Git-context overrides while retaining PATH, user Git configuration,
and SSH-agent settings. Shell startup files remain under the user's control.
Backpressure acceptance fills an owned stopped shell's raw PTY input buffer,
then opens, resizes, and writes to another terminal while the first write is
pending. Closing the blocked terminal must finish promptly, reap its shell, and
settle the pending write. Renderer tests separately verify per-tab input order,
close/write races, and cancellation of queued suffixes after a write failure.
Renderer close-failure fixtures reject the close reply and verify the screen and
tab remain available, the error is announced, retry targets the failed tab even
if another tab is active, and pre-close queued input is not sent afterward.
These deterministic reply failures are renderer coverage, not a claim that a
native process-termination failure was induced.
Native Rust fault-injection tests separately retain real, test-owned child
handles across status, kill, and wait failures, then explicitly retry cleanup.
A controlled per-child lock verifies concurrent cleanup does not hold the shared
registry. Exit notification is gated on both completed output handling and a
reaped child, with one notification claim across competing cleanup paths. The
packaged-app fixture captures actual terminal events, requires complete final
output before a single exit event, and checks that the owned PID is gone.
Renderer startup fixtures fail add-on initialization and partially completed
mounting, then verify disposal, native close requests, preservation of other tabs,
and explicit retry. Cleanup-refusal fixtures retain the failed startup ID and
block another startup until cleanup succeeds; repository teardown also retries
that outstanding session. A packaged-app fixture injects a one-shot DOM append
failure without production test hooks, captures the real owned shell PID before
the test-owned launcher execs `/bin/sh`, and verifies that error handling reaps it
before offering a successful fresh startup. The native bridge is not replaced;
the launcher's PID record and the native registry are checked independently.

Authentication renderer tests cover interrupted listener registration, rejected
teardown, pending-request recovery, initial snapshot failure, cross-prompt reply
races, cleared credential inputs, and failed cancellation. The native fixture
uses the normal event API with fixture-only unavailable request IDs and dummy
input: it checks that the real broker's refusal does not trap the modal, lose the
next prompt, or falsely report confirmed cancellation. It asserts that the native
pending list is empty before and after; no real authentication request is consumed
and this fixture is not live remote-account authentication proof.

A separate packaged-UI scenario clicks Push in an owned repository whose real
Git pre-push hook calls the shipped askpass helper, accepts a dummy passphrase,
and refuses the push. The native dialog must close and show push-rejection
guidance rather than an authentication failure, without exposing the dummy
value. Local HEAD, the index, working-file bytes and the remote tip must remain
unchanged. This qualifies the packaged prompt/error path; actual server
authentication and divergent-history rejection are covered separately by the
loopback SSH integration test.

Another packaged Fetch scenario uses missing local remotes whose names contain
`certificate`, `ssl`, or a certificate-error phrase. It must show general
transport guidance, never a false HTTPS certificate warning, and preserve local
HEAD, index and working-file bytes. Real HTTPS certificate refusal remains a
separate transport integration check.

A separate Fetch scenario covers missing local target names containing
authentication, SSH host-trust and push-rejection phrases, including an embedded
quote. It requires general transport guidance with no pending credential request
and the same independent local-state preservation checks. Unit controls also
verify that quoted targets cannot override a genuine security or Push failure.

Renderer tests write to `test-results/renderer/` on the default port and
`test-results/renderer-port-<port>/` with a custom `PLAYWRIGHT_PORT`. Native
evidence stays in `test-results/native/`. Playwright clears its output
directory before a run. For concurrent runs that intentionally reuse the
same server, set `GIT_KHRONOS_RENDERER_OUTPUT_DIR` to a different sibling
directory for each run.

Pull requests run the smoke suite against a newly built package. Pushes to
`dev` run the full suite. Manual workflow dispatch can run full or performance
acceptance. CI artifacts retain both the tested package and its evidence.

## Local discard-selection qualification (2026-11-14)

The source at base commit `71997b497a896751853e1328e563788878b40075` passed
`pnpm exec nx run desktop:e2e --args=e2e/renderer/discard-recovery.spec.ts`
(42 tests) and `pnpm nx run desktop:check`. `pnpm nx run
desktop:package-deb` built and verified
`Git-Khronos_0.1.2_amd64.deb` with Task source checksum
`59cf5977acd0b2f257b6f3fb0c6be21c`. The package SHA-256 is
`5984b473872aacca34f11c2112da619e4904b3bb0684a3f6875316f97ed76228`;
the extracted packaged executable SHA-256 is
`0401326a116fd53c260aefb81be3efa155b81c9d36a09665d32bab308ec96cdf`.
The package was extracted, not installed.

The extracted application was exercised through its actual UI with XTEST input
on a private Xvfb display, private D-Bus session, isolated HOME/XDG directories,
and a disposable repository. Mixed root/nested discard was refused without
changing the worktree or index. Pointer and keyboard selection left only the
chosen root file selected; a fresh native preview listed exactly that file and
made no changes until its separate confirmation. The confirmed discard created
a recovery capture, and the UI recovery restored the file. The nested-only
request also surfaced a refusal. Across these operations, staged content and
index, HEAD, unrelated files, and blocked nested contents were preserved.
Sanitized screenshots are retained under the session files as
`discard-sprint-*.png`.

The repository's WebDriver-based native suite was not run: `tauri-driver` and
`WebKitWebDriver` are unavailable, and Python AT-SPI bindings are also absent.
The isolated XTEST run verifies the requested discard UI workflow, but does not
replace full native-suite or accessibility-tree coverage. The production build
also emitted size-budget warnings for the initial bundle and
`app.component.scss`; packaging and verification succeeded.

## Evidence boundary

Production renderer builds must exclude development URL scenario initializers
without increasing the initial-bundle budget. The asset check refuses missing
output and scans every emitted JavaScript chunk for development-only query keys;
ordinary browser sample data remains supported. Native acceptance additionally
reloads an owned three-commit repository with comparison, diff, co-author, and
conflict preview parameters. Those parameters must not create inspections, edit
the commit draft, or change HEAD, index bytes, or working-file contents.

Diff-layout acceptance uses real before/after Git revisions and checks the same
visible new-source line across Hunk, Inline, and Split views, both wrapped and
unwrapped. Toolbar focus, HEAD, index bytes, and working-file contents must stay
unchanged. Reports retain per-layout pixel offsets and screenshots. Renderer
regressions separately cover keyboard layout navigation, manual reading positions,
large fonts, stacked panes, reduced/normal motion, newer navigation overriding
queued restoration, and closing/reopening before rendering. Wrapped-row anchoring
must release on real wheel input and stop scheduling corrections at a clamped
scroll boundary or after closing the viewer.

Blame acceptance separately holds both the legacy and paged Git reads open while
unrelated native controls and renderer probes must remain responsive. A real
100,000-line Unicode fixture checks exact first/middle/final ranges, immutable
attribution, and 100 rendered rows after navigating with the visible Next control.
HEAD, index, and working-file bytes must not change. Renderer coverage additionally
checks initial failures versus empty results, retrying a failed page without
losing the current page, stale-request ownership, large line-number visibility,
compact layout, and keyboard horizontal access to long source lines. New blame
pages cap each pipe at 2 MiB; the compatibility full-file reader caps each pipe
at 16 MiB. Both use the existing 15-second history deadline and refuse incomplete
data rather than claiming complete attribution.

On Linux, Tauri's driver creates the WebDriver session and owns the native driver
process. Before creating the session, the harness checks that the proxy accepts
a connection and waits for a positive status directly from WebKit. The proxy
and native driver are assigned distinct ports. Session creation still goes
through Tauri for capability translation; subsequent commands go directly
to the same native WebKit session. Reports
record this route as `webdriverTransport`. Lost mutation replies still fail the
run: no session creation, click, script, or navigation is replayed after an
ambiguous disconnect.

Commit-preview acceptance configures UTF-16 log output, notes, signature display,
and colour in an owned repository. The native UI must display the selected
Unicode message and unsigned status correctly. Legacy and paginated file-history
IDs are compared with an independent Git query; control characters in the author
and subject must remain text, not become extra records. Repository search must
retain Unicode subjects under the same settings. A separate real SSH-signed
commit must retain both its Unicode body and a valid verification status.
These read-only checks also verify that the preview fixture's HEAD, index bytes,
and working-file contents remain unchanged.

Legacy file-history acceptance uses an app-only Git wrapper to hold one owned
repository's `--follow` read open. Before releasing it, an unrelated native
command and a renderer-state read must complete in under two seconds. An
independent release thread prevents a regressed UI-thread reader from hanging
the test indefinitely. The wrapper does not affect the independent Git oracle,
other repositories, or commands without `--follow`. A changed-tree, unreferenced
commit with an oversized subject separately checks the real IPC output-limit
error, with no large subject inserted into the visible graph. HEAD, index bytes,
and working-file bytes must remain unchanged. The legacy preview retains its
existing 200-commit cap, adds a 2 MiB cap per output pipe and a 15-second read
deadline, and rejects overflow rather than returning a partial list.
A separate held read must return the native timeout before a 20-second fixture
fallback releases the gate, with the recorded owned Git PID already reaped.

The setup-keyboard suite also exercises local branch renaming through the real
command palette and context menu. Modifier shortcuts must not submit a pending
rename or commit the staged draft. Explicit palette rename and context-menu
rename-back must change only the reviewed branch reference, preserve the index,
config and dirty files, and leave the commit-attempt hook marker absent. The
palette dialog must display its checkout and initially focus the name field.

Palette-rename shortcut acceptance additionally checks actual Enter-key default
cancellation. The report retains each chord's delivered modifier flags, target,
final default-prevented state, focus/submit events and independent checkout
footprint before proceeding to the next chord. A failed chord is never replayed.
This distinguishes a browser-default submission from a lost modifier or focus
change without treating an absent final dialog as the complete diagnosis.

The inline WIP stash-message editor has a separate owned-fixture gate. Ctrl+Enter
and Ctrl+Shift+Enter must preserve dirty/index/reference bytes and the commit
draft; ordinary Enter must create one stash containing the exact staged tree,
working blob and untracked blob, without moving HEAD or running the normal
commit hook. This native gate does not emulate a physical IME; composition and
repeat-event flags have separate renderer coverage.

The setup-keyboard suite also runs the five advanced stash review entry points
in an owned repository. Saving must retain distinct staged, unstaged and
untracked contents in the actual stash parents while leaving HEAD unchanged.
Index-restoring apply must reproduce the original index tree and working bytes;
selected-file apply must leave index bytes and the stash unchanged and exclude
the other saved file. Branch-from-stash must preserve the original stash while
restoring its state, and stash-before-switch must retain both old and newly
saved work. The oracle also checks configuration, HEAD and a refusing commit-hook
marker. Test-only owned-file resets separate cases; no app action is replayed.

The setup-keyboard suite additionally exercises explicit fetch and linked-worktree
reviews. With only owned local remotes, ordinary fetch must update the branch
without importing tags or pruning an obsolete tracking ref; explicit prune must
remove that ref without changing local heads/tags or dirty/index/config bytes.
A file-transport depth-one clone must deepen by exactly one commit, then complete
its history to match the owned remote, preserving its checkout data throughout.
Actual move and external-move repair must preserve both dirty checkouts, linked
index bytes, untracked and ignored files, and source configuration. The repair
oracle checks the final registration path separately from working bytes. This
does not qualify a physical directory chooser; picker races have renderer tests.

The setup-keyboard suite also verifies the Unstaged Files line recap through the
packaged UI. An independently constructed fixture contains different staged and
unstaged replacements, a deleted tracked file, untracked text without a final
newline, and binary data. The initial recap must be +4/−3 with one uncounted
binary file and no checkout/index/config changes from reading it. Explicitly
staging the mixed tracked file must change the recap to +2/−2 without moving
HEAD or other references or changing working bytes. This checks index-relative
counts rather than reusing HEAD/commit totals. A separate intent-to-add rename
with one edited line must show +1/−1 unstaged and +0/−0 staged, without
changing the index. Core tests also check a pure rename and deliberately
different repository rename preferences. The installed check then adds one
line externally without changing the porcelain record and expects +2/−1
without any click or index write. Renderer tests separately isolate the
periodic/focus-refresh fallback from live watcher notifications.
`desktop:native-working-tree-recaps` runs this UI workflow as focused packaged
CI coverage and also checks independent staged/unstaged budgets and oversized
status output without counting unresolved conflicts.
The rename fixture also reviews the staged and unstaged diffs and stages and
unstages the pair through the file row. Both previews must show the original
name and +2/−1, with no hunk or line mutation controls. Git must show one staged
rename and, after unstage, both unstaged path changes; checkout bytes, HEAD,
unrelated refs and configuration remain unchanged.

The remote-review suite additionally exercises all six tag/remote-reference
review actions through their actual UI. An owned annotated tag is pushed,
renamed locally and remotely after a fresh exact-object check, deleted remotely,
then deleted locally with recovery retained. An owned remote branch is renamed
and deleted without moving local heads. The independent oracle checks original
tag-object identity and unchanged dirty files, index/config and staged draft;
a refusing commit hook records any accidental commit attempt. Modifier shortcuts
in the rename field must not submit or open background commands. Every remote
is an owned local bare repository; no hosted reference is written.

`pnpm nx run desktop:native-environment` runs the full native suite with inherited
repository-routing, legacy `GIT_CONFIG`, and pathspec overrides pointing at
another owned fixture.
The independent Git oracle keeps its clean environment; only the application
process and driver inherit the overrides. A distinct outside identity must not
shadow the selected repository's native identity. The outside fixture's HEAD,
index, config bytes, and working contents must remain unchanged. Conflicting
outside attributes expose cross-worktree attribute lookup even if an index fallback would otherwise hide
it. This is separate from ordinary full and performance acceptance.

Passing headless acceptance proves behavior of the extracted production
package in WebKitGTK. It does not prove system installation, desktop-entry
integration, distribution-specific packaging beyond the runner, hardware-key
interaction, or a real hosted Git service. Those remain separate manual or
environment-specific acceptance steps.

### Focused packaged sparse checkout

Run this when changing the sparse-checkout toolbar, its confirmation dialog,
or native sparse-checkout commands, without running the full acceptance suite:

```sh
pnpm nx run desktop:e2e:sparse-checkout
pnpm nx run desktop:native-sparse-checkout --output-style=stream -- --package "$archive"
```

For changes to the shared repository confirmation component, use
`pnpm nx run desktop:e2e:repository-confirmations` instead. It also covers
confirmation ownership, keyboard focus, worktree removal, remote removal,
force-push review, and branch publishing. The focused retest planner selects
this profile for edits to that component.
For changes to the commit history review dialog, use
`pnpm nx run desktop:e2e:history-confirmations`. It covers reset previews
and recovery, cherry-pick, revert, detached checkout, rebase split,
keyboard focus, and stale reviews. Shared application-shell changes still
fall back to broader checks in the retest planner.
For edits to the branch workflow dialog, use
`pnpm nx run desktop:e2e:branch-workflows`. This profile covers Gitflow setup,
feature/release/hotfix start and finish reviews, the separate feature rebase,
and recovery after conflicts or signing refusals. It does not run Git or
replace packaged acceptance.

The owned fixture starts in cone mode with a sparse index, an excluded tracked
file, and an unstaged edit. Preview and Cancel must leave that state intact and
return focus to the menu button. Confirming **Restore All Files** must
materialize the excluded file without changing HEAD, staged content, or the
unstaged edit.

Both scenarios passed in 4.6 seconds on Ubuntu 26.04 under WSL2 using the
Debian archive built from `99016b7` (SHA-256
`a32d8bcb6b1419456acd24a7b1371980b098a4a83838a278c9a3dcda40cc5790`).

#### Cone selection in a linked checkout

```sh
pnpm exec nx run desktop:native-linked-sparse-checkout --skipNxCache -- \
  --package "$archive" --expect-package-sha256 "$sha256" --output "$evidence"
```

For [#52](https://github.com/Git-Khronos/Git-Khronos/issues/52), the app
reviewed the new cone and full-index mode in a disposable linked checkout.
Cancel modified neither checkout. Apply moved only the linked checkout's
cone, restored the newly included file, removed a clean excluded file, and
reported the retained out-of-cone edit. The excluded staged blob and all
staged entries remained intact. The sibling's different cone and sparse
index, local config, refs, raw index, and staged and unstaged bytes were
unaltered.

Both scenarios passed under private Xvfb on the extracted `55aad8d7` Debian
archive (SHA-256
`f021e91c951c4f7c7a4bb641ad617da1d84e8e784bc9e0221623a1957c4199aa`).
The local report and stock Git observations are in
`target/local-review/linked-sparse-52-jndGZ9/`. No production code changed.

### Narrow working-tree header qualification

The package built from `6920036` (Debian SHA-256
`1b362e73afa2ab0b09f191a6e578f1dccdf18cd331ff4eb8b6d0c71d925a1e86`)
passed all 28 `desktop:native-working-tree-recaps` scenarios in 21.8 seconds
on Ubuntu 26.04 under WSL2. These cover the compact header bounds, the available
bulk actions, and both theme palettes for the actual Git line counts. The new
palette assertion failed as expected against the previous package from
`99016b7`, whose numeric colors did not change with the theme.
The 94-case Chromium recap, virtualization and discard run passed; the two
targeted compact-header and palette cases also passed on WebKit.

The expanded sparse-checkout suite also checks the exact requested directory
and full-index mode before Apply, verifies that Cancel makes no changes, and
exercises Reapply with a dirty then clean file outside the selection. Reapply
must first name and preserve the out-of-cone edit, then remove only the clean
excluded copy without changing HEAD, staged content, or the in-cone edit.

All six scenarios passed in 14.1 seconds on Ubuntu 26.04 under WSL2 against
the package built from `d298a29` (SHA-256
`86587c96d75f342181704747b0c532c8d0ad45ae2547864521dd2ef988445725`).
The earlier package from `6920036` failed the new scope assertion as expected:
its Apply dialog showed neither the directory list nor the index mode.

The **Back to Edit** regression passes on the Debian package built from
`2e5998e` (SHA-256
`95fb6bfe2b2d42e1c64be6cd08fd72dbebadd555a7827ff457a4d6308d3b85f4`).
It verifies that the directory and full-index choice return to the focused
editor without changing the checkout, and that the next review can apply
the same selection. All seven sparse-checkout scenarios passed in 11.3
seconds on Ubuntu 26.04 under WSL2. The older package from `d298a29`
failed the new check because it did not offer **Back to Edit**.

### Updated toolchain packaged checks

The local Ubuntu 26.04 Debian build from `ad35e6f` used Node 26.13.1,
pnpm 12.23.0, Tauri 2.12.7 and dialog plugin 2.8.4. Its archive SHA-256 is
`83e8c6616005a58bf8f9b42a4ebca7839c30abd694c73367850297151efef628`.
All 56 focused packaged scenarios passed: smoke (19), worktrees (29),
sparse checkout (7), and bulk workspace relocation (1). The relocation
case selected and canceled actual native folder choosers on private Xvfb.
The same archive subsequently passed all 11 `gitlab-fork-ui` scenarios in
69.2 seconds, including real WebDriver stale-element recovery, delayed
catalogue readiness, and one-click navigation without paint frames.
Evidence: `test-results/native/gitlab-fork-ui-1795736468788653639/`.
This is extracted-archive evidence, not an installed release qualification.

### Checkout-visit confirmation candidate

The local Debian package built from `34ea3d8` passed the checkout input
guard and package verification. The retained archive under
`target/local-review/checkout-visit-34ea3d8/` has SHA-256
`83e2e72054e2d6b923d912a395fca824f00c58fe2e6ec22e99933030cfdb0c88`.
All 79 extracted-package scenarios passed: remote reviews (32), worktrees
(29), sparse checkout (7), and GitLab fork catalogue (11). Each suite log
identifies its separate native evidence directory. The package was not
installed, and these results do not qualify Windows shortcut launch.

### History and reference confirmation candidate

The guarded Debian build from `44e3bb0` passed package verification with
the source unchanged. The archive under
`target/local-review/history-reference-44e3bb0/` has SHA-256
`9d42637ceed2ec37d461eacf8ee96905097b4e8246afb73309a7d4419598b94b`.
All 95 extracted-package scenarios passed: recovery (22), remote reviews
(32), stash review (8), detached checkout (28), and merge/rebase review (5).
The directory retains the checksum, source identity, renderer size report,
packaging receipt, and logs pointing to the separate native reports. This
does not qualify an installed upgrade or a hosted release.
The same archive also passed the focused updater target: 25 scenarios,
including six updater-specific checks for keyboard access, consent wording,
and refusing update actions in a build without configured publisher trust.
The same archive also passed `discard-large` (four scenarios) and
`discard-stale-review` (three scenarios). Those suites use disposable
repositories to exercise nested-file recovery and refusal after a review
becomes stale. They do not modify the user's CTI checkout.

### Stash and nested discard candidate

The guarded Debian package built from `27c31d7` passed package verification
with unchanged source. The archive under `target/local-review/current-27c31d7/`
has SHA-256
`20ace8fb8736a80b24f7738feb6330385981b542c0f7577dd1ab32dd094650ea`.
It passed stash clearing (1), GitLab fork catalogue (11), and stale discard
review (3). The large nested discard suite initially timed out twice without
opening a preview. An instrumented repeat showed WebDriver reporting success
without a trusted click reaching the trash button. With the harness change
from `8ca092c`, which checks the painted hit target before a single click,
all four scenarios passed in three consecutive runs on the same archive
(39.7, 47.0, and 44.9 seconds). These scenarios verify recovery of the original
bytes and preservation of staged data and HEAD. Both the failures and the
passes are retained with the package; no application rebuild, installation,
or release was needed for this retest.

### Branch workflow candidate

The guarded Debian package built from `979df50` passed package verification
with the source unchanged. Its archive under
`target/local-review/branch-workflow-979df50/` has SHA-256
`0310d0e6d5d79c16d50d964b048f6ff46387cf5764a997de1b6b6ba593d29a50`.
All eight extracted-package scenarios passed: setup/start/finish (4),
recovery (3), and feature rebase (1). The archive predates the Tab-order
fix in `3055cd2`; that fix has Chromium and WebKit evidence only.

The guarded follow-up Debian package from `9918398` includes the Tab-order
fix. Its archive under `target/local-review/workflow-keyboard-9918398/`
has SHA-256
`33077cb3672bb5a35a1b6018cc483cd18580d64f7c0d38e63bc2522aa639ddb2`.
The packaged branch workflow suite passed all four scenarios, including
Tab from the focused review to **Apply reviewed workflow**, then Enter.
The old `979df50` archive failed that assertion by focusing **Close**.
The newer archive also passed smoke (19) and large nested discard (4)
in parallel after the private-display startup fix in `a033692`. APT's
host simulation showed no removals. No installation or release was made.

### Sparse changed-line search across pinned pages

The previous package could return the same changed-line match more than once.
The 401-commit regression fixture has 201 distinct matches in the stock Git
oracle; the old native engine returned 401 entries. The corrected engine
pages the pinned candidate IDs before applying Git's changed-line filter.
The packaged dialog now returns exactly the oracle's 201 IDs in order for
both unscoped paths and a literal bracketed path. The first page is empty
but incomplete; the next two pages contain 200 and 1 matches.

The package from `d090f0e3` passed both scenarios under private Xvfb on WSL2
(SHA-256 `aace8d2f066148ded21c31fd12008b0d997520caf5868c9a7b7c8229ee84948c`).
The probe moves the searched ref between pages and verifies that the pinned
cursor stays on the original history. It also cancels the diff subprocess
for a continuation, confirms the old rows remain and that process exits,
and retries the same page. The checkout, index, refs and working file are
unchanged apart from the ref move explicitly made and restored by the fixture.
The same archive passed the 2 combined-history and 34 file-history
regression scenarios. All 20 focused Git-core history tests also passed.

```sh
pnpm nx run desktop:native-sparse-changed-line-paging -- \
  --package "$archive" --expect-package-sha256 "$sha256"
```

### Combined history filters across pinned pages

Use the focused packaged profile to compare the application's results
with a deterministic stock-Git oracle:

```sh
pnpm nx run desktop:native-combined-history-search -- \
  --package "$archive" --expect-package-sha256 "$sha256"
```

The fixture combines a mixed-case message fragment (including body-only
matches), an author email, inclusive author-date bounds, a two-dot ref
range, and a literal bracketed path. Near-matches fail one predicate at a
time. Stock Git enumerates the 413 path-and-range candidates; the fixture
ledger and immutable messages determine the 274 matches. The packaged
dialog returned the exact ordered IDs on all three pages (132, 134, 8),
with no gaps or duplicates. Continuations kept the original tip after
`topic` moved. A new search resolved the updated tip, and a replacement
of an incomplete search discarded its old results and continuation and
reported zero matches. The harness restored its deliberate ref move and
verified HEAD, refs, index and file contents.

Both scenarios passed using the extracted archive from `6fcf0a54`
(SHA-256 `6bc05c9fa99d8fdfbe095447c815a53172edcd7b738a4d343bb3068446ceab3d`)
under private Xvfb on WSL2. No application changes were needed. This is
correctness evidence, not a 100,000-commit responsiveness measurement.

### Graph filters between linked worktrees

An owned fixture gives `refs/heads/origin/topic` and
`refs/remotes/origin/topic` different tips with the same display name. The
older merge-inspector archive from `0b5ca9dd` hid **both** tips when the local
branch alone was hidden. The archive from `6fcf0a54` hid only the intended
tip, exercised remote-group hide and individual remote solo, and restored
the two checkouts' separate filters after a new process started. Stock Git
confirmed that refs, HEAD, index and fixture contents stayed unchanged.

```sh
pnpm nx run desktop:native-graph-filter-worktree -- \
  --package "$archive" --expect-package-sha256 "$sha256"
```

The corrected archive SHA-256 is
`6bc05c9fa99d8fdfbe095447c815a53172edcd7b738a4d343bb3068446ceab3d`.
Both graph-filter scenarios passed in extracted WebKitGTK on private Xvfb.
Renderer tests also exercised retired checkout menus, legacy filter values
and exact Smart Branches upstream identity. The unchanged startup asset
budget passed at 1,399,355 bytes; no startup timing change was measured.

### Merge-parent inspection against stock Git

The extracted Debian archive from `0b5ca9dd` passed two merge-inspector and
12 existing mainline-replay scenarios under private Xvfb on WSL2. Its SHA-256
is `1d873f389d8bd809af14477737115feb1bd6cc1d21ed488398d7f23a84502094`.
The checks use the real WebKitGTK parent selector and compare changed files,
counts and patches with stock Git for both parents. An ancestry-only merge
has a complete empty first-parent result but a non-empty second-parent
result. Ref and checkout state are unchanged by inspection.

```sh
pnpm nx run desktop:native-merge-parent-inspector -- \
  --package "$archive" --expect-package-sha256 "$sha256"
```

The first harness attempt completed the open-patch case but tried to select the
next graph row while the diff still occupied the graph pane. The rerun closed
the diff through its keyboard-accessible control and used the same archive.
The production startup bundle measured 1,399,595 bytes against the unchanged
1,400,000-byte budget. This is a bundle-size check, not a startup timing result.

### Packaged merge workflow checkpoint

The extracted Debian build from `71cb301` (SHA-256
`d33f8ae57c0bdb27278e0a9b9f27102b3c2a27e828a89d520fdb427ddb337965`)
passed these focused suites on WSL2:

| Profile | Verified behavior |
| --- | --- |
| `native-merge-preview` | Read-only preview of exact refs, committed nested attributes, and clean fast-forward and two-parent merge outcomes. |
| `native-conflict-navigation` | Resolve seven text, binary, rename, deletion, and gitlink conflicts; Continue commits exactly the resolved index tree with both expected parents and leaves the nested checkout untouched. |
| `native-merge-abort` | Refuse abort when ignored files would be overwritten; after moving those files aside, restore the original branch tip, tracked contents, and autostashed change. |
| `native-merge-rebase-review` | Review merge-parent topology, reject stale destinations, and preserve sibling refs and the original tip. |

Pass the exact archive and its checksum to each profile, for example:

```sh
pnpm nx run desktop:native-merge-abort --output-style=stream -- \
  --package "$archive" --expect-package-sha256 "$sha256"
```

These runs were extracted-package checks, not release or cross-platform
qualification. The archive predates the later Merge Tool copy and conflict
pagination changes.

A separate source-renderer run at `3f87b43` passed all 120 combined
Chromium/WebKit cases for conflict safety, conflict lifecycle, status
pagination, and pull strategies. This run covers the newer Merge Tool
guidance, the merge abort label, and keyboard focus after loading conflicts;
it does not change the extracted-package checkpoint above.

A second extracted Debian build from `65d8870` included the revised
Merge Tool guidance and pagination. It passed nine conflict-navigation
scenarios, including committing the exact resolved tree, and the focused
abort safety scenario. The retained archive SHA-256 is
`dc76efaf563a2d33576a488b9ac3cb287cdb76c30535b5e891f69195ff391af8`.
The archive and its reports were retained after cleaning the disposable
checkout debug profile.


For a build with **Copy draft** in the Merge Tool, use
`desktop:native-conflict-draft-copy` instead of
`desktop:native-conflict-navigation`. It runs the same conflict
resolution and Continue checks and adds a system-clipboard round trip
with an independent Git check that copying left the conflict untouched.
The original profile remains available for historical packages.

### Packaged Git command workflows

Use `python3 tools/native_acceptance.py --suite git-command-workflows --headless
--package "$PACKAGE" --expect-package-sha256 "$SHA256"` with an exact locally
built Debian archive. The suite calls real packaged IPC in disposable full
and partial clones and checks results independently using Git and working-file
reads. It covers content search, tag descriptions, author counts, notes, file
renames, collection, backfill, Scalar registration listing, and a drop preview
including its affected paths. Requires Linux x86-64, a kernel supporting
confined no-replace renames, and Git with built-in history and revision-scoped
backfill. This profile tests packaged command behavior, not interactive input.

For the keyboard flows, use the same command with `--suite git-command-workflows-ui`.
In addition to the command checks, it opens a single commit's drop preview,
checks the two separate Escape/focus transitions, and opens content search
from the palette. It verifies that typing alone does not display a hit, Enter
submits the query, the literal match is marked, and clearing restores input
focus. Both flows leave the repository's HEAD and staging status unchanged.

### Offline partial-clone diff diagnosis

The Debian build from `1ec5c8e9` searched both commits in an owned partial
clone without requesting blobs. With its sole file-based promisor taken
offline, opening commit details or a diff against another commit or the
working tree attempted an implicit fetch for the missing historical blob.
An absent path returned an empty patch instead. App-only Git trace events
and an owned upload-pack receipt distinguished those attempts from the
review action. Reconnecting the fixture and explicitly confirming the
reviewed download made the blob local and the patch readable. This was an
extracted-package diagnosis on private Xvfb; it did not use a network remote.

For the regression check, use a pinned extracted Debian archive and Git with
revision-scoped `backfill`:

```sh
python3 tools/native_acceptance.py --suite offline-promised --headless \
  --package "$PACKAGE" --expect-package-sha256 "$SHA256"
```

The regression passed on candidate SHA-256
`8ec9d5d6b6524b09a0e939a342209223d05100215699d8ede703613a3ec61acd`,
built from `135533de` with the offline diff and high-zoom layout changes.
The commit inspector kept the file list without inventing line counts.
Commit and working-tree comparisons marked unavailable totals as partial.
A trusted diff action reported missing local content distinctly from the
empty patch for an absent path. History, inspection, and review made no
transfer, even after the origin was brought back online. The explicit
reviewed download was the only action to retrieve the blob; stock Git
verified the resulting patch and the unchanged checkout. The same archive
passed the merge-parent inspector and comparison-patch regression suites.

### Packaged GitLab merge-request browsing

```sh
python3 tools/native_acceptance.py --suite gitlab-merge-requests --headless \
  --package "$PACKAGE" --expect-package-sha256 "$SHA256"
```

Debian archive SHA-256
`6d9a21020bc0954afff43ec13b7a3e2afe7ef7553d31d43f09e082d9198e7cc1`
passed on private Xvfb with an owned loopback HTTPS fixture. Opening a
project's merge requests listed the exact target project and paged only on
request. Opening one row used its project-local IID and showed the status
and description as text. A 403 stayed visible without exposing provider
diagnostics, and a disconnected account could no longer read.
The fixture recorded 19 GETs, all on the verified origin, and the owned
checkout did not change. No live GitLab instance was used.

### Reviewed GitLab comments

The `gitlab-merge-requests` suite also checks the separate write connection
against an owned loopback HTTPS fixture. Ordinary read access must not permit
review or submission. Replacing the MR behind a project-local IID must consume
the old preview without a POST. Verify literal text, actor and target before
confirming. After both a successful response and a lost acknowledgment the
fixture must record exactly one POST per explicit submission. An uncertain
submission must not expose a reusable preview. No live provider is involved.

## Installed Orca daily-driver journey

For [#12](https://github.com/Git-Khronos/Git-Khronos/issues/12), the exact
local `c9582576` Debian archive
(`67d86a928132256af8c679fb95ad867342851ae6f722636236d01fb88cfd1a0f`) was
installed in a disposable Ubuntu 26.04 Xfce/X11 VM. The archived and
installed executable bytes matched. Orca 50.3 used AT-SPI 2.60.4 and
WebKitGTK 2.52.6. A guest-only PulseAudio sink recorded synthesized PCM;
Orca's [debug log](https://orca.gnome.org/debugging) recorded the spoken
strings, and an independent AT-SPI event listener recorded actual focus.
This is not a human listening evaluation or WSLg qualification.

Keyboard navigation opened the native chooser, selected an exact named
folder using its search and Open button, and loaded the owned checkout.
Orca announced both commit subjects during arrow navigation and named
the working-directory and file controls. Enter on **Stage alpha-stage.txt**
staged only those bytes; the second file remained unstaged and both work
files and HEAD were unchanged. The stage button then disappeared and
AT-SPI reported no focused control; the user had to resume navigation
with Tab or Shift+Tab on that archive.

Enter on the named discard action for `beta-keep.txt` focused Cancel.
Orca initially announced the path and Cancel but omitted the operation
name, including when the review stayed open. Escape returned focus to
the same discard button and left both working files, exact index bytes,
HEAD, and recovery captures unchanged. The narrow renderer fix adds the
existing operation label to the single-file dialog's accessible name;
it does not change confirmation or the native mutation.

Evidence, including the archive, exact guest install receipt, focus and
speech reports, and the discarded accessibility-preflight attempts:
`target/local-review/orca-installed-issue-12-wrm7Ej/`.

The rebuilt archive from `535e08e1` (SHA-256
`78df3104efa903101ec1e54241851775651693ab332068b2e5832488413c0706`) was
installed and compared byte for byte with its extracted executable in
the same guest. Orca announced “Discard changes beta-keep.txt” and
“Cancel”; AT-SPI confirmed focus on Cancel and its return to the exact
file's discard button after Escape. The same index, working bytes, HEAD,
and absence of recovery captures held again. The focused renderer check
passed too. The guest was shut down. This verifies the single-file dialog
label fix, not staging focus recovery or other assistive technologies.

The staging-focus candidate from `0548f74f` (SHA-256
`50fd6cbf54ff6a8de624fa2ba035ac2fbda5fe1cd69df61aaac26d92e2b0d1a9`)
was installed and the running executable was checked against the archive
in the same disposable guest. Enter on **Unstage alpha-stage.txt** moved
focus to **Stage alpha-stage.txt** in Unstaged files; Enter there moved
focus back to **Unstage alpha-stage.txt** in Staged files. Orca spoke the
matching control on both transitions. Git reported exactly the expected
staged and unstaged paths after each action. Both working files and HEAD
stayed unchanged.

The same package also announced the discard operation and `beta-keep.txt`,
focused Cancel, and returned focus to its discard button on Escape with
no writes or capture. The 91 renderer checks passed; those cover collapsed
destination fallback and a user moving focus during an in-flight reply.
The package, install and AT-SPI receipts, speech and synthesized audio
are in the `staging-focus/` subdirectory of the same evidence directory.
The guest was shut down. This qualifies the tested installed Linux Orca
journey only, not Windows, WSLg, braille, or human listening.

## Registered keyboard shortcut reference and independent terminal chords

For [#13](https://github.com/Git-Khronos/Git-Khronos/issues/13), the
extracted amd64 Debian archive from implementation commit `05d27421`
(SHA-256 `7c7f4be7cf2384b86ba440f6925d72c18b26914e0b70f7330abfa88379c0719f`)
passed all 92 `setup-keyboard` scenarios using WebKitGTK on a private Xvfb
display. Trusted input opened the reference, found Ctrl+F9 by chord,
and closed the dialog without changing Git or submitting its commit draft.
With xterm focused, Ctrl+F9 and Ctrl+Shift+F9 opened and closed a terminal
tab without changing the open repository tab or checkout. Ctrl+Shift+T
remains the repository reopen shortcut.

The registry has no duplicate logical or physical chords on either platform
profile. The 23 focused unit checks, 44 Chromium shortcut/terminal/workspace
checks, and 311 native-harness unit checks passed. The macOS profile checks
used a renderer platform override, not a macOS native app. The earlier native
attempts encountered a stale tooltip selector and an updater trust expectation
that did not match the archive. The corrected run used the same package and
declared its existing publisher trust. Build receipt, exact package, and
reports: `target/local-review/shortcut-registry-13-Nny6Hs/`.

## Keyboard-only Merge Tool text-conflict journey

For [#14](https://github.com/Git-Khronos/Git-Khronos/issues/14), trusted
Tab and Enter opened the Merge Tool from the owned checkout's conflicted
file list and selected **Keep both** for the text block. Keyboard editing
produced a new output. **Save Draft** wrote those bytes and restored focus
to the exact `output.txt` conflict, with the index checksum, unmerged
stages, HEAD, refs, and merge state unchanged. Enter reopened the same
conflict, and a separate **Save Output & Mark Resolved** action staged the
reviewed bytes. Focus moved to another unresolved conflict, not Continue
or Abort; HEAD and MERGE_HEAD were still unchanged.

The 16-scenario `conflict-navigation` run and the 17-scenario
`conflict-draft-copy` run passed in the extracted checksum-pinned archive
from `05d27421` described above. No app implementation changes were needed.
The keyboard qualification does not claim screen-reader or other-platform
coverage. Receipts and reports: `target/local-review/merge-tool-keyboard-14-8MorkU/`.

## Reviewed hard-reset interruption

For [#17](https://github.com/Git-Khronos/Git-Khronos/issues/17), the
`hard-reset-recovery` suite exercised the real review and Recovery History
in the extracted Debian archive from `05d27421` (SHA-256
`7c7f4be7cf2384b86ba440f6925d72c18b26914e0b70f7330abfa88379c0719f`).
Only the app's Git subprocess for the owned fixture received the test
shim. Git oracles ran independently. Four packaged Linux scenarios passed:

- Before recovery refs were written, interruption left the branch, checkout
  and index unchanged and created no capture.
- After Git committed the protected refs but before the recovery record,
  the reset refused. The original checkout was unchanged and both objects
  stayed protected. Recovery History did not present an incomplete capture.
- After the recovery record but before Git could reset, the checkout was
  unchanged. The capture remained visible after restarting, and the UI
  refused restoration while the checkout was still dirty.
- After Git completed the reset but before the app received success, the
  restarted app restored the original HEAD, staged blob, and distinct
  unstaged working bytes on a new branch. The reset branch kept its new tip.

This tests interruption at the Git subprocess boundaries and recovery across
an app restart, not a process interruption inside Git's reset or a power loss.
It does not extend reset capture to untracked, ignored or submodule contents.
The package, receipt and reports are in
`target/local-review/hard-reset-recovery-17-Nhizry/`.

## Keyboard tab lifecycle across workspaces

For [#18](https://github.com/Git-Khronos/Git-Khronos/issues/18), the
`workspace-reopen` suite first reproduced loss of tab focus after Ctrl+W in
the previous archive, even though reorder and saved order already passed.
The extracted archive from the focus fix `627fca65` (SHA-256
`c4ccd67331c8432b83c7710619f12da1933bc7203f224f8f4c5746a71f07b684`)
passed all five native scenarios on private Xvfb with WebKitGTK.

Without a pointer, Ctrl+Shift+PageUp reordered the selected tab without
losing focus or dropping the unavailable saved path. Ctrl+W moved focus to
the new selected tab. After keyboard-switching to another workspace and
back, Ctrl+Shift+T restored the closed tab in its reordered slot and
focused it. A new process restored the same order and active checkout,
and the Git baselines were unchanged. Four focused Chromium checks also
passed, including a delayed reopen that must not take focus from an input
the user has since selected. Source receipts, baseline repro, archive and
reports: `target/local-review/workspace-keyboard-18-xQYQ0N/`.

## Restart during an ordered cherry-pick

For [#20](https://github.com/Git-Khronos/Git-Khronos/issues/20), the
`replay-restart` suite restarted the extracted Debian archive from
`627fca65` (SHA-256
`c4ccd67331c8432b83c7710619f12da1933bc7203f224f8f4c5746a71f07b684`)
while the second step of a three-commit cherry-pick was conflicted.
Separate owned fixtures exercised Continue and Abort in packaged
WebKitGTK on a private Xvfb display.

After relaunch, the original first replayed commit, exact pending source
commit IDs, Git's edited `MERGE_MSG` draft, and all three conflict index
stages were unchanged. Continue stayed disabled until the file was resolved.
It then produced exactly one commit per planned step in the original order
and retained the edited message. Abort restored the receiving tip and files
without leaving any of the replayed steps or changing the source branch.

This verifies the native Git message draft, not memory-only renderer text,
and a normal process restart, not power loss. Package and raw reports:
`target/local-review/replay-restart-20-sGpsBq/`.

## Scoped push read-back after a lost reply

For [#19](https://github.com/Git-Khronos/Git-Khronos/issues/19), the
`push-reconciliation` suite used owned local bare repositories with separate
fetch and push URLs. It relayed the real Git receive-pack advertisement,
then cut delivery before the ref update or withheld the status response
after the update. The baseline did not read back the destination in either
case. The extracted archive from `0ca55857` (SHA-256
`e2c6dcc48897743d42e107352fdad7640747a186f4aa1f3afd686fdd71f11a4d`)
made exactly one push and one exact branch-ref read at the push endpoint
in each case. The UI reported the original or updated OID as observed
without claiming the push was acknowledged. A third case blocked the
read-back after a successful server-side update: the UI explicitly
reported the outcome as unknown, without replaying the push.

The fetch endpoint, local tracked contents, HEAD and checkout state were
unchanged. The full 37-scenario `remote-reviews` suite also passed on that
archive, along with 16 focused Rust push checks and 21 authentication
checks. This is local Git transport and packaged WebKitGTK evidence, not
private hosted authentication qualification. Package, baseline and
receipts: `target/local-review/push-reconciliation-19-ZR3Xjt/`.

## Stale remote tag rename and deletion

For [#43](https://github.com/Git-Khronos/Git-Khronos/issues/43), the owned bare
remote replaced the reviewed tag with a different annotation on the same
commit after **Check remote tag**, before confirmation. Git refused the
baseline rename and left all refs intact, but the dialog kept the old object
and still allowed confirmation. The updated dialog sends the reviewed
object once and requires a fresh check for another attempt.

The extracted archive from `0bf7a5d1` (SHA-256
`c64dda2eb7963a5561562e6ca6cd7471555c67155f793db3e1d05c6b45a3e6e1`)
passed all 41 `remote-reviews` scenarios on private Xvfb. Both stale actions
preserved the exact local and remote ref inventories, checkout, index,
configuration, and staged and untracked bytes. Rename succeeded on a fresh
check after the fixture restored agreement between local and remote tags.
Deletion succeeded only after reviewing the new remote tag object; the
local tag and unrelated remote refs stayed intact. No hosted remote was used.
The baseline report, exact candidate archive, source/build receipts, and
test logs are retained under `target/local-review/stale-remote-tags-43-Xe4cAC/`.

## Custom application shortcuts

For [#44](https://github.com/Git-Khronos/Git-Khronos/issues/44), open
**Keyboard Shortcuts → Customize shortcuts**. Change an eligible command
by recording an available Ctrl+Shift chord (Command+Shift on Apple
platforms). Restore one default from the edit panel or all defaults
from the footer. Focus navigation and the shortcut-reference entry
stay fixed. The app checks its own overlapping contexts; it does not
register or detect desktop-wide shortcuts.

The extracted archive from `a8baddcf` (SHA-256
`e7f6b09ed1cbdfaf4b96a5904f0032fd04465730a82cefeca62951cf472b4229`)
passed all 93 `native-setup-keyboard` scenarios in WebKitGTK on private
Xvfb. Native key input remapped Command Palette, refused a duplicate key,
left the editor and checkout unchanged, then restored the default.
Renderer coverage verifies persistence across reloads, reserved chords,
effective accessibility labels and the default keyboard routes. Unit tests
cover context overlap, preserving physical aliases and platform modifiers.

The workspace startup closure measured 1,399,759 bytes against the unchanged
1,400,000-byte limit. This is a bundle-size check, not a startup timing claim.
The exact package, receipts and reports are under
`target/local-review/custom-shortcuts-44-hvm3aE/`.

## Stale worktree move, remove and repair reviews

For [#21](https://github.com/Git-Khronos/Git-Khronos/issues/21), the extracted
Debian archive from `0ca55857` (SHA-256
`e2c6dcc48897743d42e107352fdad7640747a186f4aa1f3afd686fdd71f11a4d`)
passed all three `stale-worktree-reviews` scenarios in packaged WebKitGTK:

- Move refused when a destination became occupied after review. The
  destination's existing file was untouched.
- Remove and delete branch refused when Git locked the linked checkout
  after review. The lock, branch ref and checkout survived, with no
  recovery capture written.
- Repair refused when the registered old path was reoccupied after review,
  even though the moved checkout still existed at the selected actual path.

The tests compared both owned checkouts' refs, tracked and untracked bytes,
index checksums, and the registration links before and after each refusal.
These are demonstrated pre-confirmation state changes, not guarantees
against every concurrent change during a Git command. No shipping app
change was needed for these cases. Package, receipts and reports:
`target/local-review/stale-worktree-reviews-21-oGcJQC/`.


### Reviewed multi-file hunk stash

The extracted Debian package built from clean source `dc7d423f945d322342c62ad1d531449cb74e0a7b`
(SHA-256 `58a1ceb4c2928aaa2f0e95afe07244c112d6a1416b52e09d36c5b924a36b6de8`)
passed both `stash-hunk-batch` WebKitGTK scenarios on a private Xvfb display.

- The UI reviewed hunks 1 and 3 of the first file and hunk 2 of the second.
  Native Git reported exactly one new stash with the reviewed content and only
  those paths; unselected edits, a separately staged third file, HEAD, and the
  index checksum were unchanged.
- Changing the first file after review made the entire batch fail before
  publication: no new stash or recovery entry, and no edits to either reviewed
  file or the index. The test compares repository state independently of the UI.

All 12 existing `stash-selection` packaged scenarios and 79 focused Chromium
checks also passed, along with the exact native batch regression, the 80-test
discard regression, generated contract check, and state-machine command coverage.
Archive, build receipt, source identity, and logs:
`target/local-review/stash-hunk-batch-22-DInYpM/`. This is Linux app
acceptance, not a hosted CI result.


### Reviewed mixed staged and unstaged hunk stash

The extracted Debian package from clean source
`4f2428631fd57c1465c453595c21dedd6754e167` (SHA-256
`22bdede6661503f7e2d3d6ae039631530552b942d47720af5d1b8c2013c0ba65`)
passed all five `stash-hunk-batch` WebKitGTK scenarios on private Xvfb.

- Queuing hunk 1 from each side of the same partially staged file produced
  one review with explicit staged and unstaged scopes. Stock Git showed
  only the selected staged edit in the stash index parent and only the
  selected unstaged edit in that parent's diff to the stash working tree.
  The checkout retained both unselected edits, a sibling's staged and
  working changes, and its original branch and HEAD.
- Overlap and a working edit made after review each refused publication and
  cleanup. The fixtures compared refs, the index checksum, and file bytes.
- The two legacy unstaged-only batch scenarios still passed. Native core
  tests also restored the stored scopes independently with stock Git and
  verified safety under index-lock contention and state drift around
  publication.

The same archive passed all 12 `stash-selection` regression scenarios. The
81 focused Chromium checks include exact IPC review fields and retention of
a cleanup warning after an uncertain write. The package, matching build
receipt, source fingerprints, and reports are retained in
`target/local-review/mixed-stash-33-S6nWec/candidate-yGWLWk/`. This qualifies
the Linux package; it does not claim Windows, macOS, or hosted CI coverage.


### Focus return after canceling destructive reviews

The extracted Debian package from clean source
`5a04ded0dfbaa18118c01d7e6d29b9307c17f1e8` (SHA-256
`d094ecdce8d1a26f5847cef40a57d39863500ad814803fad3ed0225cfe034485`)
passed all three `destructive-review-focus` scenarios in WebKitGTK on
private Xvfb. Escape returned focus to the history region when the reviewed
commit was outside the virtual window, and to the exact replacement controls
after a local branch button and a file discard button unmounted and remounted.
The tests checked the scroll offset, Git refs, index checksum, and working
bytes before and after cancellation. No discard recovery was created.

The Chromium regression first reproduced lost focus on all three surfaces,
then verified return to a replacement or to the source region if the opener
stays absent, with no mutation dispatched. All 79 focused Chromium checks
passed, including the existing branch-confirmation keyboard flow. The archive,
receipt, reports, and the final harness-only patch applied after packaging
are retained under `target/local-review/destructive-review-focus-34-Yo7efU/candidate-n4zV6T/`.


### Byte-exact partial staging across line endings

The extracted Debian archive from `5a04ded0dfbaa18118c01d7e6d29b9307c17f1e8`
(SHA-256 `d094ecdce8d1a26f5847cef40a57d39863500ad814803fad3ed0225cfe034485`)
passed all 14 `diff-line-selection` scenarios in WebKitGTK on private Xvfb.
In four fixture pairs (LF and CRLF, each with and without a final newline),
the app staged two edits within one hunk and then unstaged only the final
edit. In the duplicate checkout, stock Git staged the expected raw file
image without using the app's selection or patch projection. Both steps
compared the exact staged blob bytes and the complete index entry listing;
the working bytes, unrelated staged entry and refs stayed unchanged.
Line-ending normalization was explicitly disabled in these fixtures.

No shipping code changed for this qualification. The matrix and digest
report are retained in `target/local-review/line-ending-oracle-35-sozFuK/`;
the exact archive and receipt are the same ones retained for the focus
qualification above.


### Commit drafts and preferences across a workspace restart

The extracted Debian archive from `bfabc41efa4d47fbb9fe4629a283e2833354ee18`
(SHA-256 `38a92411645de1a4a8be74989e9b14670f3b81b33bc973b230df18cd49e21444`)
passed the `workspace-draft-restart` scenario in WebKitGTK on private Xvfb.
The prior package restored the active checkout and Tree view but lost both
drafts. The new package restored three independent summaries and bodies,
including two different drafts for workspaces pointing to the same checkout.
It recovered the last edit made in the active workspace without a handoff,
and restored the exact active path, branch, revision and Tree preference.
The Push after commit checkbox was not restored. Both owned checkouts kept
their refs, index checksum, configuration, and working bytes.

The same archive passed all five `workspace-reopen` scenarios. All 84
focused Chromium checks passed, including retaining added co-authors and
leaving one-shot commit options out of a reloaded draft. The archive, receipt,
source fingerprints and reports are retained under
`target/local-review/workspace-draft-restart-36-d1391n/`.


### Selection survives diff layout and whitespace display changes

The extracted Debian archive from `c2feca1d44647a6543ac5a4e54175cff0914f097`
(SHA-256 `72b8db3bf176b558285f086157708483e0a8d3ea0d5f97554a56a221eeda1134`)
passed 15 `diff-line-selection` and 5 `diff-rendering` scenarios in
WebKitGTK on private Xvfb. The case selected two replacements within one
hunk (one whitespace-only), changed wrapping and tab width, and moved
through inline, hunk and split. Before staging, both sides of exactly those
two lines had visible selection markers. Git confirmed that only the two
selected edits reached the index; the unselected change, working file,
HEAD, and refs were untouched.

The prior archive staged the identical blob but did not show the selection
in split view. The fix adds the visual marks without changing the Git
request. Tab width is a display setting; it does not ignore or normalize
whitespace. All 82 focused Chromium checks passed, including the exact IPC
patch and change indices. Package, receipt and both reports:
`target/local-review/diff-layout-selection-37-wt6yMd/`.


### Range comparison after continuing a reviewed rebase

The extracted Debian archive from `eb5d2f382b483819483fccfc607f98815dfb541a`
(SHA-256 `f8dc844f07212c61d855802482cf8bd80ed7288022e388cb2ab0c37c66b71b20`)
passed `rebase-resume-comparison` in WebKitGTK on private Xvfb. The app
started a reviewed linear rebase, stopped at Edit, restarted without mutating
the paused checkout, and then continued. Only the completed continuation
offered a comparison. The on-demand report exactly matched stock Git on the
captured before and after ranges, with no further changes to the checkout.
The prior archive completed the same reviewed rebase but offered no comparison.

The same archive passed the `feature-rebase` and `autosquash-amend` suites
(five more cases). The 92 focused Git-core tests cover repeated stops, distinct
bases after conflict resolution, and no reuse of an externally aborted
review. The 24 focused Chromium checks include explicit unavailable
comparison feedback. Package, receipt and reports:
`target/local-review/rebase-resume-comparison-38-vcUBpZ/`.


### Mail-patch recovery after a process restart

The same extracted Debian archive used for the resumed-rebase check
(SHA-256 `f8dc844f07212c61d855802482cf8bd80ed7288022e388cb2ab0c37c66b71b20`)
passed all three `mail-patch-restart` scenarios in WebKitGTK on private Xvfb.
Each run applied a reviewed two-patch mail series, stopped on the first
patch, and restarted the app. The original tip and recovery ref, branch,
index checksum, working bytes, and sequencer files survived the restart.
The resume controls were present only in the paused checkout; switching
through a second dirty checkout did not change it.

Continue applied the reviewed resolution and the second patch, Skip
applied only the second patch, and Abort restored the original tip. Final
trees and commit subjects matched independent stock Git fixtures. No
shipping code changed. Reports and the source receipt are retained under
`target/local-review/mail-patch-restart-39-mK5nxf/`.


### Per-repository clone scope in a workspace queue

The extracted Debian archive from `4f8e4c18`
(SHA-256 `00a333b4bfef3b220709569ac56a7e9440c64b0ee0e5d9183d2bc1617805f44a`)
passed `workspace-clone-options`, `workspace-clone`, and
`workspace-clone-recipe` on private Xvfb. The mixed batch made no clone
during review. On confirmation, real Git verified the first clone used the
reviewed branch and contained one commit; a server without object filtering
left an unpopulated partial destination rather than being retried; a
filter-capable source yielded a working clone with a historical blob absent;
and the full-history sibling remained full. The original source checkouts
and active tab were unchanged. The existing collision and recipe cases
passed on the same extracted package.

The renderer workspace-center suite also verified per-row IPC and native
cancellation handling: successful siblings remain and later rows never
start. The real-Git local depth test and all three monorepo clone tests
passed. Package, source identity, receipt and logs:
`target/local-review/batch-clone-24-bMrIPF/`.


### First-status visit retirement with held packaged replies

`first-status-visits` loads the same checksum-pinned archive as
[per-repository clone scope](#per-repository-clone-scope-in-a-workspace-queue)
on private Xvfb with early status enabled only for the test process. It
holds the decoded native response to a real startup status read until
after changing workspaces and returning, or closing and reopening the
same checkout. A separate baseline suite leaves the experiment off.

The packaged matrix passed all 12 combinations: both visit transitions,
unchanged checkout / different branch at the same HEAD / different HEAD
on the same branch, and a real success / an owned Git read error. The old
response contained the retired file or the fixture's typed error. Neither
became visible after release; the new visit showed only its real current
file and HEAD. The app did not change the post-fixture refs, index, config,
or working bytes. The existing six packaged `first-status` regressions
passed on the same archive with their default settings.

The source-level tests independently hold the new complete status reply
after delivering the retired result, and require the current visit to
keep its loading state until its own reply arrives. Exact source, package
receipt, renderer logs and native reports:
`target/local-review/first-status-visits-25-tEWsPc/`. This is visit-safety
coverage, not a WSLg latency measurement; it does not change the rollout gate
or experimental default.


### Desktop CI package identity and bounded diagnostics

The Jammy build seals the archive after the ABI check: `SOURCE_COMMIT` and
`SHA256SUMS` accompany the download, and the same SHA-256 is passed
independently to dependent jobs as a build-job output. The Jammy extracted
and Ubuntu/Debian installed Desktop CI jobs require the checkout and artifact
source to match the run commit, a single expected archive, and a byte digest
matching both the downloaded manifest and the independent producer value.
Only then do they export the package path and digest for native acceptance.
The publisher release workflow keeps its separate publisher evidence path.
See [GitHub's job-output documentation](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/pass-job-outputs)
for the transport, not as evidence of test success.

Desktop CI stages selected reports, progress, driver logs, screenshots and
runtime logs for upload. It caps diagnostic payload at 32 MiB from at most
32 run directories, with per-file limits and a receipt of omitted or clipped
files. Clipped JSON has a text-only filename. The main run summary reports
artifact verification, diagnostic upload and native job result separately:
`Verified` is not a passed acceptance test.

The local rehearsal used archive source `4f8e4c18`, SHA-256
`00a333b4bfef3b220709569ac56a7e9440c64b0ee0e5d9183d2bc1617805f44a`.
The actual gate accepted its original bytes and rejected a same-filename copy
with altered bytes and a newly computed adjacent manifest. It exported
nothing for the rejected case. The verified archive passed 22 smoke
scenarios on private Xvfb and produced a bounded diagnostic bundle. Unit
tests also cover wrong commits, missing pins, extra archives, symlink
files and the main summary's failure/verification distinction. Local gate,
workflow lint, suite logs and staged diagnostics:
`target/local-review/desktop-ci-identity-27-Nm9k44/`.

[Desktop CI 49003856909](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49003856909)
verified commit `4b52def7276dce613f1dd4afd65a1c35dcb783e6`, Debian archive
SHA-256 `82580f2dfa25a0e9582d3e5fa2bed637076ab1ed5fc9df98da625997155526a7`.
The [primary job](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49003856909/job/150728651584)
recorded the producer and verified digest. Its downloaded report matched
both hashes and passed 124 scenarios; the diagnostic receipt recorded
262,985 of 33,554,432 allowed bytes. All seven Jammy lanes passed verification,
acceptance and diagnostic upload. Replaying the run's jobs through the
[summary job](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49003856909/job/150729790181)
formatter reported a successful Jammy native gate. The **overall workflow
failed** elsewhere, including installed-package checks. This is not a
release qualification.

A local replay of that commit's identity script accepted the downloaded
archive and rejected a same-name copy with one byte appended and a recomputed
manifest. The independent job digest was unchanged; no package environment
was exported on rejection.


### Stale local branch deletion after ref or checkout changes

The `stale-branch-delete-reviews` suite used the extracted `4f8e4c18`
Debian archive (SHA-256
`00a333b4bfef3b220709569ac56a7e9440c64b0ee0e5d9183d2bc1617805f44a`)
on private Xvfb. It opened a visible delete review for the exact tip, then
either moved the branch ref or switched an owned linked checkout to the
same branch at the same tip. All four combinations of those changes and
safe/force confirmation refused. The packaged UI showed a refusal and a
separate replay of the exact native request also refused, including when a
watcher had let the renderer reject the moved ref first.

Independent Git and file reads showed neither checkout's branch, HEAD,
refs, index, config, working bytes, or registration changed after the
fixture action. No recovery entry was left on a refused deletion. The test
uses disposable repositories and does not create a worktree of the
application checkout. All 28 packaged `detached-checkout` cases and 44
renderer repository confirmation tests also passed. Receipt and reports:
`target/local-review/branch-delete-28-o1MukO/`.


### Canceling or rejecting Git commit hooks

The extracted Debian package from clean source `bae3cae9` (SHA-256
`5294349ba6e7937c8b8efac9889dfde7fd52b5ce7537f82e49fc164ded7a284c`)
passed all five `commit-hook-acceptance` scenarios on private Xvfb.

- Canceling a held pre-commit hook stopped its owned process. HEAD, index,
  refs, configuration, working bytes, and the original draft stayed
  unchanged; the app did not leave an index lock.
- A rejecting commit-msg hook left the same Git footprint. The original
  summary and body survived switching to another tab and returning; the
  other tab's draft was independent. An explicit retry ran both verification
  hooks and created exactly one commit with the original message and staged
  tree, without including unstaged or untracked content.
- Canceling a held post-commit hook stopped the hook but did not undo the
  commit Git had already published. The app retained the draft and asked
  for inspection before retrying instead of reporting a clean cancellation.

All three packaged `commit-responsiveness` cases, two focused real-Git
cancellation tests, 43 commit-policy renderer tests, generated contract
verification and the state-machine crosswalk passed. Archive and receipt:
`target/local-review/commit-hooks-29-qu9Fx8/candidate/`; preceding diagnostic
and source-check logs are in its parent. This qualifies ordinary Linux
commits, not a Linux amend, fixup or sequencer commit, and not cancellation
on another platform.


### Editor staging races: baseline diagnostic

The extracted `4f8e4c18` archive (SHA-256
`00a333b4bfef3b220709569ac56a7e9440c64b0ee0e5d9183d2bc1617805f44a`)
was tested with an owned Git-command gate while Save or Stage Saved was
pending. The original editor correctly refused a file rewrite before native
verification and preserved an unrelated index entry. Two later cases were
not protected: a file rewrite after preflight but before Git add made Stage
Saved put the external working bytes into the index; a separate change to
the selected index entry was overwritten by the reviewed saved text.
The diagnostics held only the selected Git boundary and compared the
resulting stage-0 blobs and unrelated bytes with independent Git reads.

These were baseline failures. No editor change was made in this diagnostic.
The exact probe, receipt and two reports are retained
in `target/local-review/editor-rewrite-30-zlkF64/`.

### Guarded editor staging

The extracted Linux archive built from `c8a51f608633cbaecc545beeb8bbf526d1a1dc00`
(SHA-256 `f044231c10bdc99d096db7ffce52b35969ceee886e67cf3bb045596dd86638e1`)
passed 6 `editor-rewrite-reviews`, 6 `working-file-editor`, and 3
`editor-close` scenarios in private Xvfb with packaged WebKitGTK.

- An external file rewrite before Save or Stage Saved was refused. A
  rewrite while the private Git add was held was also refused without
  publishing the private index.
- An externally staged replacement for the selected file was kept.
  Reloading the editor captured a fresh review and allowed the explicit
  stage. An external stage of an unrelated file survived staging the
  selected file.
- Save-only still leaves the index alone. When saving succeeds but
  staging later fails, the editor reports both outcomes and preserves the
  successful disk save. Window-close draft, save and discard behavior
  also passed.

The checksum, build receipt, unchanged source snapshots and reports are
retained at
`target/local-review/editor-rewrite-30-zlkF64/candidate-verified-HrBxfI/`.
This verifies the Linux editor, not write support on another platform.

### Merge-preview parity against Git

The `merge-preview` suite now checks four additional cases against an
independent real `git merge --no-ff --no-commit --strategy=ort` in a
duplicate owned checkout. The cases are a clean rename with edits from
the other branch, divergent renames including a newline in a path,
add/add, and modify/delete.

The packaged preview must return the exact direction, commit IDs,
verdict and conflict paths. Git's detailed `merge-tree` output in a
separate copy must match the real merge's path, stage, mode and blob
ID tuples. The app does not expose those tuples in its preview
contract. The preview checkout must keep its HEAD, refs, raw index,
configuration and dirty staged, unstaged and untracked bytes; no
merge state may appear there.

All 31 suite scenarios passed on Git 2.56.1, private Xvfb and packaged
WebKitGTK, using the extracted archive from `c8a51f60` (SHA-256
`f044231c10bdc99d096db7ffce52b35969ceee886e67cf3bb045596dd86638e1`).
Archive, receipt and reports:
`target/local-review/merge-preview-parity-32-RL5tKg/`.

### Scoped Git identity

Run `tools/native_acceptance.py --suite identity-scope --headless` with the
reviewed `--package` and `--expect-package-sha256`. The app and independent
Git oracle use disposable repositories, HOME and global config. Workspace
Center previews the active author and committer, configured field origins
and the exact write destination. The suite confirms a repository-local
change, refuses a stale global review after an external config edit, and
then applies a fresh global review. It checks the unselected repository's
config and both tips byte-for-byte, the inheritance of the new global
default, and preservation of an unrelated credential setting and the
intervening edit. This does not qualify global path handling on Windows/macOS.

### Git LFS transfer cancellation and retry

Run the focused suite against an extracted archive:

```sh
pnpm nx run desktop:native-lfs-transfer --output-style=stream -- \
  --package "$archive" --expect-package-sha256 "$sha256"
```

Append `--installed` only in a disposable environment with the exact
package already installed. This exercises packaged native
commands through WebKitGTK, not button navigation. A disposable bare Git
remote and loopback HTTP batch server isolate real Git LFS transfers.
Before each direction, refuse the batch with HTTP 403. Require an
authentication error without the server's private message, no pending
prompt and unchanged refs, index, working bytes and object contents.
Then allow that direction and check cancellation and retry:

1. Hold the pre-push upload after reading and hashing the object but before
   acknowledging it. Cancel and require a client disconnect and unchanged
   remote branch. Retry and check the exact server bytes and branch tip.
2. Remove only the fixture's selected cache entry. Cancel a reviewed fetch
   after 8 KiB, require a disconnect and no completed cache entry, then
   review again and retry. Verify the SHA-256, unrelated local and server
   objects, checkout, index and tips.

All six scenarios passed with Git LFS 3.7.1 against both extracted and
installed Debian 0.2.3 (SHA-256
`9f5f54df0f5701352c6f7f3b5190631261c525164ba054a8bc1a0d1f64d183f4`).
The installed run used an offline Ubuntu 26.04.1 KVM snapshot, Git 2.53.0
and WebKitGTK 2.52.6. Both runs transferred the same 262,144-byte
object (`2312394bd99545d9de131c24efb781e765ac1aec243f2ed9347597a793a415e9`).
Evidence: `target/local-review/installed-lfs-76-JRqVd5/`.

The fixture deliberately
defers storage until retry; cancellation does not guarantee deletion of
bytes already received by a real host. This does not qualify private
HTTPS or SSH access (see [hosted checks](authentication.md)).

### Git LFS retention verification unavailable

Run `tools/native_acceptance.py --suite lfs-retention-verification --headless`
against a checksum-pinned archive. The advanced prune action is distinct from
the local, exact-object cleanup. This suite explicitly enables Git LFS remote
verification and uses an owned HTTP batch endpoint and an owned bare Git
remote. A denied verification must leave all local object hashes present and
report that Git LFS could not verify the remote copies; an unavailable response
does not prove an object is missing. In the successful control, only the
verified old historical object is removed. An unpushed commit and the current
checkout retain their exact cached objects in both cases. Verify no remote
request was made by the preceding local review and that refs, index, config
and working bytes remain unchanged.

This checks the configured verification path on Linux with Git LFS 3.7.1.
It does not enable verification by default, change retention rules, or
qualify a private hosted LFS transfer. See the upstream
[Git LFS prune behavior](https://github.com/git-lfs/git-lfs/blob/main/docs/man/git-lfs-prune.adoc).

### GitHub pull request close and reopen

Run `tools/native_acceptance.py --suite hosted-pull-state --headless` with
`--package` and `--expect-package-sha256`. The offline GitHub CLI fixture
checks that preview sends no write and each explicit confirmation sends
one state-only PATCH to the inspected PR. Close and reopen require matching
acknowledgment and read-back. Denial before a change and a lost acknowledgment
after a change must not produce a success receipt or allow immediate replay.
Check the recorded provider state and unchanged local checkout in both cases.
This does not qualify a live account or guarantee atomic head validation.
Move the fixture head before review preparation and again in a separate
case before confirmation. Both refusals must remove the old inspection,
keep the review text and send no write.

### Merged source branch cleanup

Run `tools/native_acceptance.py --suite hosted-cleanup --headless` with
`--package` and `--expect-package-sha256`. The offline provider identifies
a merged pull request. The fixture routes Git pushes to its own local bare
repository. Check the exact source ref and commit in the separate preview,
then confirm and compare both remote heads and the local checkout. Only
the remote source should disappear. The provider should receive reads only.

Core tests also move the remote source between review and deletion. Git
must reject the stale lease without affecting the new tip. Git authentication
is independent of the GitHub CLI account. The lease protects the object ID,
not a deletion and recreation at the same ID. Local checks do not lock out
external Git configuration changes or override server rules.

### Reviewed GitHub issue edits

Run `tools/native_acceptance.py --suite hosted-issue-edit --headless` with
`--package` and `--expect-package-sha256`. The owned offline CLI changes the
description after title review. The first submission must produce no mutation.
Review the conflict, explicitly adopt the new comparison, and verify a single
title-only update preserves the other edit. A lost acknowledgment after a
body-only update must leave the title intact and must not offer replay.
Check the recorded mutation inputs and unchanged local checkout. This
does not qualify live GitHub access or an atomic compare-and-set.

### GitHub reviewer requests

Run `tools/native_acceptance.py --suite hosted-reviewers --headless` against
the reviewed archive and SHA-256. The packaged app uses an owned offline
GitHub CLI fixture: reviewers must be eligible and belong to the selected
repository, and the reviewed request must disclose its account, repository,
PR and exact recipients. Moving the head between collaborator and team
discovery must clear the inspection, eligibility and selection, disable
preview and send no POST. After reload, the fixture accepts one recipient but loses the
acknowledgment, then exposes the actual requested set. The test checks a
single POST, the distinction between requested and unconfirmed recipients,
and unchanged local repository state. A separate denial control using
the same package refuses the POST before any change, and the read-back
confirms no requested recipient. No live PR was changed in these checks.

### Pull-request revision commits

Run `tools/native_acceptance.py --suite hosted-pull-commits --headless` with
the archive and its expected SHA-256. Use a Linux environment without visible
Windows launchers: on WSL the native opener prefers the host, so the suite
refuses to dispatch the link if it detects Windows PowerShell. A private
display alone does not isolate the browser.

The offline GitHub CLI fixture returns two cursor pages, then changes the
head on a backwards read. The owned Linux opener must receive the first
commit's exact URL. The hosting panel must report the changed head and
remove the entire inspection, including commit rows and checks. The suite also
checks GraphQL read operations and an unchanged checkout; it does not
exercise a live GitHub repository.

### Terminal profile restart

Run `tools/native_acceptance.py --suite terminal-profile-restart --headless`
with the archive and its expected SHA-256. Two saved terminal profiles and
two open repositories survive an actual process restart. The owned PTY
recorder checks the non-first default, literal repository argument and
working directory for each tab. After a second restart with that executable
missing, an explicit launch must name the unavailable profile and report
ENOENT, without a fallback tab. Restoring only the executable and choosing
Try again must launch in the same checkout. Pin this tab, add an unpinned
tab and restart. Only the pinned tab may return, without launching or
taking focus. Check that the native history store is initially empty, opt
into 100 lines on the pinned tab before restart. Reopen history as soon
as a new recorder response renders and verify it appears in the read-only
view. Hold the fixture history directory lock while the recorder emits
one more response. Verify that opening history reports an error and
the previous snapshot survives. Release the lock and reopen without
any more terminal input. Check that the response is now saved and
the warning is gone. Minimize and hide the panel after distinct responses.
Verify each response in native storage while out of view, then restore
the panel and confirm the same PTY. After restart check truncation, bold truecolor
text and inert markup. Restore the pin with an unavailable profile ID,
choose the non-default replacement by keyboard and verify no launch or
change to the retained snapshot. Later explicit starts in the saved folder
and at the root must use that replacement, including after restart.
Also hold the fixture history directory lock while reconnecting a live
pin. Release it, produce new output and detach without reopening history.
Both earlier output and the final display must appear on the dormant pin.
Hold the fixture history directory lock while starting the replacement
shell. Confirm history is unavailable, release the lock, then reopen
history without typing. The original marker and new output must both
survive, and the warning must clear.
Hold the fixture history directory lock during clear. Verify the refusal
preserves the record, then release the lock and restart. Saving must stay
off without displaying the old output or starting a shell. Retry deletion
and check absence in native storage again after the next restart.
Verify an explicit new shell opens exactly one owned PTY in
the recorder’s changed subdirectory with the original checkout argument.
Restart, remove the folder and check that no process launches on failure.
Choose the repository root explicitly. Enable retention and hold the
fixture history lock while closing the last pinned tab. The terminal screen
must disappear but the failed cleanup must remain retryable. Release the
lock, retry, verify native history removal and restart to check the pin is gone.
The report retains the process
transitions and recorder observations. No user's terminal profiles are used.

When /usr/bin/tmux is available, the same suite opens ordinary and
background PTYs in both checkouts. It verifies a private recorder's PID,
counter and environment marker across detach, reconnect and restart,
and checks the inactive checkout remains detached. While attached, change
the recorder’s directory, unpin, return to the checkout root and repin.
Verify the saved folder updates without more input and both the client
and pin identities survive. Unpin again and verify the fixture's private
tmux socket, session name and recorder PID before temporarily renaming that
session. Repinning must preserve the recovery identity but warn that the
job may stop and withhold Detach. Restore the name in cleanup and verify
`destroy-unattached` is still on. Retry background mode using the keyboard:
the option must switch off without changing the recorder or PTY client.
With history enabled, sample two edits of one echoed row before detach.
Verify the updated marker appears without repeating the earlier folder
message in saved output.
The subsequent detach and reconnect must keep the original job alive.
In each checkout leave an unpinned tab open and pin an additional ordinary
tab using the alternative profile. Enable output retention on that pin,
enter a nested folder and switch back to the background job. Save a
different name for each job in Terminal sessions. After restart, check
both layouts, including displayed names, pin order, selected job, height and the
ordinary tab’s saved folder and output. Opening its history must not start
a shell. Close it and check that the original live job remains attached.

In the other checkout, start an interactive
Bash without startup files or persistent history and enter a harmless
no-op. After restart, check that the terminal did not take focus. Focus
it explicitly, recall the command with Up and return to an empty prompt
with Down. Neither key may submit another command. This tests live shell
memory, not recall in a fresh shell or the saved output viewer.
End one session and hide the other checkout's panel. Restart with the
first checkout selected and open its terminal manually. Navigating to
the hidden checkout must leave its job running without a client until
explicitly opened. Then verify its original PID and next counter value.
Lose that backend and verify a dormant pin, no duplicate program launches
and no change to a separate fixture-owned tmux server. An unavailable
tmux skip is not a live-session pass.

On Linux with neither supported tmux executable present, the suite also
seeds two saved tabs per checkout using the recorder profiles. After a
process restart, check the selected background tab reports an unverifiable
session, not an ended job. No terminal may take focus or start a shell.
Switch to the other checkout, verify tab order and selection, restore its
minimized panel and check its saved height. Explicitly start the ordinary
pin there. Back in the first checkout, cancel Forget, verify the layout,
then confirm Forget. Only the unavailable pin should disappear. Check
both saved tab lists before starting a separate new tab. Verify the recorder
sees only the requested profiles and directories. Use a disposable guest
without tmux for this check, not a modified user installation.

#### Pinned terminal acceptance (#104)

The Windows-history activation candidate's extracted Linux archive
(`7f0a86124873a4b9c0125cb200a0e1623057b9a12a3919726671f9482ed09716`)
passed all 22 restart scenarios on WSL with tmux and all 14 applicable
scenarios without tmux in an offline Ubuntu 26.04 KVM guest. Both used
private Xvfb displays.

A separate cross-build run started with the extracted archive
`928d1cf801e176cf239bca7d704c1be3a9be811048fe0f8bca265ca41045080c`.
Once both checkouts had live jobs and ordinary pins, the next three
launches used the candidate in the same private profile. Check the
executable digest of the process owning the private session bus on each
restart. The executable changed from `201d873d…` to `b35dede7…`.
All 22 scenarios passed, including original job PIDs and advancing counters,
pin names and selection, scrollback, shell recall without submission,
independent job shutdown and an unrelated tmux server. This tests a
change of application bytes, not an installer or an updater transaction.

For a separate startup diagnostic, use two eight-commit checkouts, one
tracked change in the active checkout and a fresh process for each
restore. Seed only layout metadata, interleaving none, inactive, both,
both, inactive, none five times. Inactive pins were marked as background;
active pins were ordinary. Observe pin storage reads from probe installation,
the selected tab, PTY views and focus. At 1632 × 918, scale 1, each group
had ten observations. Renderer frame callbacks in ms from navigation
origin, median (range):

| Saved pins | Graph | First changed file |
| --- | ---: | ---: |
| None | 412 (368–499) | 508.5 (477–594) |
| 64 inactive | 388.5 (363–459) | 493 (469–566) |
| 64 active + 64 inactive | 397.5 (359–515) | 509 (469–635) |

No inactive pin reads, opened terminal views for inactive tabs, active
PTY screens or terminal focus were observed. The active layout restored
its 64 named tabs and selection. No median slowdown was observed with
inactive pins alone. This is not a speedup claim, compositor paint
measurement or a WSLg rollout comparison.

### Integrity in a partial clone

The packaged `integrity-ui` suite also checks a real filtered file-transport
clone with one missing historical blob. Its origin is taken offline and an
owned upload-pack recorder detects transfer attempts. Inspect integrity must
explain the unsupported scope, without a passing report or corruption finding.
The missing object set, object-file hashes, checkout, references, index and
configuration must stay unchanged. Separate controls cover a genuinely
damaged loose object and cancellation of a held check. This does not certify
the integrity of partial clones or change the full-check scope.

### Historical rename handoff

Run `tools/native_acceptance.py --suite historical-rename-diff --headless`
against the named archive and its expected SHA-256. The packaged comparison
uses a historical rename with literal punctuation and differing binary
tails. Both HEAD and the dirty working file have since diverged. The test
checks the inspected paths and blob IDs, cancels a prepared review without
launching, and has an owned recorder read two distinct mode-0400 snapshots.
It stops the owned command, observes its exit and explicitly confirms
cleanup. The private directory must disappear and the checkout, index,
references and config must match the initial state. This exercises the
packaged IPC handoff, not a third-party GUI.

### Cross-version incremental bundle exchange

Run the headless `bundle-incremental-export` suite twice on the same
checksum-pinned package. Set PATH for the app's Git and set
`GK_BUNDLE_PEER_GIT` to an absolute standalone Git executable, then swap
the versions. A relocated Git needs matching helpers and templates. Check
`git` and `incrementalBundle.peerGit` in each report; without an override
the peer uses Git on PATH and does not prove a version pairing.

The packaged 0.2.0 archive (SHA-256
`64f2ecb9c13bc33d8abe9094e365b21d53dcc825652fcfb82482fd9be0dd82ab`)
passed with Git 2.39.5 and 2.56.1 in both roles. Each receiver lacks the
incoming tip before transfer. Standalone Git verifies the app's export
and fetches its binary payload. The app reviews and imports the peer's
different tip into a recovery ref. Both reject an empty receiver and
identify the missing base. These are local exchange checks, not installed
distribution tests.

### Cancel and retry a shallow deepen

The headless `history-depth` suite holds an owned file transport before
ref advertisement. Cancel from the fetch review and require the helper
to exit, the shallow file to remain byte-identical with no lock, and the
refs, index, config, staged and untracked files to remain unchanged.
Recheck the selected remote and one-commit request before retrying.
Compare all refs and shallow boundaries with an independent Git fetch.
Git may fetch a new tracking tip first without deepening the existing
branch; a follow-up is expected only if no boundary changed. The unrelated
transport must never be contacted during either operation.

All ten scenarios passed on the same 0.2.0 archive as the cross-version
bundle checks with Git 2.39.5 and 2.56.1. This cancellation point does
not imply rollback after Git has already written changes.

### Workspace hosted summaries

Run `workspace-hosted-reviews` and `gitlab-merge-requests` against the
same pinned archive. The owned GitHub CLI records read-only requests,
the five visible items plus overflow, and local refresh after a provider
failure. The owned TLS GitLab fixture exercises the dedicated open-review
query through the production route checks. Neither contacts a live account.

### GTK reduced motion and keyboard refresh

Run `motion-control` and `reduced-motion` on separate private displays
with the same package. Each fixture supplies its own GTK animation setting
before WebKit starts. Require the browser motion preference and computed
transition to agree, visible progress during a held local read, unchanged
selection, keyboard focus on Refresh through completion, and focus on the
workspace toggle after Escape.

The combined workspace review and focus candidate (archive SHA-256
`ae180ed4b63d20e1ea216b8ab42b2c7a589c8a2c1666d4cbe9f0f81f41ac4694`)
passed both modes (80 ms versus 0.01 ms) and both hosted summary suites.
These are computed durations, not measured frame or startup times.

### Local gitlink range

Run `gitlink-range` and `file-media` headlessly on the same extracted
archive. SHA-256 `afef38954b7b3468d1f173b8ec43037559c7933af3810dacbd7af2a0140c4ffc`
passed 2 range and 35 media scenarios. The historical comparison displayed
50 then 2 commits matching standalone Git while the dirty, detached nested
checkout pointed elsewhere. A separate missing-object request identified
the absent ID without contacting the owned upload helper. Parent and nested
checkout fingerprints were unchanged. The core test covers divergent
histories and a stale working pair; WebKit covers late results after reload.

### Uninstall and reinstall boundaries

`task uninstall:linux` requests APT removal of the system package. It does
not reset preferences, erase repositories or clean up unrelated dependencies.
Close running instances first. To reinstall a particular release, verify
its signature and checksum again, then install that exact archive with APT.
A local source build with the same version is not equivalent. Reinstalling
restores the package files, **not** a clean user profile; it does not restore
lost Git objects or revert changes made to your repositories.

The signed [v0.2.0 Debian archive](https://github.com/Git-Khronos/Git-Khronos/releases/tag/v0.2.0)
(`a821c7bc502501005eaddb8b2cb0aa56d2fc563665504be483490258c9ab433c`)
passed install → launch → remove → reinstall → launch → remove on disposable
Debian 12 and Ubuntu 24.04 desktops. The signature was rechecked with
`tools/verify-signed-debian-installer.sh` and the tracked publisher key.
Both installs matched all 11 payload files by SHA-256. Both removals left
none of those paths, including launcher, icons and manual, and a clean
`dpkg --audit`. Each install rendered from the desktop entry and command
line under an unprivileged user on private Xvfb.

The owned checkout contained a tag, a second branch, staged and unstaged
edits to the same file and an untracked file. Compare HEAD, refs, status,
index, object files, worktree bytes, local and global Git configuration and
user config/data sentinels before and after each transition. All fingerprints
matched. The launch probes use separate temporary profiles: this checks
package-manager preservation, not UI restoration or settings migration.

Minimal container images excluded documentation and manuals by default.
The first complete-payload check failed on four missing paths on Ubuntu and
five on Debian. Fresh disposable runs explicitly included the package's
documentation and manual via container-only dpkg path rules. No host
configuration changed. This does not resolve the independent notice coverage
review in #8. Both attempts, image IDs, archive, signature, probes, logs and
checksum manifest are retained under `target/local-review/reinstall-92-1U7dxl/`.

### Static SVG content comparisons

Use the headless `file-media` suite. A small extensionless drawing must
decode in WebKit at its expected dimensions. Compare the exact bytes
returned for committed, staged and working sides. Separate scripted,
resource-linked and excessive-width files must yield no image URL and a
visible explanation. A private loopback listener is exercised by a control
connection, then must see no further connection while the references are
inspected. Compare the index, config, refs, HEAD and dirty file contents
after the run. The separate renderer test passes a scripted image directly
to the image component to exercise the non-interactive context even when
native admission is bypassed by the test double.

The combined SVG and provider archive, SHA-256
`1f4a659b3f3e6660f44ff67faf5f50e1b475a59bc17e9d6b923420d20cab5e5e`,
passed all 36 media scenarios. The first run could not see row 13 in a
12-row virtual window. The final harness waits for populated rows before
using End to reveal the last item. No package bytes changed between runs.

### Account-scoped provider recovery

The `workspace-hosted-reviews` suite uses a controlled CLI response to
distinguish an explicit GitHub organization SSO requirement from a rate
limit with a 120-second delay. Check that the warning contains neither
the provider link nor the private response body, and that local refresh
still works. GitHub REST reads provide retry guidance, not an automatic
retry or an account-wide lockout. Ordinary forbidden responses are not
evidence of an SSO requirement.

The `gitlab-merge-requests` suite uses an owned HTTPS fixture. A 429 with
a 120-second retry interval must prevent another request through that
connection even when the fixture immediately resumes serving data.
Core tests advance the connection's test clock and also read a second
account on the same origin. Disconnecting retires the connection. These
are controlled read tests, not live SSO, credential or hosted-write tests.

The same combined archive as the static SVG check passed the two provider
suites (three scenarios each), five workflow scenarios, two gitlink checks
and two PR commit checks. The PR link check ran in an isolated Linux
namespace with the Windows opener hidden; the ordinary WSL run correctly
refused to launch. Logs and receipts: `target/local-review/provider-91-VQMcDD/`,
with the final virtual-list harness and report under
`target/local-review/svg-90-m50bip/`.

### Mail cover-letter Git version boundary

Run `tools/native_acceptance.py --suite mail-cover-version --headless` with
`--package` and `--expect-package-sha256` twice, selecting a complete Git
installation through PATH for each run. Keep Git's executable, templates
and helper programs together. The test checks the packaged process's Git
version, not a simulated capability flag.

Debian SHA-256 `4a0477865ccc491b693a491986704b057d120c9b04fe8b1990c5149d1ebbca40`
(application inputs from `2dde4371`) passed with the same two commits on
private Xvfb. Git 2.56.1 exported the reviewed cover and two patches.
Git 2.39.5 refused both review and export with a cover, advised upgrading
to Git 2.43 or exporting without it, and created no partial destination.
An explicit new review without the cover exported both patches. Every file
matched its own reviewed preview byte for byte. The base-commit trailer
appeared only in the first message: the cover when present, otherwise the
first patch. The checkout stayed unchanged. Nothing was sent.

### Diagnosing a missing Changes inspector

Add `--diagnose-startup-selection` to a pinned cold `--startup-only` diagnostic.
Read `startupMilestones[].renderer.selectionTrace`, or
`startupFileTimeout.renderer.selectionTrace` on a file timeout. The trace
records relative times, fixed UI regions, input types, focus, selection and
inspector state until files appear or 64 transitions are recorded. It omits
keys, paths, OIDs and page text. Correlate with startup marks and the native
status trace. A focus change is not a request to select a commit. Keep these
instrumented runs separate from acceptance timing; do not retry failed
samples or auto-select Changes to make the probe pass.

For a failure inside the cold restore probe, inspect `startupRestoreFailure`.
The step separates tab seeding in the **previous** session from restart,
probe installation, graph wait, file wait and diagnostics collection.
`restoredPid` is set only after restart returns a verified process. On
failure, before cleanup, the harness checks the owned private bus without
issuing another WebDriver command. `nativeOwner: verified` records the
current verified application PID; `absent` means the bus name had no owner
at that instant; `unknown` means the check was inconclusive. An owner is
not proof that the WebView responds. A deleted session alone does not
distinguish a renderer crash from a driver failure. Retain the original
exception and driver log; never replay a failed seed or user action.

Ordinary native acceptance also checks the completed driver log for the
application's own renderer recovery messages. A reload after a crash or
memory-limit stop, or a quit after repeated stops, invalidates the run
even if subsequent UI assertions succeeded. `rendererStops` counts these
events by category without copying arbitrary log contents. If WebDriver
already failed, the original error is retained. The generic crash category
does not establish the underlying cause. Intentional crash-recovery checks
remain in the separate installed-launch probe.
