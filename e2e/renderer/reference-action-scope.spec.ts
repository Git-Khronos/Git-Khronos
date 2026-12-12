import { expect, test } from '@playwright/test';
import { openPreviewRepository } from './preview-repository-ready';

const actions = ['push-tag', 'delete-tag', 'delete-remote-tag', 'delete-remote-branch', 'rename-tag', 'rename-remote-branch'];
const writes = ['transport_reference', 'manage_reference', 'rename_reference'];

test.beforeEach(async ({ page }) => {
  await openPreviewRepository(page, page.locator('#unstaged-files-list'));
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    const repository = git.repository();
    const state: any = { app, git, repository, calls: [] };
    (window as any).__refScope = state;
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
    (window as any).__TAURI_INTERNALS__ = { invoke: (command: string, args: any) => {
      state.calls.push({ command, args });
      if (command === state.hold) return new Promise(resolve => { state.finish = () => resolve(command === 'preview_remote_tag' ? 'b'.repeat(40) : repository); });
      if (command === 'preview_remote_tag') return Promise.resolve('b'.repeat(40));
      if (command === 'refresh_repository_status') return Promise.resolve(repository.status);
      return Promise.resolve(repository);
    } };
    state.open = (action: string) => {
      const request = { action, repositoryId: repository.id, repositoryPath: repository.path,
        checkoutVisit: git.activeRepositoryReadScope(),
        name: action.includes('branch') ? 'feature/search' : 'v0.1.0', oid: 'a'.repeat(40), remote: 'origin', returnFocus: null };
      app.referenceAction.set(request); return request;
    };
    state.change = (kind: string) => {
      if (kind === 'revisit') {
        const other = { ...repository, id: 'ref-revisit', path: '/owned/ref-revisit' };
        git.repositories.update((items: any[]) => [...items, other]);
        git.activateRepository(other.id);
        git.activateRepository(repository.id);
      } else if (kind === 'repository') {
        const other = { ...repository, id: 'ref-scope-B', path: '/owned/ref-scope-B' };
        git.repositories.update((items: any[]) => [...items, other]); git.activeRepositoryId.set(other.id);
      } else git.repositories.update((items: any[]) => items.map(item => item.id === repository.id ? { ...item, path: '/owned/ref-path-replacement' } : item));
    };
  });
});

async function open(page: import('@playwright/test').Page, action: string) {
  await page.evaluate(action => (window as any).__refScope.open(action), action);
  const dialog = page.locator('gk-reference-action-dialog [role=alertdialog]');
  await expect(dialog).toBeVisible();
  await page.evaluate(action => {
    const component = (window as any).ng.getComponent(document.querySelector('gk-reference-action-dialog'));
    if (action.startsWith('rename')) component.newName.set('owned-renamed-reference');
    if (action === 'delete-remote-tag') component.remoteExpected.set('b'.repeat(40));
  }, action);
  await expect(dialog.locator('footer button').last()).toBeEnabled();
  return dialog;
}

for (const action of actions) {
  for (const change of ['path', 'revisit']) {
    test(`${action} refuses a checkout ${change} before effects run`, async ({ page }) => {
      const dialog = await open(page, action);
      await dialog.locator('footer button').last().evaluate((confirm, change) => {
        (window as any).__refScope.change(change);
        (confirm as HTMLButtonElement).click();
      }, change);
      expect(await page.evaluate(writes => (window as any).__refScope.calls.filter((call: any) => writes.includes(call.command)), writes)).toEqual([]);
      await expect(dialog).toHaveCount(0);
    });
  }

  test(`${action} still dispatches the valid source-bound action`, async ({ page }) => {
    const dialog = await open(page, action);
    await dialog.locator('footer button').last().click();
    await expect(dialog).toHaveCount(0);
    const calls = await page.evaluate(writes => (window as any).__refScope.calls.filter((call: any) => writes.includes(call.command)), writes);
    expect(calls).toHaveLength(1);
    expect(calls[0].args.repoId).toBe(await page.evaluate(() => (window as any).__refScope.repository.id));
  });
}

test('a tag menu from a retired checkout visit cannot open a new review', async ({ page }) => {
  const opened = await page.evaluate(() => {
    const { app, git, repository, change } = (window as any).__refScope;
    const menu = { kind: 'tag', label: 'v0.1.0', oid: repository.headOid, oids: [repository.headOid],
      repositoryId: repository.id, repositoryPath: repository.path, repositoryVisit: git.activeRepositoryReadScope(),
      x: 100, y: 100 };
    app.actionOverlays.open({ kind: 'context', value: menu });
    change('revisit');
    app.requestReferenceAction('delete-tag', menu);
    return app.referenceAction() !== null;
  });
  expect(opened).toBe(false);
});

