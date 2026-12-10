import { expect, test, type Page } from '@playwright/test';
import type { StashOverlapReview } from '../../libs/contracts/src/index';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#unstaged-files-list')).toBeVisible({ timeout: 15000 });
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    (window as any).__stashCalls = [];
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
    (window as any).__TAURI_INTERNALS__ = {
      invoke: (command: string, args: any) => {
        (window as any).__stashCalls.push({ command, args });
        if (command === 'refresh_repository_status') return Promise.resolve(git.repository().status);
        if (['stash_selected', 'apply_stash_options', 'branch_from_stash', 'stash_checkout', 'refresh_repository'].includes(command)) {
          return Promise.resolve(git.repository());
        }
        return Promise.reject(new Error(`Unexpected command ${command}`));
      },
    };
  });
});

test('opens advanced stash controls from the toolbar and restores focus', async ({ page }) => {
  const toggle = page.getByRole('button', { name: 'Stash options' });
  await toggle.click();
  const menu = page.getByRole('menu', { name: 'Stash options' });
  await menu.getByRole('menuitem', { name: /Stash with options/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Stash with options' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(toggle).toBeFocused();
});

test('toolbar stash review survives a status refresh during activation without running Git', { tag: '@daily-driver-smoke' }, async ({ page }) => {
  const toggle = page.getByRole('button', { name: 'Stash options' });
  await toggle.click();
  const action = page.getByRole('menuitem', { name: /^Stash with options/ });
  await action.evaluate(button => {
    const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
    button.addEventListener('click', () => {
      const repository = git.repository();
      git.repositories.set([{ ...repository, status: { ...repository.status } }]);
    }, { capture: true, once: true });
  });
  await action.click();
  const dialog = page.getByRole('dialog', { name: 'Stash with options' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(toggle).toBeFocused();
  expect(await page.evaluate(() => (window as any).__stashCalls.filter((call: any) =>
    call.command === 'stash_changes' || call.command === 'stash_selected'))).toEqual([]);
});

for (const invalidation of ['clean status', 'switched checkout'] as const) {
  test(`toolbar stash review refuses ${invalidation} during activation`, async ({ page }) => {
    await page.getByRole('button', { name: 'Stash options' }).click();
    const action = page.getByRole('menuitem', { name: /^Stash with options/ });
    await action.evaluate((button, reason) => {
      const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
      button.addEventListener('click', () => {
        const repository = git.repository();
        if (reason === 'clean status') {
          git.repositories.set([{ ...repository, status: {
            ...repository.status, entryCount: 0, entries: [], staged: 0, unstaged: 0, untracked: 0,
          } }]);
        } else {
          const target = { ...repository, id: 'other-stash-checkout', path: '/owned/other-stash-checkout' };
          git.repositories.set([repository, target]);
          git.activeRepositoryId.set(target.id);
        }
        (window as any).__stashInvalidation = reason;
      }, { capture: true, once: true });
    }, invalidation);
    await action.click();
    expect(await page.evaluate(() => (window as any).__stashInvalidation)).toBe(invalidation);
    await expect(page.getByRole('dialog', { name: 'Stash with options' })).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__stashCalls.filter((call: any) =>
      call.command === 'stash_changes' || call.command === 'stash_selected'))).toEqual([]);
  });
}

test('the keyboard palette opens a non-mutating stash review and returns focus on Escape', async ({ page }) => {
  const opener = page.getByRole('button', { name: 'Command palette', exact: true });
  await opener.focus();
  await opener.press('Enter');
  const search = page.getByRole('combobox', { name: 'Search commands', exact: true });
  await search.fill('stash with options');
  await expect(page.getByRole('option', { name: /^Stash with options/ })).toBeEnabled();
  await search.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Stash with options' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(dialog.getByLabel('Changes to save')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => (window as any).__stashCalls.filter((call: any) =>
    call.command === 'stash_changes' || call.command === 'stash_selected'))).toEqual([]);
});

