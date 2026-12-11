import { expect, test, type Page } from '@playwright/test';
import type { ConflictDetails } from '../../libs/contracts/src/index';

test('conflicts block bulk index actions without blocking staging a different file', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#unstaged-files-list')).toBeVisible();
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    const status = { ...git.repository().status, staged: 1, unstaged: 1, untracked: 0, conflicted: 1, entryCount: 3,
      mergeInProgress: true, entries: [
        { path: 'conflict.txt', indexStatus: 'U', worktreeStatus: 'U', conflicted: true },
        { path: 'prepared.txt', indexStatus: 'M', worktreeStatus: ' ', conflicted: false },
        { path: 'working.txt', indexStatus: ' ', worktreeStatus: 'M', conflicted: false },
      ] };
    const calls: Array<{ command: string; args: any }> = [];
    (window as any).__bulkIndexCalls = calls;
    (window as any).__TAURI_INTERNALS__ = { invoke: async (command: string, args: any) => {
      calls.push({ command, args });
      if (command === 'working_tree_change_summary') return { staged: null, unstaged: { additions: 1, deletions: 1, uncountedFiles: 0, partial: false } };
      return status;
    } };
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
    git.repositories.update((repositories: any[]) => repositories.map(item => ({ ...item, status })));
  });
  const indexCalls = () => page.evaluate(() => (window as any).__bulkIndexCalls.filter(
    (call: { command: string }) => ['stage_all', 'unstage_all', 'stage_path'].includes(call.command)));
  const merge = page.getByRole('status', { name: 'Git merge in progress' });
  await expect(merge.getByRole('button', { name: 'Abort Merge' })).toHaveAttribute(
    'title', 'Stop the merge. Conflict resolutions made during it may be lost.');
  await expect(merge.getByRole('button', { name: 'Continue' })).toBeDisabled();
  const stageAll = page.getByRole('button', { name: 'Stage all changes', exact: true });
  const unstageAll = page.getByRole('button', { name: 'Unstage all', exact: true });
  await expect(stageAll).toBeDisabled();
  await expect(unstageAll).toBeDisabled();
  for (const key of ['S', 'U']) {
    await page.keyboard.press(`Control+Shift+${key}`);
    await expect(page.locator('.error-toast')).toContainText('Resolve conflicts before using Stage All or Unstage All');
    await page.getByRole('button', { name: 'Dismiss error' }).click();
  }
  expect(await indexCalls()).toEqual([]);
  await page.getByRole('button', { name: 'Stage working.txt', exact: true }).click();
  expect(await indexCalls()).toEqual([{ command: 'stage_path', args: { repoId: 'browser-preview', path: 'working.txt' } }]);
});

interface ConflictFixtureOptions {
  stale?: boolean;
  rebase?: boolean;
  truncated?: boolean;
  deleted?: boolean;
  submodule?: boolean;
  remaining?: boolean;
  ancestor?: string | null;
  output?: string;
}

