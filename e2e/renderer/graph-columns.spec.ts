import { expect, test, type Page } from '@playwright/test';
import { expectGraphLayout as expectLayout, HEADINGS, type Column } from './graph-layout-test-helpers';

// Exhaustive layout checks for the commit history columns: every ordering, resizing from every
// separator, both horizontal-scroll modes, window resizes, and real drag-and-drop reordering.


const REPOSITORY_KEY = 'git-khronos.graph.%2Fhome%2Fmaya%2Fprojects%2Fgit-khronos';
const DEFAULT_VISIBLE: Column[] = ['branch', 'graph', 'message', 'author', 'date'];
const SEPARATORS: Record<Column, string> = {
  branch: 'Resize Branch and Tag column',
  graph: 'Resize Graph column',
  message: 'Resize Commit Message column',
  author: 'Resize Author column',
  date: 'Resize Date and Time column',
  sha: 'Resize SHA column',
};

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items];
  return items.flatMap((item, index) =>
    permutations([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest]));
}

type LayoutOptions = { scroll?: boolean; sha?: boolean };

function seedLayout({ key, order, options, firstNavigation }: {
  key: string; order: Column[]; options: LayoutOptions; firstNavigation: boolean;
}) {
  if (firstNavigation) {
    const marker = 'gk-test:initial-graph-layout';
    if (location.origin === 'null' || window !== window.top || sessionStorage.getItem(marker)) return;
    sessionStorage.setItem(marker, '1');
  }
  localStorage.clear();
  const hidden = (['branch', 'graph', 'message', 'author', 'date', 'sha'] as const).filter((column) => !order.includes(column));
  localStorage.setItem(`${key}.column.order`, JSON.stringify([...order, ...hidden]));
  if (options.sha) localStorage.setItem(`${key}.column.sha.visible`, 'true');
  if (options.scroll === false) localStorage.setItem('git-khronos.graph.horizontal-scroll', 'false');
}

async function openWithLayout(page: Page, order: Column[], options: LayoutOptions = {}, firstNavigation = false) {
  const fixture = { key: REPOSITORY_KEY, order, options, firstNavigation };
  if (firstNavigation) {
    // Seed before the app starts instead of booting the default layout first.
    // The session marker prevents reseeding on a later persistence check.
    await page.addInitScript(seedLayout, fixture);
    await page.goto('/');
  } else {
    await page.evaluate(seedLayout, fixture);
    await page.reload();
  }
  await expect(page.locator('.commit-row[data-commit-oid]').first()).toBeVisible();
}


async function separatorWidth(page: Page, column: Column) {
  return Number(await page.getByRole('separator', { name: SEPARATORS[column], exact: true }).getAttribute('aria-valuenow'));
}

/** Drives every separator through shrinking, growing, the extremes, and a reset. */
async function exerciseSeparators(page: Page, order: Column[], context: string, fit: boolean) {
  for (const column of order) {
    const separator = page.getByRole('separator', { name: SEPARATORS[column], exact: true });
    await separator.focus();
    for (const key of ['Shift+ArrowLeft', 'Shift+ArrowRight', 'Shift+ArrowRight', 'Home', 'End', 'Home']) {
      await page.keyboard.press(key);
      await expectLayout(page, order, `${context} · ${column} ${key}`, fit);
    }
    await separator.dispatchEvent('dblclick');
    await expectLayout(page, order, `${context} · ${column} reset`, fit);
  }
}

const allOrders = permutations(DEFAULT_VISIBLE);

// Every permutation gets an independent timeout and failure report. Combining
// 24 complete resize sequences under one deadline could time out with no layout
// violation and prevent the remaining permutations from being exercised.
for (const order of allOrders) {
  const coverage = order.join() === DEFAULT_VISIBLE.join() ? {} : { tag: '@exhaustive-layout' };
  test(`keeps column order ${order.join(',')} aligned while resizing`, coverage, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1920, height: 900 });
    await openWithLayout(page, order, {}, true);
    await expectLayout(page, order, `${order.join()} initial`);
    await exerciseSeparators(page, order, order.join(), false);
  });

  test(`fits column order ${order.join(',')} when horizontal scrolling is off`, coverage, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1600, height: 900 });
    await openWithLayout(page, order, { scroll: false }, true);
    await expectLayout(page, order, `${order.join()} fitted initial`, true);
    await exerciseSeparators(page, order, `${order.join()} fitted`, true);
  });
}

