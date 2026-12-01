import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  // The fixture replaces IPC only after the seeded checkout is ready.
  // A cold WebKit worker can still be on the welcome shell during startup.
  await expect(page.locator('#unstaged-files-list')).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    const repository = git.repository();
    const state: any = { app, git, repository, calls: [], callbacks: new Map(), listeners: new Map(), sequence: 0,
      status: { revision: 1, phase: 'idle', runningVersion: '0.1.6', installedVersion: null,
        packageFormat: 'deb', configured: true, automatic: false, offerId: null, offeredVersion: null,
        notes: '', verified: false, downloadedBytes: 0, totalBytes: null, message: 'Owned updater ready',
        storageError: null, canCheck: true, canDownload: false, canInstall: false, canInspect: false } };
    (window as any).__updates = state;
    (window as any).isTauri = true;
    state.emit = () => {
      for (const [id, listener] of state.listeners) {
        if (listener.event === 'application-update-changed') state.callbacks.get(listener.handler)?.({ event: listener.event, id, payload: { state: state.status } });
      }
    };
    state.replace = (patch: any) => { state.status = { ...state.status, ...patch, revision: state.status.revision + 1 }; state.emit(); };
    (window as any).__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
    (window as any).__TAURI_INTERNALS__ = {
      transformCallback: (callback: any) => { const id = ++state.sequence; state.callbacks.set(id, callback); return id; },
      unregisterCallback: (id: number) => state.callbacks.delete(id),
      invoke: (command: string, args: any) => {
        state.calls.push({ command, args });
        if (command === 'plugin:event|listen') { const id = ++state.sequence; state.listeners.set(id, args); return Promise.resolve(id); }
        if (command === 'plugin:event|unlisten') return Promise.resolve();
        if (command === 'application_update_status') {
          if (state.holdStatus) return new Promise((resolve, reject) => {
            state.finishStatus = (success: boolean, response = state.status) => {
              state.holdStatus = false;
              return success ? resolve(response) : reject({ message: 'Owned status read failure' });
            };
          });
          if (state.rejectStatus) return Promise.reject({ message: 'Owned status read failure' });
          return Promise.resolve(state.status);
        }
        if (command === 'open_external_url') {
          if (state.rejectBrowser) return Promise.reject({ message: 'Owned browser is unavailable' });
          return Promise.resolve();
        }
        if (command === 'set_automatic_application_updates') {
          if (state.rejectSetting) return Promise.reject({ message: 'Owned preference write failure' });
          state.replace({ automatic: args.enabled });
          if (state.loseSettingReply) return Promise.reject({ message: 'Owned response lost; inspect native status' });
          return Promise.resolve(state.status);
        }
        if (command === 'check_application_update') {
          if (state.holdCheck) return new Promise(resolve => {
            state.finishCheck = () => resolve(state.status);
          });
          state.replace({ phase: 'available', offeredVersion: '0.2.0', offerId: 'owned-offer-A',
            notes: '<script>not executable</script>', canDownload: true, message: 'Owned release offered' });
          return Promise.resolve(state.status);
        }
        if (command === 'download_application_update') {
          state.replace({ phase: 'ready', verified: true, downloadedBytes: 1234, totalBytes: 1234,
            canDownload: false, canInstall: true, message: 'Owned verified package ready' });
          return Promise.resolve(state.status);
        }
        if (command === 'install_application_update') {
          state.replace({ phase: 'installing', canInstall: false, canCheck: false, message: 'Owned installer in progress' });
          const finish = () => { state.replace({ phase: 'installed', installedVersion: '0.2.0', message: 'Owned installation confirmed; restart later' }); return state.status; };
          if (state.holdInstall) return new Promise(resolve => { state.finishInstall = () => resolve(finish()); });
          return Promise.resolve(finish());
        }
        if (command === 'refresh_repository_status') return Promise.resolve(repository.status);
        return Promise.resolve(repository);
      },
    };
  });
});