async function openConflict(page: Page, options: ConflictFixtureOptions = {}): Promise<void> {
  await page.goto('/');
  await expect(page.locator('#unstaged-files-list')).toBeVisible();
  await page.evaluate((options) => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    const repository = git.repository();
    const remaining = options.remaining
      ? [{ path: 'other.txt', originalPath: null, indexStatus: 'U', worktreeStatus: 'U', conflicted: true }] : [];
    const status = {
      ...repository.status, staged: 0, unstaged: 0, untracked: 0, conflicted: 1 + remaining.length, entryCount: 1 + remaining.length,
      mergeInProgress: !options.rebase, rebaseInProgress: !!options.rebase,
      entries: [{ path: 'shared.txt', originalPath: null, indexStatus: 'U', worktreeStatus: 'U', conflicted: true }, ...remaining],
    };
    const details: ConflictDetails = {
      path: 'shared.txt', ancestor: options.submodule ? 'Submodule commit aaaaaaaaaa\n'
        : options.ancestor === undefined ? 'base\n' : options.ancestor,
      current: options.submodule ? 'Submodule commit bbbbbbbbbb\n' : 'current\n',
      incoming: options.deleted ? null : options.submodule ? 'Submodule commit cccccccccc\n' : 'incoming\n',
      output: options.submodule ? null : options.output ?? 'working conflict\n',
      binary: false, truncated: !!options.truncated, editable: !options.truncated && !options.submodule,
      state: 'native-reviewed-state', currentExists: true, incomingExists: !options.deleted,
      submodule: !!options.submodule,
    };
    git.repositories.update((repositories: any[]) => repositories.map((item) =>
      item.id === repository.id ? { ...item, status } : item));
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
    const fixture = { details, calls: [] as Array<{ command: string; args: any }>, stale: !!options.stale };
    (window as any).__conflictTest = fixture;
    (window as any).__TAURI_INTERNALS__ = {
      invoke: (command: string, args: any) => {
        fixture.calls.push({ command, args });
        if (command === 'inspect_conflict') return Promise.resolve(fixture.details);
        if (command === 'inspect_conflict_reuse_settings') {
          return new Promise(resolve => { (window as any).__finishConflictReuseCheck = resolve; });
        }
        if (command === 'resolve_conflict') {
          if (fixture.stale) return Promise.reject({
            kind: 'staleConflictPreview', message: 'The working file changed. Nothing was resolved. Reload the conflict.',
          });
          if (args.resolution === 'draft') {
            fixture.details = { ...fixture.details, output: args.output, state: 'saved-draft-state' };
            return Promise.resolve({ ...repository, status });
          }
          return Promise.resolve({ ...repository, status: {
            ...status, staged: 1, conflicted: remaining.length,
            entries: [{ path: 'shared.txt', indexStatus: 'M', worktreeStatus: ' ', conflicted: false }, ...remaining],
          } });
        }
        if (command === 'refresh_repository' || command === 'refresh_repository_metadata') return Promise.resolve(git.repository());
        if (command === 'refresh_repository_status') return Promise.resolve(git.repository().status);
        return Promise.reject(new Error(`Unexpected command ${command}`));
      },
    };
  }, options);
  await page.getByTitle('Open Merge Tool for shared.txt').click();
  await expect(page.getByRole('dialog', { name: 'Merge conflict editor' })).toBeVisible();
}

test('reads reuse settings on demand without replacing focus or applying a resolution', async ({ page }) => {
  await openConflict(page);
  const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
  const button = dialog.getByRole('button', { name: 'Check resolution reuse settings' });
  const calls = () => page.evaluate(() => (window as any).__conflictTest.calls.filter(
    ({ command }: { command: string }) => ['inspect_conflict_reuse_settings', 'resolve_conflict'].includes(command)));
  expect(await calls()).toEqual([]);
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Checking reuse settings…' })).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await calls()).toEqual([{ command: 'inspect_conflict_reuse_settings', args: { repoId: 'browser-preview' } }]);
  await page.evaluate(() => (window as any).__finishConflictReuseCheck({ enabled: true, autoUpdate: false }));
  await expect(dialog.getByRole('status', { name: 'Resolution reuse settings' })).toContainText(
    'Git does not stage reused resolutions automatically.');
  await expect(button).toBeFocused();
});

