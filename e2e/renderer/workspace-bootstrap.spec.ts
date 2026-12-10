import { expect, test } from '@playwright/test';

test('workspace bootstrap exposes failure and recovers on an explicit retry', async ({ page }) => {
  let failed = false;
  await page.route('**/chunk-*.js', async route => {
    const response = await route.fetch();
    const body = await response.text();
    if (!failed && body.includes('selector: "gk-app"')) {
      failed = true;
      await route.fulfill({ response, body: 'throw new Error("Owned workspace evaluation failure");\n' + body });
    } else await route.fulfill({ response, body });
  });
  await page.goto('/');
  const shell = page.locator('gk-root > main');
  await expect(shell.getByRole('alert')).toHaveText('The workspace could not be loaded.');
  await expect(shell).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('gk-app')).toHaveCount(0);
  await shell.getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('.commit-row').first()).toBeVisible();
  await expect(page.locator('gk-app')).toHaveCount(1);
  await expect(shell).toHaveCount(0);
});