async function open(page: Page, waitForStatus = true) {
  await page.getByRole('button', { name: 'Main menu', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Updates/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Updates', exact: true });
  await expect(dialog).toBeVisible();
  if (waitForStatus) await expect(dialog).toContainText('0.1.6');
  return dialog;
}

test('Updates distinguishes a packaged build from its version without enabling updates', async ({ page }) => {
  const dialog = await open(page);
  await expect(dialog.getByText('Running build ID', { exact: true })).toHaveCount(0);
  await page.evaluate(() => (window as any).__updates.replace({ buildInputId: '2c3d4e5f6789' }));
  await expect(dialog.getByText('Running build ID', { exact: true })).toBeVisible();
  await expect(dialog.getByText('2c3d4e5f6789', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: 'Enable automatic updates' })).not.toBeChecked();
});

test('update diagnostics copy only the reviewed support summary and handle clipboard refusal', async ({ page }) => {
  const dialog = await open(page);
  await page.evaluate(() => {
    const state = (window as any).__updates;
    state.replace({ phase: 'refused', verified: true, offeredVersion: '0.2.0',
      offerId: 'private-offer', notes: 'remote text', installBlocker: '/private/installer',
      installDiagnostic: 'WSL terminal opened, but polkit agent registration failed',
      message: '/private/home', storageError: '/private/storage' });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (value: string) => {
        if (state.denyClipboard) throw new Error('denied');
        state.diagnostics = value;
      },
    } });
  });
  const disclosure = dialog.getByText('Update diagnostics', { exact: true });
  await disclosure.focus();
  await disclosure.press('Enter');
  const summary = dialog.getByLabel('Update status summary');
  const copy = dialog.getByRole('button', { name: 'Copy update diagnostics' });
  await expect(summary).toHaveValue(/Update phase: refused/);
  await page.keyboard.press('Tab');
  await expect(summary).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(copy).toBeFocused();
  await copy.press('Enter');
  await expect(dialog.getByText('Copied update diagnostics.', { exact: true })).toBeVisible();
  const text = await page.evaluate(() => (window as any).__updates.diagnostics);
  expect(text).toBe(await summary.inputValue());
  expect(text).toContain('Install blocker reported: yes');
  expect(text).toContain('Last install diagnostic: WSL terminal opened, but polkit agent registration failed');
  expect(text).not.toMatch(/private|remote text/);
  await page.evaluate(() => { (window as any).__updates.denyClipboard = true; });
  await copy.click();
  await expect(summary).toBeFocused();
  await expect(dialog.getByText(/Could not copy automatically/)).toBeVisible();
});

test('command palette opens Updates without checking or changing consent', async ({ page }) => {
  const origin = page.getByRole('searchbox', { name: 'Filter changed files' });
  await origin.focus();
  await page.keyboard.press('Control+p');
  const palette = page.locator('gk-command-palette');
  await palette.locator('input').fill('check for updates');
  await palette.getByRole('option', { name: /Application Updates/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Updates', exact: true });
  await expect(dialog).toContainText('Owned updater ready');
  for (const theme of ['khronos', 'midnight']) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    await expect(dialog).not.toHaveCSS('box-shadow', 'none');
  }
  await expect(dialog.getByRole('checkbox', { name: 'Enable automatic updates' })).not.toBeChecked();
  const commands = await page.evaluate((): string[] => (window as any).__updates.calls.map((call: any) => call.command));
  expect(commands).not.toContain('check_application_update');
  expect(commands).not.toContain('set_automatic_application_updates');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(origin).toBeFocused();
});

test('update diagnostics show and copy live installer stages while install is pending', async ({ page }) => {
  const dialog = await open(page);
  await dialog.getByText('Update diagnostics', { exact: true }).click();
  await page.evaluate(() => {
    const state = (window as any).__updates;
    state.replace({ phase: 'installing', updateLog: ['[+1s] Launching the WSL authorization terminal'] });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (value: string) => { state.diagnostics = value; },
    } });
  });
  const summary = dialog.getByLabel('Update status summary');
  await expect(summary).toHaveValue(/\[\+1s\] Launching the WSL authorization terminal/);
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeDisabled();
  await page.evaluate(() => {
    (window as any).__updates.replace({ updateLog: [
      '[+1s] Launching the WSL authorization terminal',
      '[+2s] WSL polkit agent registered; waiting for authorization or the installer',
    ] });
  });
  await expect(summary).toHaveValue(/\[\+2s\] WSL polkit agent registered/);
  await dialog.getByRole('button', { name: 'Copy update diagnostics' }).click();
  expect(await page.evaluate(() => (window as any).__updates.diagnostics)).toBe(await summary.inputValue());
});

test('manual check, verify and install work while automatic mode stays off', { tag: '@daily-driver-smoke' }, async ({ page }) => {
  const dialog = await open(page);
  await expect(dialog.getByRole('checkbox', { name: 'Enable automatic updates' })).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await expect(dialog).toContainText('0.2.0');
  await expect(dialog.locator('.notes')).toHaveText(/<script>not executable<\/script>/);
  await expect(dialog.locator('.notes script')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Install verified update', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Download and verify', exact: true }).click();
  await expect(dialog).toContainText('Package signature and signed version verified');
  await dialog.getByRole('button', { name: 'Install verified update', exact: true }).click();
  await expect(dialog).toContainText('Owned installation confirmed');
  await expect(dialog.getByRole('checkbox')).not.toBeChecked();
  expect(await page.evaluate(() => (window as any).__updates.calls.filter((call: any) => ['check_application_update', 'download_application_update', 'install_application_update'].includes(call.command))))
    .toMatchObject([{ command: 'check_application_update' }, { command: 'download_application_update', args: { offerId: 'owned-offer-A' } }, { command: 'install_application_update', args: { offerId: 'owned-offer-A' } }]);
});

