import { expect, test, type Page } from '@playwright/test';

async function prepare(page: Page, untrackedPath?: string, trackedPath = 'file.txt'): Promise<void> {
  await page.goto('/');
  await expect(page.locator('.commit-row').first()).toBeVisible();
  await page.evaluate(async ({ untrackedPath, trackedPath }) => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    const original = git.repository();
    const status = untrackedPath
      ? { ...original.status, staged: 0, unstaged: 0, untracked: 1, conflicted: 0, entryCount: 1,
          entries: [{ path: untrackedPath, indexStatus: '?', worktreeStatus: '?', conflicted: false }] }
      : { ...original.status, staged: 0, unstaged: 2, untracked: 0, conflicted: 0, entryCount: 2,
          entries: [trackedPath, 'new.txt'].map(path => ({ path, indexStatus: ' ', worktreeStatus: 'M', conflicted: false })) };
    const repository = { ...original, status };
    git.repositories.set([repository, { ...repository, id: 'other-diff', path: '/fixture/other-diff' }]);
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test', stashHunkAvailable: true }));
    const patch = `diff --git a/${trackedPath} b/${trackedPath}\n--- a/${trackedPath}\n+++ b/${trackedPath}\n@@ -1,2 +1,2 @@\n-old\n+new\n keep\n`;
    const state: any = { app, git, repository, patch, calls: [], outcome: 'success' };
    (window as any).__diffAction = state;
    (window as any).__TAURI_INTERNALS__ = { invoke: (command: string, args: any) => {
      state.calls.push({ command, args });
      if (command === 'preview_discard') return Promise.resolve({
        token: 'owned-review', paths: args.paths, skippedPaths: [], blockedPaths: [], untracked: 0,
      });
      if (command === 'inspect_working_tree_file') return Promise.resolve({ path: args.path, staged: args.staged,
        patch: (args.staged ? state.stagedPatch : null) ?? state.patches?.[args.path] ?? state.patch, truncated: false });
      if (command === 'stash_hunks' && state.stashBatchError) return Promise.reject(state.stashBatchError);
      if (command === 'apply_working_tree_hunk' || command === 'apply_working_tree_lines') return new Promise((resolve, reject) => {
        state.finish = () => state.outcome === 'dismissed-error' || (state.rejectStale && args.expectedPatch !== state.patch)
          ? reject({ kind: 'staleDiff', message: 'Reviewed patch changed; nothing applied' }) : resolve(status);
      });
      if (command === 'ignore_path' && state.outcome === 'ignore-precedence') return Promise.reject({
        kind: 'ignoreRuleIneffective',
        message: 'The rule was added to the root .gitignore, but Git does not ignore the selected file.',
        hint: 'The index was not changed. Review higher-priority ignore rules and refresh before retrying.',
      });
      if (command === 'ignore_path' && 'ignoreFailure' in state) {
        if (state.deferIgnore) return new Promise((_, reject) => {
          state.finishIgnore = () => reject(state.ignoreFailure);
        });
        return Promise.reject(state.ignoreFailure);
      }
      if (command === 'ignore_path' && state.deferIgnoreSuccess) return new Promise(resolve => {
        state.finishIgnore = () => resolve(repository);
      });
      if (command === 'ignore_path' && state.ignoreSnapshot) return Promise.resolve(state.ignoreSnapshot);
      if (command === 'refresh_repository' && state.refreshFailure) {
        if (state.deferRefresh) return new Promise((_, reject) => {
          state.finishRefresh = () => reject(state.refreshFailure);
        });
        return Promise.reject(state.refreshFailure);
      }
      if (command === 'refresh_repository_status') {
        if (state.outcome === 'dismissed-error') git.dismissError();
        if (state.statusRefreshFailure) return Promise.reject(state.statusRefreshFailure);
        return Promise.resolve(state.repository.status);
      }
      if (command === 'open_repository_in_file_manager') return Promise.reject({ message: 'Unrelated folder error' });
      return Promise.resolve(state.repository);
    } };
    app.selectWip();
    if (!untrackedPath) {
      await app.inspectWorkingTreeFile(trackedPath, false);
      app.toggleDiffLineSelection({ hunkIndex: 0, changeIndices: [0] });
    }
  }, { untrackedPath, trackedPath });
}

test('split review shows and stages only the selected lines after wrap and tab-width changes', async ({ page }) => {
  await prepare(page);
  const expected = await page.evaluate(async () => {
    const state = (window as any).__diffAction;
    state.patch = 'diff --git a/file.txt b/file.txt\n--- a/file.txt\n+++ b/file.txt\n'
      + '@@ -1,5 +1,5 @@\n-old first\n+new first\n keep\n-old neighbor\n+new neighbor\n keep\n-\tlast\n+  last\n';
    await state.app.inspectWorkingTreeFile('file.txt', false);
    state.app.selectedDiffLineGroups.set([]);
    return { repoId: state.repository.id, path: 'file.txt', staged: false, hunkIndex: 0,
      lineIndices: [0, 1, 4, 5], action: 'stage', expectedPatch: state.patch };
  });
  await page.locator('[data-diff-mode="inline"]').click();
  await page.getByRole('button', { name: 'Select added line 1', exact: true }).click();
  await page.getByRole('button', { name: 'Select added line 5', exact: true }).click();
  await page.locator('.diff-wrap-toggle:visible, .diff-footer-wrap-toggle:visible').click();
  await page.getByRole('button', { name: 'Preferences', exact: true }).click();
  await page.getByRole('tab', { name: /Diff Viewer/ }).click();
  await page.getByLabel('Diff viewer tab width').selectOption({ label: '8 spaces' });
  await page.getByRole('button', { name: 'Close preferences' }).click();
  await page.getByRole('button', { name: 'Split', exact: true }).click();
  const split = page.getByRole('region', { name: 'Before and after source lines', exact: true });
  await expect(split).toHaveCSS('tab-size', '8');
  await expect(split.locator('[data-side="Before"].line-selected')).toHaveCount(2);
  await expect(split.locator('[data-side="After"].line-selected')).toHaveCount(2);
  for (const line of [1, 5]) {
    await expect(split.locator(`[data-diff-old-line="${line}"]`)).toHaveClass(/line-selected/);
    await expect(split.locator(`[data-diff-new-line="${line}"]`)).toHaveClass(/line-selected/);
  }
  await expect(split.locator('[data-diff-new-line="3"]')).not.toHaveClass(/line-selected/);
  await page.getByRole('group', { name: 'Selected line actions' }).getByRole('button', { name: 'Stage', exact: true }).click();
  expect(await page.evaluate(() => (window as any).__diffAction.calls
    .filter((call: any) => call.command === 'apply_working_tree_lines').map((call: any) => call.args))).toEqual([expected]);
});

