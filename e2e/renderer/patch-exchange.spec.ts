import { expect, test, type Page } from '@playwright/test';

async function setup(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('#unstaged-files-list')).toBeVisible();
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
    const source = git.repository();
    const repository = { ...source, status: { ...source.status, entries: [
      { path: 'tracked.txt', indexStatus: ' ', worktreeStatus: 'M', conflicted: false },
      { path: 'staged[1]\tline\nfile.bin', indexStatus: 'A', worktreeStatus: ' ', conflicted: false },
      { path: 'untracked', indexStatus: '?', worktreeStatus: '?', conflicted: false },
    ], entryCount: 3 } };
    git.repositories.update((items: any[]) => items.map(item => item.id === repository.id ? repository : item));
    const request = { file: '/owned/input.patch', target: 'worktree', patch: [1, 2, 3, 4],
      headOid: 'a'.repeat(40), headRef: 'refs/heads/main\n', indexState: [5, 6] };
    const fixture = { repository, calls: [] as any[], selectedFile: '/owned/input.patch' as string | null,
      destination: '/owned/export.patch' as string | null, request,
      refused: false, applyRefused: false, deferred: false, finish: null as (() => void) | null,
      deferOpen: false, finishOpen: null as (() => void) | null,
      deferSave: false, finishSave: null as (() => void) | null };
    const revisit = () => {
      const other = { ...repository, id: 'patch-other', path: '/owned/patch-other' };
      git.repositories.update((items: any[]) => [...items.filter(item => item.id !== other.id), other]);
      git.activateRepository(other.id);
      git.activateRepository(repository.id);
    };
    (window as any).__patch = Object.assign(fixture, { revisit });
    app.commitMessage.set('Keep unrelated draft');
    (window as any).__TAURI_INTERNALS__ = { invoke: (command: string, args: any) => {
      fixture.calls.push({ command, args });
      if (command === 'plugin:dialog|open') {
        if (fixture.deferOpen) return new Promise(resolve => { fixture.finishOpen = () => resolve(fixture.selectedFile); });
        return Promise.resolve(fixture.selectedFile);
      }
      if (command === 'plugin:dialog|save') {
        if (fixture.deferSave) return new Promise(resolve => { fixture.finishSave = () => resolve(fixture.destination); });
        return Promise.resolve(fixture.destination);
      }
      if (command === 'export_diff_patch') return Promise.resolve(1500);
      if (command === 'review_subtree_split') {
        const { repoId: _, ...review } = args;
        return Promise.resolve({ ...review, treeOid: 'b'.repeat(40) });
      }
      if (command === 'split_subtree') return Promise.resolve('c'.repeat(40));
      if (command === 'review_conflict_reuse_change') {
        return Promise.resolve({ enabledBefore: null, autoUpdate: args.change === 'disableAutomaticStaging',
          change: args.change, state: 'reviewed config' });
      }
      if (command === 'apply_conflict_reuse_change') return Promise.resolve(null);
      if (command === 'review_diff_patch') {
        if (fixture.refused) return Promise.reject({ kind: 'patchExchangeRefused',
          message: 'Patch import requires a completely clean index and working tree.',
          hint: 'Preserve local changes and prepare a fresh review.' });
        const review = { request: { ...fixture.request, target: args.target },
          files: [{ path: 'tracked.txt', added: 2, deleted: 1 },
            { path: 'a-very-long-literal-file-name-'.repeat(5) + '.bin', added: null, deleted: null }],
          summary: ' create mode 100644 new-file\n' };
        if (fixture.deferred) return new Promise(resolve => { fixture.finish = () => resolve(review); });
        return Promise.resolve(review);
      }
      if (command === 'import_diff_patch') {
        if (fixture.applyRefused) return Promise.reject({ kind: 'patchExchangeRefused',
          message: 'The patch file, HEAD, branch or index changed after review. No patch was applied.',
          hint: 'Prepare a fresh review; do not repeat blindly.' });
        return Promise.resolve(fixture.repository);
      }
      if (['refresh_repository', 'refresh_repository_metadata', 'refresh_repository_status'].includes(command)) {
        const repo = git.repositories().find((item: any) => item.id === args.repoId);
        if (!repo) return Promise.reject(new Error('Unknown patch fixture repository'));
        return Promise.resolve(command === 'refresh_repository_status' ? repo.status : repo);
      }
      return Promise.reject(new Error(`Unexpected ${command}`));
    } };
  });
  await page.getByRole('button', { name: 'Preferences', exact: true }).click();
  await page.getByRole('dialog', { name: 'Preferences' }).getByRole('tab', { name: /^Git/ }).click();
  const panel = page.locator('gk-patch-exchange-panel');
  await expect(panel).toBeVisible();
  await panel.locator(':scope > details > summary').click();
}

