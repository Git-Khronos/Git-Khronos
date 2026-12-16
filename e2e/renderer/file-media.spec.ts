import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function raster(file = 'tiles.png', mime = 'image/png', width = 3, height = 2) {
  const bytes = readFileSync(resolve('crates/git-core/tests/fixtures/media', file));
  return { label: 'Selected commit', path: 'extensionless', state: 'raster', oid: 'a'.repeat(40), size: String(bytes.length),
    raster: { mime, width, height }, dataUrl: `data:${mime};base64,${bytes.toString('base64')}`, lfs: null, message: null };
}

function svg() {
  const bytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><script>window.__imageSvgScriptRan = true</script><rect width="20" height="10" fill="red"/></svg>');
  return { label: 'Selected commit', path: 'vector.svg', state: 'svg', oid: 'a'.repeat(40), size: String(bytes.length),
    raster: null, dataUrl: `data:image/svg+xml;base64,${bytes.toString('base64')}`, lfs: null, message: null };
}

async function prepare(page: Page, side = raster(), mode = 'ready', before = side) {
  await page.goto('/');
  await expect(page.locator('.commit-row').first()).toBeVisible();
  await page.evaluate(async ({ side, mode, before }) => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    await git.inspectCommit(git.repository().headOid);
    const details = git.commitDetails();
    const state: any = { app, git, calls: [], mode, cancelReplies: [], response: { before: { ...before, label: 'First parent' }, after: side } };
    (window as any).__media = state;
    if (mode.startsWith('binary')) (window as any).isTauri = true;
    (window as any).__TAURI_INTERNALS__ = {
      invoke: (command: string, args: any) => {
      state.calls.push({ command, args });
      if (command === 'inspect_gitlink_range') {
        if (args.page) return new Promise(resolve => { state.finishRange = resolve; });
        return Promise.resolve({ more: true, shallow: false, commits: [
          { oid: args.new, subject: 'Owned incoming', added: true },
          { oid: args.old, subject: 'Owned outgoing', added: false },
        ] });
      }
      if (command === 'read_raster') {
        if (mode === 'binary-held' && args.after) return new Promise(resolve => { state.resumeImage = () => resolve(state.frames[1]); });
        if (mode === 'binary-empty' && !args.after) return Promise.resolve(new ArrayBuffer(0));
        return new Promise(resolve => setTimeout(() => resolve(state.frames[Number(args.after)]), args.after ? 1 : 40));
      }
      if (command === 'inspect_file_media') {
        if (mode.startsWith('binary') && args.binary) {
          state.frames = [state.response.before, state.response.after].map(image => {
            const bytes = Uint8Array.from(atob(image.dataUrl.split(',')[1]), c => c.charCodeAt(0));
            image.dataUrl = null;
            return bytes.buffer;
          });
        }
        if (state.mode === 'held') return new Promise(resolve => { state.finish = () => resolve(state.response); });
        if (state.mode === 'error') return Promise.reject({ message: 'Owned media read refused' });
        return Promise.resolve(state.response);
      }
      if (command === 'lfs_fetch_preview') {
        const preview = {
          file: args.file, remote: args.remote, oid: args.expectedOid, size: args.expectedSize,
          head: git.repository().headOid, settings: 'owned mock settings',
        };
        if (state.mode === 'lfs-held') {
          return new Promise(resolve => { state.finishLfs = () => resolve(preview); });
        }
        return Promise.resolve(preview);
      }
      if (command === 'lfs_fetch_object' && state.mode === 'lfs-denied') {
        return Promise.reject({ kind: 'lfsAccessDenied', message: 'Git LFS reported that the remote denied access to the reviewed object.' });
      }
      if (command === 'cancel_git_operation') {
        const reply = state.cancelReplies.shift() ?? true;
        if (reply === 'error') return Promise.reject({ message: 'Cancellation IPC refused' });
        if (reply === 'held') return new Promise((resolve, reject) => {
          state.finishCancel = resolve;
          state.failCancel = reject;
        });
        return Promise.resolve(reply);
      }
      if (command === 'refresh_repository_status') return Promise.resolve(git.repository().status);
      if (command === 'refresh_repository') return Promise.resolve(git.repository());
      return Promise.resolve(null);
    } };
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
    app.changesOpen.set(false);
    git.commitComparison.set(null);
    git.commitDetails.set({ ...details, files: [{ path: 'extensionless', previousPath: 'previous.png', status: 'R100', additions: null, deletions: null }] });
    git.commitFileDiff.set({ oid: details.oid, path: 'extensionless', patch: 'Binary files differ', truncated: false });
    app.openDiffViewer();
  }, { side, mode, before });
  await page.getByRole('group', { name: 'File view', exact: true }).getByRole('button', { name: 'Content', exact: true }).click();
}

