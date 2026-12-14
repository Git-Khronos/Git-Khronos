import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, delimiter, join } from 'node:path';
import test from 'node:test';

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'gk-retest-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });
  const write = (path, value = '') => {
    const file = join(cwd, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, value);
  };
  write('tools/retest-changed.mjs');
  copyFileSync(new URL('./retest-changed.mjs', import.meta.url), join(cwd, 'tools/retest-changed.mjs'));
  write('apps/desktop/project.json');
  copyFileSync(new URL('../apps/desktop/project.json', import.meta.url), join(cwd, 'apps/desktop/project.json'));
  git('init', '-q');
  const commit = () => {
    git('add', '-A');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'fixture');
  };
  commit();
  const run = (...args) => execFileSync(process.execPath, ['tools/retest-changed.mjs', ...args], { cwd, encoding: 'utf8' });
  return { cwd, git, write, commit, run };
}

test('a clean checkout explains how to test already committed changes', t => {
  const f = fixture(t);
  f.write('e2e/renderer/diff-performance.spec.ts');
  f.commit();
  const clean = f.run('--run');
  assert.match(clean, /No changes against "HEAD".*--base <ref>.*task test:all/);
  assert.doesNotMatch(clean, /pnpm nx/);
  const committed = f.run('--base', 'HEAD~1');
  assert.match(committed, /pnpm nx run "desktop:e2e".*diff-performance/);
  assert.doesNotMatch(committed, /No changes against/);
});

test('the broad fallback names only the files that trigger it', t => {
  const f = fixture(t);
  f.write('README.md');
  f.write('apps/desktop/src-tauri/src/lib.rs');
  f.write('tools/unmapped-tool.mjs');
  const plan = f.run();
  assert.match(plan, /^Broad fallback required by: "apps\/desktop\/src-tauri\/src\/lib[.]rs", "tools\/unmapped-tool[.]mjs"$/m);
  assert.match(plan, /"desktop:check"/);
  const scoped = f.run('--path', 'README.md');
  assert.doesNotMatch(scoped, /Broad fallback required by|No changes against|pnpm nx/);
});

test('prepush options preserve unpushed changes unless the base is explicitly overridden', t => {
  const f = fixture(t);
  f.git('branch', 'upstream-fixture');
  f.write('e2e/renderer/workspace.spec.ts');
  f.commit();
  assert.match(f.run('--upstream'), /No local upstream ref; checking working-tree changes only/);
  f.git('branch', '--set-upstream-to=upstream-fixture');
  assert.match(f.run('--upstream', '--workers', '2'), /desktop:e2e.*workspace.*--workers=2/);
  assert.match(f.run('--base=HEAD', '--upstream', '--allow-full'), /No changes against "HEAD"/);
});

test('inspector edits select both browser specs once and shared changes still require broad checks', t => {
  const f = fixture(t);
  for (const ext of ['html', 'scss', 'ts']) f.write(`apps/desktop/src/app/revision-inspector.component.${ext}`);
  const plan = f.run();
  const commands = plan.split('\n').filter(line => line.startsWith('pnpm nx'));
  assert.equal(commands.length, 1);
  assert.match(commands[0], /"desktop:e2e".*revision-inspector-loading.*workspace/);
  f.write('apps/desktop/src/app/app.component.ts');
  assert.match(f.run(), /"desktop:check"/);
});

test('roadmap and contributor guide edits do not schedule product checks', t => {
  const f = fixture(t);
  f.write('ROADMAP.md', 'Plan');
  f.write('CONTRIBUTING.md', 'Guide');
  const plan = f.run();
  assert.match(plan, /"ROADMAP[.]md": documentation only/);
  assert.match(plan, /"CONTRIBUTING[.]md": documentation only/);
  assert.doesNotMatch(plan, /pnpm nx run/);
  f.write('AGENTS.md', 'Machine instructions are treated conservatively.');
  assert.match(f.run(), /desktop:check/);
});

test('contract tests are focused but changes to the shared IPC boundary add the drift check before broader validation', t => {
  const f = fixture(t);
  f.write('tools/generate-ipc.test.mjs');
  f.write('libs/contracts/src/contract-typecheck.ts');
  const focused = f.run();
  assert.equal([...focused.matchAll(/"contracts:check"/g)].length, 1);
  assert.doesNotMatch(focused, /desktop:check|desktop:e2e/);
  for (const boundary of ['libs/contracts/src/native.ts', 'tools/generate-ipc.mjs', 'apps/desktop/src-tauri/src/lib.rs']) {
    f.write(boundary);
    const plan = f.run('--path', boundary);
    assert.match(plan, /"contracts:check"[\s\S]*"desktop:check"[\s\S]*"desktop:e2e"/);
  }
  const combined = f.run();
  assert.equal([...combined.matchAll(/"contracts:check"/g)].length, 1);
});

test('standalone Git mail fixture edits select only owned transport tests', t => {
  const f = fixture(t);
  const smtp = 'tools/check-send-email-smtp.py';
  const local = 'tools/check-send-email-transport.py';
  const shared = 'tools/send_email_fixture_tool.py';
  for (const file of [smtp, local, shared]) f.write(file);
  const smtpOnly = f.run('--path', smtp);
  assert.match(smtpOnly, /desktop:send-email-smtp-test/);
  assert.match(smtpOnly, /separate and opt-in: desktop:native-kernel-smtp/);
  assert.doesNotMatch(smtpOnly, /pnpm nx run "desktop:native-kernel-smtp"/);
  assert.doesNotMatch(smtpOnly, /desktop:send-email-transport-test|desktop:check|desktop:e2e/);
  const all = f.run();
  assert.equal([...all.matchAll(/"desktop:send-email-smtp-test"/g)].length, 1);
  assert.equal([...all.matchAll(/"desktop:send-email-transport-test"/g)].length, 1);
  assert.doesNotMatch(all, /desktop:check|desktop:e2e|--native-package/);
});

test('the native SMTP journey explains its separate isolated profile without selecting generic delivery', t => {
  const f = fixture(t);
  f.write('tools/native_smtp_journey.py');
  const plan = f.run();
  assert.match(plan, /pnpm nx run "desktop:native-harness-test"/);
  assert.match(plan, /separate and opt-in: desktop:native-kernel-smtp/);
  assert.doesNotMatch(plan, /pnpm nx run "desktop:native-kernel-(?:smtp|submission)"|desktop:check|desktop:e2e/);
});

test('startup window edits select geometry checks and an optional packaged display check', t => {
  const f = fixture(t);
  f.write('candidate.deb');
  const startup = 'apps/desktop/src-tauri/src/startup_window.rs';
  f.write(startup);
  f.commit();
  f.write(startup, 'window geometry changed');
  const plan = f.run();
  assert.match(plan, /"desktop:startup-window-unit-test"/);
  assert.doesNotMatch(plan, /"desktop:native-file-menu-copy"|desktop:check|desktop:e2e/);
  const packaged = f.run('--native-package', 'candidate.deb');
  assert.match(packaged, /"desktop:native-file-menu-copy".*"--expect-package-sha256"/);
  assert.ok(packaged.indexOf('"desktop:startup-window-unit-test"') < packaged.indexOf('"desktop:native-file-menu-copy"'));
  assert.doesNotMatch(packaged, /desktop:check|desktop:e2e|desktop:native-full/);
  f.git('rm', '-f', startup);
  assert.match(f.run(), /"desktop:check"/);
});

test('release staging example edits run the Rust example tests without browser tests or publishing', t => {
  const f = fixture(t);
  f.write('apps/desktop/src-tauri/examples/stage-debian-update.rs');
  const plan = f.run();
  assert.match(plan, /pnpm nx run "desktop:release-staging-test"/);
  assert.doesNotMatch(plan, /desktop:check|desktop:e2e|"desktop:test"|publish-signed-debian/);
});

test('conflict block parsing changes select its unit and resolution UI tests', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/conflict-blocks.ts');
  f.write('apps/desktop/src/app/conflict-blocks.spec.ts');
  const plan = f.run();
  assert.match(plan, /"desktop:renderer-unit-test:focused".*conflict-blocks[.]spec[.]ts/);
  assert.match(plan, /"desktop:e2e:merge-conflicts"/);
});

test('update shortcut edits select the presenter unit test and updater browser profile', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/application-update-shortcut.ts');
  f.write('apps/desktop/src/app/application-update-shortcut.spec.ts');
  const plan = f.run();
  assert.match(plan, /"desktop:renderer-unit-test:focused".*"apps\/desktop\/src\/app\/application-update-shortcut[.]spec[.]ts"/);
  assert.match(plan, /"desktop:e2e:updates"/);
  assert.doesNotMatch(plan, /desktop:check|"desktop:e2e"/);
});