test('subtree extraction retires a review on revisit and dispatches only the newly reviewed directory', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-subtree-split-panel');
  const open = panel.getByText('Extract directory history', { exact: true });
  const prefix = panel.getByLabel('Committed directory (required)');
  const branch = panel.getByLabel('New local branch (required)');
  const prepare = panel.getByRole('button', { name: 'Review directory extraction' });
  const confirm = panel.getByRole('button', { name: 'Create subtree branch' });
  await open.click();
  await prefix.fill('old path');
  await branch.fill('extract/old');
  await prepare.click();
  await expect(panel.getByRole('region', { name: 'Directory extraction review' })).toBeFocused();
  await page.evaluate(() => (window as any).__patch.revisit());
  await expect(confirm).toHaveCount(0);
  const calls = () => page.evaluate(() => (window as any).__patch.calls as { command: string; args: any }[]);
  expect((await calls()).some(call => call.command === 'split_subtree')).toBe(false);
  if (!await prefix.isVisible()) await open.click();
  await prefix.fill('packages/core module');
  await branch.fill('extract/core');
  await prepare.click();
  await confirm.click();
  await expect(panel.getByRole('status')).toContainText('Created extract/core');
  const invocation = (await calls()).find(call => call.command === 'split_subtree')?.args;
  const nativeReview = (await calls()).filter(call => call.command === 'review_subtree_split').at(-1)?.args;
  expect(invocation).toEqual({ repoId: nativeReview.repoId, operationId: expect.any(String), review: {
    headRef: nativeReview.headRef, headOid: nativeReview.headOid, treeOid: 'b'.repeat(40),
    prefix: 'packages/core module', branch: 'extract/core',
  } });
});

test('repository reuse setting requires a fresh review after Escape or a checkout revisit', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-conflict-reuse-preferences');
  const enable = panel.getByRole('button', { name: 'Review enabling reuse' });
  const disable = panel.getByRole('button', { name: 'Review disabling reuse' });
  const review = panel.getByRole('region', { name: 'Review conflict resolution reuse' });
  const applied = () => page.evaluate(() => (window as any).__patch.calls.filter((call: any) =>
    call.command === 'apply_conflict_reuse_change').map((call: any) => call.args));

  await enable.click();
  await expect(review).toBeFocused();
  await expect(review).toContainText('Automatic staging setting: Disabled (unchanged)');
  await page.keyboard.press('Escape');
  await expect(enable).toBeFocused();
  await expect(review).toHaveCount(0);
  await enable.click();
  await expect(review).toBeFocused();
  await page.evaluate(() => (window as any).__patch.revisit());
  await expect(review).toHaveCount(0);
  expect(await applied()).toEqual([]);

  await disable.click();
  await review.getByRole('button', { name: 'Apply local setting' }).click();
  await expect(panel.getByRole('status')).toBeFocused();
  await expect(panel.getByRole('status')).toContainText('Conflict resolution reuse disabled');
  const repoId = await page.evaluate(() => (window as any).__patch.repository.id);
  expect(await applied()).toEqual([{ repoId, review: {
    enabledBefore: null, autoUpdate: false, change: 'disableReuse', state: 'reviewed config',
  } }]);
});