for (const base of [DEFAULT_VISIBLE, [...DEFAULT_VISIBLE].reverse()]) {
  for (let position = 0; position <= base.length; position += 1) {
    const order = [...base.slice(0, position), 'sha', ...base.slice(position)] as Column[];
    for (const scroll of [true, false]) {
      test(`keeps SHA aligned in column order ${order.join(',')} with scroll=${scroll}`, async ({ page }) => {
        test.setTimeout(60_000);
        await page.setViewportSize({ width: 1920, height: 900 });
        await openWithLayout(page, order, { sha: true, scroll }, true);
        await expectLayout(page, order, `${order.join()} scroll=${scroll}`, !scroll);
        await exerciseSeparators(page, order, `${order.join()} scroll=${scroll}`, !scroll);
      });
    }
  }
}

const subsets: Column[][] = [
  ['message'], ['graph', 'message'], ['message', 'graph'], ['author', 'message'], ['message', 'date'],
  ['date', 'branch'], ['graph', 'author', 'date'], ['sha', 'branch', 'message'],
];
// Keep both scroll modes in each case, but let independent subsets shard separately.
for (const order of subsets) {
  test(`keeps partial column order ${order.join(',')} aligned`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1920, height: 900 });
    await page.goto('/');
    for (const scroll of [true, false]) {
      await page.evaluate(({ key, order, scroll }) => {
        localStorage.clear();
        const all: Column[] = ['branch', 'graph', 'message', 'author', 'date', 'sha'];
        for (const column of all) localStorage.setItem(`${key}.column.${column}.visible`, String(order.includes(column)));
        localStorage.setItem(`${key}.column.order`, JSON.stringify([...order, ...all.filter((column) => !order.includes(column))]));
        localStorage.setItem('git-khronos.graph.horizontal-scroll', String(scroll));
      }, { key: REPOSITORY_KEY, order, scroll });
      await page.reload();
      await expect(page.locator('.commit-row[data-commit-oid]').first()).toBeVisible();
      await expectLayout(page, order, `${order.join()} scroll=${scroll}`, !scroll);
      await exerciseSeparators(page, order, `${order.join()} scroll=${scroll}`, !scroll);
    }
  });
}

const windowResizeOrders: Column[][] = [
  DEFAULT_VISIBLE,
  ['branch', 'graph', 'message', 'date', 'author'],
  ['author', 'date', 'message', 'graph', 'branch'],
  ['graph', 'branch', 'date', 'author', 'message'],
];
for (const order of windowResizeOrders) {
  for (const scroll of [true, false]) {
    test(`keeps column layout ${order.join(',')} through window resizes with scroll=${scroll}`, async ({ page }) => {
      await page.setViewportSize({ width: 1920, height: 900 });
      await openWithLayout(page, order, { scroll }, true);
      // Freeze the message width with a real resize, then widen a middle column.
      await page.getByRole('separator', { name: SEPARATORS[order[1]], exact: true }).focus();
      await page.keyboard.press('Shift+ArrowRight');
      for (const width of [1440, 1700, 2200, 1500, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await expectLayout(page, order, `${order.join()} scroll=${scroll} at ${width}px`, !scroll);
      }
    });
  }
}

test('keeps contextual graph settings clickable across the commit panel divider', async ({ page }) => {
  await page.setViewportSize({ width: 1610, height: 900 });
  await page.goto('/');
  await expect(page.locator('.commit-row[data-commit-oid]').first()).toBeVisible();
  const divider = page.getByRole('separator', { name: 'Resize commit panel' });
  await page.locator('.graph-columns .draggable-column').last().click({ button: 'right' });
  const dialog = page.getByRole('dialog', { name: 'Graph settings' });
  const label = dialog.locator('label').filter({ hasText: 'Horizontal Scrolling' });
  const checkbox = label.getByRole('checkbox');
  await expect(label).toBeVisible();
  const checked = await checkbox.isChecked();
  const edge = await divider.boundingBox();
  const row = await label.boundingBox();
  const x = edge!.x + edge!.width / 2;
  const y = row!.y + row!.height / 2;
  expect(x).toBeGreaterThan(row!.x);
  expect(x).toBeLessThan(row!.x + row!.width);
  await page.mouse.click(x, y);
  await expect(checkbox).toBeChecked({ checked: !checked });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(divider).toBeVisible();
  expect(await divider.evaluate((element, p) => element.contains(document.elementFromPoint(p.x, p.y)), { x, y })).toBe(true);
});

test('keeps graph settings controls reachable in a compact window', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 640 });
  await page.goto('/');
  await expect(page.locator('.commit-row[data-commit-oid]').first()).toBeVisible();

  const toggle = page.getByRole('button', { name: 'Configure graph columns' });
  await toggle.click();
  const dialog = page.getByRole('dialog', { name: 'Graph settings' });
  const scrollArea = dialog.locator('.column-settings-scroll');
  const restore = dialog.getByRole('button', { name: 'Restore graph defaults' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Close graph settings' })).toBeVisible();
  await expect(restore).toBeVisible();

  const before = await restore.boundingBox();
  expect(before).not.toBeNull();
  expect(before!.y + before!.height).toBeLessThanOrEqual(640);
  await scrollArea.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  const after = await restore.boundingBox();
  expect(after).not.toBeNull();
  expect(after!.y).toBeCloseTo(before!.y, 0);

  await dialog.getByRole('button', { name: 'Close graph settings' }).click();
  await expect(dialog).toBeHidden();
  await expect(toggle).toBeFocused();

  await toggle.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(toggle).toBeFocused();
});

