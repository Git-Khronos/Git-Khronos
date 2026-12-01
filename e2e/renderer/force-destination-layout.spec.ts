import { expect, test } from '@playwright/test';

for (const viewport of [{ width: 780, height: 560 }, { width: 1100, height: 700 }]) {
  test(`a complete destination review stays usable at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await expect(page.locator('.commit-row').first()).toBeVisible();
    await page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).requestForcePush());
    const modal = page.getByRole('alertdialog', { name: 'Force push main', exact: true });
    const destinations = modal.getByRole('list', { name: 'Configured push destinations' });
    await expect(destinations).toBeVisible();
    // Presentation-only probe at the native count limit; no Git command runs.
    await page.evaluate(() => {
      const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
      (window as any).__layoutPushes = 0;
      app.git.forcePushWithLease = () => { (window as any).__layoutPushes++; };
      app.forcePushDestination.set({ state: 'd'.repeat(64), destinations: Array.from({ length: 128 }, (_, index) =>
        `https://owned-fixture.invalid/${'long-reviewed-path/'.repeat(12)}destination-${index}.git`) });
    });
    await expect(destinations.locator('li')).toHaveCount(128);
    await expect(modal).toContainText('A later failure can leave earlier destinations updated');
    const bounds = await modal.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right,
        width: innerWidth, height: innerHeight, clippedHorizontally: element.scrollWidth > element.clientWidth + 1 };
    });
    expect(bounds.top).toBeGreaterThanOrEqual(0);
    expect(bounds.bottom).toBeLessThanOrEqual(bounds.height);
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(bounds.width);
    expect(bounds.clippedHorizontally).toBe(false);
    await destinations.focus();
    await page.keyboard.press('End');
    await expect.poll(() => destinations.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    await page.keyboard.press('Tab');
    const cancel = modal.getByRole('button', { name: 'Cancel', exact: true });
    await expect(cancel).toBeFocused();
    const cancelBounds = (await cancel.boundingBox())!;
    expect(cancelBounds.y).toBeGreaterThanOrEqual(0);
    expect(cancelBounds.y + cancelBounds.height).toBeLessThanOrEqual(viewport.height);
    await page.keyboard.press('Tab');
    await expect(modal.getByRole('button', { name: 'Force Push with Lease', exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(destinations).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__layoutPushes)).toBe(0);
  });
}

for (const change of ['status refresh', 'menu reopened', 'destination changed'] as const) {
  test(`force-push review respects the originating menu after ${change}`, async ({ page }) => {
    await page.goto('/');
    const opener = page.getByRole('button', { name: 'Push options', exact: true });
    await opener.click();
    const item = page.getByRole('menuitem', { name: /^Force Push with Lease/ });
    await expect(item).toBeEnabled();

    // Dispatch to the still-rendered control before Angular redraws the menu.
    const result = await item.evaluate((button: HTMLButtonElement, change) => {
      const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
      const before = app.toolbarOptionsView();
      const original = app.git.repository();
      let pushes = 0;
      app.git.forcePushWithLease = () => { pushes++; };
      if (change === 'menu reopened') {
        app.toolbarOverlays.close('push');
        app.toolbarOverlays.open({ kind: 'push', scope: before.visit.scope }, before.visit.returnFocus);
      } else {
        const branches = original.branches.map((branch: any) => branch.current ? {
          ...branch,
          tracking: 'ahead 3, behind 1',
          ...(change === 'destination changed' ? {
            upstreamTarget: { ...branch.upstreamTarget, branch: 'another-destination' },
          } : {}),
        } : branch);
        app.git.repositories.update((repositories: any[]) => repositories.map(repo =>
          repo.id === original.id ? { ...repo, branches } : repo));
      }
      const after = app.toolbarOptionsView();
      button.click();
      const request = app.pendingForcePush();
      return {
        refreshed: before !== after,
        sameMenu: before.visit === after.visit,
        destination: request?.remoteBranch ?? null,
        pushes,
      };
    }, change);

    expect(result).toEqual({
      refreshed: true,
      sameMenu: change !== 'menu reopened',
      destination: change === 'status refresh' ? 'main' : null,
      pushes: 0,
    });
    const dialog = page.getByRole('alertdialog', { name: 'Force push main', exact: true });
    if (change === 'status refresh') {
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(opener).toBeFocused();
    } else {
      await expect(dialog).toHaveCount(0);
    }
  });
}