test('mail wrapper edits select native guard tests and name the relevant opt-in profile', t => {
  const f = fixture(t);
  for (const transport of ['smtp', 'system-sendmail']) {
    const path = 'tools/test-packaged-' + transport + '.sh';
    f.write(path);
    const plan = f.run('--path', path);
    assert.match(plan, /pnpm nx run "desktop:native-harness-test"/);
    assert.ok(plan.includes('separate and opt-in: desktop:native-kernel-' + transport));
    assert.doesNotMatch(plan, /pnpm nx run "desktop:native-kernel-|desktop:check|desktop:e2e/);
  }
});

test('an explicit changed-path subset excludes unrelated broad checks and deduplicates paths', t => {
  const f = fixture(t);
  const panel = 'apps/desktop/src/app/mail-patch-panel.component.ts';
  f.write('e2e/renderer/mail-patch.spec.ts');
  f.commit();
  f.write(panel);
  f.write('AGENTS.md');
  assert.match(f.run(), /desktop:check/);
  const plan = f.run('--path', panel, '--path', panel);
  assert.match(plan, /Scoped plan: 1 other changed file/);
  assert.equal([...plan.matchAll(/"apps\/desktop\/src\/app\/mail-patch-panel\.component\.ts":/g)].length, 1);
  assert.match(plan, /mail-patch\[\.\]spec/);
  assert.doesNotMatch(plan, /AGENTS[.]md|desktop:check/);
  assert.match(f.run('--path=AGENTS.md'), /desktop:check/);
});

test('path scope matches literal deleted files and respects the staged boundary', t => {
  const f = fixture(t);
  const removed = 'docs/old [note].md';
  f.write(removed);
  f.commit();
  f.git('rm', removed);
  f.write('docs/new.md');
  assert.ok(f.run('--staged', '--path', removed).includes(JSON.stringify(removed) + ': documentation only'));
  for (const path of ['docs/*.md', 'docs/new.md', 'docs/unchanged.md']) {
    const result = spawnSync(process.execPath, ['tools/retest-changed.mjs', '--staged', '--path', path], {
      cwd: f.cwd, encoding: 'utf8',
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /not in the selected changes/);
    assert.ok(result.stderr.includes(JSON.stringify(path)));
    assert.doesNotMatch(result.stdout, /pnpm nx run/);
  }
});

test('renderer budget tooling changes verify emitted production assets without running UI E2E', t => {
  const f = fixture(t);
  f.write('tools/report-initial-renderer.mjs', 'baseline');
  f.write('tools/report-initial-renderer.test.mjs', 'baseline');
  f.commit();
  f.write('tools/report-initial-renderer.mjs', 'updated');
  const plan = f.run();
  assert.match(plan, /"desktop:package-test:focused"[^\n]*"tools\/report-initial-renderer\.test\.mjs"/);
  assert.match(plan, /"desktop:build:production"/);
  assert.doesNotMatch(plan, /desktop:check|desktop:e2e/);
  f.git('rm', 'tools/report-initial-renderer.test.mjs');
  assert.match(f.run(), /desktop:check/, 'do not select a narrow plan without its test');
});

test('only production budget edits get focused production retests; shared Angular edits stay broad', t => {
  const f = fixture(t);
  function config(budget, template = 'src/index.html') {
    return JSON.stringify({ projects: { desktop: { architect: { build: {
      options: { index: template },
      configurations: { production: { budgets: [{ type: 'initial', maximumWarning: budget }] } },
    } } } } });
  }
  f.write('angular.json', config('900kB'));
  f.write('tools/report-initial-renderer.test.mjs');
  f.commit();
  f.write('angular.json', config('350kB'));
  const budgets = f.run();
  assert.match(budgets, /"desktop:package-test:focused".*"tools\/report-initial-renderer[.]test[.]mjs"/);
  assert.match(budgets, /"desktop:build:production"/);
  assert.doesNotMatch(budgets, /"desktop:check"|"desktop:e2e"/);
  f.git('add', 'angular.json');
  f.write('angular.json', config('350kB', 'different.html'));
  const masked = f.run('--staged');
  assert.match(masked, /"desktop:check"[\s\S]*"desktop:build:production"[\s\S]*"desktop:e2e"/);
  f.write('angular.json', 'not JSON');
  assert.match(f.run(), /"desktop:check"[\s\S]*"desktop:build:production"/);
});

test('read-only hosted release preflight changes select only its package fixture', t => {
  const f = fixture(t);
  f.write('tools/check-hosted-debian-release.sh');
  f.write('tools/check-debian-update-evidence.test.mjs');
  f.commit();
  f.write('tools/check-hosted-debian-release.sh', 'updated');
  const plan = f.run();
  assert.match(plan, /"desktop:package-test:focused".*"tools\/check-debian-update-evidence\.test\.mjs"/);
  assert.doesNotMatch(plan, /desktop:check|desktop:e2e|package-deb\.test\.mjs/);
  f.git('rm', 'tools/check-debian-update-evidence.test.mjs');
  assert.match(f.run(), /desktop:check/);
});

test('build storage checks select only the dedicated storage fixture', t => {
  const f = fixture(t);
  f.write('tools/finish-linux-package-cache.mjs');
  f.write('tools/finish-linux-package-cache.test.mjs');
  f.write('tools/package-deb.test.mjs');
  f.commit();
  f.write('tools/finish-linux-package-cache.mjs', 'updated');
  const plan = f.run();
  assert.match(plan, /"desktop:package-test:focused".*"tools\/finish-linux-package-cache\.test\.mjs"/);
  assert.doesNotMatch(plan, /package-deb\.test\.mjs|desktop:check|desktop:e2e/);
});

test('installed acceptance evidence changes cover the reporter and its consumers', t => {
  const f = fixture(t);
  for (const spec of ['report-installed-acceptance', 'run-focused-installed-acceptance', 'package-deb']) {
    f.write(`tools/${spec}.test.mjs`);
  }
  f.commit();
  f.write('tools/report-installed-acceptance.mjs');
  const plan = f.run();
  assert.equal([...plan.matchAll(/"desktop:package-test:focused"/g)].length, 1);
  assert.match(plan, /"tools\/report-installed-acceptance\.test\.mjs".*"tools\/run-focused-installed-acceptance\.test\.mjs".*"tools\/package-deb\.test\.mjs"/);
  assert.doesNotMatch(plan, /desktop:check|desktop:e2e/);
  f.git('rm', 'tools/run-focused-installed-acceptance.test.mjs');
  assert.match(f.run(), /desktop:check/, 'require a broad fallback when a downstream test is missing');
});

test('selects an untracked renderer spec and a staged feature edit', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/worktree-lock-dialog.component.ts', 'baseline');
  f.commit();
  f.write('apps/desktop/src/app/worktree-lock-dialog.component.ts', 'staged');
  f.git('add', '-A');
  f.write('apps/desktop/src/app/worktree-lock-dialog.component.ts', 'baseline');
  f.write('e2e/renderer/application-updates.spec.ts');
  const plan = f.run();
  assert.match(plan, /"desktop:e2e".*worktree-\|branch-checkout-worktree/);
  assert.ok(plan.includes('e2e/renderer/application-updates[.]spec[.]ts$'));
  assert.doesNotMatch(plan, /desktop:check/);
});

test('conflict editor changes run the conflict profile without duplicate specs', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/conflict-editor.component.html');
  f.write('e2e/renderer/conflict-safety.spec.ts');
  f.write('e2e/renderer/conflict-lifecycle.spec.ts');
  const plan = f.run();
  assert.equal([...plan.matchAll(/pnpm nx run/g)].length, 1);
  assert.match(plan, /"desktop:e2e:merge-conflicts"/);
  assert.doesNotMatch(plan, /"desktop:check"|"desktop:e2e"/);
});

test('main menu layout edits select the menu profile without narrowing shared menu logic', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/main-menu-content.component.scss');
  f.write('e2e/renderer/workspace-menu.spec.ts');
  let plan = f.run();
  assert.match(plan, /desktop:e2e:menus/);
  assert.doesNotMatch(plan, /workspace-menu\[\.\]spec|desktop:check/);
  f.write('apps/desktop/src/app/main-menu-content.component.ts');
  plan = f.run();
  assert.match(plan, /desktop:check/, 'action ownership is shared and must retain broad checks');
});

test('native keyboard and context-branch changes share one packaged retest', t => {
  const f = fixture(t);
  f.write('candidate.deb');
  f.commit();
  f.write('tools/native_setup_keyboard_scenarios.py');
  f.write('tools/native_context_branch_scenarios.py');
  const plan = f.run('--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:native-harness-test"/);
  assert.equal(plan.match(/"desktop:native-setup-keyboard"/g)?.length, 1);
  assert.doesNotMatch(plan, /desktop:native-full|desktop:e2e|desktop:check/);
});

test('packaged main menu changes select native smoke without full acceptance', t => {
  const f = fixture(t);
  f.write('candidate.deb');
  f.commit();
  f.write('tools/native_main_menu_scenarios.py');
  const plan = f.run('--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:native-harness-test"/);
  assert.match(plan, /"desktop:native-smoke"/);
  assert.doesNotMatch(plan, /desktop:native-full|desktop:e2e|desktop:check/);
});

test('native remote review changes select the focused packaged Git workflow', t => {
  const f = fixture(t);
  f.write('candidate.deb');
  f.commit();
  f.write('tools/native_remote_review_scenarios.py');
  const plan = f.run('--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:native-harness-test"/);
  assert.match(plan, /"desktop:native-remote-reviews"/);
  assert.doesNotMatch(plan, /desktop:native-full|desktop:e2e|desktop:check/);
});

test('repository navigation changes retest every packaged entry path without full acceptance', t => {
  const f = fixture(t);
  f.write('candidate.deb');
  f.commit();
  f.write('tools/native_repository_navigation.py');
  const plan = f.run('--native-package', 'candidate.deb');
  for (const suite of ['repository-open-scope', 'repository-creation-scope', 'gitlab', 'gitlab-fork-ui']) {
    assert.ok(plan.includes(`"desktop:native-${suite}"`), suite);
  }
  assert.doesNotMatch(plan, /desktop:native-full|desktop:e2e|desktop:check/);
});

test('changes to native diff scenarios retest partial staging and wrapped rendering only', t => {
  const f = fixture(t);
  f.write('candidate.deb');
  f.commit();
  f.write('tools/native_diff_line_selection_scenarios.py');
  const plan = f.run('--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:native-harness-test"/);
  assert.match(plan, /"desktop:native-diff-line-selection"/);
  assert.match(plan, /"desktop:native-diff-rendering"/);
  assert.doesNotMatch(plan, /desktop:native-full|desktop:e2e|desktop:check/);
});

test('repository confirmation edits select the scoped profile and deduplicate a covered spec', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/repository-confirmations.component.html');
  f.write('e2e/renderer/repository-confirmation-scope.spec.ts');
  f.write('e2e/renderer/application-updates.spec.ts');
  const plan = f.run();
  assert.match(plan, /"desktop:e2e".*repository-\(confirmation\|setup\)-scope/);
  assert.ok(plan.includes('e2e/renderer/application-updates[.]spec[.]ts$'));
  assert.ok(!plan.includes('e2e/renderer/repository-confirmation-scope[.]spec[.]ts$'));
  assert.doesNotMatch(plan, /desktop:check/);
});

test('history review edits keep reset, replay and checkout coverage without running full E2E', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/history-review-dialog.component.ts');
  f.write('e2e/renderer/operation-recovery.spec.ts');
  f.write('e2e/renderer/no-commit-replay.spec.ts');
  f.write('e2e/renderer/application-updates.spec.ts');
  const plan = f.run();
  assert.match(plan, /"desktop:e2e".*no-commit-replay\|operation-recovery/);
  assert.ok(plan.includes('e2e/renderer/application-updates[.]spec[.]ts$'));
  assert.ok(!plan.includes('e2e/renderer/operation-recovery[.]spec[.]ts$'));
  assert.ok(!plan.includes('e2e/renderer/no-commit-replay[.]spec[.]ts$'));
  assert.doesNotMatch(plan, /desktop:check/);
});

test('reference dialog edits select both action and deferred ownership scenarios', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/reference-action-dialog.component.ts');
  f.write('e2e/renderer/reference-action-scope.spec.ts');
  const plan = f.run();
  assert.match(plan, /desktop:e2e:reference-actions/);
  assert.ok(!plan.includes('e2e/renderer/reference-action-scope[.]spec[.]ts$'));
  assert.doesNotMatch(plan, /desktop:check/);
});

test('tag creation template edits select the reference actions profile', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/tag-creation-dialog.component.html');
  const plan = f.run();
  assert.match(plan, /desktop:e2e:reference-actions/);
  assert.doesNotMatch(plan, /desktop:check|desktop:e2e"/);
});

test('workflow dialog edits select the Gitflow review suite without duplicate cases', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/branch-workflow-dialog.component.ts');
  f.write('e2e/renderer/branch-workflows.spec.ts');
  const plan = f.run();
  assert.match(plan, /desktop:e2e:branch-workflows/);
  assert.ok(!plan.includes('e2e/renderer/branch-workflows[.]spec[.]ts$'));
  assert.doesNotMatch(plan, /desktop:check/);
});

test('LFS dialog edits select only direct browser consumers and do not duplicate specs', t => {
  const f = fixture(t);
  const tracking = 'apps/desktop/src/app/lfs-tracking-dialog.component.ts';
  const prune = 'apps/desktop/src/app/lfs-prune-dialog.component.html';
  const locks = 'e2e/renderer/lfs-locks.spec.ts';
  f.write(tracking);
  f.write(prune);
  f.write(locks);
  const trackingPlan = f.run('--path', tracking);
  assert.match(trackingPlan, /lfs-tracking\[\.\]spec/);
  assert.match(trackingPlan, /lfs-locks\[\.\]spec/);
  assert.doesNotMatch(trackingPlan, /lfs-prune\[\.\]spec|desktop:check/);
  const prunePlan = f.run('--path', prune);
  assert.match(prunePlan, /lfs-prune\[\.\]spec/);
  assert.doesNotMatch(prunePlan, /lfs-(?:locks|tracking)\[\.\]spec|desktop:check/);
  const combined = f.run().split('\n').find(line => line.startsWith('pnpm nx run'));
  assert.equal([...combined.matchAll(/lfs-(?:locks|prune|tracking)\[\.\]spec/g)].length, 3);
  assert.equal([...combined.matchAll(/lfs-locks\[\.\]spec/g)].length, 1);
});