test('Tab stays in Updates when a pending action disables the focused control', async ({ page }) => {
  const dialog = await open(page);
  await page.evaluate(() => { (window as any).__updates.holdCheck = true; });
  const check = dialog.getByRole('button', { name: 'Check for updates', exact: true });
  await check.press('Enter');
  await expect(check).toBeDisabled();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
  await dialog.getByRole('button', { name: 'Close', exact: true }).blur();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Browse official releases (opens browser)', exact: true })).toBeFocused();
  await page.evaluate(() => (window as any).__updates.finishCheck());
  await expect(check).toBeEnabled();
});

test('Updates recognizes the WebKitGTK Shift+Tab key when its logical name is unidentified', async ({ page }) => {
  const dialog = await open(page);
  const close = dialog.getByRole('button', { name: 'Close', exact: true });
  const refresh = dialog.getByRole('button', { name: 'Refresh status', exact: true });
  const reverseTab = () => page.evaluate(() => !document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Unidentified', code: 'Tab', shiftKey: true, bubbles: true, cancelable: true,
  })));
  await close.blur();
  expect(await reverseTab()).toBe(true);
  await expect(refresh).toBeFocused();
  await close.focus();
  expect(await reverseTab()).toBe(true);
  await expect(refresh).toBeFocused();
});

test('automatic preference uses confirmed native state and restores the checkbox after refusal', { tag: '@daily-driver-smoke' }, async ({ page }) => {
  const dialog = await open(page);
  const automatic = dialog.getByRole('checkbox', { name: 'Enable automatic updates' });
  await expect(automatic).toHaveAccessibleDescription(
    /Off by default.*downloads and verifies packages.*shortly after enabling or reopening the app.*about every six hours.*installs updates when no Git operation.*system may ask for authorization.*does not stop an installer/,
  );
  await page.evaluate(() => { (window as any).__updates.rejectSetting = true; });
  await automatic.click();
  await expect(dialog).toContainText('Owned preference write failure');
  await expect(automatic).not.toBeChecked();
  await page.evaluate(() => { const s = (window as any).__updates; s.rejectSetting = false; s.loseSettingReply = true; });
  await automatic.click();
  await expect(automatic).toBeChecked();
  await expect(dialog).toContainText('Owned response lost');
  await page.evaluate(() => { (window as any).__updates.loseSettingReply = false; });
  await automatic.click();
  await expect(automatic).not.toBeChecked();
});

test('automatic update consent explains the Windows manual installation requirement', async ({ page }) => {
  await page.evaluate(() => (window as any).__updates.replace({ packageFormat: 'msi' }));
  const dialog = await open(page);
  const automatic = dialog.getByRole('checkbox', { name: 'Enable automatic updates' });
  await expect(automatic).not.toBeChecked();
  await expect(automatic).toHaveAccessibleDescription(
    /Off by default.*downloads and verifies packages.*On Windows, you must install the update yourself\.$/,
  );
});

