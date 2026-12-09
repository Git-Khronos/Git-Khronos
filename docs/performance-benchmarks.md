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
in a **separate** diagnostic run to attribute synchronous geometry reads.
`startupMilestones` records milliseconds from WebDriver's relaunch request,
after the old PID exits. A temporary GTK 3 module records the first application
window map and its backend. The probe joins that marker to the verified new PID
and the renderer navigation clock. Graph and file milestones are the next
animation-frame callbacks after their first rows appear, not compositor
presentation. A missed window/frame isn't counted as zero. Neither mode
measures Windows starting the WSL VM.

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
