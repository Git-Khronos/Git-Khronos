import { expect, test } from '@playwright/test';

test('commit preview mounts only viewport rows on first selection and next file', { tag: '@diff-workspace' }, async ({ page }) => {
  await page.goto('/');
  await page.getByText('Persist graph column preferences', { exact: true }).click();
  await expect(page.locator('.commit-file').first()).toBeVisible();
  await page.evaluate(() => {
    const w = window as any, app = w.ng.getComponent(document.querySelector('gk-app')), git = app.git;
    const files = ['first.ts', 'second.ts'].map(path => ({ path, status: 'A', additions: 600, deletions: 0, previousPath: null }));
    const patches = files.map(({ path }) => '@@ -0,0 +1,600 @@\n' + Array.from({ length: 600 },
      (_, i) => `+const name_${i} = "${path}";\n`).join(''));
    git.commitDetails.update((details: any) => ({ ...details, files }));
    w.__TAURI_INTERNALS__ = { invoke: async (command: string, args: any) => command === 'inspect_commit_file'
      ? { oid: args.oid, path: args.path, patch: patches[files.findIndex(file => file.path === args.path)], truncated: false }
      : null };
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
  });
  const rows = page.locator('.focus-diff-line.addition');
  const counts: number[] = [];
  for (const path of ['first.ts', 'second.ts']) {
    if (path === 'first.ts') await page.locator('.commit-file').filter({ hasText: path }).click();
    else await page.getByRole('button', { name: 'Next changed file' }).click();
    await expect(rows.first().locator('code')).toHaveText(`+const name_0 = "${path}";`);
    await expect(rows.first().locator('.syntax-keyword')).toHaveText('const');
    counts.push(await rows.count());
  }
  expect(Math.max(...counts), `mounted addition rows on first open and switch: ${counts}`).toBeLessThan(100);
  // Three adjacent offsets span at most one buffered row boundary near the top.
  const reused = await page.locator('.focus-diff-view').evaluate(async view => {
    const workspace = (window as any).ng.getComponent(view.closest('gk-diff-workspace'));
    const slices = [];
    for (const top of [1, 2, 3]) {
      const scrolled = new Promise<void>(resolve => view.addEventListener('scroll', () => resolve(), { once: true }));
      view.scrollTop = top;
      await scrolled;
      slices.push(workspace.unifiedVisible());
    }
    return slices[0] === slices[1] || slices[1] === slices[2];
  });
  expect(reused).toBe(true);
  const minimap = page.locator('.diff-minimap-track');
  await expect(minimap.getByRole('button', { name: 'Jump to change 1' })).toBeVisible();
  expect(await minimap.locator('.addition').evaluate(path => (path as SVGPathElement).getTotalLength())).toBeGreaterThan(0);
  expect(await minimap.locator('*').count()).toBeLessThan(10);
  await page.locator('.focus-diff-view').evaluate(view => { view.scrollTop = view.scrollHeight; });
  await expect(rows.last().locator('code')).toHaveText('+const name_599 = "second.ts";');
  await expect(rows.last().locator('.syntax-keyword')).toHaveText('const');
  await page.getByRole('button', { name: 'Full view' }).click();
  await expect(page.getByRole('region', { name: 'Full patch text' })).toContainText('+const name_599 = "second.ts";');
});

test('wrapped plain context keeps the text and number highlight without a span for every word', { tag: '@diff-workspace' }, async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('git-khronos.diff.word-wrap', 'true'));
  await page.goto('/?compare-commits&diff-viewer=split');
  await expect(page.locator('.split-diff-body')).toBeVisible();
  const source = ' context line 120' + ' long readable source content'.repeat(8);
  await page.evaluate(source => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    app.git.comparisonFileDiff.update((diff: any) => ({
      ...diff, path: 'example.txt', patch: '@@ -1 +1 @@\n' + source + '\n',
    }));
  }, source);
  const codes = page.locator('.split-side code');
  await expect(codes).toHaveCount(2);
  for (const code of await codes.all()) {
    await expect.poll(() => code.textContent()).toBe(source);
    await expect(code.locator('.syntax-number')).toHaveText('120');
    await expect(code.locator('span')).toHaveCount(3);
  }
});