test('file and repository history panels share one focused search retest', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/file-history.component.ts');
  f.write('apps/desktop/src/app/history-search.component.ts');
  f.write('e2e/renderer/history-search-lifecycle.spec.ts');
  const plan = f.run();
  assert.equal(plan.match(/"desktop:e2e"/g)?.length, 1);
  assert.match(plan, /"desktop:e2e".*file-action-menu.*history-search/);
  assert.ok(!plan.includes('e2e/renderer/history-search-lifecycle[.]spec[.]ts$'));
  assert.doesNotMatch(plan, /"desktop:e2e:history"|desktop:check/);
});

test('Git help changes select the reference browser and topic checks without repeating the direct spec', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/git-documentation-dialog.component.ts');
  f.write('apps/desktop/src/app/git-documentation.service.ts');
  f.write('apps/desktop/src/app/git-documentation-topics.ts');
  f.write('apps/desktop/src/app/git-documentation-topics.spec.ts');
  f.write('e2e/renderer/git-documentation.spec.ts');
  const plan = f.run();
  assert.equal(plan.match(/"desktop:e2e:git-documentation"/g)?.length, 1);
  assert.match(plan, /"desktop:renderer-unit-test:focused"[^\n]*git-documentation-topics\.spec\.ts/);
  assert.doesNotMatch(plan, /git-documentation\[\.\]spec\[\.\]ts|desktop:check/);
});

test('offline installer verifier edits select Debian tooling tests, not a package build', t => {
  const f = fixture(t);
  f.write('tools/package-deb.test.mjs');
  f.commit();
  f.write('tools/verify-signed-debian-installer.sh');
  const plan = f.run();
  assert.match(plan, /"desktop:package-test:focused"[^\n]*"tools\/package-deb\.test\.mjs"/);
  assert.doesNotMatch(plan, /desktop:check|desktop:e2e|desktop:package-deb/);
});

test('changes to the release download handoff select only its candidate-attempt tests', t => {
  const f = fixture(t);
  f.write('tools/check-debian-candidate-run.test.mjs');
  f.commit();
  f.write('tools/download-qualified-debian.sh');
  f.write('tools/check-debian-candidate-run.mjs');
  const plan = f.run();
  assert.match(plan, /"desktop:package-test:focused"[^\n]*"tools\/check-debian-candidate-run\.test\.mjs"/);
  assert.doesNotMatch(plan, /"desktop:package-test"|desktop:check|desktop:e2e/);
});

test('edited LFS lock and transfer fixtures select their packaged suites with an explicit archive', t => {
  const f = fixture(t);
  f.write('.gitignore', 'artifacts/\n');
  f.commit();
  f.write('artifacts/check.deb');
  f.write('tools/native_lfs_lock_ui_scenarios.py');
  f.write('tools/native_lfs_transfer_scenarios.py');
  const plan = f.run('--native-package', 'artifacts/check.deb');
  assert.match(plan, /"desktop:native-lfs-transfer" "--output-style=stream" "--" "--package".*"--expect-package-sha256"/);
  assert.match(plan, /"desktop:native-lfs-lock-actions" "--output-style=stream" "--" "--package"/);
  assert.doesNotMatch(plan, /desktop:e2e|--installed/);
});

test('kernel submission and LFS diagnostics validate the same explicit archive without unrelated suites', t => {
  const f = fixture(t);
  f.write('.gitignore', 'artifacts/\n');
  f.commit();
  f.write('artifacts/check.deb', 'owned local archive');
  f.write('tools/native_kernel_submission_scenarios.py');
  f.write('tools/native_lfs_diagnostics_scenarios.py');

  const automatic = f.run();
  assert.match(automatic, /"desktop:native-harness-test"/);
  assert.doesNotMatch(automatic, /"desktop:native-(?:kernel-submission|lfs-diagnostics|lfs-diagnostic-deadlines)"/);
  const pinned = f.run('--native-package', 'artifacts/check.deb');
  const commands = pinned.split('\n').filter(line => line.includes('"--expect-package-sha256"'));
  assert.equal(commands.length, 3);
  assert.ok(commands.some(line => line.includes('"desktop:native-kernel-submission"')));
  assert.ok(commands.some(line => line.includes('"desktop:native-lfs-diagnostics"')));
  assert.ok(commands.some(line => line.includes('"desktop:native-lfs-diagnostic-deadlines"')));
  const signatures = commands.map(line => line.match(/"--expect-package-sha256" "([a-f0-9]{64})"/)?.[1]);
  assert.ok(signatures[0]);
  assert.deepEqual(new Set(signatures), new Set([signatures[0]]));
  assert.doesNotMatch(pinned, /desktop:e2e|--installed|desktop:native-lfs-lock-actions/);
});

test('optionally batches only packaged suites with one pinned archive and bounded parallelism', t => {
  const f = fixture(t);
  f.write('.gitignore', 'artifacts/\n');
  f.commit();
  f.write('artifacts/check.deb', 'fixture archive');
  f.write('tools/native_kernel_submission_scenarios.py');
  f.write('tools/native_lfs_diagnostics_scenarios.py');
  const plan = f.run('--native-package', 'artifacts/check.deb', '--native-parallel', '2');
  assert.match(plan, /pnpm nx run "desktop:native-harness-test"/);
  const lines = plan.split('\n').filter(line => line.startsWith('pnpm nx run-many '));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /"--projects=desktop" "--targets=native-kernel-submission,native-lfs-diagnostics,native-lfs-diagnostic-deadlines"/);
  assert.match(lines[0], /"--parallel=2" "--output-style=stream" "--" "--package".*"--expect-package-sha256" "[a-f0-9]{64}"/);
  const single = f.run('--path', 'tools/native_kernel_submission_scenarios.py',
    '--native-package', 'artifacts/check.deb', '--native-parallel', '2', '--native-only');
  assert.match(single, /pnpm nx run "desktop:native-kernel-submission"/);
  assert.doesNotMatch(single, /run-many|native-harness-test/);
  for (const args of [
    ['--native-parallel', '2'],
    ['--native-package', 'artifacts/check.deb', '--native-parallel', '8'],
  ]) {
    const result = spawnSync(process.execPath, ['tools/retest-changed.mjs', ...args], { cwd: f.cwd, encoding: 'utf8' });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /--native-parallel requires/);
  }
});

test('packaged evidence paths are planned consistently without writing directories', t => {
  const f = fixture(t);
  f.write('.gitignore', 'artifacts/\n');
  f.commit();
  f.write('artifacts/check.deb');
  f.write('tools/native_kernel_submission_scenarios.py');
  f.write('tools/native_lfs_diagnostics_scenarios.py');
  const pkg = ['--native-package', 'artifacts/check.deb', '--native-only'];
  const output = ['--native-output', 'artifacts/test evidence'];
  for (const mode of [[], ['--native-parallel', '2']]) {
    const commands = f.run(...pkg, ...output, ...mode).split('\n').filter(line => line.startsWith('pnpm nx run'));
    assert.equal(commands.length, mode.length ? 1 : 3);
    for (const command of commands) assert.match(command, /"--output" "[^"]*\/artifacts\/test evidence"/);
  }
  assert.equal(existsSync(join(f.cwd, 'artifacts/test evidence')), false);
  for (const args of [output, [...pkg, '--native-output', 'artifacts/check.deb'], [...pkg, '--native-output', '']]) {
    const result = spawnSync(process.execPath, ['tools/retest-changed.mjs', ...args], { cwd: f.cwd, encoding: 'utf8' });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /--native-output/);
  }
});

