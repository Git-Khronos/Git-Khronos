# Required build time

Measure the production renderer separately from building and verifying a local Debian package. These are **wall times to the caller**, not compiler CPU times. Run from a prepared Linux checkout, with Python 3.11+, GNU `cp`, the pinned frontend dependencies in `node_modules`, and (for Debian) the normal offline-ready Rust/Tauri and Debian toolchain.

```sh
python3 tools/benchmark_build_time.py renderer --samples 3 --run-id renderer-a
python3 tools/benchmark_build_time.py deb --samples 3 --run-id deb-a
```

Choose a fresh ID or omit it for a generated one. `--samples 1` is the shortest functional check; the Debian sequence still builds **three or four real release packages**. It does not install an application or run a native acceptance test. The benchmark itself installs no dependencies. Coordinate these commands with other host users: concurrent builds, native smoke, power limits, thermal state and filesystem pressure affect wall time.

| Case | What the command must actually do |
| --- | --- |
| `empty-build-cache` | Build once from the selected commit in a fresh clone with no Cargo target, Task receipt/checksum, Nx result, Angular compiler cache or renderer outputs from an earlier run. |
| `post-cold-check` (Debian only) | Immediately rerun after first-time asset generation. If Task now sees different input bytes, retain the new build/receipt as a separate transition, **not a cache hit**. If it reuses the first package, record that instead. |
| `unchanged` | Run the *same* command again without editing anything. Require Nx to report reuse, or require final Debian verification without a new package build receipt. |
| `renderer-edit` | Change an HTML meta value only in the clone. Require renderer execution or a newly built and verified package. Check that the built index contains the new value. On Debian the Task input checksum must change, but the backend input must not. |
| `native-edit` (Debian only) | Change only the launcher source by passing a unique string to `std::hint::black_box`. Require a changed backend input, the string in the release executable, a new receipt, and final package verification. |

The command under test is exactly `pnpm nx run desktop:build --output-style=static` (the default production configuration, including its post-build checks) or `task package:deb` (including its normal locks, receipt checks, Tauri build when needed, and final payload verification). A replayed Angular console log is **not** evidence that Angular ran: the Nx cache summary takes precedence. “Native incremental” means a required build after **one native input change**, with prior outputs available. It does not assert that Cargo enabled its incremental compiler, that it recompiled a particular set of crates, or that every nested build step executed. Use the sample log for that detail.

One invocation measures the empty-cache case and, for Debian, the post-cold check once. It then runs 1–5 warm cycles in table order, without resetting caches between commands. Each edit has a different deterministic value; a native edit retains the preceding renderer edit. To sample another initially empty build cache, start another invocation. Do not call this machine-cold: pnpm dependencies are pre-provisioned, Cargo's offline registry and installed toolchains are shared, the OS page cache is not flushed, and host tools can have their own caches. Absolute build paths also vary between invocations. Do not compare cold, warm-edit and unchanged rows as samples of the same population.

## Inputs, storage and evidence

The tool shallow-clones **committed HEAD**, not the current working tree or index. To pin both modes or replay an earlier report on a moving branch, pass `--commit <full-local-commit-id>`; it fetches that object into the disposable repository without switching the shared checkout. Uncommitted changes are not benchmarked. It copies only the installed root pnpm layout, without linking writable files to the checkout; supported hoist links pointing to an old install location are redirected to the exact package in the private copy. Supply dependencies prepared for the recorded lockfile. The current checkout's lockfile, dependency manifest and pnpm workspace configuration must match that commit. The installed lock fingerprint is recorded separately; it is not a verification of every dependency byte. Remote Nx caching and the Nx daemon are disabled; the build runs without inherited compiler/target overrides, custom Task flags or signing keys. The canonical package preflight still applies.

Evidence is under `target/build-time-benchmark/<id>/`:

* `report.json`: tool and source identities, host/tool versions, setup commands and elapsed times, per-command argv, exit code, load average, observed execution/reuse, output hashes and timing samples. `commandSecondsByCase` reports count, median and range per case only after a complete pass.
* `source.tar.gz`, `driver.py`, per-sample cumulative Git patches: exact committed source, benchmark implementation and measured edits. Apply a sample patch to the archived base, not to the preceding sample.
* Individual `.log` files, including failures. `commandSeconds` uses a monotonic clock around the complete child command; it **includes** the command's own input hashing, planning, lock processing, validation and internal output hashing. The harness does not estimate or subtract those costs. Setup is untimed **with respect to the sample** and reported separately. `outputHashSeconds` is the harness's independent digest time *within* post-command `evidenceSeconds`, which also includes copying and checking evidence. Neither is part of command wall time. `sourceArchiveHashSeconds` is a subset of setup time.
* For Debian: each sample's original completed `.receipt.json` and the exact verified `<sha256>.deb`, retained once per distinct digest. Receipts contain original absolute clone paths; use the report's retained filenames after cleanup. To check retained bytes, run `sha256sum target/build-time-benchmark/<id>/*.deb` and compare to both the report and `outputs.package.sha256` in each receipt.

Only one benchmark runs at a time per checkout. It requires at least 16 GiB available for Debian or 2 GiB for renderer; this is a free-space check, **not a filesystem quota**. There is one private source/build tree per invocation, removed on ordinary success, failure or interruption. No persistent Git worktree, shared cache cleanup or lock deletion is needed. A hard kill may leave `<id>/source`; confirm its runner **and descendants** have stopped before reclaiming that one private directory. Retain the report, logs, sources and exact packages, not build objects. Failed or incomplete reports are diagnostic only.

For comparisons use a quiet host, the same revision/dependency state or documented candidate change, and identical toolchain and cycle counts. Repeat independent invocations and alternate candidate order. One functional cycle on a shared host is not a speedup, p95, CI budget or release estimate. To test the evidence classifiers without compiling:

```sh
python3 tools/benchmark_build_time_test.py
```

## Functional validation

The following single-cycle commands ran successfully on a shared Linux host. Both reports identify source commit `0eb6cb7b68eae920c2f76f7ecb7586c01bf4bb67` (the Debian run ID is only a label). The optional commit selector was added between runs; each report pins its own driver copy.

```sh
python3 tools/benchmark_build_time.py deb --run-id functional-deb-3610cc9-c
python3 tools/benchmark_build_time.py renderer \
  --commit 0eb6cb7b68eae920c2f76f7ecb7586c01bf4bb67 --run-id functional-renderer-0eb6cb7
python3 tools/benchmark_build_time_test.py
```

The renderer executed, replayed its local Nx result, then executed after the HTML edit. Debian built from empty workspace caches, built once more with a changed Task input checksum after asset generation, then **verified and reused the exact second archive**. Both HTML-only and Rust-only changes produced new verified packages; the nested renderer log on the Rust edit showed a local Nx hit. The final native-edit archive SHA-256 was `ca412ea561c047a44ed0cbda15285eac20327ac2c7c36723b99ce838c8238f50`. Four distinct archives, five completed receipts, and per-case commands, wall times and logs remain in the Debian evidence directory. Both disposable clones were removed. These are functional observations, not benchmark thresholds or release qualification.
