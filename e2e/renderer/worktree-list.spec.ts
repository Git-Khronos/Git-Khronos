import { expect, test } from '@playwright/test';

test('updates worktree labels independently of filtering and keeps variable-height rows reachable', async ({ page }) => {
  await page.goto('/');
  const list = page.locator('.worktree-list');
  const rows = list.locator('.worktree-list-item');
  await expect(rows.first()).toBeVisible();
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.repositories.update((items: any[]) => items.map(repository => ({
      ...repository,
      worktrees: [
        repository.worktrees[0],
        ...Array.from({ length: 36 }, (_, index) => ({
          ...repository.worktrees[1],
          branch: index === 34 ? '修正/🦊' : null,
          path: '/test/linked-' + index,
        })),
      ],
    })));
  });
  await expect(rows).toHaveCount(37);
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.setRepositoryAlias(git.activeRepositoryId(), 'Renamed checkout');
  });
  await expect(rows.first().locator('small')).toHaveText('Renamed checkout');
  const height = await list.evaluate(element => element.scrollHeight);
  const last = rows.last().locator('.worktree-list-actions');
  await last.focus();
  await expect(last).toBeInViewport();
  await expect(last).toHaveAccessibleName('Worktree actions for linked-35');
  await expect.poll(() => list.evaluate(element => element.scrollHeight)).toBe(height);
  const filter = page.getByRole('searchbox', { name: 'Filter references' });
  await filter.fill('修正');
  await expect(rows).toHaveCount(1);
  await expect(rows.locator('strong')).toHaveText('修正/🦊');
  await filter.clear();
  await expect(rows).toHaveCount(37);
  await expect(rows.first().locator('small')).toHaveText('Renamed checkout');
});
