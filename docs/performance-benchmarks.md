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
Compare `firstGraphAfterProcessLaunchMs`, `firstFileListAfterProcessLaunchMs`
and `workingTreeReadyAfterProcessLaunchMs` for the same repository size.
Do not combine these with empty-profile launches or WebView-only reloads.