test('does not publish a retired reuse settings reply after reopening the conflict', async ({ page }) => {
  await openConflict(page);
  const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
  const button = dialog.getByRole('button', { name: 'Check resolution reuse settings' });
  await button.click();
  await expect(dialog.getByRole('button', { name: 'Checking reuse settings…' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.getByTitle('Open Merge Tool for shared.txt').click();
  await expect(button).toBeEnabled();
  await page.evaluate(() => (window as any).__finishConflictReuseCheck({ enabled: true, autoUpdate: true }));
  await expect(button).toBeEnabled();
  await expect(dialog.getByText(/Git can stage a reused resolution automatically/)).toHaveCount(0);
});

test('resolving a conflict focuses the next remaining file without continuing the merge', async ({ page }) => {
  await openConflict(page, { remaining: true });
  const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
  await dialog.getByRole('button', { name: 'Take Current', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const remaining = page.locator('.conflict-section .file-row').filter({ hasText: 'other.txt' });
  await expect(remaining.getByRole('button', { name: 'Merge Tool', exact: true })).toBeFocused();
  await expect(page.getByRole('status', { name: 'Git merge in progress' }).getByRole('button', { name: 'Continue' })).toBeDisabled();
});

test('saves edited conflict output only with the reviewed native state', async ({ page }) => {
  await openConflict(page);
  const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
  await expect(dialog.getByRole('button', { name: 'Close conflict editor' })).toBeFocused();
  await dialog.getByRole('textbox', { name: 'Resolved output for shared.txt' }).fill('resolved\n');
  await dialog.getByRole('button', { name: 'Save Output & Mark Resolved' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Staged Files (1)', exact: true })).toBeFocused();
  const call = await page.evaluate(() => (window as any).__conflictTest.calls.find(
    (entry: { command: string }) => entry.command === 'resolve_conflict'));
  expect(call).toEqual({
    command: 'resolve_conflict',
    args: { repoId: expect.any(String), path: 'shared.txt', resolution: 'output',
      output: 'resolved\n', expectedState: 'native-reviewed-state' },
  });
});

test('retains edited output on stale failure and requires explicit reload', async ({ page }) => {
  await openConflict(page, { stale: true });
  const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
  const output = dialog.getByRole('textbox', { name: 'Resolved output for shared.txt' });
  await output.fill('my edits\n');
  await dialog.getByRole('button', { name: 'Save Output & Mark Resolved' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Nothing was resolved');
  await expect(dialog.getByRole('alert')).toBeFocused();
  await expect(output).toHaveValue('my edits\n');
  await page.evaluate(() => {
    (window as any).__conflictTest.details = {
      ...(window as any).__conflictTest.details, state: 'new-state', output: 'external edits\n',
    };
  });
  await dialog.getByRole('button', { name: 'Reload conflict' }).click();
  await expect(output).toHaveValue('external edits\n');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});

test('explains rebase side meanings and traps focus in a compact editor', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 640 });
  await openConflict(page, { rebase: true });
  const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
  await expect(dialog).toContainText('Current is the destination history');
  await expect(dialog).toContainText('Incoming is the commit now being replayed');
  await expect(dialog.locator('.merge-content')).toHaveCSS('display', 'grid');
  await expect(dialog.locator('.merge-sides')).toHaveCSS('display', 'grid');
  await expect(dialog.locator('.merge-output textarea')).toHaveCSS('resize', 'none');
  const last = dialog.getByRole('button', { name: 'Save Output & Mark Resolved' });
  await last.focus();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Close conflict editor' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(last).toBeFocused();
  const bounds = await last.boundingBox();
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(640);
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTitle('Open Merge Tool for shared.txt')).toBeFocused();
});

test('keeps truncated conflict output read-only and provides complete-side actions', async ({ page }) => {
  await openConflict(page, { truncated: true });
  await expect(page.getByRole('dialog')).toContainText('Read-only preview');
  await expect(page.getByRole('dialog')).toContainText('Choose which complete side to keep.');
  const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
  await expect(dialog).toContainText('truncated at 256 KB');
  await expect(dialog.getByRole('textbox')).toHaveAttribute('readonly', '');
  await expect(dialog.getByRole('button', { name: 'Save Output & Mark Resolved' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Use current', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Take Current', exact: true })).toBeEnabled();
});

test('explains that accepting a missing rebase side deletes rather than empties the file', async ({ page }) => {
  await openConflict(page, { deleted: true, rebase: true });
  await expect(page.getByRole('dialog')).toContainText('Accepting a missing side deletes the file instead of saving an empty file.');
  const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
  await expect(dialog.getByRole('button', { name: 'Accept incoming deletion' })).toBeEnabled();
  await expect(dialog.getByRole('button', { name: 'Use incoming', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Save Output & Mark Resolved' })).toBeEnabled();
});

test('resolves a submodule conflict by staging one reviewed gitlink without presenting a text editor', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 560 });
  await openConflict(page, { submodule: true });
  const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
  await expect(dialog).toContainText('Submodule commit conflict');
  await expect(dialog).toContainText('does not check out, fetch, reset, or modify files inside the submodule');
  await expect(dialog.getByRole('textbox')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Keep Current Commit' })).toBeEnabled();
  const incoming = dialog.getByRole('button', { name: 'Keep Incoming Commit' });
  const bounds = await incoming.boundingBox();
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(560);
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await incoming.click();
  await expect(dialog).toHaveCount(0);
  const call = await page.evaluate(() => (window as any).__conflictTest.calls.find(
    (entry: { command: string }) => entry.command === 'resolve_conflict'));
  expect(call).toEqual({
    command: 'resolve_conflict',
    args: { repoId: expect.any(String), path: 'shared.txt', resolution: 'incoming',
      output: null, expectedState: 'native-reviewed-state' },
  });
});

test('does not resolve an old conflict in a newly active repository', async ({ page }) => {
  await openConflict(page);
  const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    const other = { ...git.repository(), id: 'other-repository', path: '/test/other' };
    git.repositories.update((repositories: any[]) => [...repositories, other]);
    git.activeRepositoryId.set(other.id);
  });
  await expect(dialog).toContainText('The active checkout changed.');
  await expect(dialog.getByRole('button', { name: 'Take Current', exact: true })).toBeDisabled();
  const external = dialog.getByRole('button', { name: 'Review external merge program', exact: true });
  await expect(external).toBeDisabled();
  expect(await page.evaluate(() => (window as any).__conflictTest.calls.some(
    (call: { command: string }) => call.command === 'resolve_conflict'))).toBe(false);
});

test('a failed conflict reload preserves the draft but disables resolution until retry', async ({ page }) => {
  await openConflict(page);
  const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
  await dialog.getByRole('textbox').fill('draft kept after a failed read');
  await page.evaluate(() => {
    const fixture = (window as any).__conflictTest;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: async (value: string) => { fixture.copiedDraft = value; } },
    });
    const native = (window as any).__TAURI_INTERNALS__;
    const invoke = native.invoke;
    let failed = false;
    native.invoke = (command: string, args: unknown) => {
      if (command === 'inspect_conflict' && !failed) {
        failed = true;
        return Promise.reject({ message: 'Conflict read interrupted.' });
      }
      return invoke(command, args);
    };
  });
  const reload = dialog.getByRole('button', { name: 'Reload conflict' });
  const save = dialog.getByRole('button', { name: 'Save Output & Mark Resolved' });
  await reload.click();
  await expect(dialog.getByRole('alert')).toContainText('Conflict read interrupted.');
  await expect(dialog.getByText('Reload this conflict before applying a resolution.', { exact: false })).toBeVisible();
  await expect(dialog.getByRole('textbox')).toHaveValue('draft kept after a failed read');
  await expect(save).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Take Incoming', exact: true })).toBeDisabled();
  const copy = dialog.getByRole('button', { name: 'Copy draft', exact: true });
  await copy.focus();
  await copy.press('Enter');
  await expect(dialog.getByRole('status', { name: 'Draft clipboard' })).toHaveText('Copied merge draft.');
  expect(await page.evaluate(() => (window as any).__conflictTest.copiedDraft)).toBe('draft kept after a failed read');
  expect(await page.evaluate(() => (window as any).__conflictTest.calls
    .some((call: { command: string }) => call.command === 'resolve_conflict'))).toBe(false);
  await reload.click();
  await expect(save).toBeEnabled();
  await expect(dialog.getByRole('textbox')).toHaveValue('working conflict\n');
});

test('clipboard failure leaves the merge draft editable and makes no Git change', async ({ page }) => {
  await openConflict(page);
  const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
  const output = dialog.getByRole('textbox');
  await output.fill('keep this unsaved output');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: async () => { throw new Error('Clipboard denied'); } },
    });
  });
  await dialog.getByRole('button', { name: 'Copy draft', exact: true }).click();
  await expect(dialog.getByRole('status', { name: 'Draft clipboard' })).toContainText('Clipboard access is unavailable.');
  await expect(output).toBeEditable();
  await expect(output).toHaveValue('keep this unsaved output');
  expect(await page.evaluate(() => (window as any).__conflictTest.calls
    .some((call: { command: string }) => call.command === 'resolve_conflict'))).toBe(false);
});