test('stash hunk keeps its captured patch and checkout and supports keyboard cancellation', async ({ page }) => {
  await prepare(page);
  await page.locator('[data-diff-mode="hunk"]').click();
  const action = page.getByRole('button', { name: 'Stash Hunk 1', exact: true });
  const dialog = page.getByRole('alertdialog', { name: 'file.txt' });
  const state = () => page.evaluate(() => {
    const { repository, patch, calls } = (window as any).__diffAction;
    return {
      expected: { repoId: repository.id, path: 'file.txt', hunkIndex: 0, expectedPatch: patch,
        expectedHeadOid: repository.headOid, expectedBranch: repository.status.branch },
      calls: calls.filter((call: any) => call.command === 'stash_hunk').map((call: any) => call.args),
    };
  });
  await action.focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(action).toBeFocused();
  expect((await state()).calls).toEqual([]);

  await action.click();
  await expect(dialog).toContainText('Save hunk 1 to Stashes before removing it');
  await dialog.getByRole('button', { name: 'Save to Stashes' }).click();
  await expect.poll(async () => (await state()).calls.length).toBe(1);
  const { calls, expected } = await state();
  expect(calls).toEqual([expected]);
});

async function queueTwoFiles(page: Page): Promise<void> {
  await prepare(page);
  await page.evaluate(() => {
    const state = (window as any).__diffAction;
    state.patches = { 'file.txt': state.patch, 'new.txt': state.patch.replaceAll('file.txt', 'new.txt') };
  });
  await page.locator('[data-diff-mode="hunk"]').click();
  const choice = page.getByRole('button', { name: 'Include hunk 1 in stash selection' });
  await choice.click();
  await expect(choice).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Next changed file' }).click();
  await expect(page.getByRole('button', { name: 'Copy path for new.txt' })).toBeVisible();
  await expect(choice).toHaveAttribute('aria-pressed', 'false');
  await choice.click();
  await expect(choice).toHaveAttribute('aria-pressed', 'true');
}

test('reviews queued hunks across files and dispatches one exact stash request', async ({ page }) => {
  await queueTwoFiles(page);
  const review = page.getByRole('button', { name: 'Review 2 stash hunks' });
  const dialog = page.getByRole('alertdialog', { name: 'Stash selected hunks' });
  await review.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(dialog).toContainText('file.txt: Hunks 1');
  await expect(dialog).toContainText('new.txt: Hunks 1');
  await page.keyboard.press('Escape');
  await expect(review).toBeFocused();
  await review.click();
  await dialog.getByRole('button', { name: 'Save to Stashes' }).click();
  await expect(review).toHaveCount(0);
  const result = await page.evaluate(() => {
    const { repository, patches, calls } = (window as any).__diffAction;
    return {
      pushes: calls.filter((call: any) => call.command === 'stash_hunks').map((call: any) => call.args),
      expected: { repoId: repository.id, expectedHeadOid: repository.headOid, expectedBranch: repository.status.branch,
        selections: Object.keys(patches).map(path => ({ path, hunkIndices: [0], expectedPatch: patches[path] })) },
    };
  });
  expect(result.pushes).toEqual([result.expected]);
});

test('rejects a stale batch without retrying and does not carry the queue into another checkout', async ({ page }) => {
  await queueTwoFiles(page);
  await page.getByRole('button', { name: 'Review 2 stash hunks' }).click();
  await page.evaluate(() => {
    const state = (window as any).__diffAction;
    state.stashBatchError = { kind: 'staleDiffSelection', message: 'A reviewed file changed.' };
  });
  await page.getByRole('alertdialog', { name: 'Stash selected hunks' }).getByRole('button', { name: 'Save to Stashes' }).click();
  await expect(page.locator('.error-toast')).toContainText('A reviewed file changed.');
  expect(await page.evaluate(() => (window as any).__diffAction.calls.filter(
    (call: any) => call.command === 'stash_hunks' || call.command === 'stash_hunk').length)).toBe(1);
  await page.evaluate(() => (window as any).__diffAction.git.activateRepository('other-diff'));
  await expect(page.getByRole('button', { name: 'Review 2 stash hunks' })).toHaveCount(0);
});

for (const uncertain of [false, true]) {
  test(`reviews staged and unstaged hunks for the same file${uncertain ? ' and retires an uncertain write' : ''}`, async ({ page }) => {
    await prepare(page);
    await page.evaluate(() => {
      const state = (window as any).__diffAction;
      state.stagedPatch = state.patch.replace('@@ -1,2 +1,2 @@', '@@ -30,2 +30,2 @@').replace('+new', '+staged review');
      state.repository = { ...state.repository, status: {
        ...state.repository.status, staged: 1, unstaged: 1, entryCount: 1,
        entries: [{ path: 'file.txt', indexStatus: 'M', worktreeStatus: 'M', conflicted: false }],
      } };
      state.git.repositories.update((items: any[]) => items.map(item =>
        item.id === state.repository.id ? state.repository : item));
    });
    await page.locator('[data-diff-mode="hunk"]').click();
    const choice = page.getByRole('button', { name: 'Include hunk 1 in stash selection' });
    await choice.click();
    await expect(choice).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Next changed file' }).click();
    await expect(page.locator('.focus-diff-code').filter({ hasText: 'staged review' })).toBeVisible();
    await expect(choice).toHaveAttribute('aria-pressed', 'false');
    await choice.click();
    const review = page.getByRole('button', { name: 'Review 2 stash hunks' });
    await review.click();
    const dialog = page.getByRole('alertdialog', { name: 'Stash selected hunks' });
    await expect(dialog.getByRole('listitem')).toHaveText(['file.txt: Hunks 1 (unstaged)', 'file.txt: Hunks 1 (staged)']);
    if (uncertain) await page.evaluate(() => {
      (window as any).__diffAction.stashBatchError = { kind: 'stashHunkSavedWithWarning', message: 'Stash saved; cleanup unconfirmed.' };
    });
    await dialog.getByRole('button', { name: 'Save to Stashes' }).click();
    await expect(review).toHaveCount(0);
    if (uncertain) await expect(page.locator('.error-toast')).toContainText('Stash saved; cleanup unconfirmed.');
    const { pushes, expected } = await page.evaluate(() => {
      const { repository, patch, stagedPatch, calls } = (window as any).__diffAction;
      return { pushes: calls.filter((call: any) => call.command === 'stash_hunks').map((call: any) => call.args),
        expected: { repoId: repository.id, expectedHeadOid: repository.headOid, expectedBranch: repository.status.branch,
          selections: [{ path: 'file.txt', staged: false, hunkIndices: [0], expectedPatch: patch },
            { path: 'file.txt', staged: true, hunkIndices: [0], expectedPatch: stagedPatch }] } };
    });
    expect(pushes).toEqual([expected]);
  });
}