test('changing preview startup selects every direct consumer of that fixture', t => {
  const f = fixture(t);
  f.write('e2e/renderer/preview-repository-ready.ts');
  const plan = f.run();
  const renderer = new URL('../e2e/renderer/', import.meta.url);
  const consumers = readdirSync(renderer).filter(name => name.endsWith('.spec.ts') &&
    /\bfrom\s+['"]\.\/preview-repository-ready['"]/.test(readFileSync(new URL(name, renderer), 'utf8')));
  assert.ok(consumers.length > 0, 'expected real renderer specs using the startup helper');
  for (const spec of consumers) {
    const name = spec.slice(0, -'.spec.ts'.length);
    assert.ok(plan.includes(`e2e/renderer/${name}[.]spec[.]ts$`), name);
  }
  assert.doesNotMatch(plan, /desktop:check/);
});

test('removing a spec falls back rather than silently dropping coverage', t => {
  const f = fixture(t);
  const spec = 'e2e/renderer/application-updates.spec.ts';
  f.write(spec);
  f.commit();
  f.git('rm', spec);
  assert.match(f.run(), /desktop:check[\s\S]*desktop:test[\s\S]*desktop:e2e/);
});

test('does not launch broad validation without explicit opt-in', t => {
  const f = fixture(t);
  f.write('shared.ts');
  const result = spawnSync(process.execPath, ['tools/retest-changed.mjs', '--run'], { cwd: f.cwd, encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--run --allow-full/);
});

test('execution preserves argument boundaries and stops at the first failure', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t);
  const bin = mkdtempSync(join(tmpdir(), 'gk-retest-bin-'));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  const path = join(bin, 'pnpm');
  writeFileSync(path, '#!/bin/sh\nprintf "invoked <%s>\\n" "$@"\nexit 17\n', { mode: 0o700 });
  f.write('shared.ts');
  const result = spawnSync(process.execPath, ['tools/retest-changed.mjs', '--run', '--allow-full'], {
    cwd: f.cwd, encoding: 'utf8', env: { ...process.env, PATH: bin + delimiter + process.env.PATH },
  });
  assert.equal(result.status, 17);
  assert.deepEqual(result.stdout.match(/^invoked .+$/gm), ['invoked <nx>', 'invoked <run>', 'invoked <desktop:check>', 'invoked <--output-style=static>']);
});

test('help explains the broad fallback and invalid bases fail without running tests', t => {
  const f = fixture(t);
  assert.match(f.run('--help'), /Usage: pnpm test:changed/);
  const result = spawnSync(process.execPath, ['tools/retest-changed.mjs', '--base', 'missing-ref', '--run'], {
    cwd: f.cwd, encoding: 'utf8',
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Could not resolve test base "missing-ref"/);
  assert.doesNotMatch(result.stdout, /nx run/);
});

test('editing the retest planner selects tooling checks without launching browsers', t => {
  const f = fixture(t);
  f.write('tools/retest-changed.test.mjs');
  const plan = f.run();
  assert.match(plan, /desktop:owned-process-test/);
  assert.doesNotMatch(plan, /desktop:e2e|desktop:check/);
});

test('editing renderer artifact tooling or the validation runner selects browser-free tests', t => {
  const f = fixture(t);
  for (const path of ['tools/renderer-artifacts.test.mjs', 'tools/run-validation.mjs', 'tools/validation-status.mjs',
    'tools/renderer-progress-reporter.cjs', 'tools/validation-space.mjs']) {
    f.write(path);
    const plan = f.run();
    assert.match(plan, /desktop:owned-process-test/);
    assert.doesNotMatch(plan, /desktop:e2e|desktop:check/);
    f.commit();
  }
});

test('editing a Linux session helper selects harness tests without launching the native app', t => {
  const f = fixture(t);
  for (const path of ['tools/check-wslg-transport.py', 'tools/update-auth-agent.py']) {
    f.write(path);
    const plan = f.run();
    assert.match(plan, /desktop:native-harness-test/);
    assert.doesNotMatch(plan, /desktop:native-full|desktop:e2e|desktop:check/);
    f.commit();
  }
});

test('staged selection does not include unstaged edits or untracked files', t => {
  const f = fixture(t);
  f.write('shared.ts');
  f.commit();
  f.write('e2e/renderer/application-updates.spec.ts');
  f.git('add', 'e2e');
  f.write('shared.ts', 'unstaged');
  f.write('untracked.ts');
  const plan = f.run('--staged');
  assert.match(plan, /application-updates\.spec\.ts/);
  assert.doesNotMatch(plan, /shared\.ts|untracked\.ts|desktop:check/);
});

test('worker overrides apply only to browser tests', t => {
  const f = fixture(t);
  f.write('tools/retest-changed.test.mjs');
  f.write('e2e/renderer/application-updates.spec.ts');
  const plan = f.run('--workers=4');
  assert.match(plan, /"desktop:e2e"[^\n]*"--workers=4"/);
  assert.doesNotMatch(plan, /"desktop:owned-process-test"[^\n]*--workers/);
  assert.throws(() => f.run('--workers=0'), /positive integer/);
});

test('does not schedule a second browser run for a spec covered by the selected profile', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/worktree-lock-dialog.component.ts');
  f.write('e2e/renderer/worktree-move.spec.ts');
  f.write('e2e/renderer/application-updates.spec.ts');
  const plan = f.run();
  assert.equal([...plan.matchAll(/"desktop:e2e"/g)].length, 1);
  assert.match(plan, /worktree-\|branch-checkout-worktree/);
  assert.ok(plan.includes('application-updates[.]spec[.]ts$'));
  assert.ok(!plan.includes('worktree-move[.]spec[.]ts$'));
});

test('a renderer title filter narrows only a single focused browser invocation', t => {
  const f = fixture(t);
  f.write('tools/retest-changed.test.mjs');
  f.write('e2e/renderer/application-updates.spec.ts');
  const plan = f.run('--renderer-grep', 'verified update', '--webkit');
  assert.match(plan, /GIT_KHRONOS_RENDERER_TITLE_PATTERN='verified update' pnpm nx run "desktop:e2e".*"--project=webkit"/);
  assert.doesNotMatch(plan, /GIT_KHRONOS_RENDERER_TITLE_PATTERN=.*"desktop:owned-process-test"/);
  assert.throws(() => f.run('--renderer-grep', '['), /non-empty regular expression/);
  f.write('apps/desktop/src/app/worktree-lock-dialog.component.ts');
  const autoBatched = f.run('--renderer-grep', 'verified update');
  assert.equal([...autoBatched.matchAll(/"desktop:e2e"/g)].length, 1);
  assert.match(autoBatched, /GIT_KHRONOS_RENDERER_TITLE_PATTERN='verified update' pnpm nx run "desktop:e2e"/);
  assert.match(autoBatched, /application-updates\[\.\]spec/);
  f.write('apps/desktop/src/app/graph-viewport.component.ts');
  assert.throws(() => f.run('--renderer-grep', 'verified update'), /one focused browser run/);
  f.write('apps/desktop/src/app/app.component.ts');
  assert.throws(() => f.run('--renderer-grep', 'verified update', '--allow-full'), /one focused browser run/);
});

test('WebKit opt-in applies only to selected browser targets', t => {
  const f = fixture(t);
  f.write('tools/retest-changed.test.mjs');
  f.write('e2e/renderer/application-updates.spec.ts');
  const plan = f.run('--webkit');
  assert.match(plan, /GIT_KHRONOS_RENDERER_WEBKIT=1 pnpm nx run "desktop:e2e"[^\n]*"--project=webkit"/);
  assert.doesNotMatch(plan, /GIT_KHRONOS_RENDERER_WEBKIT=1 pnpm nx run "desktop:owned-process-test"/);
});

test('editor fixture changes cover editing, file tools and draft recovery without duplicate runs', t => {
  const f = fixture(t);
  f.write('e2e/renderer/editor-protocol-fixture.ts');
  for (const name of ['working-file-editor', 'file-tools', 'editor-draft-recovery']) {
    f.write(`e2e/renderer/${name}.spec.ts`);
  }
  const plan = f.run('--webkit', '--workers=2');
  assert.ok(plan.includes('"desktop:e2e:editor" "--output-style=stream" "--" "--workers=2" "--project=webkit"'));
  assert.equal(plan.match(/pnpm nx run/g)?.length, 1);
});

test('Markdown implementation changes also exercise the unit spec exactly once', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/markdown-preview.worker.ts');
  f.write('apps/desktop/src/app/markdown-preview.ts');
  f.write('apps/desktop/src/app/markdown-preview.spec.ts');
  const plan = f.run();
  assert.match(plan, /desktop:e2e:editor/);
  const unit = plan.split('\n').find(line => line.includes('desktop:renderer-unit-test:focused'));
  assert.match(unit, /"--" "apps\/desktop\/src\/app\/markdown-preview\.spec\.ts"$/);
});

test('updater service and submodule findings select their unit and browser checks', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/application-updates.service.spec.ts');
  const unitOnly = f.run();
  assert.match(unitOnly, /desktop:renderer-unit-test:focused/);
  assert.doesNotMatch(unitOnly, /desktop:e2e|desktop:check/);
  f.write('apps/desktop/src/app/application-updates.service.ts');
  f.write('apps/desktop/src/app/submodule-findings.ts');
  const plan = f.run();
  const unit = plan.split('\n').find(line => line.includes('desktop:renderer-unit-test:focused'));
  assert.equal(unit.match(/application-updates\.service\.spec\.ts/g)?.length, 1);
  assert.match(unit, /submodule-findings\.spec\.ts/);
  assert.match(plan, /"desktop:e2e".*submodule-review/);
  assert.match(plan, /"desktop:e2e".*application-updates/);
  assert.doesNotMatch(plan, /desktop:check/);
});

test('discard recovery display changes select only the discard profile', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/discard-recovery-display.ts');
  f.write('apps/desktop/src/app/saved-discard-list.component.ts');
  f.write('e2e/renderer/discard-recovery.spec.ts');
  f.write('e2e/renderer/working-tree-lifecycle.spec.ts');
  const plan = f.run();
  assert.match(plan, /desktop:e2e:discard/);
  assert.equal(plan.match(/pnpm nx run/g)?.length, 1);
});

test('working-tree recap edits select the staged and unstaged summary cases once', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/working-tree-summary.component.ts');
  f.write('e2e/renderer/unstaged-summary.spec.ts');
  const plan = f.run();
  assert.match(plan, /desktop:e2e:recaps/);
  assert.equal(plan.match(/pnpm nx run/g)?.length, 1);
});

test('working-tree viewport and status edits batch direct browser coverage without a broad run', t => {
  const f = fixture(t);
  const viewport = 'apps/desktop/src/app/working-tree-viewport.component.ts';
  const status = 'apps/desktop/src/app/working-tree-status.ts';
  for (const path of [viewport, status, 'candidate.deb']) f.write(path);
  const viewOnly = f.run('--path', viewport);
  assert.match(viewOnly, /working-tree-virtualization/);
  assert.match(viewOnly, /discard-recovery\|working-tree-lifecycle/);
  assert.doesNotMatch(viewOnly, /desktop:check|renderer-unit-test|graph-test-typecheck|working-tree-rename/);
  const combined = f.run('--path', status, '--path', viewport, '--native-package', 'candidate.deb');
  assert.match(combined, /renderer-unit-test:focused.*working-tree-status[.]spec[.]ts/);
  assert.match(combined, /working-tree-rename/);
  assert.match(combined, /unstaged-summary/);
  assert.match(combined, /desktop:native-working-tree-recaps/);
  assert.equal([...combined.matchAll(/working-tree-virtualization/g)].length, 1);
  assert.equal([...combined.matchAll(/"desktop:e2e"/g)].length, 1);
  assert.doesNotMatch(combined, /desktop:check|graph-test-typecheck|desktop:e2e:(?:discard|recaps)/);
});

test('occupied-checkout dialog selects branch checkout alone unless broader worktree changes also need it', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/checkout-worktree-dialog.component.ts');
  f.write('e2e/renderer/branch-checkout-worktree.spec.ts');
  const plan = f.run();
  assert.match(plan, /desktop:e2e:branch-checkout/);
  assert.doesNotMatch(plan, /desktop:e2e:worktrees/);
  assert.equal(plan.match(/pnpm nx run/g)?.length, 1);
  f.write('apps/desktop/src/app/worktree-lock-dialog.component.ts');
  const combined = f.run();
  assert.match(combined, /desktop:e2e:worktrees/);
  assert.equal(combined.match(/pnpm nx run/g)?.length, 1);
});

test('submodule review changes select only the submodule profile', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/submodule-state-review.component.ts');
  f.write('e2e/renderer/submodule-review.spec.ts');
  const plan = f.run();
  assert.match(plan, /desktop:e2e:submodules/);
  assert.equal(plan.match(/pnpm nx run/g)?.length, 1);
  f.write('apps/desktop/src/app/worktree-lock-dialog.component.ts');
  const combined = f.run();
  assert.match(combined, /desktop:e2e:worktrees/);
  assert.equal(combined.match(/pnpm nx run/g)?.length, 1);
});

test('graph fixture changes retain exhaustive columns coverage and graph type checking', t => {
  const f = fixture(t);
  f.write('e2e/renderer/graph-layout-test-helpers.ts');
  f.write('e2e/renderer/graph-columns.spec.ts');
  const plan = f.run();
  assert.match(plan, /desktop:graph-test-typecheck/);
  const command = plan.split('\n').find(line => line.includes('"desktop:e2e"'));
  assert.equal(command.match(/graph-columns/g)?.length, 1);
  assert.match(command, /graph-layout-readiness/);
  assert.doesNotMatch(plan, /desktop:check|grep-invert/);
});

test('workspace scrollbar styles select only directly affected browser specs', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/_workspace-scrollbar.scss');
  f.write('e2e/renderer/graph-scrollbar.spec.ts');
  const plan = f.run();
  const command = plan.split('\n').find(line => line.includes('"desktop:e2e"'));
  assert.equal(command.match(/graph-scrollbar/g)?.length, 1);
  assert.match(command, /working-tree-virtualization/);
  assert.doesNotMatch(plan, /desktop:check|workspace[.]spec/);
});

