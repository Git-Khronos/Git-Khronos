import { expect, test, type Page } from '@playwright/test';
import { openPreviewRepository } from './preview-repository-ready';
import type { CommitDetails } from '../../libs/contracts/src/index';

async function mockRecovery(page: Page, stale = false, loadFailure = false): Promise<void> {
  await openPreviewRepository(page, page.locator('.commit-row[data-commit-oid]').first());
  await page.evaluate(({ stale, loadFailure }) => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
    const repository = git.repository();
    const record = {
      id: '1791408000000000000-12', label: 'hard reset to original base',
      headOid: repository.headOid, snapshotOid: 'b'.repeat(40),
      headReference: 'refs/git-khronos/recovery/1791408000000000000-12-head',
      snapshotReference: 'refs/git-khronos/recovery/1791408000000000000-12-changes',
      restored: false,
    };
    const fixture = { calls: [] as Array<{ command: string; args: any }>, records: [record], stale };
    (window as any).__operationTest = fixture;
    (window as any).__TAURI_INTERNALS__ = {
      invoke: (command: string, args: any) => {
        fixture.calls.push({ command, args });
        if (command === 'preview_reset') return Promise.resolve({
          token: `reset-${args.mode}`, headOid: repository.headOid, headReference: `refs/heads/${repository.status.branch}`,
          targetOid: args.oid, mode: args.mode,
          paths: args.mode === 'soft' ? [] : ['file.txt', 'unloaded/binary.bin'],
        });
        if (command === 'execute_prepared_reset') {
          if (fixture.stale) return Promise.reject({
            kind: 'staleReset', message: 'The working files changed. Nothing was reset. Review a new preview.',
          });
          return Promise.resolve({ ...repository, headOid: repository.commits[1].oid });
        }
        if (command === 'load_reflog') return Promise.resolve({ entries: [], truncated: false });
        if (command === 'load_operation_recoveries') {
          if (loadFailure) return Promise.reject({
            kind: 'invalidRecoveryMetadata', message: 'A saved recovery record could not be read. Inspect recovery storage.',
          });
          return Promise.resolve(fixture.records);
        }
        if (command === 'restore_operation_recovery') {
          fixture.records[0].restored = true;
          return Promise.resolve({ ...repository, status: { ...repository.status, branch: args.branch } });
        }
        if (command === 'forget_operation_recovery') { fixture.records = []; return Promise.resolve(); }
        if (command === 'refresh_repository') return Promise.resolve(git.repository());
        if (command === 'refresh_repository_status') return Promise.resolve(git.repository().status);
        if (command === 'inspect_commit') return Promise.resolve({
          oid: args.oid, message: 'Selected', files: [], filesTruncated: false,
          signature: { status: 'unsigned', signer: null, key: null, fingerprint: null, trust: null },
        } satisfies CommitDetails);
        return Promise.reject(new Error(`Unexpected command ${command}`));
      },
    };
  }, { stale, loadFailure });
}

async function openReset(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Commit actions for Polish repository activity drawer' }).click();
  await page.getByRole('menuitem', { name: 'Reset to this commit…' }).click();
}

async function openRecovery(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Main menu' }).click();
  await page.getByRole('menuitem', { name: /Recovery History/ }).click();
}