test('bounds syntax work for long and dense diff and blame lines without losing text', { tag: '@diff-workspace' }, async ({ page }) => {
  test.setTimeout(60_000);
  const dense = `${'a+'.repeat(512)}value`;
  const long = `const ${'x'.repeat(2_048)}`;
  await page.goto('/?compare-commits&diff-viewer=hunk&file-insight=blame');
  await expect(page.locator('.blame-line').first()).toBeVisible();

  await page.evaluate(({ dense, long }) => {
    const root = document.querySelector('gk-app');
    if (!root) throw new Error('Application root not found');
    const app = (window as Window & {
      ng: {
        getComponent(element: Element): {
          git: {
            comparisonFileDiff: {
              (): { path: string; patch: string } | null;
              set(value: { path: string; patch: string }): void;
            };
            fileBlame: {
              (): { text: string }[] | null;
              set(value: { text: string }[]): void;
            };
          };
        };
      };
    }).ng.getComponent(root);
    const diff = app.git.comparisonFileDiff();
    const blame = app.git.fileBlame();
    if (!diff || !blame || blame.length < 2) throw new Error('Expected the diff and blame fixtures');
    app.git.comparisonFileDiff.set({
      ...diff,
      path: 'dense.ts',
      patch: [
        '--- a/dense.ts',
        '+++ b/dense.ts',
        '@@ -1,4 +1,4 @@',
        `-${dense}old`,
        `+${dense}new`,
        '-const count = 1;',
        '+const count = 2;',
        `-${long}old`,
        `+${long}new`,
        ' const keep = 3;',
      ].join('\n'),
    });
    app.git.fileBlame.set([{ ...blame[0], text: dense }, { ...blame[1], text: long }]);
  }, { dense, long });

  const deletion = page.locator('.focus-diff-line.deletion').first().locator('.focus-diff-code code');
  const addition = page.locator('.focus-diff-line.addition').first().locator('.focus-diff-code code');
  const blame = page.locator('.blame-source').first();
  await expect(deletion).toHaveText(`-${dense}old`);
  await expect(addition).toHaveText(`+${dense}new`);
  await expect(blame).toHaveText(dense);

  await expect(deletion.locator('span')).toHaveCount(2);
  await expect(addition.locator('span')).toHaveCount(2);
  await expect(blame.locator('span')).toHaveCount(1);
  await expect(deletion.locator('.word-change')).toHaveText(`${dense}old`);
  await expect(addition.locator('.word-change')).toHaveText(`${dense}new`);

  const ordinaryDeletion = page.locator('.focus-diff-line.deletion').nth(1);
  await expect(ordinaryDeletion.locator('.syntax-keyword')).toContainText('const');
  await expect(ordinaryDeletion.locator('.word-change')).toContainText('1');

  const longDeletion = page.locator('.focus-diff-line.deletion').nth(2).locator('.focus-diff-code code');
  const longBlame = page.locator('.blame-source').nth(1);
  await expect(longDeletion).toHaveText(`-${long}old`);
  await expect(longDeletion.locator('.syntax-keyword')).toHaveCount(0);
  await expect(longDeletion.locator('.word-change')).toHaveText(`${'x'.repeat(2_048)}old`);
  await expect(longBlame).toHaveText(long);
  await expect(longBlame.locator('.syntax-keyword')).toHaveCount(0);

  await page.getByRole('group', { name: 'Diff layout' }).getByRole('button', { name: 'Split' }).click();
  const splitDeletion = page.locator('.split-side.deletion code').first();
  const splitAddition = page.locator('.split-side.addition code').first();
  await expect(splitDeletion).toHaveText(`-${dense}old`);
  await expect(splitAddition).toHaveText(`+${dense}new`);
  await expect(splitDeletion.locator('span')).toHaveCount(2);
  await expect(splitAddition.locator('span')).toHaveCount(2);
});

