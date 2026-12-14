// Local feedback only; this is not a replacement for release checks.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const split = value => value.split('\0').filter(Boolean);
const profiles = [
  [/^conflict-editor\.component\.(?:ts|html|scss)$/, 'merge-conflicts'],
  [/^worktree-(?:lock|move|registration)-dialog\.component\.(?:ts|html|scss)$/, 'worktrees'],
  [/^checkout-worktree-dialog\.component\.(?:ts|html|scss)$/, 'branch-checkout'],
  [/^submodule-state-review\.component\.(?:ts|html|scss)$/, 'submodules'],
  [/^repository-confirmations\.component\.(?:ts|html|scss)$/, 'repository-confirmations'],
  [/^history-review-dialog\.component\.(?:ts|html|scss)$/, 'history-confirmations'],
  [/^(?:reference-action-dialog|reference-edit-dialogs|tag-creation-dialog|branch-upstream-dialog)\.component\.(?:ts|html|scss)$/, 'reference-actions'],
  [/^branch-workflow-dialog\.component\.(?:ts|html|scss)$/, 'branch-workflows'],
  [/^gitlab-(projects|fork-create|fork-records)\.component\./, 'gitlab'],
  [/^working-file-editor\.component\.(?:ts|html|scss)$/, 'editor'],
  [/^working-tree-summary\.component\.(?:ts|html|scss)$/, 'recaps'],
  [/^graph-viewport\.component\.(?:ts|html|scss)$/, 'graph'],
  [/^(?:discard-recovery-display\.ts|saved-discard-list\.component\.(?:ts|html|scss))$/, 'discard'],
  [/^stash-(?:options|delete|clear)-dialog\.component\.(?:ts|html|scss)$/, 'stash'],
  [/^history-search\.component\.(?:ts|html|scss)$/, 'history-search'],
  [/^fetch-options-dialog\.component\.(?:ts|html|scss)$/, 'transport'],
  [/^git-documentation(?:-dialog\.component|\.service)\.(?:ts|html|scss)$/, 'git-documentation'],
  [/^application-updates-dialog\.component\./, 'updates'],
  [/^main-menu-content\.component\.scss$/, 'menus'],
];
const prefix = 'apps/desktop/src/app/';
const rendererSourceChecks = [
  [/^conflict-blocks\.ts$/, 'merge-conflicts', 'conflict-blocks.spec.ts'],
  [/^markdown-preview(?:\.component|\.worker)?\.ts$/, 'editor', 'markdown-preview.spec.ts'],
  [/^application-updates\.service\.ts$/, 'updates', 'application-updates.service.spec.ts'],
  [/^application-update-shortcut\.ts$/, 'updates', 'application-update-shortcut.spec.ts'],
  [/^submodule-findings\.ts$/, 'submodules', 'submodule-findings.spec.ts'],
  [/^git-documentation-topics\.ts$/, 'git-documentation', 'git-documentation-topics.spec.ts'],
];
const rendererFixtureSpecs = new Map([
  ['e2e/renderer/history-search-fixture.ts', ['file-action-menu', 'history-search']],
  ['e2e/renderer/preview-repository-ready.ts', [
    'destructive-review-focus', 'graph-filter-worktree-scope', 'merge-parent-inspector', 'workspace-layout',
    'branch-rename-scope', 'branch-workflows', 'commit-action-menu', 'commit-edit', 'confirmation-keyboard', 'header-identity-lifecycle', 'history-review-loading', 'lfs-tracking', 'mainline-replay', 'merge-preview', 'operation-recovery',
    'ordered-revert', 'rebase-split', 'repository-confirmation-scope', 'stash-action-lifecycle', 'stash-delete-lifecycle', 'stash-review-scope',
    'deferred-action-scope', 'reference-action-scope', 'reference-actions', 'workspace-center', 'worktree-registration',
  ]],
  ['e2e/renderer/graph-layout-test-helpers.ts', ['graph-columns', 'graph-layout-readiness']],
  ['e2e/renderer/lazy-chunk-routing.ts', [
    'bisect-review-scope', 'deferred-compact-toolbar', 'deferred-graph-settings', 'deferred-main-menu',
    'deferred-toolbar-options', 'revision-inspector-loading', 'startup-failures',
  ]],
]);
// Representative focused suites; this is not a transitive Python dependency graph.
const mailFixtureTargets = new Map([
  ['tools/check-send-email-transport.py', ['send-email-transport-test']],
  ['tools/check-send-email-smtp.py', ['send-email-smtp-test']],
  ['tools/send_email_fixture_tool.py', ['send-email-transport-test', 'send-email-smtp-test']],
]);
// These core integration tests live in lib.rs::tests rather than in the production modules.
const gitReportFilters = new Map([
  ['content_search', ['tests::content_search_']],
  ['porcelain_reports', ['porcelain_reports::tests::', 'tests::history_drop_']],
  ['revision_reports', ['tests::revision_reports_']],
]);
const graphMenuSpecs = ['commit-action-menu', 'deferred-graph-actions', 'context-menu-interactions', 'context-branch-scope'];
const commandWorkflowUiSpecs = new Map([
  ['graph-action-menu.component.ts', graphMenuSpecs],
  ['graph-action-menu.component.html', graphMenuSpecs],
  ['graph-action-menu.component.scss', graphMenuSpecs],
  ['workspace-center.component.ts', ['workspace-center']],
  ['command-palette-actions.ts', ['command-palette', 'workspace-center']],
]);
const nativeWorkflows = 'native-git-command-workflows';
const nativeWorkflowUi = 'native-git-command-workflows-ui';
const packagedScenarios = new Map([
  ['tools/native_git_command_scenarios.py', [nativeWorkflows, nativeWorkflowUi]],
  ['tools/native_authentication_scenarios.py', ['native-authentication-prompt']],
  ['tools/native_application_updates_scenarios.py', ['native-application-updates', 'native-application-update-release-link']],
  ['tools/native_clipboard_fixture.py', ['native-application-updates', 'native-kernel-submission', 'native-file-menu-copy']],
  ['tools/native_desktop_launcher_fixture.py', ['native-git-documentation', 'native-application-update-release-link', 'native-file-manager-launch']],
  ['tools/native_file_manager_scenarios.py', ['native-file-manager-launch']],
  ['tools/native_setup_keyboard_scenarios.py', ['native-setup-keyboard']],
  ['tools/native_context_branch_scenarios.py', ['native-setup-keyboard']],
  ['tools/native_main_menu_scenarios.py', ['native-smoke']],
  ['tools/native_remote_review_scenarios.py', ['native-remote-reviews']],
  ['tools/native_stash_review_scenarios.py', ['native-stash-review', 'native-stash-selection']],
  ['tools/native_working_file_history_scenarios.py', ['native-working-file-history']],
  ['tools/native_tracked_file_search_scenarios.py', [
    'native-tracked-file-search', 'native-file-history', 'native-file-history-search-copy', 'native-file-menu-copy',
  ]],
  ['tools/native_conflict_navigation_scenarios.py', ['native-conflict-draft-copy']],
  ['tools/native_commit_signing_scenarios.py', ['native-signed-commit']],
  ['tools/native_signed_tag_scenarios.py', ['native-signed-tag']],
  ['tools/native_x509_signing_fixture.py', ['native-signed-commit', 'native-signed-tag']],
  ['tools/native_kernel_submission_scenarios.py', ['native-kernel-submission']],
  ['tools/native_watcher_scenarios.py', [
    'native-watcher-refresh', 'native-watcher-checkout', 'native-watcher-reftable', 'native-watcher-worktree-reopen', 'native-watcher-shallow-history',
  ]],
  ['tools/native_lfs_snapshot_scenarios.py', ['native-lfs-snapshot-timeout']],
  ['tools/native_lfs_transfer_scenarios.py', ['native-lfs-transfer']],
  ['tools/native_lfs_diagnostics_scenarios.py', ['native-lfs-diagnostics', 'native-lfs-diagnostic-deadlines']],
  ['tools/native_lfs_lock_ui_scenarios.py', ['native-lfs-lock-actions']],
  ['tools/native_feature_rebase_scenarios.py', ['native-feature-rebase', 'native-merge-rebase-review']],
  ['tools/native_gitlab_fork_scenarios.py', ['native-gitlab-fork-ui']],
  ['tools/native_git_documentation_scenarios.py', ['native-git-documentation']],
  ['tools/native_gitlab_scenarios.py', ['native-gitlab', 'native-gitlab-fork-ui']],
  ['tools/native_gitlab_clone_scenarios.py', ['native-gitlab']],
  ['tools/native_gitlab_ssh_fixture.py', ['native-gitlab', 'native-ssh-host-trust']],
  ['tools/native_gitlab_ssh_scenarios.py', ['native-gitlab', 'native-ssh-host-trust']],
  ['tools/native_repository_open_scenarios.py', ['native-repository-open-scope']],
  ['tools/native_repository_creation_scenarios.py', ['native-repository-creation-scope']],
  ['tools/native_repository_navigation.py', [
    'native-repository-open-scope', 'native-repository-creation-scope', 'native-gitlab', 'native-gitlab-fork-ui',
  ]],
  ['tools/native_first_status_scenarios.py', ['native-first-status']],
  ['tools/native_unstaged_summary_scenarios.py', ['native-working-tree-recaps']],
  ['tools/native_branch_picker_scenarios.py', ['native-branch-picker-exact']],
  ['tools/native_diff_line_selection_scenarios.py', ['native-diff-line-selection', 'native-diff-rendering']],
  ['tools/native_workspace_overview_scenarios.py', ['native-workspace-overview-parallel']],
  ['tools/native_workspace_batch_scenarios.py', ['native-workspace-batch']],
  ['tools/native_workspace_locate_scenarios.py', ['native-workspace-bulk-locate']],
  ['tools/native_worktree_scenarios.py', ['native-worktrees', 'native-worktree-reservation']],
  ['tools/native_sparse_checkout_scenarios.py', ['native-sparse-checkout']],
  ['tools/native_submodule_initialize_scenarios.py', ['native-submodule-initialize']],
  ['tools/native_submodule_update_scenarios.py', ['native-submodule-update']],
  ['tools/native_discard_subset_scenarios.py', [
    'native-discard-subset', 'native-discard-busy', 'native-discard-deletion',
    'native-discard-stale-review', 'native-discard-large-compact', 'native-discard-limit',
  ]],
]);
const debianWorkflowSources = new Set([
  'tools/build-linux-package.sh', 'tools/cargo-local-deb.sh', 'tools/manage-linux-package.sh',
  'tools/package-build-receipt.mjs',
  'tools/check-linux-package-watcher.mjs',
  '.github/workflows/linux-package-acceptance.yml',
  '.github/workflows/release.yml',
  '.github/workflows/publish-signed-debian.yml',
]);
const releaseEvidenceSpecs = [
  'tools/report-installed-acceptance.test.mjs',
  'tools/run-focused-installed-acceptance.test.mjs',
  'tools/package-deb.test.mjs',
];
const packageSourceTests = new Map([
  ['tools/check-registry-sources.py', 'tools/check-debian-notice-inventory.test.mjs'],
  ['tools/debian-payload-hashes.py', 'tools/check-debian-notice-inventory.test.mjs'],
  ['tools/check-hosted-debian-release.sh', 'tools/check-debian-update-evidence.test.mjs'],
  ['tools/cargo-jammy-evidence.sh', 'tools/report-thin-link.test.mjs'],
  ['tools/report-launcher-lines.py', 'tools/report-thin-link.test.mjs'],
  ['tools/finish-linux-package-cache.mjs', 'tools/finish-linux-package-cache.test.mjs'],
  ['tools/run-focused-installed-acceptance.mjs', 'tools/run-focused-installed-acceptance.test.mjs'],
  ['tools/verify-signed-debian-installer.sh', 'tools/package-deb.test.mjs'],
  ['tools/sign-qualified-debian.sh', 'tools/package-deb.test.mjs'],
  ['tools/windows_candidate.py', 'tools/check-windows-bundle.test.mjs'],
  ['tools/windows_candidate_test.py', 'tools/check-windows-bundle.test.mjs'],
  ['tools/project_signing.py', 'tools/package-deb.test.mjs'],
  ['tools/project_signing_test.py', 'tools/package-deb.test.mjs'],
  ['tools/sign-downloaded-release.sh', 'tools/package-deb.test.mjs'],
  ['tools/check-debian-release-version.sh', 'tools/package-deb.test.mjs'],
  ['tools/submit-signed-debian-release.sh', 'tools/check-debian-candidate-run.test.mjs'],
  ['tools/sign-and-submit-qualified-debian.sh', 'tools/check-debian-candidate-run.test.mjs'],
  ['tools/download-qualified-debian.sh', 'tools/check-debian-candidate-run.test.mjs'],
  ['tools/check-debian-candidate-run.mjs', 'tools/check-debian-candidate-run.test.mjs'],
]);
// These are named #[cfg(test)] modules, not shared helpers or production code.
const gitCoreTestModules = new Set([
  'branch_comparison_tests', 'no_commit_replay_tests', 'ordered_revert_tests',
  'rebase_split_tests', 'reference_actions_tests', 'reference_rename_tests',
  'selected_rebase_tests', 'stash_file_restore_tests',
  ...(process.platform === 'win32' ? [] : ['literal_file_tests', 'transport_stderr_tests']),
]);
const { values } = parseArgs({ allowNegative: true, options: {
  help: { type: 'boolean', short: 'h' },
  base: { type: 'string' },
  upstream: { type: 'boolean' },
  staged: { type: 'boolean' },
  path: { type: 'string', multiple: true },
  workers: { type: 'string' },
  webkit: { type: 'boolean' },
  'renderer-grep': { type: 'string' },
  'batch-renderer': { type: 'boolean', default: true },
  run: { type: 'boolean' },
  'native-package': { type: 'string' },
  'native-package-sha256': { type: 'string' },
  'native-output': { type: 'string' },
  'native-only': { type: 'boolean' },
  'native-parallel': { type: 'string' },
  'allow-full': { type: 'boolean' },
} });

