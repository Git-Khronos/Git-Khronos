import { expect, test } from '@playwright/test';
import { openPreviewRepository } from './preview-repository-ready';

test.beforeEach(async ({ page }) => {
  await openPreviewRepository(page, page.locator('.commit-row').first());
  await page.getByTitle('Repository Git identity').click();
  await page.getByRole('button', { name: 'Edit identity' }).click();
});

test('header identity draft from a previous repository visit cannot dispatch', async ({ page }) => {
  await page.locator('.identity-form').getByLabel('Name').fill('Previous draft');
  const actual = await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    const repo = git.repository();
    const calls: unknown[] = [];
    git.setRepositoryIdentity = (...args: unknown[]) => { calls.push(args); return Promise.resolve(); };
    git.repositories.set([repo, { ...repo, id: 'temporary-visit', path: '/owned/other' }]);
    git.activateRepository('temporary-visit');
    git.activateRepository(repo.id);
    // Old DOM still exists in this turn, even though its checkout visit ended.
    document.querySelector<HTMLFormElement>('.identity-form')!.requestSubmit();
    return calls;
  });
  expect(actual).toEqual([]);
  await expect(page.locator('.identity-popover')).toHaveCount(0);
});

test('header identity save cannot close a replacement draft in the same visit', async ({ page }) => {
  const identity = page.locator('.identity-popover');
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    const write = git.setRepositoryIdentity.bind(git);
    git.setRepositoryIdentity = async (name: string, email: string) => {
      await write(name, email);
      await new Promise<void>(resolve => { (window as any).finishHeaderSave = resolve; });
    };
  });
  await identity.getByLabel('Name').fill('First author');
  await identity.getByRole('button', { name: 'Save identity' }).click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).finishHeaderSave)).toBe('function');
  await identity.getByRole('button', { name: 'Cancel' }).click();
  await identity.getByRole('button', { name: 'Edit identity' }).click();
  await identity.getByLabel('Name').fill('Next draft');
  await page.evaluate(() => (window as any).finishHeaderSave());
  await expect(identity.getByLabel('Name')).toHaveValue('Next draft');
  await expect(page.getByTitle('Repository Git identity')).toContainText('First author');
});