test('windows a 6,000-line diff on open and first Page Down and keeps the full document selectable', { tag: '@diff-workspace' }, async ({ page }) => {
  await page.goto('/?compare-commits&diff-viewer=hunk');
  const scroller = page.locator('.focus-diff-view');
  await expect(scroller).toBeVisible();
  const source = Array.from({ length: 6_000 }, (_, i) => ` const keep_${i} = "<text & punctuation>";`);
  const patch = `@@ -1,${source.length} +1,${source.length} @@\n` + source.join('\n') + '\n';
  await page.evaluate(value => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text: string) => { (window as any).__copiedPatch = text; },
    } });
    app.git.comparisonFileDiff.update((diff: any) => ({ ...diff, path: 'large.ts', patch: value }));
  }, patch);
  const rows = scroller.locator('.focus-diff-line.context code');
  await expect(rows.first()).toHaveText(source[0].trim());
  expect(await rows.count()).toBeLessThan(100);
  await expect(rows.last()).not.toHaveText(source.at(-1)!.trim());
  await scroller.focus();
  await page.keyboard.press('PageDown');
  await expect.poll(() => scroller.evaluate(node => node.scrollTop)).toBeGreaterThan(200);
  await expect(scroller).toBeFocused();
  await expect.poll(async () => (await rows.first().textContent()) === source[0]).toBe(false);
  expect(await rows.count()).toBeLessThan(100);
  const diff = page.getByRole('region', { name: 'Diff viewer' });
  await diff.getByRole('button', { name: 'Copy patch', exact: true }).click();
  expect(await page.evaluate(() => (window as any).__copiedPatch)).toBe(patch);

  const full = diff.getByRole('button', { name: 'Full view' });
  await full.click();
  await expect(full).toHaveAttribute('aria-pressed', 'true');
  const documentText = diff.getByRole('region', { name: 'Full patch text' });
  expect(await documentText.textContent()).toBe(patch);
  await expect(documentText).toBeFocused();
  const selected = await documentText.evaluate(node => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const text = selection.toString();
    selection.removeAllRanges();
    return text;
  });
  // Chromium may omit the final empty visual line from a DOM selection.
  expect(selected.replace(/\n$/, '')).toBe(patch.slice(0, -1));
  await full.click();
  await expect(scroller).toBeVisible();
  await expect.poll(() => rows.count()).toBeLessThan(100);
});