test('a changed graph spec is typechecked before Playwright runs it', t => {
  const f = fixture(t);
  const spec = 'e2e/renderer/graph-scrollbar.spec.ts';
  f.write(spec);
  f.write('e2e/renderer/working-tree-virtualization.spec.ts');
  const commands = f.run('--path', spec).split('\n').filter(line => line.includes('pnpm nx run'));
  assert.equal(commands.length, 2);
  assert.match(commands[0], /"desktop:graph-test-typecheck"/);
  assert.match(commands[1], /"desktop:e2e".*graph-scrollbar/);
  assert.doesNotMatch(f.run('--path', 'e2e/renderer/working-tree-virtualization.spec.ts'), /desktop:graph-test-typecheck/);
});

test('bisect dialog changes select the bisect review spec without a full renderer suite', t => {
  const f = fixture(t);
  const dialog = 'apps/desktop/src/app/bisect-start-dialog.component.ts';
  f.write('.gitignore', 'candidate.deb\n');
  f.commit();
  f.write('candidate.deb');
  f.write(dialog);
  const plan = f.run('--path', dialog);
  assert.match(plan, /"desktop:e2e".*bisect-review-scope/);
  assert.doesNotMatch(plan, /desktop:check/);
  assert.match(f.run('--path', dialog, '--native-package', 'candidate.deb'), /"desktop:native-bisect-start"/);
  const style = dialog.replace(/\.ts$/, '.scss');
  f.write(style);
  assert.match(f.run('--path', style), /"desktop:e2e".*bisect-review-scope/);
});

test('credential prompt edits select renderer lifecycle coverage or a pinned native prompt check', t => {
  const f = fixture(t);
  f.write('.gitignore', 'candidate.deb\n');
  f.commit();
  f.write('candidate.deb');
  const component = 'apps/desktop/src/app/authentication.component.ts';
  f.write(component);
  const renderer = f.run('--path', component);
  const browser = renderer.split('\n').find(line => line.includes('"desktop:e2e"'));
  assert.ok(browser.includes('"e2e/renderer/authentication[.]spec[.]ts$"'));
  assert.ok(browser.includes('"e2e/renderer/authentication-lifecycle[.]spec[.]ts$"'));
  assert.doesNotMatch(renderer, /"desktop:check"/);
  const native = f.run('--path', component, '--native-package', 'candidate.deb', '--native-only');
  assert.match(native, /"desktop:native-authentication-prompt".*"--expect-package-sha256"/);
  assert.doesNotMatch(native, /"desktop:e2e"/);
});

test('graph viewport edits select the representative graph profile', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/graph-viewport.component.ts');
  const plan = f.run();
  assert.match(plan, /desktop:e2e:graph/);
  assert.doesNotMatch(plan, /desktop:check/);
});

test('lazy-chunk fixture changes select all seven dependent browser suites', t => {
  const f = fixture(t);
  f.write('e2e/renderer/lazy-chunk-routing.ts');
  const plan = f.run();
  const command = plan.split('\n').find(line => line.includes('"desktop:e2e"'));
  assert.equal(command.match(/\[\.\]spec\[\.\]ts\$/g)?.length, 7);
  assert.match(command, /bisect-review-scope/);
  assert.match(command, /startup-failures/);
  assert.doesNotMatch(plan, /desktop:check/);
});

test('a native harness unit-test edit selects no browser or package run', t => {
  const f = fixture(t);
  f.write('tools/native_acceptance_test.py');
  const plan = f.run('--webkit');
  assert.match(plan, /desktop:native-harness-test/);
  assert.doesNotMatch(plan, /desktop:e2e|desktop:check|project=webkit/);
  f.write('tools/native_acceptance.py');
  const harness = f.run();
  assert.match(harness, /desktop:native-harness-test/);
  assert.match(harness, /affected native suite/);
  assert.doesNotMatch(harness, /desktop:e2e|desktop:check/);
  f.write('shared.ts');
  assert.match(f.run(), /desktop:check[\s\S]*desktop:native-harness-test/);
});

test('registered package specs share one filtered Node test run', t => {
  const f = fixture(t);
  f.write('tools/report-initial-renderer.test.mjs');
  f.write('tools/prepare-frontend-notices.test.mjs');
  const plan = f.run();
  assert.match(plan, /"desktop:package-test:focused" "--output-style=static" "--" "tools\/prepare-frontend-notices.test.mjs" "tools\/report-initial-renderer.test.mjs"/);
  assert.doesNotMatch(plan, /desktop:check|desktop:e2e/);
  f.write('tools/not-registered.test.mjs');
  const broad = f.run();
  assert.match(broad, /desktop:check/);
  assert.match(broad, /"desktop:package-test"/);
  assert.doesNotMatch(broad, /desktop:package-test:focused/);
});

test('Debian workflow scripts select package tests, while Taskfile edits keep broader checks', t => {
  const f = fixture(t);
  f.write('tools/package-deb.test.mjs');
  f.commit();
  f.write('tools/build-linux-package.sh');
  f.write('tools/package-build-receipt.mjs');
  const focused = f.run();
  assert.match(focused, /"desktop:package-test:focused" "--output-style=static" "--" "tools\/package-deb.test.mjs"/);
  assert.doesNotMatch(focused, /desktop:check|desktop:e2e/);
  f.write('Taskfile.yml');
  const broad = f.run();
  assert.match(broad, /"desktop:package-test"/);
  assert.match(broad, /desktop:check[\s\S]*desktop:e2e/);
  assert.doesNotMatch(broad, /desktop:package-test:focused/);
});

test('selects an individual renderer unit spec without starting Playwright', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/shortcut-labels.spec.ts');
  const plan = f.run('--webkit');
  assert.match(plan, /"desktop:renderer-unit-test:focused" "--output-style=static" "--" "apps\/desktop\/src\/app\/shortcut-labels.spec.ts"/);
  assert.doesNotMatch(plan, /desktop:e2e|project=webkit/);
});

test('mapped native scenario edits require an explicit archive and do not start Playwright', t => {
  const f = fixture(t);
  const archive = 'artifacts/local candidate.deb';
  f.write('.gitignore', 'artifacts/\n');
  f.commit();
  f.write(archive);
  f.write('tools/native_sparse_checkout_scenarios.py');
  const plan = f.run();
  assert.match(plan, /Add --native-package/);
  assert.doesNotMatch(plan, /"desktop:native-sparse-checkout"/);

  const packaged = f.run('--native-package', archive, '--webkit');
  assert.match(packaged, /"desktop:native-harness-test"/);
  assert.ok(packaged.includes('"desktop:native-sparse-checkout" "--output-style=stream" "--" "--package" '
    + JSON.stringify(join(f.cwd, archive))));
  assert.doesNotMatch(packaged, /desktop:e2e|desktop:check|project=webkit/);
});

