import { expect, test } from '@playwright/test';

test('a failed error-toast import does not hide the operation error or prevent dismissal', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.commit-row').first()).toBeVisible();
  let refused = false;
  await page.route('**/chunk-*.js', async route => {
    const response = await route.fetch();
    const body = await response.text();
    if (body.includes('selector: "gk-error-toast"')) {
      refused = true;
      await route.abort();
    } else await route.fulfill({ response, body });
  });
  const message = 'Owned operation failed. The repository was not changed.';
  await page.evaluate(message => (window as any).ng.getComponent(document.querySelector('gk-app')).git.error.set(message), message);
  const alert = page.getByRole('alert').filter({ hasText: message });
  await expect(alert).toBeVisible();
  expect(refused).toBe(true);
  await alert.getByRole('button', { name: 'View log' }).click();
  await expect(page.getByRole('region', { name: 'Activity logs' })).toBeVisible();
  await alert.getByRole('button', { name: 'Dismiss error' }).press('Escape');
  await expect(alert).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Activity logs' })).toBeVisible();
});
