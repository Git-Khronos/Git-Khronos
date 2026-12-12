import { expect, test } from '@playwright/test';
import { openPreviewRepository } from './preview-repository-ready';

const first = 'a'.repeat(40);
const second = 'b'.repeat(40);

test.beforeEach(async ({ page }) => {
  await openPreviewRepository(page, page.locator('.commit-row[data-commit-oid]').first());
  await page.evaluate(({ first, second }) => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'merge inspector fixture' }));
    const repo = git.repository();
    const commit = repo.commits.find((row: any) => row.subject === 'Polish repository activity drawer');
    const fixture: any = { oid: commit.oid, repoId: repo.id, calls: [] };
    (window as any).__mergeInspector = fixture;
    git.repositories.update((repos: any[]) => repos.map(item => item.id === repo.id ? {
      ...item, commits: item.commits.map((row: any) => row.oid === commit.oid
        ? { ...row, parents: [first, second] } : row),
    } : item));
    const file = (path: string, additions: number) => ({ status: 'A', path, previousPath: null, additions, deletions: 0 });
    (window as any).__TAURI_INTERNALS__ = { invoke: (command: string, args: any) => {
      fixture.calls.push({ command, args });
      const alternate = args?.parentOid === second;
      if (command === 'inspect_commit') {
        const details = {
          oid: args.oid, message: 'Owned merge inspector fixture', signature: { status: 'unsigned' },
          files: alternate ? [file('receiving.txt', 2), file('shared.txt', 2)]
            : fixture.emptyFirst ? [] : [file('shared.txt', 1)], filesTruncated: !alternate && !!fixture.firstTruncated,
        };
        if (alternate && fixture.holdAlternate) {
          return new Promise(resolve => { fixture.finishAlternate = () => resolve(details); });
        }
        if (alternate && fixture.refuseAlternate) return Promise.reject({ message: 'The chosen parent is unavailable.' });
        return Promise.resolve(details);
      }
      if (command === 'inspect_commit_file') {
        const data = { oid: args.oid, path: args.path, truncated: false, patch: alternate
          ? '@@ -0,0 +1,2 @@\n+second-parent line\n+second-parent extra\n' : '@@ -0,0 +1 @@\n+first-parent line\n' };
        if (fixture.holdPatch) return new Promise(resolve => { fixture.finishPatch = () => resolve(data); });
        return Promise.resolve(data);
      }
      if (command === 'refresh_repository_status') return Promise.resolve(git.repository().status);
      if (command === 'refresh_repository') return Promise.resolve(git.repository());
      return Promise.reject({ message: `Unexpected command ${command}` });
    } };
  }, { first, second });
});

test('one merge parent owns the list, counts, patch, and file content', async ({ page }) => {
  await page.getByText('Polish repository activity drawer', { exact: true }).first().click();
  const inspector = page.locator('.commit-panel');
  const picker = inspector.getByRole('combobox', { name: 'Compare against merge parent' });
  await expect(picker).toHaveValue(first);
  await expect(picker.locator('option:checked')).toContainText('first parent');
  const file = inspector.getByRole('button', { name: 'Open diff for shared.txt' });
  await expect(file.locator('.file-line-stats')).toContainText('+1');
  await file.click();
  const diff = page.getByRole('region', { name: 'Diff viewer' });
  await expect(diff).toContainText('first-parent line');
  await picker.selectOption(second);
  await expect(inspector.getByRole('button', { name: 'Changed Files (2)' })).toBeVisible();
  await expect(file.locator('.file-line-stats')).toContainText('+2');
  await expect(diff).toContainText('second-parent extra');
  await expect(diff).not.toContainText('first-parent line');

  const result = await page.evaluate(() => {
    const { calls, oid, repoId } = (window as any).__mergeInspector;
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    return { calls: calls.filter((entry: any) => /^inspect_commit(?:_file)?$/.test(entry.command)),
      oid, repoId, media: app.activeMediaSelection()?.request };
  });
  expect(result.calls).toEqual([
    { command: 'inspect_commit', args: { repoId: result.repoId, oid: result.oid } },
    { command: 'inspect_commit_file', args: { repoId: result.repoId, oid: result.oid, path: 'shared.txt', previousPath: null } },
    { command: 'inspect_commit', args: { repoId: result.repoId, oid: result.oid, parentOid: second } },
    { command: 'inspect_commit_file', args: { repoId: result.repoId, oid: result.oid, path: 'shared.txt', previousPath: null, parentOid: second } },
  ]);
  expect(result.media.context).toEqual({ kind: 'revisions', baseOid: second, targetOid: result.oid });
});