test('measures near-limit JSON opening to first visible code frame', async ({ page }) => {
  test.skip(process.env['GK_JSON_TIMING'] !== '1', 'Opt-in local renderer timing, not a CI threshold');
  const jsonText = JSON.stringify({ limit: 5, records: Array.from({ length: 4000 }, (_, id) => ({ id, text: 'a'.repeat(232) })) });
  const before = jsonText.replace('"limit":5', '"limit":3');
  const side = (text: string) => ({ ...raster(), state: 'text', path: 'near-limit.json', raster: null, dataUrl: null, jsonText: text } as any);
  await page.addInitScript(() => document.addEventListener('click', event => {
    if (!(event.target instanceof Element) || event.target.closest('button')?.textContent?.trim() !== 'Content') return;
    const start = performance.now();
    const sample = () => {
      const line = document.querySelector('[aria-label="After JSON preview"] .cm-line');
      const rect = line?.getBoundingClientRect();
      if (line?.textContent?.trim() && rect?.height && rect.top < innerHeight && rect.bottom > 0) {
        (window as any).__jsonMs = performance.now() - start;
      } else requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }, { capture: true }));
  await prepare(page, side(jsonText), 'ready', side(before));
  await page.waitForFunction(() => Number.isFinite((window as any).__jsonMs));
  console.log(`JSON visible-code frame: ${jsonText.length} bytes, ${await page.evaluate(() => (window as any).__jsonMs.toFixed(1))} ms`);
  const after = page.getByRole('region', { name: 'After JSON preview' });
  await after.getByRole('button', { name: 'Compare JSON fields' }).click();
  await after.getByRole('button', { name: 'Next JSON change' }).click();
  await expect(after).toContainText('1 of 1 · Changed: limit · 3 → 5');
});

async function mediaOperationId(page: Page): Promise<string> {
  const readOperationId = () => page.evaluate(() => (window as any).__media.calls
    .find((call: any) => call.command === 'inspect_file_media')?.args.operationId ?? null);
  await expect.poll(readOperationId).not.toBeNull();
  const operationId = await readOperationId();
  if (typeof operationId !== 'string') throw new Error('The media read did not return an operation ID.');
  return operationId;
}

for (const [file, mime, width, height] of [
  ['tiles.png', 'image/png', 3, 2], ['tiles.jpg', 'image/jpeg', 3, 2],
  ['tiles.gif', 'image/gif', 3, 2], ['tiles.webp', 'image/webp', 3, 2],
  ['tiles.bmp', 'image/bmp', 3, 2], ['tiles.ico', 'image/x-icon', 16, 16],
] as const) {
  test(`decodes owned ${mime} bytes without relying on the selected filename`, async ({ page }) => {
    await prepare(page, raster(file, mime, width, height));
    const panel = page.getByRole('region', { name: 'After image preview', exact: true });
    await expect(panel.getByRole('img')).toBeVisible();
    await expect(page.getByText(`Displayed orientation: ${width} × ${height} px`, { exact: true })).toHaveCount(2);
    expect(await panel.getByRole('img').evaluate((image: HTMLImageElement) => ({ width: image.naturalWidth, height: image.naturalHeight }))).toEqual({ width, height });
    const calls = await page.evaluate(() => (window as any).__media.calls.filter((call: any) => call.command === 'inspect_file_media'));
    expect(calls).toHaveLength(1);
    expect(calls[0].args.request).toMatchObject({ context: { kind: 'commit' }, path: 'extensionless', previousPath: 'previous.png' });
  });
}

test('dismisses a missing raster immediately without waiting for cancellation acknowledgement', async ({ page }) => {
  await prepare(page, raster(), 'binary-held');
  await expect.poll(() => page.evaluate(() => typeof (window as any).__media.resumeImage)).toBe('function');
  await page.evaluate(() => { (window as any).__media.cancelReplies = ['held']; });
  await page.getByRole('button', { name: 'Cancel content load' }).click();
  await expect(page.getByText('Content load dismissed.', { exact: false })).toBeVisible({ timeout: 500 });
  await page.evaluate(() => (window as any).__media.resumeImage());
  await expect(page.locator('gk-file-media img')).toHaveCount(0);
});

test('rejects a missing binary side without publishing a partial comparison', async ({ page }) => {
  await prepare(page, raster(), 'binary-empty');
  await expect(page.locator('gk-file-media')).toContainText('Incomplete image transfer.');
  await expect(page.locator('gk-file-media img')).toHaveCount(0);
});

test('pairs delayed binary images with their metadata and releases URLs on dismissal', async ({ page }) => {
  await prepare(page, raster('rotated.jpg', 'image/jpeg'), 'binary', raster());
  const images = page.locator('gk-file-media img');
  await expect(images.first()).toHaveJSProperty('naturalWidth', 3);
  await expect(images.last()).toHaveJSProperty('naturalWidth', 2);
  const urls = await images.evaluateAll(nodes => nodes.map(node => (node as HTMLImageElement).src));
  expect(urls).toEqual([expect.stringMatching(/^blob:/), expect.stringMatching(/^blob:/)]);
  await page.getByRole('group', { name: 'File view', exact: true }).getByRole('button', { name: 'Diff', exact: true }).click();
  await expect(images).toHaveCount(0);
  expect(await page.evaluate(urls => Promise.all(urls.map(url => fetch(url).then(() => false, () => true))), urls)).toEqual([true, true]);
});

test('retains JPEG orientation and offers keyboard-operated fit, zoom and side controls', async ({ page }) => {
  await prepare(page, raster('rotated.jpg', 'image/jpeg'));
  await expect(page.getByText('Displayed orientation: 2 × 3 px', { exact: true })).toHaveCount(2);
  const actual = page.getByRole('button', { name: 'Actual size', exact: true });
  await actual.focus(); await page.keyboard.press('Enter');
  await expect(page.getByLabel('Image zoom', { exact: true })).toHaveText('100%');
  await page.getByRole('button', { name: 'Zoom images in', exact: true }).click();
  await expect(page.getByLabel('Image zoom', { exact: true })).toHaveText('200%');
  await page.getByRole('button', { name: 'After only', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Before image preview', exact: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'After image preview', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Fit images', exact: true }).click();
  await expect(page.getByLabel('Image zoom', { exact: true })).toHaveText('Fit');
});

test('renders SVG in a non-interactive image context with fit and zoom controls', async ({ page }) => {
  await prepare(page, svg());
  const image = page.getByRole('region', { name: 'After image preview', exact: true }).getByRole('img');
  await expect(image).toBeVisible();
  await expect(image).toHaveJSProperty('naturalWidth', 20);
  await expect(image).toHaveJSProperty('naturalHeight', 10);
  await expect(page.getByText('SVG image', { exact: true })).toHaveCount(2);
  expect(await page.evaluate(() => (window as any).__imageSvgScriptRan)).toBeUndefined();
  await page.getByRole('button', { name: 'Actual size', exact: true }).click();
  await expect(page.getByLabel('Image zoom', { exact: true })).toHaveText('100%');
});

test('reports actual browser decoding errors for a raster with a truncated body', async ({ page }) => {
  const side = raster();
  const bytes = readFileSync(resolve('crates/git-core/tests/fixtures/media/tiles.png'));
  side.dataUrl = `data:image/png;base64,${bytes.subarray(0, 24).toString('base64')}`;
  await prepare(page, side);
  await expect(page.getByText('Image decoding failed. Reload content to try again.', { exact: true })).toHaveCount(2);
  await expect(page.locator('gk-file-media').getByRole('img')).toHaveCount(0);
});

test('keeps readable and absent sides distinct from an unavailable object', async ({ page }) => {
  const side: any = { ...raster(), state: 'unavailable', raster: null, dataUrl: null, size: null, oid: null, message: 'Selected object is unavailable' };
  await prepare(page, side);
  await expect(page.getByText('Selected object is unavailable', { exact: true })).toHaveCount(2);
  await page.evaluate(() => {
    const state = (window as any).__media;
    state.response = { before: { ...state.response.before, state: 'absent', message: null }, after: { ...state.response.after, state: 'text', size: '0', message: null } };
  });
  await page.getByRole('button', { name: 'Reload content', exact: true }).click();
  await expect(page.getByText('File is absent on this side.', { exact: true })).toBeVisible();
  await expect(page.getByText('Text content is available in the Diff view.', { exact: true })).toBeVisible();
  await expect(page.locator('gk-file-media').getByRole('img')).toHaveCount(0);
});

test('cancels a held native read and ignores its late response before an explicit retry', async ({ page }) => {
  await prepare(page, raster(), 'held');
  await page.getByRole('button', { name: 'Cancel content load', exact: true }).click();
  await expect(page.getByText('Waiting for the content read to stop.', { exact: false })).toBeVisible();
  await page.evaluate(() => { const state = (window as any).__media; state.finish(); state.mode = 'ready'; });
  await expect(page.getByText('Content load dismissed.', { exact: false })).toBeVisible();
  await expect(page.locator('gk-file-media').getByRole('img')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__media.calls.some((call: any) => call.command === 'cancel_git_operation'))).toBe(true);
  await page.getByRole('button', { name: 'Retry content load', exact: true }).click();
  await expect(page.getByText('Displayed orientation: 3 × 2 px', { exact: true })).toHaveCount(2);
});

