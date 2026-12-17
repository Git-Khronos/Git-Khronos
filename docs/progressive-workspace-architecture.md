# Progressive workspace architecture

Tracking: [#105](https://github.com/Git-Khronos/Git-Khronos/issues/105) · [Previous experiments and control](interactive-performance-plan.md) · [Lifecycle contracts](state-machines.md)

## Delivery contract

Keep one mounted Angular workspace and one authoritative repository session.
A frame with placeholders, stale data, fewer rows or incorrect saved columns
does not qualify. A cold launch starts a new process; it does not imply cold
filesystem caches. Preserve offline operation, Git safety, keyboard focus,
visual completeness and the existing explicit retry shell.

| Tier | Responsibilities | Activation |
|---|---|---|
| Core | Restoration, authentication and essential native listeners, active-operation detection, preferences, chrome, tabs, navigation, references, history, selection and working tree | Immediate |
| Frequent | Diff, commit inspection and composition, terminal, search, common branch operations | User intent first; idle preload only with evidence |
| Specialized | Bisect, rebase, recovery, merge, conflicts, advanced stash, hosting, LFS, settings and updates UI | Explicit request |

Core knows typed commands and dynamic entry points, not feature implementations.
Use Angular signals, standalone components and scoped injectors. Loading code
must not subscribe, start Git or instantiate a controller. Native code owns
Git, files, authorization and cancellation. No duplicate repository store,
persistent snapshots, resident helper, GPU experiments or driver changes.

## Delivery sequence

### 1. Establish startup dependency attribution and reproducible performance gates
- [x] P0 · [#106](https://github.com/Git-Khronos/Git-Khronos/issues/106) · Depends on the retained checkpoint.
- Inventory eager assets, automatic dynamic imports and optional chunks separately. Follow static dependencies once, distinguish actual emitted bytes from estimates, and compare with packaged resource observations.
- Extend the existing budget reporter and CI checks to detect new eager feature edges and missing startup roots. Cover shared chunks, dynamic imports, missing metadata and production builds.
- Record a checksum-pinned control and rank process map, navigation, workspace evaluation, construction, service initialization, IPC, graph DOM, layout and file publication. Require reproducible reports before migration.

### 2. Implement lazy feature activation and lifecycle management
- [ ] P0 · [#107](https://github.com/Git-Khronos/Git-Khronos/issues/107) · Depends on stage 1.
- Implement a typed registry with idle/loading/ready/failed/disposed states. Deduplicate module loads separately from scoped instances. Invalidate by workspace visit, repository and checkout; dispose injectors, effects and listeners on exit.
- Pilot bisect with eager operation detection. Preserve the command and return focus, prioritize user requests, and never retry a destructive action automatically.
- Test concurrent requests, stale replies after A → B → A, cancellation, failure, explicit retry, cleanup and first keyboard use.

### 3. Extract specialized Git workflow controllers from the eager workspace
- [ ] P1 · [#108](https://github.com/Git-Khronos/Git-Khronos/issues/108) · Depends on stage 2.
- Move controller logic, effects, validation and UI together, retaining only lightweight command descriptors, essential warnings and availability checks in core.
- Migrate bisect/recovery, rebase/cherry-pick, merge/conflicts, advanced stash, LFS/tools, hosting/workspace management, then settings/update interfaces. Measure and commit each independent slice.
- Verify no eager implementation path, correct first invocation, active-operation recovery, native guards and existing workflow tests for each slice.

### 4. Separate repository session state from feature-specific state
- [ ] P0 · [#109](https://github.com/Git-Khronos/Git-Khronos/issues/109) · Depends on stage 2; reconcile with stage 3 before shell extraction.
- Separate session, history, working-tree status and operation coordination behind a transitional facade. Preserve signal identity, generations, history barriers, deferred refresh ownership, pending links and native authority.
- Test restoration fallback, workspace switches, checkout changes during reads, unknown vs clean status, background refresh, cancellation and mutation safety. Reject duplicate reads and stale publication.

### 5. Decompose the root Angular component into a lightweight workspace shell
- [ ] P0 · [#110](https://github.com/Git-Khronos/Git-Khronos/issues/110) · Depends on stages 3 and 4.
- Keep permanent chrome/tabs, reference sidebar, history, inspector and overlay routing behind narrow presenter contracts. Move local keyboard handlers, document listeners, timers and reactive effects to their owners.
- Preserve the loading/retry shell and restore preferences before first render. Verify focus, shortcuts, saved layout, accessibility, error recovery and a material decrease in startup bytes.

### 6. Isolate graph, references and working-tree rendering pipelines
- [ ] P0 · [#111](https://github.com/Git-Khronos/Git-Khronos/issues/111) · Depends on stage 5.
- Separate selection from topology, cache presentation by stable identity and layout, batch reads and writes, and avoid unrelated invalidations. Only move transferable CPU work to workers after measuring transfer and scheduling costs.
- Compare first two frames, row count, scroll extent, gutter and columns. Exercise scrolling, reversal, paging, hit testing, keyboard selection and status updates. Require measurable rendering gains without reducing overscan.

### 7. Overlap independent native preparation and renderer initialization
- [ ] P1 · [#112](https://github.com/Git-Khronos/Git-Khronos/issues/112) · Depends on stage 1; rebase measurements after stage 6.
- Map mandatory ordering vs independent capability, configuration and repository reads. Profile executable startup, compiler options, IPC payloads and serialization before selecting candidates.
- Preserve system-info success before listener registration, listener before inbox and policy reads, both reads before restore, and checkout validation before publication. Test failures and late replies. Require paired end-to-end gains.
- Do not retry rejected graphics, timing or caching changes without new evidence.

### 8. Qualify startup, interaction latency and enforce regression budgets
- [ ] P0 · [#113](https://github.com/Git-Khronos/Git-Khronos/issues/113) · Depends on stages 1–7.
- Enforce startup dependency and asset limits, update lifecycle documentation and compare exact release packages with the original control.
- Cover first feature activation and failed imports, warm switching, graph scrolling, terminal throughput, keyboard and pointer latency, memory growth and native acceptance. Publish all samples and p95 alongside medians.
- Do not close this issue or the tracker until all mandatory cells pass and production acceptance confirms functional parity.

## Measurement and rollback

| Mandatory cold-process median | Private Xvfb | Main WSLg |
|---|---:|---:|
| Window map, each size | <100 ms | <100 ms |
| Complete interactive graph, each size | <500 ms | <500 ms |
| First authoritative changed file, each size | <650 ms | <650 ms |

Measure 20k and 100k commits independently, with linked worktrees and
saved layouts; include a separate 1,000-dirty-file workload. No pooling
across displays, sizes or workloads. Report frame callbacks separately
from actual presentation. Engineering objectives: <700,000 startup bytes,
<400,000 main workspace JS bytes, <70 ms activation to graph DOM and
<80 ms graph DOM to callback. Never relax existing gates to hide growth.

1. Pin source revision, delta, package checksum, executable and reports. Run timing serially on owned fixtures. Compare against both prior stage and original control.
2. Run focused types, lint, formatting, lifecycle checks, production budgets, Chromium/WebKit behavior and native geometry before extended timing.
3. Alternate AB/BA for three pairs, reject consistent regressions early, expand survivors to ten pairs per size and display. Use at least 30 launches per configuration for final qualification and p95. Report paired wins, medians, tails and outliers.
4. Reject missing rows, stale data, delayed essential work, lost input, duplicate actions or regression in first-use latency. Keep architectural extractions only with demonstrably reduced eager dependencies and no credible performance regression. Reprofile after three failed candidates.
5. Roll back only the failing slice. Publish verified commits to dev without force pushes, monitor CI, reference partial issues and link solving commits when closing verified issues. Keep the tracker open until both displays pass.

## Stage 1 control (f20d73cd)

The retained Linux package SHA-256 is
`a519599b8a2be11c2610f9afad5b3fe17af3b8d6c0fa7b9134dcabba828fa68f`.
The earlier timing control package
`27993c80501a7e4fdfe36434562c95dd15bb2aa7162e299418dd8a954d9d855d`
has the same executable SHA-256:
`fb236fbe36f955a539c86695b3fc29ff02d6477f0bc31edf5166b99137978846`.

Rebuild the inventory from the matching renderer source, then check the
packaged default saved restore (omit `--headless` on the main display):

```sh
pnpm nx run desktop:build:production
python3 tools/native_acceptance.py --suite large-repo-performance \
  --diagnose-startup --performance-cold-process --startup-only --headless \
  --diagnose-startup-assets dist/apps/desktop/initial-renderer.json \
  --package "$DEB" --expect-package-sha256 "$EXPECTED_SHA256"
```

All four retained-package checks matched 13 emitted JS/CSS files through
the first file callback: 304,189 initial bytes, 1,397,748 including workspace,
1,458,760 including automatic restore imports (61,012 additional bytes).
The 1,460,000 restore ceiling is independent of the existing budgets.
This opt-in filename check measures requests, not execution or transfer
duration. Other preferences and workflows may request different assets.

Earlier control diagnostics, ten launches per cell, median milliseconds.
Map, graph and file are process-relative. Other columns are durations;
callbacks are not presentation timestamps.

| Display / commits | Map | Graph | File | Map → origin | Origin → import | Import | Construct | Services to open | Open IPC | Active → DOM | DOM → callback | Status IPC | Published → file |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Xvfb 20k |154|787|920|57|81|71|28|73|28|145|148|49|62|
| Xvfb 100k |154|798|939|58|80|71|28|73|27|142|149|48|63|
| WSLg 20k |247|1098|1233|84|99|106|28|76|35|132|289|189|57|
| WSLg 100k |230|1010|1193|84|93|102|29|77|36|131|226|165|57|

Prioritize map and DOM-to-callback, then activation-to-DOM. The callback
gap includes layout and scheduling, not just layout. Status dispatch occurs
309–320 ms after activation and overlaps rendering; IPC includes waiting for
the renderer. Do not sum medians or attribute all waiting to native Git.

## Stabilization before further architecture work

1. [#114](https://github.com/Git-Khronos/Git-Khronos/issues/114): distinguish lost Changes selection from legitimate navigation. An unfocused WSLg window had a correct count but no file DOM. Focus loss alone does not establish cause. Preserve user intent, stale-read protection and the original timeout. Require a reproducible case before changing selection logic and 30 consecutive successful restores per cell before sign-off.
2. [#113](https://github.com/Git-Khronos/Git-Khronos/issues/113): enforce relative startup regression checks independently from absolute goals. Requalify the pinned package, interaction paths and reliability; a green comparison alone is not release acceptance.
3. Defer independent initial rendering, validated persistent snapshots and a native renderer to separately profiled prototypes. Require end-to-end benefit with one authoritative session and no loss of first-frame functionality. Do not reopen GPU tuning or scheduling experiments in this phase.

## Cold restore readiness — 2026-12-17

**Blocked for production sign-off.** No new renderer or native behavior was
shipped during stabilization. The baseline is the extracted Linux package
from a6a58b3f (Debian SHA-256
`b39d2465342061bd8b6b3d4bfb8f78e46cc893ce5737c10a829a6b0ed3535877`,
executable SHA-256
`bae1ff5ab4ef9c45fee0329df897f12c439bbe99b9b7d686785e34683d6f75bc`).
The tests measure new processes, not cold filesystem caches or presentation.
[Raw startup samples](https://github.com/Git-Khronos/Git-Khronos/issues/113#issuecomment-7810138173).

Private Xvfb, 30 consecutive launches per cell. Median / p95 milliseconds,
alternating which history size ran first. All rows passed both graph checks.

| Commits | Dirty paths | Map | Complete graph | Changed file |
|---|---:|---:|---:|---:|
| 20k | 2 | 129.5 / 150.2 | 670.0 / 832.5 | 778.7 / 941.3 |
| 100k | 2 | 130.9 / 154.4 | 682.2 / 801.7 | 789.9 / 925.8 |
| 20k | 1,000 | 142.2 / 198.2 | 782.0 / 1,128.4 | 951.5 / 1,504.4 |
| 100k | 1,000 | 160.5 / 206.3 | 782.0 / 1,039.4 | 965.0 / 1,247.4 |

Main WSLg, two dirty paths: 26 full pairs, descriptive medians only.
20k: 266 / 1,057 / 1,255 ms; 100k: 246 / 1,021 / 1,250 ms.
Pair 27 completed 20k, then WebDriver reported session deletion due to
page crash or hang while seeding 100k, before its timed launch. This is
not the earlier missing-inspector timeout. No cause established. Preserve
both failures. Main-display runs are paused; the 1,000-path WSLg workload
and full consecutive qualification remain outstanding.

### Functional and interaction checks

- 154 Chromium/WebKit cases passed across delayed status, focus, explicit
  selection, incoming links, failed initialization and visit races.
  A separate WSLg trace lost focus before the inspector mounted but still
  displayed the files. Do not force Changes open on a late reply.
- Packaged Xvfb: smoke, first-status visits, workspace restore/layout/reopen,
  draft restart, repository ownership, graph worktrees, search cancellation,
  hard-reset recovery, terminal batches and terminal restart passed.
- Single-run diagnostics, not statistically qualified budgets: 20k / 100k
  uncached workspace switch to destination 219 / 170 ms, cached 61 / 61 ms,
  graph arrow feedback 24 / 24 ms. Longest sampled graph wheel callback
  intervals 42 / 35 ms. Large diff first Page Down frame 32 ms after keydown.
  Mounted terminal delivery 10.4 / 11.4 MiB/s for 1 / 10 MiB bursts;
  bounded slow-consumer checks passed.
- Separate private resource diagnostic: three 20k tabs, 60 switches.
  Process-tree private memory (clean + dirty) increased from 249 MiB at
  switch 15 to 272 MiB at switch 60. It fell to 238 MiB after 30 seconds
  visible idle and 231 MiB after a separate 30 seconds unmapped. Visible /
  unmapped idle CPU was 0.27% / 0.10% of one core. This is not a leak test.
- 353 native harness tests, 471 renderer units, six Rust startup-window
  tests, lifecycle and graph type checks passed. Production build passed:
  304,423 initial bytes, 1,389,445 through workspace and 1,450,490 through
  saved restore. No budget increases.

### Decision and follow-up

The same-package Xvfb screen triggered review at three pairs (20k graph
+5.023%, 100k −12.477%). An independent ten-pair repeat was within budget
on all six medians (−1.08% to +3.03%). This checks the comparison pipeline
and variability, not an improvement between builds. Both CI workflows on
0196cee6 passed. Local receipts, diagnostic scripts, traces and failures:
`/home/dev/cold-loop.VVkM/structure/phase5/stabilize/`; the pinned package
and receipt are in its sibling `complete/` directory.

Keep #114 open until the missing Changes path can be attributed. Investigate
the WebDriver session loss separately. Require a fresh uninterrupted WSLg
qualification with permission to use that display, longer resource testing
and full release acceptance before sign-off. The strict startup targets
remain unmet. Do not start a renderer rewrite based on these checks.

### Follow-up: private reliability soak

Retained a6a58b3f archive above, private Xvfb only. Stress diagnostics
are not cold-start timing samples. [Focus evidence on #114](https://github.com/Git-Khronos/Git-Khronos/issues/114#issuecomment-7813125064).
The additional harness diagnostics in 4e09577d record failed restore steps
and private bus ownership before cleanup; 356 harness tests passed.

- All 24 cold restores with seeded X11 focus changes passed (six per
  history-size/dirty-count combination). All observed blur before file
  insertion; 18 were still unfocused when files appeared. No forced
  selection, session loss or missing inspector. This does not resolve #114.
- 300 tab switches across three 20k repositories passed. Process-tree
  private memory fell from 206 MiB at the final switch to 177 MiB after
  visible and unmapped idle intervals (60 seconds each, 0.05% and 0.12%
  of one CPU core respectively).
- Two 20k workspaces with distinct HEADs: 200 continuous switches, then
  400 in a fresh session with 30 seconds idle after each 100. Destination
  path and HEAD verified; no previous HEAD remained. Median / p95 from
  trusted click handler to observed destination DOM: 16.5 / 22 ms and
  18 / 27 ms respectively. These are not compositor timings.
- Twenty additional 10 MiB mounted terminal bursts: median delivery
  18.1 MiB/s (12.8–21.3), all hashes and producer exits verified. Concurrent
  terminal bursts also passed. Thirty packaged scenarios covered status
  races, cancellation, stale reviews and recovery. No recorded shutdown
  failures across 23 reports. No extracted application executable or
  recorded restore/terminal producer PID was found running afterward.

**Open resource finding:** process-tree private memory (MiB, rounded)
after the four workspace blocks:

| Cumulative switches | Active | After 30 s idle | Main process after idle |
|---:|---:|---:|---:|
| 100 | 230 | 225 | 64.3 |
| 200 | 252 | 249 | 64.5 |
| 300 | 283 | 257 | 64.7 |
| 400 | 299 | 279 | 64.8 |

The idle-to-idle increase of 54 MiB was almost entirely outside the
native main process. Counts remained at 1,376 attached elements, six
Tauri callbacks and 24 performance marks. This does not distinguish
allocator retention, WebKit caching or a leak. Next, sample each child
separately across longer idle intervals, compare with tab-only and
idle-only controls, and check whether retained memory plateaus before
changing cache ownership. No production sign-off.

Local scripts, pinned source identity, traces and raw receipts:
`/home/dev/cold-loop.VVkM/structure/phase5/reliability/`.

### Workspace retention probes (#115)

Reused the Linux package from `a6a58b3f` (SHA-256
`b39d2465342061bd8b6b3d4bfb8f78e46cc893ce5737c10a829a6b0ed3535877`).
Private Xvfb, separate session buses, two 20k repositories with distinct
HEADs. Checked the destination path and HEAD and absence of the old HEAD
on each switch. Values below are **WebKitWebProcess alone**, private clean
plus dirty from Linux smaps, not the process tree above. Single runs,
some concurrent; these are resource diagnostics, not latency comparisons
or acceptance runs. No forced collection or mid-run reload in WebKit.

**Trusted clicks.** A mutation observer registered removed elements and
their descendants once each with a weak set and finalization registry.
After 200 switches and 12 s idle, all 29,096 tracked elements had finalized,
yet private memory was 163.4 MiB (start 83.0). After 400 switches and
42 s idle, 54,672 of 56,896 had finalized and memory was 232.4 MiB.
The outstanding 2,224 elements correspond to 16 switches; 31 of 800
click events and exactly as many short-lived control objects were also
had not been reported finalized. Pending callbacks are not evidence of live objects.
Attached elements stayed at 1,376. This argues against retaining a new
detached menu tree on every switch, not against all DOM leaks.

**In-page controls.** Use the rendered controls' `.click()` method instead
of native input, wait for the state checks above plus two animation
frames, then repeat. Sample after each 200 switches and 20 s idle, then
again 40 s later. CSS overrides are diagnostic only. The hidden-body
control changes virtualization and cannot measure paint in isolation.

| Private MiB | Start | 200 | 400 | 600 | Final |
|---|---:|---:|---:|---:|---:|
| Visible | 81.9 | 159.7 | 194.8 | 198.1 | 197.1 |
| Visible, IPC tracking | 77.3 | 160.2 | 193.0 | 195.0 | 193.6 |
| No transitions or animations | 77.3 | 141.7 | 154.2 | 213.8 | 188.8 |
| Body display: none | 79.3 | 121.7 | 122.1 | 105.5 | 104.9 |
| A: visible | 78.6 | 119.8 | 153.8 | 153.5 | 134.0 |
| A: body and descendants invisible | 78.3 | 138.5 | 146.8 | 157.6 | 134.2 |
| A: menu and descendants invisible | 84.7 | 136.1 | 131.3 | 160.1 | 137.2 |
| B: visible | 80.6 | 136.7 | 132.6 | 163.0 | 139.7 |
| B: menu display: none | 83.4 | 136.6 | 158.4 | 144.3 | 143.1 |
| B: graph history space display: none | 78.8 | 146.5 | 157.7 | 168.1 | 166.9 |

A and B each include their own visible control, identical IPC tracking
and one extra style element. A uses `visibility: hidden` to preserve
layout; B removes the named region from layout. Checkpoint PID sets for
the application and WebKit processes stayed stable, with zero SwapPss.
Short-lived Git children are not part of the WebKit number.

**Payload lifetimes.** In the visible IPC probe, register object identities
when Tauri delivers results, before forwarding them unchanged to the
original callbacks. Of 566 observed repository envelopes, all 566 had
finalized by the last sample, as had 565 commit arrays, 565 first commits
and 564 of 565 status envelopes. WebKit still held 193.6 MiB versus 77.3
at start. Switches can display cached state before refresh finishes, so
IPC counts need not equal switch counts. This checks sampled originals,
not copies, derived Angular state or native allocations.

**Separate Chromium control.** The production browser preview used two
workspace names with the same sample repository, not the native Git path.
At 20, 120 and 320 switches, Chromium heap snapshots after diagnostic
collection reported two documents, 2,601 nodes and 583 listeners each.
Used JS heap rose from 10.7 to 13.0 MB; the code category accounted for
most of the last interval's increase in snapshot self sizes. This does
not measure WebKit's heap or establish Angular lifecycle correctness.

**Decision:** keep #115 open. Making the whole body invisible left the
final private footprint almost unchanged relative to its paired control
(134.2 vs 134.0 MiB). Removing it from layout changed the attached
element count from 1,376 to 981. Neither is a product optimization.
In B, the graph control delivered 448 repository envelopes versus 347
in the visible run. Variation in IPC work and between visible controls
rule out interpreting small differences as wins. Do not change cache
ownership or animation settings on this evidence.

Next, measure WebKit heap retention and private mappings together at
equal completed refresh counts, including a menu-only control. Compare
retaining paths for derived state and detached views against anonymous
memory growth. Require a reproducible retaining path or allocation site
and repeat with trusted clicks before shipping a change.

Local probes, logs and receipts:
`/home/dev/cold-loop.VVkM/structure/phase5/retention/`.

### WebKit memory mappings and JavaScriptCore collections (#115)

Same pinned package and two-repository fixture as above, WebKitGTK
2.52.6. Six private Xvfb sessions, some overlapping; one run per case.
No production settings changed. Measure after each 100 operations and
12 s idle, then again after 30 s more idle. The table compares start
with the final checkpoint (400 operations, 42 s idle).

- Sum `Private_Clean` and `Private_Dirty` across the web process's
  `/proc/PID/smaps`. Anonymous RW means unnamed `rw-p` mappings only;
  exclude the named Linux heap, files and executable mappings. Check
  that the WebKit PID stays constant and SwapPss stays zero.
- Enable `JSC_logGC=true` only for these probes. At each checkpoint
  save the driver log byte offset. For the reporting VM, pair each
  `FullCollection` start with its completed cycle and take the latest
  reported post-collection size before the offset (KiB divided by 1,024).
  This is **not** a synchronous heap snapshot. A value may predate the
  checkpoint; no collection was forced. The JSC and mapping columns
  overlap and must not be added or subtracted to estimate native bytes.
- Count repository responses delivered through Tauri callbacks (objects
  with an ID and commit array), excluding the starting count. Direct
  refresh alternates repository IDs and checks the returned ID and HEAD
  without publishing the result to Angular. In-page switching waits for
  the response counter to advance as well as checking path, new HEAD and
  absence of the old HEAD. Trusted switching checks the same UI state
  without gating each click on the response counter. Status delivery
  and input cadence are not matched across cases.

| 400 operations | Responses | Private MiB | Anonymous RW MiB | Latest full GC MiB | Full cycles during run |
|---|---:|---:|---:|---:|---:|
| Trusted workspace switches | 401 | 76.8 → 212.1 | 58.7 → 186.8 | 8.3 → 21.6 | 5 |
| In-page workspace switches | 400 | 81.8 → 172.6 | 63.6 → 147.4 | 14.8 → 20.0 | 3 |
| Trusted tab switches | 1 | 83.9 → 140.0 | 65.6 → 117.2 | 14.7 → 18.4 | 3 |
| Reselect current workspace | 0 | 77.1 → 129.5 | 59.0 → 106.9 | 8.5 → 16.8 | 3 |
| Status and graph header click pairs | 0 | 82.1 → 127.8 | 63.9 → 107.1 | 14.8 → 15.7 | 2 |
| Direct Git refreshes | 400 | 78.3 → 73.1 | 60.2 → 54.9 | 8.5 → 13.3 | 1 |

**Interpretation.** After trusted workspace switching, 128.1 of the
135.3 MiB private increase was in anonymous writable mappings. The
latest post-full-GC reading rose only 13.3 MiB. Between the 12 s and
42 s final idle samples a further full collection completed; private
memory fell from 236.2 to 212.1 MiB, not back to 76.8 MiB. Direct refresh
did not reproduce the increase. Switching in-page reproduced growth
without trusted pointer events. Clicks without a repository switch
also cost memory, so the entire increase cannot be attributed to
repository publication.

These are aggregate readings, not object retaining paths or allocation
stacks. They cannot distinguish unused allocator capacity from live
WebKit resources or application-owned native storage. Keep #115 open.
Next compare allocation stacks for growing anonymous regions during
workspace switches and non-switching clicks. Do not tune cache eviction
or force collection on this evidence.

Local scripts, per-checkpoint maps, GC logs and package receipts:
`/home/dev/cold-loop.VVkM/structure/phase5/mappings/`.

### WebKit page faults and JIT controls (#115)

Same pinned app, fixtures, private Xvfb and final 42 s idle interval.
These are resource diagnostics, not acceptance or timing benchmarks.
The runs overlapped and used different starting footprints. Do not rank
small differences or extrapolate to cold start or the main display.

**Where pages were touched.** On Linux, sample every 16th user-space
minor page fault with `perf_event_open` on the owned WebKit web process's
threads. Attach after startup, check for new threads every two operations
and discard runs with reported sample loss. Collect the fault address,
thread ID and user call chain. At the final checkpoint keep distinct
sampled virtual pages still present according to pagemap and in unnamed
private writable mappings according to smaps. Use the last sampled
fault per address. Resolve frames to mapped modules, not guessed function
names. Short-lived threads may be missed; pages can be reused. These
are fault sites, **not** allocation stacks, retained byte shares or
evidence that the faulting thread still owns the memory.

- 400 trusted workspace switches: 2,285 of 3,904 such pages had a
  `JITWorker` fault with a JavaScriptCore frame. Private memory rose
  from 77.4 to 210.4 MiB.
- 400 pairs of status and graph header clicks without switching: 802 of
  1,701 pages met the same criterion. Private memory rose from 82.2 to
  129.6 MiB. No repository envelopes were delivered during the control.
- With `JSC_useDFGJIT=false`, 22 of 1,838 sampled pages matched, but
  private memory still rose from 71.5 to 166.2 MiB. With
  `JSC_useJIT=false`, none of 2,746 matched and private memory rose
  from 61.5 to 148.8 MiB. Both controls delivered 401 repository
  responses, the same count as the sampled default switch run.

**Repeat without sampling.** Each row is a separate 400-switch run.
Apply only the named JavaScriptCore environment override to that
fixture. Record private MiB from smaps and cumulative web process user
plus system CPU seconds (stat tick delta divided by CLK_TCK), including
idle intervals but excluding startup. CPU seconds are not elapsed time.
Use the same path and HEAD checks as above. In-page controls require a
new repository response on each switch but no native mouse events.

| Input | Override | Responses | Start | 12 s idle | 42 s idle | CPU seconds |
|---|---|---:|---:|---:|---:|---:|
| Trusted | None | 401 | 90.8 | 235.1 | 235.1 | 86.8 |
| Trusted | `JSC_useFTLJIT=false` | 401 | 83.5 | 217.8 | 217.8 | 81.3 |
| Trusted | `JSC_useDFGJIT=false` | 401 | 79.6 | 225.8 | 225.9 | 87.8 |
| Trusted | `JSC_useJIT=false` | 401 | 60.6 | 150.0 | 150.4 | 115.0 |
| In-page | None | 401 | 88.4 | 198.8 | 198.8 | 59.5 |
| In-page | `JSC_useJIT=false` | 401 | 59.0 | 115.8 | 115.8 | 88.3 |

**Decision: keep production JIT settings.** Disabling JIT reduced
private growth by about 54 MiB in both input modes, but web CPU time
rose about 32% with trusted input and 49% in-page. Growth persisted
even without compilation. Removing DFG nearly eliminated the sampled
worker signature but did not reduce growth in the unprofiled repeat
(146.3 vs 144.3 MiB). This is why fault counts alone cannot justify
changing an engine setting.

Only the FTL control merits a serial alternating retest: its growth
was 10 MiB lower with 5.5 fewer CPU seconds in this single comparison.
Require repeatability and check cold start, graph scrolling and terminal
throughput before considering any trade-off. Keep #115 open; identifying
live allocations still requires allocation/free tracing with symbols.

Local sampling code, maps, call chains and verification receipts:
`/home/dev/cold-loop.VVkM/structure/phase5/faults/`.

### Serial FTL comparison — reject the override

Same pinned Linux package (`a6a58b3f`, SHA-256
`b39d2465342061bd8b6b3d4bfb8f78e46cc893ce5737c10a829a6b0ed3535877`).
Private Xvfb only. Run one fresh session at a time, alternating default
and `JSC_useFTLJIT=false` in AB/BA/AB/BA order for each workload. Four
pairs are a regression screen, not release qualification. Maxima equal
nearest-rank empirical p95 at this sample size, not reliable tail estimates.

| Median | Default | FTL off |
|---|---:|---:|
| 20k cold map / complete graph / first file (ms) | 152 / 733 / 854 | 165 / 760 / 883 |
| 100k cold map / complete graph / first file (ms) | 158 / 775 / 905 | 164 / 779 / 882 |
| 20k wheel frame gap / first wheel to grown frame (ms) | 21 / 36.5 | 20.3 / 35.5 |
| 100k wheel frame gap / first wheel to grown frame (ms) | 20.5 / 37.5 | 24 / 43 |
| Mounted terminal, 1 MiB / 10 MiB (MiB/s) | 6.4 / 12.8 | 8.4 / 9.7 |
| Concurrent terminal foreground reply / total (ms) | 101.5 / 1,290.5 | 92 / 1,964.5 |

Cold runs used two dirty paths and reversed size order for the last
two pairs. Both graph observations in all 16 launches showed 32 distinct
commits, one current row and no placeholders. Wheel runs exercised both
filters, paging and selection. Terminal byte integrity checks passed.
The foreground reply measures from actual send, while total completion
includes three 10 MiB writers and the foreground session.

**Keep the default.** FTL off improved 1 MiB delivery and foreground
reply in all four pairs, but lost every 10 MiB and concurrent completion
comparison. Median sustained delivery fell about 24% and completion took
52% longer. Neither graph startup nor scrolling improved consistently
across sizes. Stop before expanding to qualification or using WSLg.

**Memory control.** Stop at one serial pair (default first) because of
the terminal regression. Verify the override in the WebKit process.
Both runs completed 400 trusted workspace switches, delivered 401
repository envelopes and kept 1,376 attached elements at checkpoints.
Private WebKit memory (MiB) at start, after each 100 switches with 12 s
idle, and after another 30 s:

| Setting | Start | 100 | 200 | 300 | 400 | Final | Web CPU (s) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Default | 79.1 | 127.8 | 153.0 | 198.9 | 205.7 | 205.1 | 52.2 |
| FTL off | 76.6 | 138.9 | 163.2 | 187.8 | 211.7 | 190.4 | 49.6 |

The final growth was 126.0 vs 113.9 MiB (from unrounded samples).
The ordering reversed between the two final idle checkpoints.
This does not establish a durable memory saving. Keep #115 open.

[Individual FTL samples](https://github.com/Git-Khronos/Git-Khronos/issues/115#issuecomment-7817399039). Local scripts and receipts:
`/home/dev/cold-loop.VVkM/structure/phase5/ftltest/`.