test('stash hunk review cannot follow a branch change at the same commit', async ({ page }) => {
  await prepare(page);
  await page.locator('[data-diff-mode="hunk"]').click();
  await page.getByRole('button', { name: 'Stash Hunk 1', exact: true }).click();
  const result = await page.evaluate(async () => {
    const { app, git, calls } = (window as any).__diffAction;
    const review = app.pendingFileAction();
    const repo = git.repository();
    git.repositories.update((repos: any[]) => repos.map(entry => entry.id === repo.id
      ? { ...entry, status: { ...entry.status, branch: 'another-branch-at-the-same-tip' } }
      : entry));
    await app.confirmFileAction(review);
    return calls.some((call: any) => call.command === 'stash_hunk');
  });
  expect(result).toBe(false);
  await expect(page.getByRole('alertdialog', { name: 'file.txt' })).toBeHidden();
});

test('a nested hunk review dispatches its literal path and patch', async ({ page }) => {
  const path = 'packages/core/file.txt';
  await prepare(page, undefined, path);
  await page.locator('[data-diff-mode="hunk"]').click();
  await page.getByRole('button', { name: 'Stash Hunk 1', exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: path });
  await expect(dialog).toContainText('Save hunk 1 to Stashes before removing it');
  await dialog.getByRole('button', { name: 'Save to Stashes' }).click();
  const dispatched = () => page.evaluate(() => (window as any).__diffAction.calls
    .filter((call: any) => call.command === 'stash_hunk').map((call: any) => call.args));
  await expect.poll(dispatched).toEqual([expect.objectContaining({ path, hunkIndex: 0,
    expectedPatch: expect.stringContaining(`+++ b/${path}\n`),
  })]);
});

for (const action of ['discard', 'ignore', 'restore-commit']) {
  test(`file confirmation ${action} stays bound to its original repository`, async ({ page }) => {
    await prepare(page);
    await page.evaluate(async action => {
      const state = (window as any).__diffAction;
      const { app } = state;
      if (action === 'restore-commit') {
        app.actionOverlays.open({ kind: 'commitFile', value: { file: { path: 'file.txt' }, oid: state.repository.headOid } });
        app.requestRestoreCommitFile();
      } else {
        app.actionOverlays.open({ kind: 'file', value: { path: 'file.txt', staged: false, untracked: false } });
        if (action === 'discard') app.requestDiscardFile();
        else await app.requestIgnoreFile('file');
      }
    }, action);
    await expect.poll(() => page.evaluate(() => !!(window as any).__diffAction.app.pendingFileAction())).toBe(true);
    const result = await page.evaluate(async () => {
      const state = (window as any).__diffAction;
      const { app, git } = state;
      const repositoryId = app.pendingFileAction().repositoryId;
      git.activateRepository('other-diff');
      const count = state.calls.length;
      await app.confirmFileAction();
      return { repositoryId, expected: state.repository.id, calls: state.calls.slice(count), error: git.error() };
    });
    expect(result.repositoryId).toBe(result.expected);
    expect(result.calls).toEqual(action === 'discard'
      ? [{ command: 'release_discard_preview', args: { repoId: result.expected, token: 'owned-review' } }]
      : []);
    expect(result.error).toContain('active repository changed');
  });
}

test('ignore reports an ineffective rule without claiming the file was untracked', async ({ page }) => {
  await prepare(page);
  await page.evaluate(async () => {
    const state = (window as any).__diffAction;
    state.outcome = 'ignore-precedence';
    state.app.actionOverlays.open({ kind: 'file', value: { path: 'file.txt', staged: false, untracked: false } });
    await state.app.requestIgnoreFile('extension');
  });
  const dialog = page.getByRole('alertdialog', { name: 'file.txt' });
  await dialog.getByRole('button', { name: 'Ignore and stop tracking' }).click();
  const error = page.getByRole('alert');
  await expect(error).toContainText('The rule was added to the root .gitignore');
  await expect(error).toContainText('The index was not changed');
  expect(await page.evaluate(() => {
    const state = (window as any).__diffAction;
    return {
      calls: state.calls.filter((call: any) => call.command === 'ignore_path'),
      refreshed: state.calls.some((call: any) => call.command === 'refresh_repository'),
      activity: state.git.activity(),
    };
  })).toEqual({
    calls: [expect.objectContaining({ args: expect.objectContaining({ path: 'file.txt', patternKind: 'extension', stopTracking: true }) })],
    refreshed: true,
    activity: 'Operation failed',
  });
});

test('ignoring an untracked file still succeeds without a confirmation', async ({ page }) => {
  await prepare(page);
  const result = await page.evaluate(async () => {
    const state = (window as any).__diffAction;
    state.app.actionOverlays.open({ kind: 'file', value: { path: 'file.txt', staged: false, untracked: true } });
    await state.app.requestIgnoreFile('file');
    return {
      calls: state.calls.filter((call: any) => call.command === 'ignore_path'),
      error: state.git.error(),
      activity: state.git.activity(),
      dialog: state.app.pendingFileAction(),
    };
  });
  expect(result.calls).toEqual([expect.objectContaining({ args: expect.objectContaining({
    path: 'file.txt', patternKind: 'file', stopTracking: false,
  }) })]);
  expect(result.error).toBeNull();
  expect(result.activity).toBe('Ignore rule added');
  expect(result.dialog).toBeNull();
});