test('keeps pending reload visible and never reopens a dismissed conflict', async ({ page }) => {
  await openConflict(page);
  const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
  await page.evaluate(() => {
    const original = (window as any).__TAURI_INTERNALS__.invoke;
    (window as any).__TAURI_INTERNALS__.invoke = (command: string, args: any) => {
      if (command === 'inspect_conflict') return new Promise((resolve) => {
        (window as any).__conflictTest.release = () => resolve((window as any).__conflictTest.details);
      });
      return original(command, args);
    };
  });
  await dialog.getByRole('button', { name: 'Reload conflict' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Take Current', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Close conflict editor' }).click();
  await expect(dialog).toHaveCount(0);
  await page.evaluate(() => (window as any).__conflictTest.release());
  await expect.poll(() => page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).git.busy())).toBe(false);
  await expect(dialog).toHaveCount(0);
});

const firstBlock = '<<<<<<< HEAD\nours A\n=======\ntheirs A\n>>>>>>> topic\n';
const secondBlock = '<<<<<<< HEAD\nours B\n||||||| common\nbase B\n=======\ntheirs B\n>>>>>>> topic\n';
const twoBlockDraft = 'preamble\n' + firstBlock + 'between\n' + secondBlock + 'epilogue\n';

const resolveCalls = (page: Page) => page.evaluate(() => (window as any).__conflictTest.calls.filter(
  (call: { command: string }) => call.command === 'resolve_conflict'));