test('retries cancellation when the native read has not registered yet', async ({ page }) => {
  await prepare(page, raster(), 'held');
  await page.evaluate(() => { (window as any).__media.cancelReplies = [false, true]; });
  const operationId = await mediaOperationId(page);
  await page.getByRole('button', { name: 'Cancel content load', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__media.calls
    .filter((call: any) => call.command === 'cancel_git_operation')
    .map((call: any) => call.args.operationId))).toEqual([operationId, operationId]);
  await expect(page.getByText('Waiting for the content read to stop.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry cancellation', exact: true })).toHaveCount(0);
  await page.evaluate(() => (window as any).__media.finish());
  await expect(page.getByText('Content load dismissed.', { exact: false })).toBeVisible();
  await expect(page.locator('gk-file-media').getByRole('img')).toHaveCount(0);
});

for (const failure of ['unacknowledged', 'error'] as const) {
  test(`reports ${failure} cancellation and permits a retry`, async ({ page }) => {
    await prepare(page, raster(), 'held');
    await page.evaluate((failure) => {
      (window as any).__media.cancelReplies = failure === 'error' ? ['error'] : [false, false, false];
    }, failure);
    await page.getByRole('button', { name: 'Cancel content load', exact: true }).click();
    const alert = page.locator('gk-file-media').getByRole('alert');
    await expect(alert).toContainText(failure === 'error' ? 'Cancellation IPC refused' : 'Cancellation was not acknowledged');
    await expect(alert).toContainText('may still be running');
    await expect(page.locator('gk-file-media').getByRole('img')).toHaveCount(0);
    await page.evaluate(() => { (window as any).__media.cancelReplies = [true]; });
    await page.getByRole('button', { name: 'Retry cancellation', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry cancellation', exact: true })).toHaveCount(0);
    await page.evaluate(() => (window as any).__media.finish());
    await expect(page.getByText('Content load dismissed.', { exact: false })).toBeVisible();
    await expect(page.locator('gk-file-media').getByRole('img')).toHaveCount(0);
  });
}

test('does not report a cancellation failure after the held read already finished', async ({ page }) => {
  await prepare(page, raster(), 'held');
  await page.evaluate(() => { (window as any).__media.cancelReplies = ['held']; });
  await page.getByRole('button', { name: 'Cancel content load', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__media.finishCancel)).toBe('function');
  await page.evaluate(() => (window as any).__media.finish());
  await expect(page.getByText('Content load dismissed.', { exact: false })).toBeVisible();
  await page.evaluate(() => (window as any).__media.finishCancel(false));
  await expect(page.locator('gk-file-media').getByRole('alert')).toHaveText(/Content load dismissed/);
  await expect(page.locator('gk-file-media').getByRole('img')).toHaveCount(0);
});

test('allows another cancellation request when the first reply never arrives', async ({ page }) => {
  await prepare(page, raster(), 'held');
  await page.evaluate(() => { (window as any).__media.cancelReplies = ['held']; });
  await page.getByRole('button', { name: 'Cancel content load', exact: true }).click();
  await expect(page.locator('gk-file-media').getByRole('alert')).toContainText('Cancellation was not acknowledged');
  await page.evaluate(() => { (window as any).__media.cancelReplies = [true]; });
  await page.getByRole('button', { name: 'Retry cancellation', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Cancellation requested', exact: true })).toBeVisible();
  await page.evaluate(() => {
    const state = (window as any).__media;
    state.finishCancel(true);
    state.finish();
  });
  await expect(page.getByText('Content load dismissed.', { exact: false })).toBeVisible();
  await expect(page.locator('gk-file-media').getByRole('img')).toHaveCount(0);
});

test('ignores a late cancellation rejection after a newer request succeeds', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', error => errors.push(error));
  await prepare(page, raster(), 'held');
  await page.evaluate(() => { (window as any).__media.cancelReplies = ['held']; });
  await page.getByRole('button', { name: 'Cancel content load', exact: true }).click();
  await expect(page.locator('gk-file-media').getByRole('alert')).toContainText('Cancellation was not acknowledged');
  await page.evaluate(() => { (window as any).__media.cancelReplies = [true]; });
  await page.getByRole('button', { name: 'Retry cancellation', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Cancellation requested', exact: true })).toBeVisible();
  await page.evaluate(async () => {
    (window as any).__media.failCancel(new Error('Late cancellation failure'));
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  await expect(page.getByRole('button', { name: 'Cancellation requested', exact: true })).toBeVisible();
  await expect(page.locator('gk-file-media').getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
  await page.evaluate(() => (window as any).__media.finish());
  await expect(page.getByText('Content load dismissed.', { exact: false })).toBeVisible();
});

test('returns keyboard focus to retry after a dismissed content read finishes', async ({ page }) => {
  await prepare(page, raster(), 'held');
  const cancel = page.getByRole('button', { name: 'Cancel content load', exact: true });
  await cancel.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Waiting for the content read to stop.', { exact: false })).toBeVisible();
  await page.evaluate(() => (window as any).__media.finish());
  await expect(page.getByRole('button', { name: 'Retry content load', exact: true })).toBeFocused();
});

test('does not steal focus if the user leaves the cancel control while the read finishes', async ({ page }) => {
  await prepare(page, raster(), 'held');
  await page.getByRole('button', { name: 'Cancel content load', exact: true }).focus();
  await page.keyboard.press('Enter');
  const diff = page.getByRole('group', { name: 'File view', exact: true }).getByRole('button', { name: 'Diff', exact: true });
  await diff.focus();
  await page.evaluate(() => (window as any).__media.finish());
  await expect(page.getByRole('button', { name: 'Retry content load', exact: true })).toBeVisible();
  await expect(diff).toBeFocused();
});

test('destroys a content view on navigation and never applies a late old selection', async ({ page }) => {
  await prepare(page, raster(), 'held');
  await expect(page.getByRole('button', { name: 'Cancel content load', exact: true })).toBeVisible();
  const operationId = await mediaOperationId(page);
  await page.getByRole('group', { name: 'File view', exact: true }).getByRole('button', { name: 'Diff', exact: true }).click();
  await expect(page.locator('gk-file-media')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as any).__media.calls
    .filter((call: any) => call.command === 'cancel_git_operation')
    .map((call: any) => call.args.operationId))).toEqual([operationId]);
  await page.evaluate(async () => { (window as any).__media.finish(); await Promise.resolve(); });
  await expect(page.locator('gk-file-media')).toHaveCount(0);
});

test('shares an in-flight cancellation when navigation destroys the content view', async ({ page }) => {
  await prepare(page, raster(), 'held');
  await page.evaluate(() => { (window as any).__media.cancelReplies = ['held', true]; });
  const operationId = await mediaOperationId(page);
  await page.getByRole('button', { name: 'Cancel content load', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__media.finishCancel)).toBe('function');
  await page.getByRole('group', { name: 'File view', exact: true }).getByRole('button', { name: 'Diff', exact: true }).click();
  await expect(page.locator('gk-file-media')).toHaveCount(0);
  await page.evaluate(() => (window as any).__media.finishCancel(false));
  await expect.poll(() => page.evaluate(() => (window as any).__media.calls
    .filter((call: any) => call.command === 'cancel_git_operation')
    .map((call: any) => call.args.operationId))).toEqual([operationId, operationId]);
  expect(await page.evaluate(() => (window as any).__media.git.error())).toBeNull();
  await page.evaluate(() => (window as any).__media.finish());
});

test('retries cancellation after navigation and reports an unacknowledged read', async ({ page }) => {
  await prepare(page, raster(), 'held');
  await page.evaluate(() => {
    (window as any).__media.cancelReplies = [false, false, false];
    (window as any).__media.git.error.set('A separate Git error.');
  });
  const operationId = await mediaOperationId(page);
  await page.getByRole('group', { name: 'File view', exact: true }).getByRole('button', { name: 'Diff', exact: true }).click();
  await expect(page.locator('gk-file-media')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as any).__media.calls
    .filter((call: any) => call.command === 'cancel_git_operation')
    .map((call: any) => call.args.operationId))).toEqual([operationId, operationId, operationId]);
  const warning = page.getByRole('region', { name: 'Background operation warnings' });
  await expect(warning.getByRole('alert')).toContainText('previous content read may still be running');
  expect(await page.evaluate(() => (window as any).__media.git.error())).toBe('A separate Git error.');
  await warning.getByRole('button', { name: 'Dismiss background operation warning' }).click();
  await expect(warning).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__media.git.error())).toBe('A separate Git error.');
  await page.evaluate(() => (window as any).__media.finish());
  await expect(page.locator('gk-file-media')).toHaveCount(0);
});

for (const width of [320, 360, 700, 780, 1051, 1440]) {
  test(`keeps content controls and side metadata usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await prepare(page);
    await expect(page.getByText('Displayed orientation: 3 × 2 px', { exact: true })).toHaveCount(2);
    const host = page.locator('gk-file-media');
    const controls = page.getByRole('group', { name: 'File view', exact: true }).getByRole('button');
    for (const control of await controls.all()) {
      const box = await control.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
    }
    const toolbar = await page.locator('.diff-workspace-toolbar').boundingBox();
    expect(toolbar).not.toBeNull();
    const back = await page.locator('.diff-back').boundingBox();
    const identity = await page.locator('.diff-file-identity').boundingBox();
    expect(back).not.toBeNull(); expect(identity).not.toBeNull();
    expect(back!.x + back!.width).toBeLessThanOrEqual(identity!.x + 1);
    const toolbarBoxes = await page.locator('.diff-workspace-toolbar button:visible').evaluateAll(elements => elements.map(element => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { label: element.getAttribute('aria-label') ?? element.textContent, x, y, width, height };
    }));
    for (let index = 0; index < toolbarBoxes.length; index++) {
      const current = toolbarBoxes[index];
      expect(current.x, current.label ?? '').toBeGreaterThanOrEqual(toolbar!.x - 1);
      expect(current.x + current.width, current.label ?? '').toBeLessThanOrEqual(toolbar!.x + toolbar!.width + 1);
      for (const other of toolbarBoxes.slice(index + 1)) {
        const overlapX = Math.min(current.x + current.width, other.x + other.width) - Math.max(current.x, other.x);
        const overlapY = Math.min(current.y + current.height, other.y + other.height) - Math.max(current.y, other.y);
        expect(overlapX > 1 && overlapY > 1, `${current.label} overlaps ${other.label}`).toBe(false);
      }
    }
    expect(await host.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    for (const name of ['Both sides', 'Before only', 'After only', 'Fit images', 'Actual size']) {
      await expect(host.getByRole('button', { name, exact: true })).toBeVisible();
    }
    await page.screenshot({ path: test.info().outputPath(`media-${width}.png`), fullPage: true });
  });
}

for (const url of ['https://example.test/forbidden.png', 'data:text/html;base64,PHNjcmlwdD50aHJvdyAxPC9zY3JpcHQ+', 'data:image/svg+xml;base64,PHN2Zy8+']) {
  test(`refuses a non-raster response URI ${url.split(',')[0]}`, async ({ page }) => {
    const requests: string[] = [];
    page.on('request', request => { if (request.url().includes('example.test')) requests.push(request.url()); });
    await prepare(page, { ...raster(), dataUrl: url });
    const host = page.locator('gk-file-media');
    await expect(host.getByText('Image response is invalid. Reload content to try again.', { exact: true })).toHaveCount(2);
    await expect(host.locator('img, iframe, object, embed')).toHaveCount(0);
    expect(requests).toEqual([]);
  });
}

test('Markdown files render inertly from the selected commit content', async ({ page }) => {
  const text = '# Project title\n\nSome **bold** text with [a link](https://example.com) and <img src=x onerror="window.__mdRan=true">.\n';
  const side = { label: 'Selected commit', path: 'README.md', state: 'text', oid: 'a'.repeat(40), size: String(text.length),
    raster: null, dataUrl: null, lfs: null, markdownText: text, message: null };
  await prepare(page, side as any);
  const preview = page.getByRole('region', { name: 'After Markdown preview', exact: true });
  await expect(preview.getByRole('heading', { name: 'Project title' })).toBeVisible();
  await expect(preview.locator('strong')).toHaveText('bold');
  await expect(preview.locator('a, img')).toHaveCount(0);
  await expect(preview).toContainText('https://example.com');
  expect(await page.evaluate(() => (window as any).__mdRan)).toBeUndefined();
});

test('commit JSON opens as formatted code with independent line gutters and folds', async ({ page }) => {
  const jsonText = String.raw`{"config":{"items":[{"id":9007199254740993,"id":1.00e+3,"a\":b,}":"<b>literal</b>"}]},"empty":[]}`;
  await prepare(page, { ...raster(), state: 'text', path: 'example.json', raster: null, dataUrl: null, jsonText } as any);
  const after = page.getByRole('region', { name: 'After JSON preview' });
  const before = page.getByRole('region', { name: 'Before JSON preview' });
  const code = after.getByRole('textbox', { name: 'After JSON preview' });
  await expect(page.getByRole('button', { name: 'After only' })).toHaveAttribute('aria-pressed', 'true');
  await expect(before).toHaveCount(0);
  await expect(code).toContainText('9007199254740993');
  await after.screenshot({ path: test.info().outputPath('json-commit-viewer.png') });
  await page.getByRole('button', { name: 'Both sides' }).click();
  const lines = code.locator('.cm-line');
  await expect(lines).toHaveText(['{', '"config": {', '"items": [', '{', '"id": 9007199254740993,',
    '"id": 1.00e+3,', String.raw`"a\":b,}": "<b>literal</b>"`, '}', ']', '},', '"empty": []', '}']);
  expect(await lines.nth(4).textContent()).toBe('        "id": 9007199254740993,');
  await expect(after.locator('.cm-lineNumbers')).toContainText('12');
  await expect(code.locator('.json-indent').first()).toBeVisible();
  await expect(code.locator('b')).toHaveCount(0);
  const folds = after.locator('.cm-foldGutter [title="Fold line"]');
  await folds.nth(2).click();
  await expect(lines.filter({ hasText: '"items"' }).locator('.cm-foldPlaceholder')).toBeVisible();
  await expect(code).not.toContainText('9007199254740993');
  await expect(before.getByRole('textbox')).toContainText('9007199254740993');
  await after.getByRole('button', { name: 'Unfold all' }).click();
  await expect(code).toContainText('9007199254740993');
  await folds.nth(1).click();
  await expect(code).not.toContainText('"items"');
  await after.getByRole('button', { name: 'Fold all', exact: true }).click();
  await expect(lines).toHaveCount(1);
  await after.getByRole('button', { name: 'Unfold all' }).click();
  await expect(lines).toHaveCount(12);
  await lines.nth(1).click();
  await code.press('Control+Shift+[');
  await expect(lines.filter({ hasText: '"config"' }).locator('.cm-foldPlaceholder')).toBeVisible();
  await code.press('Control+Shift+]');
  await expect(lines).toHaveCount(12);
});

test('large JSON scrolls continuously, finds offscreen values, and stays read-only', async ({ page }) => {
  const jsonText = JSON.stringify(Array.from({ length: 5000 }, (_, i) => `value-${i}`));
  await prepare(page, { ...raster(), state: 'text', path: 'list.json', raster: null, dataUrl: null, jsonText } as any);
  const after = page.getByRole('region', { name: 'After JSON preview' });
  const code = after.getByRole('textbox', { name: 'After JSON preview' });
  await expect(after).toContainText('5002 lines');
  await expect(code).toContainText('"value-0"');
  expect(await code.locator('.cm-line').count()).toBeLessThan(150);
  await after.getByRole('button', { name: 'Find in JSON' }).click();
  const find = after.getByRole('textbox', { name: 'Find', exact: true });
  await find.pressSequentially('value-4999');
  await find.press('Enter');
  await expect(code).toContainText('"value-4999"');
  await find.press('Escape');
  await expect(find).toHaveCount(0);
  await expect(code).toBeFocused();
  await page.keyboard.type('do not edit');
  await expect(code).not.toContainText('do not edit');
  await expect(code).toContainText('value-4999');

  await page.evaluate(() => {
    const state = (window as any).__media;
    state.response = { ...state.response, before: { ...state.response.before, oid: 'b'.repeat(40), jsonText: '{"partial":' } };
  });
  await page.getByRole('button', { name: 'Reload content' }).click();
  await page.getByRole('button', { name: 'Both sides' }).click();
  const before = page.getByRole('region', { name: 'Before JSON preview' });
  await expect(before).toContainText('not valid JSON');
  await expect(before.getByRole('button', { name: 'Formatted' })).toBeDisabled();
  await expect(before.getByRole('textbox')).toHaveText('{"partial":');
  await expect(after.getByRole('button', { name: 'Formatted' })).toHaveAttribute('aria-pressed', 'true');
  await expect(after).toContainText('5002 lines');
});

test('formatted and original JSON preserve syntax colors and copy the exact blob text', async ({ page }) => {
  const jsonText = '\uFEFF{\r\n  ' + String.raw`"k\"ey" : "<b>true</b>", "n": -1.00E+30, "ok": false, "missing": null, "list": [1]` + '\r\n}\n';
  await prepare(page, { ...raster(), state: 'text', path: 'example.json', raster: null, dataUrl: null, jsonText } as any);
  const preview = page.getByRole('region', { name: 'After JSON preview' });
  const code = preview.getByRole('textbox', { name: 'After JSON preview' });
  const tokens = [String.raw`"k\"ey"`, '"<b>true</b>"', '-1.00E+30', 'false', 'null'];
  for (const theme of ['khronos', 'midnight']) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    for (const mode of ['Formatted', 'Original']) {
      await preview.getByRole('button', { name: mode, exact: true }).click();
      const colors = new Set<string>();
      for (const text of tokens) {
        const token = code.getByText(text, { exact: true });
        await expect(token).toBeVisible();
        colors.add(await token.evaluate(el => getComputedStyle(el).color));
      }
      expect(colors.size).toBe(tokens.length);
    }
  }
  await expect(code.locator('.cm-line')).toHaveCount(4);
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true,
    value: { writeText: async (value: string) => { (window as any).__jsonCopy = value; } } }));
  await preview.getByRole('button', { name: 'Copy original JSON source' }).click();
  await expect(preview.getByRole('status')).toHaveText('Original source copied.');
  expect(await page.evaluate(() => (window as any).__jsonCopy)).toBe(jsonText);
});

test('JSON copy feedback belongs to the latest click in the same presentation', async ({ page }) => {
  await prepare(page, { ...raster(), state: 'text', path: 'example.json', raster: null, dataUrl: null, jsonText: '{"a":1}' } as any);
  const preview = page.getByRole('region', { name: 'After JSON preview' });
  const status = preview.locator('footer').getByRole('status');
  await page.evaluate(() => {
    const replies: Array<(ok: boolean) => void> = (window as any).__copyReplies = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: () => new Promise<void>((resolve, reject) => replies.push(ok => ok ? resolve() : reject(new Error('Denied')))),
    } });
  });
  const source = preview.getByRole('button', { name: 'Copy original JSON source' });
  await source.click();
  await preview.getByRole('button', { name: 'Copy pointer' }).click();
  await page.evaluate(() => (window as any).__copyReplies[1](true));
  await expect(status).toHaveText('JSON Pointer copied.');
  await page.evaluate(() => (window as any).__copyReplies[0](false));
  await expect(status).toHaveText('JSON Pointer copied.');

  await source.click();
  await preview.getByRole('button', { name: 'Original', exact: true }).click();
  await expect(preview.getByRole('textbox').locator('.cm-line')).toHaveCount(1);
  await page.evaluate(() => (window as any).__copyReplies[2](true));
  await expect(status).toBeEmpty();
});

test('JSON change navigation reveals folded fields and copies their escaped pointers', async ({ page }) => {
  const side = (jsonText: string) => ({ ...raster(), state: 'text', path: 'cfg.json', raster: null, dataUrl: null, jsonText } as any);
  await prepare(page, side('{"svc":{"a/b~c":{"limit":5,"added":false}}}'), 'ready',
    side('{"svc":{"a/b~c":{"limit":3,"removed":true}}}'));
  const after = page.getByRole('region', { name: 'After JSON preview' });
  const code = after.getByRole('textbox');
  await expect(code.locator('.json-changed')).toHaveText('"limit": 5');
  await expect(code.locator('.json-added')).toHaveText('"added": false');
  await after.getByRole('button', { name: 'Fold to level 2' }).click();
  await expect(code.locator('.cm-foldPlaceholder')).toHaveText('… 2 properties');
  await after.getByRole('button', { name: 'Next JSON change' }).click();
  await expect(code.locator('.cm-foldPlaceholder')).toHaveCount(0);
  await expect(after).toContainText('1 of 3 · Changed: svc › a/b~c › limit · 3 → 5');
  await expect(after.getByLabel('JSON path')).toHaveText('svc › a/b~c › limit');
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true,
    value: { writeText: async (value: string) => { (window as any).__pointer = value; } } }));
  await after.getByRole('button', { name: 'Copy pointer' }).click();
  expect(await page.evaluate(() => (window as any).__pointer)).toBe('/svc/a~1b~0c/limit');
  await after.getByRole('button', { name: 'Previous JSON change' }).click();
  await expect(after).toContainText('3 of 3 · Removed: svc › a/b~c › removed');
  await page.getByRole('button', { name: 'Both sides' }).click();
  const before = page.getByRole('region', { name: 'Before JSON preview' });
  await expect(before.locator('.json-removed')).toHaveText('"removed": true');
});

test('JSON remembers folds, selection and scroll per side and presentation', async ({ page }) => {
  const jsonText = JSON.stringify({ items: Array.from({ length: 350 }, (_, i) => ({ id: i, nested: { ok: true } })) });
  await prepare(page, { ...raster(), state: 'text', path: 'items.json', raster: null, dataUrl: null, jsonText } as any);
  const after = page.getByRole('region', { name: 'After JSON preview' });
  const code = after.getByRole('textbox', { name: 'After JSON preview' });
  await after.getByRole('button', { name: 'Find in JSON' }).click();
  const search = after.getByRole('textbox', { name: 'Find', exact: true });
  await search.fill('nested');
  await search.press('Escape');
  await after.getByRole('button', { name: 'Fold to level 2' }).click();
  await expect(code.locator('.cm-foldPlaceholder').first()).toHaveText('… 2 properties');
  await code.press('Control+End');
  await code.press('ArrowUp');
  await expect.poll(() => after.locator('.cm-scroller').evaluate(el => el.scrollTop)).toBeGreaterThan(500);
  const place = () => after.locator('.cm-scroller').evaluate(el => {
    const top = el.getBoundingClientRect().top;
    const line = Array.from(el.querySelectorAll('.cm-lineNumbers .cm-gutterElement')).find(n =>
      n.getBoundingClientRect().top >= top && n.getBoundingClientRect().height > 0 && getComputedStyle(n).visibility !== 'hidden');
    return { top: el.scrollTop, line: line?.textContent };
  });
  const scroll = await place();
  const breadcrumb = await after.getByLabel('JSON path').textContent();
  await after.getByRole('button', { name: 'Original', exact: true }).click();
  await expect(after).toContainText('1 line');
  await page.getByRole('button', { name: 'Before only' }).click();
  await expect(after).toHaveCount(0);
  await page.getByRole('button', { name: 'After only' }).click();
  await expect(after.getByRole('button', { name: 'Original', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await after.getByRole('button', { name: 'Formatted' }).click();
  await expect(code.locator('.cm-foldPlaceholder').first()).toBeVisible();
  await expect(after.getByLabel('JSON path')).toHaveText(breadcrumb!);
  expect(scroll.line).toBeTruthy();
  await expect.poll(place).toEqual(scroll);
  await page.getByRole('button', { name: 'Before only' }).click();
  await page.getByRole('button', { name: 'After only' }).click();
  await expect.poll(place).toEqual(scroll);
  await after.getByRole('button', { name: 'Find in JSON' }).click();
  await expect(search).toHaveValue('nested');
});

test('invalid JSON points to its first syntax error in the original CRLF source', async ({ page }) => {
  await prepare(page, { ...raster(), state: 'text', path: 'bad.json', raster: null, dataUrl: null, jsonText: '\uFEFF{\r\n  "broken":\r\n}' } as any);
  const after = page.getByRole('region', { name: 'After JSON preview' });
  await after.getByRole('button', { name: 'Go to line 3, column 1' }).click();
  await expect(after.getByRole('textbox')).toBeFocused();
  await expect(after.locator('.json-error')).toHaveText('}');
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('}');
});

test('shows local LFS cache and tool states independently without a remote request', async ({ page }) => {
  const pointer = (cache: string, tool: string) => ({
    ...raster(), raster: null, dataUrl: null, state: 'lfsPointer',
    lfs: { sha256: 'a'.repeat(64), size: '9007199254740993', availability: { cache, tool } },
  });
  await prepare(page, pointer('missing', 'available') as any, 'ready', pointer('presentBySize', 'unavailable') as any);
  const before = page.getByRole('article', { name: 'Before content' });
  const after = page.getByRole('article', { name: 'After content' });
  await expect(before).toContainText('Found in the primary cache; size matches, hash not verified.');
  await expect(before).toContainText('Not available on PATH');
  await expect(after).toContainText('Not found in the primary local cache.');
  await expect(after).toContainText('Available');
  await expect(after).toContainText('Referenced LFS object: 9007199254740993 bytes');
  await expect(after).toContainText('Opening file details does not contact the remote.');
  expect(await page.evaluate(() => (window as any).__media.calls
    .map((call: { command: string }) => call.command).filter((command: string) => command.includes('lfs')))).toEqual([]);
});


test('LFS denial is only attributed after a confirmed fetch and stays with that side', async ({ page }) => {
  const pointer = { ...raster(), raster: null, dataUrl: null, state: 'lfsPointer',
    lfs: { sha256: 'a'.repeat(64), size: '23', availability: { cache: 'missing', tool: 'available' } } };
  await prepare(page, pointer as any, 'lfs-denied');
  const lifecycle = () => page.evaluate(() => (window as any).__media.calls
    .filter((call: { command: string }) => call.command.startsWith('lfs_fetch'))
    .map((call: { command: string }) => call.command));
  const before = page.getByRole('article', { name: 'Before content' });
  const after = page.getByRole('article', { name: 'After content' });
  await expect(after).toContainText('Opening file details does not contact the remote.');
  expect(await lifecycle()).toEqual([]);
  await after.getByRole('button', { name: 'Review LFS fetch' }).click();
  await expect(after).toContainText('Working files, index and references stay unchanged.');
  expect(await lifecycle()).toEqual(['lfs_fetch_preview']);
  await after.getByRole('button', { name: 'Fetch reviewed LFS object' }).click();
  await expect(after.getByRole('status')).toHaveText('Git LFS reported that the reviewed remote denied access.');
  await expect(before).not.toContainText('reviewed remote denied access');
  expect(await lifecycle()).toEqual(['lfs_fetch_preview', 'lfs_fetch_object']);
});


test('a late LFS fetch review cannot cross a retired content side', async ({ page }) => {
  const pointer = { ...raster(), raster: null, dataUrl: null, state: 'lfsPointer',
    lfs: { sha256: 'a'.repeat(64), size: '23', availability: { cache: 'missing', tool: 'available' } } };
  await prepare(page, pointer as any, 'lfs-held');
  const before = page.getByRole('article', { name: 'Before content' });
  const after = page.getByRole('article', { name: 'After content' });
  await after.getByRole('button', { name: 'Review LFS fetch' }).click();
  await expect(after.getByRole('status')).toHaveText('Reviewing committed HEAD…');
  await page.getByRole('button', { name: 'Before only' }).click();
  await expect(after).toHaveCount(0);
  await expect(before.getByRole('button', { name: 'Review LFS fetch' })).toBeEnabled();
  await page.evaluate(() => (window as any).__media.finishLfs());
  await page.getByRole('button', { name: 'Both sides' }).click();
  await expect(after.getByRole('button', { name: 'Review LFS fetch' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Fetch reviewed LFS object' })).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__media.calls
    .filter((call: { command: string }) => call.command.startsWith('lfs_fetch'))
    .map((call: { command: string }) => call.command))).toEqual(['lfs_fetch_preview']);
});

test('shows a verified local LFS image with its pointer and never starts a fetch', async ({ page }) => {
  const pointer = { ...raster(), lfs: { sha256: 'a'.repeat(64), size: '123',
    availability: { cache: 'verified', tool: 'unavailable' } } };
  await prepare(page, pointer as any, 'ready', { ...raster(), state: 'absent', dataUrl: null, raster: null } as any);
  const after = page.getByRole('article', { name: 'After content' });
  await expect(after.getByRole('img')).toBeVisible();
  await expect(after).toContainText('Verified local object: size and SHA-256 match.');
  await expect(after).toContainText('Referenced LFS object: 123 bytes');
  await expect(after).toContainText('Not available on PATH');
  await expect(after.getByRole('button', { name: 'Review LFS fetch' })).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__media.calls
    .filter((call: { command: string }) => call.command.startsWith('lfs_fetch')))).toEqual([]);
});

test('same-sized corrupt LFS content remains a pointer and has no decoded image', async ({ page }) => {
  const corrupt = { ...raster(), state: 'lfsPointer', raster: null, dataUrl: null,
    lfs: { sha256: 'a'.repeat(64), size: '123', availability: { cache: 'hashMismatch', tool: 'available' } } };
  await prepare(page, corrupt as any);
  const after = page.getByRole('article', { name: 'After content' });
  await expect(after).toContainText('Cached content does not match the pointer hash.');
  await expect(after.getByRole('img')).toHaveCount(0);
  await expect(after.getByRole('button', { name: 'Review LFS fetch' })).toHaveCount(0);
});

test('gitlink range is explicit, pins both sides and drops late pages on reload', async ({ page }) => {
  const side = (id: string) => ({ ...raster(), state: 'submodule', oid: id.repeat(40), raster: null, dataUrl: null } as any);
  await prepare(page, side('b'), 'ready', side('a'));
  const panel = page.getByRole('region', { name: 'Local submodule range' });
  await expect(panel).toContainText('a'.repeat(40));
  await expect(panel).toContainText('b'.repeat(40));
  const reads = () => page.evaluate(() => (window as any).__media.calls.filter((call: any) => call.command === 'inspect_gitlink_range'));
  expect(await reads()).toHaveLength(0);
  await panel.getByRole('button', { name: 'Show local commit range' }).click();
  await expect(panel.getByRole('listitem').first()).toContainText('After only');
  await expect(panel.getByRole('listitem').last()).toContainText('Before only');
  expect((await reads())[0].args).toMatchObject({ beforeOid: 'a'.repeat(40), afterOid: 'b'.repeat(40), page: 0,
    request: { path: 'extensionless', previousPath: 'previous.png' } });
  await panel.getByRole('button', { name: 'Next commits' }).click();
  await expect(panel.getByRole('status')).toContainText('Reading local history');
  const held = (await reads())[1].args;
  await page.getByRole('button', { name: 'Reload content' }).click();
  await expect.poll(() => page.evaluate(id => (window as any).__media.calls.some((call: any) =>
    call.command === 'cancel_git_operation' && call.args.operationId === id), held.operationId)).toBe(true);
  await page.evaluate(() => (window as any).__media.finishRange({ more: false, shallow: false,
    commits: [{ oid: 'c'.repeat(40), subject: 'Late row', added: true }] }));
  await expect(panel.getByRole('button', { name: 'Show local commit range' })).toBeVisible();
  await expect(panel).not.toContainText('Late row');
});