test('previews reset modes and executes only the captured native token', async ({ page }) => {
  await mockRecovery(page);
  await openReset(page);
  const dialog = page.getByRole('alertdialog');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(dialog).toContainText('2 index paths affected');
  await dialog.locator('summary').click();
  await expect(dialog).toContainText('unloaded/binary.bin');
  await expect(dialog).toContainText('even after restarting');
  await dialog.getByRole('radio', { name: /Soft/ }).check();
  await expect(dialog).toContainText('0 tracked paths affected');
  await dialog.getByRole('radio', { name: /Hard/ }).check();
  await expect(dialog).toContainText('2 tracked paths affected');
  await dialog.getByRole('button', { name: 'Reset hard', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const calls = await page.evaluate(() => (window as any).__operationTest.calls);
  expect(calls.filter((call: { command: string }) => call.command === 'preview_reset')
    .map((call: { args: { mode: string } }) => call.args.mode)).toEqual(['mixed', 'soft', 'hard']);
  expect(calls.find((call: { command: string }) => call.command === 'execute_prepared_reset')).toEqual({
    command: 'execute_prepared_reset', args: { repoId: expect.any(String), token: 'reset-hard' },
  });
  expect(calls.some((call: { command: string }) => call.command === 'reset_to_commit')).toBe(false);
});

for (const from of ['commit', 'branch'] as const) {
  test(`reviews reset to the selected branch tip from its ${from} menu without integrating`, async ({ page }) => {
    await mockRecovery(page);
    const oid = await page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app'))
      .git.repository().branches.find((branch: any) => !branch.remote && branch.name === 'release').oid);
    const branch = page.getByRole('button', { name: 'Local branch release', exact: true });
    await branch.click();
    const target = from === 'branch' ? branch : page.locator(`.commit-row[data-commit-oid="${oid}"]`);
    await target.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Reset main to release…', exact: true }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('release at');
    await expect(dialog.getByRole('button', { name: 'Reset mixed' })).toBeEnabled();
    if (from === 'branch') {
      // Another checkout at the very same HEAD must not supply a usable token.
      await page.evaluate(() => {
        const backend = (window as any).__TAURI_INTERNALS__;
        const invoke = backend.invoke;
        backend.invoke = async (command: string, args: any) => {
          const value = await invoke(command, args);
          return command === 'preview_reset' ? { ...value, headReference: 'refs/heads/other' } : value;
        };
      });
      await dialog.getByRole('radio', { name: /Hard/ }).check();
      await expect(dialog.getByRole('alert')).toContainText('receiving checkout changed');
      await expect(dialog.getByRole('button', { name: 'Reset hard' })).toBeDisabled();
      await dialog.getByRole('button', { name: 'Cancel' }).click();
    } else {
      await dialog.getByRole('button', { name: 'Reset mixed' }).click();
    }
    await expect(dialog).toHaveCount(0);
    const calls: { command: string; args: any }[] = await page.evaluate(() => (window as any).__operationTest.calls);
    expect(calls.filter(call => call.command === 'preview_reset').map(call => call.args.oid))
      .toEqual(from === 'branch' ? [oid, oid] : [oid]);
    expect(calls.filter(call => call.command === 'execute_prepared_reset').map(call => call.args.token))
      .toEqual(from === 'branch' ? [] : ['reset-mixed']);
    expect(calls.some(call => ['integrate_branch', 'checkout_branch', 'reset_to_commit'].includes(call.command))).toBe(false);
  });
}

test('keeps a failed stale reset open and requires a fresh preview', async ({ page }) => {
  await mockRecovery(page, true);
  await openReset(page);
  const dialog = page.getByRole('alertdialog');
  await dialog.getByRole('button', { name: 'Reset mixed', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Nothing was reset');
  await expect(dialog.getByRole('alert')).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Reset mixed', exact: true })).toBeDisabled();
  await page.evaluate(() => { (window as any).__operationTest.stale = false; });
  await dialog.getByRole('button', { name: 'Review a new preview' }).click();
  await expect(dialog.getByRole('button', { name: 'Reset mixed', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
});

test('a late reset completion cannot clear a replacement review or its preview', async ({ page }) => {
  await mockRecovery(page);
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const [first, second] = app.git.repository().commits;
    (window as any).__openReset = (replacement: boolean) => {
      const commit = replacement ? second : first;
      app.openHistoryConfirmation({ kind: 'reset', oid: commit.oid, oids: [commit.oid],
        label: replacement ? 'Replacement reset' : 'Original reset' });
    };
    app.git.resetPrepared = () => new Promise<void>(resolve => {
      (window as any).__finishReset = resolve;
    });
    (window as any).__openReset(false);
  });
  const review = page.locator('gk-history-review-dialog');
  const confirm = review.getByRole('button', { name: 'Reset mixed', exact: true });
  await confirm.click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__finishReset)).toBe('function');
  await page.evaluate(() => (window as any).__openReset(true));
  await expect(review).toContainText('Replacement reset');
  await expect(confirm).toBeEnabled();
  await page.evaluate(() => (window as any).__finishReset());
  await expect(review).toContainText('Replacement reset');
  await expect(confirm).toBeEnabled();
});

test('reset review leaves history paging independent but execution waits for paging', async ({ page }) => {
  await mockRecovery(page);
  await page.evaluate(() => {
    const w = window as any;
    const { git } = w.ng.getComponent(document.querySelector('gk-app'));
    const repo = git.repository();
    git.repositories.set([{ ...repo, historyTruncated: true }]);
    const invoke = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = (command: string, args: unknown) => {
      if (command !== 'load_more_commits') return invoke(command, args);
      return new Promise(resolve => {
        w.__finishResetHistoryPage = () => resolve({ commits: [], historyTruncated: false });
      });
    };
    void git.loadMoreHistory();
  });
  await expect.poll(() => page.evaluate(() => typeof (window as any).__finishResetHistoryPage)).toBe('function');
  await openReset(page);
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('2 index paths affected');
  await dialog.getByRole('button', { name: 'Reset mixed', exact: true }).click();
  await expect.poll(() => page.evaluate(() => {
    const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
    return git.activityLogs().some((entry: any) => entry.status === 'running' && entry.description === 'Resetting mixed');
  })).toBe(true);
  expect(await page.evaluate(() => (window as any).__operationTest.calls
    .some((call: { command: string }) => call.command === 'execute_prepared_reset'))).toBe(false);
  await page.evaluate(() => (window as any).__finishResetHistoryPage());
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__operationTest.calls
    .filter((call: { command: string }) => call.command === 'execute_prepared_reset'))).toEqual([
    { command: 'execute_prepared_reset', args: { repoId: expect.any(String), token: 'reset-mixed' } },
  ]);
});