test('unconfigured publisher trust never exposes an install or automatic opt-in', async ({ page }) => {
  await page.evaluate(() => (window as any).__updates.replace({ phase: 'unconfigured', configured: false,
    canCheck: false, message: 'Owned publisher signing key missing' }));
  const dialog = await open(page);
  await expect(dialog).toContainText('Owned publisher signing key missing');
  await expect(dialog.getByRole('checkbox')).toBeDisabled();
  await expect(dialog.getByRole('checkbox')).toHaveAccessibleDescription(
    /^This build cannot check for or install updates in the app\. Use Browse official releases to find a package and install it manually\.$/,
  );
  await expect(dialog.getByRole('button', { name: 'Check for updates', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Browse official releases (opens browser)', exact: true })).toBeEnabled();
  await expect(dialog.getByRole('button', { name: 'Install verified update', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__updates.calls.filter((call: any) => /^(check|download|install|set_automatic)_application_update/.test(call.command)))).toEqual([]);
});

test('manual release browsing uses the fixed URL without update trust or an installation request', async ({ page }) => {
  const official = 'https://github.com/Git-Khronos/Git-Khronos/releases';
  await page.evaluate(() => {
    const state = (window as any).__updates;
    state.rejectBrowser = true;
    state.replace({ phase: 'unconfigured', configured: false, canCheck: false, message: 'Owned publisher signing key missing',
      notes: 'Untrusted link: https://example.test/another-release' });
  });
  const dialog = await open(page);
  const browse = dialog.getByRole('button', { name: 'Browse official releases (opens browser)', exact: true });
  const calls = () => page.evaluate(() => (window as any).__updates.calls.filter((call: any) =>
    /^(open_external_url|check_application_update|download_application_update|install_application_update|set_automatic_application_updates)$/.test(call.command)));
  expect(await calls()).toEqual([]);
  await browse.focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('Could not open the browser');
  await expect(browse).toBeFocused();
  const address = dialog.getByRole('textbox', { name: 'Official release page address', exact: true });
  await expect(address).toHaveValue(official);
  await expect(address).not.toBeEditable();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Refresh status', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(address).toBeFocused();
  await expect.poll(() => address.evaluate((field: HTMLInputElement) =>
    field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0))).toBe(official);
  const openBrowser = { command: 'open_external_url', args: { url: official } };
  expect(await calls()).toEqual([openBrowser]);
  await page.evaluate(() => { (window as any).__updates.rejectBrowser = false; });
  await browse.click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(address).toHaveCount(0);
  expect(await calls()).toEqual([openBrowser, openBrowser]);
  await expect(dialog.getByRole('checkbox')).not.toBeChecked();
});

test('install remains one-shot and cannot be dismissed before the native outcome', async ({ page }) => {
  const dialog = await open(page);
  await dialog.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await dialog.getByRole('button', { name: 'Download and verify', exact: true }).click();
  await page.evaluate(() => { (window as any).__updates.holdInstall = true; });
  await dialog.getByRole('button', { name: 'Install verified update', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeDisabled();
  await dialog.press('Escape');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Install verified update', exact: true }).evaluate(button => button.click());
  expect(await page.evaluate(() => (window as any).__updates.calls.filter((call: any) => call.command === 'install_application_update'))).toHaveLength(1);
  await page.evaluate(() => (window as any).__updates.finishInstall());
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Main menu', exact: true })).toBeFocused();
});

for (const action of ['install', 'automatic', 'close', 'browse']) {
  test(`outgoing Updates ${action} cannot consume a replacement dialog`, async ({ page }) => {
    const dialog = await open(page);
    await dialog.getByRole('button', { name: 'Check for updates', exact: true }).click();
    await dialog.getByRole('button', { name: 'Download and verify', exact: true }).click();
    await page.evaluate(action => {
      const old = document.querySelector('gk-application-updates-dialog')!;
      const s = (window as any).__updates;
      const request = s.app.applicationUpdatesRequest(); s.app.closeApplicationUpdates(request); s.app.openApplicationUpdates();
      if (action === 'automatic') {
        const checkbox = old.querySelector<HTMLInputElement>('input[type=checkbox]')!; checkbox.checked = true;
        checkbox.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        const labels = { close: 'Close', install: 'Install verified update', browse: 'Browse official releases (opens browser)' };
        [...old.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === labels[action as keyof typeof labels])!.click();
      }
    }, action);
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => (window as any).__updates.calls.filter((call: any) => ['install_application_update', 'set_automatic_application_updates', 'open_external_url'].includes(call.command)))).toEqual([]);
  });
}

test('Updates remains usable at narrow width and contains keyboard focus', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 460, height: 720 });
  const dialog = await open(page);
  await dialog.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await expect(dialog.locator('.notes')).toBeVisible();
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await dialog.getByRole('button', { name: 'Close', exact: true }).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Refresh status', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('updates-narrow.png') });
});

test('manual Updates is available without an open repository and returns focus to its welcome action', async ({ page }) => {
  await page.evaluate(() => { const s = (window as any).__updates; s.git.repositories.set([]); s.git.activeRepositoryId.set(null); });
  const opener = page.getByRole('button', { name: 'Application updates', exact: true });
  await expect(opener).toBeVisible();
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Updates', exact: true });
  await expect(dialog).toContainText('0.1.6');
  await dialog.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await expect(dialog).toContainText('0.2.0');
  await expect(dialog.getByRole('checkbox')).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(opener).toBeFocused();
});