if (values.help) {
  console.log(`Usage: pnpm test:changed [--base <local Git ref>] [--upstream] [--staged] [--path <repo-relative file> ...] [--workers <count>] [--webkit] [--no-batch-renderer] [--renderer-grep <pattern>] [--native-package <archive.deb> [--native-package-sha256 <sha256>] [--native-output <directory>] [--native-only] [--native-parallel <2–4>]] [--run [--allow-full]]

Preview checks for staged, unstaged and untracked changes against HEAD by default.
Use --base to compare against another local commit, for example origin/dev.
Use --upstream for the upstream merge base when available; an explicit --base takes precedence.
Use --staged to select only changes in the index relative to the base.
Repeat --path to plan for an exact subset of changed files; other changes are not covered.
Tests still run against your working files, not an isolated staged snapshot.
Use --workers to override the browser worker count and --webkit to select WebKit.
Compatible file or tag profiles share a browser server by default; use --no-batch-renderer for separate runs.
Use --renderer-grep for a title filter. Compatible browser profiles share one run; other checks are unchanged.
Use --native-package to include mapped native scenario suites with an explicit Debian archive.
Packaged suites pin the selected archive checksum. Use --native-package-sha256 to require a previously reviewed checksum.
Use --native-output to group packaged evidence under a chosen directory.
Use --native-only to plan only mapped packaged suites; source and browser checks are omitted.
Use --native-parallel 2–4 to run multiple packaged profiles concurrently; other checks stay sequential.
Use --run for focused checks; add --allow-full to execute a broad fallback.
This command does not fetch or replace the release test suite.`);
  process.exit(0);
}