test('turning off automatic staging is a separate reviewed repository setting', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-conflict-reuse-preferences');
  const action = panel.getByRole('button', { name: 'Review turning off automatic staging' });
  const review = panel.getByRole('region', { name: 'Review conflict resolution reuse' });
  const applied = () => page.evaluate(() => (window as any).__patch.calls.filter((call: any) =>
    call.command === 'apply_conflict_reuse_change').map((call: any) => call.args.review));
  await action.click();
  await expect(review).toBeFocused();
  await expect(review).toContainText('Automatic staging: Enabled → Disabled');
  await expect(review).toContainText('Reuse itself stays unchanged');
  await page.keyboard.press('Escape');
  await expect(action).toBeFocused();
  expect(await applied()).toEqual([]);
  await action.click();
  await review.getByRole('button', { name: 'Apply local setting' }).click();
  await expect(panel.getByRole('status')).toContainText('Automatic staging for reused resolutions is off');
  expect(await applied()).toEqual([{
    enabledBefore: null, autoUpdate: true, change: 'disableAutomaticStaging', state: 'reviewed config',
  }]);
});

for (const target of ['worktree', 'index', 'both']) {
  test(`patch ${target} requires a complete review before exact immutable IPC without changing drafts or refs`, async ({ page }) => {
    await setup(page);
    const panel = page.locator('gk-patch-exchange-panel');
    await panel.getByLabel('Apply to', { exact: true }).selectOption(target);
    await panel.getByRole('button', { name: 'Choose and check patch…', exact: true }).click();
    const review = panel.getByRole('region', { name: 'Patch import review', exact: true });
    await expect(review).toBeFocused();
    await expect(review).toContainText('4 bytes');
    await expect(review).toContainText('Binary change');
    await expect(review.getByRole('list', { name: 'Complete patch paths' }).locator('li')).toHaveCount(2);
    expect((await page.evaluate(() => (window as any).__patch.calls))
      .some((call: any) => call.command === 'import_diff_patch')).toBe(false);
    await review.getByRole('button', { name: 'Apply reviewed patch', exact: true }).click();
    await expect(review).toHaveCount(0);
    await expect(panel.getByRole('status')).toContainText('Inspect the changes before committing');
    const fixture = await page.evaluate(() => (window as any).__patch);
    expect(fixture.calls.find((call: any) => call.command === 'review_diff_patch').args)
      .toEqual({ repoId: fixture.repository.id, file: '/owned/input.patch', target });
    expect(fixture.calls.find((call: any) => call.command === 'import_diff_patch').args)
      .toEqual({ repoId: fixture.repository.id, request: { ...fixture.request, target } });
    await page.getByRole('button', { name: 'Close preferences' }).click();
    await expect(page.getByLabel('Commit summary', { exact: true })).toHaveValue('Keep unrelated draft');
  });
}

test('staged literal export excludes untracked files and passes the complete selected path without string splitting', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-patch-exchange-panel');
  await panel.getByLabel('Diff source', { exact: true }).selectOption({ label: 'Staged: index compared with HEAD' });
  await panel.getByLabel('All tracked changes in this scope', { exact: true }).uncheck();
  const selected = panel.getByLabel('Patch export file selection').getByRole('checkbox');
  await expect(selected).toHaveCount(1);
  await expect(panel.getByRole('button', { name: 'Save diff patch…', exact: true })).toBeDisabled();
  await selected.check();
  await panel.getByRole('button', { name: 'Save diff patch…', exact: true }).click();
  await expect(panel.getByRole('status')).toContainText('Saved 1500 bytes');
  const fixture = await page.evaluate(() => (window as any).__patch);
  expect(fixture.calls.find((call: any) => call.command === 'export_diff_patch').args)
    .toEqual({ repoId: fixture.repository.id, staged: true, paths: ['staged[1]\tline\nfile.bin'], destination: '/owned/export.patch' });
  expect(fixture.calls.some((call: any) => call.command === 'import_diff_patch')).toBe(false);
});

