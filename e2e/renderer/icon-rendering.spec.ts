import { expect, test, type Page } from '@playwright/test';
import { ICON_SHAPES, type IconName } from '../../apps/desktop/src/app/icon-shapes';

async function verifyVisibleIcons(page: Page) {
  const icons = await page.locator('gk-icon').evaluateAll(hosts => hosts
    .filter(host => host.getClientRects().length)
    .map(host => {
      const icon = (window as any).ng.getDirectives(host)
        .find((item: { strokeWidth?: unknown }) => typeof item.strokeWidth === 'function');
      if (!icon) throw new Error('Missing icon directive');
      const svg = host.querySelector('svg')!;
      const bounds = svg.getBBox();
      const style = getComputedStyle(host);
      return {
        name: icon.name(), size: icon.size(), strokeWidth: icon.strokeWidth(),
        width: svg.getAttribute('width'), height: svg.getAttribute('height'),
        stroke: svg.getAttribute('stroke-width'), hidden: svg.getAttribute('aria-hidden'),
        alignment: [style.alignItems, style.justifyContent, style.lineHeight],
        paintBounds: bounds.width + bounds.height,
        geometry: [...svg.children].map(element => ({ kind: element.localName,
          ...Object.fromEntries([...element.attributes].filter(attribute => !attribute.name.startsWith('_ngcontent'))
            .map(attribute => [attribute.name, attribute.value])) })),
      };
    }));
  expect(icons.length).toBeGreaterThan(20);
  for (const icon of icons) {
    expect(icon.geometry, icon.name).toEqual(ICON_SHAPES[icon.name as IconName]);
    expect(icon.width).toBe(String(icon.size));
    expect(icon.height).toBe(String(icon.size));
    expect(icon.stroke).toBe(String(icon.strokeWidth));
    expect(icon.hidden).toBe('true');
    expect(icon.alignment).toEqual(['center', 'center', '0px']);
    expect(icon.paintBounds, icon.name).toBeGreaterThan(0);
  }
}

test('data-bound SVGs preserve original geometry, size, stroke and accessible decoration', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#unstaged-files-list')).toBeVisible();
  await verifyVisibleIcons(page);
  await page.locator('#reference-section-local .heading-toggle').click();
  await verifyVisibleIcons(page);
  await page.locator('#reference-section-local .heading-toggle').click();
  await verifyVisibleIcons(page);
});

test('changing one section chevron leaves other instances of the same icon intact', async ({ page }) => {
  await page.goto('/');
  const local = page.locator('#reference-section-local .heading-toggle');
  const worktrees = page.locator('#reference-section-worktrees .heading-toggle');
  const path = 'gk-icon:first-child svg path';
  await expect(local).toHaveAttribute('aria-expanded', 'true');
  await expect(worktrees).toHaveAttribute('aria-expanded', 'true');
  const down = await local.locator(path).first().getAttribute('d');
  expect(down).toBeTruthy();
  await expect(worktrees.locator(path).first()).toHaveAttribute('d', down!);
  await local.click();
  await expect(local).toHaveAttribute('aria-expanded', 'false');
  await expect(local.locator(path).first()).not.toHaveAttribute('d', down!);
  await expect(worktrees.locator(path).first()).toHaveAttribute('d', down!);
  await local.click();
  await expect(local.locator(path).first()).toHaveAttribute('d', down!);
});