if (values.workers !== undefined && !/^[1-9][0-9]{0,2}$/.test(values.workers)) {
  console.error('--workers must be a positive integer from 1 to 999.');
  process.exit(2);
}

let nativePackage;
const nativeChecksum = values['native-package-sha256'];
const nativeOnly = values['native-only'];
const nativeParallel = values['native-parallel'];
const outputValue = values['native-output'];
const nativeOutput = outputValue ? resolve(outputValue) : undefined;
if (outputValue !== undefined) {
  if (!nativeOutput || !values['native-package'] || /[^-\w./ ]/.test(nativeOutput)) {
    console.error('--native-output requires --native-package and a plain directory path (letters, digits, spaces, dots, hyphens and underscores).');
    process.exit(2);
  }
  const existing = statSync(nativeOutput, { throwIfNoEntry: false });
  if (existing && !existing.isDirectory()) {
    console.error('--native-output must name a directory, not an existing file.');
    process.exit(2);
  }
}
if (nativeParallel !== undefined && (!values['native-package'] || !/^[234]$/.test(nativeParallel))) {
  console.error('--native-parallel requires --native-package and an integer from 2 to 4.');
  process.exit(2);
}
if (nativeOnly && (!values['native-package'] || values.webkit || values.workers !== undefined || values['renderer-grep'] !== undefined)) {
  console.error('--native-only requires --native-package and cannot be combined with browser selection options.');
  process.exit(2);
}
if (nativeChecksum !== undefined
    && (!values['native-package'] || !/^[0-9a-fA-F]{64}$/.test(nativeChecksum))) {
  console.error('--native-package-sha256 requires --native-package and a 64-character hexadecimal checksum.');
  process.exit(2);
}
if (values['native-package'] !== undefined) {
  nativePackage = resolve(values['native-package']);
  if (!nativePackage.endsWith('.deb') || !statSync(nativePackage, { throwIfNoEntry: false })?.isFile()) {
    console.error('--native-package requires the path to an existing .deb file.');
    process.exit(2);
  }
  // Nx run-commands forwards these arguments through a shell. Refuse
  // expansions instead of potentially launching a different archive.
  if (process.platform !== 'win32' && /[=$`\\'"\x00-\x1f\x7f]/.test(nativePackage)) {
    console.error('--native-package needs an archive path without shell expansion characters, quotes, or equals signs. Copy it to a plain path and retry.');
    process.exit(2);
  }
}

let baseRef = values.base ?? 'HEAD';
if (values.upstream && values.base === undefined) {
  if (spawnSync('git', ['rev-parse', '--verify', '--quiet', '@{upstream}^{commit}'], { cwd }).status !== 0) {
    console.log('No local upstream ref; checking working-tree changes only. Pass --base <local-ref> to include commits.');
  } else {
    const mergeBase = spawnSync('git', ['merge-base', 'HEAD', '@{upstream}'], { cwd, encoding: 'utf8' });
    if (mergeBase.status !== 0) {
      console.error('No local merge base with upstream. Pass --base <local-ref> explicitly.');
      process.exit(2);
    }
    baseRef = mergeBase.stdout.trim();
  }
}
const revision = spawnSync('git', ['rev-parse', '--verify', '--end-of-options', baseRef + '^{commit}'], {
  cwd, encoding: 'utf8',
});
if (revision.error) throw revision.error;
if (revision.status !== 0) {
  console.error('Could not resolve test base ' + JSON.stringify(baseRef) + ' as a local Git commit.');
  process.exit(2);
}
const base = revision.stdout.trim();
// --no-renames ensures removal of an old name is visible even after a rename.
const detectedChanges = new Set([
  ...split(git('diff', '--cached', '--no-ext-diff', '--name-only', '--no-renames', '-z', base, '--')),
  ...(values.staged ? [] : [
    ...split(git('diff', '--no-ext-diff', '--name-only', '--no-renames', '-z', base, '--')),
    ...split(git('ls-files', '--others', '--exclude-standard', '-z')),
  ]),
]);
const requestedPaths = new Set(values.path);
const unavailablePaths = [...requestedPaths].filter(path => !detectedChanges.has(path));
if (unavailablePaths.length) {
  console.error('These exact repo-relative paths are not in the selected changes: '
    + unavailablePaths.map(path => JSON.stringify(path)).join(', '));
  process.exit(2);
}
const changed = [...(requestedPaths.size ? requestedPaths : detectedChanges)].sort();
if (requestedPaths.size && changed.length < detectedChanges.size) {
  console.log(`Scoped plan: ${detectedChanges.size - changed.length} other changed file(s) are not covered.`);
}

let desktopTargets;
function targets() {
  return desktopTargets ??= JSON.parse(readFileSync(join(cwd, 'apps/desktop/project.json'), 'utf8')).targets;
}

function isPackagedTarget(suite) {
  return targets()[suite]?.options?.command
    === 'python3 tools/native_acceptance.py --suite ' + suite.slice('native-'.length) + ' --headless';
}

function isPackageTest(path) {
  if (!/^tools\/[a-z0-9-]+\.test\.mjs$/.test(path) || !existsSync(join(cwd, path))) return false;
  const command = targets()['package-test']?.options?.command ?? '';
  return /^node --test(?: tools\/[a-z0-9-]+\.test\.mjs)+$/.test(command)
    && command.split(' ').includes(path);
}

function changesOnlyProductionBudgets() {
  function withoutBudgets(content) {
    const config = JSON.parse(content);
    const production = config?.projects?.desktop?.architect?.build?.configurations?.production;
    if (!Array.isArray(production?.budgets)) throw new Error('Unexpected Angular production configuration');
    delete production.budgets;
    return config;
  }
  try {
    const original = withoutBudgets(git('show', base + ':angular.json'));
    // A staged config change may be masked by worktree edits, and tests
    // always run the worktree. A narrow plan must be safe for both versions.
    return [git('show', ':angular.json'), readFileSync(join(cwd, 'angular.json'), 'utf8')]
      .every(content => isDeepStrictEqual(withoutBudgets(content), original));
  } catch {
    return false;
  }
}

const selected = new Set();
const specs = new Set();
const unitSpecs = new Set();
const gitCoreModules = new Set();
const nativeSuites = new Set();
const mailFixtureChecks = new Set();
const isolatedMailTargets = new Set();
let retestTools = false;
let discardRecoveryTests = false;
const packageSpecs = new Set();
let authenticationTests = false;
let updateUnitTests = false;
let startupWindowUnitTests = false;
let releaseStagingTests = false;
let lfsCoreTests = false;
let nativeHarnessTests = false;
let nativePerformanceComparisonTests = false;
let archiveCacheTests = false;
let unmappedNativeSource = false;
let graphTypecheck = false;
let productionRendererBuild = false;
let contractChecks = false;
const broadPaths = [];
for (const path of changed) {
  let plan;
  const gitCoreModule = /^crates\/git-core\/src\/([a-z_]+)\.rs$/.exec(path)?.[1];
  const workflowSpecs = path.startsWith(prefix) && commandWorkflowUiSpecs.get(path.slice(prefix.length));
  const sourceCheck = path.startsWith(prefix)
    ? rendererSourceChecks.find(([test]) => test.test(path.slice(prefix.length))) : undefined;
  if (/^((?:README|ROADMAP|CONTRIBUTING)\.md|docs\/.*\.md)$/.test(path)) {
    plan = 'documentation only';
  } else if (mailFixtureTargets.has(path) && existsSync(join(cwd, path))) {
    for (const target of mailFixtureTargets.get(path)) mailFixtureChecks.add(target);
    if (path === 'tools/check-send-email-smtp.py' || path === 'tools/send_email_fixture_tool.py') {
      isolatedMailTargets.add('native-kernel-smtp');
    }
    plan = 'owned Git mail transport tests (requires git-send-email; no public mail)';
  } else if (path === 'tools/generate-ipc.test.mjs' || path === 'libs/contracts/src/contract-typecheck.ts') {
    contractChecks = true;
    plan = 'IPC contract verification only';
  } else if (path === 'tools/generate-ipc.mjs' || path === 'apps/desktop/src-tauri/src/lib.rs'
    || path.startsWith('libs/contracts/')) {
    contractChecks = true;
    broadPaths.push(path);
    plan = 'IPC contract verification and broader checks (shared native boundary)';
  } else if (/^apps\/desktop\/src-tauri\/tests\/(?:authentication_transport\.rs|fixtures\/https_git_server\.py)$/.test(path)
    && existsSync(join(cwd, path))) {
    authenticationTests = true;
    plan = 'focused native authentication transport tests';
  } else if (/^apps\/desktop\/src-tauri\/src\/application_update(?:s|_model)\/tests\.rs$/.test(path)
    && existsSync(join(cwd, path))
    && targets()['update-unit-test']?.options?.command === 'cargo test --locked -p git-khronos-desktop --lib application_update') {
    updateUnitTests = true;
    plan = 'focused native updater unit tests';
  } else if (path === 'apps/desktop/src-tauri/src/startup_window.rs' && existsSync(join(cwd, path))
    && targets()['startup-window-unit-test']?.options?.command === 'cargo test --locked -p git-khronos-desktop --lib startup_window::') {
    startupWindowUnitTests = true;
    nativeSuites.add('native-file-menu-copy');
    plan = 'native window geometry tests and optional packaged wide-display startup check';
  } else if (path === 'apps/desktop/src-tauri/examples/stage-debian-update.rs' && existsSync(join(cwd, path))
    && targets()['release-staging-test']?.options?.command === 'cargo test --locked -p git-khronos-desktop --example stage-debian-update') {
    releaseStagingTests = true;
    plan = 'focused signed Debian release staging tests (local only)';
  } else if ((gitCoreModule === 'mail_patch' || /^crates\/git-core\/src\/mail_patch\/(?:delivery|kernel_tools)\.rs$/.test(path))
    && existsSync(join(cwd, path))
    && targets()['git-core-unit-test']?.options?.command === 'cargo test --locked -p git-khronos-git-core --lib --') {
    gitCoreModules.add('mail_patch::');
    nativeSuites.add('native-kernel-submission');
    isolatedMailTargets.add('native-kernel-smtp').add('native-kernel-system-sendmail');
    plan = 'native mail-patch export/import and recovery checks';
  } else if (['lfs_objects', 'lfs_tracking'].includes(gitCoreModule) && existsSync(join(cwd, path))
    && targets()['git-core-unit-test']?.options?.command === 'cargo test --locked -p git-khronos-git-core --lib --') {
    lfsCoreTests = true;
    nativeSuites.add('native-lfs-diagnostics');
    nativeSuites.add('native-lfs-diagnostic-deadlines');
    plan = 'Git LFS core checks, including scenarios requiring Git LFS';
  } else if (gitReportFilters.has(gitCoreModule) && existsSync(join(cwd, path)) && isPackagedTarget(nativeWorkflows)
    && targets()['git-core-unit-test']?.options?.command === 'cargo test --locked -p git-khronos-git-core --lib --') {
    for (const filter of gitReportFilters.get(gitCoreModule)) gitCoreModules.add(filter);
    nativeSuites.add(nativeWorkflows);
    plan = 'focused Git report tests and optional packaged command workflows';
  } else if (['stash_overlap', 'stash_overlap_tests'].includes(gitCoreModule) && existsSync(join(cwd, path)) && isPackagedTarget('native-stash-review')
    && targets()['git-core-unit-test']?.options?.command === 'cargo test --locked -p git-khronos-git-core --lib --') {
    gitCoreModules.add('stash_overlap');
    nativeSuites.add('native-stash-review');
    plan = 'read-only stash overlap review and optional packaged stash review';
  } else if (gitCoreModule === 'stash_options' && existsSync(join(cwd, path))
    && targets()['git-core-unit-test']?.options?.command === 'cargo test --locked -p git-khronos-git-core --lib --') {
    gitCoreModules.add('stash');
    nativeSuites.add('native-stash-review').add('native-stash-selection');
    plan = 'stash modes, literal selection, restoration and stale-state checks';
  } else if (gitCoreModule === 'working_tree_summary' && existsSync(join(cwd, path))
    && targets()['git-core-unit-test']?.options?.command === 'cargo test --locked -p git-khronos-git-core --lib --') {
    gitCoreModules.add('summary').add('recap');
    nativeSuites.add('native-working-tree-recaps');
    plan = 'working-tree line count and timeout checks';
  } else if ((gitCoreModule === 'discard' || path === 'crates/git-core/src/discard/layout.rs')
    && existsSync(join(cwd, path))) {
    gitCoreModules.add('discard::tests::').add('repository_files::tests::');
    discardRecoveryTests = true;
    selected.add('discard');
    specs.add('e2e/renderer/workspace-center.spec.ts');
    for (const suite of packagedScenarios.get('tools/native_discard_subset_scenarios.py')) nativeSuites.add(suite);
    plan = 'guarded discard, recovery, file browser deletion and optional packaged discard checks';
  } else if (path === 'apps/desktop/src-tauri/src/discard_recovery_tests.rs' && existsSync(join(cwd, path))) {
    discardRecoveryTests = true;
    plan = 'native discard recovery tests';
  } else if ((gitCoreModule === 'repository_files' || path === prefix + 'repository-file-actions.ts')
    && existsSync(join(cwd, path))) {
    if (gitCoreModule) gitCoreModules.add('repository_files::tests::');
    specs.add('e2e/renderer/workspace-center.spec.ts');
    plan = 'repository file browsing, creation and reviewed deletion';
  } else if (gitCoreModule === 'history_search' && existsSync(join(cwd, path))
    && targets()['git-core-unit-test']?.options?.command === 'cargo test --locked -p git-khronos-git-core --lib --') {
    gitCoreModules.add('history_search::');
    for (const spec of ['history-search', 'history-search-lifecycle', 'history-comparison-lifecycle', 'blame-pages', 'file-action-menu']) {
      specs.add(`e2e/renderer/${spec}.spec.ts`);
    }
    nativeSuites.add('native-file-history');
    plan = 'bounded history and comparison reads, rename and blame navigation, and packaged file history';
  } else if (gitCoreTestModules.has(gitCoreModule) && existsSync(join(cwd, path))) {
    gitCoreModules.add(gitCoreModule + '::');
    plan = 'focused Git core Rust test module';
  } else if (/^tools\/(?:(?:retest-changed(?:\.test)?|renderer-artifacts\.test|run-validation(?:\.test)?|validation-(?:source|space|status)|plan-renderer-shard|compare-renderer-shard-load|compare-renderer-case-timings(?:\.test)?)\.mjs|renderer-progress-reporter\.cjs)$/.test(path)
    && existsSync(join(cwd, path))) {
    retestTools = true;
    plan = 'test selection and local process checks';
  } else if (/^tools\/prune_local_build_caches(?:_test)?\.py$/.test(path) && existsSync(join(cwd, path))) {
    archiveCacheTests = true;
    plan = 'archive cache cleanup safety tests';
  } else if (/^tools\/test-packaged-(?:smtp|system-sendmail)\.sh$/.test(path) && existsSync(join(cwd, path))) {
    nativeHarnessTests = true;
    isolatedMailTargets.add(path.endsWith('-smtp.sh') ? 'native-kernel-smtp' : 'native-kernel-system-sendmail');
    plan = 'mail fixture wrapper input guards; isolated delivery validation is separate';
  } else if (path === 'tools/probe-native-diff-surface.py' && existsSync(join(cwd, path))) {
    nativeHarnessTests = true;
    plan = 'native fixture guards; the opt-in GTK probe runs separately on a private Xvfb display';
  } else if (['tools/compare-native-performance.py', 'tools/native_performance_comparison_test.py',
    'tools/run-native-performance-comparison.py', 'tools/native_performance_runner_test.py'].includes(path)
    && existsSync(join(cwd, path))
    && targets()['native-harness-test']?.configurations?.['performance-comparison']?.command
      === "python3 -m unittest discover -s tools -p 'native_performance_*_test.py'") {
    nativePerformanceComparisonTests = true;
    plan = 'native performance tooling unit tests (no package or display needed)';
  } else if ((/^tools\/native_[a-z0-9_]+_test\.py$/.test(path) || ['tools/check-wslg-transport.py', 'tools/update-auth-agent.py'].includes(path))
    && existsSync(join(cwd, path))) {
    nativeHarnessTests = true;
    plan = 'native harness unit tests';
  } else if (/^tools\/native_[a-z0-9_]+\.py$/.test(path) && existsSync(join(cwd, path))) {
    nativeHarnessTests = true;
    const suites = packagedScenarios.get(path);
    const registered = suites?.every(isPackagedTarget);
    if (registered) {
      for (const suite of suites) nativeSuites.add(suite);
      plan = 'native harness unit tests and packaged suites: ' + suites.join(', ');
    } else {
      if (path === 'tools/native_smtp_journey.py') {
        isolatedMailTargets.add('native-kernel-smtp');
        plan = 'native harness unit tests; isolated SMTP validation is separate';
      } else {
        unmappedNativeSource = true;
        plan = 'native harness unit tests; packaged scenario validation is separate';
      }
    }
  } else if (/^apps\/desktop\/src\/app\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.spec\.ts$/.test(path) && existsSync(join(cwd, path))) {
    unitSpecs.add(path);
    plan = 'individual renderer unit spec';
  } else if (sourceCheck && existsSync(join(cwd, path))) {
    const [, profile, unitSpec] = sourceCheck;
    selected.add(profile);
    unitSpecs.add(prefix + unitSpec);
    plan = profile + ' renderer profile and ' + unitSpec;
  } else if (path === 'e2e/renderer/editor-protocol-fixture.ts' && existsSync(join(cwd, path))) {
    selected.add('editor');
    plan = 'editor renderer profile (shared editor fixture)';
  } else if (/^apps\/desktop\/src\/app\/bisect-start-dialog\.component\.(?:ts|scss)$/.test(path) && existsSync(join(cwd, path))) {
    specs.add('e2e/renderer/bisect-review-scope.spec.ts');
    nativeSuites.add('native-bisect-start');
    plan = 'bisect review, stale checkout refusal and deferred dialog checks';
  } else if (workflowSpecs && existsSync(join(cwd, path)) && isPackagedTarget(nativeWorkflowUi)
    && workflowSpecs.every(spec => existsSync(join(cwd, 'e2e/renderer/' + spec + '.spec.ts')))) {
    for (const spec of workflowSpecs) specs.add('e2e/renderer/' + spec + '.spec.ts');
    nativeSuites.add(nativeWorkflowUi);
    plan = 'focused renderer interactions and optional packaged Git command keyboard workflows';
  } else if (path === prefix + 'stash-options-dialog.component.ts' && existsSync(join(cwd, path))) {
    for (const spec of ['stash-options', 'stash-review-scope', 'stash-file-restore']) {
      specs.add(`e2e/renderer/${spec}.spec.ts`);
    }
    nativeSuites.add('native-stash-review').add('native-stash-selection');
    plan = 'stash dialog, checkout ownership and individual-file restore browser checks';
  } else if (path === prefix + 'mail-patch-panel.component.ts' && existsSync(join(cwd, path))) {
    specs.add('e2e/renderer/mail-patch.spec.ts');
    nativeSuites.add('native-kernel-submission');
    isolatedMailTargets.add('native-kernel-smtp').add('native-kernel-system-sendmail');
    plan = 'mail-patch preparation, export and recovery browser checks';
  } else if (path === prefix + 'application-updates-dialog.component.ts' && existsSync(join(cwd, path))) {
    selected.add('updates');
    nativeSuites.add('native-application-updates');
    nativeSuites.add('native-application-update-release-link');
    plan = 'updates renderer and optional packaged dialog checks';
  } else if (/^file-action-menu\.component\.(?:ts|html|scss)$/.test(path.slice(prefix.length))
    && path.startsWith(prefix) && existsSync(join(cwd, path))) {
    selected.add('file-actions');
    nativeSuites.add('native-file-menu-copy').add('native-working-file-history');
    plan = 'file menu keyboard and clipboard checks; optional packaged clipboard and committed history';
  } else if (/^file-history\.component\.(?:ts|html|scss)$/.test(path.slice(prefix.length))
    && path.startsWith(prefix) && existsSync(join(cwd, path))) {
    selected.add('file-actions').add('history-search');
    nativeSuites.add('native-file-history');
    plan = 'committed file actions, history pagination and optional packaged file history';
  } else if (path.startsWith(prefix) && /^revision-inspector\.component\.(?:ts|html|scss)$/.test(path.slice(prefix.length))
    && existsSync(join(cwd, path))) {
    specs.add('e2e/renderer/revision-inspector-loading.spec.ts');
    specs.add('e2e/renderer/workspace.spec.ts');
    plan = 'revision inspector loading, navigation and layout checks';
  } else if (path === prefix + 'file-blame.component.ts' && existsSync(join(cwd, path))) {
    specs.add('e2e/renderer/blame-pages.spec.ts');
    specs.add('e2e/renderer/history-search.spec.ts');
    specs.add('e2e/renderer/file-action-menu.spec.ts');
    nativeSuites.add('native-file-history');
    plan = 'blame pagination, navigation and optional packaged file history';
  } else if (path === prefix + 'authentication.component.ts' && existsSync(join(cwd, path))) {
    specs.add('e2e/renderer/authentication.spec.ts');
    specs.add('e2e/renderer/authentication-lifecycle.spec.ts');
    nativeSuites.add('native-authentication-prompt');
    plan = 'credential prompt and lifecycle browser checks';
  } else if (/^lfs-(?:tracking|prune)-dialog\.component\.(?:ts|html|scss)$/.test(path.slice(prefix.length))
    && path.startsWith(prefix) && existsSync(join(cwd, path))) {
    if (path.startsWith(prefix + 'lfs-tracking-')) {
      specs.add('e2e/renderer/lfs-tracking.spec.ts');
      specs.add('e2e/renderer/lfs-locks.spec.ts');
      nativeSuites.add('native-lfs-diagnostics');
      plan = 'LFS tracking and lock browser checks with optional packaged diagnostics';
    } else {
      specs.add('e2e/renderer/lfs-prune.spec.ts');
      plan = 'LFS prune browser checks';
    }
  } else if (path === prefix + '_workspace-scrollbar.scss' && existsSync(join(cwd, path))) {
    specs.add('e2e/renderer/graph-scrollbar.spec.ts');
    specs.add('e2e/renderer/working-tree-virtualization.spec.ts');
    plan = 'history and working-tree scrollbar contrast, drag and layout checks';
  } else if (path === prefix + 'branch-picker.ts' && existsSync(join(cwd, path))) {
    unitSpecs.add(prefix + 'branch-picker.spec.ts');
    selected.add('branch-picker');
    nativeSuites.add('native-branch-picker-exact');
    plan = 'branch picker matching, repository breadcrumb and command palette';
  } else if (path.startsWith(prefix) && /^diff-(?:rendering\.ts|viewport\.ts|workspace\.component\.(?:ts|html|scss))$/.test(path.slice(prefix.length))
    && existsSync(join(cwd, path))) {
    unitSpecs.add(prefix + 'diff-rendering.spec.ts');
    selected.add('diff-workspace');
    if (existsSync(join(cwd, prefix + 'diff-viewport.spec.ts'))) unitSpecs.add(prefix + 'diff-viewport.spec.ts');
    nativeSuites.add('native-diff-rendering').add('native-diff-line-selection');
    plan = 'diff layouts, large patches, file and hunk navigation, and packaged partial staging';
  } else if (path === prefix + 'working-tree-viewport.component.ts' && existsSync(join(cwd, path))) {
    specs.add('e2e/renderer/working-tree-virtualization.spec.ts');
    selected.add('discard');
    nativeSuites.add('native-working-tree-recaps');
    plan = 'staged and unstaged viewport rendering, keyboard navigation and discard selection';
  } else if (path === prefix + 'working-tree-status.ts' && existsSync(join(cwd, path))) {
    unitSpecs.add(prefix + 'working-tree-status.spec.ts');
    specs.add('e2e/renderer/working-tree-rename.spec.ts');
    specs.add('e2e/renderer/working-tree-virtualization.spec.ts');
    selected.add('discard');
    selected.add('recaps');
    nativeSuites.add('native-working-tree-recaps');
    plan = 'working-tree status predictions, accessibility labels, staged and unstaged recaps';
  } else if (rendererFixtureSpecs.has(path) && existsSync(join(cwd, path))) {
    for (const spec of rendererFixtureSpecs.get(path)) specs.add(`e2e/renderer/${spec}.spec.ts`);
    if (path === 'e2e/renderer/graph-layout-test-helpers.ts') graphTypecheck = true;
    plan = 'all direct renderer fixture consumers';
  } else if ((path === 'Taskfile.yml' || debianWorkflowSources.has(path))
    && isPackageTest('tools/package-deb.test.mjs')) {
    packageSpecs.add('tools/package-deb.test.mjs');
    if (path === 'Taskfile.yml' || !existsSync(join(cwd, path))) {
      broadPaths.push(path);
      plan = 'package tooling and broader checks (shared or removed file)';
    } else {
      plan = 'Debian package workflow tests (local only; hosted qualification is separate)';
    }
  } else if (path === 'angular.json') {
    productionRendererBuild = true;
    if (isPackageTest('tools/report-initial-renderer.test.mjs') && changesOnlyProductionBudgets()) {
      packageSpecs.add('tools/report-initial-renderer.test.mjs');
      plan = 'production-only renderer budget changes: budget tests and a production build';
    } else {
      broadPaths.push(path);
      plan = 'shared Angular configuration: broader checks and a production build';
    }
  } else if (path === 'tools/report-initial-renderer.mjs' && existsSync(join(cwd, path))
    && isPackageTest('tools/report-initial-renderer.test.mjs')) {
    packageSpecs.add('tools/report-initial-renderer.test.mjs');
    productionRendererBuild = true;
    plan = 'renderer budget tooling and a production build';
  } else if (path === 'tools/report-installed-acceptance.mjs' && existsSync(join(cwd, path))
    && releaseEvidenceSpecs.every(isPackageTest)) {
    for (const spec of releaseEvidenceSpecs) packageSpecs.add(spec);
    plan = 'installed evidence, focused replay, and release handoff tests';
  } else if (packageSourceTests.has(path) && existsSync(join(cwd, path))
    && isPackageTest(packageSourceTests.get(path))) {
    packageSpecs.add(packageSourceTests.get(path));
    plan = 'focused Debian qualification handoff tests';
  } else if (isPackageTest(path)) {
    packageSpecs.add(path);
    plan = 'individual package tooling spec';
  } else if (/^e2e\/renderer\/[a-z0-9-]+\.spec\.ts$/.test(path) && existsSync(join(cwd, path))) {
    specs.add(path);
    // Playwright transpiles specs without checking types. Keep this paired
    // with the graph*.ts include in tsconfig.graph-tests.json.
    const graphSpec = path.startsWith('e2e/renderer/graph');
    if (graphSpec) graphTypecheck = true;
    plan = graphSpec ? 'individual renderer spec and graph test typecheck' : 'individual renderer spec';
  } else {
    const profile = path.startsWith(prefix) && profiles.find(([test]) => test.test(path.slice(prefix.length)))?.[1];
    if (profile && existsSync(join(cwd, path))) {
      selected.add(profile);
      plan = profile + ' renderer profile';
    } else {
      broadPaths.push(path);
      if (/^tools\/native_[^/]+\.py$/.test(path)) nativeHarnessTests = true;
      plan = 'broader checks (shared, removed or unmapped file)';
    }
  }
  console.log(JSON.stringify(path) + ': ' + plan);
}
const broad = broadPaths.length > 0;
if (nativeOnly && !nativeSuites.size) {
  console.error('--native-only requires a mapped packaged suite for the selected changes.');
  process.exit(2);
}

function plainProfilePattern(profile) {
  const config = targets().e2e?.configurations?.[profile];
  // Extra flags and config overrides may affect what runs, not only which
  // path matches. Do not infer stronger coverage or merge these profiles.
  if (!config || Object.keys(config).length !== 1) return null;
  const match = /^playwright test '(e2e\/renderer\/[^']+)'$/.exec(config.command ?? '');
  if (!match) return null;
  try {
    return { source: match[1], filter: new RegExp(match[1]) };
  } catch {
    return null;
  }
}

function filtersFor(selectedProfiles) {
  return [...selectedProfiles].flatMap(profile => {
    const pattern = plainProfilePattern(profile);
    return pattern ? [pattern] : [];
  });
}

// Verify actual profile commands before dropping a covered narrower invocation.
if (!broad && selected.has('worktrees')) {
  for (const [profile, spec] of [['submodules', 'submodule-review'], ['branch-checkout', 'branch-checkout-worktree']]) {
    if (targets().e2e.configurations[profile]?.command === `playwright test 'e2e/renderer/${spec}[.]spec[.]ts$'`
      && filtersFor(new Set(['worktrees'])).some(({ filter }) => filter.test(`e2e/renderer/${spec}.spec.ts`))) {
      selected.delete(profile);
    }
  }
}
const selectedProfiles = [...selected].sort();
const canBatchRendererOptions = !broad && values['batch-renderer']
  && targets().e2e?.executor === 'nx:run-commands'
  && targets().e2e.options?.command === 'playwright test'
  && Object.keys(targets().e2e.options).length === 1;
// A union of exact one-tag profiles preserves their case selection. Never
// infer equivalence for profiles that also specify files, flags or an env.
const tagProfiles = new Map();
if (canBatchRendererOptions && values['renderer-grep'] === undefined) {
  for (const profile of selectedProfiles) {
    const config = targets().e2e.configurations?.[profile];
    const tag = config && Object.keys(config).length === 1
      ? /^playwright test --grep (@[a-z0-9-]+)$/.exec(config.command ?? '')?.[1] : undefined;
    if (tag) tagProfiles.set(profile, tag);
  }
}
const tagBatch = tagProfiles.size > 1 ? ['desktop:e2e'] : null;
const tagPattern = [...new Set(tagProfiles.values())].join('|');
const remainingProfiles = tagBatch ? selectedProfiles.filter(profile => !tagProfiles.has(profile)) : selectedProfiles;
const patterns = broad ? [] : filtersFor(selectedProfiles);
// These complete specs use the diff-workspace tag on every case. Do not
// infer file coverage for mixed-tag files such as diff-action-lifecycle.
const diffTaggedSpecs = new Set(['diff-performance', 'diff-keyboard-scroll', 'diff-toolbar-bounds']
  .map(name => `e2e/renderer/${name}.spec.ts`));
const diffTagSelected = selected.has('diff-workspace')
  && targets().e2e.configurations?.['diff-workspace']?.command === 'playwright test --grep @diff-workspace';
const directSpecs = [...specs].filter(path => !patterns.some(({ filter }) => filter.test(path))
  && !(diffTagSelected && diffTaggedSpecs.has(path)));
const unbatched = remainingProfiles.filter(profile => !plainProfilePattern(profile));
const canBatchRenderer = canBatchRendererOptions && patterns.length + Number(directSpecs.length > 0) > 1;
const directPatterns = directSpecs.map(path => path.replaceAll('.', '[.]') + '$');
const rendererCommands = canBatchRenderer
  ? [
    ...unbatched.map(profile => ['desktop:e2e:' + profile]),
    ['desktop:e2e', '--', ...new Set([...patterns.map(({ source }) => source), ...directPatterns])],
  ]
  : [
    ...remainingProfiles.map(profile => ['desktop:e2e:' + profile]),
    ...(directPatterns.length ? [['desktop:e2e', '--', ...directPatterns]] : []),
  ];
if (tagBatch) rendererCommands.push(tagBatch);
let pinnedNativeChecksum = nativeChecksum?.toLowerCase();
if (nativePackage && nativeSuites.size && (!pinnedNativeChecksum || values.run)) {
  try {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(nativePackage)) hash.update(chunk);
    const actualChecksum = hash.digest('hex');
    if (pinnedNativeChecksum && pinnedNativeChecksum !== actualChecksum) {
      console.error(`Selected native package SHA-256 does not match: expected ${pinnedNativeChecksum}, got ${actualChecksum}.`);
      process.exit(2);
    }
    pinnedNativeChecksum = actualChecksum;
  } catch (error) {
    console.error(`Cannot checksum the selected native package: ${error.message}`);
    process.exit(2);
  }
}
const packageArgs = ['--', '--package', nativePackage, '--expect-package-sha256', pinnedNativeChecksum,
  ...(nativeOutput ? ['--output', nativeOutput] : [])];
// Only packaged profiles batch: each owns a private display, profile and fixture
// directory, and the same explicitly pinned archive is passed to every target.
const packagedBatch = nativePackage && nativeParallel && nativeSuites.size > 1
  ? ['--projects=desktop', '--targets=' + [...nativeSuites].join(','),
     '--parallel=' + nativeParallel, '--output-style=stream', ...packageArgs]
  : null;
const packagedCommands = packagedBatch ? [packagedBatch] : nativePackage
  ? [...nativeSuites].map(suite => ['desktop:' + suite, ...packageArgs]) : [];
const nxVerb = command => command === packagedBatch ? 'run-many' : 'run';
const extraChecks = [
  ...[...mailFixtureChecks].map(target => ['desktop:' + target]),
  ...(lfsCoreTests ? [['desktop:git-core-unit-test', '--', 'lfs_', '--include-ignored']] : []),
  ...(packageSpecs.size ? [broad ? ['desktop:package-test'] : ['desktop:package-test:focused', '--', ...packageSpecs]] : []),
  ...(productionRendererBuild ? [['desktop:build:production']] : []),
  ...(nativeHarnessTests ? [['desktop:native-harness-test']]
    : nativePerformanceComparisonTests ? [['desktop:native-harness-test:performance-comparison']] : []),
  ...(archiveCacheTests ? [['desktop:archive-cache-test']] : []),
  ...packagedCommands,
];
const commands = nativeOnly ? packagedCommands : broad
  ? [['desktop:check'], ['desktop:test'], ...extraChecks, ['desktop:e2e']]
  : [...(retestTools ? [['desktop:owned-process-test']] : []),
     ...(graphTypecheck ? [['desktop:graph-test-typecheck']] : []),
     ...(startupWindowUnitTests ? [['desktop:startup-window-unit-test']] : []),
     ...(discardRecoveryTests ? [['desktop:discard-recovery-unit-test']] : []),
     ...extraChecks,
     ...(authenticationTests ? [['desktop:test-authentication']] : []),
     ...(updateUnitTests ? [['desktop:update-unit-test']] : []),
     ...(releaseStagingTests ? [['desktop:release-staging-test']] : []),
     ...(gitCoreModules.size ? [['desktop:git-core-unit-test', '--', ...gitCoreModules]] : []),
     ...(unitSpecs.size ? [['desktop:renderer-unit-test:focused', '--', ...unitSpecs]] : []),
     ...rendererCommands];
// Check for stale generated bindings before running any broader consumers.
if (contractChecks && !nativeOnly) commands.unshift(['contracts:check']);
const isBrowser = command => command[0] === 'desktop:e2e' || command[0].startsWith('desktop:e2e:');
const browserCommands = commands.filter(isBrowser);
const rendererGrep = values['renderer-grep'];
const rendererGrepEnv = 'GIT_KHRONOS_RENDERER_TITLE_PATTERN';
if (rendererGrep !== undefined) {
  if (broad || browserCommands.length !== 1) {
    console.error('--renderer-grep requires one focused browser run. Profiles with differing flags cannot share a title-filtered run.');
    process.exit(2);
  }
  try {
    if (!rendererGrep.trim()) throw new Error('empty pattern');
    new RegExp(rendererGrep);
  } catch {
    console.error('--renderer-grep requires a non-empty regular expression.');
    process.exit(2);
  }
}
const plannedCommands = commands.map(command => {
  const browser = isBrowser(command);
  const titlePattern = command === tagBatch ? tagPattern : browser ? rendererGrep : undefined;
  const webkit = browser && values.webkit;
  const env = {
    ...(webkit ? { GIT_KHRONOS_RENDERER_WEBKIT: '1' } : {}),
    ...(titlePattern ? { [rendererGrepEnv]: titlePattern } : {}),
  };
  if (command === packagedBatch) return { args: ['nx', nxVerb(command), ...command], env };

  // Stream long browser and packaged runs, not the shorter harness unit tests.
  const [target, ...rest] = command;
  const stream = browser || (target.startsWith('desktop:native-') && target !== 'desktop:native-harness-test');
  if (browser && (values.workers || webkit)) {
    if (!rest.includes('--')) rest.push('--');
    if (values.workers) rest.push('--workers=' + values.workers);
    if (webkit) rest.push('--project=webkit');
  }
  return { args: ['nx', nxVerb(command), target, '--output-style=' + (stream ? 'stream' : 'static'), ...rest], env };
});
const shellLiteral = value => "'" + value.replaceAll("'", "'\"'\"'") + "'";
if (nativeOnly) console.log('Packaged checks only. Source, browser and broad fallback checks are omitted.');
if (!nativeOnly && broad) {
  console.log('Broad fallback required by: ' + broadPaths.map(path => JSON.stringify(path)).join(', '));
}
for (const { args: [nx, verb, ...options], env } of plannedCommands) {
  const envPrefix = Object.entries(env)
    .map(([key, value]) => key + '=' + (key === rendererGrepEnv ? shellLiteral(value) : value) + ' ').join('');
  console.log(envPrefix + `pnpm ${nx} ${verb} ` + options.map(arg => JSON.stringify(arg)).join(' '));
}
if (nativeSuites.size && !nativePackage) {
  console.log('Add --native-package <archive.deb> to include the mapped packaged suites.');
}
if (nativePackage && !nativeSuites.size) {
  console.log('No packaged suite is mapped to these selected changes; the supplied archive will not be tested.');
}
if (unmappedNativeSource) {
  console.log('For packaged acceptance, run the affected native suite against an explicit Debian archive.');
}
if (isolatedMailTargets.size) {
  console.log('Packaged mail delivery is separate and opt-in: ' +
    [...isolatedMailTargets].map(target => 'desktop:' + target).join(', ') +
    '. See docs/specifications/mail-patch-delivery.md for checksum, evidence directory and Git mail tool arguments.');
}
if (!plannedCommands.length) {
  console.log('No test-relevant changes selected.');
  if (!changed.length) {
    console.log('No changes against ' + JSON.stringify(baseRef)
      + '. Use --base <ref> to check already committed changes, or task test:all for the full suite.');
  }
} else if (!values.run) console.log('Plan only. Add --run to execute.');
else if (!nativeOnly && broad && !values['allow-full']) {
  console.error('Broad validation requires --run --allow-full. Review the plan above first.');
  process.exitCode = 2;
} else {
  // Each command (including any packaged batch) must succeed before the next.
  if (values.webkit && browserCommands.length) {
    const check = spawnSync(process.execPath, ['tools/check-renderer-browser.mjs', 'webkit'], { cwd, stdio: 'inherit' });
    if (check.error) throw check.error;
    if (check.status !== 0) process.exit(check.status ?? 1);
  }
  // The selection above may legitimately use an alternate index. Tests use
  // their own repositories and must not inherit the caller's Git-local paths.
  const testEnv = { ...process.env };
  for (const key of git('rev-parse', '--local-env-vars').trim().split(/\r?\n/)) delete testEnv[key];
  delete testEnv[rendererGrepEnv];
  for (const { args, env } of plannedCommands) {
    const result = spawnSync('pnpm', args, { cwd, env: { ...testEnv, ...env }, stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
}