test('unknown-length downloads use indeterminate progress until a native total is known', async ({ page }) => {
  await page.evaluate(() => (window as any).__updates.replace({ phase: 'downloading', downloadedBytes: 4096, totalBytes: null, canCheck: false }));
  const dialog = await open(page);
  const progress = dialog.getByRole('progressbar', { name: 'Update download' });
  await expect(progress).toBeVisible();
  await expect(progress).not.toHaveAttribute('value');
  await expect(progress).toHaveAccessibleDescription('Downloaded 4 KiB');
  await expect(dialog.getByRole('status').filter({ hasText: 'Downloaded' })).toHaveCount(0);
  await page.evaluate(() => (window as any).__updates.replace({ totalBytes: 0 }));
  await expect(progress).not.toHaveAttribute('value');
  await expect(progress).not.toHaveAttribute('max');
  await expect(progress).toHaveAccessibleDescription('Downloaded 4 KiB');
  await page.evaluate(() => (window as any).__updates.replace({ totalBytes: 8192 }));
  await expect(progress).toHaveAttribute('value', '4096');
  await expect(progress).toHaveAttribute('max', '8192');
  await expect(progress).toHaveAccessibleDescription('Downloaded 4 KiB of 8 KiB');
  await page.evaluate(() => (window as any).__updates.replace({ downloadedBytes: 1_048_576, totalBytes: 2_097_152 }));
  await expect(progress).toHaveAccessibleDescription('Downloaded 1.0 MiB of 2.0 MiB');
});

