# Fail-fast audit: desktop build through release

Scope: local Task/Nx, Tauri packaging, qualification and CI at `315ef918`.
This is a source review and a handful of local probes, not a claim that every
failure was reproduced. The recommendations below are not new mandatory gates.

## What cost time

A scratch worktree linked its top-level dependency tree outside the checkout.
The renderer built, but its stats contained paths the notice collector correctly
refused. The first Debian attempt failed **12m51s** in, after native compilation
and linking. Rebuilding with a worktree-local frozen dependency tree fixed it.

Two gates are now implemented: `tools/build-linux-package.sh` rejects a broken
or external root link before the build, and the Tauri **beforeBuildCommand**
runs the same frontend validator after Nx, including cache hits. The original
**beforeBundleCommand** still checks the final inputs. Local single observations:
42 ms for the link regression test, 101 ms for the malformed-notice test,
257 ms for a valid read-only preflight. These are not performance guarantees.
The bad-link test covers the Linux wrapper, not arbitrary direct Cargo builds.

## Recommended order

1. Preserve verified no-op receipt reuse. On a miss, validate paths, permissions,
   tools, target, manifests and metadata before starting a pending build or cleaning.
2. Run the production renderer and validate generated metadata before expensive Rust
   work. Use one canonical command shared by Task, Tauri and CI; don't build it twice.
3. Check source identity at phase boundaries. Publish receipts only after verifying
   the actual archive. Preserve prior evidence and failure diagnostics.
4. Preflight every cohort, run one untimed end-to-end pilot per variant, then
   alternate timed trials without concurrent builds. Abort on correctness errors,
   not an isolated slow observation.

## Candidates, in priority order

Each row names the proposed earlier failure and the code to exercise. **P0**
prevents wasted release builds or entire matrices. **P1** targets narrower
workflows. **P2** improves diagnosis and CI scheduling. Group related checks
in one read-only report; stop before the next expensive phase, not after the
first missing executable in a list.