test('saves an unfinished draft without resolving the conflict and reopens its saved text', async ({ page }) => {
  await openConflict(page, { output: twoBlockDraft });
  const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
  const save = dialog.getByRole('button', { name: 'Save Draft', exact: true });
  const resolve = dialog.getByRole('button', { name: 'Save Output & Mark Resolved' });
  await expect(save).toBeDisabled();
  await expect(resolve).toBeDisabled();
  await dialog.getByRole('button', { name: 'Keep incoming block' }).click();
  await expect(resolve).toBeDisabled();
  const draft = 'preamble\ntheirs A\nbetween\n' + secondBlock + 'epilogue\n';
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(await resolveCalls(page)).toEqual([{ command: 'resolve_conflict', args: {
    repoId: 'browser-preview', path: 'shared.txt', resolution: 'draft', output: draft, expectedState: 'native-reviewed-state',
  } }]);
  const opener = page.getByTitle('Open Merge Tool for shared.txt');
  await expect(opener).toBeFocused();
  await opener.click();
  await expect(dialog.getByRole('textbox')).toHaveValue(draft);
  await expect(resolve).toBeDisabled();
});

test('navigates unresolved blocks and combines only the selected block without staging', async ({ page }) => {
  await openConflict(page, { output: twoBlockDraft });
  const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
  const output = dialog.getByRole('textbox', { name: 'Resolved output for shared.txt' });
  const next = dialog.getByRole('button', { name: 'Next unresolved block' });
  await expect(dialog).toContainText('Block 1 of 2');
  await next.focus();
  await next.press('Enter');
  await expect(output).toBeFocused();
  await expect(dialog).toContainText('Block 2 of 2');
  const selected = await output.evaluate((element: HTMLTextAreaElement) =>
    element.value.slice(element.selectionStart, element.selectionEnd));
  expect(selected).toContain('ours B');
  expect(selected).not.toContain('ours A');
  const both = dialog.getByRole('button', { name: 'Keep both for this block' });
  await both.focus();
  await both.press('Enter');
  await expect(output).toBeFocused();
  await expect(output).toHaveValue('preamble\n' + firstBlock + 'between\nours B\ntheirs B\nepilogue\n');
  await expect(dialog).toContainText('Block 1 of 1');
  await dialog.getByRole('button', { name: 'Keep incoming block' }).click();
  const resolved = 'preamble\ntheirs A\nbetween\nours B\ntheirs B\nepilogue\n';
  await expect(output).toHaveValue(resolved);
  expect(await resolveCalls(page)).toEqual([]);
  await dialog.getByRole('button', { name: 'Save Output & Mark Resolved' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await resolveCalls(page)).toEqual([{ command: 'resolve_conflict', args: {
    repoId: 'browser-preview', path: 'shared.txt', resolution: 'output', output: resolved, expectedState: 'native-reviewed-state',
  } }]);
});

test('common ancestor is a keyboard-accessible read-only reference distinct from the draft', async ({ page }) => {
  await openConflict(page, { ancestor: 'ancestor only\n', output: firstBlock });
  const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
  const base = dialog.getByRole('button', { name: 'Common ancestor' });
  const text = dialog.getByText('ancestor only', { exact: true });
  await expect(base).toHaveAttribute('aria-expanded', 'false');
  await expect(text).toBeHidden();
  // Traverse the dialog trap rather than tabbing from a programmatically focused disclosure.
  for (let i = 0; i < 20 && !await base.evaluate(el => el === document.activeElement); i++) {
    await page.keyboard.press('Tab');
  }
  await expect(base).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(base).toHaveAttribute('aria-expanded', 'true');
  await expect(text).toBeVisible();
  await expect(dialog.getByRole('textbox')).toHaveValue(firstBlock);
  await page.keyboard.press('Space');
  await expect(text).toBeHidden();
  await dialog.getByRole('button', { name: 'Keep current block' }).click();
  await expect(dialog.getByRole('textbox')).toHaveValue('ours A\n');
  expect(await resolveCalls(page)).toEqual([]);
});

for (const ancestor of ['', null]) {
  test(`distinguishes an ${ancestor === null ? 'absent' : 'empty'} ancestor from an editable draft`, async ({ page }) => {
    await openConflict(page, { ancestor });
    const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
    const base = dialog.getByRole('button', { name: 'Common ancestor' });
    if (ancestor === null) {
      await expect(base).toHaveCount(0);
    } else {
      await base.click();
      await expect(dialog.getByText('Empty base file', { exact: true })).toBeVisible();
    }
    await expect(dialog.getByRole('textbox')).toHaveValue('working conflict\n');
    expect(await resolveCalls(page)).toEqual([]);
  });
}

test('manual draft edits invalidate old block choices without changing the file', async ({ page }) => {
  await openConflict(page, { output: twoBlockDraft });
  const dialog = page.getByRole('dialog', { name: 'Merge conflict editor' });
  const output = dialog.getByRole('textbox');
  const current = dialog.getByRole('button', { name: 'Keep current block' });
  await expect(current).toBeEnabled();
  await dialog.getByRole('button', { name: 'Next unresolved block' }).click();
  await output.fill('prefix\n<<<<<<< HEAD\nthis block is unfinished\n');
  await expect(current.filter({ visible: true }).and(dialog.locator(':enabled'))).toHaveCount(0);
  await expect(output).toHaveValue('prefix\n<<<<<<< HEAD\nthis block is unfinished\n');
  await expect(output).toBeEditable();
  expect(await resolveCalls(page)).toEqual([]);
});