test('failed initial status keeps release browsing and explicit refresh available without update actions', async ({ page }) => {
  await page.evaluate(() => { (window as any).__updates.rejectStatus = true; });
  const dialog = await open(page, false);
  await expect(dialog.getByRole('alert')).toContainText('Native update status could not be read');
  await expect(dialog).not.toContainText('Reading native update status');
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Check for updates', exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: /Browse official releases/ }).click();
  expect(await page.evaluate(() => (window as any).__updates.calls.filter((call: any) => call.command === 'open_external_url')))
    .toEqual([{ command: 'open_external_url', args: { url: 'https://github.com/Git-Khronos/Git-Khronos/releases' } }]);
  await page.evaluate(() => { (window as any).__updates.rejectStatus = false; });
  await dialog.getByRole('button', { name: 'Refresh status', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Check for updates', exact: true })).toBeEnabled();
  await expect(dialog.getByRole('checkbox')).not.toBeChecked();
});

test('release browsing stays usable during a pending status read without stacking more reads', async ({ page }) => {
  await page.evaluate(() => { (window as any).__updates.holdStatus = true; });
  const dialog = await open(page, false);
  await expect(dialog.getByRole('status')).toContainText('Reading native update status');
  await expect.poll(() => page.evaluate(() => typeof (window as any).__updates.finishStatus)).toBe('function');
  await dialog.getByRole('button', { name: 'Refresh status', exact: true }).click();
  await dialog.getByRole('button', { name: /Browse official releases/ }).click();
  expect(await page.evaluate(() => (window as any).__updates.calls.filter((call: any) => call.command === 'application_update_status'))).toHaveLength(1);
  await page.evaluate(() => (window as any).__updates.finishStatus(true));
  await expect(dialog.getByRole('button', { name: 'Check for updates', exact: true })).toBeEnabled();
});

test('unanswered updater status can be retried without its late reply replacing current state', async ({ page }) => {
  await page.clock.install();
  await page.evaluate(() => { (window as any).__updates.holdStatus = true; });
  const dialog = await open(page, false);
  await expect(dialog.getByRole('status')).toContainText('Reading native update status');
  await page.clock.fastForward(7000);
  await expect(dialog.getByRole('alert')).toContainText('did not respond in time');
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await page.clock.fastForward(7000);
  const reads = () => page.evaluate(() => (window as any).__updates.calls
    .filter((call: any) => call.command === 'application_update_status').length);
  expect(await reads()).toBe(1);
  await expect(dialog.getByRole('button', { name: /Browse official releases/ })).toBeEnabled();
  await page.evaluate(() => { (window as any).__updates.holdStatus = false; });
  await dialog.getByRole('button', { name: 'Refresh status', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Check for updates', exact: true })).toBeEnabled();
  await page.evaluate(() => {
    const state = (window as any).__updates;
    state.finishStatus(true, { ...state.status, revision: 90, automatic: true, message: 'Retired updater status' });
  });
  await expect(dialog.getByRole('checkbox')).not.toBeChecked();
  await expect(dialog).not.toContainText('Retired updater status');
  expect(await page.evaluate(() => (window as any).__updates.calls
    .filter((call: any) => /^(check_|install_|download_|set_automatic_)/.test(call.command)))).toEqual([]);
});

test('stale status disables new update actions but still permits disabling automatic mode', async ({ page }) => {
  await page.evaluate(() => (window as any).__updates.replace({
    automatic: true, offerId: 'owned-ready', offeredVersion: '0.2.0', verified: true,
    phase: 'ready', canDownload: true, canInstall: true, message: 'Owned ready status',
  }));
  const dialog = await open(page);
  const indicator = page.locator('.status-update');
  await expect(indicator).toHaveAttribute('aria-label', 'Verified update ready to install v0.2.0');
  const refresh = dialog.getByRole('button', { name: 'Refresh status', exact: true });
  await page.evaluate(() => { (window as any).__updates.rejectStatus = true; });
  await refresh.click();
  const error = dialog.getByRole('alert');
  await expect(error).toContainText('Native update status could not be read');
  await expect(dialog.getByText('Last known status:')).toBeVisible();
  await expect(indicator).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Check for updates', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Download and verify', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Install verified update', exact: true })).toBeDisabled();
  const automatic = dialog.getByRole('checkbox');
  await expect(automatic).toBeEnabled();
  await automatic.click();
  await expect(automatic).not.toBeChecked();
  expect(await page.evaluate(() => (window as any).__updates.calls
    .filter((call: any) => /^(check_|install_|download_|set_automatic_)/.test(call.command))))
    .toEqual([{ command: 'set_automatic_application_updates', args: { enabled: false } }]);

  await refresh.click();
  await expect(error).toContainText('Native update status could not be read');
  await expect(automatic).toBeDisabled();
  await page.evaluate(() => { (window as any).__updates.rejectStatus = false; });
  await refresh.click();
  await expect(error).toHaveCount(0);
  await expect(indicator).toHaveAttribute('aria-label', 'Verified update ready to install v0.2.0');
  await expect(dialog.getByRole('button', { name: 'Install verified update', exact: true })).toBeEnabled();
});

test('a held poll cannot re-enable installation after a native activity update at the same revision', async ({ page }) => {
  await page.evaluate(() => (window as any).__updates.replace({
    offerId: 'owned-ready', offeredVersion: '0.2.0', verified: true, phase: 'ready',
    canCheck: false, canDownload: false, canInstall: true, message: 'Owned verified package ready',
  }));
  const dialog = await open(page);
  const install = dialog.getByRole('button', { name: 'Install verified update', exact: true });
  const refresh = dialog.getByRole('button', { name: 'Refresh status', exact: true });
  await expect(install).toBeEnabled();
  await page.evaluate(() => { (window as any).__updates.holdStatus = true; });
  await refresh.click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__updates.finishStatus)).toBe('function');
  const observed = await page.evaluate(async () => {
    const state = (window as any).__updates;
    const service = (window as any).ng.getComponent(document.querySelector('gk-application-updates-dialog')).updates;
    const earlier = state.status;
    state.status = { ...earlier, canInstall: false, message: 'Owned native Git work started' };
    state.emit();
    state.finishStatus(true, earlier);
    await service.refresh();
    return service.state()?.canInstall;
  });
  expect(observed).toBe(false);
  await expect(dialog).toContainText('Owned native Git work started');
  await expect(install).toBeDisabled();
  expect(await page.evaluate(() => (window as any).__updates.calls
    .some((call: any) => call.command === 'install_application_update'))).toBe(false);

  // Once a new poll starts, it can accept the result of native work finishing
  // even if the updater's model revision has not changed.
  await page.evaluate(() => {
    const state = (window as any).__updates;
    state.status = { ...state.status, canInstall: true, message: 'Owned native Git work finished' };
  });
  await refresh.click();
  await expect(dialog).toContainText('Owned native Git work finished');
  await expect(install).toBeEnabled();
});

test('Updates keeps polling for install eligibility after a timed-out read is superseded by a live event', async ({ page }) => {
  await page.clock.install();
  await page.evaluate(() => (window as any).__updates.replace({
    offerId: 'owned-ready', offeredVersion: '0.2.0', verified: true, phase: 'ready',
    canCheck: false, canInstall: true, message: 'Owned verified package ready',
  }));
  const dialog = await open(page);
  const install = dialog.getByRole('button', { name: 'Install verified update', exact: true });
  await expect(install).toBeEnabled();
  await page.evaluate(() => { (window as any).__updates.holdStatus = true; });
  await dialog.getByRole('button', { name: 'Refresh status', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__updates.finishStatus)).toBe('function');
  await page.evaluate(() => {
    const fixture = (window as any).__updates;
    fixture.status = { ...fixture.status, canInstall: false, installBlocker: 'Wait for active Git work.' };
    fixture.emit();
  });
  await expect(dialog.getByText('Wait for active Git work.')).toBeVisible();
  await expect(install).toBeDisabled();
  await page.evaluate(() => {
    const fixture = (window as any).__updates;
    fixture.holdStatus = false;
    // Git activity ended without another updater event or revision change.
    fixture.status = { ...fixture.status, canInstall: true, installBlocker: null, message: 'Owned Git work finished' };
  });
  await page.clock.fastForward(7000);
  await page.clock.fastForward(1500);
  await expect(dialog).toContainText('Owned Git work finished');
  await expect(install).toBeEnabled();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__updates.calls
    .filter((call: any) => /^(check_|download_|install_|set_automatic_)/.test(call.command)))).toEqual([]);
});

