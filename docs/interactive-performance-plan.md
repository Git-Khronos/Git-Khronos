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

## Cycle 9 — bounding graph work (2026-12-17)

This comparison uses extracted Debian archives on private Xvfb/WebKitGTK,
ten pairs per workload in alternating order after one excluded warm-up per
archive. Baseline `b08138c5` is the [qualified terminal package](performance-consolidation.md#bounded-parse-window)
(`a1b346f31333105e3f157d402a387b21509b6914db7d2325e6651cd5847a3932`).
Graph-only runtime change on that revision:
`35ca6fccc990a608e1662155a7858bfa103a9721718a6f779406a598b0a38156`.
The reduced window keeps half a viewport of spare commits above and below,
at least 12 on each side when available. It does not change the history
extent, page size, wheel destinations or focus model. The same 40-key
fixture started with 32 rows instead of 40 (including the worktree row).

| Per-launch metric, ms | Baseline median [range] | Smaller window median [range] | Pairs improved |
|---|---:|---:|---:|
| Filtered wheel, median frame gap | 20 [18–25.5] | 18.5 [18–22] | 6/10 |
| Filtered wheel, peak frame gap | 41 [36–49] | 32.5 [30–39] | 10/10 |
| Last-key backlog | 392.5 [142–1134] | 304.5 [141–1161] | 6/10 |
| First key to correct file | 1751 [1500–2495] | 1666 [1500–2523] | 6/10 |
| Heavy workspace, first visit | 170 [142–215] | 160 [133–233] | 6/10 |
| Heavy workspace, return | 71.5 [39–95] | 67 [60–80] | 6/10 |
| Cold process to graph, 20k | 726.8 [693–796.6] | 726.7 [669.6–1004.2] | 6/10 |
| Cold process to graph, 100k | 766.9 [689.6–853.2] | 691 [663.2–900.9] | 7/10 |

Retain for the reduction in mounted rows and peak wheel gaps. Every arrow
trace traversed the expected OIDs and ended focused on HEAD~20 with the
correct file. A four-pair pilot scrolling synchronously before row updates
saved time inside scrollTo but did not improve backlog; discarded. Earlier
style and focus pilots overlapped toolkit acceptance and are not timing
evidence. The new measurements use the cycle 8 keyboard protocol, 20k wheel
with both filters, and 64 extra branches and 36 linked worktrees in the
20k workspace. The startup runs used the cold-process flags in the
consolidation report. Graph DOM to frame callback fell from 151.5/153 to
137.5/137.5 ms at 20k/100k. Shared-host variation is large; no p95,
physical paint or consistent keyboard/startup speedup claim. The 16.7 ms
frame, 150 ms heavy switch and 500 ms startup goals remain open.

### Foreground work during terminal bursts

The graph build above is the control for this comparison. With all tabs
using the full burst window, each parser can schedule a queue of writes
on the same renderer thread. The combined package limits an inactive,
hidden or minimized terminal to two pending batches before the next read.
Already accepted output drains normally. The visible active terminal
keeps the existing burst window; native FIFO size and EOF ordering did
not change. Package SHA-256:
`f9caa9ba459faa789d0684c3b7f8e183d6267d9c37ba9da4557ae1ba35465385`.

Ten alternating pairs plus excluded warm-ups. Each fresh process starts
three background producers (10 MiB each) and schedules a fourth, active
terminal's short command at 150 ms. Verify the four exit states and the
distinct final markers on selecting each tab. The short response includes
shell and Python startup. These are frame callback observations, not paint.

| Median ms [range] | Full windows | Two pending background batches |
|---|---:|---:|
| Timer lateness | 48.5 [37–67] | 16.5 [4–44] |
| Actual submission to foreground reply | 155.5 [126–193] | 114 [71–161] |
| Scheduled time to foreground reply | 206 [169–242] | 126.5 [80–205] |
| Peak frame callback gap | 66.5 [45–83] | 60 [36–67] |
| All four terminals ended | 1198.5 [1034–1504] | 1454.5 [1158–1653] |

This favors foreground latency (nine paired wins) over background
completion (nine losses). A separate one-batch attempt increased median
completion time by 38%, versus 21% here. Do not treat this as an aggregate
throughput win. The pinned `terminal-batches` suite now records the same
workload after the single-terminal checks in `terminalConcurrent`; that
diagnostic is not a fresh-process comparison.

### Resource and watcher check

On the combined archive, switch through three owned 20k repositories
150 times, confirming the destination path and sampling the application
process tree every 15 switches. Private clean + private dirty + SwapPss
rose from 180.7 MiB at switch 15 to 211.2 MiB at switch 150. It fell to
187.2 MiB after 60 seconds visible and 181.7 MiB after another 60 seconds
unmapped. CPU over those intervals was 0.17% and 0.07% of one core.
Samples showed three processes and 111–112 open file descriptors. After
remapping, an external file addition and removal appeared and disappeared
in the changes list without a manual refresh. This is not a long soak,
a peak-memory measurement or proof that the app never leaks.

### Combined package checks

With compilation and other suites stopped, the original one-MiB audit
on the cycle baseline versus the combined build (ten alternating pairs,
one excluded warm-up each) delivered 10.31 [6.49–10.75] versus 10.20
[7.35–10.75] MiB/s. Parsed exit took 174.5 [169–253] versus 169.5
[153–233] ms. All payloads matched; all producers were reaped and the
observed callbacks released. This is a regression check, not an additional
single-terminal speedup. The separate correctness run during compilation
reported 5.26 MiB/s, not a comparable timing trial.

Local checks passed: contracts and desktop static checks, 468 renderer
unit tests, 132 Chromium and 132 WebKit graph/terminal cases, and pinned
native suites for toolkit operations (151), terminal restart (22) and
terminal batches (3). The lifecycle index now includes both binary reads.
Failed terminal mounts and their retries check the native registry and
observed PIDs, not a legacy exit event that binary sessions do not emit.
The separate legacy test still checks exactly one exit after output.

## Cold startup follow-up — 2026-12-17

Use the combined graph and terminal build above, not a clean build of
`b08138c5`. Extracted Debian SHA-256:
`f9caa9ba459faa789d0684c3b7f8e183d6267d9c37ba9da4557ae1ba35465385`.
Run native `large-repo-performance` with `--headless --diagnose-startup
--performance-cold-process --startup-only`, package and expected SHA-256.
Private Xvfb, WebKitGTK, 1632 × 918 CSS pixels at 1×. Fresh processes,
not cold OS caches. Frame callbacks are not physical presentation.

The 15 stock controls from the five three-pair pilots below used
64 extra branches and 36 linked worktrees. Medians [range] in ms:

| From launch | 20k commits | 100k commits | Goal |
|---|---:|---:|---:|
| Window mapped | 122.4 [117–147] | 124.1 [120–135] | 100 |
| Graph callback | 638.5 [628–775] | 642 [632–693] | 500 |
| First file callback | 767.5 [746–989] | 770.2 [757–830] | 650 |

Repository open took 23/23 ms. Activation to graph DOM took 116/115 ms,
then 120/119 ms to the graph callback. Status dispatch followed that
callback by 21/21 ms. These are medians of intervals per launch. Even
eliminating repository open would not close the gap; do not add a
persistent repository cache on this evidence. A separate 1,000-dirty-file
check in reverse size order recorded graph 629/635 and file 767/777 ms
(20k/100k, one observation each).

### Screening decisions

Each row compares only its own alternating controls, three pairs per
size. Pilot medians in ms, 20k / 100k. Do not rank different controls
against one another or infer tail latency.

| Trial | Graph before → after | First file before → after |
|---|---:|---:|
| Import workspace before Angular bootstrap | 644 / 643 → 643 / 661 | 769 / 774 → 767 / 769 |
| Request experimental early status | 634 / 639 → 634 / 661 | 751 / 770 → 765 / 764 |
| Fixture without linked worktrees | 690 / 647 → 635 / 637 | 824 / 771 → 758 / 768 |
| Start normal metadata read at graph DOM | 635 / 634 → 646 / 649 | 763 / 759 → 730 / 729 |
| Start normal metadata read at graph frame | 715.5 / 678.5 → 665.5 / 722.9 | 860.5 / 803.5 → 808.5 / 861.9 |

- The import trial passed 39 Chromium startup cases, lifecycle checks
  and production build checks. Its archive was
  `99ab16976e7114c910824a6a60266070733d443ecac82d74f376195b71dfe8e2`.
  Reverted: earlier import start did not translate into earlier readiness.
- The opt-in status experiment changes the read, not the initial timer.
  Keep it off. Removing all linked checkouts changed the workload, not
  just the sidebar. Graph improved in only one 20k pair. Do not hide
  content or infer a virtualization benefit from this. A scratch Python
  module shadowed the standard signal module; exclude the aborted runs,
  clean up their private processes, rename the module and repeat the pairs.
- The last two diagnostics used the original metadata callback with the
  experimental flag off. In the harness, race its first 150 ms timer
  against graph DOM observation or the next animation frame. Honor
  cancellation and run the callback at most once. At DOM, the file won
  all six comparisons but the graph lost five. At the frame, results
  reversed direction between sizes. Neither warrants a scheduling change.

Stop here rather than qualifying an inconsistent candidate. Next capture
a renderer CPU trace separating script, layout and rendering between
repository activation and the graph callback. Recheck any resulting
candidate against both milestones on the same display before running a
larger series. These diagnostics do not establish a platform limit.

## Cold startup — locating forced layout (2026-12-17)

Same pinned combined build, private WebKitGTK display and 20k/100k
fresh-process protocol as above. Add the DOM, process CPU, graph model
and status timer diagnostics for attribution only. The new
[probe fields](linux-acceptance.md) do not require a different app build.

### Why the graph callback waits

The old DOM diagnostic missed scroll position getters. Across two
restores per size the first commit list `scrollTop` read in
`updateGraphViewport` took 91–96 ms, starting within 1 ms of observing
the rows. Graph DOM to frame was 117–127 ms. The getter is where WebKit
pays for pending rendering work, not necessarily its cause. In separate
trials reading computed color there took 91–104 ms and a subsequent
bounding rectangle took another 4–5 ms. The first read may itself
include layout. These costs overlap and must not be added together.

In six unmodified restores with CPU sampling, inside the DOM-to-frame
interval the WebKit main thread recorded 99.8–127.7 ms of runtime over
100.6–125.9 ms sample spans, with under 0.1 ms of runqueue wait.
These samples suggest CPU work rather than scheduler starvation. They
are not full-interval CPU totals or a breakdown by WebKit function.

### Rejected changes

- Limiting branch row query containers to rows with aligned locations:
  the graph callback won only one of three pairs at each size. Keep
  existing layout behavior.
- Relying on initial ResizeObserver delivery instead of also measuring
  in a microtask: 37 Chromium checks passed. Three paired pilots cut
  median DOM-to-callback from 123/126 to 98/95 ms. But a separate
  geometry check found 28 instead of 32 initial commit rows and the
  header had not accounted for the 8 px gutter. At the second callback
  the two builds agreed. The change moved work past the measurement
  boundary. Discarded archive:
  `0e76391c5be38cb3d4f42720b0e475c8cfa32cc46bc0bc00c1d566cba39cd99e`.

### Use the expanded graph layout's actual default at startup

The startup graph column was initialized to 110 px, then loading graph
preferences selected the expanded layout's 112 px default even without
a stored preference. Initialize it from the same layout instead. Compact
mode and stored widths still take precedence when loaded. No change to
viewport measurement, status scheduling or saved preferences.

The extracted candidate archive was
`cf6201d5093ed464979761bb545a1db83fa161dfe916c06266848792fb522da8`.
In separate geometry checks at both sizes the first two graph callbacks
had 32 commit rows, a 1007 × 772 list and 1644 px scroll height in each
build. Graph/message headings went from 110/456 to 112/454 px in the
control and stayed at 112/454 px in the candidate. A separate profile
confirmed the graph separator value stayed 112 through the file callback.
The control's 17/16 ms post-graph header width read no longer appeared
among reads taking at least 4 ms. The initial 89/94 ms scroll position
read remained. This fixes a redundant update, not the initial layout.

Ten alternating pairs including the three screening pairs, excluding
warm-ups and profiling. Times in ms, median [range]. The last interval
is calculated per launch, not by subtracting medians.

| Metric | Control | Correct initial width | Pairs faster |
|---|---:|---:|---:|
| Launch → graph, 20k | 632.9 [627–655] | 635.7 [628–645] | 4/10 |
| Launch → graph, 100k | 629.0 [622–663] | 639.1 [627–710] | 3/10 |
| Launch → first file, 20k | 755.9 [751–782] | 746.5 [736–756] | 10/10 |
| Launch → first file, 100k | 755.6 [748–793] | 749.6 [737–821] | 6/10 |
| Graph → first file, 20k | 124 [122–127] | 111 [108–116] | 10/10 |
| Graph → first file, 100k | 127 [123–130] | 110.5 [109–112] | 10/10 |

Retain for stable initial geometry and less work after the graph. The
expanded layout fits two lanes at 110 px versus three at 112 px. This
is **not** an earlier graph callback: its median rose 2.8/10.1 ms.
Time from status reply to file callback fell from 60.5/61.5 to 46/46 ms.
The 100k absolute file result is mixed. Neither launch target is met.
Next investigate initial graph binding and layout without reducing lane
capacity, omitting rows or deferring measurement until after the callback.

### Rejected: skip reference lists until the sidebar first opens

When restoring with the left panel hidden, or starting at a narrow width,
the candidate mounted six reference lists on first open. After that, hiding the panel
keeps the lists mounted to preserve scroll and in-progress edits. This moves
work to first open; it does not change the default panel preference.

Compare the corrected-width archive above with
`d4367b9e24d72afcaa56aeaadab0addb8f3d5484573015a159db3113c4a172cc`.
Six alternating pairs per size, fresh processes, Xvfb 1632 × 918 at 1×.
Seed `git-khronos.ui.left-panel=false` alongside the persisted repository
before restart. After the file callback, both builds had 33 elements matching
`.commit-row`; sidebar descendants dropped from 1,017 to 106 in every run.
Times are launch-to-callback medians in ms, not physical presentation.

| Hidden panel | Control | Deferred | Pairs faster |
|---|---:|---:|---:|
| Graph, 20k | 604.7 | 583.2 | 6/6 |
| Graph, 100k | 620.0 | 591.5 | 6/6 |
| First file, 20k | 714.3 | 686.5 | 6/6 |
| First file, 100k | 728.5 | 696.1 | 6/6 |

Repository activation to graph DOM fell from 114 to 95 ms at 20k and
112.5 to 94.5 ms at 100k. Neither launch target is met.

**Do not ship this trial.** With the default visible sidebar, the candidate
won only 3/10 alternating pairs at each size for both callbacks. Median
paired penalties for graph/file were 10.2/10.1 ms (20k) and 8.7/9.8 ms
(100k). Launch variance began before sidebar binding, so these results
do not establish causality, but they fail the default-layout guard.
All 20 focused Chromium and WebKit checks passed, including reopening
a scrolled list and keyboard focus at narrow widths.

A separate visible-list experiment used the initial section height instead
of the maximum to estimate the local branch window. It removed 161
descendants but had mixed private-display results and failed to improve
both sizes over six main-display pairs. Reverted both experiments.
Next isolate the default-layout cost from process-launch variance by
comparing repository-active to graph DOM and graph DOM to callback
alongside the full launch metrics.

## Cold startup — overlap desktop capability discovery (2026-12-17)

Use the corrected-width archive above as control. Cold processes with
the same branch/worktree fixture, not cold filesystem caches. In 20
previous private-display controls per size (the visible reference-list
and sidebar trials), the 20k/100k medians were 125.5/112 ms to bind the
graph after activation, 123/120.5 ms from graph DOM to its frame callback,
and 74/72 ms from workspace creation to starting the repository read.
The read itself took 24/23 ms. Do not trade restoration correctness for
a persistent snapshot to optimize that short read.

In a separate diagnostic, hide regions at graph DOM, then restore one at
a time and force a style read. The largest incremental costs were the
virtual graph rows (23/20 ms), chrome (18/23 ms) and local branches
(18/18 ms). These estimates are order-dependent, not additive. The
graph model took 2/2 ms in separate profiled launches. A scratch
`contain: layout style` override on virtual commit rows preserved first
geometry but won just 1/3 and 0/3 paired graph comparisons. Discard it.

The shell now starts the desktop system-info request while loading the
workspace and warms the inert incoming-links module. No controller is
created by preloading. The existing listener, policy and restoration
sequence stays in the service. Importing the contracts barrel into the
shell exceeded the workspace budget by 1,507 bytes. Use the existing
typed dispatch entry directly instead: 304,105 initial bytes, 1,397,835
workspace bytes, unchanged limits. Request-only pilot graph wins: 1/3
at 20k and 2/3 at 100k. Results below include the module preload.

Extracted Debian SHA-256:
`76e0bf08a84671f0d945711f96345e41a83cafcb2c037abde11dcfe829229963`.
Medians in ms, fresh-process launch to animation callback. Ten alternating
private pairs per size (1632 × 918 at 1×), four alternating WSLg pairs
per size (1920 × 1187 CSS px at 1.3×). Exclude warm-ups and profiles.

| Display / milestone | Control | Overlap | Pairs faster |
|---|---:|---:|---:|
| Private graph 20k | 654.1 | 643.0 | 8/10 |
| Private graph 100k | 649.2 | 633.4 | 10/10 |
| Private first file 20k | 766.0 | 757.5 | 6/10 |
| Private first file 100k | 762.0 | 746.9 | 9/10 |
| WSLg graph 20k | 919.8 | 907.7 | 2/4 |
| WSLg graph 100k | 912.0 | 883.7 | 4/4 |
| WSLg first file 20k | 1058.8 | 1046.7 | 2/4 |
| WSLg first file 100k | 1028.0 | 1019.1 | 3/4 |

Workspace creation to activation improved in every pair (median paired
saving 14.5 ms at each size on Xvfb). The first two callbacks in separate
geometry checks retained 32 commits, 1007 × 772 viewport, 1644 px scroll
height and identical column widths. End-to-end WSLg 20k results are mixed.
Neither the 500 ms graph nor the 650 ms first-file target is met.

### ResizeObserver retry with an initial viewport estimate

Isolate this change against the overlap package, not the earlier control.
The trial uses the CSS desktop chrome heights to estimate list height,
seeds the 8 px classic WebKit scrollbar when supported outside forced
colors and relies on initial ResizeObserver delivery instead of forcing
layout in a microtask. Extracted Debian SHA-256:
`0398cdaadadf199c3578e8582a7c9970ad58afaa5c5470d12d542e15052d37a3`.

Before timing, compare both initial callbacks at both history sizes.
Private geometry stayed at 32 commits and 1007 × 772; WSLg stayed at
40 commits and 1295 × 1042. Scroll height (1644 px) and all measured
heading widths matched the respective controls.

Ten private alternating pairs per size, launch medians in ms:

| Milestone | Overlap | Observer trial | Pairs faster |
|---|---:|---:|---:|
| Graph 20k | 645.7 | 617.3 | 10/10 |
| Graph 100k | 659.0 | 622.4 | 7/10 |
| First file 20k | 759.2 | 740.3 | 7/10 |
| First file 100k | 764.0 | 748.4 | 7/10 |

DOM to graph callback fell from 121.5/127.5 to 97.5/96.5 ms.
Activation to file callback also fell from 348/356.5 to 336.5/343 ms.
This does not show that the full synchronous layout cost vanished.

**Do not retain the observer trial.** In eight alternating WSLg pairs
per size, graph medians moved from 880.6/854.3 to 873.1/855.3 ms
(4/8 wins each); files from 997.7/987.3 to 1007.5/982.5 ms (3/8 and
4/8 wins). Activation to file improved by 10/15 ms, but full launch
did not consistently improve. Some variance preceded activation.
Avoid relying on estimated gutter geometry for short histories, overlay
scrollbars and other layouts on this evidence. Retain the capability
overlap only. A future retry should use measured geometry and check the
first usable interaction, not just the callback.

## Structural renderer trial — eliminate per-icon Angular views

Use the verified capability-overlap build (checkpoint `bc5190c2`).
Control Debian SHA-256:
`079c027cda5cd001f2cf9cf2977d8333e7b535edcec49fffbec9916cd5fce79b`.
Candidate:
`fc91e0cf71979326836170a1f1a4b8dc4bee8bbf97dcb2eabffd70d9defff7e6`.

A separate element census at initial graph DOM found 253 icon hosts:
150 in the sidebar (74 worktree, 58 local branch), 62 in history and
36 in the chrome. This is before final viewport measurement. Keep the
same hosts, inputs and SVG shapes, but use a directive to mount a clone
of a complete SVG instead of a component view, static query and fragment
per instance. Do not share mounted nodes. The global host rule replaces
the component host style.

After the first file callback, both private-display fixtures matched
all 260 icons in document order, including SVG attributes, child geometry
and computed size, alignment, color and stroke. This is not pixel equality.
Both initial graph callbacks retained 32 commits with a 1007 × 772 viewport,
1644 px scroll height and the original column widths.

Fresh-process alternating pairs with the same 64 extra branches and
36 linked worktrees as above. Exclude warm-up and instrumented launches.
Times are medians in ms, not physical presentation.

| Display / milestone | Control | Directive | Pairs faster |
|---|---:|---:|---:|
| Private graph 20k | 626.0 | 612.8 | 9/10 |
| Private graph 100k | 627.0 | 614.6 | 7/10 |
| Private first file 20k | 737.9 | 721.8 | 9/10 |
| Private first file 100k | 737.0 | 727.0 | 6/10 |
| WSLg graph 20k | 885.9 | 863.1 | 3/4 |
| WSLg graph 100k | 860.4 | 859.9 | 2/4 |
| WSLg first file 20k | 1027.9 | 989.6 | 3/4 |
| WSLg first file 100k | 998.8 | 987.4 | 3/4 |

Private activation to graph DOM fell from 110/113 to 103.5/105 ms.
The main-display 100k graph result was flat and some launch variation
preceded activation. Do not attribute the entire elapsed difference to
icons or compare medians from different controls. Both startup goals
remain open.

### Worktree virtualization screening

With the directive build unchanged, compare the saved Worktrees disclosure
open vs closed in four alternating private pairs per size. After the file
callback, this removed 37 entries and 74 icons without changing the 32
graph or 12 local branch rows. Medians in ms (20k/100k): activation to
graph DOM 106/107 → 98.5/105, DOM to callback 120/118.5 → 108.5/107.5,
launch to graph 620.1/619.6 → 612.8/623.3 and launch to first file
737.1/735.1 → 720.8/736.8. Closing the section is a different layout,
not an implementation of virtualization. The mixed launch results do
not justify changing variable-height scrolling, tab order or focus return.
Keep the full list and saved disclosure preference.

## Cold startup — isolate the history scrollbar offset

Control: the icon directive archive above. Same paired cold-process
protocol and fixtures. Two initialization pilots preserved the first
two frames but did not consistently improve launch. Starting service
initialization just after workspace creation rather than during the
first Angular check brought system-info readiness forward by about
30 ms, but advanced repository open by only 5 ms (paired medians).
The graph won 1/3 and 2/3 comparisons at 20k/100k. Reusing the module
import promise as well gave 1/3 and 3/3 wins, with 20k first-file
median rising from 723.2 to 737.1 ms. Neither change is retained.

The commit-list shell receives a measured scrollbar width, used for
the right shadow and sibling marker rail. An instrumented launch
showed the inherited value changing from 0 to 8 px after rows were
bound. Override it on the list only, preserving the actual measured
values on the shell and header. A scratch style check observed shell,
list and header values of 8/0/8 instead of 8/8/8 px. No measurement
was removed. Separate geometry checks of the packaged change matched
both callbacks on both displays (32 private and 40 WSLg commits,
unchanged viewport, scroll extent and column widths).

Candidate Debian SHA-256:
`85f5f4d5c8e1f446f4e0aeade10db8b70d9d4283756bfd3bb6498d89d879d6a5`.
Medians in ms. Exclude warm-ups and instrumented launches.

| Display / milestone | Control | Isolated | Pairs faster |
|---|---:|---:|---:|
| Private graph DOM → callback 20k | 116.5 | 107.5 | 9/10 |
| Private graph DOM → callback 100k | 117.0 | 109.5 | 8/10 |
| Private launch → graph 20k | 618.9 | 606.9 | 9/10 |
| Private launch → graph 100k | 621.3 | 616.8 | 5/10 |
| Private launch → first file 20k | 730.0 | 715.0 | 8/10 |
| Private launch → first file 100k | 733.0 | 728.3 | 5/10 |
| WSLg launch → graph 20k | 942.3 | 886.9 | 3/4 |
| WSLg launch → graph 100k | 954.1 | 891.0 | 4/4 |
| WSLg launch → first file 20k | 1083.6 | 1070.8 | 2/4 |
| WSLg launch → first file 100k | 1088.7 | 1044.0 | 4/4 |

Retain for the shorter graph DOM-to-callback interval (also faster in
all eight WSLg pairs). Private graph DOM to first file also improved in
8/10 pairs at each size. The private 100k end-to-end result is mixed.
WSLg was noisy: the last 100k control took 437 ms just to map its window,
versus 209–220 ms in the other controls, and 2,426 ms to the graph.
Include it, but do not attribute all launch differences to the style rule.
The first scroll-position read still took 91/92 ms in the separate private
profile. The 500/650 ms launch targets remain open.

Interaction checks: 208 Chromium/WebKit cases passed, with two
Chromium-only scrollbar cases skipped on WebKit. The pinned 20k native
filtered-wheel scenario passed in both modes. Two additional paired
restores with 1,000 dirty files per size passed functional checks, but
the candidate was slower at 100k in both pairs. Window map alone varied
from 140 to 270 ms across the dirty runs, so repeat under controlled load
before drawing conclusions for that workload.

## Cold startup — restore the requested graph on the first frame

Base: the scrollbar-offset build above (85f5f4d5…). Candidate at
`bc5190c2` plus the working changes, Debian SHA-256
`27993c80501a7e4fdfe36434562c95dd15bb2aa7162e299418dd8a954d9d855d`.
All timings below are process launches to frame callbacks, not paint,
unless another interval is specified.

The old startup path awaited the repository-change subscription before
reading local graph preferences. On both private fixtures a storage probe
observed the column-order read **19 ms after** the graph callback. Move
the read alongside draft restoration, after workspace initialization and
before waiting for the listener. In the new probe the read preceded graph
DOM by 121/122 ms. The listener still has its focus and periodic fallbacks.
A test holds the subscription open and checks the SHA column at the first
frame with commit rows. It failed before the change and passed afterwards
in Chromium and WebKit.

### Saved-column diagnostic

Seed `column.sha.visible=true` under the fixture's encoded repository path
along with the saved tab before restarting the process. At the first
observation of both a commit row and the SHA resize handle, request a frame
callback. Also check the handle independently at the ordinary graph and
first-file callbacks. Do not force layout. Four alternating pairs per size
on the main WSLg display (1920 × 1187, 1.3×); medians in ms:

| Commits | First callback with saved graph | Paired wins | First file | Paired wins |
|---|---:|---:|---:|---:|
| 20k | 1347.6 → 1194.3 | 3/4 | 1451.6 → 1442.3 | 1/4 |
| 100k | 1318.4 → 1204.6 | 4/4 | 1415.9 → 1435.1 | 2/4 |

The first graph callback included the requested column in 0/8 controls
and 8/8 candidates. The median wait from that callback to the requested
layout fell from 93.5/103.5 ms to zero. Both builds showed it by the file
callback. Retain for first-frame correctness. This small sample does not
establish an improvement for files or for all customizations.

### Default layout and further screening

Ten alternating private pairs per size, no saved column settings. Both
initial geometry checks retained 32 commits, 1007 × 772 viewport, 1644 px
scroll height and unchanged column widths. Launch medians in ms:

| Commits | Graph | Paired wins | First file | Paired wins |
|---|---:|---:|---:|---:|
| 20k | 780.2 → 799.0 | 4/10 | 919.2 → 929.0 | 5/10 |
| 100k | 750.7 → 764.6 | 6/10 | 892.7 → 893.9 | 6/10 |

No default speedup. Graph-to-file medians improved from 140.5/139.5
to 130/134.5 ms, but activation-to-graph increased from 294/267 to
316/274 ms. Do not compare absolute times against older cohorts: even
the unchanged control varied from 707 to 1392 ms at 20k. The 500/650 ms
targets remain open. On the main display in the saved-column diagnostic,
median repository activation alone took 779/790 ms in the candidate.

- Rechecked the previous gutter change with 1,000 dirty files, largest
  fixture first, six alternating pairs. First-file medians 836 → 816 ms
  at 20k and 829 → 826 ms at 100k (4/6 and 3/6 wins). The earlier 100k
  slowdown did not consistently reproduce.
- Rejected immediate normal status dispatch in a scratch timing probe:
  dispatch moved from 257 to 2 ms after activation at both sizes, but the
  graph lost five of six pairs. Leave the guarded timer intact.
- Rejected moving the graph import to the workspace constructor. Across
  six paired launches the median time from workspace import readiness
  to graph module readiness fell from 82 to 29.5 ms, but activation
  stayed at 119.5 vs 119 ms and graph callbacks took 380 vs 387 ms.
  Trial SHA-256: `deb787a0a76f80a082b77bc82c594f0ee70f2d7ed1bffa9f2dbfa6a61a4e5a79`.

The production renderer budget and state-machine checks passed, as did
130 Chromium/WebKit startup, incoming-link and font cases. Both package
checksums were reverified after timing. Local evidence:
`/home/dev/cold-loop.VVkM/structure/phase4/` (columns, columns-pairs,
live/saved, control, probe and startups.log).

For the next comparison, distinguish launch → window map → renderer time
origin → workspace import ready from the work after import. On the main
display the candidate medians for the first three milestones were
284/289, 381/392 and 607/612 ms respectively; control import readiness
was 603/599 ms. In that cohort even eliminating all work **after** the
import would miss the graph target. Rebaseline these phases before more
row-level changes. Do not mix the saved-layout diagnostic with default
startup measurements.

## Cold startup — WSL software initialization

Control is the saved-column build (27993c80…). Three preliminary
private-display runs per size gave pooled medians of 139 ms to map,
190 ms to navigation, 326 ms to workspace import readiness, 441 ms to
activation, 677 ms to graph and 802 ms to file. Absolute times changed
substantially across sessions. Use alternating pairs within each cohort.

Rejected two renderer experiments after three pairs per size:

- Replacing critical CSS inlining with one blocking stylesheet won all
  three 20k pairs and lost all three 100k pairs on both milestones.
  Pooled import readiness was 320 vs 324 ms. Archive
  `1480d2db754f8d3015e2d94861759ae6e16b7dc134e59cc222839cbee680a985`.
- A static loading shell with Angular environment creation alongside
  workspace import and direct root bootstrap lost four of six graph
  comparisons. Keep the existing loading and explicit retry component.
  Archive `fa0e5ff62ff9f570cddbfd27edcf38bc8ac905aaefc899706c7c4f3fc937e65d`.

### Isolated launch settings

Set GDK_GL=disable and WEBKIT_DISABLE_DMABUF_RENDERER=1 together only
in the owned application launch environment, not the Git fixture builder.
Same archive in both arms. No GPU acceleration or driver changes.
Median process launch to callback in ms (20k / 100k). Private: ten pairs
per size. Main display: four diagnostic pairs per size.

| Display | Window map | First graph | First file |
|---|---:|---:|---:|
| Private | 143/140 → 128/126 | 743/751 → 737/723 | 875/879 → 870/853 |
| WSLg | 263/263 → 230/221 | 1250/1267 → 1225/1224 | 1411/1441 → 1378/1386 |

Private graph wins 7/10 and 10/10; file wins 6/10 and 10/10. Main
display wins 3/4 in each cell for both callbacks. The private candidate
had a 1005 ms graph outlier at 20k; retain it. Neither setting alone
won consistently in three separate private pairs per size. These
screens do not establish that both variables are individually necessary.

### Rejected packaged default

Candidate SHA-256:
`63c40facb5d208c3576774cbf09fbbb8776fc4fc13ee9b93b03b85eaea1c982a`.
The desktop adds the pair only when it already chooses software
compositing under WSL and neither key is present. In particular,
`GIT_KHRONOS_WEBKIT_COMPOSITING=1` or an explicit compositor setting
bypasses this path. Keep application-added defaults out of Git, PTYs
and host commands, including across X11 accessibility re-exec. Do not
modify the user's session, shell configuration or Windows drivers.

In a separate GTK map check, both restored PIDs reported
`GDK_GL=disable`, `WEBKIT_DISABLE_DMABUF_RENDERER=1` and
`WEBKIT_DISABLE_COMPOSITING_MODE=1`. With an explicit DMA-BUF value of
0, both reported unset, 0 and 1 respectively. This verifies environment
selection, not internal driver behavior. Private graph wheel (both
modes), keyboard diff and terminal batches passed. Both first graph
callbacks matched the control's 32 private and 40 main-display rows,
scroll extents, viewport sizes and column widths.

| Display / commits | Window map | First graph | First file | Pair wins (map, graph, file) |
|---|---:|---:|---:|---:|
| Private 20k | 153.6 → 136.2 | 786.9 → 790.8 | 919.6 → 937.8 | 8, 6, 5 of 10 |
| Private 100k | 154.1 → 134.1 | 798.3 → 766.3 | 939.3 → 945.9 | 8, 5, 4 of 10 |
| WSLg 20k | 246.7 → 207.5 | 1097.7 → 1001.5 | 1233.4 → 1191.0 | 10, 6, 5 of 10 |
| WSLg 100k | 229.8 → 209.0 | 1009.7 → 1051.1 | 1192.9 → 1296.2 | 8, 2, 3 of 10 |

**Reject the change**, including its child environment plumbing. The
window mapped sooner in 34/40 pairs but the 100k main-display results
failed the end-to-end guard. In that case the median paired difference
(candidate minus control) was −29 ms at map, +82 ms at activation,
+75 ms at graph and +168 ms at file. The slowdown was already visible
before graph rendering. These observations do not establish which
operation caused it. No launch settings were changed for users.

The retained control's 20k/100k WSLg workspace import completed at
532/511 ms, and activation at 677/664 ms. Private import completed at
363/370 ms. Navigation itself began at 331/312 ms on WSLg and 211/219 ms
privately. Keep the two environments separate. Neither meets the targets.

Local evidence for both rejected renderer trials, settings screens, source
patches, hashes, matched pairs, raw reports and interaction checks:
`/home/dev/cold-loop.VVkM/structure/phase5/`.
