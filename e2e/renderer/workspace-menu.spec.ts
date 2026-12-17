import { expect, test } from '@playwright/test';

test('workspace menu dismisses on a bubbling outside click without a pointer press', async ({ page }) => {
  await page.goto('/');
  const toggle = page.getByRole('button', { name: 'Workspace: Default', exact: true });
  const menu = page.getByRole('menu', { name: 'Workspaces', exact: true });
  await toggle.click();
  await expect(menu).toBeVisible();
  // Isolate click handling from the separate pointerdown dismissal path.
  await menu.locator('header').dispatchEvent('click');
  await expect(menu).toBeVisible();
  await page.locator('body').dispatchEvent('click');
  await expect(menu).toHaveCount(0);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
});

test('main menu Tab resumes normal focus order on the repository screen', async ({ page }) => {
  await page.goto('/');
  const toggle = page.getByRole('button', { name: 'Main menu', exact: true });
  await toggle.focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('body')).not.toBeFocused();
  await page.evaluate(() => document.activeElement?.setAttribute('data-main-menu-tab-target', 'true'));
  const expected = page.locator('[data-main-menu-tab-target]');
  await toggle.click();
  const menu = page.getByRole('menu', { name: 'Git Khronos menu', exact: true });
  // The deferred menu can temporarily focus its Cancel loading control.
  const manageRepositories = menu.getByRole('menuitem', { name: /^Manage Repositories/ });
  await expect(manageRepositories).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(menu).toHaveCount(0);
  await expect(expected).toBeFocused();
  await toggle.click();
  await expect(manageRepositories).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
});

for (const [opener, label, itemRole, itemName] of [
  ['Main menu', 'Git Khronos menu', 'menuitem', /^Manage Repositories/],
  ['Workspace: Default', 'Workspaces', 'menuitemradio', /^Default/],
] as const) {
  for (const lostFocus of [false, true]) {
    test(`${label} recognizes WebKitGTK reverse Tab ${lostFocus ? 'after focus loss' : 'inside the menu'}`, async ({ page }) => {
      await page.goto('/');
      const toggle = page.getByRole('button', { name: opener, exact: true });
      const menu = page.getByRole('menu', { name: label, exact: true });
      const menuItem = menu.getByRole(itemRole, { name: itemName });
      await toggle.click();
      await expect(menuItem).toBeFocused();
      if (lostFocus) {
        await menuItem.evaluate(item => (item as HTMLElement).blur());
        await expect(page.locator('body')).toBeFocused();
      }
      // The synthetic event has no native navigation default. The app must
      // dismiss the menu and return focus to the opener before that default.
      await (lostFocus ? page.locator('body') : menuItem).dispatchEvent('keydown', {
        key: 'Unidentified', code: 'Tab', shiftKey: true, bubbles: true, cancelable: true,
      });
      await expect(menu).toHaveCount(0);
      await expect(toggle).toBeFocused();
    });
  }
}

for (const welcome of [false, true]) {
  for (const key of ['Tab', 'Shift+Tab']) {
    test(`workspace menu ${key} resumes normal focus order on the ${welcome ? 'welcome' : 'repository'} screen`, async ({ page }) => {
      await page.goto(welcome ? '/?welcome-preview' : '/');
      const toggle = page.getByRole('button', { name: 'Workspace: Default', exact: true });
      await toggle.focus();
      await page.keyboard.press(key);
      const outsideDocument = await page.evaluate(() => document.activeElement === document.body && !document.hasFocus());
      if (!outsideDocument) {
        await expect(page.locator('body')).not.toBeFocused();
        await page.evaluate(() => document.activeElement?.setAttribute('data-workspace-tab-target', 'true'));
      }
      const expected = page.locator('[data-workspace-tab-target]');
      if (!outsideDocument) await expect(expected).toBeFocused();
      await toggle.click();
      const menu = page.getByRole('menu', { name: 'Workspaces', exact: true });
      await expect(menu.getByRole('menuitemradio').first()).toBeFocused();
      await page.keyboard.press(key);
      await expect(menu).toHaveCount(0);
      if (outsideDocument) {
        await expect.poll(() => page.evaluate(() => document.activeElement === document.body && !document.hasFocus())).toBe(true);
      } else await expect(expected).toBeFocused();
      await toggle.click();
      await expect(menu.getByRole('menuitemradio').first()).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(toggle).toBeFocused();
    });
  }
}