test('Updates explains what blocks a verified package without hiding the earlier installer outcome', async ({ page }) => {
  await page.evaluate(() => (window as any).__updates.replace({
    offerId: 'owned-refused', offeredVersion: '0.2.0', phase: 'refused', verified: true, packageFormat: 'deb',
    canDownload: false, canInstall: false, message: 'The installer was not started.',
    installBlocker: 'Close open Git Khronos terminal sessions before installing the update.',
  }));
  const dialog = await open(page);
  const install = dialog.getByRole('button', { name: 'Install verified update', exact: true });
  const reason = dialog.getByText('Close open Git Khronos terminal sessions before installing the update.', { exact: true });
  await expect(dialog).toContainText('The installer was not started.');
  const authHelp = dialog.getByText(/make sure a polkit authentication agent is running/);
  await expect(authHelp).toHaveCount(0);
  await expect(install).toBeDisabled();
  await expect(reason).toBeVisible();
  await expect(install).toHaveAccessibleDescription(await reason.innerText());

  await page.evaluate(() => (window as any).__updates.replace({ installBlocker: null, canInstall: true }));
  await expect(reason).toHaveCount(0);
  await expect(install).toBeEnabled();
  await expect(authHelp).toBeVisible();
  await expect(install).toHaveAccessibleDescription(/polkit authentication agent.*retry manually/);
  await expect(dialog).toContainText('The installer was not started.');
  expect(await page.evaluate(() => (window as any).__updates.calls
    .some((call: any) => call.command === 'install_application_update'))).toBe(false);
});

