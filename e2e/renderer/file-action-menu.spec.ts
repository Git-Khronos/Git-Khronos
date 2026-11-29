import { expect, test } from '@playwright/test';
import { installHistoryFixture } from './history-search-fixture';

test.describe('keyboard file actions', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.app-shell')).toBeVisible();
    await expect(page.locator('.commit-row').first()).toBeVisible();
  });

  test('copies the exact working file path from its keyboard menu and restores focus', async ({ page }) => {
    const path = 'apps/desktop/src/app/app.component.html';
    await page.evaluate(() => {
      (window as any).__fileMenuClipboard = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async (text: string) => { (window as any).__fileMenuClipboard.push(text); },
      } });
    });
    const file = page.getByTitle(`View changes in ${path}`);
    await file.focus();
    await file.press('Shift+F10');
    const menu = page.locator('.file-context-menu[role="menu"]');
    await menu.getByRole('menuitem', { name: 'Copy file path' }).press('Enter');
    expect(await page.evaluate(() => (window as any).__fileMenuClipboard)).toEqual([path]);
    await expect(menu).toHaveCount(0);
    await expect(file).toBeFocused();
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async () => { throw new Error('Clipboard blocked by fixture'); },
      } });
    });
    await file.press('Shift+F10');
    await menu.getByRole('menuitem', { name: 'Copy file path' }).press('Enter');
    await expect(page.getByText('Could not copy the file path. Clipboard access is unavailable.')).toBeVisible();
    await expect(file).toBeFocused();
  });

  test('failed keyboard discard preview leaves focus on its file', async ({ page }) => {
    await page.evaluate(() => {
      const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
      git.previewDiscard = async () => {
        git.error.set('Discard preview could not be prepared.');
        return null;
      };
    });
    const file = page.getByTitle('View changes in apps/desktop/src/app/app.component.html');
    await file.focus();
    await file.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Discard changes…' }).press('Enter');
    await expect(page.getByText('Discard preview could not be prepared.')).toBeVisible();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(file).toBeFocused();
  });

  test('an older clipboard refusal does not replace newer file-copy feedback', async ({ page }) => {
    await page.evaluate(() => {
      const pending: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];
      (window as any).__fileCopyPending = pending;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: () => new Promise<void>((resolve, reject) => pending.push({ resolve, reject })),
      } });
    });
    const path = 'apps/desktop/src/app/app.component.html';
    const file = page.getByTitle(`View changes in ${path}`);
    const menu = page.locator('.file-context-menu[role="menu"]');
    await file.focus();
    for (let i = 0; i < 2; i += 1) {
      await file.press('Shift+F10');
      await menu.getByRole('menuitem', { name: 'Copy file path' }).press('Enter');
      await expect(file).toBeFocused();
    }
    await page.evaluate(() => {
      const pending = (window as any).__fileCopyPending;
      pending[1].resolve();
      pending[0].reject(new Error('Older clipboard request was refused'));
    });
    await expect(page.locator('[data-git-operation-status]')).toContainText(`Copied file path: ${path}`);
    await expect(page.getByText('Could not copy the file path. Clipboard access is unavailable.')).toHaveCount(0);
  });

  test('opens working-tree and historical file actions from the keyboard', async ({ page }) => {
    const workingFile = page.getByTitle('View changes in apps/desktop/src/app/app.component.html');
    await workingFile.focus();
    await page.keyboard.press('Shift+F10');

    let menu = page.locator('.file-context-menu[role="menu"]');
    await expect(menu.getByRole('menuitem', { name: 'View changes' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Preview file content', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Stage file' })).toBeFocused();
    await menu.getByRole('menuitem', { name: 'Discard changes…' }).press('Enter');
    const discardReview = page.getByRole('alertdialog');
    await expect(discardReview.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(discardReview).toHaveCount(0);
    await expect(workingFile).toBeFocused();

    const viewport = page.viewportSize()!;
    await workingFile.evaluate((element, point) => element.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: point.x,
      clientY: point.y,
    })), { x: viewport.width - 1, y: viewport.height - 1 });
    await expect.poll(async () => {
      const bounds = await menu.boundingBox();
      return bounds ? {
        right: Math.round(bounds.x + bounds.width),
        bottom: Math.round(bounds.y + bounds.height),
      } : null;
    }).toEqual({ right: viewport.width - 8, bottom: viewport.height - 8 });
    await page.keyboard.press('Escape');

    await page.locator('[data-commit-oid="f19b263a8af31408d5f665caf7a5508e108c0fd1"]').click();
    const historicalFile = page.locator('.commit-panel .commit-file').first();
    await expect(historicalFile).toBeVisible();
    await historicalFile.focus();
    await page.keyboard.press('ContextMenu');

    menu = page.locator('.commit-file-context-menu[role="menu"]');
    await expect(menu.getByRole('menuitem', { name: 'View changes' })).toBeFocused();
    const historicalPath = await menu.locator('.context-heading strong').innerText();
    await page.evaluate(() => {
      (window as any).__historicalClipboard = '';
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async (text: string) => { (window as any).__historicalClipboard = text; },
      } });
    });
    await menu.getByRole('menuitem', { name: 'Copy file path' }).press('Enter');
    expect(await page.evaluate(() => (window as any).__historicalClipboard)).toBe(historicalPath);
    await expect(historicalFile).toBeFocused();
    await historicalFile.press('ContextMenu');
    await expect(menu.getByRole('menuitem', { name: 'View changes' })).toBeFocused();
    await page.keyboard.press('End');
    const restore = menu.getByRole('menuitem', { name: /Restore file from this commit/ });
    await expect(restore).toBeFocused();
    await restore.evaluate((item) => {
      if (!(item instanceof HTMLButtonElement)) throw new Error('Expected a historical file menu button.');
      item.click();
      item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    await page.evaluate(() => new Promise(requestAnimationFrame));
    const confirmation = page.getByRole('alertdialog', { name: /app\.component\.html/ });
    await expect(confirmation).toHaveCount(0);
    await expect(historicalFile).toBeFocused();
    await historicalFile.press('ContextMenu');
    await expect(restore).toBeVisible();
    await restore.press('Enter');
    const cancel = confirmation.getByRole('button', { name: 'Cancel' });
    const confirm = confirmation.getByRole('button', { name: /Restore and stage/ });
    await expect(cancel).toBeFocused();
    await expect(confirm).toBeEnabled();
    await page.keyboard.press('Tab');
    await expect(confirm).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(cancel).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(confirmation).toHaveCount(0);
    await expect(historicalFile).toBeFocused();
  });
});

