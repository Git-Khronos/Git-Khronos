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
