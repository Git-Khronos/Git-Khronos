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