for (const action of ['confirm', 'cancel']) {
  test(`outgoing reference ${action} cannot consume a replacement request`, async ({ page }) => {
    await open(page, 'rename-tag');
    await page.evaluate(action => {
      const control = document.querySelector<HTMLButtonElement>(action === 'confirm'
        ? 'gk-reference-action-dialog footer button:last-child' : '[data-reference-cancel]')!;
      (window as any).__refScope.open('rename-tag'); control.click();
    }, action);
    expect(await page.evaluate(writes => (window as any).__refScope.calls.filter((call: any) => writes.includes(call.command)), writes)).toEqual([]);
    await expect(page.locator('gk-reference-action-dialog [role=alertdialog]')).toBeVisible();
  });
}

for (const change of ['repository', 'path']) {
  test(`late remote rename cannot update ${change} reference filters`, async ({ page }) => {
    await page.evaluate(() => { (window as any).__refScope.hold = 'rename_reference'; });
    const dialog = await open(page, 'rename-remote-branch');
    await dialog.locator('footer button').last().click();
    await expect.poll(() => page.evaluate(() => typeof (window as any).__refScope.finish)).toBe('function');
    await page.evaluate(change => {
      const s = (window as any).__refScope; s.change(change);
      s.app.hiddenBranches.set(['refs/remotes/origin/feature/search']); s.app.soloBranches.set(['refs/remotes/origin/feature/search']); s.finish();
    }, change);
    await expect.poll(() => page.evaluate(() => (window as any).__refScope.git.busy())).toBe(false);
    expect(await page.evaluate(() => { const a = (window as any).__refScope.app; return { hidden: a.hiddenBranches(), solo: a.soloBranches() }; }))
      .toEqual({ hidden: ['refs/remotes/origin/feature/search'], solo: ['refs/remotes/origin/feature/search'] });
  });
}

test('reference rename isolates modifier shortcuts but supports explicit Enter', async ({ page }) => {
  const dialog = await open(page, 'rename-tag');
  const field = dialog.getByRole('textbox', { name: 'New name' });
  await expect(field).toBeFocused();
  await expect(dialog).toContainText(await page.evaluate(() => (window as any).__refScope.repository.path));
  await field.press('Control+Enter');
  await field.press('Control+Shift+Enter');
  await field.press('Control+p');
  await expect(dialog).toBeVisible();
  await expect(page.locator('gk-command-palette')).toHaveCount(0);
  expect(await page.evaluate(writes => (window as any).__refScope.calls.filter((call: any) => writes.includes(call.command)), writes)).toEqual([]);
  await field.press('Enter');
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(writes => (window as any).__refScope.calls.filter((call: any) => writes.includes(call.command)).length, writes)).toBe(1);
});

test('late remote-tag read cannot qualify a replacement reference review', async ({ page }) => {
  await page.evaluate(() => { (window as any).__refScope.hold = 'preview_remote_tag'; });
  const dialog = await open(page, 'delete-remote-tag');
  await page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-reference-action-dialog')).remoteExpected.set(null));
  await dialog.getByRole('button', { name: 'Check remote tag', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__refScope.finish)).toBe('function');
  await page.evaluate(() => (window as any).__refScope.open('delete-remote-tag'));
  await expect(dialog.getByRole('button', { name: 'Delete remote reference', exact: true })).toBeDisabled();
  await page.evaluate(() => (window as any).__refScope.finish());
  await expect.poll(() => page.evaluate(() => (window as any).__refScope.git.busy())).toBe(false);
  await expect(dialog.getByRole('button', { name: 'Delete remote reference', exact: true })).toBeDisabled();
  await expect(dialog).toContainText('Check the remote tag before confirming deletion.');
});