test('export blocks empty, conflicted, or incomplete tracked scopes before choosing a destination', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-patch-exchange-panel');
  const save = panel.getByRole('button', { name: 'Save diff patch…', exact: true });
  for (const [reason, flags] of [
    ['There are no tracked changes', { conflicted: 0, entriesTruncated: false }],
    ['Resolve conflicts', { conflicted: 1, entriesTruncated: false }],
    ['current file list is truncated', { conflicted: 0, entriesTruncated: true }],
  ] as const) {
    await page.evaluate(flags => {
      const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
      const source = git.repository();
      git.repositories.update((repos: any[]) => repos.map(repo => repo.id === source.id
        ? { ...source, status: { ...source.status, ...flags, entries: source.status.entries.filter((entry: any) => entry.path === 'untracked') } } : repo));
    }, flags);
    await expect(panel).toContainText(reason);
    await expect(save).toBeDisabled();
  }
  expect(await page.evaluate(() => (window as any).__patch.calls
    .some((call: any) => ['plugin:dialog|save', 'export_diff_patch'].includes(call.command)))).toBe(false);
});

test('a selected patch path that changes while picking the destination is not silently dropped or exported', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-patch-exchange-panel');
  await page.evaluate(() => {
    const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const source = git.repository();
    const entries = [...source.status.entries, { path: 'also-tracked.txt', indexStatus: ' ', worktreeStatus: 'M', conflicted: false }];
    git.repositories.update((repos: any[]) => repos.map(repo => repo.id === source.id
      ? { ...source, status: { ...source.status, entries } } : repo));
    (window as any).__patch.deferSave = true;
  });
  await panel.getByLabel('All tracked changes in this scope', { exact: true }).uncheck();
  const controls = panel.getByRole('group', { name: 'Patch selection controls', exact: true });
  await controls.getByRole('button', { name: 'Select listed files', exact: true }).click();
  await expect(controls).toContainText('2 of 2 listed files selected');
  const save = panel.getByRole('button', { name: 'Save diff patch…', exact: true });
  await save.click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__patch.finishSave)).toBe('function');
  await page.evaluate(() => {
    const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const source = git.repository();
    git.repositories.update((repos: any[]) => repos.map(repo => repo.id === source.id
      ? { ...source, status: { ...source.status, entries: source.status.entries.filter((entry: any) => entry.path !== 'tracked.txt') } } : repo));
    (window as any).__patch.finishSave();
    (window as any).__patch.deferSave = false;
  });
  await expect(panel.getByRole('alert')).toContainText('No patch was exported');
  await expect(panel.getByRole('list', { name: 'Unavailable selected paths' })).toHaveText('tracked.txt');
  await expect(save).toBeDisabled();
  expect(await page.evaluate(() => (window as any).__patch.calls.filter((call: any) => call.command === 'export_diff_patch'))).toEqual([]);
  await panel.getByRole('button', { name: 'Remove unavailable paths', exact: true }).click();
  await expect(controls).toContainText('1 of 1 listed files selected');
  await save.click();
  await expect(panel.getByRole('status')).toContainText('Saved 1500 bytes');
  const exports = await page.evaluate(() => (window as any).__patch.calls.filter((call: any) => call.command === 'export_diff_patch'));
  expect(exports).toEqual([{ command: 'export_diff_patch', args: {
    repoId: expect.any(String), staged: false, paths: ['also-tracked.txt'], destination: '/owned/export.patch',
  } }]);
});

test('native file chooser cancellations perform no Git calls and target changes invalidate a previously checked review', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-patch-exchange-panel');
  await page.evaluate(() => { (window as any).__patch.selectedFile = null; (window as any).__patch.destination = null; });
  await panel.getByRole('button', { name: 'Choose and check patch…', exact: true }).click();
  await expect(panel.getByRole('status')).toContainText('selection cancelled');
  await panel.getByRole('button', { name: 'Save diff patch…', exact: true }).click();
  await expect(panel.getByRole('status')).toContainText('Export cancelled');
  expect((await page.evaluate(() => (window as any).__patch.calls))
    .some((call: any) => ['review_diff_patch', 'export_diff_patch', 'import_diff_patch'].includes(call.command))).toBe(false);
  await page.evaluate(() => { (window as any).__patch.selectedFile = '/owned/input.patch'; });
  await panel.getByRole('button', { name: 'Choose and check patch…', exact: true }).click();
  await expect(panel.getByRole('region', { name: 'Patch import review' })).toBeVisible();
  await panel.getByLabel('Apply to', { exact: true }).selectOption('both');
  await expect(panel.getByRole('region', { name: 'Patch import review' })).toHaveCount(0);
});