for (const welcome of [false, true]) {
  test(`workspace menu dismisses on outside pointer-down in the ${welcome ? 'welcome' : 'repository'} screen`, async ({ page }) => {
    await page.goto(welcome ? '/?welcome-preview' : '/');
    const toggle = page.getByRole('button', { name: 'Workspace: Default', exact: true });
    const menu = page.getByRole('menu', { name: 'Workspaces', exact: true });
    await toggle.click();
    await expect(menu).toBeVisible();
    const viewport = page.viewportSize()!;
    await page.mouse.move(viewport.width - 8, viewport.height - 8);
    await page.mouse.down();
    try {
      // Dismiss before releasing the mouse: do not wait for a click event.
      await expect(menu).toHaveCount(0);
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    } finally { await page.mouse.up(); }
  });
}

test('workspace dismissal survives stopped pointer events and preserves the outside action', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.commit-row').first()).toBeVisible();
  const outside = page.getByRole('button', { name: 'Hide Left Panel', exact: true });
  await expect(outside).toBeVisible();
  await outside.evaluate(button => button.addEventListener('pointerdown', event => event.stopPropagation(), { once: true }));
  await page.getByRole('button', { name: 'Workspace: Default', exact: true }).click();
  await outside.hover();
  const box = (await outside.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  try { await expect(page.getByRole('menu', { name: 'Workspaces', exact: true })).toHaveCount(0); }
  finally { await page.mouse.up(); }
  await expect(page.getByRole('button', { name: 'Show Left Panel', exact: true })).toBeVisible();
});

test('workspace pointer dismissal preserves inside controls, toggle and Escape focus', async ({ page }) => {
  await page.goto('/');
  const toggle = page.getByRole('button', { name: 'Workspace: Default', exact: true });
  const menu = page.getByRole('menu', { name: 'Workspaces', exact: true });
  await toggle.click();
  await menu.locator('header').click();
  await expect(menu).toBeVisible();
  await toggle.click();
  await expect(menu).toHaveCount(0);
  await toggle.click();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await toggle.click();
  await menu.getByRole('menuitem', { name: 'New workspace', exact: true }).click();
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'New Workspace', exact: true })).toBeVisible();
});

for (const { welcome, width } of [
  { welcome: false, width: 390 },
  { welcome: true, width: 390 },
  { welcome: true, width: 360 },
]) {
  test(`workspace actions stay reachable in a short ${welcome ? 'welcome' : 'repository'} window at ${width}px`, async ({ page }) => {
    // 200% zoom on a minimum-size desktop window produces a 390×280 CSS
    // viewport. Also exercise the welcome menu's narrower fixed placement.
    await page.setViewportSize({ width, height: 280 });
    await page.addInitScript(() => localStorage.setItem('git-khronos.workspaces.v1', JSON.stringify(
      Array.from({ length: 12 }, (_, index) => ({
        id: index ? `workspace-${index}` : 'default',
        name: index ? `Workspace ${index}` : 'Default',
        repositoryPaths: [],
        activeRepositoryPath: null,
      })),
    )));
    await page.goto(welcome ? '/?welcome-preview' : '/');
    await expect(page.locator(welcome ? 'gk-welcome-launcher' : '.commit-row').first()).toBeVisible();
    const toggle = page.getByRole('button', { name: 'Workspace: Default', exact: true });
    const menu = page.getByRole('menu', { name: 'Workspaces', exact: true });
    const identities = menu.getByRole('menuitem', { name: 'Identity profiles', exact: true });
    const first = menu.getByRole('menuitemradio').first();
    await toggle.click();
    await expect(first).toBeFocused();
    await expect(menu.getByRole('menuitemradio')).toHaveCount(12);
    await expect(menu).toBeInViewport({ ratio: 1 });
    await expect(identities).not.toBeInViewport();

    await page.keyboard.press('End');
    await expect(menu.getByRole('menuitem').filter({ hasText: welcome ? 'Identity profiles' : 'Reviews and checks' })).toBeFocused();
    await expect(identities).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Home');
    await expect(first).toBeFocused();
    await expect(first).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(toggle).toBeFocused();

    await toggle.click();
    await expect(first).toBeFocused();
    await menu.locator('header').hover();
    await page.mouse.wheel(0, 1000);
    await expect(identities).toBeInViewport({ ratio: 1 });
    await identities.click();
    await expect(menu).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Workspace center' })).toBeVisible();
  });
}