test('ignore options use Git path separators for literal backslashes and extensions', async ({ page }) => {
  await prepare(page);
  for (const { path, extension, directory } of [
    { path: 'report.part\\suffix', extension: true, directory: false },
    { path: 'folder\\name', extension: false, directory: false },
    { path: 'folder\\name/report.part\\suffix', extension: true, directory: true },
    { path: 'nested/Makefile', extension: false, directory: true },
    { path: 'nested/.env', extension: false, directory: true },
    { path: 'nested/.env.local', extension: true, directory: true },
    { path: 'report.', extension: false, directory: false },
  ]) {
    await page.evaluate(path => {
      (window as any).__diffAction.app.actionOverlays.open({ kind: 'file', value: {
        path, x: 20, y: 20, content: null, staged: false, untracked: true, conflicted: false,
      } });
    }, path);
    const menu = page.locator('.file-context-menu');
    await expect(menu.locator('.context-heading')).toContainText(path);
    const extensionAction = menu.getByRole('menuitem', { name: 'Ignore all with this extension…', exact: true });
    const directoryAction = menu.getByRole('menuitem', { name: 'Ignore directory…', exact: true });
    if (extension) await expect(extensionAction, path).toBeEnabled();
    else await expect(extensionAction, path).toBeDisabled();
    if (directory) await expect(directoryAction, path).toBeEnabled();
    else await expect(directoryAction, path).toBeDisabled();
  }
});

for (const { patternKind, path, menuName, scope } of [
  { patternKind: 'extension', path: 'report.part\\suffix', menuName: 'Ignore all with this extension',
    scope: 'untracked files and directories with this extension throughout the repository' },
  { patternKind: 'directory', path: 'nested/report.txt', menuName: 'Ignore directory',
    scope: 'untracked files in this directory and its subdirectories' },
]) {
  test(`untracked ${patternKind} ignore shows its scope and does not change the index`, async ({ page }) => {
    await prepare(page, path);

    const row = page.getByRole('button', { name: `View changes in ${path}`, exact: true });
    const menu = page.locator('.file-context-menu');
    const action = menu.getByRole('menuitem', { name: `${menuName}…`, exact: true });
    const dialog = page.getByRole('alertdialog', { name: path });
    const calls = () => page.evaluate(() => (window as any).__diffAction.calls
      .filter((call: any) => call.command === 'ignore_path')
      .map((call: any) => call.args));

    await row.click({ button: 'right' });
    if (patternKind === 'extension') {
      await expect(menu.getByRole('menuitem', { name: 'Ignore directory…', exact: true })).toBeDisabled();
    }
    await action.click();
    await expect(dialog).toContainText(scope);
    await expect(dialog).toContainText('No files are deleted or staged.');
    expect(await calls()).toEqual([]);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(await calls()).toEqual([]);

    await row.click({ button: 'right' });
    await action.click();
    await dialog.getByRole('button', { name: 'Add ignore rule', exact: true }).click();
    expect(await calls()).toEqual([expect.objectContaining({ path, patternKind, stopTracking: false })]);
  });
}

for (const { pattern, menuName, scope } of [
  { pattern: 'file', menuName: 'Ignore file and stop tracking…', scope: null },
  { pattern: 'extension', menuName: 'Ignore all with this extension and stop tracking…',
    scope: 'other untracked files and directories with this extension throughout the repository' },
  { pattern: 'directory', menuName: 'Ignore directory and stop tracking…',
    scope: 'other untracked files in this directory and its subdirectories' },
]) {
  test(`ignore ${pattern} confirmation explains its scope and untracks only the selected file`, async ({ page }) => {
    await prepare(page);
    await page.evaluate(() => {
      (window as any).__diffAction.app.actionOverlays.open({ kind: 'file', value: {
        path: 'nested/file.txt', x: 20, y: 20, content: null, staged: false, untracked: false, conflicted: false,
      } });
    });
    await page.locator('.file-context-menu').getByRole('menuitem', { name: menuName, exact: true }).click();
    const dialog = page.getByRole('alertdialog', { name: 'nested/file.txt' });
    await expect(dialog).toContainText('stages removal of this file from Git’s index');
    await expect(dialog).toContainText('The file stays on disk');
    if (scope) {
      await expect(dialog).toContainText(scope);
      await expect(dialog).toContainText('Other tracked files stay tracked');
    } else {
      await expect(dialog).not.toContainText('Other tracked files stay tracked');
    }
    await dialog.getByRole('button', { name: 'Ignore and stop tracking', exact: true }).click();
    expect(await page.evaluate(() => (window as any).__diffAction.calls
      .filter((call: any) => call.command === 'ignore_path')
      .map((call: any) => call.args))).toEqual([
      expect.objectContaining({ path: 'nested/file.txt', patternKind: pattern, stopTracking: true }),
    ]);
  });
}

test('ignore warns about an interrupted response even when refresh also fails', async ({ page }) => {
  await prepare(page);
  await page.evaluate(async () => {
    const state = (window as any).__diffAction;
    state.ignoreFailure = { message: 'Desktop connection interrupted.' };
    state.refreshFailure = { message: 'Snapshot unavailable.' };
    state.statusRefreshFailure = { message: 'Status unavailable.' };
    state.app.actionOverlays.open({ kind: 'file', value: { path: 'file.txt', staged: false, untracked: false } });
    await state.app.requestIgnoreFile('extension');
  });
  const dialog = page.getByRole('alertdialog', { name: 'file.txt' });
  await dialog.getByRole('button', { name: 'Ignore and stop tracking' }).click();
  const error = page.getByRole('alert');
  await expect(error).toContainText('ignore operation could not be confirmed');
  await expect(error).toContainText('Desktop connection interrupted');
  await expect(error).toContainText('.gitignore file or Git index may have changed');
  await expect(error).toContainText('inspect both before retrying');
  await expect(error).toContainText('Repository refresh also failed: Snapshot unavailable');
  const result = await page.evaluate(() => {
    const state = (window as any).__diffAction;
    return {
      diff: state.git.workingTreeFileDiff(),
      calls: state.calls.filter((call: any) => ['ignore_path', 'refresh_repository', 'refresh_repository_status'].includes(call.command)),
    };
  });
  expect(result.diff).toBeNull();
  expect(result.calls).toEqual(expect.arrayContaining([
    expect.objectContaining({ command: 'ignore_path', args: expect.objectContaining({
      path: 'file.txt', patternKind: 'extension', stopTracking: true,
    }) }),
    expect.objectContaining({ command: 'refresh_repository' }),
    expect.objectContaining({ command: 'refresh_repository_status' }),
  ]));
});