test('late failure from an older poll cannot override newer native status', async ({ page }) => {
  const dialog = await open(page);
  await page.evaluate(() => { (window as any).__updates.holdStatus = true; });
  await dialog.getByRole('button', { name: 'Refresh status', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__updates.finishStatus)).toBe('function');
  await page.evaluate(async () => {
    const state = (window as any).__updates;
    state.replace({ message: 'A newer native state arrived' });
    state.finishStatus(false);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await expect(dialog).toContainText('A newer native state arrived');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Check for updates', exact: true })).toBeEnabled();
});

test('a deferred release remains available for manual retry without changing automatic consent', async ({ page }) => {
  await page.evaluate(() => (window as any).__updates.replace({
    automatic: true, offerId: 'owned-deferred', offeredVersion: '0.2.0',
    phase: 'available', canDownload: true,
    message: 'Automatic installation is paused for this version after an earlier installer refusal. Download and verify it to retry manually.',
  }));
  let dialog = await open(page);
  await expect(dialog.getByRole('status')).toContainText('paused for this version');
  await expect(dialog.getByRole('checkbox', { name: 'Enable automatic updates' })).toBeChecked();
  await expect(dialog.getByRole('button', { name: 'Download and verify' })).toBeEnabled();
  await expect(dialog.getByRole('button', { name: 'Install verified update' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  await page.evaluate(() => (window as any).__updates.replace({
    phase: 'ready', verified: true, canDownload: false, canInstall: true,
    message: 'The package and signed version are verified. Automatic installation is paused for this version; a manual retry is required.',
  }));
  dialog = await open(page);
  await expect(dialog.getByRole('status')).toContainText('a manual retry is required');
  await expect(dialog.getByRole('checkbox', { name: 'Enable automatic updates' })).toBeChecked();
  await expect(dialog.getByRole('button', { name: 'Install verified update' })).toBeEnabled();
  expect(await page.evaluate(() => (window as any).__updates.calls
    .filter((call: any) => /^(check_|download_|install_|set_automatic_)/.test(call.command)))).toEqual([]);
});

test('retiring a focused update shortcut outside the dialog restores keyboard focus', async ({ page }) => {
  const dialog = await open(page);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(() => (window as any).__updates.replace({
    phase: 'available', offerId: 'footer-retired', offeredVersion: '0.2.0', canDownload: true,
  }));
  const shortcut = page.getByRole('button', { name: 'Review available update v0.2.0' });
  await shortcut.focus();
  await expect(shortcut).toBeFocused();
  await page.evaluate(() => (window as any).__updates.replace({
    phase: 'idle', offeredVersion: null, offerId: null, canDownload: false,
  }));
  await expect(shortcut).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Main menu', exact: true })).toBeFocused();
  await expect(dialog).toHaveCount(0);

  await page.evaluate(() => (window as any).__updates.replace({
    phase: 'available', offerId: 'footer-retired-again', offeredVersion: '0.2.0', canDownload: true,
  }));
  await shortcut.focus();
  const other = page.locator('.wip-nav');
  await other.focus();
  await expect(other).toBeFocused();
  await page.evaluate(() => (window as any).__updates.replace({
    phase: 'idle', offeredVersion: null, offerId: null, canDownload: false,
  }));
  await expect(shortcut).toHaveCount(0);
  await expect(other).toBeFocused();
});

test('the version bar advertises a native offer and opens Updates without starting an action', async ({ page }) => {
  const indicator = page.getByRole('button', { name: 'Review available update v0.2.0' });
  const dialog = page.getByRole('dialog', { name: 'Updates', exact: true });
  await expect(indicator).toHaveCount(0);
  // The browser fixture installs native IPC after startup; open once to attach its listener.
  await open(page);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(() => (window as any).__updates.replace({
    phase: 'available', offerId: 'footer-offer', offeredVersion: '0.2.0', canDownload: true,
  }));
  await expect(indicator).toBeVisible();
  await indicator.focus();
  await indicator.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Download and verify', exact: true })).toBeEnabled();
  await expect(dialog.getByRole('button', { name: 'Install verified update', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(indicator).toBeFocused();
  // The version text is collapsed at this width, but the update shortcut
  // remains reachable. Once verification finishes, the same shortcut opens
  // the same review with the explicit install action now available.
  await page.setViewportSize({ width: 480, height: 750 });
  await expect(page.locator('.status-version')).toBeHidden();
  await page.evaluate(() => (window as any).__updates.replace({
    phase: 'downloading', canDownload: false, canInstall: false,
  }));
  const downloadingIndicator = page.getByRole('button', { name: 'Downloading update v0.2.0' });
  await expect(downloadingIndicator).toBeVisible();
  await downloadingIndicator.focus();
  await page.evaluate(() => (window as any).__updates.replace({
    phase: 'ready', verified: true, canDownload: false, canInstall: false,
    installBlocker: 'Owned authorization unavailable',
  }));
  const blockedIndicator = page.getByRole('button', { name: 'Review update installation blocker for v0.2.0' });
  await expect(blockedIndicator).toBeFocused();
  await expect(page.getByRole('button', { name: 'Verified update ready to install v0.2.0' })).toHaveCount(0);
  await blockedIndicator.press('Enter');
  await expect(dialog.getByText('Owned authorization unavailable')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Install verified update', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(blockedIndicator).toBeFocused();
  await page.evaluate(() => (window as any).__updates.replace({
    phase: 'ready', verified: true, canDownload: false, canInstall: true,
    installBlocker: null,
  }));
  const readyIndicator = page.getByRole('button', { name: 'Verified update ready to install v0.2.0' });
  await expect(readyIndicator).toBeFocused();
  await readyIndicator.click();
  await expect(dialog.getByRole('button', { name: 'Install verified update', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => (window as any).__updates.calls
    .filter((call: any) => /^(check_|download_|install_|set_automatic_)/.test(call.command)))).toEqual([]);
  await dialog.getByRole('button', { name: 'Install verified update', exact: true }).click();
  await expect(dialog).toContainText('Owned installation confirmed; restart later');
  await expect(dialog).toContainText('Restart required.');
  await expect(dialog).toContainText('application launcher to use version 0.2.0');
  await expect(dialog).toContainText('The app will not restart itself.');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(indicator).toHaveCount(0);
  const restart = page.getByRole('button', { name: 'Restart required to use v0.2.0' });
  await expect(restart).toBeFocused();
  await restart.press('Enter');
  await expect(dialog).toContainText('Owned installation confirmed; restart later');
  await expect(dialog).toContainText('Restart required.');
  await expect(dialog).toContainText('application launcher to use version 0.2.0');
  await expect(dialog).toContainText('The app will not restart itself.');
  await expect(dialog.getByRole('button', { name: 'Install verified update', exact: true })).toBeDisabled();
  await page.evaluate(() => (window as any).__updates.replace({ runningVersion: '0.2.0' }));
  await expect(dialog.getByText('Restart required.', { exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(restart).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Main menu', exact: true })).toBeFocused();
  expect(await page.evaluate(() => (window as any).__updates.calls
    .filter((call: any) => /^(install_|restart_)/.test(call.command)))).toEqual([
    { command: 'install_application_update', args: { offerId: 'footer-offer' } },
  ]);
});
