const { expect, test } = require('@playwright/test');

test('edited renderer opens the command palette', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-feedback-source', process.env.BENCH_MARKER);
  await page.getByRole('button', { name: 'Command palette', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Command palette', exact: true })).toBeVisible();
});