test('returning to the same checkout does not authorize a destination from its former visit', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-patch-exchange-panel');
  await page.evaluate(() => { (window as any).__patch.deferSave = true; });
  await panel.getByRole('button', { name: 'Save diff patch…', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__patch.finishSave)).toBe('function');
  const visits = await page.evaluate(() => {
    const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const source = git.repository();
    const before = git.activeRepositoryReadScope();
    git.repositories.update((items: any[]) => [...items, { ...source, id: 'patch-export-other', path: '/owned/patch-export-other' }]);
    // Resolve in the same tick as the tab changes, including a return to the original ID.
    git.activateRepository('patch-export-other');
    git.activateRepository(source.id);
    (window as any).__patch.finishSave();
    return { before, after: git.activeRepositoryReadScope(), active: git.activeRepositoryId(), original: source.id };
  });
  expect(visits.active).toBe(visits.original);
  expect(visits.before).not.toBe(visits.after);
  await expect.poll(() => page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).git.busy())).toBe(false);
  expect(await page.evaluate(() => (window as any).__patch.calls.filter((call: any) => call.command === 'export_diff_patch'))).toEqual([]);
});

test('dismissing Preferences while a native save is cancelled records cancellation instead of a Git error', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-patch-exchange-panel');
  await page.evaluate(() => {
    const fixture = (window as any).__patch;
    fixture.deferSave = true;
    fixture.destination = null;
  });
  await panel.getByRole('button', { name: 'Save diff patch…', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__patch.finishSave)).toBe('function');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await page.evaluate(() => (window as any).__patch.finishSave());
  await expect(page.locator('[data-git-operation-status]')).toContainText('Patch export cancelled');
  await expect(page.locator('.error-toast')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__patch.calls.filter((call: any) => call.command === 'export_diff_patch'))).toEqual([]);
});