for (const failure of [
  { kind: 'backgroundTaskFailure', message: 'Worker interrupted.',
    hint: 'Try the operation again or reopen the repository.' },
  { kind: 'gitFailure', message: 'Git could not finish removing the index entry.' },
  { kind: 'writeIgnoreFileFailed', message: 'Could not remove the ignore lock.' },
  { kind: 'newBackendFailure', message: 'Unexpected backend response.' },
]) {
  test(`ignore treats ${failure.kind} as an uncertain outcome`, async ({ page }) => {
    await prepare(page);
    const result = await page.evaluate(async failure => {
      const state = (window as any).__diffAction;
      state.ignoreFailure = failure;
      state.refreshFailure = { message: 'Snapshot unavailable.' };
      await state.git.ignorePath('file.txt', 'file', true);
      return { error: state.git.error(), diff: state.git.workingTreeFileDiff() };
    }, failure);
    expect(result.error).toContain(failure.message);
    expect(result.error).toContain('.gitignore file or Git index may have changed');
    expect(result.error).toContain('inspect both before retrying');
    if ('hint' in failure && failure.hint) {
      expect(result.error).toContain(failure.hint);
      expect(result.error.indexOf('before retrying')).toBeLessThan(result.error.indexOf(failure.hint));
    }
    expect(result.diff).toBeNull();
  });
}

for (const failure of [null, 'IPC disconnected']) {
  test(`ignore treats a ${failure === null ? 'null' : 'string'} rejection as uncertain`, async ({ page }) => {
    await prepare(page);
    const result = await page.evaluate(async failure => {
      const state = (window as any).__diffAction;
      state.ignoreFailure = failure;
      await state.git.ignorePath('file.txt', 'file', false);
      return { error: state.git.error(), diff: state.git.workingTreeFileDiff(),
        refreshed: state.calls.some((call: any) => call.command === 'refresh_repository') };
    }, failure);
    expect(result.error).toContain(String(failure));
    expect(result.error).toContain('.gitignore file or Git index may have changed');
    expect(result.error).toContain('inspect both before retrying');
    expect(result.diff).toBeNull();
    expect(result.refreshed).toBe(true);
  });
}

for (const failure of [
  { kind: 'trackedFileRequiresUntracking', message: 'Git cannot ignore a file that is still tracked.',
    hint: 'Choose Ignore and stop tracking instead.' },
  { kind: 'ignoreFileChanged', message: 'A .gitignore file appeared before the rule could be published.',
    hint: 'Review the existing .gitignore before retrying.' },
  { kind: 'ignoreLockUnavailable', message: 'The .gitignore lock already exists.',
    hint: 'Wait for the other writer or inspect .gitignore.lock before retrying.' },
  { kind: 'unsupportedPlatform', message: 'Ignore rules cannot be published safely on this platform.',
    hint: 'Edit .gitignore manually instead.' },
]) {
  test(`definite ${failure.kind} ignore refusal retains the original diff if refresh fails`, async ({ page }) => {
    await prepare(page);
    const result = await page.evaluate(async failure => {
      const state = (window as any).__diffAction;
      state.ignoreFailure = failure;
      state.refreshFailure = { message: 'Snapshot unavailable.' };
      const expected = state.git.workingTreeFileDiff();
      await state.git.ignorePath('file.txt', 'file', false);
      return { error: state.git.error(), expected, actual: state.git.workingTreeFileDiff() };
    }, failure);
    expect(result.error).toContain(failure.message);
    expect(result.error).toContain(failure.hint);
    expect(result.error).toContain('Repository refresh also failed: Snapshot unavailable');
    expect(result.error).not.toContain('may have changed');
    expect(result.actual).toEqual(result.expected);
  });
}

for (const failure of [
  { kind: 'ignoreRuleSyncFailed', message: 'The ignore rule was added, but persistence could not be confirmed.',
    hint: 'The index was not changed. Review .gitignore before retrying.' },
  { kind: 'ignoreRuleVerificationFailed', message: 'The ignore rule was added, but Git could not verify it.',
    hint: 'The index was not changed. Review .gitignore before retrying.' },
  { kind: 'ignoreRuleIneffective', message: 'The ignore rule was added, but does not ignore the selected file.',
    hint: 'The index was not changed. Review higher-priority rules before retrying.' },
  { kind: 'ignoreRuleAddedButUntrackingFailed', message: 'The ignore rule was added, but untracking could not be confirmed.',
    hint: 'Inspect .gitignore and the index before retrying.' },
  { kind: 'ignoreRuleRefreshFailed', message: 'The ignore operation completed, but the repository view could not be refreshed.',
    hint: 'Refresh and inspect .gitignore and the index before retrying.' },
  { kind: 'ignoreRulePublicationUncertain', message: 'Could not confirm safe publication of the ignore rule.',
    hint: 'No overwrite fallback was attempted and the index was not changed. Check hard-link support and, on Linux, /proc/self/fd; inspect .gitignore and .gitignore.lock before retrying.' },
  { kind: 'ignoreRuleLockCleanupFailed', message: 'The ignore rule was published, but its .gitignore.lock could not be safely removed.',
    hint: 'The index was not changed. Inspect .gitignore and its lock before retrying.' },
  { kind: 'ignoreLockChanged', message: 'Could not confirm ownership of .gitignore.lock before publication.',
    hint: 'This operation did not publish the rule or change the index. Inspect .gitignore, the lock, and any moved staging file before retrying.' },
  { kind: 'ignoreLockCleanupFailed',
    message: 'A .gitignore file appeared before the rule could be published. The .gitignore.lock could not be safely removed.',
    hint: 'Review the existing .gitignore. Inspect .gitignore, .gitignore.lock, and the index before retrying.' },
]) {
  test(`ignore preserves specific ${failure.kind} details`, async ({ page }) => {
    await prepare(page);
    const result = await page.evaluate(async failure => {
      const state = (window as any).__diffAction;
      state.ignoreFailure = failure;
      state.refreshFailure = { message: 'Snapshot unavailable.' };
      await state.git.ignorePath('file.txt', 'file', true);
      return { error: state.git.error(), diff: state.git.workingTreeFileDiff() };
    }, failure);
    expect(result.error).toContain(failure.message);
    expect(result.error).toContain(failure.hint);
    expect(result.error).toContain('Repository refresh also failed: Snapshot unavailable');
    expect(result.error).not.toContain('ignore operation could not be confirmed');
    expect(result.diff).toBeNull();
  });
}

