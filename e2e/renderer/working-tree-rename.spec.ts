import { expect, test, type Page } from '@playwright/test';
import type { RepositoryStatus, WorkingTreeEntry } from '@git-khronos/contracts';

async function installRename(page: Page, fixture?: Pick<RepositoryStatus, 'entries' | 'staged' | 'unstaged' | 'untracked' | 'conflicted'>): Promise<string> {
  await page.goto('/');
  await expect(page.locator('#unstaged-files-list')).toBeVisible();
  return page.evaluate(fixture => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    const repo = git.repository();
    const { status } = repo;
    const make = (indexStatus: string, worktreeStatus: string): RepositoryStatus => ({
      ...status, staged: indexStatus === 'R' ? 1 : 0, unstaged: worktreeStatus === 'R' ? 1 : 0,
      untracked: 0, conflicted: 0, entryCount: 1, entriesTruncated: false,
      entries: [{ path: 'after.txt', previousPath: 'before.txt', indexStatus, worktreeStatus, conflicted: false }],
    });
    let current = fixture ? { ...make(' ', 'R'), ...fixture, entryCount: fixture.entries.length } : make(' ', 'R');
    const staged = make('R', ' ');
    const reset = {
      ...make(' ', 'R'), untracked: 1, entryCount: 2,
      entries: [
        { path: 'before.txt', indexStatus: ' ', worktreeStatus: 'D', conflicted: false },
        { path: 'after.txt', indexStatus: '?', worktreeStatus: '?', conflicted: false },
      ],
    };
    const calls: { command: string; args: any }[] = [];
    (window as any).__indexRenameCalls = calls;
    (window as any).__TAURI_INTERNALS__ = { invoke: async (command: string, args: any) => {
      if (command === 'stage_worktree_rename') {
        current = staged;
      } else if (command === 'unstage_index_rename') {
        current = reset;
      }
      if (command.includes('stage_')) calls.push({ command, args });
      if (command === 'inspect_working_tree_file') {
        calls.push({ command, args });
        return { ...args, truncated: false, patch: [
          'diff --git a/before.txt b/after.txt', 'similarity index 80%',
          'rename from before.txt', 'rename to after.txt',
          '--- a/before.txt', '+++ b/after.txt', '@@ -1,2 +1,2 @@',
          ' retained', '-old', '+new', '',
        ].join('\n') };
      }
      if (command === 'working_tree_change_summary') return { staged: null, unstaged: null };
      return current;
    } };
    git.repositories.set([{ ...repo, status: current }]);
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
    return repo.id as string;
  }, fixture);
}

for (const layout of ['Path', 'Tree'] as const) {
  test(`the Stage and Unstage buttons move both reviewed rename paths in the ${layout} layout`, async ({ page }) => {
    const repoId = await installRename(page);
    await page.getByRole('button', { name: layout, exact: true }).click();
    const unstaged = page.getByRole('region', { name: 'Unstaged files' });
    const staged = page.getByRole('region', { name: 'Staged files' });
    const stage = unstaged.getByRole('button', { name: 'Stage after.txt', exact: true });
    const unstage = staged.getByRole('button', { name: 'Unstage after.txt', exact: true });
    await expect(stage).toHaveAttribute('title', 'Stage before.txt → after.txt');
    await stage.click();
    await expect(unstage).toHaveAttribute('title', 'Unstage before.txt → after.txt');
    await expect(staged.getByRole('button', { name: 'Discard changes in after.txt' })).toHaveCount(0);
    await unstage.click();
    await expect(unstaged.getByRole('button', { name: 'Stage before.txt', exact: true })).toBeVisible();
    await expect(stage).toHaveAttribute('title', 'Stage after.txt');
    expect(await page.evaluate(() => (window as any).__indexRenameCalls)).toEqual([
      { command: 'stage_worktree_rename', args: { repoId, source: 'before.txt', destination: 'after.txt' } },
      { command: 'unstage_index_rename', args: { repoId, source: 'before.txt', destination: 'after.txt' } },
    ]);
  });
}

test('working-tree rename filtering and the diff use the source path without offering partial changes', async ({ page }) => {
  const repoId = await installRename(page);
  await page.getByRole('searchbox', { name: 'Filter changed files' }).fill('before.txt');
  const row = page.locator('#unstaged-files-list').getByRole('button', { name: 'View changes in after.txt' });
  await expect(row).toBeVisible();
  await expect(page.getByRole('img', { name: 'Renamed from before.txt, not staged yet' })).toBeVisible();
  await page.getByRole('button', { name: 'Tree', exact: true }).click();
  await row.click();
  const diff = page.getByRole('region', { name: 'Diff viewer' });
  await expect(diff.getByText('Renamed from before.txt', { exact: true })).toBeVisible();
  await expect(diff.getByText('Stage or unstage the whole rename from Changes.')).toBeVisible();
  await expect(diff.locator('.diff-additions')).toContainText('+1');
  await expect(diff.locator('.diff-deletions')).toContainText('−1');
  await expect(diff.getByRole('button', { name: 'Stage Hunk' })).toHaveCount(0);
  await expect(diff.getByRole('button', { name: /select added line/i })).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__indexRenameCalls)).toEqual([
    { command: 'inspect_working_tree_file', args: { repoId, path: 'after.txt', staged: false, previousPath: 'before.txt' } },
  ]);
});

