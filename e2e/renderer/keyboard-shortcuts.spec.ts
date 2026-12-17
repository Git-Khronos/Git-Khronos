import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  // The startup shell mounts the workspace shortcut listener asynchronously.
  await expect(page.locator('gk-app .toolbar.workspace-focus-region')).toBeVisible();
});

test('IME composition and AltGr do not dispatch workspace shortcuts', async ({ page }) => {
  const filter = page.getByRole('searchbox', { name: 'Filter changed files' });
  await expect(filter).toBeVisible();
  const result = await filter.evaluate((input) => {
    const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const operations: string[] = [];
    git.remote = (operation: string) => { operations.push(operation); };
    input.focus();
    const press = (init: KeyboardEventInit) => input.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true, cancelable: true, key: 'l', ctrlKey: true, ...init,
    }));
    const composition = press({ isComposing: true });
    const altGr = press({ altKey: true, modifierAltGraph: true });
    const ordinaryShortcut = press({});
    return { composition, altGr, ordinaryShortcut, operations };
  });
  expect(result).toEqual({ composition: true, altGr: true, ordinaryShortcut: false, operations: ['fetch_repository'] });
});

test('editing shortcuts undo and redo text without triggering repository recovery', async ({ page }) => {
  const filter = page.getByRole('searchbox', { name: 'Filter changed files' });
  await expect(filter).toBeVisible();
  await page.evaluate(() => {
    const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const calls: string[] = [];
    (window as any).__shortcutRecoveryCalls = calls;
    git.undoLabel = () => 'Undo Discard Unstaged Changes';
    git.redoLabel = () => 'Redo Discard Unstaged Changes';
    git.undo = () => { calls.push('undo'); };
    git.redo = () => { calls.push('redo'); };
  });
  await filter.focus();
  await page.keyboard.insertText('draft');
  await expect(filter).toHaveValue('draft');
  await page.keyboard.press('Control+z');
  await expect(filter).toHaveValue('');
  await page.keyboard.press('Control+Shift+z');
  await expect(filter).toHaveValue('draft');
  await page.keyboard.press('Control+y');
  expect(await page.evaluate(() => (window as any).__shortcutRecoveryCalls)).toEqual([]);

  await page.getByRole('button', { name: 'Unstaged Files', exact: false }).first().focus();
  await page.keyboard.press('Control+Alt+z');
  await page.keyboard.press('Control+Shift+y');
  expect(await page.evaluate(() => (window as any).__shortcutRecoveryCalls)).toEqual([]);

  await page.keyboard.press('Control+z');
  await page.keyboard.down('Control');
  await page.keyboard.down('z');
  await page.keyboard.down('z'); // Auto-repeat: no second repository mutation.
  await page.keyboard.up('z');
  await page.keyboard.up('Control');
  await page.keyboard.press('Control+y');
  expect(await page.evaluate(() => (window as any).__shortcutRecoveryCalls)).toEqual(['undo', 'undo', 'redo']);
});