test('discovers durable reset captures and restores on an explicitly named clean branch', async ({ page }) => {
  await mockRecovery(page);
  await openRecovery(page);
  const dialog = page.getByRole('dialog', { name: 'Recovery history' });
  const capture = dialog.locator('.operation-capture');
  await expect(capture).toContainText('History and tracked contents');
  await capture.getByRole('button', { name: 'Restore on new branch...' }).click();
  const name = capture.getByLabel('Recovery branch name');
  await expect(name).toBeFocused();
  await name.fill('recovery/original-work');
  await expect(capture.getByRole('button', { name: 'Restore and switch' })).toBeDisabled();
  await expect(capture).toContainText('Save current changes');
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const repository = app.git.repository();
    app.git.repositories.update((repositories: any[]) => repositories.map((item) => item.id === repository.id
      ? { ...item, status: { ...item.status, entryCount: 0, entries: [], staged: 0, unstaged: 0, untracked: 0 } } : item));
  });
  await capture.getByRole('button', { name: 'Restore and switch' }).click();
  await expect(capture).toContainText('Previously restored');
  await expect(dialog.getByRole('button', { name: 'Refresh recovery history' })).toBeFocused();
  const call = await page.evaluate(() => (window as any).__operationTest.calls.find(
    (call: { command: string }) => call.command === 'restore_operation_recovery'));
  expect(call.args).toEqual({ repoId: expect.any(String), id: '1791408000000000000-12', branch: 'recovery/original-work' });
  await dialog.getByRole('button', { name: 'Close', exact: true }).press('Escape');
  await expect(page.getByRole('button', { name: 'Main menu' })).toBeFocused();
  await openRecovery(page);
  await expect(dialog.locator('.operation-capture')).toContainText('Previously restored');
});