test('working-tree summary source selects recap Rust tests and one optional packaged profile', t => {
  const f = fixture(t);
  f.write('.gitignore', 'candidate.deb\n');
  f.commit();
  f.write('candidate.deb');
  f.write('crates/git-core/src/working_tree_summary.rs');
  const plan = f.run('--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:git-core-unit-test"[^\n]*"--" "summary" "recap"/);
  assert.match(plan, /"desktop:native-working-tree-recaps"/);
  assert.doesNotMatch(plan, /desktop:e2e|desktop:check|desktop:native-full/);
});

test('discard and file-browser edits batch focused checks without narrowing shared IPC edits', t => {
  const f = fixture(t);
  const layout = 'crates/git-core/src/discard/layout.rs';
  const action = 'apps/desktop/src/app/repository-file-actions.ts';
  for (const path of [layout, action, 'crates/git-core/src/discard.rs', 'crates/git-core/src/repository_files.rs',
    'apps/desktop/src-tauri/src/discard_recovery_tests.rs']) f.write(path);
  for (const plan of [f.run('--path', layout), f.run()]) {
    assert.match(plan, /"desktop:git-core-unit-test".*"discard::tests::" "repository_files::tests::"/);
    assert.equal(plan.match(/"desktop:discard-recovery-unit-test"/g)?.length, 1);
    assert.equal(plan.match(/"desktop:e2e"/g)?.length, 1);
    assert.match(plan, /"desktop:e2e".*discard-recovery\|working-tree-lifecycle.*workspace-center/);
    assert.doesNotMatch(plan, /Broad fallback|desktop:check/);
  }
  const renderer = f.run('--path', action);
  assert.match(renderer, /"desktop:e2e".*workspace-center/);
  assert.doesNotMatch(renderer, /git-core-unit-test|discard-recovery-unit-test|desktop:check/);
  f.write('apps/desktop/src-tauri/src/lib.rs');
  assert.match(f.run(), /"contracts:check"[\s\S]*"desktop:check"/);
});

test('watcher scenario edits select only the watcher acceptance profiles for an explicit archive', t => {
  const f = fixture(t);
  f.write('.gitignore', 'candidate.deb\n');
  f.commit();
  f.write('candidate.deb');
  f.write('tools/native_watcher_scenarios.py');
  const plan = f.run('--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:native-harness-test"/);
  assert.deepEqual([...plan.matchAll(/"desktop:(native-watcher-[\w-]+)"/g)].map(([, suite]) => suite), [
    'native-watcher-refresh', 'native-watcher-checkout', 'native-watcher-reftable', 'native-watcher-worktree-reopen', 'native-watcher-shallow-history',
  ]);
  assert.doesNotMatch(plan, /desktop:e2e|desktop:check|desktop:native-full/);
});

test('dedicated Debian workflows select local packaging tests, while shared CI keeps broad checks', t => {
  const f = fixture(t);
  f.write('tools/package-deb.test.mjs');
  f.commit();
  for (const workflow of ['release', 'publish-signed-debian', 'linux-package-acceptance']) {
    f.write(`.github/workflows/${workflow}.yml`);
  }
  const focused = f.run();
  assert.match(focused, /local only; hosted qualification is separate/);
  assert.equal(focused.match(/"desktop:package-test:focused"/g)?.length, 1);
  assert.doesNotMatch(focused, /"desktop:check"|"desktop:test"|"desktop:e2e"/);
  f.write('.github/workflows/ci.yml');
  assert.match(f.run(), /"desktop:check"[\s\S]*"desktop:e2e"/);
});

test('updater Rust test modules select their focused test target only', t => {
  const f = fixture(t);
  f.write('apps/desktop/src-tauri/src/application_updates/tests.rs');
  f.write('apps/desktop/src-tauri/src/application_update_model/tests.rs');
  const focused = f.run();
  assert.equal(focused.match(/"desktop:update-unit-test"/g)?.length, 1);
  assert.doesNotMatch(focused, /"desktop:check"|"desktop:test"|desktop:e2e/);
  f.write('apps/desktop/src-tauri/src/application_updates/installer.rs');
  const broad = f.run();
  assert.match(broad, /"desktop:check"|"desktop:test"/);
  assert.doesNotMatch(broad, /"desktop:update-unit-test"/);
});

test('updater fixture edits select offline package checks, not an installed update', t => {
  const f = fixture(t);
  f.write('.gitignore', 'artifacts/\n');
  f.commit();
  f.write('artifacts/candidate.deb', 'abc');
  f.write('tools/native_application_updates_scenarios.py');
  const plan = f.run('--native-package', 'artifacts/candidate.deb');
  assert.match(plan, /"desktop:native-application-updates" "--output-style=stream" "--" "--package"/);
  assert.match(plan, /"desktop:native-application-update-release-link" "--output-style=stream" "--" "--package"/);
  assert.doesNotMatch(plan, /application-update-consent|--installed|desktop:native-full|desktop:e2e/);
  const digest = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  assert.equal(plan.split('"--expect-package-sha256" "' + digest + '"').length, 3);
  const pinned = f.run('--native-package', 'artifacts/candidate.deb', '--native-package-sha256', 'A'.repeat(64));
  assert.equal(pinned.split('"--expect-package-sha256" "' + 'a'.repeat(64) + '"').length, 3);
  const wrongPackage = spawnSync(process.execPath, [
    'tools/retest-changed.mjs', '--native-package', 'artifacts/candidate.deb',
    '--native-package-sha256', 'A'.repeat(64), '--run',
  ], { cwd: f.cwd, encoding: 'utf8' });
  assert.equal(wrongPackage.status, 2);
  assert.match(wrongPackage.stderr, /Selected native package SHA-256 does not match/);
  assert.match(wrongPackage.stderr, new RegExp(digest));
  assert.doesNotMatch(wrongPackage.stdout, /pnpm nx run/);
  for (const args of [
    ['--native-package-sha256', 'A'.repeat(64)],
    ['--native-package', 'artifacts/candidate.deb', '--native-package-sha256', 'wrong'],
  ]) {
    const result = spawnSync(process.execPath, ['tools/retest-changed.mjs', ...args], { cwd: f.cwd, encoding: 'utf8' });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /requires --native-package and a 64-character hexadecimal checksum/);
    assert.equal(result.stdout, '');
  }
});

test('changes to the shared launcher fixture retest browser and file manager handoffs', t => {
  const f = fixture(t);
  f.write('.gitignore', 'candidate.deb\n');
  f.commit();
  f.write('candidate.deb');
  f.write('tools/native_desktop_launcher_fixture.py');
  const plan = f.run('--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:native-git-documentation"/);
  assert.match(plan, /"desktop:native-application-update-release-link"/);
  assert.match(plan, /"desktop:native-file-manager-launch"/);
  assert.doesNotMatch(plan, /"desktop:native-application-updates"|desktop:e2e|desktop:check/);
});

test('new Git report modules select real Rust filters without launching the renderer or requiring a package', t => {
  const f = fixture(t);
  f.write('candidate.deb');
  f.commit();
  const cases = [
    ['content_search', ['tests::content_search_']],
    ['porcelain_reports', ['porcelain_reports::tests::', 'tests::history_drop_']],
    ['revision_reports', ['tests::revision_reports_']],
  ];
  for (const [module, filters] of cases) {
    const path = `crates/git-core/src/${module}.rs`;
    f.write(path);
    const plan = f.run('--path', path);
    const runs = plan.split('\n').filter(line => line.startsWith('pnpm nx'));
    assert.equal(runs.length, 1);
    assert.ok(runs[0].endsWith('"desktop:git-core-unit-test" "--output-style=static" "--" ' + filters.map(JSON.stringify).join(' ')));
    assert.match(plan, /Add --native-package/);
  }
  const combined = f.run('--native-package', 'candidate.deb');
  assert.equal(combined.match(/"desktop:git-core-unit-test"/g)?.length, 1);
  assert.equal(combined.match(/"desktop:native-git-command-workflows"/g)?.length, 1);
  assert.match(combined, /"desktop:native-git-command-workflows".*"--expect-package-sha256" "[0-9a-f]{64}"/);
  assert.doesNotMatch(combined, /desktop:e2e|desktop:check|native-git-command-workflows-ui/);
  const old = 'crates/git-core/src/content_search.rs';
  f.commit();
  f.git('rm', old);
  assert.match(f.run('--path', old), /Broad fallback required by/);
});

test('Git command UX changes combine existing browser specs once and keep packaged keyboard checks opt-in', t => {
  const f = fixture(t);
  f.write('candidate.deb');
  const menuSpecs = ['commit-action-menu', 'deferred-graph-actions', 'context-menu-interactions', 'context-branch-scope'];
  for (const spec of [...menuSpecs, 'workspace-center', 'command-palette']) f.write(`e2e/renderer/${spec}.spec.ts`);
  f.commit();
  const prefix = 'apps/desktop/src/app/';
  for (const ext of ['ts','html','scss']) f.write(prefix + 'graph-action-menu.component.' + ext);
  const center = prefix + 'workspace-center.component.ts';
  f.write(center);
  f.write(prefix + 'command-palette-actions.ts');
  const all = f.run().split('\n').filter(line => line.startsWith('pnpm nx'));
  assert.equal(all.length, 1);
  for (const spec of [...menuSpecs, 'workspace-center', 'command-palette'])
    assert.equal(all[0].split(`e2e/renderer/${spec}[.]spec[.]ts$`).length, 2, spec);
  const workspace = f.run('--path', center, '--native-package', 'candidate.deb');
  assert.match(workspace, /"desktop:e2e".*workspace-center/);
  assert.match(workspace, /"desktop:native-git-command-workflows-ui".*"--expect-package-sha256" "[0-9a-f]{64}"/);
  assert.doesNotMatch(workspace, /commit-action-menu|desktop:check|"desktop:native-git-command-workflows"/);
  f.git('rm', 'e2e/renderer/workspace-center.spec.ts');
  assert.match(f.run('--path', center), /Broad fallback required by/);
});

test('Git command scenario edits qualify both real native targets only for an explicitly pinned package', t => {
  const f = fixture(t);
  f.write('candidate.deb'); f.commit();
  f.write('tools/native_git_command_scenarios.py');
  const normal = f.run();
  assert.match(normal, /pnpm nx run "desktop:native-harness-test"/);
  assert.doesNotMatch(normal, /pnpm nx run "desktop:native-git-command-workflows/);
  const packaged = f.run('--native-only', '--native-package', 'candidate.deb');
  for (const suite of ['git-command-workflows', 'git-command-workflows-ui'])
    assert.ok(packaged.split('\n').some(line => line.includes(`"desktop:native-${suite}"`) && line.includes('"--expect-package-sha256"')), suite);
  assert.doesNotMatch(packaged, /"desktop:(?:check|e2e|native-harness-test)"/);
});

test('stash overlap edits select the native path-intersection tests and optional packaged review', t => {
  const f = fixture(t);
  const core = 'crates/git-core/src/stash_overlap.rs';
  f.write('candidate.deb');
  f.write(core);
  const plan = f.run('--path', core, '--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:git-core-unit-test".*"stash_overlap"/);
  assert.match(plan, /"desktop:native-stash-review".*"--expect-package-sha256"/);
  assert.doesNotMatch(plan, /desktop:native-stash-selection|desktop:check/);
});

test('stash source edits select only matching Git, dialog and packaged regressions', t => {
  const f = fixture(t);
  const core = 'crates/git-core/src/stash_options.rs';
  const dialog = 'apps/desktop/src/app/stash-options-dialog.component.ts';
  f.write('candidate.deb');
  const specs = ['stash-options', 'stash-review-scope', 'stash-file-restore'];
  for (const spec of specs) f.write(`e2e/renderer/${spec}.spec.ts`);
  f.commit();
  f.write(core);
  f.write(dialog);
  const corePlan = f.run('--path', core, '--native-package', 'candidate.deb');
  assert.match(corePlan, /"desktop:git-core-unit-test".*"stash"/);
  assert.doesNotMatch(corePlan, /desktop:e2e|desktop:check|desktop:native-full/);
  const uiPlan = f.run('--path', dialog, '--native-package', 'candidate.deb');
  for (const spec of specs) {
    assert.ok(uiPlan.includes(`e2e/renderer/${spec}[.]spec[.]ts$`), spec);
  }
  assert.doesNotMatch(uiPlan, /desktop:git-core-unit-test|desktop:check|desktop:native-full/);
  for (const plan of [corePlan, uiPlan]) {
    for (const target of ['native-stash-review', 'native-stash-selection']) {
      assert.ok(plan.split('\n').some(line => line.includes(`"desktop:${target}"`)
        && line.includes('"--expect-package-sha256"')), target);
    }
  }
});

test('stash scenario edits retest the two consumers without full native acceptance', t => {
  const f = fixture(t);
  f.write('candidate.deb');
  f.commit();
  f.write('tools/native_stash_review_scenarios.py');
  const plan = f.run('--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:native-stash-review"/);
  assert.match(plan, /"desktop:native-stash-selection"/);
  assert.doesNotMatch(plan, /desktop:native-full|desktop:e2e|desktop:check/);
});

test('working-file history fixture uses the focused packaged check rather than full history', t => {
  const f = fixture(t);
  f.write('candidate.deb');
  f.commit();
  f.write('tools/native_working_file_history_scenarios.py');
  const plan = f.run('--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:native-working-file-history".*"--expect-package-sha256"/);
  assert.doesNotMatch(plan, /"desktop:native-file-history"|desktop:e2e|desktop:check/);
});

test('history and blame changes share a focused browser boot and packaged file history', t => {
  const f = fixture(t);
  const core = 'crates/git-core/src/history_search.rs';
  const blame = 'apps/desktop/src/app/file-blame.component.ts';
  const specs = ['history-search', 'history-search-lifecycle', 'history-comparison-lifecycle', 'blame-pages', 'file-action-menu'];
  f.write('candidate.deb');
  for (const spec of specs) f.write(`e2e/renderer/${spec}.spec.ts`);
  f.commit();
  f.write(core);
  f.write(blame);
  const plan = f.run('--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:git-core-unit-test".*"history_search::"/);
  assert.equal(plan.match(/"desktop:e2e"/g)?.length, 1);
  for (const spec of specs) assert.ok(plan.includes(`e2e/renderer/${spec}[.]spec[.]ts$`), spec);
  assert.equal(plan.match(/"desktop:native-file-history"/g)?.length, 1);
  assert.match(plan, /"desktop:native-file-history".*"--expect-package-sha256"/);
  assert.doesNotMatch(plan, /desktop:check|desktop:native-full/);
  const blameOnly = f.run('--path', blame);
  assert.match(blameOnly, /blame-pages\[\.\]spec/);
  assert.doesNotMatch(blameOnly, /history-comparison-lifecycle|desktop:git-core-unit-test|desktop:check/);
});

test('file action menu changes select focused keyboard and package checks', t => {
  const f = fixture(t);
  f.write('candidate.deb');
  f.write('e2e/renderer/file-action-menu.spec.ts');
  f.write('e2e/renderer/history-search.spec.ts');
  f.commit();
  const menu = 'apps/desktop/src/app/file-action-menu.component.html';
  const shared = 'e2e/renderer/history-search-fixture.ts';
  f.write(menu);
  f.write(shared);
  const plan = f.run('--path', menu, '--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:e2e:file-actions"/);
  assert.match(plan, /"desktop:native-file-menu-copy".*"--expect-package-sha256"/);
  assert.match(plan, /"desktop:native-working-file-history".*"--expect-package-sha256"/);
  assert.doesNotMatch(plan, /"desktop:e2e"|workspace[.]spec|desktop:check|desktop:native-full/);
  const fixturePlan = f.run('--path', shared);
  assert.match(fixturePlan, /"desktop:e2e".*file-action-menu.*history-search/);
  assert.doesNotMatch(fixturePlan, /workspace[.]spec|desktop:check|desktop:native-full/);
});

test('tracked-file fixture edits select search, rename history, and clipboard acceptance', t => {
  const f = fixture(t);
  f.write('candidate.deb');
  f.commit();
  f.write('tools/native_tracked_file_search_scenarios.py');
  const plan = f.run('--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:native-harness-test"/);
  const commands = plan.split('\n');
  for (const target of ['native-tracked-file-search', 'native-file-history', 'native-file-history-search-copy', 'native-file-menu-copy']) {
    assert.ok(commands.some(line =>
      line.includes(`"desktop:${target}"`) && line.includes('"--expect-package-sha256"')), target);
  }
  assert.doesNotMatch(plan, /desktop:native-full|desktop:e2e|desktop:check/);
});

test('commit signing fixture edits select the focused packaged UI suite', t => {
  const f = fixture(t);
  f.write('candidate.deb');
  f.commit();
  f.write('tools/native_commit_signing_scenarios.py');
  const plan = f.run('--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:native-signed-commit"/);
  assert.doesNotMatch(plan, /desktop:native-signed-tag|desktop:native-full|desktop:e2e/);
  f.write('tools/native_x509_signing_fixture.py');
  const shared = f.run('--native-package', 'candidate.deb');
  assert.equal(shared.match(/"desktop:native-signed-commit"/g)?.length, 1);
  assert.equal(shared.match(/"desktop:native-signed-tag"/g)?.length, 1);
  assert.doesNotMatch(shared, /desktop:native-full|desktop:e2e/);
});

test('rebase fixture edits select both packaged rebase reviews without a browser run', t => {
  const f = fixture(t);
  f.write('.gitignore', 'artifacts/\n');
  f.commit();
  f.write('artifacts/rebase.deb');
  f.write('tools/native_feature_rebase_scenarios.py');
  const plan = f.run('--native-package', 'artifacts/rebase.deb');
  for (const target of ['native-feature-rebase', 'native-merge-rebase-review']) {
    assert.ok(plan.includes(`"desktop:${target}" "--output-style=stream" "--" "--package" `
      + JSON.stringify(join(f.cwd, 'artifacts/rebase.deb'))));
  }
  assert.doesNotMatch(plan, /--installed|desktop:native-full|desktop:e2e/);
});

test('native conflict navigation edits select real packaged merge coverage', t => {
  const f = fixture(t);
  f.write('.gitignore', 'candidate.deb\n');
  f.commit();
  f.write('candidate.deb');
  f.write('tools/native_conflict_navigation_scenarios.py');
  const plan = f.run('--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:native-conflict-draft-copy".*"--expect-package-sha256"/);
  assert.doesNotMatch(plan, /desktop:e2e|desktop:check|native-full|native-conflict-navigation/);

  f.write('tools/native_tracked_file_search_scenarios.py');
  const both = f.run('--native-package', 'candidate.deb');
  assert.match(both, /"desktop:native-file-history"/);
  assert.match(both, /"desktop:native-file-history-search-copy"/);
});

test('packaged plans reject archive paths that are ambiguous at the Nx shell boundary', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t);
  f.write('.gitignore', 'artifacts/\n');
  f.commit();
  f.write('tools/native_conflict_navigation_scenarios.py');
  for (const archive of ['artifacts/literal $.deb', "artifacts/archive's.deb", 'artifacts/build=local copy.deb']) {
    f.write(archive);
    const result = spawnSync(process.execPath, [
      'tools/retest-changed.mjs', '--native-package', archive, '--run',
    ], { cwd: f.cwd, encoding: 'utf8' });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /archive path without shell expansion characters, quotes, or equals signs/);
    assert.doesNotMatch(result.stdout, /pnpm nx run/);
  }
});

test('an invalid native archive fails before scheduling checks', t => {
  const f = fixture(t);
  f.write('tools/native_sparse_checkout_scenarios.py');
  const result = spawnSync(process.execPath, ['tools/retest-changed.mjs', '--native-package', 'missing.deb', '--run'], {
    cwd: f.cwd, encoding: 'utf8',
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /existing \.deb file/);
  assert.doesNotMatch(result.stdout, /nx run/);
});

test('a shared discard scenario file selects all six registered discard suites', t => {
  const f = fixture(t);
  f.write('candidate.deb');
  f.write('.gitignore', 'candidate.deb\n');
  f.commit();
  f.write('tools/native_discard_subset_scenarios.py');
  const plan = f.run('--native-package', 'candidate.deb');
  const suites = [...plan.matchAll(/"desktop:native-(discard-[a-z-]+)"/g)].map(match => match[1]).sort();
  assert.deepEqual(suites, [
    'discard-busy', 'discard-deletion', 'discard-large-compact', 'discard-limit',
    'discard-stale-review', 'discard-subset',
  ]);
  assert.doesNotMatch(plan, /desktop:e2e|desktop:check/);
});

test('GitLab fixture and fork edits share one catalogue run and one fork UI run', t => {
  const f = fixture(t);
  f.write('.gitignore', 'candidate.deb\n');
  f.commit();
  f.write('candidate.deb');
  f.write('tools/native_gitlab_fork_scenarios.py');
  const forkOnly = f.run('--native-package', 'candidate.deb');
  assert.match(forkOnly, /"desktop:native-gitlab-fork-ui"/);
  assert.doesNotMatch(forkOnly, /"desktop:native-gitlab"/);
  f.write('tools/native_gitlab_scenarios.py');
  const plan = f.run('--native-package', 'candidate.deb');
  assert.deepEqual([...plan.matchAll(/"desktop:native-(gitlab[^"]*)"/g)].map(match => match[1]).sort(), [
    'gitlab', 'gitlab-fork-ui',
  ]);
  assert.doesNotMatch(plan, /desktop:e2e|desktop:check/);
});

test('worktree edits include branch reservation and recap edits select the recap target', t => {
  const f = fixture(t);
  f.write('.gitignore', 'candidate.deb\n');
  f.commit();
  f.write('candidate.deb');
  f.write('tools/native_worktree_scenarios.py');
  f.write('tools/native_unstaged_summary_scenarios.py');
  const plan = f.run('--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:native-worktree-reservation"/);
  assert.match(plan, /"desktop:native-worktrees"/);
  assert.match(plan, /"desktop:native-working-tree-recaps"/);
  assert.doesNotMatch(plan, /desktop:e2e|desktop:check/);
});

test('SSH fixture changes select the catalogue and host trust, not the fork UI suite', t => {
  const f = fixture(t);
  f.write('.gitignore', 'candidate.deb\n');
  f.commit();
  f.write('candidate.deb');
  f.write('tools/native_gitlab_ssh_fixture.py');
  f.write('tools/native_gitlab_ssh_scenarios.py');
  const plan = f.run('--native-package', 'candidate.deb');
  assert.equal([...plan.matchAll(/"desktop:native-ssh-host-trust"/g)].length, 1);
  assert.equal([...plan.matchAll(/"desktop:native-gitlab"/g)].length, 1);
  assert.doesNotMatch(plan, /"desktop:native-gitlab-fork-ui"|desktop:e2e|desktop:check/);
});

test('workspace batch changes select the real-Git package scenario without unrelated suites', t => {
  const f = fixture(t);
  f.write('.gitignore', 'candidate.deb\n');
  f.commit();
  f.write('candidate.deb');
  f.write('tools/native_workspace_batch_scenarios.py');
  assert.doesNotMatch(f.run(), /"desktop:native-workspace-batch"/);
  const plan = f.run('--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:native-workspace-batch"/);
  assert.doesNotMatch(plan, /"desktop:native-(?:workspace-bulk-locate|worktrees)"|desktop:e2e|desktop:check/);
});

test('mail-patch implementation and panel select only their direct native and browser checks', t => {
  const f = fixture(t);
  f.write('crates/git-core/src/mail_patch/kernel_tools.rs');
  const nativeOnly = f.run('--webkit');
  assert.match(nativeOnly, /"desktop:git-core-unit-test"[^\n]*"--" "mail_patch::"/);
  assert.doesNotMatch(nativeOnly, /desktop:check|desktop:e2e/);

  f.write('crates/git-core/src/mail_patch.rs');
  f.write('apps/desktop/src/app/mail-patch-panel.component.ts');
  f.write('e2e/renderer/mail-patch.spec.ts');
  const mixed = f.run('--webkit');
  assert.equal([...mixed.matchAll(/pnpm nx run/g)].length, 2);
  const browserCommand = mixed.split('\n').find(line => line.includes('"desktop:e2e"'));
  assert.ok(browserCommand.includes('"e2e/renderer/mail-patch[.]spec[.]ts$" "--project=webkit"'));
  assert.doesNotMatch(mixed, /desktop:check|patch-exchange[.]spec/);
});

test('native LFS inspection changes select both regular and Git LFS-dependent core cases', t => {
  const f = fixture(t);
  f.write('crates/git-core/src/lfs_objects.rs');
  f.write('crates/git-core/src/lfs_tracking.rs');
  const lfsCommand = /"desktop:git-core-unit-test"[^\n]*"--" "lfs_" "--include-ignored"/;
  const focused = f.run('--webkit');
  assert.match(focused, lfsCommand);
  assert.equal([...focused.matchAll(/pnpm nx run/g)].length, 1);
  assert.doesNotMatch(focused, /desktop:e2e|desktop:check|project=webkit/);

  f.write('crates/git-core/src/lib.rs');
  const broad = f.run();
  assert.match(broad, /desktop:check/);
  assert.match(broad, lfsCommand, 'the broad plan alone does not run the LFS-dependent cases');
});

test('changed Git core unit modules share one Cargo run without Playwright or browser flags', t => {
  const f = fixture(t);
  f.write('crates/git-core/src/branch_comparison_tests.rs');
  f.write('crates/git-core/src/reference_rename_tests.rs');
  const plan = f.run('--webkit', '--workers=4');
  assert.match(plan, /"desktop:git-core-unit-test" "--output-style=static" "--" "branch_comparison_tests::" "reference_rename_tests::"/);
  assert.equal([...plan.matchAll(/pnpm nx run/g)].length, 1);
  assert.doesNotMatch(plan, /desktop:e2e|desktop:check|project=webkit|workers=4/);
  f.write('crates/git-core/src/reference_rename.rs');
  const broad = f.run();
  assert.match(broad, /"desktop:test"/);
  assert.doesNotMatch(broad, /"desktop:git-core-unit-test"/);
});

test('native authentication transport and its HTTPS fixture share one focused Cargo run', t => {
  const f = fixture(t);
  f.write('apps/desktop/src-tauri/tests/authentication_transport.rs');
  f.write('apps/desktop/src-tauri/tests/fixtures/https_git_server.py');
  const plan = f.run('--webkit');
  assert.equal([...plan.matchAll(/"desktop:test-authentication"/g)].length, 1);
  assert.doesNotMatch(plan, /desktop:e2e|desktop:check|project=webkit/);
  f.write('apps/desktop/src-tauri/src/lib.rs');
  assert.doesNotMatch(f.run(), /"desktop:test-authentication"/);
});

test('selection can use an alternate index without leaking it to test fixtures', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t);
  const bin = join(f.cwd, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'pnpm'), '#!/bin/sh\nprintf "index=<%s> fixture=<%s>\\n" "$GIT_INDEX_FILE" "$GIT_KHRONOS_SSHD"\n', { mode: 0o700 });
  const env = { ...process.env, PATH: bin + delimiter + process.env.PATH,
    GIT_INDEX_FILE: join(f.cwd, 'alternate-index'), GIT_KHRONOS_SSHD: '/owned/sshd' };
  const git = (...args) => execFileSync('git', args, { cwd: f.cwd, env });
  git('read-tree', 'HEAD');
  const spec = 'apps/desktop/src-tauri/tests/authentication_transport.rs';
  f.write(spec);
  git('add', spec);
  assert.doesNotMatch(f.run('--staged'), /test-authentication/);

  const output = execFileSync(process.execPath, ['tools/retest-changed.mjs', '--staged', '--run'], {
    cwd: f.cwd, encoding: 'utf8', env,
  });
  assert.match(output, /"desktop:test-authentication"/);
  assert.match(output, /index=<> fixture=<\/owned\/sshd>/);
});

test('workspace relocation changes select the owned native folder chooser with an explicit archive', t => {
  const f = fixture(t);
  f.write('.gitignore', 'candidate.deb\n');
  f.commit();
  f.write('candidate.deb');
  f.write('tools/native_workspace_locate_scenarios.py');
  const plan = f.run('--native-package', 'candidate.deb');
  assert.match(plan, /"desktop:native-workspace-bulk-locate"/);
  assert.doesNotMatch(plan, /desktop:e2e|desktop:check/);
  assert.doesNotMatch(plan, /the supplied archive will not be tested/);
});

test('an explicit archive with an unrelated path scope is visibly not tested', t => {
  const f = fixture(t);
  f.write('.gitignore', 'candidate.deb\n');
  f.commit();
  f.write('candidate.deb');
  f.write('tools/native_workspace_locate_scenarios.py');
  f.write('README.md', 'Documentation');
  const plan = f.run('--path', 'README.md', '--native-package', 'candidate.deb', '--run');
  assert.match(plan, /the supplied archive will not be tested/);
  assert.doesNotMatch(plan, /pnpm nx run/);
});

test('packaged-only selection skips browser and broad source checks explicitly', t => {
  const f = fixture(t);
  f.write('.gitignore', 'candidate.deb\n');
  f.commit();
  f.write('candidate.deb');
  f.write('apps/desktop/src/app/mail-patch-panel.component.ts');
  f.write('unmapped.ts');
  const plan = f.run('--native-package', 'candidate.deb', '--native-only');
  assert.match(plan, /Source, browser and broad fallback checks are omitted/);
  assert.match(plan, /"desktop:native-kernel-submission".*"--expect-package-sha256"/);
  assert.doesNotMatch(plan, /"desktop:(e2e|check|test)"/);
  for (const args of [
    ['--native-only'],
    ['--native-only', '--native-package', 'candidate.deb', '--webkit'],
    ['--native-only', '--native-package', 'candidate.deb', '--path', 'unmapped.ts'],
  ]) {
    const refused = spawnSync(process.execPath, ['tools/retest-changed.mjs', ...args], { cwd: f.cwd, encoding: 'utf8' });
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /--native-only requires/);
  }
});

test('LFS and mail-patch source-only scopes select their appropriate packaged profiles', t => {
  const f = fixture(t);
  f.write('.gitignore', 'candidate.deb\n');
  f.commit();
  f.write('candidate.deb');
  const lfs = 'apps/desktop/src/app/lfs-tracking-dialog.component.ts';
  const mail = 'apps/desktop/src/app/mail-patch-panel.component.ts';
  f.write(lfs);
  f.write(mail);
  const options = ['--native-package', 'candidate.deb'];
  const panel = f.run('--path', lfs, ...options);
  assert.match(panel, /"desktop:native-lfs-diagnostics"/);
  assert.doesNotMatch(panel, /desktop:native-lfs-diagnostic-deadlines/);
  const scenario = 'tools/native_lfs_diagnostics_scenarios.py';
  f.write(scenario);
  const scenarioPlan = f.run('--path', scenario, ...options);
  assert.match(scenarioPlan, /"desktop:native-lfs-diagnostics"/);
  assert.match(scenarioPlan, /"desktop:native-lfs-diagnostic-deadlines"/);
  const snapshot = 'tools/native_lfs_snapshot_scenarios.py';
  f.write(snapshot);
  const snapshotPlan = f.run('--path', snapshot, ...options);
  assert.match(snapshotPlan, /"desktop:native-lfs-snapshot-timeout"/);
  assert.doesNotMatch(snapshotPlan, /desktop:native-lfs-diagnostics|the supplied archive will not be tested/);
  const plan = f.run('--path', mail, ...options);
  assert.match(plan, /"desktop:native-kernel-submission"/);
  assert.doesNotMatch(plan, /desktop:native-lfs-diagnostics|the supplied archive will not be tested/);
});

test('Updates dialog and shared clipboard edits select their packaged consumers', t => {
  const f = fixture(t);
  f.write('.gitignore', 'candidate.deb\n');
  f.commit();
  f.write('candidate.deb');
  const dialog = 'apps/desktop/src/app/application-updates-dialog.component.ts';
  const clipboard = 'tools/native_clipboard_fixture.py';
  f.write(dialog);
  f.write(clipboard);
  const args = ['--native-package', 'candidate.deb'];
  const dialogPlan = f.run('--path', dialog, ...args);
  assert.match(dialogPlan, /"desktop:e2e:updates"/);
  assert.match(dialogPlan, /"desktop:native-application-updates"/);
  assert.match(dialogPlan, /"desktop:native-application-update-release-link"/);
  assert.doesNotMatch(dialogPlan, /desktop:native-kernel-submission/);
  const clipboardPlan = f.run('--path', clipboard, ...args);
  assert.match(clipboardPlan, /"desktop:native-application-updates"/);
  assert.match(clipboardPlan, /"desktop:native-kernel-submission"/);
  assert.match(clipboardPlan, /"desktop:native-file-menu-copy".*"--expect-package-sha256"/);
  assert.doesNotMatch(clipboardPlan, /desktop:native-application-update-release-link/);
});

test('native performance tooling edits select only the profiling tool tests', t => {
  const f = fixture(t);
  f.write('tools/compare-native-performance.py');
  f.write('tools/native_performance_comparison_test.py');
  f.write('tools/run-native-performance-comparison.py');
  f.write('tools/native_performance_runner_test.py');
  const plan = f.run();
  assert.equal([...plan.matchAll(/"desktop:native-harness-test:performance-comparison"/g)].length, 1);
  assert.doesNotMatch(plan, /desktop:e2e|desktop:check|desktop:native-large-repo-performance|"desktop:native-harness-test"/);
  f.write('tools/native_first_status_test.py');
  assert.match(f.run(), /"desktop:native-harness-test"/);
  assert.doesNotMatch(f.run(), /desktop:native-harness-test:performance-comparison/);
});

test('archive cleaner edits run the cleanup safety tests without browser validation', t => {
  const f = fixture(t);
  f.write('tools/prune_local_build_caches.py');
  f.write('tools/prune_local_build_caches_test.py');
  const plan = f.run();
  assert.equal([...plan.matchAll(/"desktop:archive-cache-test"/g)].length, 1);
  assert.doesNotMatch(plan, /desktop:e2e|desktop:check|desktop:native-harness-test/);
});

test('batching renderer checks shares one exact file-filter run and keeps flagged profiles separate', t => {
  const f = fixture(t);
  f.write('apps/desktop/src/app/worktree-lock-dialog.component.ts');
  f.write('apps/desktop/src/app/application-updates-dialog.component.ts');
  f.write('apps/desktop/src/app/graph-viewport.component.ts');
  f.write('e2e/renderer/application-updates.spec.ts');
  f.write('e2e/renderer/keyboard-shortcuts.spec.ts');
  const normal = f.run('--no-batch-renderer');
  assert.match(normal, /"desktop:e2e:worktrees"/);
  assert.match(normal, /"desktop:e2e:updates"/);
  const batched = f.run('--webkit', '--workers', '2');
  assert.equal(batched, f.run('--batch-renderer', '--webkit', '--workers', '2'));
  const invocations = batched.split('\n').filter(line => line.includes('pnpm nx run'));
  assert.equal(invocations.length, 2);
  assert.match(invocations[0], /"desktop:e2e:graph"[^\n]*"--project=webkit"/);
  assert.match(invocations[1], /"desktop:e2e"[^\n]*"e2e\/renderer\/application-updates\[\.\]spec\[\.\]ts\$"/);
  assert.match(invocations[1], /worktree-\|branch-checkout-worktree\|submodule-review/);
  assert.match(invocations[1], /keyboard-shortcuts/);
  assert.match(invocations[1], /"--workers=2" "--project=webkit"/);
  assert.doesNotMatch(batched, /desktop:check|desktop:e2e:(worktrees|updates)/);
});

test('windowed diff changes retest geometry, browser interaction and optional native staging', t => {
  const f = fixture(t);
  const prefix = 'apps/desktop/src/app/';
  f.write(prefix + 'diff-viewport.ts');
  f.write(prefix + 'diff-viewport.spec.ts');
  const keyboard = 'e2e/renderer/diff-keyboard-scroll.spec.ts';
  f.write(keyboard);
  const plan = f.run('--path', prefix + 'diff-viewport.ts', '--path', keyboard);
  assert.match(plan, /desktop:renderer-unit-test:focused.*diff-viewport[.]spec[.]ts/);
  assert.equal((plan.match(/pnpm nx run "desktop:e2e/g) ?? []).length, 1);
  assert.match(plan, /desktop:e2e:diff-workspace/);
  assert.match(plan, /Add --native-package/);
  assert.doesNotMatch(plan, /desktop:check|desktop:package/);
});

test('diff and branch picker production edits select direct unit, browser and packaged checks', t => {
  const f = fixture(t);
  const branch = 'apps/desktop/src/app/branch-picker.ts';
  const diff = 'apps/desktop/src/app/diff-rendering.ts';
  const workspace = 'apps/desktop/src/app/diff-workspace.component.html';
  for (const path of [branch, diff, workspace, 'candidate.deb']) f.write(path);
  const sources = ['--path', branch, '--path', diff, '--path', workspace];
  const plan = f.run(...sources, '--no-batch-renderer', '--native-package', 'candidate.deb');
  for (const target of ['e2e:branch-picker', 'e2e:diff-workspace', 'native-branch-picker-exact',
    'native-diff-rendering', 'native-diff-line-selection']) {
    assert.equal(plan.split(`"desktop:${target}"`).length - 1, 1, target);
  }
  assert.match(plan, /renderer-unit-test:focused.*branch-picker[.]spec[.]ts.*diff-rendering[.]spec[.]ts/);
  assert.doesNotMatch(plan, /desktop:check|"desktop:e2e"|desktop:native-full/);

  const batched = f.run(...sources);
  assert.match(batched, /GIT_KHRONOS_RENDERER_TITLE_PATTERN='@branch-picker\|@diff-workspace' pnpm nx run "desktop:e2e"/);
  assert.equal(batched.split('"desktop:e2e"').length - 1, 1);
  assert.doesNotMatch(batched, /desktop:e2e:(?:branch-picker|diff-workspace)|desktop:check/);

  const scenario = 'tools/native_branch_picker_scenarios.py';
  f.write(scenario);
  const native = f.run('--path', scenario, '--native-package', 'candidate.deb');
  assert.match(native, /"desktop:native-harness-test"/);
  assert.match(native, /"desktop:native-branch-picker-exact"/);
  assert.doesNotMatch(native, /desktop:check|desktop:e2e|desktop:native-full/);
});