test('preflight and stale-apply failures are focused, explicit and require a fresh check rather than replaying twice', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-patch-exchange-panel');
  await page.evaluate(() => { (window as any).__patch.refused = true; });
  await panel.getByRole('button', { name: 'Choose and check patch…', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('completely clean');
  await expect(panel.getByRole('alert')).toBeFocused();
  await page.evaluate(() => { (window as any).__patch.refused = false; (window as any).__patch.applyRefused = true; });
  await panel.getByRole('button', { name: 'Choose and check patch…', exact: true }).click();
  await panel.getByRole('button', { name: 'Apply reviewed patch', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('changed after review');
  await expect(panel.getByRole('alert')).toBeFocused();
  await expect(panel.getByRole('button', { name: 'Apply reviewed patch', exact: true })).toHaveCount(0);
  expect((await page.evaluate(() => (window as any).__patch.calls))
    .filter((call: any) => call.command === 'import_diff_patch')).toHaveLength(1);
});

for (const phase of ['picker', 'review'] as const) {
  test(`same-turn checkout revisit retires a pending patch ${phase}`, async ({ page }) => {
    await setup(page);
    const panel = page.locator('gk-patch-exchange-panel');
    const choose = panel.getByRole('button', { name: 'Choose and check patch…' });
    await page.evaluate(phase => {
      (window as any).__patch[phase === 'picker' ? 'deferOpen' : 'deferred'] = true;
    }, phase);
    await choose.click();
    const finish = phase === 'picker' ? 'finishOpen' : 'finish';
    await expect.poll(() => page.evaluate(key => typeof (window as any).__patch[key], finish)).toBe('function');
    await page.evaluate(key => {
      const fixture = (window as any).__patch;
      fixture.revisit();
      fixture[key]();
    }, finish);
    await expect(choose).toBeEnabled();
    const commands = await page.evaluate(() => (window as any).__patch.calls.map((call: any) => call.command));
    expect(commands.filter((name: string) => name === 'review_diff_patch')).toHaveLength(phase === 'picker' ? 0 : 1);
    await expect(panel.getByRole('region', { name: 'Patch import review' })).toHaveCount(0);
    expect(commands).not.toContain('import_diff_patch');
  });
}

test('same-turn checkout revisit retires Apply; only a fresh review can import', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-patch-exchange-panel');
  const choose = panel.getByRole('button', { name: 'Choose and check patch…' });
  const apply = panel.getByRole('button', { name: 'Apply reviewed patch' });
  await choose.click();
  await apply.evaluate((button: HTMLButtonElement) => {
    const fixture = (window as any).__patch;
    fixture.retired = button;
    fixture.revisit();
    button.click();
  });
  const imports = () => page.evaluate(() => (window as any).__patch.calls.filter((call: any) => call.command === 'import_diff_patch'));
  expect(await imports()).toEqual([]);
  await expect(apply).toHaveCount(0);
  await choose.click();
  await expect(apply).toBeEnabled();
  await page.evaluate(() => (window as any).__patch.retired.click());
  expect(await imports()).toEqual([]);
  // Re-check identical bytes on the same visit. The mounted Apply control must still be a new one.
  await apply.evaluate(button => { (window as any).__patch.previous = button; });
  await choose.click();
  await expect(apply).toBeEnabled();
  await page.evaluate(() => (window as any).__patch.previous.click());
  expect(await imports()).toEqual([]);
  await apply.click();
  await expect(panel.getByRole('status')).toContainText('Patch applied');
  const payload = await page.evaluate(() => {
    const { repository, request } = (window as any).__patch;
    return { repoId: repository.id, request };
  });
  expect(await imports()).toEqual([{ command: 'import_diff_patch', args: payload }]);
});

test('Apply waiting for history cannot dispatch after its checkout visit retires', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-patch-exchange-panel');
  const choose = panel.getByRole('button', { name: 'Choose and check patch…' });
  await choose.click();
  await panel.getByRole('button', { name: 'Apply reviewed patch' }).evaluate((button: HTMLButtonElement) => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    let release!: () => void;
    const loading = new Promise<void>(resolve => { release = resolve; });
    git.historyLoadsInFlight.set(loading, git.activeRepositoryId());
    button.click();
    (window as any).__patch.revisit();
    git.historyLoadsInFlight.delete(loading);
    release();
  });
  await expect(choose).toBeEnabled();
  await expect(panel.getByRole('region', { name: 'Patch import review' })).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__patch.calls.filter((call: any) => call.command === 'import_diff_patch'))).toEqual([]);
});

test('late checked patch never returns after switching away and back to the original repository', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-patch-exchange-panel');
  await page.evaluate(() => { (window as any).__patch.deferred = true; });
  await panel.getByRole('button', { name: 'Choose and check patch…', exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!(window as any).__patch.finish)).toBe(true);
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    const source = (window as any).__patch.repository;
    git.repositories.update((items: any[]) => [...items, { ...source, id: 'patch-other', path: '/owned/patch-other' }]);
    git.activeRepositoryId.set('patch-other');
  });
  await expect.poll(() => page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).git.activeRepositoryId())).toBe('patch-other');
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.activeRepositoryId.set((window as any).__patch.repository.id);
  });
  await expect.poll(() => page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).git.activeRepositoryId()))
    .toBe(await page.evaluate(() => (window as any).__patch.repository.id));
  await page.evaluate(() => { (window as any).__patch.finish(); });
  await expect.poll(() => page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).git.busy())).toBe(false);
  await expect(panel.getByRole('region', { name: 'Patch import review' })).toHaveCount(0);
});