| ID | Earlier check and regression case | Current evidence / boundary |
|---|---|---|
| P0.1 | Run the target-specific Rust notice collector and toolchain pin checks immediately after dependency fetch. Exercise missing supplemental terms, changed adapter callers, invalid toolchain and wrong target. | `tools/prepare-rust-notices.mjs:32,65,133`, `tools/prepare-linux-package.mjs`. Linux x86-64 local read-only probe: 327 ms toolchain + 4.281 s collector. Use the actual target, not a guessed host. On a cold cache, distinguish fetch required from invalid licensing. Keep final validation. |
| P0.2 | Validate build dependencies by flavor before Cargo: locked manifest resolution, pinned Rust/Cargo, target libraries, C compiler, pkg-config GTK/WebKit and selected linker. For the optimized local branch try a tiny link with its actual LLD flags. | `Taskfile.yml:13` checks versions of only a subset. `tools/cargo-local-deb.sh` applies flags to the final executable. Don't force LLD on explicitly overridden toolchains. |
| P0.3 | Probe post-build tools early: dpkg-deb, dpkg, gzip, cmp and required archive/compression support for Debian; readelf for ABI gates; Python and evidence tools where requested. Test with one absent tool per flavor. | `tools/manage-linux-package.sh:32,108,161,220`, `tools/check-linux-abi.mjs:84`, `tools/build-linux-package.sh`. Don't require Debian tools for unrelated builds. |
| P0.4 | Check writable staging, Cargo target, bundle, receipt, temporary, evidence and output directories. Probe free space and inodes on each distinct filesystem. Refuse unusable paths, warn on uncertain capacity. | `tools/build-linux-package.sh` creates TMPDIR after clean. `docs/build-time-benchmark.md` already defines benchmark-only space gates; don't apply its cold-clone threshold to incremental builds. |
| P0.5 | Verify static packaging inputs: Debian copyright, manual, changelog, desktop template, notices, declared file mappings, icon master, manifest names/versions and required permissions. Inject a missing manual or mismatched package name. | `tools/prepare-linux-package.mjs`, `apps/desktop/src-tauri/tauri.conf.json`, `tools/manage-linux-package.sh:146–241`. Check declarations early; generated paths and actual installed modes still need final inspection. |
| P0.6 | Split receipt ownership from destructive preparation. Under the existing lock, validate frontend inputs and build settings before pending-receipt creation and Cargo clean where safe. Test invalid renderer with a pre-existing verified package. | `tools/build-linux-package.sh:78–118`, `tools/package-build-receipt.mjs:126–160`. Today a failed beforeBuild can leave pending state and force conservative rework. Never bypass live-owner or shared-target protection, or permit stale reuse after outputs changed. |
| P0.7 | Verify source stability after renderer preparation and before bundling/receipt completion. Change a Rust input or lockfile mid-build in an owned fixture. | The wrapper checks its own digest; receipt completion checks the supplied checksum and outputs. Neither alone proves the complete source set remained fixed. Reuse Task's source definitions, including generated-file exclusions, not a second hand-written list. |
| P0.8 | Validate all archives' actual SHA-256, canonical names, versions, architecture and cohort labels before the first sample. Negative test: corrupt only the last variant. | `tools/run-native-performance-comparison.py:100–110,136–169` checks file existence up front and delegates each digest to the individual run. Keep private-copy checks in `tools/native_acceptance.py:2206–2254` to cover replacement races. |
| P0.9 | Preflight the complete experiment: load helpers, fixture inputs, modes and output schema; confirm expected variant flags. Run one excluded pilot per cohort and validate exact bytes, teardown and metric presence before repetitions. | During this audit a missing local terminal helper stopped a pilot after image/JSON work. Existing comparison code counts receipts per run but does the full comparison at the end. Reject missing or incompatible fields immediately. |
| P0.10 | Sequence generated IPC consumers after successful export/check. Run the cheap contract typecheck first, then verify the exact exported surface before renderer suites. | `libs/contracts/project.json:7–28`, `tools/generate-ipc.mjs`. A live command with eleven parameters failed Specta export; a concurrent renderer start saw stale bindings. Avoid concurrent writes to generated files. Don't run an expensive exporter unconditionally on a verified package hit. |
| P1.1 | Precheck package-specific configuration: publisher key format for trust-required modes, effective target/profile overrides, JSON overlays, configured runner, evidence directory and executable bits. | `Taskfile.yml:182–193`, `tools/package-build-receipt.mjs:17–30`, `tools/cargo-jammy-evidence.sh:9`. A fingerprint isn't semantic validation. Preserve explicit missing-trust fixtures and never print secrets. |
| P1.2 | Before an install-triggered build check apt-get, dpkg-query, intended host/architecture, and availability of an elevation path for actual install only. Check legacy guard presence when applicable. | `Taskfile.yml:334–355`, `tools/manage-linux-package.sh:262–316`. No elevation prompt, installation or destructive simulation in build-only preflight. Resolve package conflicts using the exact artifact later. |
| P1.3 | Check renderer lockfile consistency, dependency resolution, required CLI binaries, test browser availability and port ownership before building servers. Reject broken nested links or missing reviewed plugin supplements. | Root-link validation doesn't detect individual broken links. Reuse `tools/check-renderer-browser.mjs`, `tools/prepare-frontend-notices.mjs` and `playwright.config.ts`; accept normal internal pnpm links. Check the actual browser project selected. |
| P1.4 | After every renderer cache restore verify index, expected JS/CSS/stats, absence of preview-only assets and budget report identity. Exercise truncated cached JS or omitted stats. | `apps/desktop/project.json:640–668` puts production checks inside a cacheable target. The new external notice gate validates notice inputs, not every renderer invariant. Keep cache keys aligned with validation scripts. |
| P1.5 | Verify source-side notice inventory and registry source pins after fetch, before release builds. Check target-specific Windows loader inputs separately from compiled output. | `tools/prepare-frontend-notices.mjs:154`, `tools/check-registry-sources.py`, `tools/prepare-rust-notices.mjs:96–132`. Don't assume all target archives are present on every host. |
| P1.6 | Check optional native capabilities by suite before building fixtures: private display, D-Bus, driver compatibility, Python modules, signing tools, tmux, LFS features, required Git capabilities. Report intended fallback versus required coverage. | `tools/native_acceptance.py:2217–2233,2291–2315` already checks many tools. `tools/native_terminal_live_scenarios.py:81–86` distinguishes unavailable tmux. Don't reject deliberate missing-tool scenarios. |
| P1.7 | Add bounded phase deadlines and progress timestamps to packaging, cohort subprocesses and driver waits. Test an unresponsive helper, a slow but live linker and loss of the owner. Stop only owned descendants and retain partial evidence. | `tools/run-native-performance-comparison.py:153–165` uses a blocking subprocess with no outer deadline. Use elapsed and process state, not log silence alone. |
| P1.8 | Before a matrix, check environment equivalence, private viewport, compositing mode, fixture hashes, available storage, background build activity and sufficient sample count. Compare the first pair's context before continuing. | `tools/run-native-performance-comparison.py:63–132`, `tools/compare-native-performance.py`. Preserve deliberate same-hash noise and graphics comparisons. No p95 claims under 30 samples. |
| P1.9 | Stage and checksum-verify release tooling such as Syft before the expensive build or independently in parallel; check output collisions and allowed artifact names before staging. | `.github/workflows/release.yml:105–154` provisions Syft after building. Still generate the SBOM from the exact selected artifact. |
| P1.10 | Check publication prerequisites without accessing signing material in untrusted jobs: intended mode, recipient format, policy, environment availability, immutable ref and required permissions. | `.github/workflows/windows-package-preflight.yml:61,140`, `.github/workflows/publish-signed-debian.yml:40–78`. Reuse existing checks; preserve protected-job boundaries and final revalidation. |
| P2.1 | Run cheap workflow, manifest, shell syntax, formatting, generated binding and fixture checks before expensive jobs when they are shared prerequisites. Consider a short common gate, not a dependency on the entire static suite. | `.github/workflows/ci.yml:82,111,177,273,303` starts independent jobs. `fast-feedback.yml` is separate. Trade a small delay on green builds against runner minutes saved on invalid inputs. |
| P2.2 | Keep a focused smoke subset before exhaustive browser/native lanes. Explicitly fail if the selected filter discovers zero tests, skips all required cases or omits a configured project. | `.github/workflows/fast-feedback.yml:39–60`, `ci.yml:182,520`. Preserve the full-diagnostics option; don't suppress other failure evidence when requested. |
| P2.3 | Emit a path-safe stage, failed invariant, next action, elapsed time and cache decision for each gate. Differentiate missing metadata, unsupported path, pin mismatch and unsupported license without logging untrusted strings. | `tools/prepare-frontend-notices.mjs:255` intentionally hides malformed contents. `Taskfile.yml` suppresses receipt-check stderr for normal cache misses. Offer opt-in reason codes, not raw dumps. |
| P2.4 | Make isolated qualification reuse the repository's private dependency-copy/lockfile policy rather than symlinking a checkout. Validate helper completeness and scratch cleanup ownership before launch. | `docs/build-time-benchmark.md:26–35`. Keep one reusable cache per toolchain; retain immutable archives, source/patch identity, hashes, reports and failure logs. |

## Existing gates to preserve

- Linux workspace lock, cache-cleanup preflight, watcher checks, pending-owner
  verification, receipt/output fingerprints, Jammy host gate, and AppImage
  tool/notice planning already exist. Don't repeat them under different rules.
- Windows already fetches locked target dependencies and runs the production
  notice hook before compiling the release executable. macOS has a separate
  diagnostic notice workflow. CI checks browser launch and can cancel sibling
  shards; release already checks tag, version and public key early.
- Native acceptance checks package identity before launching. The comparison
  runner validates option combinations and stops on child failure. Extend this
  to cohort-wide readiness rather than weakening individual checks.

## Checks that must stay late

No preflight can establish final linked ABI, actual packaged bytes and modes,
embedded version/trust, shipped attribution coverage, artifact signature,
installed upgrade/removal behavior, platform acceptance, WebKit rendering,
PTY cleanup or performance distributions. Preserve the final validators and
recheck mutable inputs. Stop immediately for correctness failures; collect the
planned samples before deciding a median. A passing preflight is not a release.