test('ignore reports a completed mutation when the returned snapshot is unusable', async ({ page }) => {
  await prepare(page);
  const result = await page.evaluate(async () => {
    const state = (window as any).__diffAction;
    state.ignoreSnapshot = { ...state.repository, id: 'wrong-snapshot' };
    state.refreshFailure = { message: 'Snapshot unavailable.' };
    await state.git.ignorePath('file.txt', 'file', true);
    return {
      error: state.git.error(),
      diff: state.git.workingTreeFileDiff(),
      repositoryIds: state.git.repositories().map((repository: any) => repository.id),
    };
  });
  expect(result.error).toContain('ignore operation completed');
  expect(result.error).toContain('returned snapshot belongs to a different repository');
  expect(result.error).toContain('inspect .gitignore and the index before retrying');
  expect(result.error).toContain('Repository refresh also failed: Snapshot unavailable');
  expect(result.diff).toBeNull();
  expect(result.repositoryIds).not.toContain('wrong-snapshot');
});

test('ignore reports completed work when reconciling a stale snapshot fails', async ({ page }) => {
  await prepare(page);
  await page.evaluate(() => {
    const state = (window as any).__diffAction;
    state.deferIgnoreSuccess = true;
    state.refreshFailure = { message: 'Snapshot unavailable.' };
    state.pendingIgnore = state.git.ignorePath('file.txt', 'file', true);
  });
  await expect.poll(() => page.evaluate(() => typeof (window as any).__diffAction.finishIgnore)).toBe('function');
  const result = await page.evaluate(async () => {
    const state = (window as any).__diffAction;
    state.git.bumpStatusGeneration(state.repository.id);
    state.finishIgnore();
    await state.pendingIgnore;
    return { error: state.git.error(), diff: state.git.workingTreeFileDiff(),
      refreshCalls: state.calls.filter((call: any) => call.command === 'refresh_repository').length };
  });
  expect(result.error).toContain('ignore operation completed');
  expect(result.error).toContain('repository view could not be refreshed: Snapshot unavailable');
  expect(result.error).toContain('Repository refresh also failed: Snapshot unavailable');
  expect(result.error).toContain('inspect .gitignore and the index before retrying');
  expect(result.refreshCalls).toBe(2);
  expect(result.diff).toBeNull();
});

for (const scenario of ['new-file', 'reopened', 'other-tab', 'dismissed-error', 'unrelated-error']) {
  test(`uncertain ignore preserves newer state after ${scenario}`, async ({ page }) => {
    await prepare(page);
    await page.evaluate(() => {
      const state = (window as any).__diffAction;
      state.ignoreFailure = { message: 'Desktop connection interrupted.' };
      state.refreshFailure = { message: 'Snapshot unavailable.' };
      state.deferIgnore = true;
      state.deferRefresh = true;
      state.pendingIgnore = state.git.ignorePath('file.txt', 'file', true);
    });
    await expect.poll(() => page.evaluate(() => typeof (window as any).__diffAction.finishIgnore)).toBe('function');
    await page.evaluate(async scenario => {
      const state = (window as any).__diffAction;
      if (scenario === 'other-tab') state.git.activateRepository('other-diff');
      if (['new-file', 'reopened', 'other-tab'].includes(scenario)) {
        if (scenario === 'reopened') state.app.closeDiffViewer();
        await state.app.inspectWorkingTreeFile(scenario === 'new-file' ? 'new.txt' : 'file.txt', false);
      }
      state.expectedDiff = state.git.workingTreeFileDiff();
      state.finishIgnore();
    }, scenario);
    await expect.poll(() => page.evaluate(() => typeof (window as any).__diffAction.finishRefresh)).toBe('function');
    const result = await page.evaluate(async scenario => {
      const state = (window as any).__diffAction;
      if (scenario === 'dismissed-error') state.git.dismissError();
      if (scenario === 'unrelated-error') await state.git.openRepositoryInFileManager('other-diff');
      state.finishRefresh();
      await state.pendingIgnore;
      return {
        error: state.git.error(),
        expectedDiff: state.expectedDiff,
        actualDiff: state.git.workingTreeFileDiff(),
        active: state.git.activeRepositoryId(),
      };
    }, scenario);
    if (['new-file', 'reopened', 'other-tab'].includes(scenario)) {
      expect(result.actualDiff).toEqual(result.expectedDiff);
      expect(result.error).toContain('Repository refresh also failed: Snapshot unavailable');
    } else {
      expect(result.actualDiff).toBeNull();
      expect(result.error).toBe(scenario === 'dismissed-error' ? null : 'Unrelated folder error');
    }
    if (scenario === 'other-tab') expect(result.active).toBe('other-diff');
  });
}