test('growing and shortening a changed-files filter follows a rename between sections', async ({ page }) => {
  await installRename(page);
  const filter = page.getByRole('searchbox', { name: 'Filter changed files' });
  const stage = page.getByRole('button', { name: 'Stage after.txt', exact: true });
  const unstage = page.getByRole('button', { name: 'Unstage after.txt', exact: true });
  await filter.fill('before');
  await expect(stage).toBeVisible();
  await filter.fill('before.txt');
  await expect(stage).toBeVisible();
  await filter.fill('before.txtX');
  await expect(stage).toHaveCount(0);
  await filter.press('Backspace');
  await expect(stage).toBeVisible();
  await stage.click();
  await expect(stage).toHaveCount(0);
  await expect(unstage).toBeVisible();
  await filter.fill('after');
  await expect(unstage).toBeVisible();
  await filter.clear();
  await expect(unstage).toBeVisible();
});

test('one unstaged move is searchable by its old directory and discard reviews both paths', async ({ page }) => {
  await installRename(page, { staged: 0, unstaged: 1, untracked: 0, conflicted: 0, entries: [{
    path: 'group/data.json', previousPath: 'old/data.json', indexStatus: ' ', worktreeStatus: 'R', conflicted: false,
  }] });
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    app.git.previewDiscard = async (paths: string[]) => { (window as any).__moveDiscardPaths = paths; return null; };
  });
  const region = page.getByRole('region', { name: 'Unstaged files' });
  await page.getByRole('searchbox', { name: 'Filter changed files' }).fill('old/');
  await expect(region.locator('.file-row')).toHaveCount(1);
  await expect(region.getByRole('img', { name: 'Moved from old/data.json, not staged yet' })).toBeVisible();
  await expect(region.locator('.file-name-button')).toContainText('old/data.json');
  await region.getByRole('button', { name: 'Discard changes in group/data.json' }).click();
  expect(await page.evaluate(() => (window as any).__moveDiscardPaths)).toEqual(['old/data.json', 'group/data.json']);
});

for (const theme of ['khronos', 'midnight']) {
  test(`working-tree badges distinguish changes without relying on color in ${theme}`, async ({ page }) => {
    await page.addInitScript(theme => localStorage.setItem('git-khronos.ui.theme', theme), theme);
    const file = (path: string, xy: string, previousPath?: string): WorkingTreeEntry =>
      ({ path, previousPath, indexStatus: xy[0], worktreeStatus: xy[1], conflicted: xy === 'UU' });
    await installRename(page, { staged: 1, unstaged: 3, untracked: 1, conflicted: 1, entries: [
      file('new/data.json', ' R', 'old/data.json'), file('edited.txt', 'AM'), file('removed.txt', ' D'),
      file('untracked.txt', '??'), file('disputed.txt', 'UU'),
    ] });
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const cases = [
      ['Moved', 'Moved from old/data.json, not staged yet'],
      ['Modified', 'Modified, not staged yet'],
      ['Deleted', 'Deleted, not staged yet'],
      ['Untracked', 'New file, not tracked by Git yet'],
      ['Added', 'Added, staged for the next commit'],
      ['Conflict', 'Merge conflict: both sides modified this file'],
    ];
    const colors = new Set<string>();
    const icons = new Set<string>();
    for (const [label, description] of cases) {
      const badge = page.getByRole('img', { name: description, exact: true });
      await expect(badge).toHaveText(label === 'Conflict' ? label : '');
      await badge.hover();
      await expect(badge).toHaveAttribute('title', label === 'Conflict' ? description : label);
      const icon = badge.locator('svg');
      await expect(icon).toBeVisible();
      icons.add(await icon.innerHTML());
      colors.add(await badge.evaluate(el => getComputedStyle(el).color));
    }
    expect(icons.size).toBe(cases.length);
    expect(colors.size).toBe(cases.length);
    const unstaged = page.getByRole('region', { name: 'Unstaged files' });
    await expect(unstaged.getByRole('button', { name: 'View changes in edited.txt' })).toHaveAccessibleDescription('Modified, not staged yet');
    await expect(page.getByRole('button', { name: 'View staged changes in edited.txt' })).toHaveAccessibleDescription('Added, staged for the next commit');
  });
}