test('confirms irreversible capture removal and preserves keyboard focus', async ({ page }) => {
  await mockRecovery(page);
  await openRecovery(page);
  const dialog = page.getByRole('dialog', { name: 'Recovery history' });
  const capture = dialog.locator('.operation-capture');
  await capture.getByRole('button', { name: 'Remove capture...' }).click();
  await expect(capture).toContainText('may become unrecoverable');
  await expect(capture.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await capture.getByRole('button', { name: 'Cancel' }).click();
  await expect(capture.getByRole('button', { name: 'Remove capture...' })).toBeFocused();
  await capture.getByRole('button', { name: 'Remove capture...' }).click();
  await capture.getByRole('button', { name: 'Permanently remove capture' }).click();
  await expect(capture).toHaveCount(0);
  await expect(dialog).toContainText('No saved operation captures');
});

test('shows recovery read failures instead of a success-shaped empty state', async ({ page }) => {
  await mockRecovery(page, false, true);
  await openRecovery(page);
  const dialog = page.getByRole('dialog', { name: 'Recovery history' });
  await expect(dialog.getByRole('alert')).toContainText('could not be read');
  await expect(dialog).not.toContainText('No saved operation captures');
});

test('blocks cross-repository capture actions and focuses the recovery error', async ({ page }) => {
  await mockRecovery(page);
  await openRecovery(page);
  const dialog = page.getByRole('dialog', { name: 'Recovery history' });
  const capture = dialog.locator('.operation-capture');
  await capture.getByRole('button', { name: 'Remove capture...' }).click();
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const other = { ...app.git.repository(), id: 'another-repository', path: '/test/another' };
    app.git.repositories.update((repositories: any[]) => [...repositories, other]);
    app.git.activeRepositoryId.set('another-repository');
  });
  await capture.getByRole('button', { name: 'Permanently remove capture' }).click();
  await expect(dialog.getByRole('alert')).toContainText('active repository changed');
  await expect(dialog.getByRole('alert')).toBeFocused();
  expect(await page.evaluate(() => (window as any).__operationTest.calls.some(
    (call: { command: string }) => call.command === 'forget_operation_recovery'))).toBe(false);
});

test('keeps recovery controls within the dialog at compact desktop sizes', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await mockRecovery(page);
  await openRecovery(page);
  const dialog = page.getByRole('dialog', { name: 'Recovery history' });
  await expect(dialog.getByRole('searchbox', { name: 'Search recovery history' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Restore on new branch...' }).click();
  await expect(dialog.getByLabel('Recovery branch name')).toBeFocused();
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  const close = dialog.getByRole('button', { name: 'Close', exact: true });
  await close.focus();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Close recovery history', exact: true })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(close).toBeFocused();
});

test('cancels the focused recovery review before closing Recovery History', async ({ page }) => {
  await mockRecovery(page);
  await openRecovery(page);
  const dialog = page.getByRole('dialog', { name: 'Recovery history' });
  const search = dialog.getByRole('searchbox');
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    app.git.reflog.set({
      entries: [{
        oid: app.git.repository().headOid, selector: 'HEAD@{0}', subject: 'Before reset',
        authorName: 'Fixture', authorEmail: 'fixture@example.invalid',
      }], truncated: false,
    });
  });
  await search.fill('Before reset');
  const create = dialog.getByRole('button', { name: 'Create branch', exact: true });
  await create.focus();
  await page.keyboard.press('Enter');
  const branchName = dialog.getByLabel('New branch name');
  await expect(branchName).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(branchName).toHaveCount(0);
  await expect(create).toBeFocused();
  await expect(search).toHaveValue('Before reset');

  await search.clear();
  const remove = dialog.getByRole('button', { name: 'Remove capture...' });
  await remove.focus();
  await page.keyboard.press('Enter');
  const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true });
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(cancel).toHaveCount(0);
  await expect(remove).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Main menu', exact: true })).toBeFocused();
  expect(await page.evaluate(() => (window as any).__operationTest.calls.some(
    (call: { command: string }) => ['create_branch_at', 'forget_operation_recovery', 'restore_operation_recovery']
      .includes(call.command)))).toBe(false);
});