test('a late alternate baseline cannot replace the current parent', async ({ page }) => {
  await page.evaluate(() => { (window as any).__mergeInspector.holdAlternate = true; });
  await page.getByText('Polish repository activity drawer', { exact: true }).first().click();
  const inspector = page.locator('.commit-panel');
  const picker = inspector.getByRole('combobox', { name: 'Compare against merge parent' });
  await expect(inspector.getByRole('button', { name: 'Open diff for shared.txt' })).toBeVisible();
  await picker.selectOption(second);
  await expect.poll(() => page.evaluate(() => !!(window as any).__mergeInspector.finishAlternate)).toBe(true);
  await expect(inspector.getByRole('button', { name: /Open diff for/ })).toHaveCount(0);
  await picker.selectOption(first);
  await expect(inspector.getByRole('button', { name: 'Changed Files (1)' })).toBeVisible();
  await page.evaluate(() => (window as any).__mergeInspector.finishAlternate());
  await expect(picker).toHaveValue(first);
  await expect(inspector.getByRole('button', { name: 'Changed Files (1)' })).toBeVisible();
  await expect(inspector.getByRole('button', { name: 'Open diff for receiving.txt' })).toHaveCount(0);
});

test('a late file patch for the same path cannot overwrite the new baseline', async ({ page }) => {
  await page.getByText('Polish repository activity drawer', { exact: true }).first().click();
  const inspector = page.locator('.commit-panel');
  const picker = inspector.getByRole('combobox', { name: 'Compare against merge parent' });
  const file = inspector.getByRole('button', { name: 'Open diff for shared.txt' });
  await page.evaluate(() => { (window as any).__mergeInspector.holdPatch = true; });
  await file.click();
  await expect.poll(() => page.evaluate(() => !!(window as any).__mergeInspector.finishPatch)).toBe(true);
  await page.evaluate(() => { (window as any).__mergeInspector.holdPatch = false; });
  await picker.selectOption(second);
  await expect(inspector.getByRole('button', { name: 'Changed Files (2)' })).toBeVisible();
  await file.click();
  const diff = page.getByRole('region', { name: 'Diff viewer' });
  await expect(diff).toContainText('second-parent extra');
  await page.evaluate(() => (window as any).__mergeInspector.finishPatch());
  await expect(diff).toContainText('second-parent extra');
  await expect(diff).not.toContainText('first-parent line');
});

for (const truncated of [false, true]) {
  test(`an empty first-parent result is distinct from a list limit (truncated=${truncated})`, async ({ page }) => {
    await page.evaluate(truncated => {
      const fixture = (window as any).__mergeInspector;
      fixture.emptyFirst = true;
      fixture.firstTruncated = truncated;
      fixture.refuseAlternate = true;
    }, truncated);
    await page.getByText('Polish repository activity drawer', { exact: true }).first().click();
    const inspector = page.locator('.commit-panel');
    const picker = inspector.getByRole('combobox', { name: 'Compare against merge parent' });
    await expect(inspector).toContainText(truncated
      ? 'The file list is incomplete; the selected parent may have changes.'
      : 'This merge has no file changes relative to the selected parent.');
    await picker.selectOption(second);
    await expect(page.getByRole('alert')).toContainText('The chosen parent is unavailable.');
    await expect(picker).toHaveValue(second);
    await expect(inspector.getByRole('button', { name: /Changed Files/ })).toHaveCount(0);
  });
}
