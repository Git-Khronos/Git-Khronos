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

test('only the last A selection renders after held A/B/A file replies', async ({ page }) => {
  await page.goto('/');
  await page.getByText('Persist graph column preferences', { exact: true }).click();
  const files = page.locator('.commit-file');
  await expect(files.nth(1)).toBeVisible();
  await page.evaluate(() => {
    const w = window as any, git = w.ng.getComponent(document.querySelector('gk-app')).git;
    const replies: (() => void)[] = w.fileReplies = [];
    w.__TAURI_INTERNALS__ = { invoke: (cmd: string, args: any) => cmd === 'inspect_commit_file'
      ? new Promise(resolve => {
        const index = replies.length;
        replies.push(() => resolve({ ...args, truncated: false,
          patch: '@@ -1,160 +1,160 @@\n' + `-const prior = ${index};\n`.repeat(160)
            + `+const version = ${index + 1}; // <img src=x>\n`.repeat(160) }));
      }) : Promise.resolve(null) };
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
  });
  for (const index of [0, 1, 0]) await files.nth(index).click();
  await expect.poll(() => page.evaluate(() => (window as any).fileReplies.length)).toBe(3);
  await page.evaluate(() => (window as any).fileReplies[2]());
  const code = page.locator('.focus-diff-line.deletion code').first();
  const expected = '-const prior = 2;';
  await expect(code).toHaveText(expected);
  await expect(code.locator('.syntax-number.word-change')).toHaveText('2');
  await code.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  });
  await page.evaluate(async () => {
    const replies = (window as any).fileReplies;
    replies[1]();
    replies[0]();
    await new Promise(requestAnimationFrame);
  });
  await expect(code).toHaveText(expected);
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(expected);
  await page.evaluate(() => document.getSelection()!.removeAllRanges());
  await page.locator('.focus-diff-view').evaluate(view => { view.scrollTop = view.scrollHeight; });
  const addition = page.locator('.focus-diff-line.addition code').last();
  await expect(addition).toHaveText('+const version = 3; // <img src=x>');
  await expect(addition.locator('img')).toHaveCount(0);
  await expect(addition.locator('.syntax-number.word-change')).toHaveText('3');
});

test('large replacement preview leaves selected plain source intact until deselection', async ({ page }) => {
  await page.goto('/?compare-commits&diff-viewer=split');
  await page.getByRole('group', { name: 'Diff layout' }).getByRole('button', { name: 'Inline' }).click();
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const patch = '@@ -1,160 +1,160 @@\n' + ['-old', '+new'].map(prefix =>
      Array.from({ length: 160 }, (_, i) => `${prefix} value ${i}\n`).join('')).join('');
    const observer = new MutationObserver(() => {
      const code = document.querySelector('.focus-diff-line.deletion code');
      if (code?.textContent !== '-old value 0' || code.children.length) return;
      const range = document.createRange();
      range.selectNodeContents(code);
      document.getSelection()!.removeAllRanges();
      document.getSelection()!.addRange(range);
      observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    app.git.comparisonFileDiff.update((diff: any) => ({ ...diff, patch }));
  });
  await expect.poll(() => page.evaluate(() => document.getSelection()?.toString())).toBe('-old value 0');
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const code = page.locator('.focus-diff-line.deletion code').first();
  await expect(code).toHaveText('-old value 0');
  expect(await page.evaluate(() => document.getSelection()?.toString())).toBe('-old value 0');
  await expect(code.locator('.word-change')).toHaveCount(0);
  await page.evaluate(() => document.getSelection()!.removeAllRanges());
  await expect(code.locator('.word-change')).toContainText('old');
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