test('jumps to a distant hunk in a windowed diff and keeps exact source text', { tag: '@diff-workspace' }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?compare-commits&diff-viewer=hunk');
  await expect(page.locator('.focus-diff-view')).toBeVisible();
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const source = Array.from({ length: 1_700 }, (_, i) => ` const shared_${i} = "content";`);
    app.git.comparisonFileDiff.update((diff: any) => ({
      ...diff, path: 'large.ts',
      patch: ['@@ -1,1701 +1,1701 @@', '-first before', '+first after', ...source,
        '@@ -1800 +1800 @@', '-last before', '+last after', ''].join('\n'),
    }));
  });
  const diff = page.getByRole('region', { name: 'Diff viewer' });
  const layouts = diff.getByRole('group', { name: 'Diff layout' });
  const isHunkInView = (element: Element) => {
    const viewport = element.closest('.focus-diff-view, .split-diff-body')!.getBoundingClientRect();
    const row = element.getBoundingClientRect();
    return row.height > 0 && row.top >= viewport.top && row.bottom <= viewport.bottom;
  };
  for (const mode of ['Hunk', 'Inline', 'Split']) {
    await layouts.getByRole('button', { name: mode, exact: true }).click();
    const lastHunk = diff.locator('[data-diff-hunk="1"]');
    const firstHunk = diff.locator('[data-diff-hunk="0"]');
    await diff.getByRole('button', { name: 'Jump to change 1' }).click();
    await expect.poll(() => firstHunk.evaluate(isHunkInView)).toBe(true);
    if (mode === 'Inline') {
      // Reproduce a queued scroll notification for the old DOM offset just
      // after the new row window is requested, but before its scroll is written.
      await page.evaluate(() => {
        const panel = (window as any).ng.getComponent(document.querySelector('gk-diff-workspace'));
        const original = panel.scrollToWindowHunk;
        panel.scrollToWindowHunk = function (hunk: number) {
          panel.scrollToWindowHunk = original;
          const handled = original.call(this, hunk);
          document.querySelector('.focus-diff-view.diff-windowed')!.dispatchEvent(new Event('scroll'));
          return handled;
        };
      });
    }
    await diff.getByRole('button', { name: 'Jump to change 2' }).click();
    await expect(lastHunk).toHaveClass(/active-hunk/);
    await expect.poll(() => lastHunk.evaluate(isHunkInView)).toBe(true);
    const addition = diff.locator('[data-diff-new-line="1800"] code');
    expect(await addition.textContent()).toBe('+last after');
  }
  await diff.getByRole('button', { name: /^(Word )?Wrap$/i }).click();
  await expect(diff).toHaveClass(/word-wrap/);
  await expect(diff.locator('.split-diff-body')).toHaveClass(/diff-windowed/);
  await expect.poll(() => diff.locator('[data-diff-hunk="1"]').evaluate(isHunkInView)).toBe(true);
  await page.setViewportSize({ width: 720, height: 560 });
  const source = diff.locator('.split-diff-body');
  await source.focus();
  await page.keyboard.press('Shift+F7');
  await expect(diff.locator('[data-diff-hunk="0"]')).toBeInViewport();
  await page.keyboard.press('F7');
  await expect(diff.locator('[data-diff-hunk="1"]')).toBeInViewport();
  await expect(source).toBeFocused();
  expect(await diff.locator('[data-diff-new-line="1800"] code').textContent()).toBe('+last after');
});

test('copies the exact patch and labels a truncated preview explicitly', { tag: '@diff-workspace' }, async ({ page }) => {
  await page.goto('/?compare-commits&diff-viewer=hunk');
  const diff = page.getByRole('region', { name: 'Diff viewer' });
  await expect(diff.locator('.focus-diff-view')).toBeVisible();
  const patch = 'diff --git a/fixture b/fixture\n@@ -1 +1 @@\n-<before>\n+after: Voilà\n';
  await page.evaluate(value => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text: string) => { (window as any).__copiedPatch = text; },
    } });
    const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
    git.comparisonFileDiff.update((current: any) => ({ ...current, patch: value, truncated: false }));
  }, patch);
  await diff.getByRole('button', { name: 'Copy patch', exact: true }).click();
  await expect(diff.getByRole('status').filter({ hasText: /^Patch copied[.]$/ })).toBeAttached();
  expect(await page.evaluate(() => (window as any).__copiedPatch)).toBe(patch);
  const truncated = patch.slice(0, -2);
  await page.evaluate(value => {
    const { git } = (window as any).ng.getComponent(document.querySelector('gk-app'));
    git.comparisonFileDiff.update((current: any) => ({ ...current, patch: value, truncated: true }));
  }, truncated);
  await expect(diff.getByRole('button', { name: 'Copy patch', exact: true })).toHaveCount(0);
  await diff.getByRole('button', { name: 'Copy truncated patch preview' }).click();
  await expect(diff.getByRole('status').filter({ hasText: /^Truncated patch preview copied[.]$/ })).toBeAttached();
  expect(await page.evaluate(() => (window as any).__copiedPatch)).toBe(truncated);
});