test('discloses hidden graph columns from the column settings control', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 640 });
  await page.goto('/');
  await expect(page.locator('.commit-row[data-commit-oid]').first()).toBeVisible();

  const toggle = page.getByRole('button', { name: 'Configure graph columns' });
  const count = toggle.locator('.graph-settings-hidden-count');
  await expect(toggle).toHaveAttribute('title', 'Configure graph columns (3 hidden)');
  await expect(toggle).toHaveAttribute('aria-describedby', 'graph-hidden-columns-description');
  await expect(toggle.locator('#graph-hidden-columns-description')).toHaveText('3 hidden columns');
  await expect(count).toHaveText('3');
  const badgeContrast = () => count.evaluate((element) => {
    const parse = (color: string) => color.match(/[\d.]+/g)?.map(Number).slice(0, 3) ?? [];
    const weights = [0.2126, 0.7152, 0.0722] as const;
    const luminance = (color: number[]) => color.map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    }).reduce((total, value, index) => total + value * (weights[index] ?? 0), 0);
    const foreground = luminance(parse(getComputedStyle(element).color));
    const background = luminance(parse(getComputedStyle(element).backgroundColor));
    return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
  });
  await expect.poll(badgeContrast).toBeGreaterThanOrEqual(4.5);
  await page.evaluate(() => { document.documentElement.dataset['theme'] = 'midnight'; });
  await expect.poll(badgeContrast).toBeGreaterThanOrEqual(4.5);

  await toggle.click();
  const dialog = page.getByRole('dialog', { name: 'Graph settings' });
  await dialog.getByRole('checkbox', { name: 'Author', exact: true }).check();
  await expect(count).toHaveText('2');
  await expect(toggle.locator('#graph-hidden-columns-description')).toHaveText('2 hidden columns');
  await dialog.getByRole('checkbox', { name: 'Date / Time', exact: true }).check();
  await dialog.getByRole('checkbox', { name: 'SHA', exact: true }).check();
  await expect(count).toHaveCount(0);
  await expect(toggle).toHaveAttribute('title', 'Configure graph columns');
  await expect(toggle).not.toHaveAttribute('aria-describedby', /.+/);
});