test('large diff keeps offscreen line selections and submits their original change indices', { tag: '@diff-workspace' }, async ({ page }) => {
  await prepare(page);
  const patch = await page.evaluate(async () => {
    const { app, git } = (window as any).__diffAction;
    const state = (window as any).__diffAction;
    const count = 800;
    state.patch = [
      'diff --git a/file.txt b/file.txt', '--- a/file.txt', '+++ b/file.txt',
      `@@ -1,${count} +1,${count} @@`,
      ...Array.from({ length: count }, (_, i) => `-old ${i + 1}`),
      ...Array.from({ length: count }, (_, i) => `+new ${i + 1}`), '',
    ].join('\n');
    await git.inspectWorkingTreeFile('file.txt', false);
    app.diffWorkspaceView.clearSelectedLines();
    return state.patch;
  });
  const view = page.getByRole('region', { name: 'Diff viewer' });
  await view.getByRole('button', { name: 'Inline', exact: true }).click();
  const first = view.getByRole('button', { name: 'Select removed line 1', exact: true });
  await first.focus();
  await page.keyboard.press('Space');
  await expect(view.getByRole('button', { name: 'Deselect removed line 1', exact: true })).toBeFocused();
  const scroller = view.locator('.focus-diff-view');
  await scroller.evaluate(element => {
    // Model WebKit re-anchoring the viewport when focus leaves an evicted row.
    const viewport = element as HTMLElement;
    const focus = viewport.focus;
    viewport.focus = options => {
      focus.call(viewport, options);
      viewport.scrollTop -= viewport.clientHeight;
    };
    viewport.scrollTop = viewport.scrollHeight;
  });
  await expect(scroller).toBeFocused();
  await expect(view.getByRole('button', { name: 'Deselect removed line 1', exact: true })).toHaveCount(0);
  const last = view.getByRole('button', { name: 'Select added line 800', exact: true });
  await expect(last).toBeInViewport({ ratio: 1 });
  await last.click();
  const actions = view.getByRole('group', { name: 'Selected line actions' });
  await expect(actions).toContainText('4 selected');
  const stage = actions.getByRole('button', { name: 'Stage', exact: true });
  await stage.click();
  await expect(stage).toBeDisabled();
  const result = await page.evaluate(() => {
    const state = (window as any).__diffAction;
    const call = state.calls.find((item: any) => item.command === 'apply_working_tree_lines');
    state.finish();
    return call.args;
  });
  expect(result).toMatchObject({ path: 'file.txt', hunkIndex: 0, action: 'stage', expectedPatch: patch,
    lineIndices: [0, 799, 800, 1599] });
  await expect(actions).toHaveCount(0);
});

test('discarding selected lines refuses external edits and retains the reviewed selection', async ({ page }) => {
  await prepare(page);
  const diff = page.getByLabel('Diff viewer', { exact: true });
  await diff.getByRole('button', { name: 'Clear selected lines', exact: true }).click();
  await diff.getByRole('button', { name: /Select added line/ }).click();
  await diff.getByRole('group', { name: 'Selected line actions', exact: true }).getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  const selected = await page.evaluate(() => {
    const state = (window as any).__diffAction;
    state.rejectStale = true;
    state.patch = state.patch.replace('+new', '+external edit');
    return state.app.selectedDiffLineGroups();
  });
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard selected lines', exact: true }).click();
  await page.evaluate(() => (window as any).__diffAction.finish());
  await expect.poll(() => page.evaluate(() => (window as any).__diffAction.git.busy())).toBe(false);
  expect(await page.evaluate(() => (window as any).__diffAction.git.error())).toContain('nothing applied');
  expect(await page.evaluate(() => (window as any).__diffAction.app.selectedDiffLineGroups())).toEqual(selected);
});

for (const action of ['hunk', 'lines', 'discard-lines']) {
  for (const scenario of ['unchanged', 'new-file', 'new-selection', 'reopened', 'other-tab', 'dismissed-error', 'unrelated-error']) {
    test(`diff action ${action} preserves selection ownership after ${scenario}`, async ({ page }) => {
      await prepare(page);
      const result = await page.evaluate(async ({ action, scenario }) => {
        const state = (window as any).__diffAction;
        const { app, git } = state;
        state.outcome = scenario;
        if (action === 'discard-lines') app.requestDiscardSelectedDiffLines();
        const pending = action === 'hunk' ? app.applyHunk('file.txt', false, 0)
          : action === 'lines' ? app.applySelectedDiffLines() : app.confirmFileAction();
        if (scenario === 'other-tab') git.activateRepository('other-diff');
        if (['new-file', 'reopened', 'other-tab'].includes(scenario)) {
          if (scenario === 'reopened') app.closeDiffViewer();
          await app.inspectWorkingTreeFile(scenario === 'new-file' ? 'new.txt' : 'file.txt', false);
        }
        if (['new-file', 'reopened', 'other-tab', 'new-selection'].includes(scenario)) {
          app.toggleDiffLineSelection({ hunkIndex: 0, changeIndices: [1] });
        }
        if (scenario === 'unrelated-error') await git.openRepositoryInFileManager('other-diff');
        const expected = app.selectedDiffLineGroups();
        state.finish();
        await pending;
        return { expected, actual: app.selectedDiffLineGroups(),
          call: state.calls.find((call: any) => call.command.startsWith('apply_working_tree_')) };
      }, { action, scenario });
      expect(result.actual).toEqual(['unchanged', 'unrelated-error'].includes(scenario) ? [] : result.expected);
      expect(result.call.args).toMatchObject({ path: 'file.txt', staged: false,
        action: action === 'discard-lines' ? 'discard' : 'stage' });
    });
  }
}

for (const action of ['hunk', 'lines']) {
  test(`discard ${action} submits the patch reviewed before confirmation`, async ({ page }) => {
    await prepare(page);
    const result = await page.evaluate(async action => {
      const state = (window as any).__diffAction;
      const reviewed = state.git.workingTreeFileDiff().patch;
      if (action === 'hunk') state.app.requestDiscardHunk('file.txt', 0);
      else state.app.requestDiscardSelectedDiffLines();
      state.patch = reviewed.replace('+new', '+external edit');
      await state.git.inspectWorkingTreeFile('file.txt', false);
      const pending = state.app.confirmFileAction();
      state.finish();
      await pending;
      return { reviewed, call: state.calls.find((call: any) => call.command.startsWith('apply_working_tree_')) };
    }, action);
    expect(result.call.args.expectedPatch).toBe(result.reviewed);
  });

  test(`discard ${action} refuses confirmation in a different repository`, async ({ page }) => {
    await prepare(page);
    const result = await page.evaluate(async action => {
      const state = (window as any).__diffAction;
      if (action === 'hunk') state.app.requestDiscardHunk('file.txt', 0);
      else state.app.requestDiscardSelectedDiffLines();
      state.git.activateRepository('other-diff');
      const pending = state.app.confirmFileAction();
      if (state.finish) state.finish();
      await pending;
      return { calls: state.calls.filter((call: any) => call.command.startsWith('apply_working_tree_')), error: state.git.error() };
    }, action);
    expect(result.calls).toEqual([]);
    expect(result.error).toContain('active repository changed');
  });
}