for (const branch of [false, true]) {
  test(`the palette reviews ${branch ? 'a new branch from' : 'a staged-state apply for'} a specific stash before dispatch`, async ({ page }) => {
    const selectedOid = 'b'.repeat(40);
    await page.evaluate(({ selectedOid, branch }) => {
      const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
      const repo = git.repository();
      git.repositories.set([{ ...repo, stashes: [
        { reference: 'stash@{0}', oid: 'a'.repeat(40), message: 'Latest work' },
        { reference: 'stash@{1}', oid: selectedOid, message: 'Earlier work' },
      ], status: branch ? { ...repo.status, entryCount: 0, entries: [], staged: 0, unstaged: 0, untracked: 0 } : repo.status }]);
    }, { selectedOid, branch });
    const opener = page.getByRole('button', { name: 'Command palette', exact: true });
    await opener.click();
    const search = page.getByRole('combobox', { name: 'Search commands', exact: true });
    await search.fill(branch ? 'create branch from stash@{1}' : 'review applying stash@{1}');
    const option = page.getByRole('option', { name: branch ? /^Create branch from stash@\{1\}/ : /^Review applying stash@\{1\}/ });
    await expect(option).toBeEnabled();
    await search.press('Enter');
    const dialog = page.getByRole('dialog', { name: branch ? 'Create branch from stash' : 'Apply stash' });
    await expect(dialog).toContainText('Earlier work');
    const command = branch ? 'branch_from_stash' : 'apply_stash_options';
    const dispatched = () => page.evaluate(command => (window as any).__stashCalls.filter((call: any) => call.command === command), command);
    expect(await dispatched()).toEqual([]);
    if (branch) await dialog.getByLabel('New branch name').fill('restore-earlier');
    else await dialog.getByLabel('Restore which changes were staged').check();
    await dialog.getByRole('button', { name: branch ? 'Create branch and restore' : 'Apply and keep stash' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(await dispatched()).toEqual([{ command, args: {
      repoId: expect.any(String), reference: 'stash@{1}', expectedOid: selectedOid,
      ...(branch ? { name: 'restore-earlier' } : { restoreIndex: true }),
    } }]);
  });
}

test('a captured palette stash review does not follow a shifted reference or checkout', async ({ page }) => {
  await page.evaluate(() => {
    const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
    git.repositories.set([{ ...git.repository(), stashes: [{ reference: 'stash@{0}', oid: 'a'.repeat(40), message: 'Earlier work' }] }]);
  });
  await page.getByRole('button', { name: 'Command palette', exact: true }).click();
  await page.getByRole('combobox', { name: 'Search commands', exact: true }).fill('review applying stash@{0}');
  await expect(page.getByRole('option', { name: /^Review applying stash@\{0\}/ })).toBeEnabled();
  const result = await page.evaluate(async () => {
    const root = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const palette = (window as any).ng.getComponent(document.querySelector('gk-command-palette'));
    const git = root.git;
    const repo = git.repository();
    const apply = palette.commandActions().find((action: any) => action.stashReview?.action === 'apply');
    git.repositories.set([{ ...repo, stashes: [{ ...repo.stashes[0], oid: 'b'.repeat(40) }] }]);
    await root.runCommand(apply);
    const shifted = root.stashDialog();
    git.repositories.set([{ ...repo, path: '/tmp/other-checkout' }]);
    await root.runCommand(apply);
    return { shifted, otherCheckout: root.stashDialog() };
  });
  expect(result).toEqual({ shifted: null, otherCheckout: null });
  await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
});

test('selected stash options disclose staged state and send only chosen paths', async ({ page }) => {
  const path = 'apps/desktop/src/app/app.component.html';
  const opener = page.getByRole('button', { name: 'Working directory options', exact: true });
  await opener.click();
  await page.getByRole('menuitem', { name: /^Stash with options/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Stash with options' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(dialog.getByLabel('Stash source')).toContainText('main4 changed filesHEAD');
  await expect(dialog.getByRole('button', { name: 'Create stash' })).toHaveClass(/primary/);
  await dialog.getByLabel('Message').fill('Selected work');
  await dialog.getByLabel('Changes to save').selectOption('keep-index');
  await expect(dialog).toContainText('staged contents remain');
  await dialog.getByLabel('Include untracked files').uncheck();
  await dialog.getByText('Choose specific files', { exact: true }).click();
  await dialog.getByLabel('Save only selected files').check();
  await expect(dialog.getByRole('button', { name: 'Create stash' })).toBeDisabled();
  await dialog.getByRole('checkbox', { name: `Stash ${path}`, exact: true }).check();
  expect(await page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).stashDialog().returnFocus
    === document.querySelector('[aria-label="Working directory options"]'))).toBe(true);
  await dialog.getByRole('button', { name: 'Create stash' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__stashCalls.find((call: any) => call.command === 'stash_selected')))
    .toEqual({ command: 'stash_selected', args: { repoId: expect.any(String), expectedHeadOid: expect.stringMatching(/^[0-9a-f]{40,64}$/), options: {
      mode: 'keep-index', includeUntracked: false, paths: [path], message: 'Selected work',
    } } });
  await expect(opener).toBeFocused();
});

test('staged-only mode excludes untracked files and keeps escape inside the workflow', async ({ page }) => {
  await page.getByRole('button', { name: 'Working directory options', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Stash with options/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Stash with options' });
  await dialog.getByLabel('Changes to save').selectOption('staged-only');
  await expect(dialog.getByLabel('Include untracked files')).not.toBeChecked();
  await expect(dialog.getByLabel('Include untracked files')).toBeDisabled();
  await expect(dialog).toContainText('overlapping changes may be refused');
  await dialog.getByRole('button', { name: 'Create stash' }).focus();
  await page.keyboard.press('Tab');
  await expect(dialog.getByLabel('Message')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('stash selections follow the mode and do not send hidden or ineligible paths', async ({ page }) => {
  await page.evaluate(() => {
    const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const repo = git.repository();
    const entries = [
      { path: 'staged.rs', indexStatus: 'M', worktreeStatus: ' ', conflicted: false },
      { path: 'dirty.rs', indexStatus: ' ', worktreeStatus: 'M', conflicted: false },
      { path: 'new notes.txt', indexStatus: '?', worktreeStatus: '?', conflicted: false },
    ];
    git.repositories.update((repos: any[]) => repos.map(item => item.id === repo.id
      ? { ...repo, status: { ...repo.status, entries, entryCount: 3, staged: 1, unstaged: 1, untracked: 1, conflicted: 0 } } : item));
  });
  await page.getByRole('button', { name: 'Working directory options', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Stash with options/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Stash with options' });
  const mode = dialog.getByLabel('Changes to save');
  const untracked = dialog.getByLabel('Include untracked files');
  const create = dialog.getByRole('button', { name: 'Create stash' });
  const dirtyPath = dialog.getByRole('checkbox', { name: 'Stash dirty.rs', exact: true });
  const newPath = dialog.getByRole('checkbox', { name: 'Stash new notes.txt', exact: true });
  const stagedPath = dialog.getByRole('checkbox', { name: 'Stash staged.rs', exact: true });
  await dialog.getByText('Choose specific files', { exact: true }).click();
  await dialog.getByLabel('Save only selected files').check();
  await dialog.getByRole('button', { name: 'Select all eligible files' }).click();
  await expect(dialog).toContainText('3 of 3 eligible files selected');
  await untracked.uncheck();
  await expect(newPath).toHaveCount(0);
  await expect(dialog).toContainText('2 of 2 eligible files selected');
  await mode.selectOption('staged-only');
  await expect(dirtyPath).toHaveCount(0);
  await expect(dialog).toContainText('1 of 1 eligible files selected');
  await mode.selectOption('all');
  await expect(untracked).not.toBeChecked();
  await expect(dirtyPath).not.toBeChecked();
  await expect(stagedPath).toBeChecked();
  await dialog.getByRole('button', { name: 'Clear selection' }).click();
  await expect(create).toBeDisabled();
  await mode.selectOption('staged-only');
  await dialog.getByRole('button', { name: 'Select all eligible files' }).click();
  await create.click();
  await expect(dialog).toHaveCount(0);
  const saves = await page.evaluate(() => (window as any).__stashCalls.filter((call: any) => call.command === 'stash_selected'));
  expect(saves).toEqual([{ command: 'stash_selected', args: { repoId: expect.any(String), expectedHeadOid: expect.stringMatching(/^[0-9a-f]{40,64}$/), options: {
    mode: 'staged-only', includeUntracked: false, paths: ['staged.rs'], message: '',
  } } }]);
});

test('select all in a partial stash list explicitly saves only loaded files', async ({ page }) => {
  await page.evaluate(() => {
    const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const repo = git.repository();
    git.repositories.update((repos: any[]) => repos.map(item => item.id === repo.id ? {
      ...repo, status: { ...repo.status, entriesTruncated: true, entryCount: 2000,
        staged: 0, unstaged: 2000, untracked: 0, conflicted: 0,
        entries: [{ path: 'loaded.txt', indexStatus: ' ', worktreeStatus: 'M', conflicted: false }] },
    } : item));
  });
  await page.getByRole('button', { name: 'Stash options', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Stash with options/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Stash with options' });
  await dialog.getByText('Choose specific files', { exact: true }).click();
  await dialog.getByLabel('Save only selected files').check();
  await dialog.getByRole('button', { name: 'Select all loaded eligible files', exact: true }).click();
  await expect(dialog.getByRole('checkbox', { name: 'Stash loaded.txt', exact: true })).toBeChecked();
  await expect(dialog).toContainText('1 of 1 loaded eligible files selected');
  const filter = dialog.getByRole('searchbox', { name: 'Filter files to stash' });
  await filter.fill('missing');
  await expect(dialog.getByRole('checkbox', { name: 'Stash loaded.txt', exact: true })).toHaveCount(0);
  await expect(dialog).toContainText('1 of 1 loaded eligible files selected');
  await filter.press('Escape');
  await expect(filter).toHaveValue('');
  await expect(dialog.getByRole('checkbox', { name: 'Stash loaded.txt', exact: true })).toBeChecked();
  await filter.fill('missing');
  await dialog.getByRole('button', { name: 'Create stash' }).click();
  await expect(dialog).toHaveCount(0);
  const saves = await page.evaluate(() => (window as any).__stashCalls.filter((call: any) => call.command === 'stash_selected'));
  expect(saves).toEqual([{ command: 'stash_selected', args: { repoId: expect.any(String), expectedHeadOid: expect.stringMatching(/^[0-9a-f]{40,64}$/), options: {
    mode: 'all', includeUntracked: true, paths: ['loaded.txt'], message: '',
  } } }]);
});

for (const moveFocus of [false, true]) {
  test(`loading more stash files preserves the selection and ${moveFocus ? 'does not steal' : 'returns'} keyboard focus`, async ({ page }) => {
    await page.evaluate(() => {
      const w = window as any;
      const { git } = w.ng.getComponent(document.querySelector('gk-app'));
      const repo = git.repository();
      const entry = (path: string) => ({ path, indexStatus: ' ', worktreeStatus: 'M', conflicted: false });
      const status = { ...repo.status, entriesTruncated: true, entryCount: 2,
        staged: 0, unstaged: 2, untracked: 0, conflicted: 0, entries: [entry('first.txt')] };
      git.repositories.update((repos: any[]) => repos.map(item => item.id === repo.id ? { ...repo, status } : item));
      const invoke = w.__TAURI_INTERNALS__.invoke;
      w.__TAURI_INTERNALS__.invoke = (command: string, args: any) => command === 'load_more_changes'
        ? new Promise((resolve, reject) => {
          w.__finishStashPage = () => resolve({
            ...status, entriesTruncated: false, entries: [...status.entries, entry('second.txt')],
          });
          w.__failStashPage = () => reject(new Error('Could not load the next page'));
        })
        : invoke(command, args);
    });
    await page.getByRole('button', { name: 'Stash options', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Stash with options/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Stash with options' });
    await dialog.getByText('Choose specific files', { exact: true }).click();
    const selectedOnly = dialog.getByLabel('Save only selected files');
    await selectedOnly.check();
    const first = dialog.getByRole('checkbox', { name: 'Stash first.txt' });
    const second = dialog.getByRole('checkbox', { name: 'Stash second.txt' });
    await first.check();
    const more = dialog.getByRole('button', { name: 'Load more files to select' });
    await more.press('Enter');
    await expect(dialog.getByRole('button', { name: 'Loading more files…' })).toBeFocused();
    if (!moveFocus) {
      await page.evaluate(() => (window as any).__failStashPage());
      await expect(dialog.getByRole('alert')).toContainText('Could not load the next page');
      await expect(page.locator('gk-error-toast')).toHaveCount(0);
      await expect(first).toBeChecked();
      await expect(more).toBeFocused();
      await more.press('Enter');
      await expect(dialog.getByRole('button', { name: 'Loading more files…' })).toBeFocused();
    }
    if (moveFocus) await first.focus();
    await page.evaluate(() => (window as any).__finishStashPage());
    await expect(moveFocus ? first : selectedOnly).toBeFocused();
    await expect(first).toBeChecked();
    await expect(second).toBeVisible();
    await expect(second).not.toBeChecked();
    const filter = dialog.getByRole('searchbox', { name: 'Filter files to stash' });
    await filter.fill('SECOND');
    await expect(first).toHaveCount(0);
    const matching = dialog.getByRole('button', { name: 'Select matching files', exact: true });
    await matching.click();
    await expect(matching).toBeDisabled();
    await expect(second).toBeChecked();
    await expect(dialog).toContainText('2 of 2 eligible files selected');
    await filter.press('Escape');
    await expect(first).toBeChecked();
    await expect(second).toBeChecked();
    expect(await page.evaluate(() => (window as any).__stashCalls.filter((call: any) => call.command === 'stash_selected'))).toEqual([]);
  });
}

test('apply options restore the index using the selected immutable stash', async ({ page }) => {
  const row = page.locator('.commit-row.stash-row').first();
  await row.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Apply with staged-state options…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Apply stash' });
  await expect(dialog.getByLabel('Restore which changes were staged')).toBeChecked();
  await expect(dialog).toContainText('The stash is kept');
  await dialog.getByRole('button', { name: 'Apply and keep stash' }).click();
  const result = await page.evaluate(() => ({
    call: (window as any).__stashCalls.find((call: any) => call.command === 'apply_stash_options'),
    stash: (window as any).ng.getComponent(document.querySelector('gk-app')).git.repository().stashes[0],
  }));
  expect(result.call).toEqual({ command: 'apply_stash_options', args: {
    repoId: expect.any(String), reference: result.stash.reference, expectedOid: result.stash.oid, restoreIndex: true,
  } });
});

async function openOverlapReview(page: Page) {
  await page.locator('.commit-row.stash-row').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Apply with staged-state options…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Apply stash' });
  const button = dialog.getByRole('button', { name: 'Check for overlapping files' });
  await expect(button).toBeVisible();
  return { dialog, button, region: dialog.getByRole('region', { name: 'Stash overlap review' }) };
}

async function holdOverlapReviews(page: Page) {
  const args = await page.evaluate(() => {
    const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const repo = git.repository();
    // Model checkout refreshes explicitly. Chromium focus and visibility events
    // can otherwise invalidate the held response at arbitrary times.
    (window as any).__refreshOverlapStatus = git.refreshStatusInBackground.bind(git);
    git.refreshStatusInBackground = async () => false;
    const bridge = (window as any).__TAURI_INTERNALS__;
    const original = bridge.invoke;
    (window as any).__overlapRequests = [];
    bridge.invoke = (command: string, args: unknown) => {
      if (command !== 'review_stash_overlap') return original(command, args);
      return new Promise((resolve, reject) => {
        (window as any).__overlapRequests.push({ args, resolve, reject });
      });
    };
    return { repoId: repo.id, reference: repo.stashes[0].reference, expectedOid: repo.stashes[0].oid };
  });
  await expect.poll(() => page.evaluate(() => {
    const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
    return git.liveRefreshes.size;
  })).toBe(0);
  return args;
}

async function replyOverlap(page: Page, index: number, reply: StashOverlapReview) {
  await expect.poll(() => page.evaluate(() => (window as any).__overlapRequests.length)).toBe(index + 1);
  await page.evaluate(({ index, reply }) => (window as any).__overlapRequests[index].resolve(reply), { index, reply });
}

async function expectNoStashWrites(page: Page) {
  const commands = await page.evaluate(() => (window as any).__stashCalls.map((call: { command: string }) => call.command));
  expect(commands.filter((command: string) =>
    /^(apply_stash|pop_stash|stash_|drop_stash|clear_stash|rename_stash|branch_from_stash|stage_|unstage_)/.test(command))).toEqual([]);
}

test('overlap review runs only on request, classifies matching paths and never applies the stash', async ({ page }) => {
  const args = await holdOverlapReviews(page);
  const { dialog, button, region } = await openOverlapReview(page);
  expect(await page.evaluate(() => (window as any).__overlapRequests.length)).toBe(0);
  await button.focus();
  await button.press('Enter');
  await expect(region.getByRole('status')).toContainText('Checking local paths');
  await expect(button).toBeFocused();
  await page.keyboard.press('Enter'); // Repeated activation while checking must not dispatch a second read.
  const reply = { stashOid: args.expectedOid,
    stagedPaths: ['dual.txt', 'index only.txt'], unstagedPaths: ['dual.txt'], untrackedPaths: ['new file.txt'], incomplete: false };
  await replyOverlap(page, 0, reply);
  expect(await page.evaluate(() => (window as any).__overlapRequests.map((item: any) => item.args))).toEqual([args]);
  for (const [label, paths] of [['Staged', reply.stagedPaths], ['Unstaged', reply.unstagedPaths], ['Untracked', reply.untrackedPaths]] as const) {
    await expect(region.getByRole('list', { name: label, exact: true }).getByRole('listitem')).toHaveText(paths);
  }
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expectNoStashWrites(page);
});

test('overlap review distinguishes a partial empty result from a complete empty result', async ({ page }) => {
  const args = await holdOverlapReviews(page);
  const { region, button } = await openOverlapReview(page);
  const empty = { stashOid: args.expectedOid, stagedPaths: [], unstagedPaths: [], untrackedPaths: [] };
  await button.click();
  await replyOverlap(page, 0, { ...empty, incomplete: true });
  await expect(region).toContainText('Partial review');
  await expect(region).not.toContainText('No matching paths found.');
  await button.click();
  await replyOverlap(page, 1, { ...empty, incomplete: false });
  await expect(region).toContainText('No matching paths found.');
  await expect(region).not.toContainText('Partial review');
  await expectNoStashWrites(page);
});

test('late overlap review cannot replace the report in a reopened apply dialog for the same stash', async ({ page }) => {
  const args = await holdOverlapReviews(page);
  const first = await openOverlapReview(page);
  await first.button.click();
  await expect.poll(() => page.evaluate(() => (window as any).__overlapRequests.length)).toBe(1);
  await first.dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(first.dialog).toHaveCount(0);
  const second = await openOverlapReview(page);
  await second.button.click();
  const empty = { stashOid: args.expectedOid, stagedPaths: [], unstagedPaths: [], untrackedPaths: [], incomplete: false };
  await replyOverlap(page, 1, { ...empty, stagedPaths: ['current report.txt'] });
  const list = second.region.getByRole('list', { name: 'Staged', exact: true });
  await expect(list.getByRole('listitem')).toHaveText(['current report.txt']);
  await page.evaluate(async stale => {
    (window as any).__overlapRequests[0].resolve(stale);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, { ...empty, stagedPaths: ['old report.txt'] });
  await expect(list.getByRole('listitem')).toHaveText(['current report.txt']);
  await expect(second.region).not.toContainText('old report.txt');
  await expectNoStashWrites(page);
});

test('a checkout status refresh invalidates an in-flight overlap review without applying anything', async ({ page }) => {
  const args = await holdOverlapReviews(page);
  const { dialog, button, region } = await openOverlapReview(page);
  await button.click();
  await expect.poll(() => page.evaluate(() => (window as any).__overlapRequests.length)).toBe(1);
  await page.evaluate(async () => {
    const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const status = git.repository().status;
    const bridge = (window as any).__TAURI_INTERNALS__;
    const original = bridge.invoke;
    bridge.invoke = (command: string, args: unknown) => command === 'refresh_repository_status'
      ? Promise.resolve({ ...status, unstaged: status.unstaged + 1, entryCount: status.entryCount + 1,
        entries: [...status.entries, { path: 'changed-during-review.txt', indexStatus: ' ', worktreeStatus: 'M', conflicted: false }] })
      : original(command, args);
    await (window as any).__refreshOverlapStatus(git.activeRepositoryId(), true);
  });
  const reply = { stashOid: args.expectedOid, stagedPaths: [], untrackedPaths: [], incomplete: false };
  await replyOverlap(page, 0, { ...reply, unstagedPaths: ['obsolete result.txt'] });
  await expect(dialog).toBeVisible();
  await expect(button).toBeEnabled();
  await expect(dialog).not.toContainText('obsolete result.txt');
  await button.click();
  await replyOverlap(page, 1, { ...reply, unstagedPaths: ['changed-during-review.txt'] });
  await expect(region.getByRole('list', { name: 'Unstaged', exact: true }).getByRole('listitem'))
    .toHaveText(['changed-during-review.txt']);
  await expectNoStashWrites(page);
});

test('overlap review rejects a reply for another stash rather than showing its paths', async ({ page }) => {
  await holdOverlapReviews(page);
  const { button, region } = await openOverlapReview(page);
  await button.click();
  const reply = { stagedPaths: [], untrackedPaths: [], incomplete: false };
  await replyOverlap(page, 0, { ...reply, stashOid: '0'.repeat(40), unstagedPaths: ['other stash.txt'] });
  await expect(region.getByRole('status')).toContainText('The stash changed');
  await expect(region.getByRole('list')).toHaveCount(0);
  await expectNoStashWrites(page);
});

test('stash branch recovery requires a clean working directory', async ({ page }) => {
  await page.locator('.commit-row.stash-row').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Create branch from stash…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create branch from stash' });
  await dialog.getByLabel('New branch name').fill('recover/my-work');
  await expect(dialog.getByRole('button', { name: 'Create branch and restore' })).toBeDisabled();
  await expect(dialog).toContainText('Requires a clean working directory');
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.repositories.update((repos: any[]) => repos.map(repo => ({
      ...repo, status: { ...repo.status, entryCount: 0, entries: [], staged: 0, unstaged: 0, untracked: 0 },
    })));
  });
  await dialog.getByRole('button', { name: 'Create branch and restore' }).click();
  expect(await page.evaluate(() => (window as any).__stashCalls.find((call: any) => call.command === 'branch_from_stash').args.name))
    .toBe('recover/my-work');
});

test('stash-and-switch is explicit and leases both branch tips', async ({ page }) => {
  await page.getByLabel('Local branch feature/partial-staging', { exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Stash changes and checkout…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Stash and switch branch' });
  await expect(dialog).toContainText('does not automatically apply');
  await dialog.getByRole('button', { name: 'Stash and checkout' }).click();
  const args = await page.evaluate(() => (window as any).__stashCalls.find((call: any) => call.command === 'stash_checkout').args);
  expect(args).toMatchObject({ name: 'feature/partial-staging', expectedHead: expect.stringMatching(/^[0-9a-f]{40}$/),
    expectedTarget: expect.stringMatching(/^[0-9a-f]{40}$/) });
});

test('stash entry points explain why an unborn checkout cannot save a stash', async ({ page }) => {
  await page.evaluate(() => {
    const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const active = git.repository();
    git.repositories.update((repositories: any[]) => repositories.map(repository => repository.id === active.id
      ? { ...repository, headOid: null, commits: [] } : repository));
  });
  const reason = 'Create the first commit before stashing changes.';
  const workingTree = page.getByRole('toolbar', { name: 'Working tree actions' });
  const quick = workingTree.getByRole('button', { name: 'Stash all changes' });
  await expect(quick).toBeDisabled();
  await expect(quick).toHaveAttribute('title', reason);
  const toolbarQuick = page.locator('.toolbar-split button.split-main[aria-label="Stash all changes"]');
  await expect(toolbarQuick).toBeDisabled();
  await expect(toolbarQuick).toHaveAttribute('title', reason);

  await page.getByRole('button', { name: 'Stash options', exact: true }).click();
  const toolbar = page.getByRole('menu', { name: 'Stash options' });
  for (const name of [/^Stash all changes/, /^Stash with options/]) {
    const item = toolbar.getByRole('menuitem', { name });
    await expect(item).toBeDisabled();
    await expect(item).toContainText(reason);
  }
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Command palette', exact: true }).click();
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByRole('combobox').fill('stash');
  for (const name of [/^Stash Changes/, /^Stash with options/]) {
    const option = palette.getByRole('option', { name });
    await expect(option).toBeDisabled();
    await expect(option).toContainText(reason);
  }
  expect(await page.evaluate(() => (window as any).__stashCalls.some((call: any) =>
    call.command === 'stash_changes' || call.command === 'stash_selected'))).toBe(false);
});

test('an open stash review cannot submit after the current commit changes', async ({ page }) => {
  const toggle = page.getByRole('button', { name: 'Stash options', exact: true });
  await toggle.click();
  await page.getByRole('menu', { name: 'Stash options' }).getByRole('menuitem', { name: /^Stash with options/ }).click();
  const review = page.getByRole('dialog', { name: 'Stash with options' });
  const create = review.getByRole('button', { name: 'Create stash', exact: true });
  await expect(create).toBeEnabled();
  await review.getByRole('textbox', { name: /Message/ }).fill('Keep this draft during the review');

  await page.evaluate(() => {
    const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const active = git.repository();
    git.repositories.update((repositories: any[]) => repositories.map(repository => repository.id === active.id
      ? { ...repository, headOid: 'f'.repeat(40) } : repository));
  });
  await expect(review.getByRole('status')).toHaveText('The current commit changed. Close this review and reopen it before stashing changes.');
  await expect(create).toBeDisabled();
  await expect(review.getByRole('textbox', { name: /Message/ })).toHaveValue('Keep this draft during the review');
  await review.getByRole('button', { name: 'Cancel' }).click();
  await expect(toggle).toBeFocused();
  expect(await page.evaluate(() => (window as any).__stashCalls.some((call: any) =>
    call.command === 'stash_changes' || call.command === 'stash_selected'))).toBe(false);
});