test('resizes the last column from its right edge without moving columns to its left', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.goto('/');
  for (const order of [
    ['branch', 'graph', 'message', 'date', 'author'],
    ['branch', 'graph', 'author', 'date', 'message'],
    ['branch', 'message', 'author', 'date', 'graph'],
    ['graph', 'message', 'author', 'date', 'branch'],
  ] as Column[][]) {
    for (const scroll of [true, false]) {
      await openWithLayout(page, order, { scroll });
      const last = order.at(-1)!;
      const neighbour = order.at(-2)!;
      // Freeze the automatic layout first so widths are exact.
      const firstSeparator = page.getByRole('separator', { name: SEPARATORS[order[0]], exact: true });
      const firstWidth = await separatorWidth(page, order[0]);
      await firstSeparator.focus();
      await page.keyboard.press('ArrowLeft');
      await expect.poll(() => separatorWidth(page, order[0])).toBe(firstWidth - 8);
      const startLast = await separatorWidth(page, last);
      const startNeighbour = await separatorWidth(page, neighbour);
      const lastHeading = page.locator('.graph-columns > .draggable-column').filter({ hasText: HEADINGS[last] }).first();
      const lastBox = (await lastHeading.boundingBox())!;
      const handle = (await page.getByRole('separator', { name: SEPARATORS[last], exact: true }).boundingBox())!;
      // The handle sits at the column's right end, not on the boundary with the neighbour.
      expect(handle.x + handle.width / 2, order.join()).toBeGreaterThan(lastBox.x + lastBox.width / 2);
      const y = handle.y + handle.height / 2;
      const shrinkBy = Math.min(40, startLast - Number(await page.getByRole('separator', { name: SEPARATORS[last], exact: true }).getAttribute('aria-valuemin')));
      expect(shrinkBy, `${order.join()} last column has room`).toBeGreaterThan(5);
      await page.mouse.move(handle.x + handle.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(handle.x + handle.width / 2 - shrinkBy, y, { steps: 3 });
      await expect.poll(() => separatorWidth(page, last), order.join()).toBe(startLast - shrinkBy);
      expect(await separatorWidth(page, neighbour), `${order.join()} neighbour unchanged`).toBe(startNeighbour);
      expect((await lastHeading.boundingBox())!.x, `${order.join()} left edge fixed`).toBeCloseTo(lastBox.x, 0);
      await page.mouse.move(handle.x + handle.width / 2, y, { steps: 3 });
      await expect.poll(() => separatorWidth(page, last), order.join()).toBe(startLast);
      expect(await separatorWidth(page, neighbour), `${order.join()} neighbour unchanged`).toBe(startNeighbour);
      await page.mouse.move(handle.x + handle.width / 2 - shrinkBy, y, { steps: 3 });
      await page.mouse.up();
      await expect.poll(() => separatorWidth(page, last), order.join()).toBe(startLast - shrinkBy);
      expect(await separatorWidth(page, neighbour), `${order.join()} neighbour unchanged`).toBe(startNeighbour);
      await page.reload();
      await expect.poll(() => separatorWidth(page, last), `${order.join()} persisted`).toBe(startLast - shrinkBy);
      expect(await separatorWidth(page, neighbour), `${order.join()} neighbour persisted`).toBe(startNeighbour);
    }
  }
});

test('reorders columns by dragging headings in both directions and persists the order', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1920, height: 900 });
  await openWithLayout(page, DEFAULT_VISIBLE, {}, true);
  const heading = (column: Column) => page.locator('.graph-columns > .draggable-column').filter({ hasText: HEADINGS[column] }).first();
  let order = [...DEFAULT_VISIBLE];
  const moves: [Column, Column][] = [
    ['branch', 'date'], // to the far right: lands last
    ['date', 'graph'], // leftwards: lands before the target
    ['author', 'branch'], // rightwards onto the last column: becomes last
    ['branch', 'graph'], // leftwards to the first column
    ['message', 'author'], // rightwards by one
    ['date', 'message'], // leftwards by one
  ];
  for (const [source, target] of moves) {
    const from = order.indexOf(source);
    const to = order.indexOf(target);
    order = order.filter((column) => column !== source);
    order.splice(order.indexOf(target) + (from < to ? 1 : 0), 0, source);
    const [sourceBox, targetBox, headerBox] = await Promise.all([
      heading(source).boundingBox(),
      heading(target).boundingBox(),
      page.locator('.graph-columns').boundingBox(),
    ]);
    expect(sourceBox).not.toBeNull();
    expect(targetBox).not.toBeNull();
    expect(headerBox).not.toBeNull();
    const visibleCenter = (box: NonNullable<typeof sourceBox>) =>
      (Math.max(box.x, headerBox!.x) + Math.min(box.x + box.width, headerBox!.x + headerBox!.width - 48)) / 2;
    const sourceX = visibleCenter(sourceBox!);
    const targetX = visibleCenter(targetBox!);
    const y = sourceBox!.y + sourceBox!.height / 2;
    await page.mouse.move(sourceX, y);
    await page.mouse.down();
    await page.mouse.move(sourceX + 10, y, { steps: 2 });
    await expect(heading(source)).toHaveClass(/\bdragging\b/);
    // A long step can enter a narrow heading on the final move. Give it
    // a dragover inside the target as well as a dragenter before release.
    await page.mouse.move(targetX - Math.sign(targetX - sourceX), y, { steps: 10 });
    await page.mouse.move(targetX, y);
    await page.mouse.up();
    await expectLayout(page, order, `after dragging ${source} onto ${target}`);
    await exerciseSeparators(page, order, `dragged ${source} onto ${target}`, false);
  }
  await page.reload();
  await expectLayout(page, order, 'after reload');
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(`${key}.column.order`) ?? '[]'), REPOSITORY_KEY))
    .toEqual(expect.arrayContaining(order));
});
