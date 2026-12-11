# Contributing to Git Khronos

Thank you for helping build a Git client that stays free, local-first, and
pleasant to use.

## Before opening a change

1. Discuss large features or architectural changes in an issue first.
2. Keep changes focused and preserve the Rust boundary around filesystem and
   Git process access.
3. Never add telemetry, mandatory accounts, paid feature gates, or shell-based
   Git command construction.
4. Add tests for Git parsing and state-changing behavior.

When a verified change completes a GitHub issue, put `Fixes #N` in the
solving commit message. To link the pull request itself, also put `Fixes #N`
in its description when it targets the default branch (`main`). A pull
request targeting `dev` does not automatically close the issue. Use `Refs #N`
for partial work. If closing the issue manually, link the solving commit in
the closure comment. See
[GitHub's linking rules](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue#linking-a-pull-request-to-an-issue-using-a-keyword).

## CI failure feedback

Renderer and Linux acceptance matrices stop unfinished siblings after the
first required job fails. Open the failed job directly for its log and
artifacts; unrelated jobs may still be running. A manually dispatched
Desktop CI, Debian qualification, or renderer benchmark run can select
**full-diagnostics** to finish every matrix job after a failure. This does
not relax acceptance or publication checks.

## Local checks

See [Repeatable performance benchmarks](docs/performance-benchmarks.md) for
desktop startup, commit previews, wrapped scrolling, test feedback and build time.

```bash
pnpm install
pnpm check
pnpm test
```

`pnpm lint` is an alias for `pnpm check`, which includes Rust formatting. Run `cargo fmt --all` to fix
formatting before rerunning the checks.
The desktop check runs formatting, renderer checks, and Rust linting in
parallel. Clippy also type-checks all Rust targets, so there is no second
Cargo type-check pass. Nx prepares Tauri’s native icons from the master SVG
before Cargo targets that compile the desktop crate. If invoking Cargo
directly from a fresh checkout, run `pnpm icons:generate` first. The default workspace Rust suite includes the Debian
release-staging tests. Run `pnpm nx run desktop:release-staging-test` to
exercise those local fixtures alone, without signing or publishing.

Desktop CI also checks for unused Rust dependencies with
[cargo-machete](https://github.com/bnjbvr/cargo-machete) (MIT). To run the
same check locally, install the development tool once and scan from the
workspace root:

```sh
cargo install cargo-machete --locked --version 0.10.1
cargo machete --skip-target-dir
```

Review findings before removing a dependency: macros or generated code can
use a crate without an explicit reference in the sources.

For a change-specific local plan, run `pnpm test:changed`. It shows which
checks cover your staged, unstaged, and untracked edits; add `--run` to
execute them. Use `--base origin/dev` to include commits ahead of that
local ref, or `--staged` to select only staged paths. `task prepush` uses the
upstream merge base even with options such as `--workers 2` or `--allow-full`;
pass `--base <ref>` to override it. When separate changes
share a checkout, repeat `--path <repo-relative file>` to plan for just the
files you want to validate. Paths match literally, not as globs. The plan
does not cover excluded changes, and tests still execute the working files.
Compatible browser profiles share one test server by default. Use
`--no-batch-renderer` to run those profiles separately when debugging.
Supply `--native-package /path/to/candidate.deb` to run
mapped packaged scenarios against an archive you already built. The plan
explicitly says if no packaged scenario matches your selected files.
Use `--native-only` with an archive to rerun just those packaged checks,
without repeating source or browser checks. Shared or unmapped changes may
need a broader run, which requires `--allow-full`. IPC contract-test-only changes
run `contracts:check` without desktop or browser tests. Edits to the shared
IPC boundary check generated bindings before broader app validation. Edits to
the standalone Git mail fixtures select the local transport checks. They need
`git-send-email` but never contact a real mail server.
Edits confined to Angular's production bundle budgets run the budget tests
and a production build, without starting browsers. Other Angular workspace
configuration changes still require broad validation and a production build.
This plan never replaces hosted CI or exact-artifact release qualification.
For file-menu changes, `pnpm nx run desktop:e2e:file-actions` checks
keyboard focus, clipboard, rename paths and committed-history navigation
without running the full workspace suite.


For repeated edits that need production optimizations and Angular template
checking, run `pnpm nx run desktop:watch-renderer`. It keeps the compiler
running and writes to `dist/watch/desktop`, separate from package inputs.
This is an iteration target: run `pnpm nx run desktop:build` for the
production mount check and initial-renderer budget report before packaging.

For repeated browser-only checks during an edit, reuse a known local
development server instead of starting Angular for every run. In one shell:

```sh
pnpm nx run desktop:serve --output-style=stream -- --host 127.0.0.1 --port 4257
```

After it reports the current compilation ready, run the relevant profile
from another shell:

```sh
PLAYWRIGHT_PORT=4257 PLAYWRIGHT_REUSE_SERVER=1 pnpm test:changed --run \
  --path apps/desktop/src/app/authentication.component.ts
```

Point reuse only at the server you started in this checkout. Wait for each
rebuild to finish before testing an edit. Omit reuse for a fresh check; CI
and named qualification runs deliberately use a fresh server. For changes
to Git behavior, prefer a focused Rust test using an owned repository before
running the browser or packaged profile.

On Debian or Ubuntu, changes that affect the packaged application should
also build the real installer and run the relevant native acceptance suite.
For example:

```bash
pnpm nx run desktop:package-deb
pnpm nx run desktop:native-smoke
```

Native smoke extracts the package into an isolated fixture and does not
install it on your host. To check an archived candidate instead of the
default local build, use `pnpm nx run desktop:native-smoke -- --package /path/to/candidate.deb`.
If you build with `CARGO_TARGET_DIR`, set the same variable for native smoke
to select that build without an explicit package argument.
For a narrower or installed test, see
[Linux packaged acceptance](docs/linux-acceptance.md).

For fast feedback without rebuilding an installer, run the daily-driver
renderer smoke selection:

```bash
pnpm nx run desktop:e2e -- --project=chromium --grep '@daily-driver-smoke'
```

To run the same smoke suite in WebKit, prepare Playwright's WebKit browser
once with `pnpm exec playwright install webkit`, then run:

```sh
pnpm nx run desktop:e2e-webkit -- --grep '@daily-driver-smoke'
```

This target checks for the browser and probes headless startup before starting Angular. Set
`PLAYWRIGHT_BROWSERS_PATH` for both commands when using a custom browser cache.


It covers startup, occupied branches, working-tree scroll and discard,
stash review, GitLab catalogue navigation, and update consent. It does
not replace the full renderer suite or native/package qualification.

Hosted renderer-progress artifacts also carry a per-spec timing summary
for clean shards that finish without retries or skips. Compare summaries
from the same browser and runner class before changing shard allocation;
summed test times describe workload, not total job wall time.
An advisory comparison of round-robin and duration-weighted placement is
available with `node tools/compare-renderer-shard-load.mjs "$listing" 4 "$reports"/*.timings.json`.
Use a Chromium Playwright listing (`--list --reporter=line`) from the same
revision and timing reports from one complete run. The comparison neither
changes the shard plan nor estimates runner setup time.

New renderer snapshots discard their private dependency and build caches
when the run ends. A finished historical snapshot may still hold its own
`node_modules` or renderer caches. Reclaim those from one identified run
without deleting its source, results, logs or traces:

```bash
node tools/run-validation.mjs status "$run_directory"
node tools/run-validation.mjs reclaim "$run_directory" --completed
```

The second command refuses mismatched or missing receipts, a live recorded
runner, or a source directory that is a Git checkout. Keep it separate
from the opt-in cleanup for interrupted runs.

For old local Linux qualification runs, preview `task clean:archives`.
After confirming the builders are stopped, use `task clean:archives -- --apply`.
Rust development and test builds retain full debug info for workspace crates
and only file/line information for dependencies. Release settings are unchanged.
It preserves installer archives, source and reports. Legacy per-run copies
of pnpm and Node's compile cache are eligible only when the retained
Debian archive matches its recorded checksum. New isolated package builds
discard their private Node compile cache at exit, while an active checkout
keeps its reusable cache.

Use a focused browser spec for renderer-only iteration before rebuilding a
package. The Ubuntu 22.04 theme-cleanup build spent about six minutes
compiling optimized Rust and under 20 seconds building the renderer.
New native reports record elapsed time and phase totals; the installed
acceptance summary shows the three slowest phases without using timings
as pass/fail evidence.

Publisher-enabled Jammy qualification runs the environment suite in parallel
with smoke, GitLab, watcher and LFS checks. Both jobs install and check the
same build artifact, and both must pass. The local theme-cleanup run measured
655 seconds for the environment suite and 307 seconds for the other Jammy
suites. Splitting them removes that serial wait from the test plan; hosted
setup and queue time still affect the actual release duration.

Use conventional, imperative commit subjects and include a Developer
Certificate of Origin sign-off (`git commit -s`). By contributing, you certify
that you have the right to submit the work under GPL-3.0-only.

## Debian release handoff

An offline test-key package can demonstrate compatibility but is not the
package to publish. Keep its checksum, build receipt, and acceptance reports
with the local evidence.

1. On the canonical repository, select an existing stable version tag on
   `main` and run **Qualify Debian release candidate** from `main`. That
   workflow builds with the configured publisher public key and tests the
   exact artifact it produces.
2. After qualification succeeds, sign that exact Debian artifact offline
   with the matching publisher key. Keep the private key and its passphrase
   out of GitHub Actions and the repository.
3. **Publish signed Debian release** accepts the stable tag, successful
   candidate run ID, and public signature. Its verify job checks the
   candidate and the final assets. Only the separately enabled, protected
   `signed-release` job publishes.

Do not substitute a local test-key artifact or reuse evidence from another
package checksum. See [Linux packaged acceptance](docs/linux-acceptance.md)
for the offline verifier and evidence format.

## Product principles

- Git remains the behavioral source of truth.
- Destructive actions explain scope and recoverability before execution.
- Display paths are never treated as executable arguments without validation.
- The application must remain useful without a network connection.
- Accessibility and keyboard operation are feature requirements.