test.describe('committed file actions', () => {
  test.beforeEach(async ({ page }) => installHistoryFixture(page));

  for (const action of ['history', 'blame'] as const) {
    test(`changed-file menu opens committed ${action} at the source of a staged rename`, async ({ page }) => {
      const original = 'folder/old [literal] β.txt';
      const renamed = 'z-folder/new file.txt';
      const head = await page.evaluate(({ original, renamed }) => {
        const browser = window as any;
        const { app, calls, oldOid } = browser.__historyFixture;
        const repository = app.git.repository();
        const entries = Array.from({ length: 60 }, (_, index) => ({
          path: `changed-${String(index).padStart(2, '0')}.txt`, indexStatus: 'M', worktreeStatus: ' ', conflicted: false,
        }));
        app.git.repositories.set([{ ...repository, status: { ...repository.status, staged: entries.length + 1,
          unstaged: 0, untracked: 0, conflicted: 0, entryCount: entries.length + 1, entriesTruncated: false,
          entries: [...entries, { path: renamed, previousPath: original, indexStatus: 'R', worktreeStatus: ' ', conflicted: false }],
        } }]);
        const native = browser.__TAURI_INTERNALS__;
        const invoke = native.invoke;
        native.invoke = (command: string, args: any) => {
          if (command !== 'inspect_file_blame_page') return invoke(command, args);
          calls.push({ command, args });
          return Promise.resolve({ lines: [{ lineNumber: 1, oid: oldOid, authorName: 'Fixture',
            authorEmail: 'fixture@example.test', authoredAt: 1, summary: 'Committed', text: 'before rename', path: original,
          }], nextLine: null });
        };
        return repository.headOid;
      }, { original, renamed });
      const list = page.getByRole('region', { name: 'Staged files', exact: true });
      await list.press('End');
      const row = page.getByRole('button', { name: `View staged changes in ${renamed}`, exact: true });
      await expect(row).toBeInViewport();
      const scrollTop = await list.evaluate(element => element.scrollTop);
      expect(scrollTop).toBeGreaterThan(0);
      await row.press('Shift+F10');
      const menu = page.locator('.file-context-menu[role="menu"]');
      const inspect = menu.getByRole('menuitem', { name: action === 'history' ? 'View committed file history' : 'Blame committed file' });
      await expect(inspect).toHaveAttribute('title', `${original} at ${head.slice(0, 8)}`);
      await inspect.press('Enter');
      const pane = page.getByRole('region', { name: action === 'history' ? 'File history' : 'File blame', exact: true });
      await expect(pane).toContainText(original);
      const expectedCommand = action === 'history' ? 'inspect_file_history_page' : 'inspect_file_blame_page';
      await expect.poll(() => page.evaluate(command => (window as any).__historyFixture.calls.find((entry: any) =>
        entry.command === command)?.args, expectedCommand)).toMatchObject({ path: original, revision: head });
      expect(await page.evaluate(() => (window as any).__historyFixture.calls.some((entry: any) =>
        ['inspect_working_tree_file', 'stage_path', 'unstage_path'].includes(entry.command)))).toBe(false);
      await page.getByRole('button', { name: 'Back to changed files' }).press('Enter');
      await expect(row).toBeFocused();
      await expect.poll(() => list.evaluate(element => element.scrollTop)).toBe(scrollTop);
    });
  }

  test('changed-file rename menu copies the old and new literal paths separately', async ({ page }) => {
    const original = 'src/old [literal] β.txt';
    const renamed = 'src/new name.txt';
    await page.evaluate(({ original, renamed }) => {
      const browser = window as any;
      const { app } = browser.__historyFixture;
      const repository = app.git.repository();
      app.git.repositories.set([{ ...repository, status: { ...repository.status, staged: 1, unstaged: 0,
        untracked: 0, conflicted: 0, entryCount: 1, entriesTruncated: false,
        entries: [{ path: renamed, previousPath: original, indexStatus: 'R', worktreeStatus: ' ', conflicted: false }],
      } }]);
      browser.__renameClipboard = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async (value: string) => browser.__renameClipboard.push(value),
      } });
    }, { original, renamed });
    const row = page.getByRole('button', { name: `View staged changes in ${renamed}`, exact: true });
    for (const label of ['Copy previous file path', 'Copy file path']) {
      await row.press('Shift+F10');
      const heading = page.getByRole('menu').locator('.context-heading');
      await expect(heading.getByText(renamed, { exact: true })).toHaveAttribute('title', renamed);
      await expect(heading.getByText(`Previous: ${original}`, { exact: true })).toHaveAttribute('title', original);
      await page.getByRole('menuitem', { name: label, exact: true }).press('Enter');
      await expect(row).toBeFocused();
    }
    expect(await page.evaluate(() => (window as any).__renameClipboard)).toEqual([original, renamed]);
  });

  test('historical rename menu copies its previous path without selecting a new revision', async ({ page }) => {
    const original = 'src/old [literal] β.txt';
    const renamed = 'src/new name.txt';
    const oid = await page.evaluate(({ original, renamed }) => {
      const browser = window as any;
      const { app } = browser.__historyFixture;
      const head = app.git.repository().headOid;
      const native = browser.__TAURI_INTERNALS__;
      const invoke = native.invoke;
      native.invoke = (command: string, args: any) => command === 'inspect_commit'
        ? Promise.resolve({ oid: args.oid, message: 'Rename', signature: { status: 'unsigned' }, filesTruncated: false,
            files: [{ path: renamed, previousPath: original, status: 'R', additions: 1, deletions: 0 }] })
        : invoke(command, args);
      browser.__renameClipboard = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async (value: string) => browser.__renameClipboard.push(value),
      } });
      return head;
    }, { original, renamed });
    await page.locator(`.commit-row[data-commit-oid="${oid}"]`).first().click();
    const row = page.getByRole('button', { name: `Open diff for ${original} renamed to ${renamed}`, exact: true });
    await row.press('Shift+F10');
    const heading = page.getByRole('menu').locator('.context-heading');
    await expect(heading.getByText(renamed, { exact: true })).toHaveAttribute('title', renamed);
    await expect(heading.getByText(`Previous: ${original}`, { exact: true })).toHaveAttribute('title', original);
    await page.getByRole('menuitem', { name: 'Copy previous file path', exact: true }).press('Enter');
    await expect(row).toBeFocused();
    expect(await page.evaluate(() => (window as any).__renameClipboard)).toEqual([original]);
    await expect(page.locator(`.commit-row.selected[data-commit-oid="${oid}"]`)).toBeVisible();
  });

  test('changed files not yet in HEAD do not advertise committed history or blame', async ({ page }) => {
    await page.evaluate(() => {
      const { app } = (window as any).__historyFixture;
      const repository = app.git.repository();
      app.git.repositories.set([{ ...repository, status: { ...repository.status, staged: 1,
        unstaged: 0, untracked: 0, conflicted: 0, entryCount: 1, entriesTruncated: false,
        entries: [{ path: 'newly staged.txt', indexStatus: 'A', worktreeStatus: ' ', conflicted: false }],
      } }]);
    });
    await page.getByRole('button', { name: 'View staged changes in newly staged.txt', exact: true }).press('Shift+F10');
    const menu = page.locator('.file-context-menu[role="menu"]');
    await expect(menu.getByRole('menuitem', { name: 'View changes' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /committed file/ })).toHaveCount(0);
  });

  test('changed-file history refuses a menu opened before HEAD moved', async ({ page }) => {
    const row = page.getByRole('button', { name: 'View changes in apps/desktop/src/app/app.component.html', exact: true });
    await row.press('Shift+F10');
    const history = page.getByRole('menuitem', { name: 'View committed file history' });
    await expect(history).toBeVisible();
    await page.evaluate(() => {
      const { app } = (window as any).__historyFixture;
      const repository = app.git.repository();
      app.git.repositories.set([{ ...repository, headOid: 'b'.repeat(40) }]);
    });
    await history.press('Enter');
    await expect(page.locator('.error-toast')).toContainText('The checkout changed.');
    await expect(row).toBeFocused();
    await expect(page.getByRole('region', { name: 'File history', exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__historyFixture.calls.some((entry: any) =>
      entry.command === 'inspect_file_history_page'))).toBe(false);
  });

  test('returning from committed history focuses the file list if the working row no longer exists', async ({ page }) => {
    const row = page.getByRole('button', { name: 'View changes in apps/desktop/src/app/app.component.html', exact: true });
    await row.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'View committed file history' }).press('Enter');
    await expect(page.getByRole('region', { name: 'File history', exact: true })).toBeVisible();
    await page.evaluate(() => {
      const { app } = (window as any).__historyFixture;
      const repository = app.git.repository();
      const status = { ...repository.status, unstaged: 1, staged: 0, untracked: 0, conflicted: 0,
        entryCount: 1, entriesTruncated: false, entries: [
          { path: 'remaining.txt', indexStatus: ' ', worktreeStatus: 'M', conflicted: false },
        ],
      };
      app.git.repositories.set([{ ...repository, status }]);
    });
    await page.getByRole('button', { name: 'Back to changed files' }).press('Enter');
    const list = page.getByRole('region', { name: 'Unstaged files', exact: true });
    await expect(row).toHaveCount(0);
    await expect(list).toBeFocused();
    await expect(list.getByRole('button', { name: 'View changes in remaining.txt', exact: true })).toBeVisible();
  });
});
