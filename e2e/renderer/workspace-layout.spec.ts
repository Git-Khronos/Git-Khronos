import { expect, test, type Page } from '@playwright/test';
import { openPreviewRepository } from './preview-repository-ready';

const layout = JSON.stringify({
  format: 'git-khronos.workspace-layout', version: 1,
  repositories: [{ id: 'repo-1', label: 'Application' }, { id: 'repo-2', label: 'Tests' }],
  activeId: 'repo-2',
});

async function setup(page: Page) {
  await openPreviewRepository(page, page.locator('.branch-item').first());
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    const workspace = git.activeWorkspace();
    git.workspaces.set([{ ...workspace, repositoryPaths: ['/private/source/a', '/private/source/b'] }]);
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
    const probe = { calls: [] as string[], paths: [] as string[], git, workspaceId: workspace.id,
      repositoryId: git.activeRepositoryId(), finish: null as null | ((path: string) => void), held: false };
    (window as any).__layout = probe;
    (window as any).__TAURI_INTERNALS__ = { invoke: (command: string, args: any) => {
      probe.calls.push(command);
      if (command === 'plugin:dialog|open') return Promise.resolve(probe.paths.shift());
      if (command === 'resolve_workspace_layout_path') {
        const path = args.path === '/alias/a' ? '/mapped/a' : args.path;
        if (probe.held) return new Promise(resolve => { probe.finish = () => resolve(path); });
        return Promise.resolve(path);
      }
      if (command === 'cancel_git_operation') return Promise.resolve(true);
      return Promise.reject(Error(`Unexpected IPC: ${command}`));
    } };
  });
  await page.getByRole('button', { name: /^Workspace: / }).click();
  await page.getByRole('menuitem', { name: 'Repository overview', exact: true }).click();
  return page.getByRole('dialog', { name: 'Workspace center', exact: true });
}

async function startMapping(page: Page) {
  const dialog = await setup(page);
  await dialog.getByRole('button', { name: 'Import workspace layout…' }).click();
  const region = dialog.getByRole('region', { name: 'Portable workspace layout' });
  await region.getByLabel('Workspace layout JSON').fill(layout);
  await region.getByRole('button', { name: 'Preview layout' }).click();
  await region.getByLabel('New workspace name').fill('Remapped');
  return region;
}

test('exports an explicitly selected tab with no source paths', async ({ page }) => {
  const dialog = await setup(page);
  await dialog.getByRole('button', { name: 'Export workspace layout…' }).click();
  const region = dialog.getByRole('region', { name: 'Portable workspace layout' });
  await expect(region.getByLabel('Workspace layout preview')).toHaveCount(0);
  await region.getByRole('checkbox', { name: 'Include /private/source/b' }).check();
  await region.getByLabel('Portable label').nth(1).fill('Tests');
  await region.getByLabel('Preferred tab').selectOption('repo-2');
  const preview = await region.getByLabel('Workspace layout preview').inputValue();
  expect(preview).not.toContain('/private');
  expect(JSON.parse(preview)).toMatchObject({ repositories: [{ id: 'repo-2', label: 'Tests' }], activeId: 'repo-2' });
});

test('maps canonical folders, refuses aliases, and saves without opening or switching anything', async ({ page }) => {
  const region = await startMapping(page);
  const a = region.getByRole('listitem', { name: 'Application (repo-1)' });
  const b = region.getByRole('listitem', { name: 'Tests (repo-2)' });
  await page.evaluate(() => (window as any).__layout.paths.push('/mapped/a', '/alias/a', '/mapped/b'));
  await a.getByRole('button', { name: 'Choose local folder…' }).click();
  await expect(a).toContainText('/mapped/a');
  await b.getByRole('button', { name: 'Choose local folder…' }).click();
  await expect(region.getByRole('alert')).toContainText('already assigned');
  await expect(b).toContainText('No local folder chosen.');
  await b.getByRole('button', { name: 'Choose local folder…' }).click();
  await expect(b).toContainText('/mapped/b');
  await region.getByRole('button', { name: 'Review mapped workspace' }).click();
  await expect(region.getByRole('list', { name: 'Reviewed local folders' })).toContainText('/mapped/b · Preferred tab');
  await region.getByRole('button', { name: 'Save inactive workspace' }).click();
  await expect(page.getByText('Workspace saved without opening or cloning repositories.')).toBeVisible();
  expect(await page.evaluate(() => {
    const { git, workspaceId, repositoryId, calls } = (window as any).__layout;
    const saved = JSON.parse(localStorage.getItem('git-khronos.workspaces.v1')!).find((row: any) => row.name === 'Remapped');
    return { saved, activeUnchanged: git.activeWorkspaceId() === workspaceId && git.activeRepositoryId() === repositoryId,
      opened: calls.some((command: string) => ['open_repository', 'clone_repository', 'fetch_repository'].includes(command)) };
  })).toEqual({ saved: { id: expect.any(String), name: 'Remapped',
    repositoryPaths: ['/mapped/a', '/mapped/b'], activeRepositoryPath: '/mapped/b' }, activeUnchanged: true, opened: false });
});

test('does not publish an imported workspace after local storage refuses it', async ({ page }) => {
  const region = await startMapping(page);
  await page.evaluate(() => (window as any).__layout.paths.push('/mapped/a'));
  await region.getByRole('listitem', { name: 'Application (repo-1)' }).getByRole('button', { name: 'Choose local folder…' }).click();
  await region.getByRole('listitem', { name: 'Tests (repo-2)' }).getByRole('button', { name: 'Omit', exact: true }).click();
  await region.getByRole('button', { name: 'Review mapped workspace' }).click();
  await expect(region).toContainText('Omitted: Tests');
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('Owned storage refusal', 'QuotaExceededError'); }; });
  await region.getByRole('button', { name: 'Save inactive workspace' }).click();
  await expect(region.getByRole('alert')).toContainText('No workspace was created.');
  expect(await page.evaluate(() => (window as any).__layout.git.workspaces().some((row: any) => row.name === 'Remapped'))).toBe(false);
});

test('closing a mapping discards a late native path result', async ({ page }) => {
  const region = await startMapping(page);
  await page.evaluate(() => { const probe = (window as any).__layout; probe.held = true; probe.paths.push('/mapped/retired'); });
  await region.getByRole('listitem', { name: 'Application (repo-1)' }).getByRole('button', { name: 'Choose local folder…' }).click();
  await page.waitForFunction(() => !!(window as any).__layout.finish);
  await region.getByRole('button', { name: 'Close workspace layout' }).click();
  await page.evaluate(() => (window as any).__layout.finish());
  await expect(region).toHaveCount(0);
  await page.getByRole('button', { name: 'Import workspace layout…' }).click();
  await expect(region.getByLabel('Workspace layout JSON')).toHaveValue('');
  await expect(region).not.toContainText('/mapped/retired');
});