test('searches shortcut actions and keys without losing the full reference', async ({ page }) => {
  await page.keyboard.press('Control+/');
  const dialog = page.getByRole('dialog', { name: 'Keyboard Shortcuts' });
  const search = dialog.getByRole('searchbox', { name: 'Search keyboard shortcuts' });

  await expect(dialog).toBeVisible();
  await expect(search).toBeFocused();
  await expect(dialog.getByRole('status')).toHaveText('53 shortcuts');
  await expect(dialog.locator('dt')).toHaveCount(53);
  const sectionNavigation = dialog.getByRole('navigation', { name: 'Shortcut sections' });
  await expect(sectionNavigation).toContainText('Jump to');
  await expect(sectionNavigation.getByRole('button')).toHaveCount(4);

  await sectionNavigation.getByRole('button', { name: 'Navigation' }).click();
  await expect(sectionNavigation.getByRole('button', { name: 'Navigation' })).toHaveAttribute('aria-current', 'location');
  await expect(dialog.getByRole('heading', { name: 'Repository' })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Tabs and view' })).toBeVisible();

  await dialog.locator('.shortcut-groups').evaluate((groups) => {
    groups.scrollTop = groups.scrollHeight;
  });
  await expect(sectionNavigation.getByRole('button', { name: 'Tabs and view' })).toHaveAttribute('aria-current', 'location');

  await search.fill('terminal');
  await expect(dialog.getByRole('status')).toHaveText('4 shortcuts');
  await expect(dialog.locator('dt')).toHaveCount(4);
  const repositoryTerminal = dialog.locator('dl > div').filter({ hasText: 'Repository terminal' });
  await expect(repositoryTerminal.locator('kbd')).toHaveText(['Alt', 'T', 'Ctrl', '`']);
  await expect(dialog.getByRole('button', { name: 'Tabs and view' })).toHaveAttribute('aria-current', 'location');
  await expect(dialog.getByRole('button', { name: 'Repository' })).toHaveCount(0);

  await search.fill('shortcut reference');
  const reference = dialog.locator('dl > div').filter({ hasText: 'Shortcut reference' });
  await expect(reference.locator('kbd')).toHaveText(['Ctrl', '/']);

  await search.fill('repository tab');
  const nextRepository = dialog.locator('dl > div').filter({ hasText: 'Next repository tab' });
  const previousRepository = dialog.locator('dl > div').filter({ hasText: 'Previous repository tab' });
  await expect(nextRepository.locator('kbd')).toHaveText(['Ctrl', 'Tab']);
  await expect(previousRepository.locator('kbd')).toHaveText(['Ctrl', 'Shift', 'Tab']);

  await dialog.getByRole('button', { name: 'Clear shortcut search' }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(dialog.getByRole('status')).toHaveText('53 shortcuts');
});

test('finds exact chords, explains required selections, and keeps terminal bindings separate', async ({ page }) => {
  await page.keyboard.press('Control+/');
  const dialog = page.getByRole('dialog', { name: 'Keyboard Shortcuts' });
  const search = dialog.getByRole('searchbox', { name: 'Search keyboard shortcuts' });
  const row = (name: string) => dialog.locator('dl > div').filter({ hasText: name });

  await search.fill('Control + Shift + T');
  await expect(dialog.getByRole('status')).toHaveText('1 shortcut');
  await expect(row('Reopen closed repository')).toBeVisible();

  await search.fill('Control+F9');
  await expect(dialog.getByRole('status')).toHaveText('1 shortcut');
  await expect(row('New terminal tab')).toContainText('Visible terminal');
  await search.fill('Ctrl+Shift+F9');
  await expect(dialog.getByRole('status')).toHaveText('1 shortcut');
  await expect(row('Close terminal tab')).toBeVisible();
  await expect(dialog.getByText('Shared keys:', { exact: false })).toHaveCount(0);

  await search.fill('Shift+ArrowDown');
  await expect(dialog.getByRole('status')).toHaveText('1 shortcut');
  await expect(row('Extend commit selection')).toContainText('Selection: Focus a commit row');
  await search.fill('Shift+J');
  await expect(row('Follow branch toward parent').locator('kbd')).toHaveText(['Shift', 'J']);
  await search.fill('selection unstaged');
  await expect(row('Stage selected file')).toContainText('Selection: Select an unstaged file in Changes');
  await expect(row('Stage all')).toHaveCount(0);
  await search.fill('Ctrl+5');
  await expect(row('Repository tab 1–9')).toBeVisible();
});

test('the shortcut reference does not dispatch background app commands', async ({ page }) => {
  await page.keyboard.press('Control+/');
  const dialog = page.getByRole('dialog', { name: 'Keyboard Shortcuts' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Control+p');
  await expect(dialog).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Command Palette' })).toHaveCount(0);
  await page.keyboard.press('Control+/');
  await expect(dialog).toBeHidden();
});

test('recovers from no matches and restores focus when closed', async ({ page }) => {
  const opener = page.getByRole('button', { name: /Switch branch, current main/ });
  await opener.focus();
  await page.keyboard.press('Control+/');

  const dialog = page.getByRole('dialog', { name: 'Keyboard Shortcuts' });
  const search = dialog.getByRole('searchbox', { name: 'Search keyboard shortcuts' });
  await search.fill('no-such-shortcut-value');
  await expect(dialog.getByText('No matching shortcuts')).toBeVisible();
  await expect(dialog.getByRole('status')).toHaveText('0 shortcuts');

  await dialog.getByRole('button', { name: 'Clear search' }).click();
  await expect(search).toBeFocused();
  await expect(dialog.locator('dt')).toHaveCount(53);

  await search.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test('keeps keyboard focus inside the shortcut dialog', async ({ page }) => {
  await page.keyboard.press('Control+/');
  const dialog = page.getByRole('dialog', { name: 'Keyboard Shortcuts' });
  const search = dialog.getByRole('searchbox', { name: 'Search keyboard shortcuts' });
  const close = dialog.getByRole('button', { name: 'Close keyboard shortcuts' });

  await search.press('Shift+Tab');
  await expect(close).toBeFocused();
  expect(await close.evaluate(button => !button.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Unidentified', code: 'Tab', shiftKey: true, bubbles: true, cancelable: true,
  })))).toBe(true);
  await expect(dialog.getByRole('button', { name: 'Tabs and view' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
});

test('cycles visible workspace regions forward and backward with F6', async ({ page }) => {
  await expect(page.locator('.commit-row').first()).toBeVisible();
  const toolbar = page.locator('.toolbar.workspace-focus-region');
  const references = page.locator('#repository-reference-panel');
  const history = page.locator('.history-panel.workspace-focus-region');
  const inspector = page.locator('#repository-commit-panel');

  await page.keyboard.press('F6');
  await expect(toolbar).toBeFocused();
  await page.keyboard.press('F6');
  await expect(references).toBeFocused();
  await page.keyboard.press('F6');
  await expect(history).toBeFocused();
  await page.keyboard.press('F6');
  await expect(inspector).toBeFocused();
  await page.keyboard.press('F6');
  await expect(toolbar).toBeFocused();
  await page.keyboard.press('Shift+F6');
  await expect(inspector).toBeFocused();
});

test('skips collapsed regions and targets the central diff surface', async ({ page }) => {
  await page.setViewportSize({ width: 1050, height: 760 });
  const toolbar = page.locator('.toolbar.workspace-focus-region');
  const history = page.locator('.history-panel.workspace-focus-region');
  const inspector = page.locator('#repository-commit-panel');

  await toolbar.focus();
  await page.keyboard.press('F6');
  await expect(history).toBeFocused();
  await page.keyboard.press('F6');
  await expect(inspector).toBeFocused();

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByText('Persist graph column preferences', { exact: true }).click();
  await inspector.locator('.commit-file').first().click();
  const diff = page.getByRole('region', { name: 'File changes' });
  await expect(diff).toBeVisible();

  await page.locator('#repository-reference-panel').focus();
  await page.keyboard.press('F6');
  await expect(diff).toBeFocused();
});

test('includes the visible terminal and announces the active inspector context', async ({ page }) => {
  const inspector = page.locator('#repository-commit-panel');
  await expect(inspector).toHaveAttribute('aria-label', 'Working directory inspector');

  await page.getByText('Polish repository activity drawer', { exact: true }).click();
  await expect(inspector).toHaveAttribute('aria-label', 'Commit inspector');

  await page.keyboard.press('Alt+T');
  const terminal = page.locator('.terminal-panel:not(.inactive)');
  await expect(terminal).toBeVisible();
  await expect(terminal).toHaveAttribute('aria-label', 'Repository terminals for git-khronos');

  await inspector.focus();
  await page.keyboard.press('F6');
  await expect(terminal).toBeFocused();
  await page.keyboard.press('F6');
  await expect(page.locator('.toolbar.workspace-focus-region')).toBeFocused();

  await terminal.evaluate((panel) => {
    const host = document.createElement('div');
    host.className = 'terminal-host active';
    host.append(document.createElement('textarea'));
    panel.append(host);
  });
  const terminalInput = terminal.locator('.terminal-host.active textarea');
  await inspector.focus();
  await page.keyboard.press('F6');
  await expect(terminalInput).toBeFocused();
  await page.keyboard.press('F6');
  await expect(page.locator('.toolbar.workspace-focus-region')).toBeFocused();
});

test('toggles the repository terminal with both advertised shortcuts', async ({ page }) => {
  const terminal = page.getByLabel('Repository terminals for git-khronos');
  const toggle = page.getByTitle('Open repository terminal (Alt+T or Ctrl+`)');

  await expect(toggle).toHaveAttribute('aria-keyshortcuts', 'Alt+T Control+` Meta+`');
  await page.keyboard.press('Control+Backquote');
  await expect(terminal).toBeVisible();
  await expect(page.getByTitle('Hide repository terminal (Alt+T or Ctrl+`)')).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Control+Backquote');
  await expect(terminal).toBeHidden();
  await page.keyboard.press('Alt+T');
  await expect(terminal).toBeVisible();
});

test('text field Home and End shortcuts edit the field without selecting graph commits', async ({page}) => {
  await expect(page.locator('.commit-row').first()).toBeVisible();
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    app.selectedCommit.set(app.git.repository().headOid);
  });
  const before = await page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).selectedCommit());
  const search = page.getByPlaceholder('Filter references');
  await search.fill('main');
  await search.press('Control+Home');
  expect(await search.evaluate((element: HTMLInputElement) => element.selectionStart)).toBe(0);
  await search.press('Control+End');
  expect(await search.evaluate((element: HTMLInputElement) => element.selectionStart)).toBe(4);
  expect(await page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).selectedCommit())).toBe(before);
});

