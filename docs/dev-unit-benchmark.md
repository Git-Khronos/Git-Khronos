# Renderer unit worker-reuse benchmark

From a checkout with the locked dependencies installed, run:

```sh
node tools/benchmark-dev-unit.mjs --pairs 6 --seed 1729
```

Use `--pairs 2` for the shortest balanced smoke run. Pair 1 runs isolated
then reused; pair 2 reverses that order, and so on. Each pair shuffles both
files and tests using the same Vitest seed (`base seed + zero-based pair
index`). Both arms use one fork at a time. Each sample starts a new Node and
Vitest process, bypassing Nx and the renderer result marker. Vitest's results
and filesystem transform caches and Node's compile cache are disabled; OS
filesystem caches are **not** flushed.

Only five exact `.spec.ts` paths under `apps/desktop/src/app/` are admitted:
`branch-order`, `graph-scroll-markers`, `natural-name-order`, `remote-order`,
and `virtual-list`. These exercise calculations on local data. There is no
suite wildcard or user-supplied filter. Before changing the allowlist, review
both the spec and its imports for side effects. Exclude hooks or mocks that
alter shared state, fake timers, DOM, environment, filesystem, and native IPC.
Update the expected test count only after reviewing the change.

The runner checks successful process exit, no unhandled errors, the exact
module set and per-file case counts, and a passing result with at least one
assertion per test. Vitest reporter events must confirm the same case order
in both arms and five distinct worker IDs versus one reused worker. Failure
exits nonzero; no timing comparison is accepted.

Each invocation prints its unique JSON path under
`test-results/dev-unit-benchmark/`. The receipt records source revision and
dirty status, runtime versions, settings, seeds, actual case order and
results, worker IDs, exit statuses and monotonic process wall times. Positive
`medianPairedSavingMs` means reuse was faster (isolated minus reused per
pair). Compare repeated runs on a quiet host at the same revision; a smoke
run verifies the harness, not a performance target. Neither passing cases
nor timings on this subset justify disabling isolation for other suites. The
normal test configuration is unchanged.