test('compact reduced-motion review remains bounded and help/cancel retain keyboard focus without applying', async ({ page }) => {
  await setup(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 550, height: 700 });
  const panel = page.locator('gk-patch-exchange-panel');
  await panel.getByRole('button', { name: 'Choose and check patch…', exact: true }).click();
  const help = panel.getByRole('button', { name: 'Learn about diff patches and apply…', exact: true });
  await help.click();
  await expect(page.getByRole('dialog', { name: 'Git command reference' })).toContainText('Index-only application');
  await page.keyboard.press('Escape');
  await expect(help).toBeFocused();
  const apply = panel.getByRole('button', { name: 'Apply reviewed patch', exact: true });
  await apply.scrollIntoViewIfNeeded();
  const bounds = await apply.boundingBox();
  expect(bounds!.height).toBeGreaterThanOrEqual(24);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(550);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(700);
  await panel.getByRole('button', { name: 'Cancel patch review', exact: true }).click();
  await expect(panel.getByLabel('Apply to', { exact: true })).toBeFocused();
  await expect(panel.getByRole('region', { name: 'Patch import review' })).toHaveCount(0);
  expect((await page.evaluate(() => (window as any).__patch.calls))
    .some((call: any) => call.command === 'import_diff_patch')).toBe(false);
});

test('loaded patch review is discarded when the active repository changes without importing elsewhere', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-patch-exchange-panel');
  await panel.getByRole('button', { name: 'Choose and check patch…', exact: true }).click();
  await expect(panel.getByRole('region', { name: 'Patch import review' })).toBeVisible();
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    const source = (window as any).__patch.repository;
    git.repositories.update((items: any[]) => [...items, { ...source, id: 'loaded-other', path: '/owned/loaded-other' }]);
    git.activeRepositoryId.set('loaded-other');
  });
  await expect(panel.getByRole('region', { name: 'Patch import review' })).toHaveCount(0);
  expect((await page.evaluate(() => (window as any).__patch.calls))
    .some((call: any) => call.command === 'import_diff_patch')).toBe(false);
});

for (const action of ['cancel', 'failure'] as const) {
  test(`deferred patch tools ${action} leaves preferences escapable and never runs patch commands`, async ({ page }) => {
    let release: (() => void) | null = null;
    let patchFetched = false;
    await page.route('**/chunk-*.js', async route => {
      const response = await route.fetch();
      const text = await response.text();
      if (!text.includes('review_diff_patch') || !text.includes('Choose and check patch')) {
        await route.fulfill({ response, body: text });
        return;
      }
      patchFetched = true;
      if (action === 'failure') await route.abort();
      else {
        await new Promise<void>(resolve => { release = resolve; });
        await route.fulfill({ response, body: text });
      }
    });
    await page.goto('/');
    await expect(page.locator('#unstaged-files-list')).toBeVisible();
    expect(patchFetched).toBe(false);
    await page.evaluate(() => {
      (window as any).__patchCommands = [];
      const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
      (window as any).__TAURI_INTERNALS__ = { invoke: (command: string, args: any) => {
        (window as any).__patchCommands.push(command);
        const repo = git.repositories().find((item: any) => item.id === args?.repoId);
        if (command === 'refresh_repository_status') return Promise.resolve(repo?.status);
        if (command === 'refresh_repository_metadata') return Promise.resolve(repo);
        return Promise.reject(new Error(`Unexpected command ${command}`));
      } };
    });
    await page.getByRole('button', { name: 'Preferences', exact: true }).click();
    const preferences = page.getByRole('dialog', { name: 'Preferences' });
    await preferences.getByRole('tab', { name: /^Git/ }).click();
    if (action === 'failure') await expect(preferences.getByRole('alert')).toContainText('Repository tools unavailable');
    else {
      await expect(preferences.getByRole('status').filter({ hasText: 'Loading repository tools' })).toBeVisible();
      await expect.poll(() => !!release).toBe(true);
    }
    await page.getByRole('button', { name: 'Close preferences', exact: true }).click();
    if (release) (release as () => void)();
    await expect(preferences).toHaveCount(0);
    await expect(page.locator('gk-patch-exchange-panel')).toHaveCount(0);
    expect((await page.evaluate(() => (window as any).__patchCommands))
      .some((command: string) => ['review_diff_patch', 'export_diff_patch', 'import_diff_patch'].includes(command))).toBe(false);
  });
}