test('a canceled remote-tag check does not wait for a history page or refresh the checkout', async ({ page }) => {
  await page.evaluate(() => {
    const w = window as any;
    const state = w.__refScope;
    const { git, repository } = state;
    git.repositories.set([{ ...repository, historyTruncated: true }]);
    const invoke = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = (command: string, args: unknown) => {
      if (command === 'load_more_commits') return new Promise(resolve => {
        state.finishPage = () => resolve({ commits: [], historyTruncated: false });
      });
      if (command === 'preview_remote_tag') {
        state.calls.push({ command, args });
        return Promise.reject({ kind: 'operationCancelled', message: 'Operation canceled' });
      }
      return invoke(command, args);
    };
    void git.loadMoreHistory();
  });
  await expect.poll(() => page.evaluate(() => typeof (window as any).__refScope.finishPage)).toBe('function');
  const dialog = await open(page, 'delete-remote-tag');
  await page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-reference-action-dialog')).remoteExpected.set(null));
  await dialog.getByRole('button', { name: 'Check remote tag', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__refScope.git.activityLogs()
    .find((entry: any) => entry.description === 'Checking selected remote tag')?.status)).toBe('cancelled');
  await expect(dialog.getByRole('button', { name: 'Delete remote reference', exact: true })).toBeDisabled();
  await page.evaluate(() => (window as any).__refScope.finishPage());
  await expect.poll(() => page.evaluate(() => (window as any).__refScope.git.historyLoading())).toBe(false);
  const calls = await page.evaluate(() => (window as any).__refScope.calls.map((call: any) => call.command));
  expect(calls).not.toContain('refresh_repository');
  expect(calls).not.toContain('transport_reference');
});

test('an outgoing reference name field cannot leave text in a replacement review', async ({ page }) => {
  const dialog = await open(page, 'rename-tag');
  await dialog.getByRole('textbox', { name: 'New name' }).fill('v0.1.0');
  await page.evaluate(() => {
    const field = document.querySelector<HTMLInputElement>('#reference-new-name')!;
    (window as any).__refScope.open('rename-tag');
    field.value = 'owned-outgoing-text'; field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(dialog.getByRole('textbox', { name: 'New name' })).toHaveValue('v0.1.0');
});

for (const action of ['rename-tag', 'delete-remote-tag'] as const) {
  test(`${action} consumes the remote object once and requires a fresh check after refusal`, async ({ page }) => {
    const command = action === 'rename-tag' ? 'rename_reference' : 'transport_reference';
    const old = 'b'.repeat(40);
    // A two-sided rename requires local and remote tags to agree. Deletion
    // can explicitly review a different remote object without changing local.
    const rechecked = action === 'rename-tag' ? old : 'c'.repeat(40);
    await page.evaluate(({ action, command, old, rechecked }) => {
      const w = window as any;
      const state = w.__refScope;
      const invoke = w.__TAURI_INTERNALS__.invoke;
      let attempts = 0;
      w.__TAURI_INTERNALS__.invoke = (name: string, args: unknown) => {
        if (name === 'preview_remote_tag') {
          state.calls.push({ command: name, args });
          const reads = state.calls.filter((call: any) => call.command === name);
          return Promise.resolve(reads.length === 1 ? old : rechecked);
        }
        if (name === command && ++attempts === 1) {
          state.calls.push({ command: name, args });
          return Promise.reject({ kind: 'pushRejected', message: 'Remote tag moved: stale info' });
        }
        return invoke(name, args);
      };
      state.open(action);
    }, { action, command, old, rechecked });
    const dialog = page.locator('gk-reference-action-dialog [role=alertdialog]');
    if (action === 'rename-tag') {
      await dialog.getByRole('textbox', { name: 'New name' }).fill('owned-renamed-reference');
      await dialog.getByRole('checkbox', { name: 'Also rename the tag on a remote' }).check();
    }
    const check = dialog.getByRole('button', { name: 'Check remote tag', exact: true });
    const confirm = dialog.getByRole('button', {
      name: action === 'rename-tag' ? 'Rename tag here and on remote' : 'Delete remote reference',
      exact: true,
    });
    await expect(confirm).toBeDisabled();
    await check.click();
    await expect(dialog).toContainText('Expected remote object: ' + old);
    await confirm.click();
    await expect(dialog.getByRole('alert')).toContainText('stale info');
    await expect(check).toBeEnabled();
    await expect(confirm).toBeDisabled();
    await expect(dialog).not.toContainText('Expected remote object:');
    if (action === 'rename-tag') await dialog.getByRole('textbox', { name: 'New name' }).press('Enter');
    else await confirm.evaluate(button => (button as HTMLButtonElement).click());
    const calls = () => page.evaluate(command => (window as any).__refScope.calls
      .filter((call: any) => [command, 'preview_remote_tag'].includes(call.command)), command);
    expect((await calls()).map((call: any) => call.command)).toEqual(['preview_remote_tag', command]);

    await check.click();
    await expect(dialog).toContainText('Expected remote object: ' + rechecked);
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    const dispatched = await calls();
    expect(dispatched.map((call: any) => call.command)).toEqual(['preview_remote_tag', command, 'preview_remote_tag', command]);
    expect(dispatched.filter((call: any) => call.command === command)
      .map((call: any) => action === 'rename-tag' ? call.args.request.remoteObject : call.args.request.expectedOid))
      .toEqual([old, rechecked]);
  });
}