test('remaps from the keyboard, refuses a conflict, survives reload and restores defaults', async ({ page }) => {
  const dialog = page.getByRole('dialog', { name: 'Keyboard Shortcuts', exact: true });
  const palette = page.locator('gk-command-palette');
  await page.keyboard.press('Control+/');
  await dialog.getByRole('button', { name: 'Customize shortcuts' }).press('Enter');
  const edit = dialog.getByRole('button', { name: 'Change shortcut for Command Palette', exact: true });
  await edit.press('Enter');
  const capture = dialog.getByRole('textbox', { name: 'New shortcut for Command Palette', exact: true });
  await expect(capture).toBeFocused();
  const save = dialog.getByRole('button', { name: 'Save shortcut' });
  await capture.press('Control+Shift+F8');
  // press() does not wait for enabled. Until the capture renders, Enter
  // would go to the capture field as a new (unsupported) chord instead.
  await expect(capture).toHaveValue('F8');
  await expect(save).toBeEnabled();
  await save.press('Enter');
  await expect(edit).toBeFocused();
  await expect(dialog.locator('dl > div').filter({ hasText: 'Command Palette' }).locator('kbd')).toHaveText(['Ctrl', 'Shift', 'F8']);
  await expect(page.locator('.command-launcher kbd')).toHaveText('Ctrl Shift F8');
  await expect(page.locator('.command-launcher')).toHaveAttribute('title', 'Command palette (Ctrl+Shift+F8)');
  await expect(page.locator('.command-launcher')).toHaveAttribute('aria-keyshortcuts', 'Control+Shift+F8');

  await dialog.getByRole('button', { name: 'Change shortcut for Fetch all', exact: true }).press('Enter');
  const fetchCapture = dialog.getByRole('textbox', { name: 'New shortcut for Fetch all', exact: true });
  await fetchCapture.press('Control+Shift+i');
  await expect(dialog.getByRole('alert')).toContainText('reserved');
  await expect(save).toBeDisabled();
  await fetchCapture.press('Control+Shift+F8');
  await expect(fetchCapture).toHaveValue('F8');
  await expect(save).toBeEnabled();
  await save.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('Conflicts with Command Palette');
  await fetchCapture.press('Escape');
  await expect(dialog).toBeVisible();

  await page.reload();
  await expect(page.locator('gk-app .toolbar.workspace-focus-region')).toBeVisible();
  const field = page.getByRole('searchbox', { name: 'Filter changed files' });
  await field.fill('draft');
  await field.press('Control+Shift+F8');
  await expect(palette).toBeHidden();
  await expect(field).toHaveValue('draft');

  await page.getByRole('button', { name: 'Unstaged Files', exact: false }).first().focus();
  await page.keyboard.press('Control+p');
  await expect(palette).toBeHidden();
  await page.keyboard.press('Control+Shift+F8');
  await expect(palette).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+/');
  await dialog.getByRole('button', { name: 'Restore all defaults' }).press('Enter');
  await expect(dialog.locator('dl > div').filter({ hasText: 'Command Palette' }).locator('kbd')).toHaveText(['Ctrl', 'P']);
  await expect(page.locator('.command-launcher kbd')).toHaveText('Ctrl P');
  await expect(page.locator('.command-launcher')).toHaveAttribute('title', 'Command palette (Ctrl+P)');
  await expect(page.locator('.command-launcher')).toHaveAttribute('aria-keyshortcuts', 'Control+P Meta+P');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+p');
  await expect(palette).toBeVisible();
});
