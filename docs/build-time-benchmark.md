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

### Why the first unchanged command rebuilt

The first Tauri build generated `android/mipmap-anydpi-v26/ic_launcher.xml`
and `android/values/ic_launcher_background.xml` under `apps/desktop/src-tauri/icons/`.
Adding just these files in a fresh source tree reproduced the **exact** package
checksum transition from the first two receipts: `f603a82b781aac694b38259bd6a7d3ee`
→ `5ab482ebc533f478ce53a2942fbf6cb4`. The backend fingerprint and renderer
index hash did not change. The new package build ID still forced a real launcher
build and repack. The Debian source list now excludes these two generator
outputs, not arbitrary XML or the master SVG. An actual source, generator
recipe or dependency change still counts. Neither receipt validation nor final
payload verification changed.

As a checksum control, applying the archived patches to a disposable clone
reproduced all five old receipt checksums and backend fingerprints. With
only the new Task exclusions, the cold, post-cold and unchanged source
checksums were identical (`16c70e62…`), but the renderer (`6186eb93…`) and
native edit (`427bc955…`) each changed it. Adding all generated icons and
schemas instead of just those XML files gave the same result. The eight
targeted package tests included a fresh Task build fixture, identical receipt
bytes on the post-generation rerun, and rebuilding after a master SVG edit.
This checksum control used the earlier real build receipts; it did not time
a new compiler run. See `target/build-time-benchmark/xml-input-proof/`.

**Fixed real-package run:** `post-cold-xml-08e04f3b` built from empty
workspace caches at `08e04f3b745f19a0dee93395b921c469bc55e76f`. The
post-cold check and unchanged command both verified and reused the **first**
archive (`f1a67853…`) and identical receipt bytes (`197aef9f…`). The HTML
edit changed the packaged executable and archive (`f889d843…`) without
changing the backend fingerprint. The Rust edit changed both the backend
fingerprint and archive (`66d9f8cf…`), kept the same renderer index hash and
replayed the nested Nx task. Only that archive's `/usr/bin/git-khronos`
contained the native probe. All three archive hashes matched the receipts.
The private source tree was removed. This run overlapped other functional
work: it verifies execution and reuse, **not** a wall-time improvement.

### Choosing an edit loop

The earlier single-cycle logs above separate compiler work from package checks:

| Edit and command | Caller wall | Work observed |
| --- | ---: | --- |
| HTML, production renderer only | 25.54 s | Angular bundle generation 23.81 s; the **whole** Nx task, including both post-build checks, took 24.5 s. |
| HTML, Debian | 35.46 s | Angular 17.94 s within an 18.6 s Nx task, then Cargo release 7.53 s for the desktop crate. About 9.3 s remained for all other work, not just verification. |
| Launcher Rust, Debian | 158.78 s | Nx local hit (14 ms Nx run; the 17.94 s Angular log and both renderer checks were replayed). The changed backend identity took the conservative desktop-crate clean path. Cargo release took 2m27s; the roughly 12 s remainder includes preparation, bundling, repacking and verification. |

These figures are nested or rounded; do not add Angular time to the Nx
duration, or attribute the whole residual to a single check. The edit
samples are from different stages/runs, not a head-to-head comparison.
For interactive renderer work use `task preview` with sample data; for real
native IPC use `task dev` (debug app and live renderer). To check production
output, run `pnpm nx run desktop:build` without a Debian build. Use
`task package:deb` when validating embedded assets, the release binary or the
archive itself. Do not weaken release compilation or skip receipt/payload
checks to shorten the edit loop.

## Debian archive reproducibility

This is a byte comparison, not a build-time benchmark or a release gate. Use
a policy-checked pnpm installation whose package manifest, workspace file and
lockfile match the revision. Supply the actual pinned pnpm executable, not a
launcher that downloads another version. Warm the Cargo registry archive and
index caches first. No additional downloads, copied compiler outputs, or
shared workspace build caches are intended in the two samples.

```sh
python3 tools/reproduce_deb_builds.py \
  --commit "$(git rev-parse HEAD)" \
  --dependency-workspace "$PWD" \
  --pnpm-executable "$PINNED_PNPM_EXECUTABLE" \
  --output target/local-review/deb-repro-new
python3 tools/compare_deb_reproducibility_test.py
```

The samples run in sequence from two extractions of the same Git archive.
Each has separate absolute paths, HOME, XDG storage, pnpm dependency files,
Cargo registry and empty build target. The experiment keeps the system
toolchain and OS package inventory fixed. The runner records source and
dependency fingerprints, exact package receipts, archives, build logs, and
a JSON comparison of the Debian container, tar entries and metadata, and
ELF sections and build IDs. It removes its temporary compiler and dependency
copies. A standalone recheck of the retained archives needs `dpkg-deb` and
`readelf`:

```sh
python3 tools/compare_deb_reproducibility.py first.deb second.deb \
  --output comparison-recheck.json
```

### Observed result

Two clean local Debian builds of `5eec4ca0e37902768f2d656cd5d6e91f4c950a0a`
on one Linux host, with pnpm 12.23.0, Node 26.13.1 and Rust 1.100.1, used the
same source archive and dependency snapshots. Both passed package validation
and matched their build receipts. The Task checksum and backend input
fingerprint matched; the Debian archives did **not**:

| Build | Debian SHA-256 | Executable ELF build ID |
| --- | --- | --- |
| First | `2d73aa6ddbb2636f3a333baa3cc1423085e1b5d1359cdfe2b5150be8cb845226` | `4be38c56a6e1f5a724fad332d2215f786538c046` |
| Second | `f96abf97bb1f6ef97b07f84e032448e2e7db6cd390540c52eacd6b0a265030a4` | `6acbaab062ee3033d55517310657076dc6d2658f` |

- No `SOURCE_DATE_EPOCH` was set. The container member dates and tar entry
  mtimes differ. Tar entry order remained identical.
- The only regular payload with changed bytes was `usr/bin/git-khronos`.
  It grew by 640 bytes. Debian's `Installed-Size` and the executable's
  entry in `md5sums` changed; other file hashes and listed paths matched.
- The ELF `.rodata`, `.text`, and relocation sections differ. Each
  executable's `.rodata` contains 667 occurrences of its own absolute
  Cargo cache path prefix. This confirms build-path leakage independently
  of archive mtimes. Replacing just those prefixes in extracted `.rodata`
  did not make its bytes identical; it did not test compiler/linker path
  remapping or establish an exhaustive list of nondeterministic inputs.

The local evidence directory
`target/local-review/debian-reproducibility-73-JPtzo7/clean-default-prepared/`
retains both exact archives, receipts, source fingerprint and archive,
comparison JSON, and build logs. `section-diagnostics/` has the extracted
section fingerprints and control-file diffs. The standalone comparator's three
tests cover identical archives, metadata versus payload changes, and malformed
headers. Initial offline setup attempts that did not reach compilation were
not used as samples. This is a fixed-host, two-sample result; no launch,
installation or performance qualification was performed. A separate controlled
pair should test a fixed epoch and compiler path remapping independently before
claiming a reproducible build.
