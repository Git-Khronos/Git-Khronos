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