for (const change of ['return visit', 'same-tip branch', 'HEAD']) {
  test(`a file review refuses confirmation after a ${change} change`, async ({ page }) => {
    await prepare(page);
    const result = await page.evaluate(async change => {
      const { app, git, repository, calls } = (window as any).__diffAction;
      app.requestDiscardSelectedDiffLines();
      if (change === 'return visit') {
        git.activateRepository('other-diff');
        git.activateRepository(repository.id);
      } else {
        git.repositories.update((items: any[]) => items.map(item => item.id !== repository.id ? item
          : change === 'same-tip branch' ? { ...item, status: { ...item.status, branch: 'other-branch' } }
          : { ...item, headOid: 'e'.repeat(40) }));
      }
      const pending = app.confirmFileAction();
      (window as any).__diffAction.finish?.();
      await pending;
      return { writes: calls.filter((call: any) => call.command === 'apply_working_tree_lines'), error: git.error() };
    }, change);
    expect(result.writes).toEqual([]);
    expect(result.error).toContain('Open a fresh file review');
  });
}

test('a retired confirmation cannot dispatch its replacement review', async ({ page }) => {
  await prepare(page);
  const result = await page.evaluate(async () => {
    const state = (window as any).__diffAction;
    state.app.requestDiscardHunk('file.txt', 0);
    const retired = state.app.pendingFileAction();
    state.app.requestDiscardSelectedDiffLines();
    const latest = state.app.pendingFileAction();
    const pending = state.app.confirmFileAction(retired);
    state.finish?.();
    await pending;
    return { active: state.app.pendingFileAction() === latest,
      writes: state.calls.filter((call: any) => call.command.startsWith('apply_working_tree_')) };
  });
  expect(result).toEqual({ active: true, writes: [] });
});

test('the rendered review explains checkout changes and leaves Cancel available', async ({ page }) => {
  await prepare(page);
  await page.getByRole('group', { name: 'Selected line actions', exact: true })
    .getByRole('button', { name: 'Discard', exact: true }).click();
  const dialog = page.getByRole('alertdialog');
  const confirm = dialog.getByRole('button', { name: 'Discard selected lines', exact: true });
  await expect(confirm).toBeEnabled();
  await page.evaluate(() => {
    const { git, repository } = (window as any).__diffAction;
    git.activateRepository('other-diff');
    git.activateRepository(repository.id);
  });
  await expect(dialog.getByRole('alert')).toContainText('open a fresh file review');
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test('a delayed bulk discard preview cannot open for a later visit to the same checkout', async ({ page }) => {
  await prepare(page);
  const action = await page.evaluate(async () => {
    const { app, git, repository } = (window as any).__diffAction;
    let complete!: (preview: unknown) => void;
    git.previewDiscard = () => new Promise(resolve => { complete = resolve; });
    const pending = app.requestBulkDiscard();
    git.activateRepository('other-diff');
    git.activateRepository(repository.id);
    complete({ paths: ['file.txt'], blockedPaths: [], skippedPaths: [] });
    await pending;
    return app.pendingFileAction();
  });
  expect(action).toBeNull();
});

test('a delayed single-file preview cannot open for a later visit to the same checkout', async ({ page }) => {
  await prepare(page);
  const action = await page.evaluate(async () => {
    const { app, git, repository } = (window as any).__diffAction;
    let complete!: (preview: unknown) => void;
    git.previewDiscard = () => new Promise(resolve => { complete = resolve; });
    const pending = app.requestSingleDiscard('file.txt', false, null);
    git.activateRepository('other-diff');
    git.activateRepository(repository.id);
    complete({ token: 'retired-preview', paths: ['file.txt'], blockedPaths: [], skippedPaths: [], untracked: 0 });
    await pending;
    return app.pendingFileAction();
  });
  expect(action).toBeNull();
});

test('a single-file review refuses expanded, blocked, or reclassified native previews', async ({ page }) => {
  await prepare(page);
  const results = await page.evaluate(async () => {
    const { app, git } = (window as any).__diffAction;
    const eligible = { token: 'owned-review', paths: ['file.txt'], blockedPaths: [], skippedPaths: [], untracked: 0 };
    const attempts = [
      { ...eligible, paths: ['file.txt', 'new.txt'] },
      { ...eligible, paths: ['new.txt'] },
      { ...eligible, blockedPaths: ['new.txt'] },
      { ...eligible, skippedPaths: ['new.txt'] },
      { ...eligible, untracked: 1 },
    ];
    const results = [];
    for (const preview of attempts) {
      git.previewDiscard = async () => preview;
      await app.requestSingleDiscard('file.txt', false, null);
      results.push({ opened: !!app.pendingFileAction(), error: git.error() });
      git.error.set(null);
    }
    return results;
  });
  expect(results).toHaveLength(5);
  for (const result of results) {
    expect(result.opened).toBe(false);
    expect(result.error).toContain('Refresh and review the file again');
  }
});

test('a delayed bulk preview cannot reopen after a newer file review was opened and cancelled', async ({ page }) => {
  await prepare(page);
  const action = await page.evaluate(async () => {
    const { app, git } = (window as any).__diffAction;
    let complete!: (preview: unknown) => void;
    git.previewDiscard = () => new Promise(resolve => { complete = resolve; });
    const pending = app.requestBulkDiscard();
    app.requestDiscardHunk('file.txt', 0);
    app.dismissFileConfirmation();
    complete({ paths: ['file.txt'], blockedPaths: [], skippedPaths: [] });
    await pending;
    return app.pendingFileAction();
  });
  expect(action).toBeNull();
});
