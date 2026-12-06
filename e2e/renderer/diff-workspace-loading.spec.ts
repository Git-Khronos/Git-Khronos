import { expect, test } from '@playwright/test';

test('fetches the viewer on file selection while Git is pending, without showing a stale diff', async ({ page }) => {
  let requested = false;
  await page.route('**/chunk-*.js', async route => {
    const response = await route.fetch();
    const text = await response.text();
    if (text.includes('gk-diff-workspace') && text.includes('Jump to change')) requested = true;
    await route.fulfill({ response, body: text });
  });
  await page.goto('/');
  await page.getByText('Persist graph column preferences', { exact: true }).click();
  const file = page.locator('.commit-file').first();
  await expect(file).toBeVisible();
  expect(requested).toBe(false);
  await page.evaluate(() => {
    const w = window as any, git = w.ng.getComponent(document.querySelector('gk-app')).git;
    w.__TAURI_INTERNALS__ = { invoke: (cmd: string, args: any) => cmd === 'inspect_commit_file'
      ? new Promise(resolve => { w.releaseDiff = () => resolve({ ...args, patch: '@@ -0,0 +1 @@\n+fresh content\n', truncated: false }); })
      : Promise.resolve(null) };
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
  });
  await file.click();
  await expect.poll(() => requested).toBe(true);
  await expect(page.locator('.diff-workspace, .diff-workspace-loading')).toHaveCount(0);
  await page.evaluate(() => (window as any).releaseDiff());
  await expect(page.locator('.focus-diff-line.addition code')).toHaveText('+fresh content');
});

for (const scenario of ['load', 'close', 'error'] as const) {
  test(`deferred diff workspace handles ${scenario} without losing keyboard ownership`, async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let settled!: () => void;
    const chunkSettled = new Promise<void>(resolve => { settled = resolve; });
    await page.route('**/chunk-*.js', async route => {
      const response = await route.fetch();
      const text = await response.text();
      if (!text.includes('gk-diff-workspace') || !text.includes('Jump to change')) {
        await route.fulfill({ response, body: text });
        return;
      }
      if (scenario === 'error') await route.abort();
      else {
        await gate;
        await route.fulfill({ response, body: text });
      }
      settled();
    });

    try {
      await page.goto('/?compare-commits&diff-viewer=split');
      const label = scenario === 'error' ? 'Diff viewer unavailable' : 'Loading diff viewer';
      const fallback = page.getByRole('complementary', { name: label, exact: true });
      const back = fallback.getByRole('button', { name: 'Back to graph' });
      const viewer = page.getByRole('region', { name: 'Diff viewer', exact: true });
      await expect(back).toBeFocused();
      await expect(viewer).toHaveCount(0);
      if (scenario === 'load') {
        release();
        await expect(viewer).toBeFocused();
        await expect(viewer.getByRole('region', { name: 'Before and after file changes' })).toBeVisible();
        await expect(viewer.locator('#diff-split-layout-hint')).toHaveCSS('position', 'absolute');
        await expect(fallback).toHaveCount(0);
        await page.keyboard.press('Escape');
      } else {
        if (scenario === 'error') await expect(fallback.getByRole('alert')).toContainText('could not load');
        await page.keyboard.press('Escape');
        release();
      }
      await chunkSettled;
      await page.evaluate(() => new Promise(requestAnimationFrame));
      await expect(fallback).toHaveCount(0);
      await expect(viewer).toHaveCount(0);
      await expect(page.locator('.commit-row').first()).toBeVisible();
    } finally {
      release();
    }
  });
}
