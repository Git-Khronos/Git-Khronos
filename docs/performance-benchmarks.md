# Repeatable performance benchmarks

Use the workload that matches the question. These are opt-in diagnostics, not
shared-host latency gates. Run timed cohorts serially on an otherwise idle host;
parallel builds or other benchmarks can swamp the difference.

| Question | Benchmark |
|---|---|
| How long from starting the desktop app to a usable welcome screen or restored graph? | [Cold app start](#cold-app-start) |
| How long from a commit-file click until the correct highlight? | Packaged commit preview, below |
| Does a wrapped patch stay responsive on resize and Page Down? | [Packaged wrapped diff](wrapped-diff-benchmark.md) |
| How fast can a developer edit and rerun a browser test? | [Fresh vs watch server](dev-browser-benchmark.md) |
| Is Vitest worker reuse worthwhile for pure tests? | [Unit worker reuse](dev-unit-benchmark.md) |
| How long does the required build take, versus verifying existing output? | [Build wall time](build-time-benchmark.md) |
| Repository open, working-tree readiness, or large plain diff scrolling? | [Linux acceptance](linux-acceptance.md) |

## Commit preview

Build or obtain two `.deb` archives and retain both build receipts, including
source revision and any local delta. Use the SHA-256 **from each reviewed build
receipt**. Run from the workspace root on Linux with the native acceptance
prerequisites. The output directory must not already exist.

```sh
python3 tools/run-native-performance-comparison.py \
  --suite commit-preview-performance --samples-per-variant 10 \
  --baseline-package "$BASELINE_DEB" --baseline-sha256 "$BASELINE_SHA256" \
  --candidate-package "$CANDIDATE_DEB" --candidate-sha256 "$CANDIDATE_SHA256" \
  --output target/local-review/commit-preview
```

Each launch opens an extracted archive on a private display with an owned Git
fixture. The default commit replaces 400 lines in each of two TypeScript files;
`--commit-preview-additions` selects the separate 600-added-lines fixture. Use
a new output directory for each experiment. The first click loads the viewer;
the second uses its Next File button. Fixture creation, commit selection, and
WebDriver polling are outside the measured intervals.

The renderer's monotonic clock marks trusted click dispatch, delivery of the
decoded Tauri reply matching both commit and path, observation of the exact
first source line, and observation of its highlight. If one DOM update
publishes both text and styling, those timestamps are identical. The probe forwards callbacks
unchanged; an unobservable reply fails the run rather than being estimated.
Click-to-reply includes dispatch and delivery, **not just Git execution**.
Highlight observation is DOM readiness, **not paint**. No system install occurs.

The runner retains per-launch logs and receipts and writes `comparison.json`
with the phase breakdown and click-to-text/highlight totals for first open
and next file separately. Compare only receipts from the same probe version.
Compare like fixtures, runtime, viewport and graphics settings. Two launches
per archive are a wiring check; use at least ten for a median and thirty for a
p95. Use the same archive on both sides to estimate host noise.

### Text-first replacement preview trial

In ten interleaved extracted-package launches per archive on one host
(`68e89f87` baseline; full hashes and receipts in
`target/local-review/preview-text-first/`), the 400-line replacement
fixture gave these median click-to-DOM times:

| Destination | First matching text, before → after | Matching highlight, before → after |
|---|---:|---:|
| First file | 99 → 79.5 ms | 99 → 135 ms |
| Next file | 93.5 → 70.5 ms | 93.5 → 112.5 ms |

This trades time to color for earlier readable source, not faster completion
of every phase. The plain-text pass applies only to windowed, unwrapped,
non-split revision replacements. Active text selections postpone decoration;
the working tree and large undecorated patches keep their existing behavior.
On the separate additions control, first/next medians were 79.5/68.5 ms
before and 81.5/73 ms after; no improvement was measured there. No paint
or tail-latency claim follows from these samples.

### Repository history search on a 100,000-commit fixture

The package from `6fcf0a54` (SHA-256
`6bc05c9fa99d8fdfbe095447c815a53172edcd7b738a4d343bb3068446ceab3d`)
ran on private Xvfb (1920×1080) under WSL2. A linear 100,000-commit
fixture changed one bracketed path every 241 commits. A real submission
searched that literal path from pinned HEAD. In each of eight repetitions,
all 414 commits matched the independent Git oracle in order on three
explicit pages (200, 200, 14). Repeats reopened the renderer on the same
owned application and fixture; this is not a cold-cache distribution.

| Observation | Median | Range |
| --- | ---: | ---: |
| Typed character reflected at a frame callback | 4 ms | 4–5 ms |
| Search submission feedback | 3.5 ms | 2–6 ms |
| First complete page mounted | 806.5 ms | 766–910 ms |
| Continue to page 2 mounted | 818 ms | 791–1,061 ms |
| Continue to page 3 mounted | 825 ms | 800–1,048 ms |
| Sum of the three active page intervals | 2,463.5 ms | 2,358–2,877 ms |
| Completion including driver and continuation gaps | 2,694.7 ms | 2,523.6–3,125.3 ms |

Renderer intervals start at trusted event delivery. The result observation
is the exact page's last row mounted by an animation-frame callback; it
does not imply that the row is in the viewport or that the compositor
painted it. Completion includes two explicit Continue actions, not an
automatic result stream. Do not interpret these eight samples as a
p95, a startup qualification, or a before/after improvement.

A separate controlled cancellation sample held only page 2's native Git
subprocess. While it was pending, trusted typing and Tab focus were observed
at frame callbacks in 5 and 21 ms respectively. Cancel feedback took 6 ms
from renderer event delivery and the discarded-page state appeared at 64 ms.
The process was confirmed gone by a driver-inclusive observation at 135 ms,
with the hold still in place and the first 200 results unchanged. This
one held sample is not part of the unmodified search timing distribution.

```sh
pnpm nx run desktop:native-large-history-search-responsiveness -- \
  --package "$archive" --expect-package-sha256 "$sha256"
pnpm nx run desktop:native-large-history-search-cancellation -- \
  --package "$archive" --expect-package-sha256 "$sha256"
```

### Stage and unstage across paged Changed Files

The exact Debian archive from `d090f0e3` (SHA-256
`aace8d2f066148ded21c31fd12008b0d997520caf5868c9a7b7c8229ee84948c`)
ran in two private Xvfb (1920×1080) sessions on WSL2. Each session
repeated each action six times on an owned checkout with 2,003 tracked
edits (1,002 staged, 1,001 unstaged at setup). For single-file actions,
trusted **Show more** clicks admitted all native status pages before
timing either **Home** or **End** of the virtual list. No filter reduced
the list to one row. The harness hit-tested each exact Stage or Unstage
control before its trusted click.

The bulk controls act directly, without a confirmation dialog. Before
activating each one, the harness reviewed the exact section counts and
verified that only 1,000 status entries were loaded; a known trailing path
was not present in the list. Independent stock Git checks after **every**
action verified index paths, modes and blob IDs, cached and uncached
membership, and unchanged HEAD, refs and working bytes. The bulk actions
included the paths outside the loaded list.

| Action | First feedback, median (range), ms | Confirmed activity, median (range), ms |
| --- | ---: | ---: |
| Stage, Home | 42.5 (26–77) | 105 (73–170) |
| Unstage, Home | 38.5 (26–54) | 99 (77–140) |
| Stage, End | 35 (25–114) | 75.5 (64–193) |
| Unstage, End | 32 (20–59) | 95.5 (66–159) |
| Stage All | 33 (21–70) | 88 (60–156) |
| Unstage All | 28.5 (15–64) | 191 (161–381) |

First feedback starts at the trusted event timestamp and includes renderer
delivery. Confirmation starts at renderer delivery and ends at the
success activity observed in a frame callback. The independent Git
verification follows that observation; it is not part of either interval.
These are frame/DOM observations, not paint. Later rows did not have a
consistent slowdown in this sample. **Unstage All** gave prompt feedback
but took longer to confirm than Stage All. This is a baseline with 12
samples per action, not a p95, a root-cause attribution, or a speedup.

```sh
pnpm nx run desktop:native-paged-stage-feedback -- \
  --package "$archive" --expect-package-sha256 "$sha256"
```

### First trusted input in a large committed diff

This separate probe uses a commit that replaces 3,000 source lines in each of
two files. It checks the configured layout and the exact source, not a loaded
spinner, generic diff element, or synthetic scroll offset. Each command launches
a fresh extracted package on private Xvfb and opens a new commit-file diff.
No app installation, renderer settings override, or pre-scroll is needed.

```sh
python3 tools/native_acceptance.py --suite commit-diff-first-input --headless \
  --package "$PACKAGE" --expect-package-sha256 "$PACKAGE_SHA256" \
  --commit-diff-layout hunk --commit-diff-action keyboard \
  --output target/local-review/commit-diff-first-input
```

Rotate `hunk`, `inline`, and `split` with `keyboard` and `pointer` across
fresh launches. For keyboard, WebDriver delivers trusted Page Down with focus
on the diff scroller; the probe requires at least three quarters of a viewport
of displacement and hit-tests a different exact source line. For pointer, an
XTEST click must hit Next changed file, load the exact second path, and reach a
frame callback with its first source line hit-testable. No Page Down precedes
the pointer sample and no file switch precedes the keyboard sample.

Record click-to-exact-source DOM and its frame callback, source readiness to
input, event delivery, input to first scroll or destination DOM, and input to
the verified result's frame callback separately. The ready-to-input interval
includes driver preparation; it is not app latency. The input actions have
different completion conditions, so the two totals are not interchangeable.
Frame callbacks and hit testing do **not** measure compositor paint.

#### Packaged six-cell baseline

Ten serial, rotating launches per layout/action (60 total) used the same
archive from clean source `dc7d423f945d322342c62ad1d531449cb74e0a7b`,
SHA-256 `58a1ceb4c2928aaa2f0e95afe07244c112d6a1416b52e09d36c5b924a36b6de8`.
This was WebKitGTK 2.52.6 on WSL2 with **private Xvfb**, a 1,632 × 918 CSS
viewport, and no graphics override. Times are milliseconds; the last column
also shows the observed range, not a p95.

| Layout / input | Open → source DOM | Open → frame callback | Event delivery | Dispatch → scroll or destination DOM | Dispatch → verified result frame callback |
|---|---:|---:|---:|---:|---:|
| Hunk / Page Down | 70.5 | 92 | 0 | 17 | 151.5 (143–158) |
| Inline / Page Down | 71 | 86 | 0 | 17 | 153.5 (146–159) |
| Split / Page Down | 77 | 106.5 | 0 | 18 | 151.5 (146–160) |
| Hunk / Next file | 72 | 73 | 6 | 62 | 64 (57–75) |
| Inline / Next file | 71 | 75 | 5 | 65 | 66.5 (56–75) |
| Split / Next file | 76 | 78.5 | 5 | 65.5 | 67.5 (58–80) |

For this fixture, the keyboard result spends more time reaching the required
scroll displacement and result frame than delivering the input or starting
the scroll. This interval includes scrolling behavior; it is not evidence
that the WebKit main thread was blocked. For pointer, the verified callback
followed destination DOM closely. Neither action reproduced the earlier
seconds-long first-input delay from a **working-tree** diff. No second archive
was tested, no production optimization follows, and this result establishes
neither WSLg startup behavior nor a speedup over the older fixture.

Raw reports, order, summary, harness patch and host metadata:
`target/local-review/commit-first-input-23-PTOSYi/`. The archive and original
build log are in `target/local-review/stash-hunk-batch-22-DInYpM/`.

## Renderer workspace creation: startup recovery trial

To check the bootstrap recovery change independently of Git or native window
startup, this trial served the two production renderers from memory on local
HTTP servers. One warm headless Chromium process (159.0.8154.6) opened a fresh
1440×900 browser context per navigation. After two warm-up pairs, 40 measured
pairs alternated baseline-first and candidate-first.

| Renderer milestone (ms) | Baseline median / p95 | Candidate median / p95 |
|---|---:|---:|
| Navigation start to `gk:startup:workspace-created` | 119.9 / 197.2 | 117.5 / 176.6 |
| Workspace import start to import ready | 53.0 / 88.9 | 52.0 / 75.0 |

Baseline: `c0485a59`. The candidate adds bootstrap retry, repository-link copy
feedback ownership and the error-notification fallback. The local receipt at
`target/local-review/state-machine-renderer-20261210T012623Z/` retains both
compressed renderer builds, their build logs, the runtime patch, harness,
checksums and individual samples. To repeat locally, extract the baseline
archive into `base/dist/apps/desktop/browser/` and the candidate into
`candidate/` beside a copy of `compare.cjs` in a new scratch directory.
Run `node /path/to/scratch/compare.cjs` **from the workspace root** so it
uses the workspace Playwright dependency and writes fresh samples in scratch.

A later review-ownership fix in the deferred workspace-center panel is **not**
in that timing cohort. Compared with the archived candidate, its production
build emits 3,770,727 vs 3,770,742 bytes across top-level JS files, and the
workspace-center chunk is 140,897 vs 140,928 bytes (uncompressed). These are
size comparisons, not latency measurements. The follow-up build and focused
test logs are retained in `target/local-review/state-machine-identity-20261210/`.

The subsequent header identity fix changes the application chunk too. The
headless native smoke suite passed all 21 scenarios against the extracted
Debian package (SHA-256 `00dc11dda239322590b3738dd96ca26ec8ca2f4f35e82b09a352eb049727aa31`).
The package, production build and report are in
`target/local-review/state-machine-package-6VpD9nQ5/`. This qualifies native
startup and smoke behavior, not the identity race specifically or the startup
timing of these later changes.

A final interleaved comparison used the same baseline and harness, after the
earlier full Chromium regression run had exited, with both identity fixes
included. Across 40 measured pairs:

| Renderer milestone (ms) | Baseline median / p95 | Final median / p95 |
|---|---:|---:|
| Navigation start to workspace created | 115.9 / 157.5 | 116.3 / 150.4 |
| Workspace import start to import ready | 51.7 / 71.1 | 52.5 / 66.9 |

The median differences were under one millisecond and the observed p95s were
lower. This is broadly unchanged startup behavior on this host, not evidence
of a general speedup or a bound on installed-app latency. Individual samples,
the runner and the final renderer are in the package receipt's
`final-renderer-timing/` directory.

These comparisons do not support a noticeable regression at these milestones. This is not a
claim about cold Tauri startup, first paint, restoration, Git work or installed
WebKit latency. For those questions use the appropriate native benchmark.

## Cold app start

Use the same two pinned archive arguments and a new output directory as above:

```sh
python3 tools/run-native-performance-comparison.py \
  --suite cold-start-performance --samples-per-variant 10 \
  --baseline-package "$BASELINE_DEB" --baseline-sha256 "$BASELINE_SHA256" \
  --candidate-package "$CANDIDATE_DEB" --candidate-sha256 "$CANDIDATE_SHA256" \
  --output target/local-review/cold-start
```

Each sample starts a new app process with an empty private profile. The host
clock starts immediately before the WebDriver launch request, **after** package
extraction, private display, D-Bus and driver setup. `launchToSessionMs` ends
when session creation and its timeout configuration return. `launchToOpenActionMs`
ends when the harness observes the
visible, enabled Open Repository button at its hit-test position. These include
WebDriver overhead and are not OS process creation timestamps or first paint.
The receipt identifies the verified app PID. No OS page caches are flushed.

For the **returning user** workload instead, use
`--suite large-repo-performance --performance-cold-process --diagnose-startup`.
That scenario seeds saved tabs and verifies a different PID after relaunch.
In the comparison report, use `graphAfterProcessLaunchMs`, `fileListAfterProcessLaunchMs`
and `lineTotalsAfterProcessLaunchMs` for the same repository size.
Do not combine these with empty-profile launches or WebView-only reloads.

### December 9: restore with graph reference menus built on demand

The trial kept the reference trigger visible but only created its menu items on
expansion. The baseline was the installed 0.2.0 payload (source checkout
`b1f65868`); the candidate used the same checkout with the template change.
Ten interleaved runs per archive on private Xvfb restored both fixtures, each
with 64 branches and 36 linked worktrees. Medians in milliseconds:

| Commits | Process → graph (baseline → candidate) | Process → changed files (baseline → candidate) |
| ---: | ---: | ---: |
| 20,000 | 1,179 → 1,409 | 1,445 → 1,665 |
| 100,000 | 1,293 → 1,212 | 1,555 → 1,465 |

The first graph animation-frame callback from navigation also moved in opposite
directions (896 → 1,089 ms and 1,003 → 929 ms). It is not a paint timestamp.
The fixture distributes branches across commits; this is not a stress test of
many references on one commit. No consistent restore win: candidate not retained.

A **separate instrumented baseline** attributed a 27/30 ms `clientWidth` read
to `syncGraphHeader` on the two fixtures. This can flush layout requested by
earlier DOM writes; it does not explain the whole pre-frame interval. A live
WSLg run timed out during the graph scroll probe and is not included in the
comparison. The archives, patch, comparison and diagnostic receipts are under
`target/local-review/graph-first-frame-dec09/`.

### Live WSLg: window, graph and first changed file

To isolate restore from scrolling, run the extracted archive on the live display
with an owned private profile, Git fixture, and D-Bus. This opens visible windows.
Use the normal native prerequisites plus a C compiler and GTK 3 development
headers (`cc`, `pkg-config --cflags --libs gtk+-3.0`). No changes to the
installed app are required.

```sh
python3 tools/native_acceptance.py --suite large-repo-performance \
  --startup-only --performance-cold-process --diagnose-startup \
  --package "$CANDIDATE_DEB" --expect-package-sha256 "$CANDIDATE_SHA256" \
  --output target/local-review/live-restore
```

Add `--headless` for the private Xvfb control. Use `--diagnose-startup-dom-costs`
in a **separate** diagnostic run to measure synchronous geometry reads, and
`--diagnose-startup-process-cpu` to sample the owned app and its child threads.
In startup-only CPU diagnostics, the GTK probe also records the time from
launch to module initialization (`gtkModuleInitMs`) and cumulative main-thread
CPU at module initialization and first map (`mainThreadCpuAtGtkModuleInitMs`,
`mainThreadCpuAtMapMs`). Subtract the CPU readings to isolate that interval.
These are neither whole-process totals nor renderer work. Normal qualification
does not compile in the CPU reads.

Check CPU sample coverage before interpreting a stall; startup-only runs cap
sampling at 800 samples, about 20 seconds at the nominal interval. When the
native status timestamps can be matched unambiguously to renderer marks,
`statusIpcTimings` separates native execution from the wait between native
readiness and renderer continuation. The latter includes IPC serialization
and delivery; it is not a measurement of WebKit execution time.
`startupMilestones` records milliseconds from WebDriver's relaunch request,
after the old PID exits. A temporary GTK 3 module records the first application
window map and its backend. The probe joins that marker to the verified new PID
and the renderer navigation clock. Graph and file milestones are the next
animation-frame callbacks after their first rows appear, not compositor
presentation. A missed window/frame isn't counted as zero. Neither mode
measures Windows starting the WSL VM.

For `--startup-only`, the first callbacks after viewport insertion and
commit insertion must **both** contain distinct commits, no fallback rows
and one current working-tree button. The saved-restore minimums are 32
commits at 1632 × 918 (1×) and 40 at 1920 × 1187 (1.3×). Other viewports
check for at least one commit, not full coverage. Inspect
`renderer.graphViewportFrameRows` and `renderer.graphFrameRows` in the
milestone report. These DOM checks do not read row geometry or wait for
a better frame. They do not prove paint or keyboard behavior. Older
archives with a placeholder at either callback fail this check; historical
timings without these counts do not establish first-frame completeness.

December 9, same 0.2.0 archive (`77bf66e1…`), five launches per fixture per
display. These are exploratory medians; the two display cohorts were sequential,
not a graphics-backend-only causal experiment.

| Display / commits | Window mapped | Graph frame | Changed-file frame |
| --- | ---: | ---: | ---: |
| WSLg Wayland / 20k | 398 ms | 1,701 ms | 4,664 ms |
| Private Xvfb / 20k | 193 ms | 1,146 ms | 1,397 ms |
| WSLg Wayland / 100k | 405 ms | 1,597 ms | 4,396 ms |
| Private Xvfb / 100k | 189 ms | 1,159 ms | 1,493 ms |

On WSLg the median interval from repository activation to initial status IPC
dispatch was 2,053/1,236 ms (20k/100k); the native status command itself took
72/76 ms. From publication of the snapshot to the first file frame was another
828/629 ms. A separate live diagnostic found the viewport changing from
2496 px at 1× to 1920 px at 1.3×. The commit list width read in
`syncGraphHeader` took 109/187 ms. These observations prioritize renderer
scheduling and layout; they do not prove that zoom caused the delay or that
removing a single width read would save that time. The retry gate in
`deferMetadataRefresh` deserves individual blocker timings before changing it.
Receipts: `target/local-review/wslg-startup-only-dec09/`.

### Checkout-anchored first-status experiment

`GIT_KHRONOS_EXPERIMENT_EARLY_STATUS=1` allows only the first restored
checkout's status read to proceed while history is paging. Native checks
the expected branch and HEAD before and after the read. The renderer drops
results from retired visits or newer mutations. Deferred metadata uses a
HEAD-only status sample when it can keep that checkout's first file list,
so successful hydration does not run a second working-tree scan. If the
anchor goes stale, the regular complete refresh remains available.

The experiment is disabled by default. Set the variable for both archives
when running the interleaved `--startup-only` Xvfb comparison; an archive
that predates the experiment ignores it. The harness forwards this one
variable to the application, not to the Git fixture processes.

For qualification, run from a dedicated WSLg session with no concurrent
builds, user input, or display changes. Provide its absolute Wayland socket
explicitly; the runner does not select a display from the environment.
It opens real windows and cannot verify that the operator's session is
isolated. Do not pass a socket belonging to a shared desktop.

```sh
python3 tools/run-native-performance-comparison.py \
  --qualify-early-status-wslg "$ISOLATED_WAYLAND_SOCKET" \
  --baseline-package "$BASELINE_DEB" --baseline-sha256 "$BASELINE_SHA256" \
  --candidate-package "$CANDIDATE_DEB" --candidate-sha256 "$CANDIDATE_SHA256" \
  --samples-per-variant 30 --performance-dirty-files 1000 \
  --output "$NEW_EVIDENCE_DIRECTORY"
```

The runner and receipt comparison both require 1,000 dirty files and
20k then 100k for qualification. Reversing the order or reducing the
workload is for diagnostics only, even when both arms match.

Qualification requires matching cold-process diagnostics and actual GTK
Wayland windows, stable measured renderer viewport and scale, and Git
Trace2 corroboration of anchored first status only in the candidate. It
uses unrounded nearest-rank p95: the candidate first changed-file frame
must be at most 75% of baseline and the graph frame at most 105%, on both
fixture sizes. Exit 3 means valid evidence missed a gate; `comparison.json`
and all run receipts are retained. Invalid evidence is not a performance
result. These callbacks are not compositor paint. Private Xvfb comparisons
can reject weak candidates but cannot qualify WSLg.

To isolate the flag after comparing two distinct packages, use the same
isolated WSLg setup with `--compare-early-status-wslg` in place of
`--qualify-early-status-wslg`, and pass the **same reviewed archive and
SHA-256** for both arms. The runner explicitly removes the flag from the
baseline and sets it only for the candidate. Keep 30 or more launches per
arm. The comparator checks the same interleaving, cold launches, measured
viewport and native Trace2 evidence (an anchor only in the candidate).
This diagnostic reports comparable p95s without issuing a rollout verdict
or replacing the original two-package qualification.

#### WSLg qualification at 5c6dc96f (#3)

**All four gates passed** (exit 0). The runner used `--candidate-first`
with 30 cold restores per archive per size, 20k then 100k, 1,000 dirty
files and no profiling or style overrides. The disposable Ubuntu 26.04
WSL2 distro had its own WSLg socket (device:inode 92:12 versus 40:12 on
the live display), Git 2.53.0 and WebKitGTK 2.52.6. The viewport was
1920 × 1187 CSS pixels at 1.3×. Times are renderer callbacks, not paint.

| Commits | First graph p95 (ms) | First file p95 (ms) | First file median (ms) |
|---:|---:|---:|---:|
| 20,000 | 1,219 → 1,140 (−6.5%) | 2,924 → 1,361 (−53.5%) | 1,352 → 1,177 |
| 100,000 | 1,350 → 1,254 (−7.1%) | 2,992 → 1,432 (−52.1%) | 1,374 → 1,148 |

At 100k, phase p95s (baseline → candidate, ms) were native status
186 → 54, native-ready to renderer continuation 1,470 → 152,
continuation to file DOM 50 → 41 and DOM to callback 834 → 110.
These quantiles are not additive. First file exceeded two seconds in
4/30 baseline restores at 20k and 10/30 at 100k, versus none in either
candidate group. The slow baseline matters: this qualifies the **package
pair**, not the flag in isolation. Earlier comparisons below varied in
direction. Keep the default off pending same-package confirmation; the
result does not establish that intermittent renderer stalls are gone.

Both Debian archives were checksum-pinned and extracted, not installed:

- Baseline: `145d60d595161538cf24e26544c7fd3a5b39a645` plus retained
  `baseline-source.patch`; SHA-256
  `782de013510e12e9b3afde781d57eeb9999f2243ab11702c000414276eb52811`.
- Candidate: [CI run 49248500432](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49248500432)
  at `5c6dc96fe09eeeac0c3b369f170f2b8065df8bc7`; SHA-256
  `7675ebf64af45006b607c5e5523094945f0b41f9a9e711609452ad4dd26558d6`.

The harness at `71667af783ebbd6ddad881b06a28f84d0ab877d2` produced
60 paired-size reports. Both executable hashes matched their archive
contents. Replaying all reports with the comparator at `5c6dc96f`
reproduced `comparison.json` byte for byte. Local receipts, archives,
Trace2 logs and replay: `target/local-review/wslg-order-WW9RNg-qual-repeat/`
(`qualification.tar.gz` SHA-256
`52be106e918f715b3d388e8ae4109c0a991be42362e80672c7543a552b43a599`).
The sibling `-qual` directory retains CI provenance and a pre-launch
driver lookup failure. No restore was dropped from the completed run.

Separate private Xvfb checks passed on the same candidate bytes:
`first-status`, `first-status-visits`, `graph-filter-worktree` and graph
wheel paging and readable selection in plain and combined filter modes
at both sizes. None contributed to the qualification timings.

Separate order diagnostics on the older `da4bf09e` archive were
inconclusive. Guest provisioning overlapped the first run; a clean retry
timed out at 100k after graph delivery. Native status was ready in 36 ms
but the missing renderer report prevents attributing the timeout.
Both attempts are retained under the same evidence prefix (unsuffixed
and `-clean`).

#### Earlier comparisons

With four interleaved runs per archive in private Xvfb (2496 × 1664,
1,000 dirty files), Git traces confirmed the anchored path was exercised.
The first comparison did not forward the opt-in variable and is not
evidence for the experiment. After forwarding it:

| Commits | First graph frame median: baseline → candidate | First changed-file frame median: baseline → candidate |
|---:|---:|---:|
| 20,000 | 1,892 → 1,498 ms | 2,360 → 1,854 ms |
| 100,000 | 1,671 → 1,607 ms | 2,144 → 2,008 ms |

First-file ranges overlapped at both sizes. The results are exploratory,
not p95 estimates or grounds to enable the experiment by default. Exact
archives, traces and corrected results are under
`target/local-review/roadmap-early-status-jaXKjT/ab-enabled/`.

The isolated WSLg qualification (30 cold restores per archive per size,
1,000 dirty files, 1920 × 1187 CSS pixels at 1.3×) passed the graph gate at
both sizes, but passed the first-file gate only at 20,000 commits. The
experiment remains off by default.

| Commits | First graph frame p95: baseline → candidate | First changed-file frame p95: baseline → candidate |
|---:|---:|---:|
| 20,000 | 4,882 → 4,956 ms (+1.5%) | 12,187 → 8,649 ms (−29.0%) |
| 100,000 | 4,851 → 4,745 ms (−2.2%) | 14,728 → 13,837 ms (−6.0%) |

At 100,000 commits, the candidate native command took 177 ms at p95,
against 7,165 ms from native readiness to renderer continuation. These
are separate distributions, not additive. Three private Xvfb controls
observed only 24–46 ms in the latter interval. In a separate instrumented
WSLg run the interval reached 5,360 ms; the WebKit web-process main thread
used 4,968 ms of CPU within it. Recorded synchronous geometry reads
accounted for 96 ms of overlap. In a separate 2,310 ms recurrence, a
triggered profile using build-ID-matched Ubuntu WebKit symbols showed
software CSS-filter painting in 20 of the 21 collected renderer stacks
inside that interval. The profiler attached after the slowdown began, so
these stacks describe the sampled portion, not the full interval or all
slow launches.

An exploratory 16-run A/B on the same extracted package **attempted** to
suppress graph-row CSS `filter` rules. At 100,000 commits the
native-ready-to-renderer medians were 27 and 36 ms (eight restores per arm).
A run in the intended override arm had a 3,078 ms stall, with software
CSS-filter painting in 21 of 24 sampled stacks. A subsequent computed-style
check found that the package's Content Security Policy (CSP) blocked the
inline stylesheet. The stall and profile are still evidence of software
filter work, but the timing comparison cannot test the effect of suppressing
graph-row filters. No production styling changed.

Qualification and replay: `target/local-review/wslg-early-status-JMMmve/`.
Separate clock, DOM and CPU diagnostics:
`target/local-review/restore-delivery-diagnostics-poQ3my/`.

#### Painted-layer attribution follow-up

Use `qualification-repeat/comparison.json`, not the rejected initial cohort.
The exact baseline and candidate archives are retained under
`target/local-review/roadmap-rerere-setting-TN9wic/` and
`target/local-review/roadmap-early-status-jaXKjT/`, respectively. Both
record the same source commit with **different** source patches. Check the
archive digests against the qualification receipts, not the package version.

The graph-filter diagnostic recorded selector counts and whether the override
stylesheet was inserted. It did **not** record computed filter values or
associate the sampled WebKit render layer with a DOM node. In the slow
override run the last selector count before the renderer continuation was
16 highlighted rows, 24 dimmed rows and one selected or hovered author-icon
match, sampled about 478 ms after native readiness. Those counts describe DOM
state, not which node was being painted. In particular, the selector list did
not cover the graph scrollbar marker's `::before` or filters outside graph
rows. Neither is implicated just by being outside that list.

For the next diagnostic, first reproduce with the exact archived candidate
in a fresh owned WSL2 distro. Record the device/inode of both Wayland sockets
and stop before launching if they match or isolation cannot be verified.
Use the existing clock alignment, CPU sampling and delayed
`arm_webkit_profile.py` attachment. Identify the filtered node, generated
pseudo-element, or layer in that same slow interval. For any one-selector
override, record both the original and overridden computed value (including
the pseudo-element argument where applicable), matching nodes, and unchanged
state/opacity. Collect computed styles at bounded milestones in separate
diagnostic runs; a later snapshot alone cannot establish what was painted
while the renderer thread was busy. A fast override run without a reproduced
control stall is inconclusive. Keep these profiles out of the qualification
cohort.

The first follow-up could not invoke `wsl.exe` directly. A subsequent
session provisioned `GK-WSLg-Layer-ezknUc` through the WSL init launcher
without changing host interop settings. The owned socket was `235:12` in
the recorded test blocks, distinct from the live `40:12` socket. Eight
extracted-package controls used the pinned candidate (`fa723a28…`) and
the same WebKitGTK build ID as the retained profile. They reported
8–29 ms from native status readiness to renderer continuation at 100k;
none reproduced the seconds-long stall or armed the profiler.

Replaying the original `<style>` injection on that package recorded an
inline `style-src-elem` violation and a null stylesheet. The sampled
highlighted SVG path still computed `brightness(1.2)`; the selected
author icon still computed `saturate(1.08)`. In a separate check, a
constructed CSSOM stylesheet set both to `none` and also changed the
sampled dimmed branch column and graph cell from `saturate(0.55)` and
`saturate(0.3)` to `none`, respectively. Their opacity stayed at 0.62
and 0.38. These computed values came from a forced-state check after
the file list appeared, with transitions suppressed only for the check
in both arms. No natural startup sample hit those selectors in the
style-verification pair. This validates the diagnostic mechanism without
changing the packaged CSP; it does not identify a painted layer or test
latency.

A separate stimulus test dispatched one synthetic `mouseenter` to a
commit row during cold restore. Both arms used the same event, activating
23 dimmed graph cells and corresponding highlight state at 100k. In
original/override/override/original order, the native-ready waits were
1,492 / 699 / 861 / 1,382 ms. Only the dimmed graph-cell `filter` was
suppressed in the override; startup samples verified `none` on those
cells and still showed filters on the branch columns and highlighted paths.
Timed profiles reproduced the software CSS-filter path, including in the
861 ms override run. This implicates graph-cell filtering as one cost in
the stimulated workload, not as the only cost or the cause of the
unmodified cold-restore tail.

The matching Ubuntu debug artifact symbolized the filter stacks but did
not expose the `WebCore::RenderLayer` type in GDB. A separate read-only
capture used the build-ID-matched call site and two agreeing reads of
the active layer pointer. In the deliberately stimulated 100k stall,
the layer was a `span.branch-column.leading-branch-column` under a
`.commit-row.branch-dimmed` (fixture commit `6890dc72…`). The 20k capture
identified `span.graph-cell.multi-lane`. The debugger attached after the
CPU trigger; its pause is not included in the timing comparisons. These
are direct paint-owner observations under stimulus, not attribution of
the naturally occurring historical tail.

In a second interleaved stimulus comparison, suppressing the branch-column
`filter` alone cut the 100k waits from 1,411–1,492 ms to 634–673 ms (two
restores per arm). The computed-style samples verified both that the
branch-column filter was removed and that graph-cell and highlighted-path
filters remained. The branch-column and graph-cell tests therefore isolate
two contributors to the stimulated tail without changing the highlight
state or dimming opacity.

Holding the branch-column override constant and varying only the graph-cell
filter reduced the remaining 100k waits from 741 and 1,072 ms to 42 and
31 ms in a separate interleaved comparison. With only the branch-column
override, all nine sampled stacks in the 1,072 ms interval still showed
software CSS-filter painting. With both overrides the highlighted-path
filter remained and the dimmed rows still had the same state and settled
opacity. These short diagnostic cohorts establish the two-filter mechanism
under the stimulus, not the distribution or root cause of the historical
no-input restore tail.

Evidence and scripts:
`target/local-review/wslg-layer-attribution-ezknUc/`. No production
optimization was made and the qualification result is unchanged.

#### Unmodified recurrence check

The next diagnostic returned to the exact candidate archive, with no
synthetic input or style overrides, on a fresh owned WSL2 distro with a
different WSLg socket from the live display. It kept the 20k then 100k
fixture order and 1,000 dirty files. The armed capture was restricted to
100k and would take a short perf profile before attempting a read-only
layer inspection, only if renderer CPU stayed busy. A debugger pause
would exclude that run from the timing comparisons.

| Diagnostic at 100k | Restores | Native ready → renderer continuation |
| --- | ---: | ---: |
| Unmodified, existing DOM and CPU probes | 8 | 4–48 ms |
| Same probes plus read-only graph hover observation | 8 | 2–31 ms |
| Existing clock and CPU probes without the DOM-cost hooks | 8 | 8–43 ms |

No run armed the profiler or reproduced the seconds-long stall. Removing
the DOM-cost hooks did not change that result in this cohort.

The read-only observer saw neither graph mouse enter/leave events nor
any highlighted/dimmed rows during its eight startup observation
windows. It starts when the driver installs the diagnostic, not before
navigation. The earlier, valid qualification cohort had twelve of
thirty 100k candidate restores with post-native waits of at least one
second; both the fast and slow runs recorded the same initial focus
and graph viewport. Those retained reports do not record graph-hover
state, so its absence here does not explain the earlier outliers.

Evidence and capture scripts:
`target/local-review/wslg-natural-owner-XDnkaT/`. The next attribution
needs a naturally slow restore in an owned session, not a faster run
with filters removed. No production styling or rollout decision changed.

#### A second stall after the file rows already exist

A read-only replay of `qualification-repeat` aligned the renderer
marks with the retained native ready timestamps. At 100k, there were
**two intervals** worth capturing, not just the native reply wait:

| 100k qualification archive | Native ready → continuation ≥1 s | File DOM → first file frame callback ≥1 s | Both on the same restore |
| --- | ---: | ---: | ---: |
| Baseline (30 restores) | 15 | 9 | 7 |
| Candidate (30 restores) | 12 | 5 | 1 |

In four candidate restores, the native reply reached the renderer after
117–315 ms but the first file frame callback lagged the file DOM by
1,916–3,139 ms. Eleven of the twelve slow candidate IPC intervals
started after the first graph frame callback. The first graph callback
and native continuation alone therefore do not establish that the
renderer is responsive. The 24 later no-input candidate restores
also had no second stall: their file DOM → frame interval ranged
35–120 ms. These are frame callbacks, not compositor paint.

There is one separately profiled example of the second interval in
`sampled-wslg-14` from the existing diagnostics. On the exact
`fa723a28…` archive, native-ready → renderer continuation was 247 ms,
and file DOM → frame callback was 2,885 ms. The WebKit main thread
accumulated 2,832 ms of CPU in 2,848 ms between counter samples wholly
inside that gap. Offline symbolization with matching WebKit build ID
`e94c7901…` found `CSSFilterRenderer::apply` in 26 of 46 usable
stacks in the gap (49 timestamped samples), including Skia
color-matrix work. This profile was already running before the stall
and is not new qualification evidence. It does not show which element
or pseudo-element the renderer was painting, or establish that the
same layer owned both intervals.

The next isolated capture should keep the existing sustained-CPU arm,
then classify its samples against **both** measured windows. The
existing arm would have triggered during the file-DOM-to-frame gap of
`sampled-wslg-14`; extending its post-native eligibility yielded no
additional pre-frame triggers in the 48 CPU-probed WSLg receipts
replayed from the diagnostics. Do not select or stop profiling runs
solely on native-to-renderer wait: that criterion skipped symbolizing
this retained sample. The next fresh run still requires a genuine,
distinct owned WSLg socket. No display was used for this replay.

Offline clock joins, profile and symbol checksums, and summaries:
`target/local-review/wslg-tail-replay-JAmupZ/`.

The diagnostic profile reviewer can select a slow receipt before
symbolization, even when native delivery was quick:

```bash
python3 tools/native_startup_profile_review.py --classify-only \
  --report "$report" --expect-package-sha256 "$package_sha"
```

Inspect `inspectThisProfile` for any phase at least one second long.
Keep the raw capture and its receipt even if classification fails.
For stack counts, omit `--classify-only` and supply
`--symbols "$symbolized" --buildids "$buildids"` from the same
perf capture and `--expect-webkit-build-id "$webkit_id"`. Use
`perf script --no-inline --ns` with the exact matching symbols.
Keep the debugger request sidecar next to the retained run, or pass
`--attach "$attach_json"`. The reviewer counts only samples before that
request and checks that the WebKit thread and native-ready timestamp
match. The reported wall intervals can still include a debugger pause;
they are diagnostic only. This reviewer does not identify a painted node
or change the rollout harness.

#### Painted owner captured on a no-input restore

A new owned WSL2 distro used a genuine WSLg socket with device/inode
`235:12`, distinct from the live display's `40:12`. It ran the original
extracted candidate (`fa723a28…`) with no CSS override or synthetic
input, and used the existing CPU arm only on the second (100k) fixture.
The first two restores showed long intervals both before IPC
continuation and after the file rows were in the DOM. These were
profiled diagnostics, not qualification samples.

In the fifth restore, the WebKit-build-matched read-only debugger
captured a **`span.graph-cell.multi-lane` under a
`.commit-row.branch-dimmed`** (fixture commit `bc14fd5f…`) at the
software filter apply site, with a Skia color-matrix caller. The
attach request was 908 ms after that same native-ready marker. The
capture logged its stop before the renderer continuation, but
debugger startup and the pause preclude a duration comparison.
There were no usable perf samples before the attach request on
this run; the attribution is the direct live layer read. This
identifies one owner for a natural IPC-interval stall, not all
owners or the trigger for the dimmed state.

A separate same-package CSSOM diagnostic verified the exact captured
row in four un-stimulated restores. Suppressing only its graph-cell
filter changed computed `saturate(0.3)` to `none`, preserving opacity
`0.38` and the branch-column's `saturate(0.55)` at opacity `0.62`.
The verifier forced dimming only after the timed observations; none
of these four restores showed active dimming at that check or a
seconds-long wait. This verifies the override, not a startup
speedup. The existing opacity-only change covers this owner, but
the early-status rollout still requires the separate WSLg gate.

Exact source receipts, disjoint socket proof, computed styles, and
the retained capture: `target/local-review/wslg-next-owner-sD8MuF/`.

#### Qualification with the opacity-only graph package

The existing opacity-only package (`0d0ac593…`, source tree
`890ce2ed`) was checked on the actual WSLg backend: the captured graph
cell and branch column had no computed filter and kept opacity
`0.38` and `0.62` respectively. The uninstrumented qualification
then used the original baseline (`782de013…`) and original harness
(`df31e305`) on a distinct owned WSLg socket (`1048585:14` versus
live `40:12`). All 60 launches produced valid receipts: 30 per
archive at each size, 20k then 100k per launch, 1,000 dirty files,
1920 × 1187 CSS pixels at 1.3×, no profiling or style override.
The runner returned exit 3: valid evidence, gates not met.

| Commits | First graph frame p95: baseline → candidate | First changed-file frame p95: baseline → candidate |
|---:|---:|---:|
| 20,000 | 1,744 → 1,775 ms (+1.8%, pass) | 3,477 → 2,269 ms (−34.8%, pass) |
| 100,000 | 1,808 → 2,358 ms (+30.4%, fail) | 3,358 → 2,674 ms (−20.4%, fail) |

The 100k candidate's native-ready → renderer continuation p95 was
150 ms (baseline 1,399 ms), and file DOM → frame callback p95 was
138 ms (baseline 1,372 ms). These are separate distributions, not
additive. The two slowest 100k candidate runs were already late at
the first graph callback, **before** dispatching the status read.
They had 60 and 98 ms of post-native IPC wait. The graph DOM was
observed at 2,064 and 2,596 ms from launch, versus a 1,042 ms
candidate median. Both runs also had later navigation starts and
longer navigation → graph DOM intervals than the median. This does
not identify one pre-graph bottleneck or isolate the styling
change's effect from the other archive differences.

Keep the early-status experiment off. The next diagnostic should
arm on sustained renderer CPU **before the first graph frame** and
retain the separate GTK map/navigation, workspace-import,
repository-open, graph DOM and frame clocks. Leave the existing
post-native arm available for a recurrence; do not tune Git status
to address this new tail. Exact receipts, raw driver logs, comparison,
and independent p95 and phase replay:
`target/local-review/wslg-next-owner-sD8MuF/`.

#### Pre-graph sampling follow-up

The post-filter qualification's 100k graph regression was concentrated
in the tail. The graph median was 1,249 → 1,191 ms, while p95 moved from
1,808 to 2,358 ms. In the two slowest candidate launches, the longest
Git command before the graph callback was only 6 and 13 ms. By the
workspace-import **start** mark, the two runs had already accumulated
559 and 738 ms more latency than the candidate median at that mark.
They were also slow after repository activation; neither speeding up
the dynamic import alone nor tuning `git status` is supported by this
evidence. The history panel, viewport, and first graph row arrived
on the same observer tick and cannot subdivide that DOM interval.

The next diagnostic used the same extracted `0d0ac593…` archive,
20k then 100k order, and a distinct owned WSLg socket (`235:12`
versus live `40:12`). The pre-status perf arm was limited to the
100k restore and required sustained WebKit main-thread CPU after
the GTK map. Twelve restores were recorded. In the slowest capture
the graph callback took 2,238 ms; repository-open took 632 ms and
overlapped 475 ms of native main-thread CPU within 606 ms of
observed counters. After repository activation, the WebKit main
thread used 295 ms of CPU within 307 ms of observed counters
before graph DOM. These intervals describe activity, not which work
blocked which thread. Of 25 pre-graph perf samples, 22 had stacks
and none showed `CSSFilterRenderer::apply`.

A second, earlier arm sampled both native and WebKit main threads in
six separate restores. It did not reproduce that long open interval
(138–206 ms); the ten native pre-graph samples therefore do not
identify the cause of the 632 ms recurrence. The two diagnostic
cohorts cannot be pooled into the rollout comparison. The next
target is to split repository-open timing at its native IPC
entry/ready boundary, and keep the early bootstrap, graph DOM,
and first graph callback clocks separate. No startup behavior or
rollout decision changed.

Pinned source receipt, separate armed profiles, raw clocks, and
offline phase analysis: `target/local-review/wslg-pregraph-MBwqRB/`.

#### Splitting repository-open at the native boundary

The existing startup trace opt-in now records four PID-tagged clocks:
command entry, worker start, successful worker completion, and successful
command return. The harness joins them to the restored renderer's
repository-open marks. It rejects ambiguous, unfinished or mismatched
requests. WebKit's coarse renderer clock can put an outer mark slightly
inside the native interval (0.317 ms in the first packaged smoke);
the join allows up to 2 ms per outer edge and reports the adjustment
separately, without changing worker time. Older receipts still join
status and do not synthesize open timing. This does not change repository
opening, checkout guards, or default startup behavior.

Sixteen cold diagnostic launches used the exact extracted
`12d8d6f4…` archive in the distinct owned WSLg session
(`235:12` versus live `40:12`), 20k then 100k and 1,000 dirty files.
All 32 opens joined; the rerun needed no clock-edge adjustments.

| Fixture | Renderer repository-open, median (range) | Native worker, median (range) | Native ready → renderer, median (range) |
|---:|---:|---:|---:|
| 20k | 145 ms (127–177) | 137 ms (122–171) | 3.2 ms (0.4–32.5) |
| 100k | 146.5 ms (125–263) | 138 ms (122–259) | 2.2 ms (0.5–18.4) |

Worker queueing never exceeded 0.3 ms at the displayed precision.
The slowest 100k graph callback (2,658 ms) had a 263 ms open,
including 259 ms in the native worker and 2.3 ms from native ready
to renderer continuation. The longest of 17 completed Git commands
inside that worker window was 5.5 ms. After activation, the run
spent 547 ms before graph DOM and another 588 ms before the callback.
This separates that recurrence from a slow open reply, but does not
reproduce or explain every earlier outlier. The next diagnostic
should separate graph model and row creation from the post-DOM
style/layout/frame work; keep the native path unchanged until a
specific cost is demonstrated. This was not a rollout qualification.

Exact package/source, raw receipts, and replay:
`target/local-review/wslg-open-clock-2if3zx/`.

#### Graph model, slots, and first row

The explicit extracted-startup diagnostic `--diagnose-startup-graph-model`
adds one-shot marks for the first nonempty graph model and row slots,
and for the first graph row's Angular init/view-ready hooks. The model
and slot spans can nest; do not add them. First-row view-ready does
not mean all rows are ready, and a frame callback is not compositor
paint. The packaged control with the new option omitted emitted none
of these marks.

The same extracted archive (`8d1bfe40…`) ran in the distinct owned
WSLg session (`235:12` versus live `40:12`), at the original 20k then
100k order with 1,000 dirty files. The first 16 diagnostic restores
did not reproduce the seconds-long graph delay. The next batch stopped
on its third restore, after a 100k first graph callback of **3,778 ms**.
This adaptive diagnostic cohort is not qualification evidence.

| 100k interval | Median (19 diagnostic launches) | 3,778 ms recurrence |
|---|---:|---:|
| Native repository-open worker | 114 ms | 582 ms |
| First graph model | 2 ms | 3 ms |
| First virtual row slots | Below clock resolution | Below clock resolution |
| First row Angular init → view-ready | 9 ms | 35 ms |
| First row view-ready → graph DOM observation | 60 ms | 399 ms |
| Graph DOM → first graph frame callback | 156 ms | 209 ms |

The recurrence was already late at GTK map (720 ms) and had a slow
native open even though the longest of the 17 completed Git calls in
that worker was 9.1 ms. The graph viewport module was ready 779 ms
before repository activation. The initial model and slot calculations
are not where this run lost substantial time. The 399 ms interval
can include work on the rest of the rows, style/layout, or deferred
observer delivery; it does not identify a single expensive callback
or rule out later recomputations. The next capture should phase-align
CPU samples with that interval and independently account for the slow
native-open worker. No scheduling or rendering behavior was changed.

Pinned package and source, control and diagnostic receipts, and
offline phase analysis: `target/local-review/wslg-graph-model-1mrBv0/`.

#### Native-open LFS lookup diagnostic

The slow graph-model run's native worker took 582 ms. The 17 completed
Trace2 Git command intervals covered only 40 ms of that wall time.
The gap between starting the LFS config read and starting the sparse
checkout config read was 513 ms, versus 73–129 ms in the other
18 restores. The metadata lane joins the LFS version probe before
proceeding; Git Trace2 does not cover that probe because it runs through
the transport wrapper. The gap does not by itself identify what waited.

On the same pinned package, 12 additional cold diagnostics in the owned
WSLg session (`253:12`, live display `40:12`) had 100k native open
workers of 94–182 ms and first-row-view-ready to DOM observation gaps
of 45–83 ms. Neither slow interval recurred. The conditional recorder
only armed on the 100k fixture, alternating between a long native
worker and sustained pre-status WebKit main-thread CPU. No native arm
fired; six renderer arms fired. Only one profile overlapped the
row-to-observer interval, with six samples across both processes.
These profiles do not establish an expensive renderer phase or painted
element for the earlier recurrence.

The owned-process counters did observe the fixture's `git lfs version`
child in the metadata interval. In two diagnostic runs it was observed
for about 101 ms with only 9–10 ms of CPU; this is a sampled lower
bound on its lifetime, not a direct measurement of the join. In a
separate non-GUI native Git check in the same distro, removing the 14
Windows-drive PATH entries for just that command changed its median
from 63.4 to 4.6 ms over 12 alternating pairs. The `git --version`
control stayed around 1.5 ms. Neither configuration reported a usable
LFS helper, and the two failed in different ways; do not conclude that
the drive entries are irrelevant to executable selection.

A second diagnostic used four launches per arm, interleaved as
ABBA ABBA, in the same owned distro (`235:12`, live display `40:12`).
Both arms used the unchanged extracted archive (`8d1bfe40…`) with no
profiler attached. Both used the same fixture Git wrapper and real
native Git; only the treatment removed drive entries from PATH for
the exact `git lfs version` invocation. The wrapper verified that it
intercepted three version checks per launch, each with 14 drive
entries. No other Git invocation received the override.

| Commits | Native open worker median, inherited → restricted | LFS-config → sparse-config median, inherited → restricted | First graph frame callback median, inherited → restricted |
|---:|---:|---:|---:|
| 20,000 | 152 → 59 ms | 119 → 20 ms | 1,345 → 1,186 ms |
| 100,000 | 153 → 59 ms | 113 → 22 ms | 1,413 → 1,183 ms |

At 100k all restricted worker spans were 49–64 ms versus 145–163 ms
with the inherited PATH. The graph callbacks varied much more: the
slowest restricted callback took 1,886 ms even though that worker
finished in 64 ms. This isolates an approximately 94 ms native-open
cost under this configuration, not the earlier 582 ms worker or the
remaining renderer tail. Do not ship the PATH override. A targeted
candidate is to leave version availability explicitly unchecked in
the first saved-checkout snapshot and let the existing visit-guarded
deferred metadata read check it with the original Git environment.
This keeps permission to run LFS actions separate from repository
configuration and does not change PATH. Early status remains off by
default.

Scripts, exact package/source receipts and digests, disjoint socket
proof, profiles and per-launch reviews:
`target/local-review/wslg-graph-window-HruXgt/`.

The implementation was verified using the extracted Debian archive
`dd5dc4bd…`: private WebKitGTK acceptance confirmed that the first
snapshot did not start a held LFS version helper, the normal metadata
refresh recovered the version, and explicit LFS object review and the
first-file checkout/HEAD guards retained their behavior. The timing
qualification is separate from those checks.

The native acceptance fixture models initialized LFS configuration.
The first attempt also exposed an existing Git LFS 3.7.1 side effect:
listing with `git lfs ls-files --json` on a partial LFS configuration
added `lfs.repositoryformatversion=0`. A standalone native Git
reproduction confirmed this without the app. It occurred during full
metadata hydration, not the deferred open. The fixture explicitly
seeds that configuration key and still checks that native reads
preserve the checkout; the partial-configuration side effect remains
a separate issue.

Package and source receipts, focused behavior checks and qualification
inputs: `target/local-review/wslg-lfs-deferred-eDC5Y7/`.

#### Qualification with deferred LFS availability

The original unprofiled, interleaved WSLg protocol compared the pinned
baseline (`782de013…`) with the deferred-LFS package (`dd5dc4bd…`).
All 60 launches produced valid reports, 30 per package at each size,
with 20k then 100k commits, 1,000 dirty files, and a 1920 × 1187 CSS
viewport at 1.3×. The owned WSLg socket was `235:12`, distinct from
the live display's `40:12`. These are frame callbacks, not compositor
paint. This compares two packages, not the isolated effect of LFS
deferral.

| Commits | First graph frame p95: baseline → candidate | First changed-file frame p95: baseline → candidate |
|---:|---:|---:|
| 20,000 | 2,576 → 2,632 ms (+2.2%, pass) | 3,458 → 3,211 ms (−7.1%, fail) |
| 100,000 | 2,813 → 2,504 ms (−11.0%, pass) | 6,245 → 2,913 ms (−53.4%, pass) |

The gate still requires at least a 25% first-file p95 reduction
and no more than a 5% graph p95 increase at **both** sizes. The
runner returned exit 3; early status remains off by default.

Candidate native repository-open workers were 35 ms median and
53 ms p95 at 100k (36 ms median and 66 ms p95 at 20k). The baseline
did not emit the native-open clock. In the two slowest 20k candidate
file launches, the native open workers took 52 and 47 ms, and the
status command took 86 and 55 ms. In those same launches, status
dispatch occurred 657 and 281 ms **after** the graph callback.
Native-ready to renderer continuation took 69 and 6 ms. These
per-launch observations point to delay before dispatch, not another
seconds-long post-native status stall. The trigger for the late
dispatch is not yet isolated. Do not add phase quantiles together
or assume that reordering a timer is the fix.

The first recorded schedule-to-fire spans in those same 20k launches
were 1,598 and 1,124 ms; dispatch followed the first recorded callback
by 1 ms in both. The one-shot markers do not identify the timer's
requested due time or all scheduling decisions. Instrument timer
identity, intended due time and relevant guard outcomes before
changing the scheduling policy.

The harness's independent zero-delay timer, registered at graph DOM
observation, took 1,077 and 670 ms in those two launches. It arrived
within 7 and 1 ms of the app's status timer respectively. Across the
20k cohorts, the two callbacks landed within 10 ms in 26/30 candidate
and 25/30 baseline launches. The pattern is compatible with late
renderer timer delivery rather than a status-specific guard, but
does not identify CPU work, off-CPU time, or timer policy as the cause.

In a separate 12-launch WSLg diagnostic on the same extracted
candidate, the 20k first schedule-to-fire spans were 321–404 ms
and the independent graph timers took 148–212 ms. Neither qualified
outlier recurred. The WebKit main thread was active for approximately
one core over the covered pre-timer intervals, but conditional perf
recording yielded just one usable stack before the app timer and
cannot attribute the previous slowdowns. No change to scheduling was
made. Exact archive, disjoint socket proof, counters, raw profiles
and clock review: `target/local-review/wslg-20k-timer-qjMx7y/`.

The checked timer-lineage probe then ran on a diagnostic-only extract
(`981d17fe…`). All 16 launches enrolled before the first timer arm
at both sizes. All 32 first arms requested 150 ms, and none of the
observed timers rearmed due to an app guard before the initial
dispatch. Callback entry was 199–411 ms late at 20k (median 234 ms)
and 192–352 ms late at 100k (median 274 ms). The independent graph
timer and app timer were within 10 ms in every restore. This
confirms late callback delivery in this cohort, rather than a longer
configured delay or guard-driven rearm. Neither seconds-long
qualification outlier recurred, and the 30 aligned pre-timer stacks
across three 20k launches did not identify one responsible operation.
The application still uses its existing scheduler.

Exact disabled/enabled packaged controls, timer identities, profiles
and lineage review: `target/local-review/wslg-timer-lineage-oys8Hw/`.

The same archive also compared task sources without dispatching
native work. In 12 cold diagnostic launches, the graph DOM observer
posted a `MessageChannel` task and its existing zero-delay timer in
alternating order. It also posted a second message from the first
graph frame callback. The DOM message beat the independent timer in
0/24 restores, and the frame-posted message beat the app's status
timer in 0/24. This does not support substituting a posted message
for the timer. The graph frame callback itself preceded the app
timer in 11/12 restores at 20k and 10/12 at 100k. This is a reason to
test a guarded first-frame path with the existing timer as fallback,
not evidence that dispatching native status there improves either
frame p95. No app scheduling changed.

Both task registration orders, paired browser-clock observations and
the retained archive: `target/local-review/wslg-graph-task-delivery-B6W4FY/`.

An eight-launch same-archive pilot let the first graph frame callback
compete with the existing timer. The harness intercepted only the
confirmed first 150 ms timer, kept that timer as fallback, and ran
the app's original callback and guards at most once. In the frame
arm, the frame won in 4/4 restores at 20k and 3/4 at 100k.

| Commits | Graph → status dispatch median, timer → frame arm | Graph → first file callback median, timer → frame arm | Launch → first file callback median, timer → frame arm |
|---:|---:|---:|---:|
| 20,000 | 24 → 1 ms | 414 → 358 ms | 1,873 → 1,996 ms |
| 100,000 | 53 → 2 ms | 248 → 298 ms | 1,735 → 1,822 ms |

This confirms the frame can advance dispatch relative to the graph
without showing an end-to-end benefit. The small pilot was not a
qualification; do not promote the override or displace the app's
timer from these results. Raw receipts, callback source matching
and exact package: `target/local-review/wslg-first-frame-status-frRjHF/`.

The full comparison, all raw launch receipts, independent gate
replay, phase analysis, and package/source digests are retained in
`target/local-review/wslg-lfs-deferred-eDC5Y7/`.

#### Qualification with the Welcome radial backgrounds package

The original unprofiled WSLg runner compared the pinned baseline
(`782de013…`) with the opt-in candidate that includes the Welcome
gradient replacement (`38c4990b…`). The owned WSLg socket was
`235:12`, distinct from the live display's `40:12`. All 60 launches
produced valid receipts, with 30 cold restores per package at each
size, 20k then 100k, 1,000 dirty files, and a 1920 × 1187 CSS viewport
at 1.3×. The runner returned **exit 0**; independent replay of the
unrounded p95s confirmed all four gates.

| Commits | First graph frame p95: baseline → candidate | First changed-file frame p95: baseline → candidate |
|---:|---:|---:|
| 20,000 | 1,672 → 1,346 ms (−19.5%, pass) | 4,102 → 1,650 ms (−59.8%, pass) |
| 100,000 | 1,898 → 1,702 ms (−10.3%, pass) | 3,932 → 2,099 ms (−46.6%, pass) |

At 100k, none of the 30 candidate runs spent a second waiting for
the renderer after native status was ready, or from file DOM to
its first frame callback. Those waits reached a second in one and
seven baseline runs respectively. This is measured at callbacks,
not compositor paint; it compares packages, not the isolated cold
effect of the Welcome styling or early status alone. The warm
same-package filter comparison is separate. This checkpoint records
the passing gate without changing the early-status default.

Comparison, exact archived inputs, raw runs, and independent gate
and phase replay: `target/local-review/wslg-welcome-gradient-package-fXsKuD/`.

#### Isolating early status on the same archive

A separate unprofiled WSLg comparison used `38c4990b…` in both arms
and varied only early status (off/on). The runner completed all 60
interleaved launches, 30 per arm at each size, with the same fixtures
and viewport. The comparator and the independent replay confirmed
that only the on arm issued the native anchored read.

| Commits | First graph frame p95: off → on | First changed-file frame p95: off → on |
|---:|---:|---:|
| 20,000 | 1,493 → 1,685 ms (+12.9%) | 1,927 → 2,272 ms (+17.9%) |
| 100,000 | 1,370 → 1,694 ms (+23.7%) | 1,896 → 2,115 ms (+11.6%) |

First-file medians improved by 34 ms at 20k and 69 ms at 100k.
At 100k, native status command p95 fell from 211 to 69 ms, but its
median post-native interval grew from 4 to 68 ms. These are separate
phase distributions, not additive. The two slowest 100k opt-in
launches were already late at the graph callback, before dispatching
status. This does not support tuning Git status or attributing the
package qualification win to the flag. **Keep early status off by
default.**

The separate packaged first-status suite also held the anchored
native read while an external Git command changed HEAD on the same
branch. The read returned `checkoutChangedDuringRead` without retrying
on the new HEAD; a fresh unanchored snapshot recovered the correct
HEAD and untracked file without further Git changes.

Exact archive, replay and acceptance evidence:
`target/local-review/wslg-early-status-off-on-pfVRia/`.

#### GTK main-loop liveness during a late renderer timer

A separate four-launch pilot on the same extracted package added a
100 ms GTK main-context heartbeat to the existing native window-map
probe in two interleaved diagnostic launches. This did not change app
code, inject input or time compositor paint. The pilot validates clock
alignment and probe coverage, not a rollout metric.

One probe launch reproduced a **1,189 ms** schedule-to-entry span at
20k; the graph's independent zero timer waited 587 ms and fired 7 ms
after the status timer. The native GTK context dispatched all 12
heartbeat callbacks in the measured status-timer interval, with at
most 21 ms of overlapping tick lateness. Inside 1,149 ms covered by
process samples, the WebKit web-process main thread accumulated
1,147 ms of CPU versus 87 ms on the native app main thread. This rules
out whole-loop GTK starvation as the sole explanation for that
recurrence; it does not identify which renderer work occupied the
thread. Neither probed 100k restore showed the seconds-long stall.
No profiler was attached for this pilot. A triggered WebKit stack
capture during a comparable recurrence is the next attribution check.

Probe patch, distinct WSLg socket, exact sampled reports, and clock
joins: `target/local-review/wslg-native-loop-prepared-cY60Bn/`.

The follow-up kept the heartbeat in both arms of 24 interleaved WSLg
launches of `38c4990b…`. Only the profiling arm could attach to the
owned WebKit main thread, after native open and sustained CPU. The
1,189 ms timer delay did not recur: maxima were 529 ms at 20k and
575 ms at 100k. At 100k the longest native-ready-to-renderer wait was
201 ms and the longest file-DOM-to-frame interval was 131 ms.

The trigger attached twice. Only **one** stack was inside a measured
schedule-to-timer window: it showed paint work, not the software CSS
filter path. A separate stack during a normal 71 ms native-ready
interval included Skia blur under `drawOutsetShadow`, not evidence
of a backdrop filter or identification of its element. Neither
capture explains the slow recurrence. The previous 20k outlier was
already late before timer scheduling, so a future capture needs to
cover the pre-graph interval as well; do not suppress a panel style
or change timer policy based on this follow-up.

Exact runner receipts, raw and symbolized perf captures and phase
alignment: `target/local-review/wslg-timer-renderer-armed-Am6DUt/`.

#### Cold qualification after warm LFS deferral

The original unprofiled runner compared the same historical baseline
(`782de013…`) with `e1fb5ac7…`, which retains the cold-start policy
and additionally defers the LFS executable lookup in the first active
saved workspace switch. All 60 launches produced valid WSLg receipts
(30 per package per size, 1,000 dirty files, 1920 × 1187 CSS viewport
at 1.3×, owned socket `235:12` versus live `40:12`). The independent
replay confirmed runner exit **3**: the 100k graph gate missed.

| Commits | First graph frame p95: baseline → candidate | First changed-file frame p95: baseline → candidate |
|---:|---:|---:|
| 20,000 | 1,820 → 1,557 ms (−14.4%, pass) | 4,498 → 1,998 ms (−55.6%, pass) |
| 100,000 | 1,651 → 1,786 ms (+8.1%, fail) | 4,553 → 2,242 ms (−50.8%, pass) |

The two slowest 100k candidate graphs were already late before status
dispatch. Their native repository-open workers took 56 and 46 ms;
native status-ready to renderer continuation took 32 and 165 ms.
This comparison does not isolate a cold regression from the warm
change. Keep early status **off**; the separate warm-switch result
does not depend on it. Exact source, pinned inputs, raw runs and
independent replay: `target/local-review/wslg-warm-lfs-deferral-package-YaXmGx/`.

#### Cold qualification after narrowing the warm history wait

The original unprofiled runner (`--qualify-early-status-wslg`)
compared the same historical baseline (`782de013…`) with the package
that narrows the active saved-workspace history wait (`057abf8a…`).
All 60 launches produced valid WSLg receipts (30 per package per size,
1,000 dirty files, 1920 × 1187 CSS viewport at 1.3×, owned socket
`235:12` versus live `40:12`). The independent replay confirmed
runner exit **3**. Do not enable early status.

| Commits | First graph frame p95: baseline → candidate | First changed-file frame p95: baseline → candidate |
|---:|---:|---:|
| 20,000 | 1,150 → 1,319 ms (+14.7%, fail) | 1,421 → 1,620 ms (+14.0%, fail) |
| 100,000 | 1,218 → 1,288 ms (+5.8%, fail) | 1,471 → 1,533 ms (+4.2%, fail) |

The history wait change concerns an outstanding page from another
workspace; this comparison does not isolate a cold regression from
it. Both slowest candidate 100k graphs preceded status dispatch.
At 100k, the candidate's median launch-to-graph time improved in
11 of 15 balanced four-launch blocks, but graph DOM-to-frame time
was slower in all 15, with a median block difference of **+37 ms**.
That shorter phase also went the same direction in 14 of 15 blocks
in the Welcome-gradient qualification and 13 of 15 in the warm LFS
qualification. It merits separate attribution, not a conclusion
about compositor paint or a reason to change Git.

The preceding warm LFS qualification also had a late slowdown in
both archives: 100k graph medians in the last 20 launches rose from
1,077 to 1,603 ms for the baseline and 1,064 to 1,521 ms for the
candidate, relative to the first 40 launches. Both periods were
balanced between packages, and no launches were removed. The same
shift is visible before workspace creation. These block comparisons
are descriptive and do not replace the p95 gates.

Package, raw launches and phase replay:
`target/local-review/wslg-history-fence-candidate-ykM29d/`.

#### Cold qualification on 71667af7 (#3)

The unchanged `--qualify-early-status-wslg` runner and harness from
`71667af7` compared these extracted Debian archives, candidate first:

- Original baseline `782de013510e12e9b3afde781d57eeb9999f2243ab11702c000414276eb52811`
  (source `145d60d5` plus the retained source patch).
- Candidate `b9ba8e8444ca8899f9b79b339943825589e9003fcc8201e658bd230a8fcefbce`
  (source `71667af7`, clean).

Each of 60 interleaved launches produced both cold-process receipts:
30 per archive per size, 1,000 dirty files, 1920 × 1187 CSS px at 1.3×,
WebKitGTK 2.52.6, owned WSLg socket `239:12` versus live `40:44`.
No styling overrides, profiling or input probes. Independent replay
verified the receipts, nearest-rank p95s and **exit 3**. Figures are
rounded renderer callbacks, not compositor paint.

| Commits | Graph p95 baseline → candidate | First file p95 baseline → candidate | First file limit / miss |
| --- | ---: | ---: | ---: |
| 20k | 1,528 → 1,343 ms (−12.1%, pass) | 1,861 → 1,613 ms (−13.3%, fail) | 1,396 / 218 ms |
| 100k | 1,504 → 1,567 ms (+4.2%, pass) | 1,786 → 1,965 ms (+10.0%, fail) | 1,339 / 626 ms |

Limits and misses were computed before rounding. The candidate had
earlier first-file medians in 15/15 balanced blocks at 20k and 14/15
at 100k. Those are not substitutes for the tail gate. At 100k the two
slowest candidate file callbacks were in adjacent launches **36** and
**37**. In those individual restores graph DOM to callback took 212 and
242 ms. Status dispatch followed the graph callback by 51 and 60 ms;
the app timer fired within 2 ms of the independent zero-delay timer.
Native-ready to renderer continuation took 31 and 17 ms respectively.
Across all 30 candidate 100k restores, native status p95 was 72 ms and
native-ready to continuation p95 was 59 ms (max 72 ms). Do not add
phase quantiles. The historical seconds-long wait did not recur.

**Keep early status off.** This compares different revisions, not the
isolated effect of the flag. The next comparison should use the same
candidate bytes with the experiment off/on before changing scheduling.
Local archives, source identities, build receipts, harness, raw reports,
transfer checksum and independent replays:
`target/local-review/wslg-dev-qualification-UampSS/`.

#### Cold qualification after reserving worktree row space (#3)

The original baseline above and clean `51f2a657` (Debian SHA-256
`6b8088032d3dac3fc1af8895832312050f0e523696a0fabba05b726485ef196f`)
ran with the same 71667af7 harness and protocol. Both packages were
extracted, not installed. Candidate-first balanced blocks yielded 30
cold restores per archive per size with 1,000 dirty files on WebKitGTK
2.52.6, 1920 × 1187 at 1.3×, isolated WSLg 103:12 versus live 40:12.
No diagnostic overrides or profiling. Independent replay confirmed
the renderer callback gates (not compositor paint) and exit 3.

| Commits | Graph p95 baseline → candidate | First file p95 baseline → candidate | First file limit / miss |
|---|---:|---:|---:|
| 20k | 1,289 → 1,212 ms (−6.0%, pass) | 1,605 → 1,395 ms (−13.1%, fail) | 1,203.9 / 191.2 ms |
| 100k | 1,460 → 1,198 ms (−17.9%, pass) | 1,908 → 1,434 ms (−24.81%, fail) | 1,430.9 / 3.6 ms |

Use unrounded values, not the displayed milliseconds. **Keep early
status off.** In the 20k file p95 launch (56), the graph callback alone
was later than the file limit. Status dispatched 11 ms before that
callback. In the 100k file p95 launch (16), dispatch came 39 ms after
the graph callback. Maximum native-ready to renderer waits were 52 and
65 ms respectively. Neither the historical seconds-long wait nor a
speedup attributable specifically to the row fix is established here.

Separately, a WebKit regression test caught a transient 88 px shift
with two worktrees when changing deferred views. The fixed package
kept the first commit at y=163.98 and scroll height at 1,644 px through
placeholder, empty transition and loaded row in 12 WSLg restores.
These forced layout reads were **not** part of qualification.
Evidence under `target/local-review/`: `wip-space-GYZ9YR/` for geometry
and `wslg-stable-qual-SuRiDi/` for archives, receipts, comparison and replay.

#### Which intervals could cover the file deficit alone? (#3)

Replay of both qualifications reproduced all graph and file p95s from
240 restores. For each candidate restore, divide its signed file delay
above the cohort limit by the duration of one interval. The 29th
smallest of those 30 ratios is the uniform fractional saving needed
in that interval alone, holding everything else fixed. Over 100% means
even deleting the interval would not suffice. **Sensitivity only**:
timer ordering and overlapping work could change in a real build.

| Candidate | Commits | Launch → repository active | Active → graph callback | Graph → file callback |
|---|---:|---:|---:|---:|
| 71667af7 | 20k | 23.6% | 54.2% | 75.4% |
| 71667af7 | 100k | 54.4% | 112.5% | 157.2% |
| 51f2a657 | 20k | 27.1% | 48.9% | 104.9% |
| 51f2a657 | 100k | 0.4% | 1.2% | 1.5% |

For example, the latest 20k launches 56 and 57 had similar file times
(1,395 and 1,388 ms) but reached activation at 821 and 680 ms. From
activation to graph DOM they took 193 and 332 ms. The graph module
was ready at least 64 ms before activation in all 120 candidates;
there is no observed missing-module wait at activation to fix by
preloading it. That does not exclude contention earlier.

As an exploratory check, take the median file time of same-size baseline
launches within two launch numbers of each candidate. At 100k the median
of these local values for the five slowest candidate files versus the
other 25 was 1,615.5 vs 1,422.2 ms on 71667af7 and 1,400.2 vs 1,270.7 ms on
51f2a657. But on 51f2a657 at 20k it was 1,255.5 vs 1,252 ms. Neighborhoods
overlap. Do not assign a common cause, subtract host drift or exclude
launches. Separate pre-activation and graph-construction CPU in future
diagnostics. Local replay: `target/local-review/wslg-startup-budget-uiDBjp/`.

#### Same-package early status off/on on 71667af7 (#3)

The follow-up used the same extracted Debian archive in both arms
(`b9ba8e8444ca8899f9b79b339943825589e9003fcc8201e658bd230a8fcefbce`).
Only the early-status flag changed. On isolated WSLg, 15 on/off/off/on
blocks yielded 30 cold restores per arm per size with 1,000 dirty files.
These are p95 frame callbacks, not compositor paint.

| Commits | Graph off → on (ms) | First file off → on (ms) |
| --- | ---: | ---: |
| 20k | 1,506 → 1,602 (+6.35%) | 1,928 → 1,937 (+0.47%) |
| 100k | 1,635 → 1,715 (+4.88%) | 2,018 → 1,967 (−2.54%) |

Neither size reached the 25% first-file reduction and 20k exceeded the
5% graph allowance. This diagnostic does not replace qualification.
Keep the flag off. Package, receipt, raw reports, checksums and replays:
`target/local-review/wslg-dev-off-on-P2mQdL/`.

#### Can changing dispatch alone cover the gap? (#3)

An offline replay checked both transfer hashes, all 240 cold receipts
and their reported graph and file p95s from the two comparisons above.
For each candidate receipt, shift dispatch to either activation or the
graph DOM observation, keeping that receipt's dispatch-to-file duration
unchanged. Separately, model waiting for the native status command before
starting graph work by adding only its duration to the graph callback.
Take nearest-rank p95 **after** shifting individual receipts. The off/on
rows use the same percentages against their own off arm for context only.

| Comparison | Commits | File limit | File if dispatched at activation | File if dispatched at graph DOM | Graph limit | Graph plus native status |
|---|---:|---:|---:|---:|---:|---:|
| Qualification | 20k | 1,395.6 | 1,157.1 | 1,396.5 | 1,604.5 | 1,386.8 |
| Qualification | 100k | 1,339.4 | 1,357.8 | 1,663.1 | 1,579.1 | 1,639.0 |
| Same package | 20k | 1,445.8 | 1,373.8 | 1,668.8 | 1,581.5 | 1,642.4 |
| Same package | 100k | 1,513.6 | 1,468.9 | 1,715.9 | 1,716.9 | 1,758.2 |

These are sensitivity calculations in ms, **not measured changes**.
In qualification launches 36 and 37 at 100k, even the activation model
misses the file limit by 18 and 44 ms respectively. The observed graph
callbacks alone were later than that file limit in both launches. Moving
the timer to graph DOM is not enough under this model; blocking graph
construction on status also spends more than the available graph margin.
The model cannot predict changes to renderer contention or frame order.
In particular, activation is not permission to skip the busy guard.

For the next diagnostic, distinguish release of the opening operation
from graph DOM observation. Check whether a guarded dispatch at release
can actually deliver the result before graph work, not merely finish
native Git earlier. Keep the experiment off. Replay, per-launch values
and checksums: `target/local-review/wslg-critical-KQCQNr/`.

#### When can guarded status actually start? (#3)

Two separate isolated WSLg diagnostics used the same 71667af7 package
and checksum above, with early status **on in both arms**. Each ran three
timer/treatment/treatment/timer blocks (six cold restores per arm per size,
1,000 dirty files). The diagnostic wrapper let one earlier signal compete
with the first 150 ms timer, calling the original callback at most once.
Cancellation, busy checks, rearming, visit and checkout guards stayed in
place. All 48 restores had the early-status checkout probes bracketing
status in Trace2, Wayland and the expected 1920 × 1187 viewport at 1.3×.

1. **Microtask at timer registration:** all 12 treatment callbacks found
   the app busy. All rearmed and used the second timer. No treatment
   dispatched before graph DOM. Do not remove the busy guard.
2. **First graph DOM observation:** all 12 treatment callbacks dispatched
   within 2 ms of graph DOM. Native status was ready before the graph frame
   in all 12, but the renderer resumed after it in all 12. The table shows
   medians in ms for this second diagnostic only; the graph-to-file column
   is calculated per restore, not by subtracting medians.

| Commits | Signal | Graph frame | First file frame | Graph to file | Native ready to continuation |
| --- | --- | ---: | ---: | ---: | ---: |
| 20k | Timer | 1,246.5 | 1,483.0 | 226.0 | 35.8 |
| 20k | Graph DOM | 1,091.9 | 1,213.4 | 118.5 | 156.2 |
| 100k | Timer | 1,077.5 | 1,300.8 | 172.5 | 42.4 |
| 100k | Graph DOM | 1,149.0 | 1,277.0 | 128.0 | 171.9 |

Earlier dispatch overlapped native work with graph rendering but moved
waiting into renderer delivery. At 100k the graph median was 71.5 ms
later and first file only 23.8 ms earlier. This is not a p95 qualification
or evidence to ship a scheduling change. Keep early status off. Next isolate
the renderer work after publication: at 100k the median from snapshot
publication to first file DOM went from 40.5 to 109.5 ms, while DOM to
file frame went from 39.5 to 2.5 ms. These are callbacks, not paint.

Retained packages, source receipts, wrapper scripts, CPU and timer probes,
raw archives, Trace2 replay and checksums:
`target/local-review/wslg-microtask-OEI3aM/` and
`target/local-review/wslg-graph-dom-PZB6Uy/`.

#### Dispatch after the opening operation releases busy (#3)

The opening operation completes in the continuation after the saved
checkout returns. A separate diagnostic queued the original timer callback
one microtask **after** the previous microtask experiment, not in a retry
loop. This tests an ordering, not a production scheduling contract. The
same guards, cancellation and timer fallback remained in force. Three
timer/treatment/treatment/timer blocks used the extracted `b9ba8e84…`
archive above with early status on, six cold restores per arm per size,
1,000 dirty files, isolated WSLg `242:12` versus live `40:44`. Trace2
verified checkout-bracketed status in all 24 restores.

All 12 treatment callbacks entered 1–4 ms after arming and dispatched
within another millisecond without rearming. Native-ready preceded
graph DOM observation in **12/12**, renderer continuation in **0/12**.
Only one continuation beat the graph callback, at 20k. The following
are separate medians in ms, not additive and not compositor paint.

| Commits | Graph callback, timer → treatment | File callback | Native-ready → continuation | Graph → file |
|---|---:|---:|---:|---:|
| 20k | 1,735.5 → 1,744.7 | 2,063.0 → 1,958.7 | 56.4 → 471.1 | 343.0 → 227.5 |
| 100k | 1,821.2 → 1,729.4 | 2,071.5 → 1,929.4 | 92.9 → 523.3 | 276.5 → 219.0 |

File medians improved in each block at both sizes. At 100k the graph
median also improved in each block; at 20k it regressed in two. In the
six 100k treatments the delivery gap was 502–600 ms. For samples inside
that gap, the WebKit web-process main thread accumulated 452–527 ms of
CPU across 454–529 ms observation spans, with at most 0.17 ms of
run-queue wait. Counters do not identify the code or painted element.
The next target is renderer work between native-ready and continuation,
using CPU-triggered stacks split at graph DOM and the graph callback.
Do not treat the modest median changes as a p95 qualification, ship a
microtask count, or enable early status.

Package, receipt, source identity, timer wrapper, CPU samples, Trace2,
checksums and replay: `target/local-review/wslg-release-ZVtDJf/`.

#### Combining the first workspace and file-list renders (#3)

Two diagnostic source archives from `409e4b9b` plus separate retained
patches compared immediate mounting with waiting for guarded status
publication or a 120 ms timer, whichever ran first. Both arms used the
second-microtask dispatch above. Each comparison used a single extracted
Debian package, four alternating ABBA/BAAB blocks (eight cold restores
per arm per size), 1,000 dirty files and isolated WSLg (92:12, live
40:12). All 64 restores passed Trace2 replay. At the later callback
all had 40 distinct visible-check-passing commit rows, a 1,303 × 1,042
list, scroll height 1,644 and first commit y=163.98. No highlighted or
dimmed rows were observed at either callback.

| Deferred content | Commits | Median graph callback (ms) | Median first file callback (ms) | Status won before timer |
|---|---:|---:|---:|---:|
| Workspace | 20k | 955 → 998 | 1,068 → 999 | 8/8 |
| Workspace | 100k | 967 → 1,043 | 1,080 → 1,044 | 8/8 |
| Commit viewport only | 20k | 975 → 1,014 | 1,075 → 1,094 | 3/8 |
| Commit viewport only | 100k | 969 → 1,060 | 1,082 → 1,140 | 3/8 |

With the workspace held, all 13 initial file rows were present by the
graph callback instead of zero. At 100k median native-ready to renderer
delivery fell from 276 to 7 ms, but graph callbacks were later in every
block at both sizes. Holding only the viewport left the rest of the
workspace rendering during delivery. At 100k the graph DOM-to-callback
median shrank from 156 to 38 ms while activation to graph DOM grew
from 151 to 315 ms. The file callback was later in every 100k block.
The timer is not a wall-clock bound on a busy renderer. Reject both
holds; neither is rollout qualification or evidence of compositor paint.

Evidence under `target/local-review/`: `wslg-coalesce-n6IRAk/`
(`49cde8c2…`) and `wslg-rows-only-Bp47bP/` (`f3cab781…`).

#### CPU-triggered stacks while early status awaits delivery (#3)

Eight more isolated WSLg launches used the same extracted `b9ba8e84…`
archive and second-microtask diagnostic in both arms. In two balanced
control/profile/profile/control blocks, the profiling arm could attach
only after native status was ready and the web-process main thread had
used at least 70 ms CPU over at least 80 ms. All eight profiled restores
triggered. The first samples arrived 65–103 ms after the trigger, so the
beginning of the delivery gap is underrepresented. The 100k delivery
median was 541 ms in controls and 584 ms with profiling. Do not mix
these runs into the unprofiled comparison.

Partition the native-ready to renderer continuation samples by the
graph DOM observation and first graph callback. Stack categories overlap.

| Commits | Before DOM | DOM → callback | With style work in that interval | After callback | With paint/compositing after callback |
|---|---:|---:|---:|---:|---:|
| 20k | 18 | 90 | 68 | 18 | 14 |
| 100k | 14 | 102 | 76 | 17 | 10 |

No sampled delivery stack showed the historical software filter path.
Across both sizes, 48 of the 192 DOM-to-callback stacks included
`SkFontMgr_fontconfig::onMatchFamilyStyle` and primary font lookup.
These occurred in all eight profiles: 22 at 20k and 26 at 100k.
Of the 48, 30 included text renderer creation.
The package already used the Linux compatibility aliases (`sans-serif`
and `monospace`). Stack counts identify a lookup path, not a particular
element, CSS rule or reason for repeated matching.

Owned socket `242:12`, live socket `40:44`. Package receipt, clock
alignment, raw profiles, build IDs, symbolized stacks and replay:
`target/local-review/wslg-release-stacks-ikdf0d/`.

#### Isolating font weight during guarded early dispatch (#3)

The first inline stylesheet trial **failed its computed-style check**:
the treatment still had nine weights. Reject the entire cohort. In a
fresh trial a constructed stylesheet either had no rules or set only
`font-weight: 400 !important` on the app root and its descendants.
Both arms retained the second-microtask diagnostic, with no profiler.
Three balanced four-launch blocks on the same extracted `b9ba8e84…`
archive yielded six cold restores per arm per size (isolated WSLg
`239:12`, live `40:44`). Both the profile and weight trials verified
the anchored status calls in Trace2.

After recording the file callback, the probe checked stylesheet adoption,
rule count and computed styles on all 3,099 app elements, including 40
commit rows, in every restore. Controls had nine weights and 36 distinct
family/weight/size/style combinations. Treatments had only weight 400
and 16 combinations. These are computed styles, not counts of font
matches. Pseudo-elements were not sampled.

| Commits | Graph DOM → callback (median ms, normal → uniform) | Graph callback | First file callback |
|---|---:|---:|---:|
| 20k | 198.0 → 273.5 | 1,773.1 → 1,877.8 | 1,973.6 → 2,050.8 |
| 100k | 265.5 → 196.0 | 1,812.0 → 1,766.5 | 2,023.3 → 1,968.0 |

The 100k DOM-to-callback interval shortened in all three blocks, but
the first-file block medians moved by −100, +27 and −124 ms. At 20k
the same interval grew in two blocks. Uniform weight removes visual
hierarchy and did not give a consistent end-to-end benefit. Do not
ship it or change the rollout flag. Before targeting a particular
component, measure whether the sampled family matching actually
decreases with fewer computed variants, separately from layout changes.

Rejected and verified cohorts respectively, including receipts, scripts,
raw reports, checksums and computed-style censuses under
`target/local-review/`: `wslg-weight-fyotZL/`, `wslg-css-weight-rPbxZE/`.

#### Font matching versus intrinsic grid sizing (#3)

In a separate follow-up, both weight arms used the CPU trigger described
above. Two normal/uniform/uniform/normal blocks yielded four restores
per arm per size. The archive, second-microtask diagnostic, fixture sizes,
dirty count and WSLg sockets were unchanged. All 16 profiles attached
after native readiness. The computed-style check found nine weights
and 35–36 variants in controls versus one weight and 16 variants in
treatments. All had 40 commit rows. Two controls had 3,103 app elements;
the other restores had 3,099.

The table counts sampled stacks during status delivery **between graph
DOM observation and its callback**. The font and grid columns overlap;
they are neither invocation counts nor independent durations.

| Commits | Weight | Samples | Fontconfig family match | Intrinsic grid track sizing | Median DOM → callback (ms) |
|---|---|---:|---:|---:|---:|
| 20k | Normal | 96 | 26 | 15 | 256 |
| 20k | Uniform | 76 | 19 | 14 | 199 |
| 100k | Normal | 97 | 28 | 16 | 268.5 |
| 100k | Uniform | 97 | 14 | 23 | 277 |

At 100k, fewer stacks included family matching but the interval did
not shrink. At 20k its sample share barely changed. Neither the timing
direction nor the apparent benefit of uniform weight replicated across
the profiled and unprofiled trials. Retain the original typography.

`GridTrackSizingAlgorithm::resolveIntrinsicTrackSizes` appeared in all
16 profiles. Rechecking the preceding unmodified-weight profiles also
found it in 16/90 and 17/102 stacks at 20k and 100k respectively. The
stack does not identify a grid. Inventory rendered grids and their
dimensions before isolating one sizing rule, checking both computed
tracks and actual row geometry. Keep early status off.

Raw profiles, clock replay, verified styles, Trace2 and split counts:
`target/local-review/wslg-weight-profile-Y7xqLk/`.

#### Naming the matched UI font family (#3)

On the owned WSLg distro, Fontconfig matched `sans-serif` to DejaVu
Sans. Would naming it before the generic fallback shorten the graph
DOM-to-callback interval? Two generic/named/named/generic blocks
changed only the UI font variable on the extracted 71667af7 package
(`b9ba8e84…`), with the second-microtask diagnostic and process CPU
probe in both arms. No profiler. All 16 cold restores verified the
anchored status trace and the assigned computed family on 1,174 graph
row elements. The 40 monospace row elements stayed monospace. List,
header and first-row geometry, track widths and three sample text
measurements matched after the file callback. This is not a glyph audit.

| Commits | Graph DOM → callback (ms) | Native ready → continuation (ms) | First file callback (ms) |
| --- | ---: | ---: | ---: |
| 20k | 151.5 → 148 | 258 → 259.5 | 985.9 → 1,035.3 |
| 100k | 141 → 154 | 247 → 271.5 | 1,004.6 → 1,034.9 |

These are separate medians, not compositor paint. At 100k the graph
interval increased by 7 and 5 ms in the two blocks; first-file callbacks
were 22 and 48 ms later. The 20k block directions differed. This does
not measure lookup frequency or support hardcoding one user's font.
Keep the generic compatibility alias and early status off by default.

Both sizes used 1,000 dirty files, 1920 × 1187 at 1.3×, socket 103:12
versus live 40:12. Package and font hashes, source, receipts, computed
styles and replay: `target/local-review/wslg-font-family-ErbFX7/`.

#### Commit-row grid sizing and a delivery stall (#3)

Four graph-callback inventories found 306–320 nonempty grid boxes.
Each had 40 commit rows, 40 px high with a 39.23 px computed track,
and 37 worktree list items. This census forced geometry reads; its
timings are not comparison data.

On the same extracted `b9ba8e84…` archive, two balanced four-launch
blocks compared the normal implicit track with `grid-auto-rows: 100%`
only on commit rows with an OID. Both arms used the guarded second
microtask, no profiler, 1,000 dirty files and isolated WSLg (239:12
versus live 40:44). All 16 restores passed the Trace2 checks. After
the first file callback, the probe verified the expected computed
auto-row setting on all 40 rows per restore. Row and direct child
geometry matched across 15 restores.

| Commits | Median graph callback, normal → override (ms) | Median first file callback (ms) |
|---|---:|---:|
| 20k | 1,276.5 → 1,476.7 | 1,449.5 → 1,673.9 |
| 100k | 1,002.1 → 1,318.2 | 1,152.1 → 1,538.7 |

Launch 2 at 100k was already 3,458 ms into startup at activation.
Native status took 171 ms; delivery took **2,283 ms**. Within that
wait the WebKit main thread used 2,168 ms CPU in a 2,183 ms sample
span, with 10 ms run-queue wait. The graph callback came 928 ms
before continuation. At the file callback the rows were about 44 px
higher on screen, still 40 px tall. No stacks identify the work or
explain that shift. Do not attribute this stall to the override.

Even the other block had later 100k graph and file medians (+164
and +184 ms). Reject the sizing change. Keep early status disabled.
For another recurrence, capture the layout state at both callbacks
and separate CPU samples after the graph callback from earlier work.
Raw evidence and replays under `target/local-review/`:
`wslg-grid-census-9U0uNc/` and `wslg-row-track-Aethj9/`.

#### Worktree row position during early status delivery (#3)

The 44 px difference above matches the nominal height of the worktree
row. A separate diagnostic on the same extracted `b9ba8e84…` archive
read the first commit, list and worktree row rectangles and scroll offset
at the graph and file callbacks. Both arms used guarded second-microtask
dispatch with **no styling override**. Two control/profile/profile/control
blocks produced 16 cold restores on isolated WSLg (105:12 versus live
40:12). Trace2 verified the anchored reads. Each geometry probe took at
most 2 ms as measured inside the callback; this does not bound later costs.

All 16 graph callbacks saw the fallback worktree row. All 16 first-file
callbacks saw the loaded component instead. Both occupied 43.99 CSS px
above the first commit, whose top stayed at 163.98 px with zero list
scroll. Neither callback observed highlighted or dimmed commit rows.
The normal fallback replacement therefore does not require the shift.
Two observations cannot exclude an intermediate layout change.

The delivery wait ranged from 272 to 532 ms. In all eight profiling
restores the trigger saw at least 250 ms of web-process main-thread CPU
over at least 280 ms after native readiness. The first samples arrived
57–101 ms after the trigger. Only 13 fell inside delivery, five before
the graph callback and eight after it. Four of the latter contained
paint or compositing work. None of the 13 showed software filtering.
This did **not** reproduce or explain the 2,283 ms stall. Do not remove
the fallback or change graph geometry on this evidence. Keep early
status off. Raw profiles, clocks, position observations and replay:
`target/local-review/wslg-wip-observe-FtwQZ5/`.

#### Offscreen worktree list entries (#3)

The earlier census also found nested grids in the sidebar. On extracted
archive `b9ba8e84…`, two balanced four-launch blocks isolated
`content-visibility: visible` versus `auto` on worktree list items.
Both arms requested `contain-intrinsic-block-size: auto 40px` and used
the second-microtask diagnostic, no profiling and separate WSLg sockets
(105:12 versus live 40:12). All 16 restores verified the anchored status
trace. This is not a comparison against unmodified production styling.

After the file callback the probe checked all 37 entries per restore.
The computed visibility mode matched each arm. With the browser's
content-visibility check enabled, 32 main buttons were skipped in each
treatment and none in controls. The five visible row rectangles, list
viewport and first commit rectangle matched. **Scroll height did not**:
1,489 px in controls versus 1,389 px in treatments. The initial check
for a computed 40 px intrinsic size failed. Both arms actually reported
`auto 30.769232px` at 1.3×. The replay records that observed value, not
a pass for the requested geometry.

| Commits | Median graph callback, visible → auto (ms) | Median first file callback (ms) | First file block changes (ms) |
|---|---:|---:|---:|
| 20k | 896.9 → 878.4 | 1,000.9 → 977.2 | −67.6, −21.3 |
| 100k | 882.2 → 876.5 | 982.2 → 972.5 | +6.6, −13.3 |

At 100k the median graph DOM-to-callback interval moved from 140.5
to 141.5 ms. Skipping those entries did not consistently improve the
100k restore and changed the scroll extent. Reject the override. Keep
early status off. Raw archives, computed styles, initial check and replay:
`target/local-review/wslg-worktree-auto-Cdt4yp/`.

#### References sidebar rendering (#3)

On isolated WSLg, three visible/hidden/hidden/visible blocks varied only
`content-visibility` on `#repository-reference-panel` in the extracted
71667af7 package. Both arms used the guarded second-microtask status
probe. All 24 cold restores passed replay. After the first file callback,
computed style and branch filter visibility confirmed the intervention.

| Commits | Median graph callback, visible → hidden (ms) | Median first file callback (ms) | First file block changes (ms) |
|---|---:|---:|---:|
| 20k | 916.9 → 889.6 | 1,014.4 → 1,014.1 | +13.8, −14.9, +16.2 |
| 100k | 976.4 → 871.0 | 1,086.4 → 985.0 | +138.3, −60.0, −88.1 |

At 100k, median time to repository activation alone differed by 73 ms.
From activation to the file callback the medians were 395.5 → 381 ms.
The sidebar retained 37 worktree entries but its node count changed
from 1,155 to 1,316. All runs had 40 commit rows and matching viewport
bounds, but hidden run 3 at 100k placed the first commit 44 px higher
and reduced scroll height from 1,644 to 1,600 px. This did not isolate
paint cost or establish a repeatable first-file improvement. Reject the
override; no production change. Evidence and replay:
`target/local-review/wslg-reference-panel-K2o2M0/`.

#### File row creation versus observer delivery (#3)

The previous diagnostic's first-file DOM timestamp belongs to the
MutationObserver, not to insertion. Replaying the app's own after-render
mark (which requires a file row) put the 100k median from that mark to
the observer at 0 ms with the timer and 56.5 ms with graph-DOM dispatch.
The first virtual file window itself took a median 1 and 2 ms respectively.

An independent repeat with both arms instrumented (same package, isolated
WSLg, three timer/DOM/DOM/timer blocks, both fixtures, all 24 Trace2
checks passed) counted rows synchronously at the app mark, then sampled a
microtask queued at that mark. It did not request geometry or computed
styles. **All 24 restores already had 13 mounted file rows** at the mark.
The 32 → 40 commit-row change completed before the graph callback in all
24. The last observed commit-list resize preceded the file mark by at least
74 ms. Neither observation places graph row creation in the later gap.

| 100k median after app mark | File observer | Queued microtask | File frame callback |
| --- | ---: | ---: | ---: |
| Timer | 2 ms | 2 ms | 36 ms |
| Graph DOM | 40 ms | 40.5 ms | 42 ms |

The delay also affected the independent microtask. Do not attribute it to
file row construction, the observer alone or a specific WebKit operation.
The frame callback is not compositor paint.

**How much could file rendering alone recover?** On the original 71667af7
qualification receipts, replace each candidate's file callback with its own
snapshot publication time, holding all earlier work fixed. Re-sort those
30 timestamps per size and take rank 29, rather than subtracting p95s.
Even this zero-cost publication-to-frame scenario gives 1,466.5 ms at 20k
and 1,736.1 ms at 100k, still 70.9 and 396.7 ms over the respective limits.
This is a bound under fixed earlier timings, not a new qualification.
Prioritize pre-publication work; the two graph mount passes are an earlier
candidate to isolate, not proof that resizing causes the tail.

Local receipts, probes, source and checksums:
`target/local-review/wslg-render-observer-uoWXcA/`. Replay and per-run
calculations: `target/local-review/wslg-render-phases-Fb97Z5/`.

#### Does synchronizing the graph header delay the first file frame? (#3)

On the extracted 71667af7 package (`b9ba8e84…`), four cold restores
per size with the second-microtask diagnostic recorded synchronous DOM
reads. No recorded read of at least 4 ms overlapped activation to graph
DOM, graph DOM to its frame callback, or native status readiness to
renderer continuation. In all eight, a `.commit-list` clientWidth read
in `syncGraphHeader` started within 1 ms **after** the file-row
after-render mark and took 36–48 ms. This is a different interval from
the post-native wait.

Two additional normal/skip/skip/normal blocks isolated the queued
header sync between file-row after-render and its next frame. The
diagnostic intercepted that microtask in both arms, skipping only that
call in treatment. All 16 restores verified exactly one target and the
expected width read or its absence. At the file callback, header, first
commit and list geometry, computed header and row tracks, scroll ranges,
overflow indicators and mounted row count (40) matched across arms per
size. Geometry checks began after recording the callback timestamp.

| Commits | After-render → file observer | Observer → file callback | After-render → file callback |
| --- | ---: | ---: | ---: |
| 20k | 36.5 → 0 | 2 → 41 | 38 → 41 |
| 100k | 41.5 → 0 | 2 → 47.5 | 43.5 → 48 |

Separate medians in ms, not compositor paint. The observer advanced
without advancing the frame. At 100k, after-render to callback grew
by 6 and 2 ms in the two blocks. Graph callbacks were already 24.5
and 27.5 ms later before the targeted call, so do not attribute the
whole launch difference to it. Reject the skip. The read can force
pending layout; its duration is not a recoverable saving. Keep early
status off and prioritize work before publication.

Both runs used isolated WSLg (103:12 versus live 40:12), 1,000 dirty
files, 1920 × 1187 at 1.3×, process CPU probes and checkout-bracketed
Trace2 checks for all 24 restores. These are diagnostics, not qualification.
Archives, receipts, hashes, harness, raw reports and replay under
`target/local-review/wslg-geometry-release-BH77HK/` and
`target/local-review/wslg-header-rfT1SA/`.

#### Initial graph row count (#3)

An isolated source archive of `71667af7` plus a retained diagnostic patch
varied only the initial virtual-window estimate (640 or 800 CSS px) on
the benchmark viewport. Both arms used the same extracted Debian package
(`4614656e00495a56568cb5c702815834ffbf73b26b69b3bd521492fe87a41970`),
early status enabled with the original timer and checkout guards, and the
same graph, DOM and process probes. Two 16-launch runs used alternating
ABBA and BAAB blocks on owned WSLg (socket 239:12, live 40:44).

All 64 cold restores across both sizes verified the expected transition
(32 then 40 mounted rows versus 40 immediately), 40 rows at the graph
callback and successful checkout-bracketed status in Trace2. After the file
callback both arms had 40 distinct commit IDs, 25 intersecting rows, all
rows passing the visibility check, a 1303 × 1042 list at scroll top zero
and 1644 px scroll height. These checks do not establish painted pixels.

**Neither full timing cohort passed the no-highlight check.** One restore
in the first run and nine in the repeat observed a highlighted or dimmed
row. Both runs are retained, not pooled as a clean comparison. For a
descriptive sensitivity check, exclude entire four-launch blocks if either
size observed a highlight. Three blocks from the first run and one from the
repeat remain. At 100k the 40-row arm took 10, 5, 8 and 16 ms longer from
first row init to graph DOM observation. Graph DOM to frame changed by
−10, −16, +12 and +16 ms. First-file block medians changed by +18, −33,
+1 and +306 ms; the last block was already 235 ms slower at activation.

Mounting eight more rows initially did remove the second count change,
but did not demonstrate a consistent end-to-end benefit. Do not ship the
fixture estimate. Keep early status off. First separate variability before
activation from graph work rather than optimizing the mount count alone.
Local package, source patch, checksums, receipts, strict rejections and
block analysis: `target/local-review/wslg-mount-kIjSli/` and
`target/local-review/wslg-mount-repeat-i2hg9A/`.

#### Delaying the last eight offscreen commits (#3)

An isolated diagnostic from `f4b408e0` plus a retained patch varied
whether to populate all available slots at scroll top zero. The slot
capacity and scroll extent were unchanged. On the benchmark viewport
the smaller arm kept 32 rather than 40 rows, expanding on movement.
Both arms used extracted Debian archive
`7dbb942fa6981266f5fb80e7d187b11f001bebfbbb9cb5caa94bf3f522827da0`.
Separate second-microtask and original-timer runs each used four
alternating ABBA/BAAB blocks with early status on, eight restores per
arm per size on isolated WSLg (92:12, live 40:12). All 64 verified
Trace2 reads. At the file callback the 25 intersecting rows had
identical IDs and rectangles per size. The list remained 1,303 × 1,042
with scroll height 1,644. No highlight or dimming was observed at
either callback.

| Dispatch | Commits | Median graph callback (ms) | Median first file callback (ms) |
|---|---:|---:|---:|
| Second microtask | 20k | 1,071 → 1,062 | 1,184 → 1,184 |
| Second microtask | 100k | 1,103 → 1,088 | 1,214 → 1,189 |
| Original timer | 20k | 1,136 → 1,114 | 1,334 → 1,273 |
| Original timer | 100k | 1,132 → 1,302 | 1,272 → 1,494 |

With microtask dispatch, activation to file and sampled WebKit main
thread CPU within that interval fell in all blocks at both sizes. With
the original timer, the 100k reduced arm was already later at activation
in all blocks. Launch 2 took 479 ms from activation to graph DOM, 516 ms
to the graph callback from there and another 272 ms until dispatch.
Native-ready to renderer delivery took only 3 ms. Keep that run; this
is not evidence that the extra time came from the buffer change.

Eight separate 100k trusted wheel bursts on private Xvfb checked real
page growth, row selection and return navigation. No sampled frame
exposed a gap, but median first wheel to observed movement went from
57.5 to 69.5 ms, later in both blocks. The probes read geometry, not
paint. Reject expanding the buffer on first movement.
Evidence under `target/local-review/`: `wslg-graph-buffer-NXhaCl/`,
`wslg-graph-timer-syPnIT/` and `graph-first-wheel-FYBpaY/`.

#### Keeping a smaller graph buffer during scrolling (#3)

A separate diagnostic kept eight extra rows on each side instead of
requesting a full viewport (minimum twelve). Both arms used the same
extracted archive, SHA-256
`493d3eacf69bebd0b3a5308ecd0be936cd522aecec76fd82f2130aed50029bf7`,
from `f4b408e0` plus a retained patch. A startup mark selected the
smaller window. On isolated WSLg with the original timer and early
status enabled, the measured window mounted 35 rather than 40 rows.
The same 25 commits intersected the viewport at the same positions.

Across four alternating blocks (eight cold restores per arm per size),
20k median graph/file callbacks changed from 1,020/1,192 to 1,030/1,183 ms;
100k from 1,052/1,245 to 1,014/1,191 ms. The third block included a
highlighted launch in each size, in opposite arms. These figures retain
both launches. At 100k, median activation to file actually increased
from 467 to 475 ms. Block directions varied. **No reliable startup
gain** or new qualification result.

Separately, on private Xvfb with 100k commits, two balanced blocks per
condition (four bursts per arm) measured trusted wheel input. Each
sampled frame checked for uncovered history by reading row rectangles.
None was observed. The ordinary bursts used 20 notches spaced 22 ms
apart; rapid bursts used 64 at 5 ms. The filtered case combined author
and hidden-ref filters on a smaller display; compare only within rows.

| Condition | Median first wheel to sampled movement (ms) | Median largest frame gap during burst (ms) |
|---|---:|---:|
| Plain | 47.5 → 38.5 | 41.5 → 37 |
| Filtered | 38.5 → 30 | 35 → 27.5 |
| Rapid, plain | 73.5 → 77 | 111.5 → 70.5 |

Reading fewer rectangles can itself favor the smaller window. A repeat
of the ordinary plain case without the extra geometry and offset probes
used four balanced blocks (eight bursts per arm). The standard metric
is the first frame after page growth, not first movement. It coincided
with sampled movement in the earlier plain trials. Its median now went
from 43 to 41 ms; median largest frame gap went from 42.5 to 44 ms,
improving in only two blocks. These are frame callbacks, not paint.
Keep the existing buffer: the small paging difference does not establish
smoother scrolling or justify reducing coverage during large jumps.

Evidence under `target/local-review/`: `wslg-continuous-buffer-zOZv4t/`,
`graph-steady-wheel-4JUgBo/`, `graph-steady-filtered-IfF0T3/`,
`graph-steady-fast-tkM4Ns/` and `graph-steady-light-M1F162/`.

#### Splitting renderer CPU at repository activation (#3)

Replay the original-timer controls in the two buffer trials above
separately (eight restores per size per archive). Align WebKit main
thread scheduler counters to navigation and take only pairs of samples
inside each phase, allowing for collection time and a 2 ms margin.
The sampled intervals exclude both edges; they are not whole-phase CPU
times. Median CPU as a fraction of covered time was 82–87% between
navigation and activation and approximately one core from activation
to graph DOM and from graph DOM to its callback. Counter granularity
can put short ratios slightly over 100%. In the slowest 100k control
on `7dbb942f…` (launch 7), activation to graph DOM took 443 ms with
379 ms CPU over 394 ms covered. This is not a native Git wait.

A separate diagnostic used extracted `51f2a657` archive `6b808803…`,
early status enabled, 1,000 dirty files, isolated WSLg 92:12 versus
live 40:12. The first control was rejected: a GTK heartbeat interrupted
a native-open log line. A new stage repeated the unchanged protocol:
two control/armed/armed/control blocks. All 16 restores verified the
anchored status trace. No timing samples were taken from the rejected run.

After GTK map, the owned watcher required at least 90 ms of renderer
CPU over at least 100 ms before attaching to the web-process main
thread. Four of eight armed restores triggered before native open was
ready (three 20k, one 100k). Of 16 stacks between activation and graph
DOM, four included `ContainerNode::insertBefore`, all at 20k. One of
these included `ChildChangeInvalidation::invalidateForHasAfterMutation`.
This does not identify a selector, an element, or the cause of the slow
100k restore. After graph DOM, 11 of 27 stacks before the callback
matched the style signature and six matched layout; signatures overlap.
No software filter was observed in those samples.

Local counter replay, rejected capture and accepted profiles under
`target/local-review/`: `wslg-phase-cpu-noJkQD/`,
`wslg-activation-stacks-chCLHI/` and `wslg-activation-stacks-Hzjqvb/`.

#### Does the expanded-reference selector delay row insertion? (#3)

Test only the graph rule that raises a row when its reference stack
expands. On the same extracted package and isolated display, two
alternating blocks used the original early-status timer without a
profiler (four restores per arm per size). Both arms assigned the
stylesheet rule through CSSOM before activation and before rows were
present. Controls kept both selectors. Treatment removed only
`.commit-row:has(.commit-ref-stack.pointer-expanded)`, retaining
`.commit-row:focus-within`.

All 16 restores verified the anchored reads and selector text. After
both timed callbacks, all 40 rows computed `z-index: auto`. Temporarily
adding `pointer-expanded` to an existing reference stack changed its
row to `12` in controls only; removing it restored `auto`. The 25
intersecting commit IDs and rectangles matched per size. No highlight
or dimming was observed at either callback.

| Commits | Median activation → graph DOM (ms) | Median launch → graph callback (ms) | Median launch → first file callback (ms) |
|---|---:|---:|---:|
| 20k | 130 → 126.5 | 876.9 → 853.1 | 1,018.4 → 997.9 |
| 100k | 127.5 → 128 | 882.5 → 885.1 | 1,017.5 → 1,024.6 |

File changes reversed direction between blocks at both sizes. This
does not support removing the rule or identify the selector in the
sampled stack. Keep reference expansion intact. This is diagnostic,
not rollout evidence. Receipts, computed values, traces and replay:
`target/local-review/wslg-expanded-row-n0EtQY/`.

#### Counting DOM insertions during workspace creation (#3)

Using the `6b808803…` archive above, two alternating blocks compared
unmodified insertion methods with forwarding wrappers on
`Node.insertBefore` and `Node.appendChild`. Four restores per arm per
size, original timer, early status on, isolated WSLg. The probe retained
node references and classified them **after** both timed callbacks by
their then-current ancestors. This counts calls, not distinct nodes,
and does not capture every DOM mutation.

Each of the eight instrumented restores recorded 7,393 calls between
repository activation and graph DOM. Of those, 4,377 inserted comments.
Overlapping that count, 4,003 belonged to icons, including 1,420 in the
worktree section. The summed time inside the forwarded calls averaged
about 11 ms per size, at coarse timer resolution. The counts do not
mean icons take half the time. Median activation to graph DOM changed
from 128 to 126 ms at 20k and 126 to 129 ms at 100k with the wrappers.
Do not treat instrumented timings as qualification. Local traces and
replay: `target/local-review/wslg-insertion-xkvGer/`.

#### Rendering the same icon primitives without per-shape views (#3)

An isolated build of `f4b408e0` plus a retained diagnostic patch compared
the normal Angular loop with cloning a cached SVG fragment per icon
name. Both used the same project geometry, outer SVG bindings and
Debian archive, SHA-256
`56f155bfa0f6319d7e27a3aedfa8c9aea59bef98eb0739ee2d585010f36dd92d`.
The shared package included the selector and lifecycle hooks in both
arms; it was not identical to production. No DOM method wrappers.

On isolated WSLg (92:12, live 40:12), run four alternating blocks, then
six fresh blocks starting in the opposite order. Original early-status
timer, no profiler. All 80 restores verified the anchored reads and
matched the 25 intersecting rows per size. After the callbacks, the
309 icons matched in SVG attributes, child geometry and order, computed
width, height, stroke and display. The SVGs had 2,952 non-element
children in controls and zero in treatments. This verifies the actual
rendering path, not pixel equality.

| Cohort | Commits | Median activation → graph DOM (ms) | Median graph callback (ms) | Median first file callback (ms) |
|---|---:|---:|---:|---:|
| Initial | 20k | 173.5 → 133 | 984 → 940.7 | 1,144 → 1,090.2 |
| Initial | 100k | 159 → 143 | 1,033.5 → 984.7 | 1,183.5 → 1,143.5 |
| Repeat | 20k | 145 → 134 | 926.4 → 933.7 | 1,071.3 → 1,089.9 |
| Repeat | 100k | 146 → 135 | 949.9 → 930.1 | 1,102 → 1,090.5 |

Activation to graph DOM fell in three of four initial and five of six
repeat blocks at each size. First file improved in only three of six
repeat blocks at each size. The shorter construction interval did not
reliably translate into earlier file delivery. Do not treat these
medians as a rollout result. Evidence: `target/local-review/wslg-icon-views-MPA8If/`
and `target/local-review/wslg-icons-repeat-J0Ca9V/`.

The interaction check used the same extracted package on private Xvfb
with a 100k history and 36 additional detached worktrees. A warm reload
pilot failed the treatment check (962 non-element SVG children instead
of zero). Exclude it. Two fresh series each used 16 cold launches in four
balanced blocks, reversing the starting arm for the repeat. Per launch,
three trusted clicks collapsed Worktrees and three reopened it. Every
reopen verified 74 icons, 296 primitives and the expected non-element
count. All launches also passed trusted wheel paging and row selection.

| Median of per-launch medians (ms) | Initial | Repeat |
|---|---:|---:|
| Expand click → observed aria-expanded change | 13.5 → 7.5 | 12 → 8 |
| Expand click → first subsequent frame callback | 24 → 17 | 20.5 → 16 |
| Collapse click → first subsequent frame callback | 5.5 → 4.5 | 5 → 5 |
| First wheel → first frame after paging | 53 → 45 | 44 → 44 |
| Peak frame gap during wheel burst | 53 → 56.5 | 54 → 54.5 |

The expansion callback improved in all eight blocks. This supports
reducing icon construction work, not claiming smoother scrolling.
Rejected pilot and cold results under `target/local-review/`:
`icons-worktrees-dFIoeZ/`, `icons-cold-click-8pJGVY/` and
`icons-click-repeat-xqfrDm/`.

#### Production icon rendering and cold qualification on da4bf09e (#3)

The production implementation uses the same fixed shape catalogue,
cloning only geometry into each independently bound SVG. No diagnostic
switch. Compared with extracted `b41fcd36` (Debian SHA-256
`bcdeb485a8e367be1c28438c665c2d5aa44ea7efdcec24d5d6f1c491fba5f3e8`),
the extracted `da4bf09e` archive (SHA-256
`17449804a95da1400457bc8d43bbd81fb0d86de552401d0e9d0d7e7c247fcc09`)
improved Worktrees expansion in all four balanced blocks. The same
private Xvfb protocol above used 16 cold launches without the startup
probe. Click to observed expansion changed from 10 to 8 ms; first
subsequent callback from 20.5 to 18.5 ms; second from 27 to 24.5 ms.
Collapse to first callback stayed at 5 ms. Median peak wheel gap
changed from 48.5 to 49 ms. Separate plain and filtered packaged wheel
checks passed. This is a modest interaction gain, not a scrolling fix.

The rollout comparison uses a **different baseline**, the original
`782de013…` archive, not `b41fcd36`. The unmodified `71667af7` harness
ran candidate-first balanced blocks, 30 cold restores per package per
size, 1,000 dirty files, WebKitGTK 2.52.6, 1920 × 1187 at 1.3× on
isolated WSLg (92:12, live 40:12). No profiling or overrides. Replay
matched the comparison, exit 3. Times are renderer callbacks, not paint.

| Commits | Graph p95 baseline → candidate | First file p95 baseline → candidate | First file limit / miss |
|---|---:|---:|---:|
| 20k | 1,322 → 1,296 ms (−1.95%, pass) | 1,642 → 1,548 ms (−5.75%, fail) | 1,231.5 / 316.0 ms |
| 100k | 1,429 → 1,341 ms (−6.17%, pass) | 1,759 → 1,614 ms (−8.25%, fail) | 1,319.1 / 294.5 ms |

Use unrounded values for gates. At the candidate file p95 launches
(29 at 20k, 21 at 100k), graph callbacks already exceeded the file
limits. At 100k the status command took 51.2 ms p95 and native-ready
to renderer delivery took 47.3 ms p95 (separate quantiles). Neither
the historical seconds-long wait nor a startup gain attributable to
icons alone is established. **Keep early status off.** Local evidence:
`target/local-review/icons-validation-UBLKnY/`, `icons-packaged-TxceeS/`
and `wslg-icons-qual-kB0BvB/` under the same parent.

#### Overlapping system info with workspace construction (#3)

In the original 71667af7 qualification, launch to activation at 100k was
757 ms median / 1,045 ms p95 on the candidate. Repository open accounted
for 34 / 53 ms from dispatch to continuation. No single pre-activation
interval, even removed entirely from each receipt with later work held
fixed, would have met the first-file limit. These are separate quantiles.

A diagnostic build from 71667af7 plus a retained patch dispatched the
same read-only system-info request either at service initialization or
during workspace module evaluation. Only the service consumed the reply.
Listener registration, both policy and inbox reads, restoration order
and guarded status scheduling were unchanged. Both arms used archive
`e79a8924ecda3d44d9f568fe4047ecc7ec289bfb8ab0bf4910c485ad0fe14c6a`
on isolated WSLg (242:12 versus live 40:44). Six balanced four-launch
blocks produced 12 cold restores per arm per size. All 48 verified one
dispatch and resolution mark and the checkout-bracketed status Trace2.

| Median ms, normal → early | 20k | 100k |
| --- | ---: | ---: |
| Service consumption start → system ready | 45.5 → 24 | 45 → 26 |
| Workspace import start → activation | 270 → 260.5 | 263 → 265.5 |
| Launch → activation | 675 → 721 | 693 → 714 |

At 100k the reply resolved before the service requested it in all 12
early restores. The service wait shortened in all six blocks but did not
vanish: even awaiting an already resolved promise requires a continuation.
Import to activation improved in five blocks at 100k and four at 20k.
The pooled activation medians did not improve. Two restores per size
observed highlighting at a later graph or file callback. This is not a
clean end-to-end win or a reason to start IPC as a module side effect.

The last block also exposed two distinct slow paths. In launch 23 (100k,
normal), graph DOM to frame was 796 ms. Status dispatched 644 ms after
that frame, within 2 ms of the independent zero-delay timer. Native status
took 90 ms and delivery 4 ms. In launch 24 (20k, early), the window already
took 996 ms to map. The first process sample 18 ms later recorded 758 ms
of native main-thread CPU since process start. Between activation and the
graph callback the WebKit main thread used about 1,533 ms CPU over a
1,555 ms sample interval, with about 4 ms of run-queue wait. These counters
do not identify the expensive code. The longest status delivery in the
cohort was 219 ms. Keep early status off; isolate the cost before map
separately from renderer CPU in future captures.

Activation replay: `target/local-review/wslg-activation-UwCIsv/`.
Archive, receipt, source patch, raw reports and CPU audit:
`target/local-review/wslg-info-wCPXqC/`.

#### Native CPU before window map (#3)

An extracted diagnostic archive from 71667af7 plus the retained native
clock patch (`160aa575e9a3d358c5194b721bfecb804f5616499e84a05a0ed481ebae84c6ea`)
recorded monotonic time and main-thread scheduler counters. An extended GTK
module stamped initialization, application-window realization and map.
The restored PID joined both clocks. All runs used isolated WSLg (239:12,
live 40:44), 1,000 dirty files, early status enabled, 1920 × 1187 at 1.3×.

In 12 unprofiled restores per size, median map time was 229 / 248 ms
(20k / 100k). GTK module initialization to entry into the app's setup
callback took 118 / 128 ms elapsed and 111 / 122 ms main-thread CPU.
Setup through return from the show request took 15 / 16 ms. Another
54 / 58 ms elapsed before realization, but only 16 / 17 ms main-thread
CPU. The previous 996 ms map did not recur.

A separate sampler verified executable, user and private session bus, then
attached perf only to the native main thread after 30 ms of CPU beyond
GTK module initialization. The first attempt waited for profiler cleanup
before returning to WebDriver and missed the graph frame; it was rejected.
With asynchronous cleanup, 16 restores produced 91 samples between module
initialization and setup. **68 contained Mesa EGL or Gallium; 31 contained
GDK GL context calls**, with overlapping categories. These are counts in
the sampled portion only, not fractions of total startup time.

Two independent unprofiled experiments varied one process environment
setting at a time. Each used four balanced blocks, eight restores per arm
per size, and checked the setting inside each GTK process. Medians in ms:

| Diagnostic setting | Commits | Module → setup CPU | Window map | Graph callback | First file callback |
| --- | ---: | ---: | ---: | ---: | ---: |
| `GDK_GL=disable` | 20k | 121 → 106 | 254 → 233 | 1,094 → 1,048 | 1,277 → 1,255 |
| Same | 100k | 130 → 100 | 265 → 227 | 1,072 → 1,019 | 1,267 → 1,200 |
| `WEBKIT_DISABLE_DMABUF_RENDERER=1` | 20k | 111 → 96 | 230 → 216 | 963 → 958 | 1,117 → 1,116 |
| Same | 100k | 120 → 106 | 242 → 232 | 987 → 969 | 1,159 → 1,144 |

Both settings reduced module-to-setup CPU in every block at both sizes.
Neither eliminated Mesa log messages. Neither consistently improved
end-to-end timing: at 100k the GDK arm's graph callback was later in two
blocks, and the WebKit arm's first-file callback was 149 ms later in one.
These diagnostics do not establish which graphics path was selected, test
subsequent interactions, or qualify rollout. Do not set either variable
in production based on these results. Keep early status off.

Local source patches, receipts, hashes, profiles and replays under
`target/local-review/`: `wslg-map-M2ZgMG/`, `wslg-map-samples-D0hUmt/`
(rejected), `wslg-map-async-iRcCGg/`, `wslg-map-gl-RZP0V2/` and
`wslg-map-dmabuf-sSxQHB/`.

#### Sampling before the first graph frame

The diagnostic on `057abf8a…` verified the restored app's PID,
executable and private bus at the GTK map. This let process counters
start before WebDriver had finished resolving its new session in
12 of 16 restores, up to 11 ms earlier in this cohort. Both arms
used the same watcher and GTK heartbeat. Only the profiling arm
could attach, after sustained renderer CPU; all six attachments
landed after native repository open. The 100k maximum graph
callback was 933 ms. The 40 stacks between graph DOM and its frame
showed layout, style, paint and JavaScript work, with no sampled
`CSSFilterRenderer::apply`. The tail did not recur, so this does
not identify the cause of the recurring package-level frame gap.

The final renderer probe also attempted to read Navigation Timing
and same-origin JavaScript/CSS resource entries. It returned no
matching resource entries, and the navigation response start was
zero. Do not treat those unexposed timings as zero-cost fetches.
In four separate launches with no profiler, the owned GTK module
instead observed WebKit's native resource-start and completion
signals for all 14 matched JavaScript/CSS assets in each restored
process. It did not capture the main HTML document. At 100k the main
script's native interval was 7–23 ms; the workspace import began
34–44 ms after the later of the main script and stylesheet
completion notifications. These are native notifications, not
proof that JavaScript was idle or an exact module-evaluation clock.
This pilot also did not reproduce a slow graph. The native asset
clock can now distinguish slow shell resources from later bootstrap
in a future recurrence. No app behavior changed.

Pinned archives, symbolized profiles, host counters and joined
asset receipts: `target/local-review/wslg-pre-session-graph-aCQqoR/`
and `target/local-review/wslg-native-resource-clock-GKfyHd/`.

#### Narrow checks for the graph DOM-to-frame gap

The longer measured gap does not by itself establish more rendering
work. On the history-fence qualification, the 100k candidate's graph
DOM was observed earlier in 12 of 15 balanced blocks (median block
difference −73 ms), and its graph frame callback was earlier in
11 blocks (−39 ms). The gap between the two observations grew by
37 ms at the median. These are separate block summaries, not
additive.

A separate same-package (`057abf8a…`) diagnostic varied only the
`backdrop-filter` on the visible working-directory inspector
header. In four style-verification launches, both the loading and
settled header went from computed `blur(8px)` to `none`; matching
dimensions, sticky position, background and shadow were unchanged.
The 16 interleaved timing launches did not read computed styles
until after the timed frames. At 100k, median graph DOM-to-frame was
**153 → 155 ms** and launch-to-graph was **940 → 955 ms**; both
metrics got worse in all four balanced blocks. This did not help
the measured path. Leave the styling unchanged.

A second diagnostic forwarded and timed only the repository tab
strip's original synchronous geometry getters. None ran between
repository activation and the graph frame in any of four launches
at either size. Six getter calls were seen outside that window per
restore; they were below clock resolution except for one 1 ms
observation. This does not support changing tab overflow logic for
the cold-frame gap. These were isolated diagnostics with early
status off, not qualification runs.

Exact archives, computed values, input receipts and phase replay:
`target/local-review/wslg-inspector-backdrop-ADEu4g/` and
`target/local-review/wslg-tab-layout-probe-Xai5U0/`.

#### Graph callback versus ordinary frame delivery

The same graph observer and a separate continuous animation-frame
callback ran together in 12 interleaved WSLg launches of `782de013…`
and `057abf8a…` (six per archive and size). In all 24 restores the
graph observer and the first ordinary callback after graph DOM
reported the **same animation-frame timestamp**. No earlier ordinary
frame callback was observed in the intervening 105–174 ms windows.
In both cohorts the WebKit web-process main thread accumulated
roughly one core's worth of CPU during the portions covered by
process samples. This does not support a graph-only callback delay or
an idle web-process wait in these runs; it does not identify which
work occupied the thread or when the compositor presented a frame.

Exact archives, callback timestamps and process counter replay:
`target/local-review/wslg-first-graph-frame-clock-zreUmq/`.

As a separate same-archive diagnostic (`057abf8a…`, early status
off), a CSSOM override applied only `visibility: hidden` to the graph
viewport. Four preflight launches verified the computed visibility
on the viewport and an actual commit row. Measured row dimensions,
scroll extent and mounted row counts matched the visible controls.
The 12 interleaved timing launches verified the override after the
callbacks and recorded a matching row before the graph callback,
without reading row geometry during the timed window.

At 100k, median graph DOM-to-frame went from **126 to 163 ms** with
the graph hidden, and launch-to-frame went from **978 to 1,008 ms**.
The phase got worse in two of three balanced blocks; it did not
consistently improve at 20k either. The interval can persist without
the graph rows being drawn. This does not isolate a cost within
layout or script, rule out other painted layers, or explain the
historical seconds-long stall. The diagnostic deliberately hides
the graph; it is not an optimization and no app styling changed.

Exact archive, style checks and timing replay:
`target/local-review/wslg-first-graph-visibility-KRoY0W/`.

#### Virtual display pixel calibration

For [#45](https://github.com/Git-Khronos/Git-Khronos/issues/45), an opt-in
diagnostic used the unmodified Debian archive from `a8baddcf` (SHA-256
`e7f6b09ed1cbdfaf4b96a5904f0032fd04465730a82cefeca62951cf472b4229`).
It ran on a private Xvfb on WSL2. The runner verified that the X11 listener
belonged to its own Xvfb process and had a different inode from the caller's
display. It did not capture the user's desktop.

WebKitGTK toggled two complementary black/white cells beside a cyan
identity marker every eighth callback. The observer read one 65×1 strip of
the Xvfb root framebuffer approximately every millisecond. Each visibility
interval starts at the start of the last old-color request and ends at the
receipt of the first new-color request. The [Xlib GetImage
reference](https://xorg.freedesktop.org/releases/current/doc/libX11/libX11/libX11.html)
describes the drawable readback; it does not supply a physical
presentation timestamp. Separate before/after round-trip samples align
renderer and host clocks; the analysis retains an explicit 1 ms renderer
timer allowance.

Six observed windows matched **72 of 72** transitions. Readback cost p95
was **0.155 ms** and the visibility bracket width was **1.25 ms p95**
(maximum **1.45 ms**), before clock alignment. The largest clock-offset
interval was **2.63 ms**. The median bounds relative to callback entry
were **−1.45 to +3.86 ms**; the negative lower bound reflects measurement
uncertainty, not visibility before the callback.

Six interleaved callback-only windows ran the same marker changes. Both
arms had **16 ms median / 17 ms p95** callback intervals, and none of the
six adjacent pairs showed a change in p95. The observer used at most **4.8%**
of one logical core. Xvfb spent 5–7 CPU ticks per observed window and zero
reported ticks per control window at 100 ticks per second. These are
finite-run overhead bounds for this marker workload; they do not prove
the observer is free or would have the same overhead on a real startup.

The exact archive, source/build receipts, diagnostic source hashes, and
raw clock/callback/pixel measurements are retained in
`target/local-review/virtual-frame-calibration-45-eKPCDC/`. Re-run with
`python3 tools/native_acceptance.py --suite virtual-frame-calibration --headless
--package "$archive" --expect-package-sha256 "$sha256" --output "$evidence"`.
This calibrates Xvfb-visible pixels only, not physical scanout or WSLg
presentation. The 100k restore tail and the early-status rollout gate
are unchanged.

#### CPU-triggered stacks in the first graph frame gap

Twelve interleaved WSLg launches used the same extracted `057abf8a…`
archive with early status off. Each arm used the owned GTK-map watcher,
process CPU counters and ordinary/graph frame callbacks. Only the profiling
arm could start perf, after native open was ready and at least 70 ms of
WebKit main-thread CPU accrued over at least 80 ms. The two frame callbacks
shared a frame timestamp in all 24 restores. In the 100k controls the
graph DOM-to-frame gap ranged from 124 to 312 ms.

The trigger attached in five 20k restores and three 100k restores. The
first sample arrived 48–139 ms after it fired, so these captures do not
cover the complete interval. Between graph DOM and its frame, 78 of 103
sampled stacks at 20k and 42 of 60 at 100k contained WebKit style work.
Font/text, layout, JavaScript and paint/compositing also appeared. These
stack categories overlap. None of the sampled in-gap stacks showed
`CSSFilterRenderer::apply` or the Skia color-matrix path. The longest
observed native status-ready to renderer continuation was 178 ms;
the historical seconds-long stall did not recur.

This identifies style resolution as a candidate for the recurring
graph-frame gap, not a particular selector, element or layer. Inspect
which part of the restored workspace is being restyled before testing any
scoped override. Profiled timings are not rollout evidence, and no
product code changed. Tracked separately from the
[changed-file tail](https://github.com/Git-Khronos/Git-Khronos/issues/3)
in [the frame-delivery investigation](https://github.com/Git-Khronos/Git-Khronos/issues/4).

Exact archive, source receipt, raw profiles, build IDs and clock replay:
`target/local-review/wslg-graph-gap-stacks-V1OL2P/`.

#### Skipping graph-row subtree rendering

The earlier `visibility:hidden` trial suppressed drawing without
isolating other rendering work. This same-archive (`057abf8a…`) trial
changed only `content-visibility` on the graph row container
(`.virtual-commit-rows`) from `visible` to `hidden`. In three valid
preflight launches WebKit reported the expected computed value, and
`checkVisibility()` on an actual commit row changed from true to false.
The outer box, commit-list viewport and scroll extent, and mounted row
counts matched at both observation points. A fourth preflight activated
a branch highlight and was rejected before the timing cohort; it is
retained for audit. The 12 interleaved timing launches verified the skip
after the measured callbacks and did not read styles or layout while
timing. No launch in that cohort had a branch highlight.

At 100k the graph DOM-to-frame median went from **181 to 155 ms** and
shortened in all three balanced blocks (−17, −25 and −39.5 ms).
The gap still reached **168 ms** with the whole row subtree skipped.
At 20k the median went from **159 to 141.5 ms**, but one of the three
blocks got worse. Native status-ready to renderer continuation stayed
below 4 ms in this cohort. These data implicate some rendering work in
the graph-row subtree in the recurring frame gap, but do not distinguish
style, layout and paint costs or identify the historical changed-file
stall. In the 20k timings, the pre-override window-map milestone also
favored the skip arm in every block, so do not ascribe the full
launch-to-frame difference to this override.

The override hides the graph rows and cannot ship. The next scoped test
should isolate overscan work without skipping visible rows or harming
scrolling and keyboard focus. No production styling changed, and this
was not rollout qualification.

Exact archive, source receipt, computed-style checks and timing replay:
`target/local-review/wslg-graph-content-skip-jOiyKm/`.

#### Narrowing the graph skip to the lane cells

A 12-launch diagnostic on exact archive `34ec8da3…` applied
`content-visibility:hidden` only to the commit rows' lane cells.
Four preflight launches verified the computed value, that the lane SVG
was skipped while a sibling data cell remained visible, and that cell,
row and viewport dimensions, scroll extent and mounted row counts
matched. The timing launches read styles only after the callbacks.
An earlier preflight with the default preference activated incidental
branch highlighting and was rejected; the valid cohort set the existing
highlight-related-commits preference off in **both** arms. No app
preference default changed.

At 100k the median graph DOM-to-frame gap went from **168 to 128 ms**,
with block medians changing by −41.5, −2 and −38 ms. Launch-to-graph and
first-file changes were mixed across blocks, and one block already
differed by 52 ms at window map. At 20k the gap shortened in two of
three blocks. Native status-ready to renderer continuation was below
75 ms in the 100k cohort; the seconds-long stall did not recur.
This narrows some recurring frame work to the lane-cell subtree but
does not identify whether SVG edges, author markers, or other
descendants dominate it. The override removes useful graph information,
so no production styling changed.

Exact archive, source receipt, computed styles and timing replay:
`target/local-review/wslg-lane-skip-no-highlight-r3aIDN/`.

The SVG-only follow-up used **private Xvfb**, not WSLg, so no windows
appeared on the working desktop. On exact archive `34ec8da3…`, it
changed only `display` on the lane SVG. In four preflight launches the
SVG became hidden while an author or stash marker and a sibling data
cell remained visible. Cell, row and container dimensions, scroll
extent, path counts and mounted row counts matched. The 12 interleaved
timing launches did not read styles within the measured interval.

At 100k graph DOM-to-frame medians were 142 → 137.5 ms, but the
three block changes were +1, −37 and +2 ms. Hiding the SVG alone
did not consistently shorten this interval under Xvfb. That does not
rule out a Wayland-specific cost or establish that a different lane
descendant is the bottleneck. No production styling changed.
Exact archive, computed styles and timing replay:
`target/local-review/xvfb-graph-svg-skip-vIbzKs/`.

#### Lane SVG versus commit markers on isolated WSLg (#4)

Three separate diagnostics used the same extracted package
`34ec8da3e80e8eef0f6d82e9f2464fd36635321d9a5dca04eb15f9255dc9af0b`
(source `d511618a`, empty patch), with early status and related-commit
highlighting off throughout. The owned WSL2 Wayland socket was
`242:12`, separate from the live `40:44`. Each launch restored 20k then
100k with 1,000 dirty files at 1920 × 1187 CSS px and 1.3×. Each cohort
had four computed-style preflights and 12 separate timing launches.
The only override was `display:none` on either the commit lane SVG or
the commit marker. In preflight the other element and sibling row data
remained visible, and the compared dimensions, scroll extent, path
counts and row counts matched (32 rows at first observation, 40 at the
final read). Timed runs read styles only after the callbacks.

Graph DOM to graph frame callback, **ms**. A is ordinary rendering,
B hides the indicated element. Block differences are B minus A medians
within each four-launch block, not differences of overall medians.

| Hidden element and order | 20k median A → B | 100k median A → B | 100k block differences |
| --- | ---: | ---: | ---: |
| Lane SVG, ABBA | 169 → 147 | 152 → 165.5 | +38.5, −25, +31.5 |
| Marker, ABBA | 183.5 → 180 | 187.5 → 153.5 | −44.5, −44.5, −41.5 |
| Marker, BAAB | 189.5 → 178 | 182 → 177.5 | −28, −31, +17.5 |

The 100k SVG arm already reached window map 20–32 ms earlier per
block, before the override could affect the graph. Do not credit its
earlier first-file callbacks to SVG removal. Marker suppression shortened
the graph interval in five of six 100k blocks, but the size did not
replicate in reverse order. First-file callbacks improved in only three
of those six blocks. The longest status-ready to renderer continuation
across the timing runs was under 4 ms. This did not reproduce the old
seconds-long stall. These diagnostics neither measure presentation nor
qualify the rollout. Keep both visible. To narrow the marker signal,
test a single property with initials, marker size, color and HEAD
distinction preserved, and reverse the order again.

Local archives, receipts, scripts, checksums and independent replays:
`target/local-review/wslg-svg-only-jOwDst/`,
`target/local-review/wslg-marker-only-3PwLU6/` and
`target/local-review/wslg-marker-only-reverse-mcuPaA/`.

#### Marker text shadow and trusted graph feedback (#4)

Two further same-archive diagnostics (`34ec8da3…`, source `d511618a`)
changed **only** the author marker's `text-shadow`. Both ran on the
owned WSLg socket `239:12`, separate from `40:44`, with the same fixtures,
viewport, scale and disabled highlight preference as the lane tests.
Each order used four preflights and 12 separate timing launches. Every
mounted author marker had the expected computed shadow (normal or
`none`); initials, text/background/border colors, box shadows including
the HEAD ring, size and visibility matched in preflight. There were
32 markers at first observation and 40 at the final read. Timing runs
did not read computed styles until after the measured callbacks.

| Order (A normal, B no shadow) | 20k gap median A → B | 100k gap median A → B | 100k block differences B − A |
| --- | ---: | ---: | ---: |
| ABBA | 168.5 → 163.5 ms | 171 → 173.5 ms | −6, +9, −0.5 ms |
| BAAB | 172.5 → 154 ms | 175.5 → 134.5 ms | −5.5, −3, −49.5 ms |

The 100k first-file callback was earlier in only two of six blocks.
Neither the large reverse-order median change nor the earlier whole-marker
result establishes a repeatable first-file improvement. Keep the shadow.
The maximum native-ready to renderer continuation was below 4 ms.

**Independent input check.** The unmodified extracted Debian archive
`b9ba8e8444ca8899f9b79b339943825589e9003fcc8201e658bd230a8fcefbce`
(`71667af7`) ran 12 cold launches on the same isolated WSLg display,
without profiling, CSS overrides or preference changes. Each restored
20k then 100k, 1,000 dirty files, 1920 × 1187 CSS px at 1.3×. After
the graph and first-file callbacks and exact count, the harness focused
HEAD and sent Arrow Down, or clicked the parent commit's subject.
Both paths required trusted input and selection of the exact native Git
`HEAD^` with `aria-pressed=true`. The checkout footprint was unchanged.

| Fixture | Keydown → selection callback | Click → selection callback |
| --- | ---: | ---: |
| 20k | 79 ms (67–170) | 92 ms (32–104) |
| 100k | 76 ms (68–95) | 91 ms (45–105) |

Each cell is the median and range of six observations from the event
timestamp to the first animation callback observing selection. Events
began 224–472 ms after the later startup callback, **not** during the
gap. This establishes usability at those points, not earliest readiness,
hardware input latency, compositor presentation or a p95 guarantee.
Two preliminary runs timed out using WebDriver element clicks. The
instrumented retry showed a trusted click on another row's SVG. Both
runs were excluded. The accepted pointer runs used the hit-tested
subject center scaled by the measured device pixel ratio and verified
trusted press, release and click on the intended subject.

**Attribution boundary.** Replaying the CPU-triggered captures on
`057abf8a…` reproduced 38 / 103 / 177 samples before / inside / after
the gap at 20k and 11 / 60 / 92 at 100k. WebKit style work was present
in 78/103 and 42/60 in-gap stacks, not a measure of exclusive CPU time.
Replaying the same-build row skip reproduced a shorter but still
substantial interval. Together these locate part of the recurring cost
in graph row rendering, not exclusively in lane edges or shadows.
They do not explain the historical post-status stall. No production
styling changed and none of these runs qualifies early status (#3).

Local archives, source identities, harness patches, receipts and audits:
`target/local-review/wslg-marker-shadow-gOinGl/{abba,baab}/` and
`target/local-review/wslg-first-actions-scaled-MHjcU9/`. Rejected clicks:
`target/local-review/wslg-first-actions-iVksS7/` and
`target/local-review/wslg-first-row-itSB5v/`.

#### Attempting to skip offscreen rows only

A separate preflight on `057abf8a…` set `content-visibility:auto`
on all commit rows. Before the first graph frame, the browser reported
the content of all 32 initially mounted rows as skipped, including 25
rows that intersected the viewport. The visible row content was no
longer reported as skipped in the later sample. This transient finding
does not measure a blank painted frame, but does not support using the
blanket override as an overscan-only optimization. No timing cohort ran
for that variant.

A fixture-only scope instead applied the override beginning with the
29th mounted row at scroll position zero. Four preflight launches verified
the intended computed values, unchanged row IDs, geometry, outer scroll
extent and viewport, and no skipped in-viewport content. WebKit reported
four offscreen rows skipped at the first observation and twelve later.
The first complete four-launch timing block did not help the 100k
graph DOM-to-frame gap (median block difference **+28.5 ms**). The
following block and a fresh block were stopped when branch highlight
state appeared, so there is no complete comparison. The fixed row
ordinal was diagnostic only; it is not safe for a recycled viewport.

A separate preflight put the same transparent pointer shield in both
arms to prevent incidental hover. One 100k restore reached graph DOM and
native status finished (~164 ms in the native interval), but the native
harness timed out before it could verify the first changed-file list.
That run had no process or stack recording and no final renderer
milestones for 100k, so it cannot distinguish renderer scheduling,
automation failure, or another cause. The shielded cohort is invalid;
do not include it in any latency estimate or ship the shield. The next
post-native recurrence should be captured without the override, using
the already-armed CPU and frame clocks.

Pinned archives, style receipts, partial timing and timeout logs:
`target/local-review/wslg-graph-overscan-auto-OxH15n/`,
`target/local-review/wslg-graph-offscreen-auto-Yi3QCa/`, and
`target/local-review/wslg-graph-offscreen-neutral-dk23sA/`.

#### Capturing post-status CPU without styling overrides

The same `057abf8a…` archive ran on the owned WSLg display in two
separate diagnostic cohorts: 12 cold launches with early status off
and eight with it opted in. Within each cohort, only alternating
balanced arms could start perf; both measured renderer CPU and GTK
liveness. The trigger required at least 170 ms of WebKit main-thread
CPU over at least 200 ms **after** native status was ready. The sampler
retains its own final snapshot independently of the WebDriver milestone
report, so a failed observation would not discard the CPU record.

All 40 restores completed. At 100k, status-ready to renderer continuation
was **2.2 ms median / 115 ms max** with early status off and **31 ms
median / 47 ms max** in the opt-in cohort. These sequential cohorts
are not a controlled flag comparison or a rollout run. In the slowest
100k restore, with early status off, the renderer used 100 ms of CPU in
the 101 ms covered by samples inside the delivery interval. Every perf
stack collected in either cohort arrived **after** the renderer had
already continued. Post-status CPU alone can trigger on subsequent work;
do not use those stacks to explain delivery.

The previous timeout and the historical seconds-long stall did not
recur. A future trigger should also consume a phase-completion signal
independent of WebDriver polling and use clock alignment to reject
stacks outside the actual wait. No app behavior changed.

Exact archive, source receipt, CPU samples and replay:
`target/local-review/wslg-post-native-cpu-ZIbnQO/` and
`target/local-review/wslg-post-native-optin-q3s4TN/`.

#### Seeing renderer continuation without polling WebDriver

The fixture-only GTK probe enabled the
[WebKit console output setting](https://www.webkitgtk.org/reference/webkit2gtk/stable/property.Settings.enable-write-console-messages-to-stdout.html)
on the mapped app's own WebView. An injected wrapper forwarded the real
performance marks unchanged and sent only a per-run token and the
existing dispatch and reply timestamps to the driver log. After
installation, delivery to the CPU sampler needed no WebDriver request.
The profiler requires a dispatch signal from that restore and refuses
to arm if the reply signal has already arrived.

The first working pass had a gap: if WebDriver identified the process
before the GTK-map watcher read its log, the CPU sampler could start
without a map timestamp. After allowing the sampler to recover a
late map for its already authenticated PID, all eight restores on
`057abf8a…` (four per size, early status off) reported setup before
dispatch plus both phase signals. The CPU sampler saw continuation
within **20 ms** of the renderer mark in those runs; both timestamps
matched the independent WebDriver milestone within 2 ms. This only
validates the channel under non-stalled conditions. No 100k status
delivery exceeded 3 ms in this pass and the profiler did not attach.

Exact archive, source receipt, preliminary passes, GTK probe and
aligned replay: `target/local-review/wslg-status-completion-getter-ZePXA7/`
and `target/local-review/wslg-status-completion-verified-cGrU7b/`.
Keep stack attribution bounded by the recorded phases and keep this
instrumentation out of rollout qualification.

#### Calibrating the post-status capture

A positive control on `057abf8a…` deliberately ran one bounded 850 ms
renderer task immediately after status dispatch. It did not change the
native request. A separate replay verified that native status finished
inside the injected task in all eight restores and the renderer
continued 696–763 ms after native readiness. The sampler became eligible
205–224 ms after native readiness. In the four perf-enabled restores it
captured 21–24 stacks inside the verified interval; the replay excluded
the stacks collected after continuation. In the other four restores
eligibility was recorded without starting perf. This proves capture of a
known, CPU-bound delay, not reproduction of the historical stall.

The next 12 launches used exact package `b6bd139c…` (source
`89909031…`) with no injected delay or style override, early status off,
and perf configured to stop once continuation was observed. All 24
restores reported the phase signals. At 100k the longest delivery
interval was 101 ms; the WebKit main thread was busy throughout the
76 ms covered by in-interval CPU samples. No restore was eligible to
attach. This diagnostic did not reproduce the seconds-long stall and
does not identify a production change to make.

Exact archives, self-checking hold replay, raw samples and field order:
`target/local-review/wslg-status-clock-control-Sz4ny2/` and
`target/local-review/wslg-status-clock-live-2jEK4o/`.

#### Feedback while a saved checkout opens

On the exact `b6bd139c…` archive, an isolated WSLg pilot observed
two ordinary restores and two with the saved repository-open reply
deliberately held per fixture size. The hold was 650–651 ms after the
native reply reached the diagnostic callback. At 100k the opening
placeholder was observed in the DOM 280–301 ms after window map.
The placeholder offered the repository launcher, but described the
target generically and had no live status region. After checkout
activation the working-directory control said “Loading changes…”
before it showed the confirmed 1,000-file count; it did not report
a false clean tree in any run.

The renderer now names the pending checkout in that existing placeholder
and provides a polite status update if restore moves to another saved
checkout. The focused launcher action keeps focus. This is a feedback
change, not a startup speedup: the observations are DOM milestones, not
physical paint, and the deliberately held restores are not timing
qualification. See [the restore feedback issue](https://github.com/Git-Khronos/Git-Khronos/issues/5).

Pinned archive, source receipt, held-reply replay and DOM results:
`target/local-review/wslg-restore-feedback-abtkHi/`.

The exact feedback build (`34ec8da3…`) also exposed the expected
checkout name and status region in all eight packaged WebKitGTK
restores, including four deliberately held replies. A separate
unheld, interleaved diagnostic (six launches per archive and size)
compared it with `b6bd139c…`, early status off. At 100k the median
window-map-to-placeholder DOM time was 337 → 341 ms. Graph callback
medians were 1,108 → 1,155 ms at 20k and 1,121 → 1,161 ms at 100k.
The graph callback was later in every balanced block at both sizes;
the first-file block medians were also later at 20k. These are small
diagnostic cohorts, not p95 qualification. The graph result warrants
attribution with a single-archive control before calling the feedback
change performance-neutral. It is not a startup improvement claim.

Exact archives, held checks and interleaved timing replay:
`target/local-review/wslg-restore-feedback-fixed-fRBf39/` and
`target/local-review/wslg-restore-feedback-interleaved-UCAsaG/`.

The same-archive follow-up (`2d495ca8…`, source `e106e2a9…` plus a
retained diagnostic patch) switched only between naming the checkout
and using the generic message. It kept the status region, background,
and restore scheduling in both arms. Four preflight launches verified
the exact copy and matching computed paragraph display/color/wrapping
and bounding boxes. The two 12-launch timing cohorts performed no
style reads in the timed interval. The second cohort reversed which
arm ran first and occupied the middle two slots in each balanced block.

At 100k the earlier graph slowdown was not reproduced: the named
arm's launch-to-graph callback was earlier in four of six blocks and
its window-map-to-graph callback was earlier in five of six. At 20k
launch-to-graph was later in five of six blocks, but the
window-map-to-graph difference was positive in all three blocks in
the first cohort and negative in all three in the reversed cohort.
Several differences were already present at window map, before the
label rendered. This does not isolate a consistent label cost or
support claiming a speedup or performance neutrality for the entire
feedback change. Keep the feedback and do not ship the diagnostic
switch. These are exploratory frame timings, not rollout qualification.

Exact archive, source patch, computed styles and reversed-order replay:
`target/local-review/wslg-feedback-label-isolation-C2KWXG/` and
`target/local-review/wslg-feedback-label-reversed-fevN01/`.

An independent private-Xvfb diagnostic captured the actual root-framebuffer
pixels of the named restore text on extracted package `942f5e73…`
(`1d3eac42`). It used 20k and 100k owned fixtures with 1,000 changed files,
one launch per size and condition: normal, held, held with keyboard input,
and a genuinely missing saved path. The probe aligned a PID-scoped GTK map
record with the same monotonic clock as the bounded X11 captures. Each
capture was matched byte for byte to a manually verified crop containing
both the heading and the target name.

| Normal restore | Window mapped from launch | Named text observed in framebuffer from launch / from map | First graph callback from launch | First file callback from launch |
| --- | ---: | ---: | ---: | ---: |
| 20k | 127 ms | 382 / 256 ms | 615 ms | 752 ms |
| 100k | 137 ms | 429 / 292 ms | 645 ms | 788 ms |

Across all eight launches the named text was sampled 248–297 ms
after map, with adjacent capture intervals of 27–29 ms. This observes
pixels on the private X server, not a physical display or WSLg compositor
presentation. The graph and file columns still report renderer frame
callbacks, not visible paint or interactive readiness. Trusted Tab and
Enter opened the launcher and focus was observed on its primary action
69–70 ms after Enter, before the held reply was released. That is a DOM
focus observation, not an input-to-paint measurement. Successful restores
showed loading before the exact file count, never a false clean state.

The missing-path cases returned to a usable launcher with no graph or
changed-file controls. They exposed a workspace warning icon and tooltip
and a polite status, but no visible explanation at rest. The new launcher
notice addresses this failure path without changing restore scheduling or
native requests. These baseline measurements are diagnostic, not a
performance comparison or rollout qualification. Exact archive, receipt,
probes, replay and sampled frames:
`target/local-review/cold-feedback-issue-5-TvVUqG/`.

The candidate (`67d86a928132256af8c679fb95ad867342851ae6f722636236d01fb88cfd1a0f`,
source `c9582576`) passed all eight corresponding extracted-WebKit
scenarios. On both actual missing-path failures, the new text was
visible on Welcome. The review button opened Repository overview on the
unavailable entry; Escape returned focus to the button. In each normal
run, a separate trusted Arrow Down after readiness selected the exact
next Git commit (41–42 ms to the selection callback). This confirms
the graph was usable at that point, not the earliest instant it could
handle input. The six packaged first-status checks and 22 renderer
startup checks passed. The candidate's archive, build receipt, focus
checks and failed-restore screenshots are in the `candidate/` subdirectory.

A separate unheld comparison reused the same probes on both archives.
For each size it ran ABBA then BAAB, four launches per archive at that
size, with early status off. Times are from the relaunch request:

| Fixture | Graph callback: baseline → candidate median (ranges) | First-file callback: baseline → candidate median (ranges) |
| --- | ---: | ---: |
| 20k | 671 → 634 ms (625–797 / 631–649) | 818 → 769 ms (761–939 / 763–802) |
| 100k | 712 → 779 ms (669–750 / 692–796) | 869 → 940 ms (812–914 / 871–1,014) |

At 100k the graph callback was later in both blocks (+65 and +36 ms);
the first-file callback was also later (+71 and +79 ms). Subtracting
window map did not change those directions. This small, instrumented
comparison does not attribute the delay or establish a WSLg regression.
See `normal-comparison.json` and `replay-normal-comparison.sh` in the same
evidence directory.

A fresh private-Xvfb replay used the exact same archives and observer but
removed framebuffer sampling. It ran 100k first, in four balanced blocks
(eight launches per archive), then 20k in two blocks (four per archive).
The prior 100k signal did **not** reproduce. Graph medians were 722 → 702 ms
(ranges 644–784 / 637–750); first-file medians were 866 → 849 ms
(772–940 / 764–898). After subtracting window map, medians were 562 →
558 ms for graph and 710 → 703 ms for files. In both launch and map
coordinates, the block differences crossed zero. At 20k, graph medians
were 693 → 674 ms and first-file medians 847 → 828 ms, also with
opposite directions in the two launch-relative blocks. The pixel sampler
was not the only difference between the two cohorts: the order and sample
counts changed. These diagnostics neither identify a cause for the initial
slowdown nor establish a speedup or clear the WSLg gate. Exact pinned
packages, phase review and replay:
`target/local-review/cold-feedback-no-pixels-xysRKC/`.

Separately, with permission to use the current WSLg display, an extracted
candidate with a private app profile and D-Bus exercised the unavailable-path
flow in an owned checkout. Trusted Enter opened the overview, Escape returned
focus, and retry after the directory returned loaded the exact checkout
without writes. An earlier WebDriver click did not open the overview on that
display; pointer delivery was not verified there. The Wayland keyboard
check was functional only, not a timing or presentation measurement.

#### Restore feedback: isolated WSLg regression check (#5)

The failure notice implemented in `c9582576` was the only application
change between the two tested revisions. Replaying the eight packaged
private-Xvfb scenarios on that build confirmed the named progress
pixels at **376–439 ms from launch** and **250–301 ms from GTK map**.
In normal 20k / 100k restores the first sampled matches were 403 / 439
ms from launch, 272 / 282 ms after map. Graph callbacks were at 657 / 743
ms and file callbacks at 804 / 887 ms from launch. In the held keyboard
cases, Enter to observed launcher focus was 70 ms at both sizes, before
the reply was released. The failed restores showed a visible polite
explanation and review action without graph or file controls. These
are framebuffer samples and DOM observations, not WSLg presentation
measurements. The separate [trusted selection checks](#marker-text-shadow-and-trusted-graph-feedback-4)
exercise keyboard and pointer input on a later packaged build.

The timing-only comparison on owned WSLg used those same two extracted
archives (`942f5e73…` and `67d86a92…`), not the historical early-status
baseline. It used the `71667af7` native harness, candidate first in
15 balanced four-launch blocks, 30 cold restores per archive per size,
1,000 dirty files, 1920 × 1187 CSS px at 1.3×, WebKitGTK 2.52.6, socket
`239:12` versus live `40:44`. No deliberate hold, failure, profiling,
input, pixel sampler or CSS override. Early status was **off in both**
so this compares the feedback change, not the feature rollout.
Independent replay checked all 60 launch receipts and both fixtures.

| Commits | Graph callback p95 before → after | First-file callback p95 before → after |
| --- | ---: | ---: |
| 20k | 1,272 → 1,320 ms (+3.7%) | 1,617 → 1,633 ms (+0.9%) |
| 100k | 1,485 → 1,424 ms (−4.1%) | 1,959 → 1,765 ms (−9.9%) |

Both graph comparisons stayed inside the 5% regression limit. At 20k
first-file p95 was **15 ms later** before rounding, while the candidate
had earlier first-file medians in 8/15 blocks. At 100k it was earlier in
11/15 blocks. The earlier sampled 100k slowdown did not repeat. This
does not establish performance neutrality or a general speedup. Keep
the failure feedback; neither this test nor the visible-state checks
replace the separate 25% first-file rollout requirement in #3.

Exact packages, source commits, receipts, runner, transfer checksum,
reports and independent nearest-rank replay:
`target/local-review/wslg-feedback-paired-JGiOlo/`.

#### Timing the native system-info command

Eight unprofiled cold launches per fixture size used a checksum-pinned
diagnostic archive (`2dcb3120…`, source `354f5468…` plus the retained probe
patch), with early status off and the owned WSLg socket `235:12` distinct
from the live socket `40:12`. Native wall-clock stamps were joined by app
PID to renderer dispatch and continuation marks. The command ran on the
native UI thread in all 16 restores. These are diagnostic observations, not
an archive comparison or a rollout qualification.

| Phase, median / maximum | 20,000 commits | 100,000 commits |
|---|---:|---:|
| Native Git detection | 2.0 / 3.5 ms | 1.6 / 1.9 ms |
| Native WSL interop availability | 8.1 / 12.3 ms | 8.2 / 9.5 ms |
| Entire native system-info command to ready stamp | 9.9 / 15.0 ms | 9.9 / 11.4 ms |
| Command ready to renderer continuation | 34.8 / 62.4 ms | 34.6 / 57.4 ms |
| Renderer dispatch to continuation | 45.5 / 80 ms | 45.5 / 71 ms |
| System-info continuation to inbox and policy ready | 46.5 / 82 ms | 47.5 / 53 ms |

Most of the observed system-info request elapsed after the command's
ready stamp. That interval includes trace output, reply handling and
renderer scheduling; it is not isolated transport time. Removing the
entire measured native interop check could not explain the historical
seconds-long wait. The next pre-restore attribution target is listener
registration followed by the two already-concurrent inbox and policy
reads. Measure them separately without moving subscription after the reads
or relaxing the native restore guard. No product code changed.

Exact archive, source patch, raw logs and replay:
`target/local-review/wslg-system-info-clock-2VZRMH/`.

#### Splitting the incoming-link startup wait

A separate unprofiled diagnostic (`4013beed…`, source `8849c188…`
plus the retained renderer-mark patch) recorded eight cold restores per
fixture size with early status off and the same isolated WSLg socket.
The marks add no new awaits or promise handlers: subscription remains
before both reads, and both reads remain concurrent.

| Renderer phase, median / maximum | 20,000 commits | 100,000 commits |
|---|---:|---:|
| System-info ready to controller ready | 1 / 1 ms | 1 / 1 ms |
| Controller ready to listener settled | 42 / 59 ms | 43.5 / 48 ms |
| Listener settled to both reads complete | 11.5 / 30 ms | 6 / 19 ms |
| System-info ready to both reads complete | 48.5 / 65 ms | 51.5 / 68 ms |

Both read requests were already in flight before either reply in all
16 restores. At 100k their individual medians were 4 ms (inbox) and
4.5 ms (policy). The listener wait accounts for most of this part of
startup; these renderer marks do not distinguish native registration
from reply handling or renderer scheduling. The whole phase was much
shorter than the latest 100k first-file gate miss. This evidence does not
justify changing subscription order, dropping an authoritative read, or
shipping a startup optimization. No product code changed.

Exact archive, source patch, raw logs and replay:
`target/local-review/wslg-incoming-clock-IhbM3W/`.

#### Moving the graph import across system-info readiness (#3)

In the earlier GTK title-bar diagnostic, the graph module finished 4–8 ms
after system info in 32 restores. To test whether the import competed
with startup IPC, move only its start from immediately after calling
workspace initialization to the system-info-ready mark. Keep controller
creation, listener registration, both native reads and the checkout
guards in their original order. This was an isolated experiment, not a
production change.

One extracted Debian build from `c65d7250` plus the diagnostic patch
(SHA-256 `50844ded773105d1b37a407f6ccae7cd3318c6f5534f3cb3932bee71e4fef1b2`)
ran four alternating ABBA/BAAB blocks, eight cold restores per arm at
each size, with early status on in both. All 32 verified the import order,
archive and executable hashes, checkout-bracketed status in Trace2 and
Wayland at 1920 × 1187, 1.3×, 1,000 dirty files. Owned WSLg socket
103:12 differed from live 40:12. Medians in ms, original → later:

| Commits | Import duration | Listener registration | Listener start through both reads | Graph callback | First file callback |
|---|---:|---:|---:|---:|---:|
| 20k | 53.5 → 40 | 41.5 → 33 | 47 → 46 | 1,087 → 992 | 1,241 → 1,148 |
| 100k | 51.5 → 40 | 45 → 33 | 54.5 → 53.5 | 1,016 → 1,051 | 1,195 → 1,263 |

The combined interval is calculated per restore. At 100k listener
registration shortened in every block, but the following reads took
longer in every block. The module still finished at least 33 ms before
activation. Graph and file callbacks each improved in two blocks and
regressed in two. The slowest 100k restore (later import, run 13) spent
468 ms from activation to graph DOM versus a pooled median of 153 ms.
Within that interval WebKit web-process main-thread CPU was 427 ms
over 430 ms of sampled time. This does not identify the work. Native
status delivery took less than 59 ms in all 32 restores; the historical
seconds-long wait did not recur.

Do not move the import or enable early status. These are frame callbacks,
not paint or rollout p95s. Local package, source patch, harness
`25a09200`, receipts, raw CPU traces and replays (`replay.sh`, `extra.py`,
`CPU.py`): `target/local-review/wslg-graph-import-Pn6yaq/`.

#### Before the first graph row: binding and Worktrees (#3)

Three separate diagnostics used the same extracted Debian package
(`954c7441`, SHA-256 `94edaba0fc431c356b6db9d721af41eb3ebb0e91da0e0f42944b477fb55f1c33`).
Each ran four alternating ABBA/BAAB blocks, eight cold restores per arm
per size, with 1,000 dirty files, early status on, original timer,
graph model marks and process CPU sampling. All 96 checked executable
identity, checkout-bracketed status in Trace2, GTK Wayland and both
1920 × 1187 frame viewports at 1.3×. Owned WSLg sockets were 103:12,
103:12 and 92:12 respectively; live was 40:12.

1. In the first diagnostic only the instrumented arm timed the existing
   `data-graph-row` and `data-commit-oid` attribute writes. All 16
   instrumented restores bound 32 different row elements in creation
   order before the first graph DOM observation. The initial replay
   expected 40, confusing this observation with the later viewport
   expansion. Correcting the count required no reruns or exclusions.
   At 100k, median activation to the first row marker was 82 ms, first
   to last commit binding 39 ms, and final binding to graph DOM 5.5 ms.
   Activation to graph DOM was 121 ms in controls and 128.5 ms with
   instrumentation. These spans are not exclusive function costs.
2. A separate arm timed HTML element creation, assigning each element
   to its closest matching region only **after** the frame callbacks.
   In all 16 instrumented restores 380 of the 865–866 elements recorded
   before the first graph-row host belonged to Worktrees. Counts are
   not durations. The slowest 20k control took 382 ms from activation
   to graph DOM: 152 ms before graph-model start, 3 ms in the model,
   76 ms until slot calculation, then 151 ms through DOM observation.
   The 468 ms 100k interval from the import trial did not recur.
3. Without either DOM wrapper, change only the saved Worktrees disclosure
   preference. After both callbacks, verify the saved and accessible
   expanded state, visible heading and computed section display. All
   expanded restores had 37 entries, collapsed had none. Both had
   40 distinct commit rows, list 1,303 × 1,042, scroll height 1,644,
   first row y=163.98 and 12 unstaged file rows at that later check.

Medians in ms for the third diagnostic only, expanded → collapsed:

| Commits | Model ready → slot calculation start | Activation → graph DOM | Graph callback | First file callback |
|---|---:|---:|---:|---:|
| 20k | 32 → 23 | 144 → 142.5 | 968 → 971 | 1,124 → 1,131 |
| 100k | 33.5 → 21.5 | 148 → 137 | 1,009 → 993 | 1,171 → 1,149 |

The interval between model and slots shortened in every block at both
sizes. First-file callbacks regressed in two 20k blocks and one 100k
block. This does not justify hiding worktrees by default or changing
the rollout flag. Frame callbacks are not compositor paint. The cause
of slower launches across multiple phases remains unresolved.

Local evidence under `target/local-review/`: `wslg-row-intervals-fabEDQ/`,
`wslg-area-intervals-GmPjpr/` and `wslg-worktrees-pref-lZdKWV/`. Each has
the package and receipt, source identity, harness `25a09200` and patch,
raw traces, checksums and `replay.sh`. Use `phases.py` in the first
directory and `areas.py` in the second for the secondary summaries.

#### Containing the commit list during restore (#3)

On extracted `08570ba4` (Debian SHA-256
`5e834873d254e10eb43ed79fb465fce36273bec065490b900cbbaec66f78fd1b`),
only change the commit list's CSS `contain` value from `none` to
`strict`. Both arms used early status, 1,000 dirty files and isolated
WSLg (103:12; live 40:12). Four alternating ABBA/BAAB blocks yielded
eight cold restores per arm and size, excluding the two-arm preflight.
Replay checked archive and executable hashes, anchored Trace2, visible
1920 × 1187 frame viewports at 1.3×, and probe installation before
activation. After both callbacks, the computed containment matched in
every case. Both arms had 40 distinct commits, 40 px rows, a 1,303 ×
1,042 list with 1,644 px scroll height, 37 worktrees and 12 unstaged rows.

| Commits | Launch → activation | Activation → graph DOM | Graph DOM → callback | Graph callback | First file callback |
|---|---:|---:|---:|---:|---:|
| 20k | 683 → 676 | 153 → 144 | 166 → 131 | 987 → 950 | 1,172 → 1,111 |
| 100k | 707 → 674 | 142 → 152 | 140 → 150 | 981 → 964 | 1,180 → 1,149 |

Medians in ms, rounded independently. The 100k strict arm reached
activation earlier in all four blocks, before the list existed. From
graph DOM to callback both elapsed time and sampled WebKit main-thread
CPU **increased** in three of those blocks; at 20k each increased in
two. Activation to first file split two blocks each way at both sizes.
Do not attribute the earlier overall medians to containment or ship it.
These are callbacks, not paint or rollout p95s. Replay `replay.sh` then
`python3 by-arm.py` in `target/local-review/wslg-graph-layout-hKanCv/`.

#### Workspace entry module preload (#3)

A separate experiment used the same archive, harness, fixture sizes
and isolated socket, without containment. Both arms created a detached
`modulepreload` link to the production workspace entry
`chunk-ge0ZgyhK.js`; only the treatment appended it. The startup shell
and dynamic import remained unchanged. This tests a hint at probe time,
**not** a parser-discovered preload in the initial HTML. After preflight
the first cohort started with control and the second with the hint.
Each had four alternating balanced blocks and eight restores per arm
per size. All 64 restores were retained. The probe arrived after import
start in three controls and two treatments. All 32 hints fired load
13–30 ms after import started. That event is not a network timestamp.
The loading status was still connected in its observed frame callback
in every treatment; the status had disconnected by that callback in three controls.

| First arm | Commits | Import start → ready | Launch → ready | Graph callback | First file callback |
|---|---:|---:|---:|---:|---:|
| Control | 20k | 65 → 64 | 458 → 446 | 884 → 866 | 1,040 → 1,019 |
| Control | 100k | 68 → 70 | 490 → 481 | 943 → 889 | 1,081 → 1,052 |
| Hint | 20k | 95 → 83 | 533 → 534 | 1,039 → 1,036 | 1,195 → 1,194 |
| Hint | 100k | 94 → 89 | 563 → 565 | 1,085 → 1,055 | 1,240 → 1,255 |

Medians in ms, control → hint. The first cohort's earlier file callbacks
in seven of eight size/block comparisons did not repeat: the second
split four each way. A shorter import interval need not mean an earlier
workspace. Do not add a preload or change the rollout flag. Local
evidence in `target/local-review/wslg-module-hint-ZKEM5a/` and
`target/local-review/wslg-hint-reverse-xFbbuK/`: run `bash replay.sh`
then `python3 timing.py`. These diagnostics are not rollout qualification.

#### What happens before the first CPU sample? (#3)

Rechecked package, executable and transfer identities for the two module
hint cohorts above. Compare only the two unchanged controls in each
four-launch block, ordering each pair by its first-file callback. Of eight
100k pairs, three differed by over 100 ms, all in the second cohort:

| Slower / faster launch | Extra time to file | Extra time to GTK map | Extra time to navigation |
|---|---:|---:|---:|
| 5 / 8 | 520 ms | 202 ms | 244 ms |
| 11 / 10 | 236 ms | 25 ms | 51 ms |
| 16 / 13 | 153 ms | 18 ms | 31 ms |

These are nested wall intervals, not additive. In 5 / 8 the first process
samples began 18 / 10 ms **after** map. The app main thread had accumulated
387 / 204 ms CPU by its first reading. The previous probe therefore cannot
locate much of that work. Compare the new GTK CPU readings on the next
diagnostic recurrence, separately from post-navigation WebKit profiling.
The large pre-navigation gap was not typical even among these pairs.
No new rollout measurement or evidence of a particular slow function.

Local replay: `target/local-review/cpu-controls-OZ7nVb/map.py`. A separate
private Xvfb smoke check on the same extracted archive observed one CPU
record matching the mapped PID with diagnostics on and none with them off.
It did not reproduce or measure WSLg performance.

#### How independent are the two fixture sizes? (#3)

Offline replay of three retained cold qualifications (360 restores) rechecked
transfer, Debian and extracted executable hashes, chronological order, Wayland
backend, and all 24 graph and first-file p95 values. Within each harness run
the 20k restore preceded a different app process restoring 100k. Median time
between navigation origins was 5.1–6.1 seconds across arms. The rows below
are Spearman rank correlations, not percentage improvements. Compute each
column separately per candidate, never pooling different packages.

| Candidate | 20k file vs 100k file | 20k launch → active vs 100k file | 20k native status vs 100k file | Within-block file differences |
|---|---:|---:|---:|---:|
| `71667af7` | 0.75 | 0.77 | 0.11 | 0.49 |
| `51f2a657` | 0.55 | 0.54 | 0.37 | 0.51 |
| `da4bf09e` | 0.73 | 0.70 | 0.49 | 0.28 |

The first three columns use all 30 ordered pairs per candidate. For the last,
subtract the earlier candidate from the later one in each four-run block,
separately per size, then correlate the 15 pairs of differences. Correlation
weakens most in the last cohort. Even shifting the 100k candidate by one
candidate run in either direction there gives 0.64 (29 pairs). The unchanged
baseline also shows cross-size file correlations of 0.83, 0.37 and 0.56.

Slow 100k callbacks often accompanied a slow **preceding** 20k launch,
including time before repository activation. This does not distinguish host
drift, shared startup costs or an order effect. For a diagnostic, balance
the default order against `--performance-largest-first` on the same package
and record both navigation origins.
Do not change qualification order, subtract drift, reject slow observations
or enable the experiment. No new benchmark or compositor measurement.
Local replay: `target/local-review/cross-size-3-Jq43gr/`, run
`python3 replay.py` then `python3 within.py`.

#### Separating fixture setup from restore (#3)

In the same 360 restores, measure the interval from the 20k first-file
callback to the **start** of the 100k launch. Reconstruct the latter
from the navigation epoch minus launch-to-navigation, using the GTK
clock alignment. This assumes no wall-clock step between launches.
The gap includes closing out 20k checks, preparing 100k history and
worktrees, seeding tabs and preparing the restart. It excludes the
measured 100k launch. Compare this gap with the 100k launch-to-file
time, using the rank method above.

| Candidate | Median gap | Rank correlation (30) | Within-block differences (15) |
|---|---:|---:|---:|
| `71667af7` | 4,679 ms | 0.73 | 0.21 |
| `51f2a657` | 3,924 ms | 0.57 | 0.79 |
| `da4bf09e` | 4,055 ms | 0.80 | 0.66 |

The corresponding baseline correlations are 0.85, 0.62 and 0.74.
A longer gap did not reliably mean a faster next launch. The previous
app can still be active while fixtures are built. Neither host load
nor the cost of the fixture itself can be isolated from this replay.

For the next diagnostic order comparison, combine `--startup-only`
and `--diagnose-startup-process-cpu`. Each milestone's `beforeRestore`
reports monotonic wall intervals for history, tip preparation, branches
and worktrees, dirty files including the initial footprint, tab seeding
and restart preparation. They do not cover the whole inter-test gap.
Compare history creation with the subsequent launch in both orders
before attributing the association to the previous fixture. Never
subtract these intervals from launch times or use them to exclude runs.

A private Xvfb smoke test on the same extracted `17449804…` archive
observed all six fields for both orders and neither record in the
unprofiled control. Creating the 100k history took 2,500 / 2,526 ms
(default / largest first), **outside** the launch measurement. These
are single checks, not WSLg performance estimates. No rollout change.
Local evidence: `target/local-review/observed-3-2XuE4Z/` (`replay.py`,
`gaps.py`, `check.sh`, extracted-package reports and harness patch).

### Deferred graph viewport measurement trial

The candidate delayed initial graph measurement until the first
`ResizeObserver` delivery and coalesced subsequent header synchronization.
Thirty-six Chromium scenarios passed. Four interleaved runs per archive in
private Xvfb (2496 × 1664, 1,000 dirty files) produced these medians:

| Commits | First graph frame: baseline → candidate | First changed-file frame: baseline → candidate |
|---|---:|---:|
| 20,000 | 1,279 → 1,255 ms | 1,791 → 1,617 ms |
| 100,000 | 1,383 → 1,381 ms | 1,723 → 1,685 ms |

The changed-file ranges overlapped; the 20,000-commit candidate maximum
was worse (2,670 vs 2,132 ms). The candidate was not retained. These
samples neither qualify WSLg nor establish the p95 gates of 25% faster
first-file display and at most 5% graph regression. The local receipts,
archives, patch and corrected comparison are under
`target/local-review/roadmap-graph-6J6BrO/`.

### Tall-display startup pagination trial

A live diagnostic build recorded which condition first deferred the initial
status request. Both repository fixtures recorded history loading. With a
40-commit initial page, a tall commit list could already scroll, but its
remaining distance at the top still satisfied the prefetch threshold. Native
pages add 160 commits to the history retained by later snapshots. Trace2 showed
the baseline going from a 41-entry log request to 361 (including lookahead)
without user scrolling. The trial fills genuinely underfull windows, but in
a scrollable window waits for a positive scroll offset before prefetching.

Ten interleaved WSLg runs per version, medians from launch request:

| Commits | First graph frame: baseline → candidate | First changed-file frame: baseline → candidate |
| ---: | ---: | ---: |
| 20,000 | 1,693 → 1,874 ms | 3,427 → 3,012 ms |
| 100,000 | 1,767 → 1,755 ms | 2,960 → 2,421 ms |

All candidate refreshes stayed at the 41-entry limit; all baselines reached 361.
A contended first block was excluded for both packages. A candidate attempt
timed out obtaining a Wayland screenshot *after* collecting its timings;
including those timings gives candidate file medians of 3,679/2,435 ms. Do not
interpret the 20k file result as robust to outliers or claim a graph speedup.
Live startup-only runs now omit that unrelated screenshot. The separate
candidate-first confirmation was stopped to avoid interrupting the user's
single display, not treated as a complete balanced cohort. The production
candidate passed the focused pagination, status-dispatch and packaged
first-status checks. Receipts, exact packages and exclusions:
`target/local-review/wslg-status-dec10/`.

For routine diagnostics while someone is working, use **`--headless`**;
set `--headless-display-size 2496x1664` to exercise a tall viewport. This uses
a private virtual display rather than showing windows on their desktop. Do not
pool these timings with live Wayland measurements, and arrange a separate
uninterrupted session before repeating a foreground comparison.

## Graph ancestry hover

The graph now dims unrelated branch labels and lanes using their existing
opacity instead of also applying a saturation filter to each group. This
keeps lane colors, ancestry highlight state, and the selected-row exception.
The [stimulated WSLg comparison](#painted-layer-attribution-follow-up)
identified both filters as costly during graph highlighting. It did not
identify the cause of the historical no-input startup tail.

Four focused scenarios passed in each of Chromium and WebKit. A separate
trusted pointer move on a restored 100,000-commit fixture verified the
packaged WebKitGTK behavior on private Xvfb: graph paths remained visible,
dimmed groups had the expected opacity and no filters, and moving away
cleared the highlight. The exact extracted Debian archive
(`0d0ac593…`), source patch, and results are in
`target/local-review/graph-hover-paint-HEDzwK/`. This is a behavioral
check, not a new WSLg speed measurement or startup qualification.

## Rapid wheel scrolling in a large history

The extracted Debian archive from `890ce2ed` (`0d0ac593…`) ran in
packaged WebKitGTK on private Xvfb. The 100,000-commit fixture used the
normal native cursor with the early-status experiment off. A separate
trusted wheel check grew the loaded graph and selected a commit outside
the first 40 using a trusted click. The timed bursts stayed within
already loaded history: 20 XTEST wheel notches at 22 ms spacing, all
trusted, with 2,500 CSS pixels of travel per burst. Both hit targets were
in the same scroller: a commit row and the list edge outside the rows.
The positions were interleaved and the order reversed on the second
app launch.

| Owned-profile setting | Pointer | Bursts | Median of worst frame gaps (range) |
| --- | --- | ---: | ---: |
| Highlight related commits on | Over a row | 8 | 66 ms (37–75) |
| Highlight related commits on | At the list edge | 8 | 36 ms (29–44) |
| Highlight related commits off | Over a row | 8 | 36 ms (31–42) |
| Highlight related commits off | At the list edge | 8 | 33 ms (31–51) |

These are renderer frame-callback gaps, not compositor paint. The main
renderer thread used a median 98% of one core over the rows with
highlighting on and 94% at the edge. In a separate sampled run the
row-hit stacks showed more style/DOM and layout work; paint/raster work
was common in both positions. Only one sampled stack showed the
software CSS-filter path from the previous hover investigation. A
separate diagnostic recorded at most 1 ms total for the instrumented
geometry getters in any burst; this does not exclude other layout work.

Turning off the existing highlight setting implicates the highlight
path as a contributor; it does not identify a single expensive style
or calculation. Same-archive CSSOM trials with verified computed
values did not help reliably: disabling row transitions produced
row-hit median peaks of 44 → 46 ms, and suppressing dimmed-row opacity
produced 44 → 66 ms (eight row-hit bursts per arm in each trial).
The timing cohorts were not mixed with the profiled runs. No production
styling, scroll handling, or pagination changed.

The exact package, receipts, input traces, and CPU profiles are in
`target/local-review/graph-wheel-QqD7Xv/`.

A follow-up prototype suspended pointer-driven ancestry visuals during
active scrolling, then restored them for the row under the pointer.
It retained the logical hover commit and explicit reference highlighting.
Fourteen Chromium/WebKit behavior checks and a separate trusted-wheel
pause/resume check on the extracted Debian candidate passed. The
interleaved timing comparison did not:

| Private Xvfb pointer position | Baseline median peak (range) | Candidate median peak (range) |
| --- | ---: | ---: |
| Over a commit row | 48 ms (36–68) | 142 ms (112–269) |
| At the list edge | 32 ms (29–56) | 38 ms (34–54) |

Eight bursts per package per position, with identical trusted input and
2,500 CSS pixels of travel. Although the candidate registered fewer
separate gaps above 33 ms over rows, it had larger individual stalls in
every row-over burst. The prototype was reverted; the production graph
still holds pointer ancestry steady in motion. Those measurements do not
isolate the cause of the candidate's new stalls. Exact packages, source
patch and receipts are in `target/local-review/graph-scroll-hover-pause-n6SQMJ/`.

The deferred-LFS package (`dd5dc4bd…`) repeated the original trusted
wheel diagnostic on private Xvfb, with the early-status experiment off,
the same 100k fixture and viewport, and 2,500 CSS pixels of travel per
burst within already loaded history. Both package roles used the same
binary and interleaved settings in on/off/off/on order. The harness
also verified trusted pagination and selecting a commit beyond the
initial page. These are warm-interaction diagnostics, not WSLg startup
measurements.

| Highlight related commits | Median worst callback gap over rows (range) | At the list edge (range) |
|---|---:|---:|
| On (8 bursts per position) | 62 ms (37–69) | 42 ms (39–53) |
| Off (8 bursts per position) | 54 ms (34–66) | 43 ms (36–54) |

The row-hit cost persists with ancestry highlighting off. This is
reason to profile row recycling and pointer hit/hover work separately,
not to change the highlight setting or remove visual cues. Exact
package/source digests, trusted input receipts and individual gaps:
`target/local-review/graph-wheel-current-46RLyb/`.

A further diagnostic kept ancestry highlighting off and varied only
the hover-only saturation of the author marker on unselected rows.
On the same archive the computed filter changed from `saturate(1.08)`
to `none`; nonhovered unselected markers stayed unfiltered and
visible selected markers retained their filter. The median worst
callback gaps were 52 → 44 ms over rows and 52 → 40 ms at the edge,
with eight bursts per arm per position. The row median improved in
one adjacent block and not in the other, and the negative control
at the edge moved at least as much. This does not isolate a
row-hover-filter benefit. No production styling changed.
Computed styles and trusted-input timing receipts:
`target/local-review/graph-wheel-hover-filter-3C54UA/`.

A separate probe kept ancestry highlighting off and observed recycled
row identity, scoped mutation batches, pointer events and focus
during 16 additional trusted bursts. Row hit and edge bursts both
had medians of 42 observed same-host commit rebinds, 145 row-class
mutations, and 18 row additions. The median pointer event count was
four over rows and zero at the edge; neither changed focus. These
are bounded observer-delivery counts, not DOM-write timings or a
measure of layout/paint cost. The excess row-hit cost is not
explained by more observed row recycling. Next compare hit targets
within the same row and align engine samples, without removing
the app's pointer or keyboard affordances.

Probe, input traces and observer evidence:
`target/local-review/graph-wheel-row-churn-leuOs8/`.

The same package also compared three horizontal hit bands at one
vertical coordinate: graph SVG cell, commit-message column, and
the list edge. With highlighting off, eight trusted bursts per
band produced median worst callback gaps of 40 ms (37–57), 44.5 ms
(33–55), and 36.5 ms (31–59), respectively. Every graph and edge
event stayed in its intended hit band. The message-column bursts
alternated between the text element (9–10 events per burst) and
the row body, because the message element is shorter than its row.

Separate WebKitGTK profiles, aligned to the trusted input window,
showed paint/raster signatures in 158/238 readable graph stacks,
147/232 message stacks, and 135/208 edge stacks. Software filter
application appeared once over each row band and not at the edge.
Those are inclusive stack counts, not apportioned CPU time. The
profiles show substantial paint work common to all positions;
they do not isolate a particular painted element or explain the
entire row-hit gap. No production styling or hit testing changed.

Unprofiled timings, exact hit targets, raw profiles, matched build
IDs and phase-aligned review: `target/local-review/graph-wheel-bands-0Y0smK/`.

The shared paint path motivated a same-package trial of only the
recycled rows' `will-change: transform` hint. The diagnostic override
changed computed `will-change` to `auto`, without removing row
positioning or transform declarations. Both arms used highlighting
off. Across eight trusted bursts per position and arm, the median
worst callback gap over rows moved from 52 to 46 ms, and the edge
median moved from 50 to 44 ms. The two adjacent row comparisons
both improved (50.5 → 47 ms and 53 → 43.5 ms); edge medians improved
in one comparison and tied in the other. This is a lead about shared
rendering cost, not evidence that the hint explains the row-hit
penalty. Repeat with highlighting on and verify graph continuity,
focus and visibility before deciding whether to change the hint.
No production styling changed.

Computed style evidence and trusted bursts:
`target/local-review/graph-wheel-layer-hint-upEhg7/`.

The repeat kept ancestry highlighting on and used two interleaved
four-launch blocks, with 16 bursts per position and arm on the same
archive. The pooled median worst gap was 56 → 54 ms over rows and
46 → 42 ms at the edge. The row median improved in only two of four
adjacent comparisons (71.5 → 59, 66 → 59, 44.5 → 47.5, and
47 → 49 ms). The number of gaps over 33 ms per row burst still had
a median of eight. This does not confirm a repeatable improvement
with highlighting on. Keep the existing layer hint and leave the
wheel path unchanged until a stronger result. Evidence:
`target/local-review/graph-wheel-layer-hint-on-fIAPnf/`.

The follow-up on the same package and fixture hid only SVG graph
edges with a diagnostic CSS override. Ancestry highlighting stayed
on. Computed styles verified that edge SVGs and paths were hidden,
graph nodes remained visible, and the graph cell and edge SVG boxes
remained present. Eight bursts per position and arm moved median
worst gaps from 90 to 56 ms over rows and 48 to 36 ms at the edge,
with improvement in both adjacent comparisons for each position.
This implicates a shared SVG rendering cost, not the entire
row-hit difference. Removing graph edges is not a product change:
test rendering isolation or another approach that preserves the
paths, lane continuity, and accessibility. No production styling
changed. Exact computed styles and trusted input receipts:
`target/local-review/graph-wheel-svg-paint-K5hFhz/`.

Adding only an opacity compositing hint to those SVGs did not help.
Computed `will-change` changed from `auto` to `opacity`, with SVGs,
paths and nodes still visible and SVG opacity unchanged. In a separate
eight-burst-per-position comparison with highlighting on, the
median worst gap moved from 66 to 76 ms over rows and 54 to 55 ms
at the edge. Both adjacent row comparisons got worse. The property
check does not prove which layers WebKit allocated. This hint was
not retained. Evidence:
`target/local-review/graph-wheel-svg-compositing-xH9un9/`.

Replacing highlighted edge filters with direct brighter stroke
colors also did not help. An interleaved diagnostic verified the
highlighted paths stayed visible and the replacement stroke channels
matched the intended 1.2× brighten operation to within one 8-bit
channel value. This fixture sampled paths, not merge arrowheads or
caps. Median worst gaps moved from 71 to 100 ms over rows and
61 to 77 ms at the edge; both adjacent row comparisons got worse.
Keep the existing highlight treatment. Evidence:
`target/local-review/graph-wheel-svg-lane-color-VxmZLm/`.

The geometry probe found that all 54 edges rendered at the sampled
wheel position in the linear 100k fixture were the same direct
vertical path, `M 16 0 V 40`. A separate extracted prototype
(`graph-wheel-svg-line-BZ0TMW`) replaced only eligible full-height
paths with SVG line primitives. Shape endpoints, length and
computed stroke styling matched for 91 comparisons at the same
commit and highlight state. The original styles and complex
path routes stayed in place. Eight bursts per position and arm
with highlighting on yielded 62 → 72 ms over rows and
47 → 51 ms at the edge; both adjacent row comparisons got worse.
The prototype was discarded. This linear fixture does not test
merge arrowheads or their continuity; no product geometry changed.

Exact prototype package/source receipts, geometry snapshots, and
trusted input comparisons: `target/local-review/graph-wheel-svg-line-BZ0TMW/`.

### Rapid wheel scrolling across pages with author and ref filters

```sh
python3 tools/native_acceptance.py --suite graph-filter-wheel --headless \
  --headless-display-size=1680x960 --graph-wheel-size 100000 --graph-wheel-mode both \
  --package "$PACKAGE" --expect-package-sha256 "$PACKAGE_SHA256" \
  --output target/local-review/graph-filter-wheel
```

The fixture has 20,000 or 100,000 distinct commits including a six-commit
unmerged branch. Its tip uses the selected author: the author filter alone
keeps it, and hiding its only reachable ref removes it. Each fresh launch
uses the real controls and starts with a scrollable initial page at offset
zero. Twenty trusted XTEST notches at 22 ms spacing run over commit rows.
The driver does not poll the DOM during delivery. The probe records renderer
callback timestamps and the virtual container's mounted-child count. A
pass-through callback observer records history reply registration and
delivery without delaying either, and a style observer records filtered
extent growth. Registration is a proxy for dispatch, not native execution
time. Git independently validates page membership, author, subject and
ref topology. The run selects a newly paged commit, checks the inspector
OID, and checks the readable branch label before and after paging, without
clearing the filters or changing the checkout.

The current harness reports the count, median and peak of animation-frame
callback gaps overlapping the interval from first to last wheel event.
The median describes a typical interval; check the peak separately for
stalls. These callbacks are not a measurement of compositor presentation.

Ten serial, rotating launches per size/filter state used an extracted
archive from clean source `4f8e4c18` (SHA-256
`00a333b4bfef3b220709569ac56a7e9440c64b0ee0e5d9183d2bc1617805f44a`).
This was WebKitGTK 2.52.6 on WSL2/private Xvfb with a 1,428 × 816 CSS
viewport, no graphics override, and early status off. Each burst delivered
20 trusted row-hit notches, traveled 1,740 CSS pixels, and loaded two real
pages. The first page reply arrived before the last wheel event in all
40 launches. The peak mounted count was 51 in every run.

| History | Filters | Largest wheel-window gap, median (range), ms | Largest first-page window gap, median (range), ms | First wheel to grown-frame median (range), ms |
| ---: | --- | ---: | ---: | ---: |
| 20k | None | 26 (21–34) | 24.5 (21–34) | 117.5 (97–134) |
| 20k | Author + hidden ref | 33.5 (32–37) | 33.5 (32–37) | 38 (34–43) |
| 100k | None | 30 (22–36) | 30 (22–36) | 123.5 (102–132) |
| 100k | Author + hidden ref | 34 (32–39) | 34 (32–39) | 37.5 (35–45) |

The two timing windows overlap; their maxima are not additive. The combined
filter case saw a larger median worst gap, but started with 26 matching
rows instead of 40 and crossed the paging threshold earlier. These results
do not isolate filter CPU cost, establish a p95, or show an optimization.
They are renderer frame callbacks, not compositor paint or WSLg startup
qualification. Raw traces, fixture/harness digests, receipt and summary:
`target/local-review/graph-filter-wheel-26-CiTni7/`. The preserved archive is
in `target/local-review/batch-clone-24-bMrIPF/`.


### Keyboard feedback and page growth (2026-12-16)

Compared the 8 px scrollbar build (b08d6871) with row-boundary slicing,
post-render paging and scoped arrow-key rendering. Private Xvfb/WebKitGTK,
ten fresh processes per build per workload. The first three runs were
grouped by build; subsequent runs alternated order. Numbers are medians
of per-process results, not paint times or a p95.

| Observation | Before | After |
|---|---:|---:|
| Arrow key to selected row at frame callback | 52.8 ms | 5.0 ms |
| Arrow key to matching file at frame callback | 66.8 ms | 68.3 ms |
| Filtered wheel burst: history requests | 2 | 1 |
| Median gap between wheel frame callbacks | 20.5 ms | 20 ms |
| Maximum gap per burst (median across launches) | 39 ms | 36 ms |
| First wheel to frame with larger history extent | 41 ms | 38 ms |

The local selection probe used 3,000 commits plus 14 distinct single-file
commits. It sent eleven trusted Down then eleven Up events, excluded the
first two and checked both the selected OID and the new file's exact name.
The earlier feedback did not speed up the inspector. The wheel suite above
used 20,000 commits, both filters and the default private display. All
launches peaked at 57 rows. The worst individual gap rose from 42 to 57 ms;
the reduction in redundant paging does not establish smooth 60 FPS.

Local evidence: `test-results/graph-cycle-b08d6871/` (probes, raw reports,
source delta, checksums and package receipts). The separate cold-start
diagnostic measured process-to-first-graph-frame at 656 and 673 ms for
20k and 100k commits, respectively. Neither met the 500 ms target.

## First visit to a saved workspace

The same extracted package (`dd5dc4bd…`) ran eight fresh processes in
the owned WSLg session, interleaved as ABBA ABBA, with early status
off. After the source workspace's authoritative recaps were visible,
a trusted keyboard action opened a saved workspace whose 100k
checkout had not yet been registered. The renderer probe required
that workspace's path and its exact HEAD row in the same frame.
Each run also returned to the same destination from the workspace
cache. Native logs confirmed one open for the first visit and none
inside the cached return.

The diagnostic varied only the PATH inherited by the destination
checkout's exact `git lfs version` invocation. Every measured native
worker included one verified interception. The median worker fell
from **100 to 45 ms** when drive-mount entries were removed, but the
trusted input to destination HEAD callback changed from **329 to
337 ms**. Native open-ready to HEAD callback was **218 vs 284 ms**
(separate medians, not additive). One restricted worker also took
141 ms, longer than any of the four controls. This does not confirm
a visible warm-switch speedup. Do not extend saved-startup LFS
deferral or ship a PATH override on this evidence. The larger
post-open interval is the next target for clock-aligned profiling.

Exact package/source digests, trusted inputs, native clocks, fixture
wrapper audit and rejected preflights:
`target/local-review/wslg-warm-workspace-lfs-G6nFMF/`.

#### Welcome launcher software blur

The first uncached switch briefly mounts Welcome while the source
workspace is no longer active. A scoped observer of the destination's
exact `open_repository` response split native command-ready, HTTP
headers, parsed JSON, exact HEAD DOM insertion and its frame callback.
The first response carried 40 commit summaries; the graph model took
about 1 ms. In two separate profiled launches, command-ready to
headers took 131 and 135 ms; the WebKit web-process main thread used
about 100 ms of CPU within each sampled interval. Gaussian-blur code
was present in 20 of the 23 time-aligned stacks. These stacks do not
identify individual DOM nodes by themselves.

An unprofiled, interleaved eight-launch comparison on the **same**
extracted archive (`dd5dc4bd…`) changed only the computed filter on
`.ambient-one` and `.ambient-two` inside the transient launcher. Both
decorations still mounted with the same dimensions, display and
opacity; the runtime probe verified `blur(100px)` versus `none`.
Native command-ready to headers fell from **177 to 4 ms** median,
and trusted input to the destination HEAD frame callback fell from
**400 to 255 ms** median. Cached return was nearly unchanged
(119 versus 117 ms). This isolates a **warm-switch** bottleneck, not
the cold-restore color-matrix stall or graph scrolling. Early status
was off; these are diagnostics, not rollout qualification.

The replacement draws both glows as static radial backgrounds, without
the two filtered elements or any change to repository activation. In
unmodified packaged WebKitGTK, both themes kept the same viewport,
scroll extents, launcher and primary-button bounds and focus behavior
at the two tested display sizes. The mean RGB screenshot difference
was below 0.2 per channel on an 8-bit scale in all four comparisons.
The WebKit launcher tests and the extracted-package first-status
acceptance (including an external HEAD change during the read) passed.

A separate unprofiled, interleaved comparison of the extracted
replacement (`38c4990b…`) against the earlier package (`dd5dc4bd…`)
reproduced the warm gain across four launches per archive: median
trusted input to the destination HEAD frame callback **380 → 256 ms**
(−33%; ranges 353–614 and 235–295 ms). Open-ready to headers was
**150 → 34 ms**. The packages also differ outside the launcher;
the same-package filter comparison above, not this package-level
number alone, links the delay to the two decorations.

Clock-aligned profiles and same-package CSS treatment:
`target/local-review/wslg-warm-renderer-phases-TEoSJn/` and
`target/local-review/wslg-warm-launcher-paint-vV4MKL/`. Packaged
comparison, native visual checks, checksums and source:
`target/local-review/wslg-welcome-gradient-package-fXsKuD/`.

#### Switching while a history page is outstanding

On the same extracted gradient package (`38c4990b…`), a trusted End
key started a real native history-page request for the active workspace.
The diagnostic held delivery of that one decoded response, without
changing it, until a trusted keyboard switch to a different, uncached
100k checkout. It varied only whether to release the response on the
next timer turn or after a requested 750 ms hold. Early status was off.

In four interleaved WSLg launches, destination open dispatch came
**1–2 ms after release in every run**. Input-to-destination HEAD frame
callbacks were 223 and 234 ms in the immediate-release controls, and
934 and 943 ms in the delayed arm. This establishes that an unrelated
renderer page response can gate a destination open, even after its
real native page is ready. It does not show how often users hit that
overlap: all four native page request-to-decoded-response times were
35–112 ms, and the diagnostic deliberately held them past that.

Do not remove the wait globally. Native resolves aliases to a shared
checkout session, and resetting a shared cursor before its outstanding
page settles can lose history. A candidate would need to distinguish
unrelated sessions using native identity, preserve same-session
ordering, and prevent a late source-page error from surfacing in the
destination. No production behavior changed.

Exact archives, trusted input receipts and clock replay:
`target/local-review/wslg-history-barrier-91ileC/`.

The candidate narrows only the first active open of an uncached saved
workspace. The renderer still blocks new pages during that open.
Native compares the canonical checkout to the pending history sessions
before allowing its cursor to reset. A match waits and retries within
the same restore visit. Manual opens, mutations, metadata refresh and
secondary tab restores keep their existing ordering.

The paired extracted-package test repeated the 750 ms hold in
owned WSLg using `e1fb5ac7…` and `057abf8a…`. Both disjoint candidate
switches showed the destination HEAD frame before release (232 and
237 ms, versus 859 and 864 ms in both controls). In two additional
candidate launches a symlink named the same checkout: native refused
the first open before reset, and both retries after release restored
the exact 200-commit sequence. Neither checkout changed. These are
results under a deliberately held page, not an ordinary switch p95
or a changed-file timing claim. Generated contracts, the focused
native and renderer tests, and WebKit pagination tests passed.

Packaged receipts and independent replay:
`target/local-review/wslg-history-fence-candidate-ykM29d/`.

#### Deferring the LFS lookup on first workspace visit

After replacing the Welcome blur, the same scope-limited PATH diagnostic
on `38c4990b…` was repeated with six interleaved launches per arm.
The native open worker median fell from 105 to 44 ms when mounted drive
entries were omitted for the exact LFS executable lookup. The HEAD frame
median fell from 243 to 227 ms; this is not a reason to change users'
PATHs.

An independent eight-launch diagnostic on that archive instead toggled
only the existing `deferLfsAvailability` argument of the exact destination
open, without changing PATH. The lookup was verified once during open
and once later in controls; it ran only later in the deferred arm.
Median native open worker time was **93 → 32 ms**, trusted input to
HEAD frame was **226 → 209 ms**, and observation of the exact staged
and unstaged recaps was **516 → 488 ms**. The frame ranges overlap;
these diagnostics show a modest median benefit and avoided work on
the graph's critical path, not a p95 claim.

Inputs and standalone replay:
`target/local-review/wslg-warm-gradient-lfs-MgQnX3/` and
`target/local-review/wslg-warm-lfs-deferral-fwwX31/`.

The renderer now uses that native argument for the active saved open on
a first workspace visit, just as on cold startup. Manual opens and
secondary saved tabs keep the original policy. In a separate interleaved
comparison of the unmodified extracted packages (`38c4990b…` and
`e1fb5ac7…`, six launches per arm), median input-to-HEAD frame fell
from **244 to 228 ms** (−6.6%; overlapping ranges of 229–273 and
216–261 ms). The native open worker fell from **102 to 33 ms**.
Median observation of the exact status recaps was 532 versus 516 ms.
Audit logs verified no lookup in the candidate's open worker, one in
metadata hydration, and unchanged checkout state in every launch.
The targeted renderer tests and packaged first-status and LFS
snapshot suites passed. These warm results are separate from the
cold-start rollout gate.

Packaged receipts and replays:
`target/local-review/wslg-warm-lfs-deferral-package-YaXmGx/`.

#### Current package regression replay

For [#11](https://github.com/Git-Khronos/Git-Khronos/issues/11), the
pre-gradient archive (`dd5dc4bd…`, source `e9c5717f`) and a current
archive (`942f5e73…`, source `1d3eac42`) ran ABBA ABBA on the same
private Xvfb display at 2496×1664, with early status off. Each fresh
process switched from the settled source workspace to the exact HEAD of
an uncached 100,000-commit checkout with 1,000 dirty files, then repeated
the visit from cache. The test verified that the destination checkout
was unchanged. These archives differ in more than one change; the
earlier single-variable tests isolate the effects of blur and LFS
deferral.

| Trusted input to frame callback | Pre-gradient median (range), n=4 | Current median (range), n=4 |
| --- | ---: | ---: |
| Menu closed | 22 ms (19–25) | 18.5 ms (12–24) |
| Uncached destination HEAD | 342.5 ms (320–435) | 267 ms (214–274) |
| Cached destination HEAD | 134.5 ms (76–145) | 133.5 ms (120–167) |

Uncached time was **22.0% lower** in this replay. Cached medians were
similar, with a higher maximum in the current four-run sample; these
data do not establish a cached-tail improvement. Four separate
current-package traces, not pooled into the table, correlated native
open (**26 ms** median), command-ready to IPC headers (**71 ms**),
decoded reply to exact HEAD DOM (**82 ms**), and HEAD DOM to frame
callback (**76 ms**). The measured graph model took 0–1 ms; aligned CPU
samples show renderer work in both post-reply intervals but do not
identify the responsible element or layer. Phase medians are not
additive.

A separate held-page replay used a requested 750 ms hold. Both
pre-gradient uncached switches to an unrelated checkout waited for
release (HEAD at 908 and 916 ms); both current switches reached HEAD
before release (169 and 208 ms). In two more current runs, a symlink
resolved to the same checkout: the first open was refused, retry waited
for release, and the reply preserved exactly 200 ordered commit IDs
against Git. Both checkout footprints remained unchanged. This forced
overlap is not an ordinary-switch estimate.

No new production optimization was added in this replay. It verifies
the existing Welcome blur removal (`adc994a3`), first-visit LFS
deferral (`19e7be3a`), and history ordering fence (`a2a315c9`).
Exact archives, receipt and source identities, scripts, raw outputs,
and clock checks: `target/local-review/warm-issue-11-nhQBMs/`.
None of these callbacks measures compositor presentation or qualifies
the cold WSLg rollout.

## Switching from history to changed files

A separate warm-switch diagnostic used the same extracted `890ce2ed`
archive (`0d0ac593…`) on private Xvfb with early status off. After a
restored 100,000-commit fixture settled, trusted clicks moved from the
working-directory view to a commit and back. The two dirty-file sizes
ran in 2 / 1,000 / 1,000 / 2 order, with eight measured returns per
process after excluding its first return. Each return checked the
native line totals; the test also verified the Git checkout footprint
was unchanged.

| Dirty files | Measured returns | First staged and unstaged rows, median (range) | Both exact recaps, median (range) | Paired time from rows to recaps, median (range) |
| ---: | ---: | ---: | ---: | ---: |
| 2 | 16 | 52 ms (11–65) | 89 ms (79–105) | 36 ms (29–89) |
| 1,000 | 16 | 45.5 ms (12–100) | 177 ms (124–243) | 127.5 ms (57–184) |

These are frame callbacks observing the DOM, not compositor paint
timestamps. The larger fixture consistently took longer to produce
exact recaps, not necessarily to show the file rows. Across startup
and the repeated visits in these processes, Git Trace2 recorded the
unstaged `diff --numstat` command at 0.9–9.1 ms with two dirty
files and 87.5–186.5 ms with 1,000. These process timings are not
paired with individual renderer intervals. They point to the
unstaged scan as the next target for diagnosis, not to a demonstrated
fix. In particular, reusing counts solely because path/status rows
match would miss further edits to already modified files. Keep
native Git authoritative and preserve the existing visit and checkout
guards. This was not a startup-tail or WSLg qualification run.

A standalone Git-only replay on a separate synthetic fixture held
999 tracked modifications and one staged addition fixed. Disabling
rename detection produced byte-identical numstat records on that
fixture, but the ten timings per arm were noisy and overlapped
(231–448 ms with detection, 160–429 ms without). In a separately
traced baseline invocation, Git's two rename regions accounted for
about 0.1 ms of 328 ms total. This does not support removing rename
detection: the fixture contains no renames and removing it would
change the meaning of counts in other repositories. The expensive
untraced portions of the command remain to be attributed.

Exact archive, source receipt, runners, summary, and raw traces:
`target/local-review/graph-to-files-IA29nM/`.

### What the unstaged count was doing

A Git-only replay of 999 tracked modifications and one staged addition
used Git 2.56.1, with the same numstat flags as the recap. Sixteen
untraced runs per arm gave a median of 56.2 ms for numstat on WSL ext4
and 56.1 ms on tmpfs. Listing names instead still took 46.7 and 45.7 ms,
respectively, and cannot produce the totals. Kernel CPU accounted for
more time than user CPU in these samples. In a separate syscall-traced
run, numstat made seven metadata calls, two opens, and one explicit read
per modified working file. It also attempted 1,999 loose-object opens.
Trace overhead was not included in the timing cohorts.

Holding the path, index, input files, and output bytes fixed, packing
the committed base blob removed those loose-object opens in the traced
run. The standalone command's untraced median fell from 52.9 ms
(47.2–66.8) to 26.0 ms (25.3–27.9), ten runs per layout. This fixture uses
the same small base blob for nearly every changed path, so this is not a
general estimate for other repositories. Neither switching to name-only
output nor modifying the user's object storage is an app optimization.

The same-archive WebKitGTK follow-up packed only that base blob in the
owned fixture, with no change to the commit IDs, index contents within
each run, dirty files, or native executable. Four private Xvfb processes
ran in loose / packed / packed / loose order, with eight timed 100k
returns per process after warm-up. All 32 measured returns delivered
the expected staged and unstaged totals. Pooled median time to both
exact recaps was 205.5 ms (142–366) loose and 143.5 ms (108–260) packed.
The per-process medians were 153.0 / 175.0 / 114.5 / 262.5 ms in run
order, so the first adjacent pair did not improve. Git Trace2 medians
were 166.8 ms loose and 86.4 ms packed, pooled across startup and
returns. These samples show that object layout matters to this fixture
but do not establish a reliable app-level improvement. They are not
WSLg startup qualification.

The next recap benchmark should vary file contents and object layout
rather than rely on one repeated blob. Keep native Git authoritative,
preserve file-list readiness, and do not cache exact counts from path
and status equality alone. Replay scripts, fixture receipts, archived
package reference, and checked traces are in
`target/local-review/unstaged-recap-7vlCKY/`.

#### Distinct blobs and the staged recap wait

A follow-up replaced the repeated base blob with 998 distinct one-line
blobs of three sizes. The owned fixture kept either all 998 loose or
packed exactly 499 of them. The file names, Git commit IDs and requested
line totals matched across layouts, and the packing step left the index
untouched. The app again came from the exact `890ce2ed` archive
(`0d0ac593…`) on private Xvfb with early status off. Two loose / mixed /
mixed / loose blocks produced 32 warm 100k returns per layout. All
64 returns reported the exact expected totals and left the checkout
unchanged.

| Base-object layout | First file rows, median (range) | Both exact recaps, median (range) | Unstaged Git command, median (range) |
| --- | ---: | ---: | ---: |
| 998 loose | 36 ms (15–147) | 187.5 ms (143–281) | 153.6 ms (112.6–218.7) |
| 499 loose / 499 packed | 62.5 ms (16–123) | 169.5 ms (122–264) | 120.0 ms (92.7–266.9) |

Frame callbacks measure the first two columns; Git Trace2 measures the
last column, which includes startup and both fixture sizes. The Git
command median fell in all four adjacent layout comparisons. Time to
both visible totals fell in only two of four, so the end-to-end result
is not a reliable speedup.

At 100k, staged and unstaged Git processes could be uniquely paired by
nearest start within 40 ms in both directions. All 83 pairs completed
successfully, and the staged process finished first in all 83. Its lead
was 152.2 ms median (110.6–195.9) with loose base objects and 117.9 ms
(90.2–196.2) with the mixed layout. This is Git process finish time,
not renderer delivery. The current native command joins both results
before returning, so the staged label cannot benefit from that lead
today. The next app experiment should measure whether delivering one
completed side early helps without starting another Git read, slowing
either file rows or the final totals, or accepting an obsolete result
after a visit, checkout, or content change. Keep the 100k WSLg startup
qualification separate.

Same-archive checks, source and fixture receipts, and Trace2 pairing:
`target/local-review/unstaged-recap-mixed-xRclZ6/`.

#### Earlier staged delivery prototype (not retained)

A prototype sent the completed staged count on a channel scoped to the
existing native request. It did not start a second Git read; the final
response still contained both totals. Four focused Rust tests and 26
Chromium recap tests passed, including progress arriving after a content or
visit change and after the final response.

The exact extracted baseline (`0d0ac593…`) and candidate
(`c7a6a2b5…`) ran on private Xvfb with early status off. Two interleaved
baseline / candidate / candidate / baseline blocks yielded 32 warm 100k
returns per archive. Every return showed the expected totals and preserved
the Git checkout. The timed 100k commit, base object set, and pack hash
matched across every launch. The preceding 20k fixture had three pack
byte layouts with the same object set; its startup times are excluded.

| Frame callback from trusted click | Baseline median (range) | Candidate median (range) |
| --- | ---: | ---: |
| First staged and unstaged file rows | 63.5 ms (12–137) | 65.0 ms (15–114) |
| Exact staged recap | 127.0 ms (111–414) | 119.5 ms (94–414) |
| Both exact recaps | 127.0 ms (111–414) | 144.5 ms (125–665) |

The candidate showed the staged count in an earlier frame than the
unstaged count on 30 of 32 returns, with a paired median lead of 34.5 ms.
That is an improvement in presentation order, not a 34.5 ms improvement
against baseline. The staged label gained 7.5 ms at the pooled median,
and the time to both totals got worse in three of four adjacent launch
comparisons. The native unstaged diff median was similar (94.6 versus
95.5 ms), but one candidate process had a much longer Git outlier.
The timings do not establish that the channel caused the final delay.
They also do not show enough user benefit to retain the extra delivery
path. The prototype was reverted; this was not a WSLg startup qualification.

Exact package, patch, test results and raw reports:
`target/local-review/early-staged-93xFsu/`.

#### Pairing warm file returns with native Git

The same trusted History → Changes action was repeated with package
`dd5dc4bd…` on private Xvfb. Two interleaved loose/mixed/mixed/loose
blocks provided 32 measured 100k returns per layout, after excluding
one warmup per launch. The 998 unique fixture base blobs and HEAD
matched; the mixed fixture packed 499 of those objects. The app
did not repack any repository. All eight launches preserved checkout
state and displayed the expected exact totals.

| Median from individual warm returns | All loose | Half packed |
|---|---:|---:|
| Trusted click → first staged and unstaged file rows | 40.5 ms | 34.5 ms |
| Trusted click → both exact recaps | 167.5 ms | 148.5 ms |
| Native staged Git numstat | 2.2 ms | 2.1 ms |
| Native unstaged Git numstat | 139.4 ms | 107.8 ms |
| Last matched Git exit → both recap callbacks | 9.1 ms | 18.2 ms |

All 64 measured returns had a unique, successful staged/unstaged pair
within the trusted-click interval, with no prior overlapping pair.
Unstaged Git and both-label medians improved in all four adjacent
fixture comparisons. That locates most of the delay in native Git
reading and comparing content with this fixture, not in delivering
already computed counts. The post-exit interval still combines native
handoff, renderer work and the callback; it is not an IPC latency.
These results do not justify repacking user repositories, caching by
path and status, or revisiting the staged-only delivery experiment.

Pinned archive, trusted-input receipts, paired Trace2 analysis and
fixture digests: `target/local-review/recap-paired-current-zB3uRY/`.

#### Warm Changes recaps with committed source text

The [#31](https://github.com/Git-Khronos/Git-Khronos/issues/31) follow-up
used one 406-path fixture assembled from committed Rust, TypeScript, CSS
and Markdown text (`9c1bc1c5`), with profiles editing 8 or 128 tracked
files, plus one deletion, one staged rename, and one untracked text
file. Some paths had both staged and unstaged changes. Only the owned
fixture's baseline was packed before edits. Four private-Xvfb launches
(8/128/128/8) used the same extracted package (`f044231c…`, source
`c8a51f60`), early status off. Each launch excluded its first return
and measured ten trusted History → Changes clicks.

| Median over 20 warm returns per profile | 8 edits | 128 edits |
| --- | ---: | ---: |
| First staged and unstaged file rows, callback | 42.0 ms (36–52) | 48.0 ms (44–71) |
| Both exact recaps, callback | 69.5 ms (61–81) | 76.0 ms (71–102) |
| Native recap Git status | 2.3 ms | 3.7 ms |
| Native staged Git numstat | 2.0 ms | 11.2 ms |
| Native unstaged Git numstat | 2.8 ms | 18.6 ms |
| Last numstat exit → both recap callbacks | 48.5 ms | 39.1 ms |
| Final attributes query exit → both recap callbacks | 43.3 ms | 33.4 ms |

All 40 measured returns matched one successful serialized status and
one pair of overlapping numstats. Both labels were first observed in
the same callback in every return; the phase medians are not additive.
Independent Git totals matched throughout, and separate staged-only
and disk-only mutations changed the respective counts without changing
the porcelain statuses. All four launches showed the new totals.

Unlike the 1,000-path loose-object stress fixture, these profiles left
more observed time after the final attributes query than inside either numstat.
That interval includes native postprocessing, reply delivery, DOM work
and the frame callback; it does not identify a bottleneck on its own.
Split those boundaries before changing the recap algorithm. These are
diagnostic medians, not compositor paint, an optimization result, or
WSLg rollout qualification.

Archive, receipt, source corpus, probe, replay and traces:
`target/local-review/recap-realistic-31-mcvdiD/`.

##### Splitting the post-Git interval

The same profiles ran in separate control/instrumented/instrumented/control
blocks, with 20 measured returns per profile per archive. The
instrumented archive (`c9c9ca136ceabfa6938b6e420f04235bafc1dea8a912e41c94ab38706e6c182d`)
used source `281e8535` plus an uncommitted trace patch: native command
and worker timestamps, renderer continuation and application marks,
and observation of exact labels entering the DOM. The uninstrumented
control remained `f044231c…`. Both ran extracted on private Xvfb.

| Median over 20 paired instrumented returns per profile | 8 edits | 128 edits |
| --- | ---: | ---: |
| Last numstat exit → native worker ready | 6.8 ms | 6.2 ms |
| Final attributes query exit → native worker ready | 0.52 ms | 0.47 ms |
| Worker ready → command ready | 0.1 ms | 0.1 ms |
| Command ready → renderer continuation | 46.9 ms (37.4–112.9) | 29.0 ms (24.4–41.5) |
| Continuation → applying result | 0 ms | 0 ms |
| Applying result → DOM observation | 2 ms | 2 ms |
| DOM observation → frame callback | 2 ms | 2 ms |

Both counts were exact, including the unchanged-porcelain update
controls. Click-to-both medians were 70.5/83.5 ms in control and
77.5/78.5 ms with instrumentation; the split is diagnostic, not a
before/after optimization. One earlier attempt was stopped by a
single-request assertion after a return made two requests. That report
is retained separately; the replay now records such cases rather than
misattributing them. All 40 instrumented returns in the completed
interleave had a unique matched request.

**Trace2 boundary correction (#31).** The two exit rows above overlap.
In all 40 committed-source controls and 40 instrumented returns, after
the last numstat Git still read `core.bigFileThreshold`, checked configured
diff drivers and listed tracked `.gitattributes` paths for the untracked
file. The median time from the last numstat exit to the attributes query
exit was 5.27 / 5.61 ms in the controls and 6.16 / 5.73 ms with tracing.
This accounts for most of the apparent native work after numstat.
All 64 paired loose/mixed stress returns had only one recap status and
two numstats, so their original Git boundary stands. Replaying all four
cohorts (including the separate mutation controls below) involved no
new timings or change to Git execution. Reports, pins and replay:
`target/local-review/recap-git-31-ib9Q8n/`.

The largest measured interval begins after the native command is ready
and ends before the renderer continuation runs. It can include native
serialization, WebKit/GTK transport and dispatch, or renderer main-thread
scheduling. It is not a measurement of transport alone. There is no
evidence here to remove Git reads or change rendering of the labels.
A further probe needs to separate response submission from JavaScript
delivery while keeping fixture totals and request retirement intact.
This is not compositor paint or WSLg qualification.

Exact archive, trace patch, build receipt, controls and raw reports:
`target/local-review/recap-phases-31-5VdvXo/`.

The follow-up interleaved that same traced archive with and without a
test-only observer on the recap's WebKit `fetch` promise. It did not
change requests, payloads, or responses. In the 128-edit profile, all
20 observed returns had one attributed request; command-ready to the
first JavaScript fetch reaction was 33.1 ms median (26.9–48.9), and
fetch reaction to renderer continuation was 0–1 ms. A frame callback ran
inside the former interval on each of those returns. In the 8-edit
profile, 19 of 20 returns were attributable (8.8 ms median to the
reaction); one return invoked the recap twice and remains in the raw
cohort. Controls without the fetch observer had 22.6/28.3 ms median
command-ready-to-continuation intervals on the 8/128-edit profiles.

The measured time was mostly before JavaScript received the response,
not in JSON handling or rendering the totals thereafter. The
observation does not distinguish native response submission, transport,
and WebKit scheduling before the first reaction. Nor does it establish
why the occasional return needs a second valid read. No runtime change
was made. Package, observer, checksum, analysis and both sides of the
comparison are retained under `target/local-review/recap-fetch-31-6gdCga/`
and the phase directory above.

The next same-archive interleave observed when the owned application
returned from WebKitGTK's URI response submission call. The private
diagnostic records only command-specific timestamps and PID, not request
or response data. The controls used the same archive and renderer probe
without the submission probe. Each profile had 20 warm returns per arm:

| Median over unambiguous returns | 8 edits (18/20) | 128 edits (19/20) |
| --- | ---: | ---: |
| Native command ready → response submission | 0.17 ms | 0.16 ms |
| Response submission call | 0.014 ms | 0.012 ms |
| Submission return → first JavaScript fetch reaction | 20.6 ms (3.7–38.0) | 26.2 ms (23.8–36.4) |
| Fetch reaction → recap continuation | 0 ms | 0 ms |

This rules out a comparable wait in Git postprocessing, native response
preparation, or recap rendering in this cohort. The remaining interval
includes WebKit message delivery and JavaScript scheduling, which this
probe still cannot separate. Reported ranges exclude ambiguous joins, not
slow single-request samples. All visits, including the ambiguous ones,
passed the exact-total checks.

Four of the 80 measured visits across both arms issued two recap
requests (85–116 ms to both exact labels). In each of the four an
ordinary status read started 21–33 ms before the click. The first recap
continuation did not produce the observed exact labels; a second read
did. This timing is consistent with the normal status refresh retiring
the first request, but does not prove that the two reads can be combined
safely. Next reproduce the overlap with a held status reply and only
test coalescing that still recounts after unchanged-porcelain content
edits. Don't trade the extra read for a long wait behind status.

Archive, source patch, submission probe and interleave:
`target/local-review/recap-submit-31-ldqO6p/`. No production optimization,
compositor-paint claim, or WSLg rollout evidence.

##### Bounded wait for a pending status reply (not retained)

One diagnostic archive (`13d0d3c56eb7560cd0f57474bc31eed0d2a539780361bba18813038674a18717`,
source `537d0a9d` plus the retained patch) compared opening Changes
normally with waiting briefly when a status RPC for the same checkout
was already pending. The intended budget was 16 ms from the explicit
open; this did not change startup, Git's read, or request retirement.
Both arms used the same extracted package in private Xvfb.

| Natural returns (40 per cell) | Control median / p95 | Wait median / p95 |
| --- | ---: | ---: |
| 8 edits, both exact recap callbacks | 65 / 73 ms | 64 / 72 ms |
| 128 edits, both exact recap callbacks | 77 / 86 ms | 76.5 / 89 ms |

Neither arm duplicated a recap in this natural cohort, so it did not
reproduce the proposed benefit. A separate 128-edit controlled cohort
held an actual status response in the test WebView before clicking.
The short hold eliminated duplicate recap commands (40 → 20 calls for
20 returns per arm; median to both post-status labels 118 → 112.5 ms).
The longer hold did not save any commands (40 → 40); the same median
worsened from 125.5 to 145.5 ms. On the longer hold, median first
recap dispatch moved from 6 to 70.5 ms after input. The renderer timer
did not bound wall-clock delay to the requested 16 ms; the nominal 9 ms
hold also released much later in this WebView. These held-response cases
are causal controls, not user-tail estimates.

Exact totals, including separate staged and disk edits under unchanged
porcelain, passed. All 24 focused Chromium recap tests passed. The
candidate was not retained: it saved work only in the forced short
overlap, and delayed useful work on the slow overlap. Do not retry
another renderer-timer wait without a measurable difference in behavior.
No optimization or WSLg gate result. Archive, patch, decision rule,
receipt, pilot and interleaved reports:
`target/local-review/recap-admission-31-SUnTZX/`.

#### Trusted warm interactions on private Xvfb

The element-click path on the zoomed WebView previously failed to
deliver the intended clicks in the warm-interaction suite. The private
Xvfb probe now checks the native pointer's target and verifies the
trusted click. Three full launches of extracted package `34ec8da3…`
(`d511618a`) passed at 20k and 100k commits, with 1,000 changed files
and equivalent Git checkout state after the probes.

| Trusted input to renderer observation, range of 3 samples | 20k | 100k |
|---|---:|---:|
| Open changed file → feedback | 15–19 ms | 16–18 ms |
| Open changed file → expected diff line | 78–137 ms | 120–171 ms |
| Return to history tab → destination HEAD | 114–139 ms | 121–164 ms |
| Switch to uncached saved workspace → destination HEAD | 237–290 ms | 269–281 ms |
| Switch to cached saved workspace → destination HEAD | 65–127 ms | 82–137 ms |

The file selection gave prompt feedback even when the diff took longer.
The uncached workspace switch was the slowest warm action measured.
Its destination footer and graph were observed in the same frame; this
doesn't establish whether the closing menu already gave earlier visible
feedback. Next split restore, graph preparation and frame delivery before
choosing a change. These ranges are not tail estimates, compositor paint,
or WSLg qualification. No production code changed for this checkpoint.

Package checksum, harness patch, successful and failed receipts, and
same-package comparator check: `target/local-review/xvfb-warm-input-3Kc0wh/`.

#### Separating warm acknowledgment from completion

The [#6](https://github.com/Git-Khronos/Git-Khronos/issues/6) replay uses the
same extracted package at both sizes (`67d86a928132256af8c679fb95ad867342851ae6f722636236d01fb88cfd1a0f`,
source `c9582576`), private Xvfb at 2496×1664, and 1,000 changed files.
The benchmark covers a **cached saved tab** (not an uncached workspace),
a single move to the next commit near HEAD, and opening one modified
text file. Before each action, neither expected state may already hold.
The completion checks use the exact destination path and HEAD, commit
OID and subject, or file path and added diff line. It verifies the
checkout footprints before and after the probes.

The trusted pointer action is a native click with a verified target;
the trusted keyboard action is Enter or Arrow Down. A listener records
the gap from the WebKit event timestamp to capture, a MutationObserver
records when the acknowledgment is observable in the DOM, and
`requestAnimationFrame` checks the same state and the exact result.
Capture to DOM includes handling and renderer work, not isolated handler
self-time. These are rendered-state callbacks, not framebuffer or
compositor presentation and not field INP. First selected-row feedback
and focus may occur in different callbacks: the keyboard graph probe
also waits for focus to reach the exact selected commit. It never uses
the first observer callback to decide whether focus was lost.

Four launches per fixture size, with alternating pointer/keyboard order,
provided **32 measured actions per cell** after dropping one complete
warmup cycle from each launch (384 measured actions). Values are
median / nearest-rank p95 in milliseconds from the WebKit event:

| Journey | 20k acknowledgment | 20k completion | 100k acknowledgment | 100k completion |
| --- | ---: | ---: | ---: | ---: |
| Saved tab, pointer | 75 / 128 | 75 / 128 | 74.5 / 119 | 74.5 / 119 |
| Saved tab, keyboard | 76 / 145 | 76 / 145 | 84 / 154 | 84 / 154 |
| Graph, pointer | 51 / 116 | 51 / 116 | 50 / 70 | 50 / 70 |
| Graph, keyboard | 71 / 103 | 71 / 103 | 68 / 107 | 68 / 107 |
| File, pointer | 14 / 28 | 67.5 / 86 | 17 / 28 | 71.5 / 99 |
| File, keyboard | 16.5 / 30 | 57 / 81 | 16 / 25 | 56 / 85 |

Tab highlight and destination readiness arrived in the same observed
frame in every sample, as did graph selection and the expected commit
details. The selected file acknowledged input substantially earlier than
its diff, with acknowledgment medians of 14–17 ms. Keyboard graph focus
reached the exact selected commit on every measured action, including
one 100k action where the selection callback still observed focus on the
previous row. The focused tab and file control matched the requested
targets.

The largest measured tail was the 100k keyboard tab switch: p95
154 ms, maximum 213 ms. At that maximum, event-to-capture was 1 ms,
capture-to-selected-tab DOM was 73 ms, and DOM-to-callback was 139 ms.
Thus input queueing did not explain that case. Shorter waits and slower
samples both occurred in separate launches; the four launch medians
were 73.5–108.5 ms. This result prioritizes cached-tab renderer and
frame attribution, not an earlier selection state or a change to native
Git. No production optimization was made. These small lab tails do not
generalize to deep graph navigation, large diffs, actual presentation, or
WSLg cold restore. The exact archive, source and build receipt, probes,
raw reports, excluded focus preflight, and
`review.json` are in `target/local-review/warm-ack-issue-6-43f9Fv/`.

### Replay retained native benchmark evidence without launching the app

`tools/replay-native-performance.py` seals a named set of retained files and
replays the comparison from a private snapshot. It uses the checked-in
comparison program, not any executable or program supplied by the
evidence. It does not start Git Khronos, reproduce the run, install a package
or use the desktop. It supports the existing comparison modes, including
the two distinct WSLg early-status modes.

Put the evidence under one root; use canonical paths relative to that
root in a small JSON plan. For example (abbreviated; list every report in
each cohort):

```json
{
  "version": 1,
  "mode": "early-status-wslg",
  "comparison": "run/qualification-repeat/comparison.json",
  "harnessCommit": "run/harness-commit",
  "baseline": {
    "archive": "baseline/Git-Khronos_0.2.0_amd64.deb",
    "buildReceipt": "run/baseline-package-receipt.json",
    "sourceCommit": "baseline/source-commit.txt",
    "sourcePatch": "baseline/source.patch",
    "reports": ["run/qualification-repeat/02-baseline/sample/report.json"]
  },
  "candidate": {
    "archive": "candidate/Git-Khronos_0.2.0_amd64.deb",
    "buildReceipt": "run/candidate-package-receipt.json",
    "sourceCommit": "candidate/source-commit.txt",
    "sourcePatch": "candidate/source.patch",
    "reports": ["run/qualification-repeat/01-candidate/sample/report.json"]
  }
}
```

For clean sources retain an empty `source.patch` alongside the exact source
commit. For another protocol use mode `standard`, `large-diff`,
`graphics-compatibility`, `same-archive-wslg`, or `interaction`; the last
also requires the existing comparator's `interactionSuite` name.

```sh
python3 tools/replay-native-performance.py --root "$EVIDENCE" seal \
  --plan plan.json --output manifest.json
# Save the printed manifestSha256 as a separate review input.
python3 tools/replay-native-performance.py --root "$COPIED_EVIDENCE" verify \
  --manifest manifest.json --expect-manifest-sha256 "$REVIEWED_MANIFEST_SHA256"
```

The verifier pins both package bytes and their embedded executable hashes,
separately from any pre-packaging executable hash. It validates the named
build receipts, source commit and patch files, all raw reports, and any
referenced Trace2 receipt. The comparator checks the fixture sizes, probe
context, interleaving and measurement shape applicable to the protocol.
The manifest pins the comparator version as well as the evidence. Treat the
manifest hash as a reviewed input: sealing confirms consistency, not who
produced a file or that the archived source can recreate the exact binary.
A successful replay means the evidence is consistent and gives the recorded
result; it need not pass the rollout gate.

Verified with the retained `qualification-repeat` WSLg cohort: 30 restores
per variant per fixture, at 20,000 and 100,000 commits. The evidence has 130
named files; moving a copy to a different root produced precisely the
same comparison and the same **not qualified** verdict. Removing a required
Git Trace2 file from the copy refused verification with exit 2. The
original receipts and archives were not changed. This does not constitute a
new WSLg or performance run.

##### Separate staged and unstaged edits before warm Changes returns

The earlier freshness control was untimed. For #31, this follow-up timed
a staged-only append, an unstaged-only append and a return without an edit
on the same 406-path committed-source corpus. Every edit added one whole
line before the click without changing porcelain codes or paths. The
staged-only path was added to the index; the worktree-only path was not.
Each visit checked the two summary labels against independent Git totals,
as well as the expected changed file, index, config, refs and checkout.

Four fresh private Xvfb processes ran in 8/128/128/8 order. Rotate the
three conditions, reversing the sequence in the second process per profile.
Exclude one warmup per process and the pilot. Each cell has 24 visits.
Times are milliseconds from trusted History → Changes click to frame
callback, median / nearest-rank p95. They exclude the edit itself.

| Edited paths | Before click | Both file lists | Both exact recaps |
| --- | --- | ---: | ---: |
| 8 | No edit | 42.5 / 56 | 72 / 95 |
| 8 | Stage a line | 42.5 / 55 | 71.5 / 95 |
| 8 | Disk only | 41 / 50 | 70 / 88 |
| 128 | No edit | 53 / 68 | 81.5 / 100 |
| 128 | Stage a line | 49 / 67 | 78 / 100 |
| 128 | Disk only | 51 / 64 | 80 / 97 |

All 144 visits showed both exact labels in the same callback. Per launch,
staged / unstaged additions rose from 8 / 8 to 20 / 20 with 4 / 53
deletions on the small profile, and from 123 / 98 to 135 / 110 with
59 / 233 deletions on the larger one. A path-and-status cache would have
missed these updates.

Trace2 uniquely paired 142 visits. The two others, both in the first
8-edit launch, each contained two status reads and two pairs of numstats
(93 ms after a disk-only edit and 98 ms without an edit). Include both
in the timing table but not in single-request phase estimates. The median
interval after the last numstat exit was 49.8–50.8 ms in the two small
launches and 42.1–42.4 ms in the larger ones. Measured from the final
attributes query exit, these were 44.6–45.2 and 36.0–36.4 ms respectively.
Avoiding duplicate reads
alone cannot explain the common wait. The earlier held-response test
remains a reason not to introduce timer-based admission.

Package SHA-256 `afef38954b7b3468d1f173b8ec43037559c7933af3810dacbd7af2a0140c4ffc`
(4b52def7 plus the verified gitlink overlay, harness ac93c041). Protocol,
fixture, archive, receipts, matched traces, raw reports and replay:
`target/local-review/recap-mutations-31-zIsgu2/`. This is a comparison
of input states, not a before/after optimization, compositor timing or
WSLg startup measurement.

##### Counting untracked files on the first free worker (#31)

One avoidable wait remained when a checkout had staged edits, tracked
worktree edits **and** untracked files. After status, the two workers
read staged and unstaged numstats. The unstaged worker then read the
untracked-file policy, attributes and content even if the staged worker
had already finished. The candidate lets either worker start that count
once per request. It uses no third worker, no cross-request cache and
the same deadline, cancellation and no-lazy-fetch scope. Only the
unstaged result consumes that count or its error.

A second corpus used 1,006 source and documentation files from
`570c41a9`, changed 8 or 128 tracked paths (including both sides of
some files) and added one untracked two-line note. One line was appended
to a staged-only or disk-only path before each pair, with unchanged
porcelain names and codes. Four fresh repositories in 8/128/128/8
order; exclude one warmup pair per process. Alternate edits and reverse
A/B order on the next pair of each kind; reverse the starting order
between launches. Each cell has 24 pairs. Median / nearest-rank p95
in milliseconds, current → candidate:

| Paths | Edit | Six Git commands only | Release Rust summary call |
| --- | --- | --- | --- |
| 8 | Stage | 15.44 / 20.02 → 14.82 / 20.16 | 13.43 / 18.31 → 12.38 / 19.02 |
| 8 | Disk | 15.55 / 20.33 → 16.39 / 18.68 | 13.86 / 21.70 → 12.26 / 17.97 |
| 128 | Stage | 42.08 / 56.22 → 38.10 / 50.60 | 40.01 / 58.18 → 35.54 / 53.45 |
| 128 | Disk | 44.29 / 60.69 → 38.53 / 48.81 | 42.60 / 57.97 → 35.31 / 59.94 |

The two columns are **separate experiments**. The first includes Python
scheduling and Git subprocesses, not parsing or file reads. The second
times both implementations in one offline release-mode Rust harness,
including the attribute-aware reader but not IPC or rendering. At 128
edits the candidate finished first in 44/48 Git-only and 43/48 native
pairs. The Rust disk-update p95 was slightly worse. Both schedules
produced identical outputs in each trial. Independent Git shortstats
plus the untracked note matched the exact counts, including every +1
update. No user repository was repacked. The fixtures have no custom
diff driver. This scheduling change cannot help profiles without
untracked files.

Raw timings, source identities, harnesses and replay:
`target/local-review/recap-metadata-31-f1Vm1s/` and
`target/local-review/recap-native-31-RYj36k/`.

##### Faster Git completion did not advance the packaged recap frame (#31)

The follow-up used the same 406-path fixture, exact count oracle and
trusted History → Changes click as the staged and unstaged update
experiment above. Both local Debian builds used `61b05e48`; B added
only the candidate scheduler and a regression test. The candidate
passed 19 focused Rust tests and 30 recap and six first-status scenarios
in the packaged WebKitGTK app. The completed build receipts differed
only in executable and package among the recorded outputs.

- A (baseline): `0e275f04c886cb50f954e14af8cb58ea599b67d1954a5208e9f3b11b03b79387`.
- B (candidate): `2083509c6ebe7516d4f426ce36fc8d1335cce7bfd87ff33a93c30ea3eafd5ccb`.

Run each extracted archive in a fresh private Xvfb process, 2496 × 1664,
startup diagnostics enabled and early status off. Exclude pilots and
one warmup per process. Order: 8 AB, 128 BA, 128 AB, 8 BA. Reverse
the rotating update sequence in the second process per arm and size.
All 288 measured visits returned exact staged and unstaged labels in
the same callback and passed checkout-footprint checks. Per cell,
24 visits per archive; median / nearest-rank p95 in milliseconds:

| Paths | Edit | Both file lists A → B | Both exact recaps A → B |
| --- | --- | --- | --- |
| 8 | None | 49 / 62 → 45 / 53 | 81.5 / 99 → 75 / 93 |
| 8 | Stage | 44.5 / 82 → 44.5 / 51 | 76 / 164 → 74 / 83 |
| 8 | Disk | 46.5 / 97 → 44.5 / 67 | 79 / 156 → 74 / 105 |
| 128 | None | 54 / 71 → 55 / 69 | 84 / 105 → 86 / 103 |
| 128 | Stage | 51.5 / 71 → 55.5 / 77 | 82 / 111 → 85 / 112 |
| 128 | Disk | 53 / 67 → 52.5 / 75 | 83 / 101 → 83 / 107 |

Trace2 paired all visits with exactly one status scan, two numstats and
three metadata commands. At 128 edits B began metadata before unstaged
numstat exited in 71/72 visits, versus 0/72 for A. The median span from
status start to the **last of all six Git exits** fell from 31.67 to
25.54 ms. Both launches showed that reduction. But the median interval
from the last exit to the callback grew from 38.46 to 45.93 ms. Overall
recap medians were 83 → 85 ms; the phases are not additive. This does
not isolate the reason for the longer interval after Git.

At eight edits, only 14/72 candidate visits overlapped. The pooled
recap median fell from 79 to 74 ms, but per-launch medians were
73.5 → 74 and 90 → 76 ms. The apparent benefit did not repeat.
**Do not retain the scheduling change.** Keep the regression covering
mixed tracked edits, untracked text and attribute-excluded data with
unchanged porcelain. These are frame callbacks, not compositor paint
or a WSLg cold-start result.

Archives, source patch, checksums, receipts, reports and phase replay:
`target/local-review/recap-package-31-uU24C5/`.

##### Moving the recap read across the first file-row frame

For #31, does the post-submission wait persist if the same native read
starts later in the History → Changes transition? The test-only fetch
observer on the traced archive above (SHA-256
`c9c9ca136ceabfa6938b6e420f04235bafc1dea8a912e41c94ab38706e6c182d`)
either forwarded the request immediately, forwarded it after observing
both file lists within that animation frame, or waited for the following
frame. The request, Git comparisons and returned counts were unchanged.
All three conditions used the same submission observer and independent
Git oracle. The measured intervals include any deliberate deferral except
in the last column.

Four private Xvfb launches used the 406-path corpus in 8/128/128/8 order.
Each excluded one warmup per condition, then rotated the three conditions
and reversed order in the second launch per profile. Each cell has 24
trusted returns. Times in milliseconds are median / nearest-rank p95
from click to frame callback, not compositor paint. The last column is
the median from WebKit response submission return to the first JavaScript
fetch reaction; values within 2 ms of zero are below timing resolution.

| Edited paths | Dispatch | Both file lists | Both exact recaps | Submission → reaction |
| --- | --- | ---: | ---: | ---: |
| 8 | Immediate | 68.5 / 154 | 115.5 / 226 | 42.7 |
| 8 | File-row frame | 61.5 / 87 | 119 / 174 | 7.4 |
| 8 | Following frame | 62.5 / 87 | 159 / 230 | ≈0 |
| 128 | Immediate | 81 / 113 | 124 / 156 | 49.0 |
| 128 | File-row frame | 75.5 / 106 | 146 / 200 | ≈0 |
| 128 | Following frame | 73 / 107 | 175 / 258 | ≈0 |

All 144 visits had a unique matched request and both exact labels.
Separate staged and disk freshness checks with unchanged porcelain
passed in each launch. In 36 of 48 immediate reads, the first file-row
callback fell between submission and the JavaScript reaction, allowing
2 ms on each boundary. The gap is not a fixed cost per reply. Delaying
dispatch can shrink it while **increasing** time to the labels. On the
8-edit profile, moving dispatch to the file-row frame changed median
click-to-recaps from 137.5 to 118 ms in one launch but from 104 to
122 ms in the other. The host was shared with other workloads; compare
within launches, not against earlier absolute timings.

Do not defer recap dispatch on this evidence. The experiment does not
identify which WebKit work or scheduling decision delayed reception.
It changes no production code and does not qualify WSLg startup. Exact
package and receipt, source patch, protocol, harness (`d21264f6` plus
diagnostic scripts), traces, reports and `replay.sh`:
`target/local-review/recap-window-31-D4xQcl/`.

##### Renderer activity during immediate recap delivery

A separate #31 diagnostic kept dispatch immediate on that traced archive.
Each private Xvfb launch rotated three treatments: both panels at normal
opacity, only the history panel transparent, or only the inspector
transparent. The override was set before selecting History and retained
through Changes. Computed opacity was checked before the trusted click
and after the recap; both panel sizes stayed fixed at 1028×970 and
354×970 CSS pixels. Opacity zero preserves geometry, **not visibility**.
These test-only conditions do not measure usability or compositor paint.

The probe sampled cumulative CPU on the verified child WebKit web-process
main thread, nominally every 2 ms. Use only samples wholly inside the
submission-return → fetch-reaction interval, trimming 2 ms at each edge
for clock uncertainty. The CPU and sampled duration columns are separate
medians; scheduler accounting has tick granularity. Each cell has 24
returns from two launches, with the three-arm rotation reversed in the
second launch. All 144 joins were unique and all Git totals and separate
unchanged-porcelain freshness controls passed. Times are milliseconds.

| Edits | Transparent panel | Submission → reaction | Main CPU / sampled duration | Click → exact labels, frame callback |
| --- | --- | ---: | ---: | ---: |
| 8 | Neither | 56.7 | 48.0 / 49.0 | 93 |
| 8 | History | 41.7 | 36.0 / 36.0 | 77 |
| 8 | Inspector | 49.1 | 44.0 / 43.1 | 87.5 |
| 128 | Neither | 31.4 | 24.0 / 24.4 | 86 |
| 128 | History | 25.2 | 16.0 / 18.5 | 74.5 |
| 128 | Inspector | 27.9 | 24.0 / 22.0 | 80 |

In 47 of 48 controls both file lists had rows in the DOM before response
submission. The main thread was running during nearly the entire sampled
interval, not merely waiting for CPU. The frame observer itself overlapped
the interval by 5 / 3 ms median (8 / 128 edits); the synchronous DOM
probe found only `getClientRects` calls among geometry or text reads
lasting at least 4 ms and overlapping it. That does not exclude other
layout, painting or script work outside these probes.

History transparency reduced the median delivery gap in each launch,
but most of the gap remained. Neither override identifies a particular
element or call stack. Do not hide either panel or infer a production
speedup; the next useful split is the remaining web-process CPU by task.
Exact package, source patch, checksums, CPU samples, reports and replay:
`target/local-review/recap-render-31-OKOVyA/`.

##### Graph-row background transitions: not retained

A narrower #31 control kept both panels visible and omitted only
`background-color` from the history rows' transition properties. Two
untimed preflights checked the original 100 ms transitions on the
selected commit and working-tree row and matched settled colors, row
dimensions, opacity and filters across both conditions. During measured
returns, computed styles matched the intended properties before and after
the click. All 48 controls fired `transitionrun` for both backgrounds;
none of the 48 overrides did. Every visit had one matched request and
both exact labels. Separate unchanged-porcelain edits also passed.

The same traced package and private-display setup ran 8/128/128/8, six
ABBA blocks per launch, reversing to BAAB in the second launch per
profile. Exclude one warmup per arm. Times are milliseconds over 24
visits per cell, medians / nearest-rank p95 for label frame callbacks.

| Edits | Background transitions | Click → exact labels | Submission → reaction median |
| --- | --- | ---: | ---: |
| 8 | Normal | 77 / 103 | 29.6 |
| 8 | Omitted | 73.5 / 95 | 29.0 |
| 128 | Normal | 111 / 228 | 48.8 |
| 128 | Omitted | 105.5 / 176 | 47.7 |

The pooled numbers mask inconsistent results. At 128 edits the median
changed from 111 to 91 ms in one launch but from 106.5 to 116 ms in the
other. In the first 8-edit launch p95 rose from 125 to 142 ms. The
delivery gap remained. No reliable speedup, production change or WSLg
result. Package, style and event records, protocol and replay:
`target/local-review/recap-bg-31-M18Q8M/`.

##### History panel compositing hint: no benefit and a menu regression

The next #31 diagnostic changed only the history panel’s computed
`will-change` from `auto` to `opacity`, without changing opacity.
It does not prove which layers WebKit allocated. In all 96 visits the
sampled graph row, node, SVG edge, subject, working-tree row and panel
retained visible styles, dimensions and center hit targets. Git totals,
freshness checks and unique request attribution passed. Using the same
traced package, immediate dispatch and four-launch ABBA/BAAB protocol,
median / p95 milliseconds to the exact-label frame callback were:

| Edited paths | Normal | Panel hint |
| --- | ---: | ---: |
| 8 | 86 / 130 | 86 / 135 |
| 128 | 98.5 / 119 | 99 / 116 |

A separate preflight on each profile right-clicked the rightmost visible
column heading. The fixed graph settings dialog crossed into the inspector.
Even in the control, the inspector resizer intercepted six of 15 sampled
points inside the dialog (3 CSS pixels on either side of the panel edge,
at three heights). With the hint, the inspector intercepted six **more**
points further inside the overlap, despite identical dialog bounds.
These are hit tests, not screenshot comparisons. Reject the hint; no
meaningful speedup or production styling change. Exact package, both
preflights, timing reports, scripts and replay:
`target/local-review/recap-panel-31-39KYSh/`.

##### Warm recap: independent task delivery and renderer activity

A #31 diagnostic on the same extracted traced archive and private Xvfb
kept both panels visible, styling unchanged and recap dispatch immediate.
It recorded the first animation callback after a trusted Changes click,
a ResizeObserver registered there on History, and the earlier of a
zero-delay timer and a MessageChannel callback queued from that frame.
Both task markers were independent of the recap. The probe also timed
dynamically requested animation callbacks and listened for transitions
and workspace mutations. Neither long tasks nor long animation frames
were available through PerformanceObserver here.

Four launches (8/128/128/8 edits), each with 20 measured returns after
one warmup, gave 80 unique request joins with exact totals. The separate
unchanged-porcelain staged and unstaged mutation checks passed. In **79 of
80** visits the earlier task marker ran within 2 ms of the recap fetch
reaction. Median milliseconds by profile, not additive:

| Edits | Submission return → reaction | Resize observer → earlier task | Overlap of those intervals | Main CPU / sampled duration between observer and task |
| --- | ---: | ---: | ---: | ---: |
| 8 | 33.6 | 23.5 | 21.4 | 16.0 / 18.1 |
| 128 | 51.5 | 28.0 | 28.0 | 20.0 / 21.2 |

The verified renderer main thread was running during nearly the whole
sampled interval in aggregate (same 2 ms boundary trims). No non-probe
animation callback requested through the temporary wrapper overlapped
submission → reaction, and only one visit had an observed workspace
mutation in that gap. This does **not** exclude previously registered
callbacks, other scripts or rendering work. The wait affects independent
tasks too; it cannot be assigned solely to recap IPC, a particular JS
function, layout or paint. Instrumentation adds work and the host was
shared: the two 8-edit launches alone had 8.0 and 54.5 ms median waits.
Retained reports, probe and replay:
`target/local-review/recap-tasks-31-rZnNVh/`.

##### History animation settlement before Changes

In the preceding diagnostic, 69 of 80 visits had History transition
end events by the first animation callback plus 1 ms. The browser’s
click event start → processing start interval, **before** the capture
listener used as the timing origin, was 51.5 / 92.5 ms median for
8 / 128 edits. This is a browser Event Timing interval with native
test input, not a physical input latency measurement.

A preflight saw at most two active History animations before moving the
pointer from the selected commit to the Changes button. After movement
and verified hover, a second preflight saw 25 background-color and
16 opacity transitions. On the same package a paired diagnostic used
this latter checkpoint. Proceed immediately (A), or wait for History’s
active animation promises to settle and recheck until none were running
or pending (B). Both reverified the target before the trusted click.
No fixed sleeps, animation changes or recap dispatch changes.

Four private Xvfb launches used six ABBA blocks per launch, reversing
to BAAB on the second launch for each profile. Exclude one warmup per
condition per launch. Each pair below is A → B, in milliseconds.
The checkpoint clock starts after the first hover verification, not
at the beginning of pointer movement. The exact-label endpoint is
a frame callback, not compositor paint.

| Edits | Event start → processing start median | Click capture → labels median / p95 | Submission → reaction median | Checkpoint → labels median |
| --- | ---: | ---: | ---: | ---: |
| 8 | 36 → 9 | 74.5 / 89 → 66 / 96 | 25.8 → 22.4 | 148 → 195 |
| 128 | 43.5 → 12 | 93.5 / 156 → 94 / 317 | 38.8 → 40.9 | 179 → 252 |

All 96 visits started the check with the same 41 active transitions;
all 48 B visits released with none active. In A, 33 of 48 still had
unresolved animation promises at click capture. All visits had unique
joins and exact totals; separate unchanged-porcelain checks passed.

B shortened the event start → processing start interval in **all 48
adjacent pairs** but lengthened checkpoint → labels in 45. Across both
8-edit launches the median submission → reaction gap shrank slightly;
in both 128-edit launches it grew. Shared workload varied substantially,
so compare within launches. The precondition moved time outside the
click stopwatch without resolving the common delivery gap. Do not
delay input or attribute the gap to a particular transition. No
production change or WSLg qualification. Protocol, preflights, archive,
reports and replay: `target/local-review/recap-settled-31-2s3mhj/`.

##### History content opacity transitions

A separate #31 diagnostic removed only opacity from the transition
properties of graph row content. It kept the filter transition, row
background transitions, actual opacity values and branch highlighting.
Both conditions proceeded immediately at the verified hover checkpoint.
The same traced package and private Xvfb protocol used ABBA/BAAB,
24 measured visits per condition per profile, excluding warmups.

In two untimed preflights (12 visits), all 26 rendered rows matched in
settled classes, geometry, colors, opacity, filters and hit tests over
three states: selected commit under the pointer, pointer moved to Changes,
then Changes selected. The four dimmed commits kept branch column,
graph, subject and author opacity of .62, .38, .72 and .86 respectively;
all returned to 1 after leaving the row. This checks settled properties
and center hit tests, not visual equivalence during the transition.

Computed transition properties matched on all 130 content elements
before and after each return. At the checkpoint every control had
16 opacity transitions and every override had none. All 96 visits
kept 25 background transitions and had unique request joins and exact
totals. The unchanged-porcelain staged and unstaged controls passed.
Milliseconds, normal → override; labels measured at a frame callback.

| Edits | Event start → processing start median | Click capture → labels median / p95 | Submission → reaction median | Checkpoint → labels median |
| --- | ---: | ---: | ---: | ---: |
| 8 | 35.5 → 34 | 77.5 / 121 → 72.5 / 166 | 46.1 → 41.8 | 146.5 → 137.5 |
| 128 | 36.5 → 34 | 85 / 130 → 86 / 109 | 35.5 → 35.7 | 151 → 151.5 |

The 8-edit click median decreased in both launches, but its pooled
p95 rose. At 128 edits the median rose in one launch and fell in the
other. The independent task marker still ran within 2 ms of the fetch
reaction on every visit. No consistent improvement on this shared host;
no production change. Retained archive, preflights, timing reports,
protocol and replay: `target/local-review/recap-opacity-31-SPXZuR/`.

##### Graph settings hit testing after the divider fix

The separate overlap fix (`9312b8c0`) was checked on the unmodified
[hosted Jammy archive](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49013591261/job/150758504879)
from `b8c243f8`, SHA-256
`cd6b35587e2b07f227e6a85207764db2a9e6c9263e15eeddcac74cfd6228d420`.
With no style overrides, all 15 menu points hit the dialog in both
the 8- and 128-edit private Xvfb fixtures. A trusted click on the
Horizontal Scrolling control at the divider (x=1277 CSS pixels) toggled
the setting. Escape dismissed the dialog and restored the divider hit
target at the same point. This was packaged WebKitGTK behavior, not a
timing run or a compositor test. Archive, producer identity, harness
and reports: `target/local-review/menu-overlay-1OY1EQ/`.

### Paired startup regression budget (#113)

Use the controlled host with no other benchmarks or builds running. A
fresh output directory is mandatory. Start with the three-pair screen:

```sh
python3 tools/run-native-performance-comparison.py \
  --baseline-package "$BASE" --baseline-sha256 "$BASE_SHA" \
  --candidate-package "$NEW" --candidate-sha256 "$NEW_SHA" \
  --startup-budget xvfb --performance-dirty-files 2 \
  --samples-per-variant 3 --output "$RUN"
```

Repeat separately with 1,000 dirty files and with `--startup-budget main-wslg`
(visible windows on the current WSLg display; obtain approval first).
The runner alternates AB/BA, keeps every receipt and stops on a failed
restore. Use 10 pairs for median decisions and an even 30–100 for final
qualification and nearest-rank p95. Each cohort uses one fixture order;
never mix instrumented selection traces or different viewport scales.
The two repository sizes are checked independently.

- Exit 0: within relative budget. Check `startupBudget.allMediansUnderTarget`
  separately for strict 100/500/650 ms goals. A three-pair screen or a
  same-package comparison cannot establish release readiness.
- Exit 4: review required. Investigate median increases above 5% or p95
  increases above 15%. Repeat in a fresh directory with the same package
  pair and context, adding `--confirm-root "$RUN"` to reference the first
  cohort. Confirmation requires at least ten pairs in each run, 30 for tails.
- Exit 3: block publication. Both cohorts exceeded 10% median or 15% p95
  for the same metric, statistic and repository size. Review the retained
  `comparison.json` in the new output directory. Inconsistent results still
  require review. Other nonzero exits indicate invalid or failed runs.

Timing uses unrounded medians; the existing renderer budgets and correctness
checks remain mandatory, independent of relative performance.
