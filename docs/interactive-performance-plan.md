# Desktop performance plan — 2026-12-16

Baseline: 1bfd5d24, with the [first graph cycle](performance-benchmarks.md#keyboard-feedback-and-page-growth-2026-12-16)
and 8 px scrollbars. Targets are investigation goals, not CI thresholds.

## Measurement and acceptance

Use owned repositories, a private display and extracted, SHA-256-pinned Linux
packages. Keep the build receipt, revision, any source delta and raw reports
together. Run timed workloads serially, alternating packages. Use ten launches
per build for median decisions and at least 30 for a p95. Label smaller samples
as diagnostics. Separate process startup, DOM observations, frame callbacks
and actual presentation. Do not equate fewer calls with lower latency.

For each experiment: reproduce the bottleneck, record a baseline, change one
thing, verify behavior in Chromium/WebKit and repeat on native WebKitGTK.
Keep independent improvements in separate commits. Reject regressions in
correctness, data freshness, keyboard focus, visual design or normal single
actions. Do not trade safety checks or repository isolation for speed.

## 1. Responsiveness

- Hold Down across 30 commits, reverse and release. Count trusted inputs,
  inspection requests, peak in-flight work, destination OID and time to its
  unique changed file. Target no growing backlog. Keep the first key immediate,
  coalesce only superseded work and guard against late results across tabs,
  parent changes, stashes and checkout changes.
- Measure isolated keys separately: keep feedback below 33 ms and aim for
  details below 40 ms (previous 5 and 68.3 ms). Consider adjacent prefetch
  only if reads dominate and Git, memory and invalidation costs are bounded.
- Exercise search on large histories. Measure typing to correct results, not
  just to text echo; aim for feedback below 50 ms.

## 2. Startup

- Use cold restores at 20k and 100k commits. Separate process launch, shell,
  module imports, repository open, graph DOM, first frame and working tree.
  Target process-to-graph frame below 500 ms (previous 656–673 ms).
- Attribute the roughly 130 ms DOM-to-frame gap before changing CSS containment,
  fonts or initial component work. Overlap only independent operations; preserve
  incoming-link policy ordering and initial working-tree accuracy.

## 3. Fluidity

- Use the filtered graph wheel suite and test reversal, edges and paging.
  Aim for typical frame gaps at or below 16.7 ms without increasing stalls,
  losing input, rendering blank rows or requesting redundant pages.
- Compare idle and active status refresh during interaction. Test containment
  on isolated regions, not ancestors of popovers or sticky controls.

## 4. Efficiency

- Measure switching using the destination HEAD and path. Separate warm tabs
  from first workspace visits (225–228 ms); target uncached visits below 150 ms.
- Sample owned process-tree CPU and proportional memory across repeated tab
  switches and idle intervals, including hidden windows. Count background Git
  work and test watcher convergence after external edits. Target near-zero idle
  CPU and no sustained memory growth. A short sample cannot rule out leaks.

See [Linux acceptance](linux-acceptance.md) for native fixture requirements.

## First execution — results and decisions

### Keyboard navigation (retained)

Ten alternating pairs on private Xvfb/WebKitGTK, using extracted Debian
archives. Baseline SHA-256 `fe8f74a0ce3141fa761ceab19047c0cdc3a8134035d6ad7f45c24c73bbbe9335`;
trial `296d3101942ee4945151a365d7f2e4930bc45973e4bf18b18c6fc0f3f86b4702`.
Trial source was 5b14cfb9 plus the recorded navigation patch. The retained
change names the 60 ms constant and adds renderer tests.

Each fresh app opened an owned repository with 3,000 commits plus 35
distinct file commits. Starting at HEAD, the driver sent 30 Down and
10 Up keystrokes via XTEST at 33 ms spacing. A capture listener recorded
trusted event timestamps and the focused OID; an IPC callback observer
counted completed detail replies. A mutation observer recorded the last
matching file DOM state. Every run finished focused and selected on
HEAD~20, with its correct unique file. These are medians, not paint times.

| Measure | Before | Trial |
|---|---:|---:|
| Detail replies per burst | 40 | 2 |
| Last key timestamp to handler | 1,540.5 ms | 323 ms |
| First key timestamp to final file DOM observation | 2,871 ms | 1,682.5 ms |
| Last key handler to final file DOM observation | 60 ms | 74 ms |

The first ordinary arrow still starts inspection immediately. During a
burst, the latest request invalidates stale results immediately, then checks
ownership again after a quiet interval before starting Git. This is not
cancellation of work already running. A separate isolated-key diagnostic
observed 5 ms selection feedback on both builds; the 40 ms file goal is
still open. Do not prefetch neighbors yet: the burst benefits from fewer
reads, not more, and checkout freshness would require independent guards.

### Search (retained)

For already-loaded graph search, skip empty text and avoid locale-sensitive
conversion of hexadecimal identifiers. Preserve locale rules on human text.
An isolated Playwright microbenchmark used four queries over 100,000
synthetic rows, two warm-ups and ten alternating timed iterations per engine
and query. WebKit medians fell from 98–103 ms to 79–82 ms. Chromium stayed
around 10–11 ms. This measures filtering only, not typing, rendering or
full-repository Git search. A separate ASCII regex shortcut was rejected
because it more than doubled Chromium time.

### Startup, scrolling and idle diagnostics

Three paired trials applied layout and paint containment to the scrolling
commit list. Median process-to-graph callbacks for 20k/100k commits changed
from 644/650 ms to 687/667 ms. The filtered wheel peak gap median improved
from 43 to 35 ms, but three runs do not establish a win. No CSS shipped.
Keep the startup and frame targets open. Next isolate first-frame layout
from WebKit scheduling and test the uncached workspace transition.

One private 20k fixture measured the owned process tree for 35 seconds
visible and another 35 seconds unmapped (document.hidden confirmed).
CPU was about 0.09% and 0.03% of one core, respectively. Proportional memory
did not grow over either interval. This is not a long idle or leak test.
No polling change justified. Longer multi-tab and background interaction
runs remain open.

Local evidence: `test-results/perf-cycle2/` (ignored; includes probes, logs,
build receipts and checksums). The custom navigation and idle probes reuse
the native harness launch setup, not the wrapped-diff workload.

### Final build checks

The retained code at 7ec8147e built from a clean checkout. The extracted
0.2.3 archive (SHA-256
`9f7d35abb29fbb182034f055224d9136e571d4091ed208f19443c169d9cff7d1`)
passed the burst replay, filtered wheel, large repository interaction and
100k repository search checks. The burst replay returned the correct
commit with three detail replies. Four search unit tests and 22 focused
renderer checks across Chromium and WebKit passed.

Full Git search is separate from the loaded-row filter. Across eight
repeats, typing feedback was 3.5 ms median and the first complete result
page took 661 ms. All 414 matches were verified. There is no before/after
claim for this workload. One cold-process interaction run per size measured
uncached workspace switches at 220/232 ms and cached returns at 90/88 ms
(20k/100k). Prioritize the uncached transition over warm tabs.

## Second execution — workspace, keyboard and search

Compared the previous 7ec8147e archive above with 1822589a plus the workspace
and focus changes (trial SHA-256
`9ddd5070e4d6767e6f6eedcee91b60c48e11178a2687aa3f95b77f76e1a6946b`).
Ten alternating pairs per workload on private Xvfb/WebKitGTK. Each probe
exercised one change: switching did not use arrow navigation, and the
keyboard workload did not switch workspaces. These are medians, not p95s
or presentation times. Local receipts, source delta, drivers and logs are
under `test-results/perf-cycle3/` (ignored).

| Native measure | Baseline | Trial |
|---|---:|---:|
| Uncached workspace, 100 → 20k commits, correct HEAD in DOM | 149.5 ms | 105 ms |
| Cached return | 24.5 ms | 25 ms |
| Last of 40 arrow events to handler | 345.5 ms | 263 ms |
| First event to final unique file DOM | 1,707 ms | 1,623 ms |
| Last handler to final unique file DOM | 73 ms | 73 ms |

All ten uncached switches improved. The baseline mounted the welcome
launcher on each switch. The trial showed saved-checkout progress instead,
with a manual launcher escape and automatic fallback on failure. In a
separate **single** large-repository interaction run per package, uncached
20k/100k times were 228/223 → 159/156 ms. This heavier scenario remains
above 150 ms; do not substitute the focused fixture for it.

For arrows, move focus after the scoped render without waiting for another
frame. Keep the selection and focus-owner guards. Eight pairs improved on
last-input delay. All 20 runs traversed the exact same 30 Down / 10 Up
sequence and finished focused on HEAD~20 with the right file. Median
detail replies stayed at two. Backlog is smaller, not eliminated.
One isolated-key diagnostic per build (20 measured keys each) showed a
trade-off: the first selection callback moved from 5 to 13 ms, still below
33 ms, while correct file DOM moved from 70.5 to 57 ms, still above 40 ms.
The first callback now includes the focus change.

### Loaded search

Cache name and email matches for one query, not for the lifetime of the
graph. Stop hashing after 512 distinct values. Continuing lookups in a full
map slowed Chromium on 100k unique identities from about 11 to 16 ms.
With the cutoff, that stress case took 11.4–11.5 ms vs 11.2–11.3 ms
(Chromium) and 86.5–87 ms vs 83–85.5 ms (WebKit).

On the previous four-query 100k fixture with 100 recurring authors,
WebKit medians fell from 81–84.5 to 40–41.5 ms, Chromium from 9.9–11.9
to 8.5–9.5 ms. Same two warm-ups and ten alternating samples per query;
matched counts agreed. Only the repeated-author filtering step met 50 ms.
This does not measure end-to-end search or change Git search.

### Startup and scrolling

A cold-process DOM-cost trace found no recorded slow layout reads during
the 130/155 ms gap from graph DOM to its first frame callback. The 21/23 ms
header width read started **after** that callback. This is not a CPU profile;
a delayed timer alone cannot distinguish rendering from scheduling.
Three paired startup pilots overriding virtual rows to `will-change: auto`
changed median process-to-frame from 684/675 to 765/668 ms (20k/100k).
Reject that change. Keep the 500 ms process target and 16.7 ms typical
wheel interval open. Next isolate work during the renderer's long callback
gap rather than modifying post-frame header measurement.

### Verification of retained changes

34 focused unit and 32 Chromium/WebKit checks passed. The rapid-repeat
test dispatches to the current focus owner between microtasks instead of
manually addressing the expected row. The clean d27075ed Debian build
(SHA-256 `a96b431d8e95dbd316121441c41ea50abfd00b850e8a9e96adb9d746f9a93c69`)
passed the native filtered wheel, large repository interaction, workspace,
single-key and burst checks. Single-run diagnostics, not paired estimates:
109 ms focused uncached switch, 172/170 ms heavy uncached, 92/97 ms cached,
14/60 ms isolated feedback/file, 332 ms last-key delay and four detail
replies. The wheel peak was 38 ms; that is not a typical interval.

On the trial archive, after 15 switches between three 20k tabs, the owned
process tree used 0.05% of one core over 60 seconds visible and 0.03%
over 60 seconds unmapped (document.hidden confirmed). Proportional memory
fell from 346 to 262 MiB visible and rose from 268 to 331 MiB unmapped.
This separate private display overlapped other build and test activity,
so shared-page accounting may vary. Repeat with private memory sampling on
an otherwise idle host before drawing leak conclusions. No polling change.

## Third execution — graph rows and hidden references

Baseline: d27075ed (archive above). Clean build: 743e0dc3, Debian
SHA-256 `1043a727425a2f982eb85eadb5bf855dfb978d1f4c1a18d5fe5f62492121ea27`.
Drivers, reports, source deltas and build receipts: local
`test-results/perf-cycle4/` (ignored). Timed tests used private
Xvfb/WebKitGTK and never the installed application.

### Attribution

On isolated arrows a zero-delay timer and the file reply both reached
JavaScript around 47 ms after input (20 measured keys). This does not
attribute all that time to Git. Diagnostic styles suppressing transitions,
making individual panels transparent or applying paint containment did
not produce a clear improvement. No CSS change shipped.

Avoid creating a reference group when there are no visible references.
With an empty query, bind text directly rather than running the highlight
pipe and creating a loop for each field. In the first ten alternating
pairs this reduced median last-key delay from 234.5 to 188 ms. Three
cold-process pilots per package did not show a startup benefit. The
retained version also shares subject rendering between stashes and commits.

For explicitly hidden reference panes, skip the list body even when the
saved disclosure is expanded. The heading and preference remain intact.
A renderer test hides, reloads and reopens Worktrees and checks both
the expanded state and the original list. 41 unit tests and 54 renderer
checks across Chromium/WebKit passed.

### Clean build comparison

Ten alternating pairs, reversing launch order each pair. The workspace
probe switches from 100 commits to 20k with 36 linked worktrees and the
Worktrees pane explicitly hidden, then checks a cached return. This is
not the default expanded-pane workload. All baseline runs mounted 37
hidden items and all candidates mounted zero. The keyboard replay uses
the same trusted 30 Down / 10 Up sequence and exact destination file as
above. Do not compare absolute times between cohorts.

| Median, ms | Baseline | Clean build |
|---|---:|---:|
| Uncached switch, hidden Worktrees | 142.5 | 130 |
| Cached return, hidden Worktrees | 54.5 | 45 |
| Last key to handler | 396 | 308 |
| First key to confirmed final file DOM | 1,758.5 | 1,667.5 |

The uncached switch improved in eight pairs, tied once and regressed
once. Last-key delay improved in only five pairs. All 20 runs visited
the exact expected rows and finished on the right file with focus intact.
Keep the simpler no-query rendering path, but treat the keyboard timing
as inconclusive. There is still input backlog.

Separate diagnostics (one launch per build per scenario, **not** median
decisions): process-to-graph callback 732/735 → 690/716 ms and uncached
default large workspace switch 182/159 → 152/156 ms (20k/100k). Isolated
selection/file feedback was 14/57 → 13/59 ms (20 measured keys each).
The 500 ms process, 150 ms default switch and 40 ms file goals remain open.

Ten paired 20k filtered wheel launches confirmed the new median and count
against the raw timestamps. Median per-run callback interval was 19.5 →
20 ms, peak 36.5 → 35 ms, and first wheel to grown frame 41 → 39 ms.
These mixed changes do not demonstrate smoother scrolling or meet the
16.7 ms goal. Next measure renderer layout and paint separately from IPC
delivery on the same display; do not infer a Git bottleneck or prefetch
additional commits from callback delays.

## Fourth execution — component styles and commit inspection

Baseline: 743e0dc3, archive above. Native measurements used extracted,
SHA-256-pinned Debian packages on private Xvfb/WebKitGTK. Local probes,
build identities and raw reports: `test-results/perf-cycle5/` (ignored).

### Why the inspector waited

The zero-delay timer and the inspection reply arrived at almost the same
time. To separate rendering work from that wait, instrument the callbacks
scheduled for the first frame after a trusted arrow. Read document geometry
immediately after each callback in a diagnostic run only. A read after the
workspace update took about 20 ms, even though the callback itself took
only a few milliseconds. This measures forced style/layout work, not
paint or the exclusive cost of the geometry API.

Observing document head mutations showed 22 removals and 22 insertions of
the signature stylesheet for 22 isolated keys. A diagnostic retaining styles
reduced the forced read to about 2 ms. Broad containment, changing the grid
row sizing and suppressing redundant scrolling did not show a similar win.
Do not globally retain styles: some lazy components have unscoped rules.

Keep only the lazy signature component mounted across ordinary commit
reads. A null value immediately clears the displayed verdict, signer and
key. The first result still triggers lazy loading. A delayed chunk test
caught a missing loading indicator in the initial trial; the retained
implementation uses the loading block, not a pre-trigger placeholder.

### First comparison

Trial archive `7bb9f2aa7c23c40d8d6b006177edc437feeb6e5fa3c8084d1116fd27d8588327`
(d892b8a4 with the signature patch before the loading correction). Ten
alternating pairs, no forced layout instrumentation. On each launch,
send eleven Down and eleven Up keys, wait for the corresponding unique
file each time, and exclude two warm-ups. Median of launch medians:
selection stayed at 13 ms; file confirmation fell from 57 to 36.25 ms.
Every pair improved. A separate 40-key burst comparison saw median last
event delay change from 302 to 242 ms, improving in six pairs. One trial
reached 684 ms. Do not claim that backlog is solved.

### Graph and clean package

In the workspace probe three graph stylesheets disappeared and were
reinserted when the repository changed. Use the existing working-tree
viewport pattern for the three display-only hosts and put the virtual
container's geometry beside its existing row rules. A head observer
confirmed those three stylesheets no longer cycle. In contrast, a filtered
wheel probe observed no stylesheet changes during the burst itself.

Compare the signature trial with clean 200485bb, Debian SHA-256
`f62932cc99a27e7847927829d8ead4666ea2faeb388ef213441826fed092c042`.
The loading correction is also present but the following workloads don't
open signature details during the timed switch or wheel delivery.

| Median, ten alternating pairs | Signature trial | Clean build |
|---|---:|---:|
| Uncached 100 → 20k workspace switch | 117 ms | 106 ms |
| Cached return | 22.5 ms | 25 ms |
| Sum of both measured waits per launch | 140 ms | 131.5 ms |
| Typical 20k filtered wheel callback gap | 21 ms | 20 ms |
| Peak wheel callback gap | 38 ms | 38 ms |
| First wheel to grown frame | 39 ms | 40.5 ms |

The uncached switch improved in nine pairs. Cached returns improved in
only one pair. Retain the graph change for the larger uncached and combined
benefit, not as a cached-switch or scrolling improvement. The 16.7 ms goal
remains open. A callback is not compositor presentation.

### Verification against the original baseline

A fresh ten-pair comparison of **743e0dc3 versus 200485bb**, independent
of the signature trial, repeated the isolated-arrow protocol. Median of
launch medians: first selected row **14 → 13.75 ms**, correct changed
file **61.75 → 37 ms**. All ten pairs improved for the file and nine
candidate launch medians were below 40 ms. The median goal is met on this
fixture, not a guarantee for every event or a first-open measurement.

One cold-process diagnostic per package recorded process-to-first-graph
callbacks of 724/758 → 716/715 ms (20k/100k). One large interaction suite
per build recorded uncached switches of 157/160 → 178/190 ms. Neither
measurement meets the target. These are single runs, not evidence that
the lightweight switch result transfers to the large workload.

To check the graph change under more load, repeat the focused switch
with 64 fixture branches and 37 expanded worktrees in the 20k destination.
Ten pairs, signature trial → clean build: 178.5 → 177 ms uncached (six
wins), 72 → 73 ms cached. The combined median was 251 → 250.5 ms.
This is effectively flat. Next isolate reference-list construction with
the same visible entries. Do not hide panes or sacrifice keyboard access
to hit 150 ms.

41 focused unit tests passed. Chromium and WebKit passed 42 checks for
the corrected inspector and 40 for graph interactions (overlapping suites).
The native wheel, selection, burst, startup and workspace probes passed.
The custom probes reuse native session setup, not the wrapped-diff workload.

## Fifth execution — reference lists and keyboard scrolling

Baseline 200485bb, archive above. Local probes, package receipts, exact
source deltas and logs: `test-results/perf-cycle6/` (ignored). All timed
workloads used private Xvfb/WebKitGTK and pinned extracted Debian archives.

### Rejected experiments

- In a 20k destination with 64 extra branches and 36 linked worktrees,
  the repository reply took about 26 ms. The next 53 ms led to graph DOM
  and another 76 ms to a frame callback (medians of three probes). With
  Local and Worktrees collapsed the switch went from 155 to 122 ms. This
  diagnostic changes visible content; do not use it as an optimization.
- That fixture had 270 icon hosts. Four alternating pairs moving the icon
  host style into the global stylesheet yielded mixed results: uncached
  156.5 → 160.5 ms, cold process to graph at 20k 687 → 669 ms and 100k
  665 → 677 ms. Keep scoped icon styles. Small CSS pilots of offscreen
  worktree containment and alternate list layout did not establish a win.
- An arrow-window trial reused half the existing overscan before moving
  the rendered window. Across ten pairs, last-key lag increased from
  215.5 to 227.5 ms and final file time from 1,573.5 to 1,586.5 ms.
  The change was discarded. Never infer faster interaction from a lower
  number of row creations alone.

### Retained: stable hover during keyboard scrolling

Arrow navigation sets the render offset before the browser delivers
the scroll event. The existing handler therefore missed movement under
a stationary pointer. Reuse the wheel/scrollbar hover deferral only
when an arrow actually changes the offset. Keep the virtual window,
scroll distance, focus and inspection timing unchanged.

Clean Debian build 6c0c129f, SHA-256
`29a1bdbaf28292f04817c9484e2de2fa8a4224588e6347ef03b22f08ce472d11`.
In a separate trusted input trace, the first highlighted OID changed
during downward scrolling on the baseline. The new build kept the same
OID until scrolling settled, then highlighted the row under the pointer.
50 Chromium/WebKit checks passed, including hover resumption and a
75 Down / 55 Up focus and visibility test.

Ten fresh alternating pairs on the 40-key fixture: last input delay
245.5 → 232.5 ms, first input to correct file 1,603 → 1,590.5 ms.
Both had two detail replies at the median. All runs traversed the exact
expected rows and ended on HEAD~20 with the right file and focus.
Only four pairs improved on last input delay. Retain the interaction
fix, not a latency claim.

Single-launch diagnostics, not paired median decisions: isolated file
confirmation was 35 ms on both packages. On the retained build the
filtered wheel median/peak was 19/37 ms, the focused heavy uncached
switch took 147 ms, and process to graph callback was 695/677 ms
(20k/100k). Do not mark the 150 ms goal met from one switch. Next
separate the cost of growing the graph from the cost of scrolling it
by repeating the burst over an already paged and settled window.

## Cycle 7 — history growth and repeated arrow input

Repeat the 3,035-commit fixture on a private display with trusted Down ×30,
Up ×10 at 33 ms intervals. Focus HEAD with the pointer stationary. Start
after three frame callbacks. Count commit-panel preference writes and
history replies, verify each key's source OID and require focus, selection
and the unique file on HEAD~20. Input delay here means event timestamp to
the capturing keydown listener, not presentation time.

### Does fetching a page explain the backlog?

Four diagnostic pairs on 6c0c129f, normal first then preloaded. For the
second launch scroll to the end, wait for the list height to grow, return
to the top and wait for HEAD. Both start with 41 mounted rows. The normal
run appended 160 commits during navigation; the preloaded run appended none.
Median last-key delay was 217.5 vs 173.5 ms. Median delay growth from key
17 to 40 was 160.5 vs 112 ms. The page reply itself took 12 ms at the
median. Preloading changes both timing and the starting graph, so this
does not isolate the cost of the Git read. Keep pagination demand-driven.

### Avoid redundant inspector preference writes

9eab7441 skips opening an already visible inspector for plain arrow
selection. A hidden panel still opens and persists its state once.
The Debian package SHA-256 is
`bacd90fdc2be4da0ac7a4e6cfc8ae189cec70257e10fcd0a3b25b8eebd8c62f2`.

Ten alternating pairs against 6c0c129f with normal pagination:

| Per launch | Baseline | Updated |
| --- | ---: | ---: |
| Panel preference writes, every run | 40 | 0 |
| Median inspection replies | 2 | 2 |
| Median last-key delay | 214.5 ms | 163.5 ms |
| Median first input to correct file | 1,574.5 ms | 1,523.5 ms |

Only five pairs improved on last-key delay, and the updated build ranged
from 118 to 386 ms. Retain the deterministic reduction in synchronous
storage calls, not a latency claim. All 20 runs visited the expected
rows and ended with correct focus and file.

52 focused Chromium/WebKit checks passed, including reopening a closed
inspector and keeping focus through reversal. In a single isolated-key
launch per package, median file confirmation was 34.5 vs 39.5 ms.
That is too little evidence to assess a change in isolated latency.

### Crossing the viewport edge

Four alternating pairs on 9eab7441 with history already loaded. Compare
the usual burst with Down ×15, Up ×5, then twice Down ×5 and Up ×5.
Both send 40 keys, with two median inspection replies and no page loads.
Within the viewport, median last-key delay was 18 ms versus 183.5 ms
with scrolling (0 vs 13 median scroll events). The scrolling case was
slower in all four pairs. Treat near-zero readings within a few milliseconds
of zero as timestamp noise. The control changes reversal frequency and
destination, so it is directional, not a pure scroll-cost estimate.

Next measure layout and rendering on keys 18–30 while preserving one
visible, focused row per key. Prioritize this over speculative page reads
or changing the inspection debounce. The no-growing-backlog goal remains open.

## Cycle 8 — selection feedback during keyboard scrolling

Instrument the same 40-key native run as cycle 7. Record the time inside
the list's scrollTo call, the focusin event and the first frame callback
after each captured keydown. Compare keys 4–16 with keys 18–30, which
move the viewport. The callback is not a measurement of painted pixels.

Four preloaded launches per diagnostic, alternating order:

| Temporary style override | Last-key delay | Delay growth, key 17 to 30 |
| --- | ---: | ---: |
| None | 117 ms | 54 ms |
| No graph edge filters | 139 ms | 53 ms |
| No transitions on rows or descendants | 35.5 ms | 18 ms |

Keep the SVG filters. Do not extrapolate the broad transition result
to ordinary pagination: in four pairs with pagination, limiting the
change to the row background and action opacity while the list has focus
gave 175 vs 174 ms last-key delay. The 100 ms fades can outlive three
keys at 33 ms spacing. Test visible feedback separately from throughput.

With motion enabled the first callback after Down showed the correct
selection but action opacity 0 in Chromium and 0.605 in WebKit. The
updated first-frame test requires full opacity while inspection is
still pending. Both engines passed with the scoped change, including
the other focus, hover, virtualization and scroll checks (52 total).

### Rejected: suppressing both fades across the focused list

Package ab1384b7 made the selected action fully opaque at 40/40 first
frame callbacks versus 0/40 in a separate baseline trace. But in ten
alternating pairs against 9eab7441 last-key delay went from 263 to
317.5 ms (only two wins), time to the correct file from 1,622.5 to
1,681.5 ms and median inspection replies from two to three. Both arms
slowed during the run. Do not retain the list-wide rule or infer that
removing transitions in general makes the graph faster.

### Rejected: narrow the change to the selected action

Keep the row background, hover and outgoing fade. On the newly selected
action only, let opacity change immediately while retaining border,
background and text color transitions. This changes neither the graph
window nor the history request or keyboard handling.

Both browsers passed all 52 checks. In a separate native trace 6e4df92b made the
button fully opaque on 40/40 first callbacks (baseline 0/40). Both had
focus on the selected row on all 40 callbacks. Button opacity transitions
fell from 85 to 45; background transitions stayed at 93. This is a
rendering observation, not an input latency win.

| Ten alternating pairs, medians | 9eab7441 | 6e4df92b |
| --- | ---: | ---: |
| Delay at key 17, before scrolling | 64 ms | 120.5 ms |
| Delay growth from key 17 to key 30 | 114.5 ms | 133 ms |
| Last-key delay | 263 ms | 346 ms |
| First input to correct file | 1,622 ms | 1,706.5 ms |
| Inspection replies | 2 | 2 |

Only one pair improved on last-key delay. All runs traversed the expected
rows with correct final focus and file. In single-launch checks isolated
keys reached the file in 36 ms on both packages and peak filtered wheel
gap was 35 ms on both. These checks would have missed the regression.

During scrolling, median time in scrollTo was 5 vs 4 ms and keydown to
focusin was 15 vs 14 ms. Despite this, the input queue grew faster.
Do not optimize the synchronous handler based on these timings alone.
Keep the previous transitions. Next separate time between callbacks
from time spent processing input, using a fixed-cadence within-viewport
control and recording frame intervals alongside the key event timestamps.
Compare only within each run set, not against other cycles' host loads.

Package SHA-256 values for the rejected trials:
- ab1384b7: `18e04636452f328453fae4948d45e0ab5648cab05a77544c03ca93f29f6ca883`
- 6e4df92b: `c258c82d340740ce856fa47b6e2022aeb4faacfc6e79514c9d7dcc259779da2e`
