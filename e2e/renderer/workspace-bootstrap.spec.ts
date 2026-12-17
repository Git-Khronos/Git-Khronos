import { expect, test } from '@playwright/test';

test('workspace bootstrap exposes failure and recovers on an explicit retry', async ({ page }) => {
  let failed = false;
  await page.route('**/chunk-*.js', async route => {
    const response = await route.fetch();
    const body = await response.text();
    if (!failed && body.includes('selector: "gk-app"')) {
      failed = true;
      await route.fulfill({ response, body: 'throw new Error("Owned workspace evaluation failure");\n' + body });
    } else await route.fulfill({ response, body });
  });
  await page.goto('/');
  const shell = page.locator('.startup-frame');
  await expect(shell.getByRole('alert')).toHaveText('The workspace could not be loaded.');
  await expect(shell.getByRole('main')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('gk-app')).toHaveCount(0);
  await shell.getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('.commit-row').first()).toBeVisible();
  await expect(page.locator('gk-app')).toHaveCount(1);
  await expect(shell).toHaveCount(0);
});

test('an early native failure is reported once and retry reads fresh system info', async ({ page }) => {
  await page.addInitScript(() => {
    const state = { probes: 0, early: false, unhandled: 0, opened: false };
    Object.assign(window, {
      isTauri: true,
      __startupProbe: state,
      __TAURI_INTERNALS__: {
        invoke: async (command: string) => {
          if (command === 'system_info') {
            if (++state.probes === 1) state.early = !document.querySelector('gk-app');
            throw new Error('Capability probe failed ' + state.probes);
          }
          if (['open_repository', 'incoming_repository_links', 'repository_link_read_policies'].includes(command)) {
            state.opened = true;
          }
          return null;
        },
        transformCallback: () => 1,
        unregisterCallback: () => undefined,
      },
    });
    window.addEventListener('unhandledrejection', event => {
      if (String(event.reason).includes('Capability probe failed')) state.unhandled++;
    });
  });
  await page.goto('/');
  const toast = page.locator('.error-toast');
  await expect(toast).toContainText('Capability probe failed 1');
  await page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).git.initialize());
  await expect(toast).toContainText('Capability probe failed 2');
  expect(await page.evaluate(() => (window as any).__startupProbe)).toEqual({
    probes: 2, early: true, unhandled: 0, opened: false,
  });
});