test('keeps reflog branch creation scoped to the reviewed repository', async ({ page }) => {
  await mockRecovery(page);
  await openRecovery(page);
  const dialog = page.getByRole('dialog', { name: 'Recovery history' });
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    app.git.reflog.set({
      entries: [{
        oid: app.git.repository().headOid, selector: 'HEAD@{0}', subject: 'Before reset',
        authorName: 'Fixture', authorEmail: 'fixture@example.invalid',
      }], truncated: false,
    });
  });
  await dialog.getByRole('button', { name: 'Create branch', exact: true }).click();
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.repositories.update((repositories: any[]) => [
      ...repositories, { ...git.repository(), id: 'another-repository', path: '/test/another' },
    ]);
    git.activeRepositoryId.set('another-repository');
  });
  await dialog.getByRole('button', { name: /^Create at/ }).click();
  await expect(dialog.getByRole('alert')).toContainText('active repository changed');
  await expect(dialog.getByRole('alert')).toBeFocused();
  expect(await page.evaluate(() => (window as any).__operationTest.calls.some(
    (call: { command: string }) => call.command === 'create_branch_at'))).toBe(false);
});

for (const late of ['success', 'failure'] as const) {
  test(`a late recovery read ${late} does not affect a reopened Recovery History`, async ({ page }) => {
    await mockRecovery(page);
    await page.evaluate(() => {
      const host = window as any;
      const invoke = host.__TAURI_INTERNALS__.invoke;
      let calls = 0;
      host.__TAURI_INTERNALS__.invoke = (command: string, args: any) => {
        if (command !== 'load_operation_recoveries') return invoke(command, args);
        if (++calls > 1) {
          return Promise.resolve(host.__operationTest.records.map((record: any) => ({ ...record, label: 'Current saved capture' })));
        }
        return new Promise((resolve, reject) => {
          host.__finishRetiredRecoveryRead = (fail: boolean) => fail
            ? reject({ message: 'Stale recovery read failure' })
            : resolve(host.__operationTest.records.map((record: any) => ({ ...record, label: 'Retired saved capture' })));
        });
      };
    });
    await openRecovery(page);
    const dialog = page.getByRole('dialog', { name: 'Recovery history' });
    await expect(dialog.getByRole('status')).toContainText('Reading saved captures');
    await expect.poll(() => page.evaluate(() => typeof (window as any).__finishRetiredRecoveryRead)).toBe('function');
    await dialog.getByRole('button', { name: 'Close recovery history', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await openRecovery(page);
    const current = dialog.getByText('Current saved capture', { exact: true });
    await expect(current).toBeVisible();
    await dialog.getByRole('searchbox').fill('Current');
    await page.evaluate(async (fail) => {
      (window as any).__finishRetiredRecoveryRead(fail);
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    }, late === 'failure');
    await expect(current).toBeVisible();
    await expect(dialog.getByRole('searchbox')).toBeFocused();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await expect(page.getByText('Stale recovery read failure')).toHaveCount(0);
  });
}

test('keeps the Recovery History footer reachable in a short window', async ({ page }) => {
  await page.setViewportSize({ width: 660, height: 380 });
  await mockRecovery(page);
  await openRecovery(page);
  const dialog = page.getByRole('dialog', { name: 'Recovery history' });
  const footer = dialog.getByRole('button', { name: 'Close', exact: true });
  await expect(footer).toBeInViewport();
  await expect.poll(() => dialog.locator('.recovery-list').evaluate(
    list => list.scrollHeight > list.clientHeight,
  )).toBe(true);
  await footer.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Main menu', exact: true })).toBeFocused();
});

test('a same-turn Recovery History reopen retires the previous destructive review', async ({ page }) => {
  await mockRecovery(page);
  await openRecovery(page);
  const dialog = page.getByRole('dialog', { name: 'Recovery history' });
  await dialog.getByRole('button', { name: 'Remove capture...' }).click();
  await dialog.getByRole('button', { name: 'Permanently remove capture' }).evaluate((button: HTMLButtonElement) => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    app.closeRecoveryHistory();
    void app.openRecoveryHistory();
    // The previous view is still attached until Angular renders the new visit.
    button.click();
  });
  await expect(dialog.getByRole('button', { name: 'Remove capture...' })).toBeVisible();
  await expect(dialog.getByRole('searchbox')).toBeFocused();
  expect(await page.evaluate(() => (window as any).__operationTest.calls.some(
    (call: { command: string }) => call.command === 'forget_operation_recovery'))).toBe(false);
});
