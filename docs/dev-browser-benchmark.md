# Browser feedback after a renderer edit

This local Linux benchmark answers one question: after saving a TypeScript edit,
how long until a focused Chromium test passes on that exact revision? It uses
the desktop development build, not packaged WebKitGTK, CI sharding, or Nx task
replay. For ordinary interactive development see [Contributing](../CONTRIBUTING.md).

From the repository root, with the workspace dependencies and Playwright
Chromium installed:

```sh
# Functional check: one pair, not a performance claim.
node tools/dev-browser-benchmark/run.mjs --smoke

# Qualification example: run ONLY when a quiet measurement window is requested.
node tools/dev-browser-benchmark/run.mjs --pairs 6
```

Do not overlap qualification with unit, native, package, or other performance
runs. Record the host, working-tree changes, and power/load conditions with
the results. Use the same checkout, browser installation and number of pairs
when repeating. An even pair count balances which mode goes first.

## What happens

* **Setup (untimed by the feedback clock):** copy the current renderer sources,
  Angular configuration, and contracts into two private workspaces. Both start
  with independent empty build caches and use the installed dependencies.
  Start one owned Angular watch server on loopback, with HMR and automatic
  reload disabled. Wait until its compiled `main.js` contains this run's
  baseline marker. Copy and watch startup costs are recorded separately.
* **Every sample:** start the feedback clock just before writing a unique
  marker into the copy of `main.ts`. This is compiled source, not static test
  data or a change to the real checkout.
* **Fresh:** start Playwright. Its `webServer` starts a new non-watching Angular
  process and refuses existing listeners. A fresh process is not necessarily a
  cold build: the first sample starts without an Angular disk cache, later
  fresh starts can use their own workspace's cache.
* **Watch:** poll the owned server's compiled `main.js` for the new marker
  **before launching Playwright**. The test config has no server launcher in
  this mode: it cannot fall back to a new server. The marker also prevents a
  port collision from being mistaken for successful reuse.
* **Same rerun:** one worker, no retries, one fresh Chromium context. The test
  verifies the marker on the document, clicks the exact **Command palette**
  button and waits for the named dialog. Timing ends after Playwright exits
  (including teardown). Pair order is fresh/watch, watch/fresh, then repeats.

## Evidence and interpretation

The runner prints `test-results/dev-browser-benchmark/<run-id>/`. Keep its
`samples.json` and logs; each sample identifies its pair, mode, port, edit
marker and status. Durations are wall-clock milliseconds from a monotonic clock:

| Field | Interval |
| --- | --- |
| `setup.copyMs`, `setup.watchReadyMs` | Workspace preparation and one-time watch startup respectively |
| `editMs` | Write the source edit |
| `servedWaitMs` | Observe the edited compiled response; null for fresh, whose startup is inside Playwright |
| `playwrightMs` | Launch through completion of the same focused test |
| `feedbackMs` | Entire save-to-test-exit interval, including rebuild detection |

Compare paired `feedbackMs`, not just `playwrightMs`. Report the first pair
separately from subsequent pairs to distinguish startup/cache effects. For
short sessions include `setup.watchReadyMs` once when comparing cumulative
cost. The polling interval (100 ms after each unsuccessful request) is part
of observed developer feedback, not a pure compiler timing. A single smoke
pair demonstrates correctness only.

`cumulativeFeedback` adds the observed feedback intervals through each edit
for each mode, charging watch startup once. Positive `savingMs` means the
watch loop has paid for its startup on this sequence. Neither column includes
copying the benchmark fixture, developer typing time, or the other mode's runs.

In one six-pair Linux run, the first fresh edit took 24.33 s versus 25.98 s
with watch startup included. After two edits the totals were 46.07 s fresh
and 29.60 s watched; after six they were 141.01 s and 45.88 s. Use the
[local watch loop](../CONTRIBUTING.md#local-checks) when iterating; keep
fresh-server qualification separate. The break-even count is host-dependent.

The watch process and test commands are owned process groups. Playwright owns
its fresh server and browser. Normal completion, test failures, SIGINT and
SIGTERM trigger cleanup; the runner removes the scratch copies, caches, and
browser temporary files but keeps the evidence. An abrupt host shutdown or
SIGKILL cannot run cleanup: check for surviving processes before deleting that
run's scratch directory. Never stop a listener merely because its port matches.
