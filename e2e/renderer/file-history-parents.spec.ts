import { expect, test } from '@playwright/test';
import { installHistoryFixture } from './history-search-fixture';

const path = 'merged [name] β.txt';
const leftPath = 'left [name] β.txt';
const rightPath = 'right [name] β.txt';
const left = 'b'.repeat(40);
const right = 'c'.repeat(40);

test.beforeEach(async ({ page }) => installHistoryFixture(page));

test('a rename row opens each exact parent revision and restores focus without navigating history', async ({ page }) => {
  const child = await page.evaluate(({ path, left, right, leftPath, rightPath }) => {
    const state = (window as any).__historyFixture;
    const native = (window as any).__TAURI_INTERNALS__;
    const invoke = native.invoke;
    native.invoke = (command: string, args: any) => {
      if (['inspect_file_history_parents', 'read_repository_file_text', 'inspect_file_media'].includes(command)) {
        state.calls.push({ command, args });
        if (command === 'inspect_file_history_parents') return Promise.resolve([
          { oid: left, state: { kind: 'present', path: leftPath } },
          { oid: right, state: { kind: 'present', path: rightPath } },
        ]);
        if (command === 'read_repository_file_text') return Promise.resolve(`bytes from ${args.oid}:${args.path}`);
        const side = { label: 'Revision', path: args.request.path, state: 'text', size: '20', oid: args.request.context.oid };
        return Promise.resolve({ before: { ...side, state: 'absent' }, after: side });
      }
      return invoke(command, args);
    };
    void state.app.openTrackedFileInsight(path, 'history');
    return state.oldOid;
  }, { path, left, right, leftPath, rightPath });
  const pane = page.getByRole('region', { name: 'File history', exact: true });
  const row = pane.getByRole('article').filter({ hasText: 'Older than every loaded graph page' });
  await row.getByRole('button', { name: 'Parent versions' }).press('Enter');
  for (const [index, oid, parentPath] of [[1, left, leftPath], [2, right, rightPath]] as const) {
    const open = row.getByRole('button', { name: `Open parent ${index} · ${parentPath}` });
    await open.press('Enter');
    const dialog = page.getByRole('dialog', { name: parentPath, exact: true });
    await expect(dialog.getByRole('region', { name: 'Read-only revision text' })).toContainText(`bytes from ${oid}:${parentPath}`);
    await expect(dialog.getByRole('button', { name: 'Edit working copy' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Compare with external program' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close file content' }).press('Enter');
    await expect(open).toBeFocused();
  }
  const calls = await page.evaluate(() => (window as any).__historyFixture.calls);
  expect(calls.filter((call: any) => call.command === 'inspect_file_history_parents')).toMatchObject([
    { args: { oid: child, path } },
  ]);
  expect(calls.filter((call: any) => call.command === 'read_repository_file_text')).toMatchObject([
    { args: { oid: left, path: leftPath } }, { args: { oid: right, path: rightPath } },
  ]);
  expect(calls.filter((call: any) => call.command === 'inspect_file_media')).toMatchObject([
    { args: { request: { context: { kind: 'revision', oid: left }, path: leftPath } } },
    { args: { request: { context: { kind: 'revision', oid: right }, path: rightPath } } },
  ]);
  expect(calls.some((call: any) => call.command === 'inspect_commit_file')).toBe(false);
});

test('the pinned diff revision distinguishes absent files from unavailable parents and retires a late lookup', async ({ page }) => {
  const revision = await page.evaluate(({ path, left, right }) => {
    const state = (window as any).__historyFixture;
    const native = (window as any).__TAURI_INTERNALS__;
    const invoke = native.invoke;
    native.invoke = (command: string, args: any) => {
      if (command !== 'inspect_file_history_parents') return invoke(command, args);
      state.calls.push({ command, args });
      return new Promise(resolve => {
        state.resolveParents = () => resolve([
          { oid: left, state: { kind: 'absent' } },
          { oid: right, state: { kind: 'unavailable' } },
        ]);
      });
    };
    void state.app.openTrackedFileInsight(path, 'history');
    return state.app.git.repository().headOid;
  }, { path, left, right });
  const pane = page.getByRole('region', { name: 'File history', exact: true });
  const anchor = pane.locator('.parent-anchor');
  const control = anchor.getByRole('button', { name: 'Parent versions' });
  await control.press('Enter');
  const loading = anchor.getByRole('status', { name: '' });
  await expect(loading).toHaveText('Finding parent versions…');
  await page.evaluate(() => (window as any).__historyFixture.resolveParents());
  await expect(anchor).toContainText('File absent');
  await expect(anchor).toContainText('Commit not available locally');
  await expect(anchor.getByRole('button', { name: /^Open parent / })).toHaveCount(0);
  await control.press('Enter');
  await control.press('Enter');
  await expect(loading).toHaveText('Finding parent versions…');
  const reload = pane.getByRole('button', { name: 'Reload file history' });
  // Deliver the old reply immediately after the reload handler, before the next render.
  await reload.evaluate(button => button.addEventListener('click', () => {
    (window as any).__historyFixture.resolveParents();
  }, { once: true }));
  await reload.click();
  await expect(control).toHaveAttribute('aria-expanded', 'false');
  await expect(anchor).not.toContainText('File absent');
  const calls = await page.evaluate(() => (window as any).__historyFixture.calls);
  const lookups = calls.filter((call: any) => call.command === 'inspect_file_history_parents');
  expect(lookups).toMatchObject([{ args: { oid: revision, path } }, { args: { oid: revision, path } }]);
  expect(calls).toContainEqual({ command: 'cancel_git_operation', args: { operationId: lookups[1].args.operationId } });
});

test('opens the literal historical row as read-only content and never substitutes a deleted path', async ({ page }) => {
  const historicalPath = 'renamed in history [literal] β.txt';
  const deletedPath = 'deleted then reused.txt';
  await page.evaluate(({ path, historicalPath, deletedPath }) => {
    const state = (window as any).__historyFixture;
    const native = (window as any).__TAURI_INTERNALS__;
    const invoke = native.invoke;
    native.invoke = (command: string, args: any) => {
      if (command === 'inspect_file_history_page') return Promise.resolve({
        entries: [
          { ...state.entry, path: historicalPath, previousPath: path, status: 'R100' },
          { ...state.entry, oid: state.parentOid, subject: 'Removed old file', path: deletedPath, previousPath: null, status: 'D' },
        ], cursor: null, complete: true,
      });
      if (command === 'inspect_file_media' || command === 'read_repository_file_text') {
        state.calls.push({ command, args });
        if (command === 'read_repository_file_text') return Promise.resolve(`bytes from ${args.oid}:${args.path}`);
        const side = { label: 'Revision', path: args.request.path, state: 'text', size: '20', oid: args.request.context.oid };
        return Promise.resolve({ before: { ...side, state: 'absent' }, after: side });
      }
      return invoke(command, args);
    };
    void state.app.openTrackedFileInsight(path, 'history');
  }, { path, historicalPath, deletedPath });

  const pane = page.getByRole('region', { name: 'File history', exact: true });
  const removed = pane.getByRole('article').filter({ hasText: 'Removed old file' });
  await expect(pane.getByRole('button', { name: 'Reveal working file in file manager', exact: true })).toHaveCount(0);
  await expect(removed).toContainText('Absent at this revision');
  await expect(removed.getByRole('button', { name: 'Open historical version' })).toHaveCount(0);
  await expect(removed.getByRole('button', { name: 'Parent versions' })).toBeVisible();

  const open = pane.getByRole('article').filter({ hasText: historicalPath })
    .getByRole('button', { name: 'Open historical version' });
  await open.press('Enter');
  const preview = page.getByRole('dialog', { name: historicalPath, exact: true });
  const oid = 'a'.repeat(40);
  await expect(preview).toContainText(`Revision ${oid.slice(0, 12)}`);
  await expect(preview.getByRole('region', { name: 'Read-only revision text' })).toContainText(`bytes from ${oid}:${historicalPath}`);
  await expect(preview.getByRole('button', { name: 'Edit working copy' })).toHaveCount(0);
  await expect(preview.getByRole('button', { name: 'Compare with external program' })).toHaveCount(0);
  await preview.getByRole('button', { name: 'Close file content' }).press('Enter');
  await expect(open).toBeFocused();
  const calls = await page.evaluate(() => (window as any).__historyFixture.calls);
  expect(calls.filter((call: any) => call.command === 'read_repository_file_text')).toMatchObject([
    { args: { oid, path: historicalPath } },
  ]);
  expect(calls.filter((call: any) => call.command === 'inspect_file_media')).toMatchObject([
    { args: { request: { context: { kind: 'revision', oid }, path: historicalPath, previousPath: null } } },
  ]);
  expect(calls.some((call: any) => call.command === 'inspect_commit_file')).toBe(false);
});

test('reveals only the working context path and reports a stale or absent file without retrying elsewhere', async ({ page }) => {
  const workingPath = 'present working [literal], β.txt';
  const repoId = await page.evaluate(path => {
    const state = (window as any).__historyFixture;
    const native = (window as any).__TAURI_INTERNALS__;
    const invoke = native.invoke;
    native.invoke = (command: string, args: any) => {
      if (command === 'reveal_working_file') {
        state.calls.push({ command, args });
        return Promise.reject({ kind: 'fileContentRefused', message: 'The selected file is no longer available in this checkout.' });
      }
      return invoke(command, args);
    };
    const app = state.app;
    app.changesOpen.set(true);
    app.git.workingTreeFileDiff.set({ path, previousPath: null, staged: false,
      patch: '@@ -1 +1 @@\n-older\n+working\n', truncated: false });
    app.openDiffViewer();
    return app.git.activeRepositoryId();
  }, workingPath);
  await page.getByRole('group', { name: 'File view', exact: true })
    .getByRole('button', { name: 'History', exact: true }).click();
  const pane = page.getByRole('region', { name: 'File history', exact: true });
  const action = pane.getByRole('button', { name: 'Reveal working file in file manager', exact: true });
  await expect(action).toBeEnabled();
  await action.press('Enter');
  await expect(pane.getByRole('alert')).toContainText('The selected file is no longer available in this checkout.');
  const calls = await page.evaluate(() => (window as any).__historyFixture.calls);
  expect(calls.filter((call: any) => call.command === 'reveal_working_file')).toEqual([
    { command: 'reveal_working_file', args: { repoId, path: workingPath } },
  ]);
  expect(calls.some((call: any) => call.command === 'open_repository_in_file_manager')).toBe(false);
});
