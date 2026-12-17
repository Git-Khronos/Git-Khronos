import { expect, test } from '@playwright/test';
import { openPreviewRepository } from './preview-repository-ready';

const path = 'apps/desktop/src/app/app.component.html';

for (const surface of ['graph', 'file list', 'branch menu'] as const) {
  for (const remount of [true, false]) {
    test(`Cancel focuses the ${surface} ${remount ? 'replacement' : 'region when the opener stays absent'} without a Git write`, async ({ page }) => {
      const row = page.locator('[data-commit-oid="f19b263a8af31408d5f665caf7a5508e108c0fd1"]');
      await openPreviewRepository(page, row);
      const opener = surface === 'graph' ? row : surface === 'file list'
        ? page.getByRole('button', { name: `Discard changes in ${path}`, exact: true })
        : page.getByRole('button', { name: 'Local branch feature/partial-staging', exact: true });
      const handle = await opener.elementHandle();
      const before = await page.evaluate(({ path, surface }) => {
        const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
        const original = app.git.repository();
        const calls: string[] = [];
        (window as any).__reviewFocus = { app, calls, viewport: app.loadedGraphViewport() };
        (window as any).__TAURI_INTERNALS__ = { invoke: (command: string) => {
          calls.push(command);
          if (command === 'preview_discard') return Promise.resolve({
            token: 'focus-review', paths: [path], blockedPaths: [], skippedPaths: [], untracked: 0,
          });
          if (command === 'release_discard_preview') return Promise.resolve();
          if (command === 'refresh_repository_status') return Promise.resolve(original.status);
          return Promise.reject(new Error(`Unexpected Git command during cancellation: ${command}`));
        } };
        if (surface === 'file list') {
          app.git.systemInfo.update((info: object) => ({ ...info, appVersion: 'renderer test' }));
        }
        return { head: original.headOid, branch: original.status.branch, entries: original.status.entries };
      }, { path, surface });

      if (surface === 'file list') await opener.press('Enter');
      else {
        await opener.press('Shift+F10');
        await page.getByRole('menuitem', { name: surface === 'graph' ? 'Revert commit' : 'Delete branch…', exact: true }).press('Enter');
      }
      const review = page.getByRole('alertdialog');
      const cancel = review.getByRole('button', { name: 'Cancel', exact: true });
      await expect(cancel).toBeFocused();
      const mount = (mounted: boolean) => page.evaluate(({ surface, mounted }) => {
        const { app, viewport } = (window as any).__reviewFocus;
        if (surface === 'graph') app.loadedGraphViewport.set(mounted ? viewport : null);
        else if (surface === 'file list') app.fileFilter.set(mounted ? '' : 'not-a-matching-review-file');
        else app.localBranchesOpen.set(mounted);
      }, { surface, mounted });
      await mount(false);
      await expect(opener).toHaveCount(0);
      expect(await handle!.evaluate(node => node.isConnected)).toBe(false);
      if (remount) {
        await mount(true);
        await expect(opener).toBeVisible();
        expect(await handle!.evaluate(node => node.isConnected)).toBe(false);
      }

      await page.keyboard.press('Escape');
      await expect(review).toHaveCount(0);
      const fallback = surface === 'graph' ? page.getByRole('region', { name: 'Commit history', exact: true })
        : surface === 'file list' ? page.getByRole('button', { name: /^Unstaged Files \(/ })
          : page.locator('#reference-section-local .heading-toggle');
      await expect(remount ? opener : fallback).toBeFocused();
      expect(await page.evaluate(() => {
        const { app, calls } = (window as any).__reviewFocus;
        const repo = app.git.repository();
        const reads = new Set(['working_tree_change_summary', 'refresh_repository_status']);
        return { head: repo.headOid, branch: repo.status.branch, entries: repo.status.entries,
          calls: calls.filter((command: string) => !reads.has(command)) };
      })).toEqual({ ...before, calls: surface === 'file list' ? ['preview_discard', 'release_discard_preview'] : [] });
    });
  }
}
