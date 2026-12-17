import { expect, test, type Page } from '@playwright/test';

const TOTAL = 3000;
const ROW_HEIGHT = 40;

/** Replaces the mock history with a long synthetic one (dev builds expose `ng` for this). */
async function loadLongHistory(page: Page, total = TOTAL): Promise<void> {
  await page.goto('/');
  await expect(page.locator('.commit-row[data-commit-oid]').first()).toBeVisible();
  await page.evaluate((total) => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const repository = app.git.repository();
    const template = repository.commits[1];
    const oid = (index: number) => index.toString(16).padStart(40, '0');
    let time = Date.parse('2026-10-01T12:00:00Z');
    const commits = Array.from({ length: total }, (_, index) => {
      time -= 3_600_000;
      return {
        ...template,
        oid: oid(index),
        parents: index + 1 < total ? (index % 9 === 0 && index + 3 < total ? [oid(index + 1), oid(index + 3)] : [oid(index + 1)]) : [],
        authorName: `Author ${index % 5}`,
        authorEmail: `author${index % 5}@example.com`,
        authoredAt: new Date(time).toISOString(),
        committedAt: new Date(time).toISOString(),
        subject: `Synthetic commit ${index}`,
        summary: '',
        body: '',
      };
    });
    app.git.repositories.update((repositories: any[]) => repositories.map((candidate) =>
      candidate.id === repository.id ? { ...candidate, commits, historyTruncated: false } : candidate));
  }, total);
  await expect(page.locator('.commit-row[data-commit-oid]').first()).toContainText('Synthetic commit 0');
}

/** Rendered commit rows must be contiguous, in visual order, and show their own commit. */
async function renderedRowProblems(page: Page): Promise<string[]> {
  return page.evaluate((rowHeight) => {
    const problems: string[] = [];
    // Recycled rows keep a fixed DOM slot, so compare them in visual (commit index) order.
    const rows = [...document.querySelectorAll<HTMLElement>('.commit-row[data-graph-row]:not(.wip-row)')]
      .sort((a, b) => parseInt(a.dataset['commitOid']!, 16) - parseInt(b.dataset['commitOid']!, 16));
    let previousIndex = -1;
    let previousTop = -Infinity;
    for (const row of rows) {
      const index = parseInt(row.dataset['commitOid']!, 16);
      const subject = row.querySelector('.subject')?.textContent?.trim();
      if (subject !== `Synthetic commit ${index}`) problems.push(`row ${index} shows "${subject}"`);
      if (!row.getAttribute('aria-label')?.startsWith(`Synthetic commit ${index},`)) problems.push(`row ${index} has a stale label`);
      if (previousIndex >= 0 && index !== previousIndex + 1) problems.push(`row ${index} follows ${previousIndex}`);
      const top = row.getBoundingClientRect().top;
      if (previousIndex >= 0 && Math.abs(top - previousTop - rowHeight) > 0.5) problems.push(`row ${index} is not directly below ${previousIndex}`);
      previousIndex = index;
      previousTop = top;
    }
    return problems;
  }, ROW_HEIGHT);
}

test('recycled history rows always show the commit at their position while scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await loadLongHistory(page);
  const list = page.locator('.commit-list');
  const steps = [37, 120, 400, 1300, 7, 2200, 60_000, 30_000, 33_333, 0, 85_000, 119_000, 50];
  for (const scrollTop of steps) {
    await list.evaluate((element, top) => { element.scrollTop = top; }, scrollTop);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await renderedRowProblems(page), `after scrolling to ${scrollTop}`).toEqual([]);
    const firstVisible = await page.evaluate(() => {
      const listBox = document.querySelector('.commit-list')!.getBoundingClientRect();
      const row = [...document.querySelectorAll<HTMLElement>('.commit-row[data-graph-row]:not(.wip-row)')]
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
        .find((candidate) => candidate.getBoundingClientRect().bottom > listBox.top + 1);
      return row ? parseInt(row.dataset['commitOid']!, 16) : -1;
    });
    const leading = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.commit-row.wip-row')]
      .reduce((height, row) => height + row.offsetHeight, 0));
    const scrolled = await list.evaluate((element) => element.scrollTop);
    expect(firstVisible).toBe(Math.max(0, Math.floor((scrolled - leading) / ROW_HEIGHT)));
  }
});

test('recycled rows keep selection and per-commit state attached to the right commit', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await loadLongHistory(page);
  const list = page.locator('.commit-list');
  const target = page.locator(`[data-commit-oid="${(5).toString(16).padStart(40, '0')}"]`);
  await target.click();
  await expect(target).toHaveClass(/selected/);
  for (const top of [400, 2000, 9000, 40_000, 0]) {
    await list.evaluate((element, value) => { element.scrollTop = value; }, top);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const selected = await page.locator('.commit-row.selected[data-graph-row]:not(.wip-row)').evaluateAll((rows) =>
      rows.map((row) => parseInt((row as HTMLElement).dataset['commitOid']!, 16)));
    expect(selected, `selected rows after scrolling to ${top}`).toEqual(top < 1200 ? [5] : []);
  }
});

test('keyboard focus never moves to another commit when its row is recycled', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await loadLongHistory(page);
  const list = page.locator('.commit-list');
  const row = page.locator(`[data-commit-oid="${(3).toString(16).padStart(40, '0')}"]`);
  await row.click();
  await expect(row).toBeFocused();
  await list.evaluate((element) => { element.scrollTop = 4000; });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const focusedOid = await page.evaluate(() => document.activeElement?.closest<HTMLElement>('[data-graph-row]')?.dataset['commitOid'] ?? null);
  expect(focusedOid === null || parseInt(focusedOid, 16) === 3).toBe(true);
  // Keyboard navigation still starts from the selected commit.
  await list.evaluate((element) => { element.scrollTop = 0; });
  await row.focus();
  await row.press('ArrowDown');
  await expect(page.locator(`[data-commit-oid="${(4).toString(16).padStart(40, '0')}"]`)).toBeFocused();
});

test('Back to HEAD reveals a loaded commit below the first viewport', async ({ page }) => {
  await loadLongHistory(page, 180);
  const oid = await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    const repo = git.repository();
    const headOid = repo.commits[100].oid;
    git.repositories.update((items: any[]) => items.map(item => item.id === repo.id
      ? { ...item, headOid, status: { ...item.status, branch: null } } : item));
    return headOid as string;
  });
  const back = page.getByRole('button', { name: 'Back to HEAD' });
  // A distant jump must not scroll through unrelated virtual windows.
  const list = page.locator('.commit-list');
  await list.evaluate(element => {
    element.addEventListener('scroll', () => {
      element.dataset['firstJumpTop'] = String(element.scrollTop);
    }, { once: true });
  });
  await back.click();
  const head = page.locator(`.commit-row[data-commit-oid="${oid}"]`);
  await expect(head).toHaveAttribute('aria-pressed', 'true');
  await expect(head).toBeInViewport({ ratio: 0.5 });
  await expect.poll(() => list.evaluate(element =>
    Math.abs(Number(element.dataset['firstJumpTop']) - element.scrollTop) < element.clientHeight / 2,
  )).toBe(true);
  await expect(back).toBeHidden();
});

test('scrolling reuses row elements instead of rebuilding them', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await loadLongHistory(page, 20_000);
  const reuse = await page.evaluate(async () => {
    const list = document.querySelector<HTMLElement>('.commit-list')!;
    const rows = () => new Set(document.querySelectorAll('.commit-row[data-graph-row]:not(.wip-row)'));
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    list.scrollTop = 4000;
    await nextFrame();
    const before = rows();
    let moved = 0;
    const observer = new MutationObserver((records) => {
      for (const record of records) moved += record.addedNodes.length + record.removedNodes.length;
    });
    observer.observe(document.querySelector('.virtual-commit-rows')!, { childList: true });
    const changed: number[] = [];
    for (let step = 0; step < 40; step += 1) {
      list.scrollTop += step % 2 ? 120 : 1600;
      await nextFrame();
      const after = rows();
      changed.push([...after].filter((row) => !before.has(row)).length);
    }
    observer.disconnect();
    return { size: before.size, created: Math.max(...changed), moved };
  });
  // Row views are rebound in place, including after jumps far beyond the rendered window, and never
  // moved in the DOM (a move makes the engine restyle and repaint the row).
  expect(reuse.size).toBeGreaterThan(20);
  expect(reuse.created).toBe(0);
  expect(reuse.moved).toBe(0);
  expect(await renderedRowProblems(page)).toEqual([]);
});

test('scrolling evaluates graph paths only for rows entering the window', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await loadLongHistory(page, 20_000);
  const work = await page.evaluate(async () => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const list = document.querySelector<HTMLElement>('.commit-list')!;
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const waitForRows = async () => {
      for (let attempt = 0; attempt < 60; attempt += 1) {
        await nextFrame();
        if (app.graphScrollTop() !== list.scrollTop) continue;
        const last = app.virtualGraphWindow().items.at(-1).commit;
        const subject = document.querySelector(`[data-commit-oid="${last.oid}"] .subject`)?.textContent?.trim();
        if (subject === last.subject) return;
      }
      throw new Error('History rows did not catch up with the scroll position');
    };
    list.scrollTop = 4000;
    await waitForRows();
    const presenter = app.graphRowView();
    const original = presenter.graphSegmentPath;
    let evaluations = 0;
    presenter.graphSegmentPath = function (...args: unknown[]) {
      evaluations += 1;
      return original.apply(this, args);
    };
    const samples: number[] = [];
    try {
      for (let step = 0; step < 12; step += 1) {
        evaluations = 0;
        list.scrollTop += 40;
        await waitForRows();
        samples.push(evaluations);
      }
      return { samples, rows: document.querySelectorAll('.commit-row[data-commit-oid]').length };
    } finally {
      presenter.graphSegmentPath = original;
    }
  });
  expect(work.rows).toBeGreaterThan(20);
  // A one-row scroll must not evaluate paths for the entire rendered window.
  expect(Math.min(...work.samples)).toBeGreaterThan(0);
  expect(Math.max(...work.samples)).toBeLessThanOrEqual(6);
  expect(await renderedRowProblems(page)).toEqual([]);
});

test('rapid wheel scrolling keeps the entire viewport covered in both directions', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await loadLongHistory(page, 20_000);
  const list = page.locator('.commit-list');
  await list.evaluate((element) => { element.scrollTop = 20_000; });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await list.hover();
  const initialTop = await list.evaluate((element) => element.scrollTop);
  for (const direction of [1, -1]) {
    for (let step = 0; step < 12; step += 1) {
      await page.mouse.wheel(0, direction * 400);
      const covered = await page.evaluate(() => new Promise<boolean>((resolve) => {
        requestAnimationFrame(() => {
          const list = document.querySelector<HTMLElement>('.commit-list')!;
          const viewport = list.getBoundingClientRect();
          const rows = [...list.querySelectorAll<HTMLElement>('.commit-row[data-commit-oid]')]
            .map((row) => row.getBoundingClientRect());
          resolve(
            Math.min(...rows.map((row) => row.top)) <= viewport.top + 1
            && Math.max(...rows.map((row) => row.bottom)) >= viewport.bottom - 1,
          );
        });

      }));
      expect(covered, `direction ${direction}, wheel step ${step}`).toBe(true);
    }
    const currentTop = await list.evaluate((element) => element.scrollTop);
    if (direction === 1) expect(currentTop).toBeGreaterThan(initialTop + 3000);
    else expect(currentTop).toBeLessThan(initialTop + 1000);
  }
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await renderedRowProblems(page)).toEqual([]);
});

test('a tall history viewport keeps one spare screen of rows across resize', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1500 });
  await loadLongHistory(page, 20_000);
  const list = page.locator('.commit-list');
  await list.evaluate(element => { element.scrollTop = 100_013; });
  for (const height of [1500, 1300, 1600]) {
    await page.setViewportSize({ width: 1600, height });
    await expect.poll(() => list.evaluate((element, rowHeight) => {
      const viewport = element.getBoundingClientRect();
      const bounds = [...element.querySelectorAll('.commit-row[data-commit-oid]')]
        .map(row => row.getBoundingClientRect());
      const visible = Math.ceil(element.clientHeight / rowHeight);
      // Allow rounding up at either edge without mounting a third screen.
      return visible > 24 && bounds.length <= 2 * visible + 1
        && Math.min(...bounds.map(row => row.top)) <= viewport.top - element.clientHeight / 3
        && Math.max(...bounds.map(row => row.bottom)) >= viewport.bottom + element.clientHeight / 3;
    }, ROW_HEIGHT)).toBe(true);
    expect(await renderedRowProblems(page)).toEqual([]);
  }
});

test('wheel bursts larger than the overscan never expose an empty viewport', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await loadLongHistory(page, 20_000);
  const list = page.locator('.commit-list');
  await list.evaluate((element) => { element.scrollTop = 100_000; });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await list.hover();
  await page.evaluate(() => {
    const state = { gaps: [] as number[], frames: 0, running: true };
    (window as any).__wheelCoverage = state;
    const sample = () => {
      const list = document.querySelector<HTMLElement>('.commit-list')!;
      const viewport = list.getBoundingClientRect();
      const rows = [...list.querySelectorAll<HTMLElement>('.commit-row[data-commit-oid]')]
        .map((row) => row.getBoundingClientRect());
      state.frames += 1;
      if (Math.min(...rows.map((row) => row.top)) > viewport.top + 1
        || Math.max(...rows.map((row) => row.bottom)) < viewport.bottom - 1) {
        state.gaps.push(list.scrollTop);
      }
      if (state.running) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  for (const direction of [1, -1, 1, -1]) {
    for (let step = 0; step < 5; step += 1) {
      await page.mouse.wheel(0, direction * 6000);
    }
  }
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const result = await page.evaluate(() => {
    const state = (window as any).__wheelCoverage;
    state.running = false;
    return { frames: state.frames, gaps: state.gaps };
  });
  expect(result.frames).toBeGreaterThan(0);
  expect(result.gaps).toEqual([]);
  await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBe(100_000);
  expect(await renderedRowProblems(page)).toEqual([]);
});

test('wheel rendering checks only the history viewport, not the working-tree panel', async ({ page }) => {
  await loadLongHistory(page, 20_000);
  const result = await page.evaluate(async () => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const viewport = app.graphViewport();
    const originalRender = viewport.render;
    const originalDirectory = app.fileDirectory;
    let panelChecks = 0;
    let renders = 0;
    let rendering = false;
    app.fileDirectory = function (...args: unknown[]) {
      if (rendering) panelChecks += 1;
      return originalDirectory.apply(this, args);
    };
    viewport.render = function () {
      renders += 1;
      rendering = true;
      try { originalRender.call(this); } finally { rendering = false; }
    };
    try {
      rendering = true;
      (window as any).ng.applyChanges(app);
      rendering = false;
      const rootPanelChecks = panelChecks;
      panelChecks = 0;
      const list = document.querySelector<HTMLElement>('.commit-list')!;
      list.dispatchEvent(new WheelEvent('wheel', { deltaY: 4000, cancelable: true }));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      // A sub-row wheel step still scrolls, but doesn't need another synchronous flush.
      const slots = app.graphRowSlots();
      list.dispatchEvent(new WheelEvent('wheel', { deltaY: 1, cancelable: true }));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return { rootPanelChecks, panelChecks, renders, top: list.scrollTop, reused: slots === app.graphRowSlots() };
    } finally {
      app.fileDirectory = originalDirectory;
      viewport.render = originalRender;
    }
  });
  expect(result.rootPanelChecks).toBeGreaterThan(0);
  expect(result.renders).toBe(1);
  expect(result.panelChecks).toBe(0);
  expect(result.top).toBe(4001);
  expect(result.reused).toBe(true);
  expect(await renderedRowProblems(page)).toEqual([]);
});

for (const input of ['wheel', 'scrollbar', 'keyboard'] as const) {
  test(`hover ancestry stays stable during ${input} input and resumes on the row under the pointer`, async ({ page }) => {
    await loadLongHistory(page, 20_000);
    const list = page.locator('.commit-list');
    await list.hover();
    const result = await page.evaluate((input) => {
      const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
      const list = document.querySelector<HTMLElement>('.commit-list')!;
      const before = app.hoveredCommitOid();
      if (input === 'wheel') {
        list.dispatchEvent(new WheelEvent('wheel', { deltaY: 4000, cancelable: true }));
      } else if (input === 'keyboard') {
        const lastVisible = [...list.querySelectorAll<HTMLElement>('.commit-row[data-commit-oid]')]
          .filter(row => row.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom).at(-1)!;
        lastVisible.focus({ preventScroll: true });
        lastVisible.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      } else {
        list.scrollTop = 4000;
        list.dispatchEvent(new Event('scroll'));
      }
      for (let i = 0; i < 100; i += 1) app.previewCommit(i.toString(16).padStart(40, '0'));
      return { before, during: app.hoveredCommitOid() };
    }, input);
    expect(result.during).toBe(result.before);
    await expect.poll(() => page.evaluate(() => {
      const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
      const row = document.querySelector<HTMLElement>('.commit-row[data-commit-oid]:hover');
      return app.graphHoverResumeTimer === null
        && app.hoveredCommitOid() === (row?.dataset['commitOid'] ?? null);
    })).toBe(true);
  });
}

test('scrolling defers reference-stack pointer previews but preserves keyboard focus', async ({ page }) => {
  await loadLongHistory(page);
  const result = await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const list = document.querySelector<HTMLElement>('.commit-list')!;
    list.dispatchEvent(new WheelEvent('wheel', { deltaY: 4000, cancelable: true }));
    app.openReferenceStack('pointer-preview', new PointerEvent('pointerenter'));
    const pointer = app.expandedReferenceStackOid();
    app.openReferenceStack('keyboard-preview', new FocusEvent('focusin'));
    const keyboard = app.expandedReferenceStackOid();
    app.expandedReferenceStackOid.set(null);
    return { pointer, keyboard };
  });
  expect(result.pointer).toBeNull();
  expect(result.keyboard).toBe('keyboard-preview');
});

test('scrolling releases a pinned reference stack after its virtual row leaves the viewport', async ({ page }) => {
  await loadLongHistory(page);
  const result = await page.evaluate(async () => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const list = document.querySelector<HTMLElement>('.commit-list')!;
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    app.pinnedReferenceStackOid.set('stale-anchor');
    app.expandedReferenceStackOid.set('stale-anchor');
    list.dispatchEvent(new WheelEvent('wheel', { deltaY: 4000, cancelable: true }));
    await frame();
    const afterWheel = {
      pinned: app.pinnedReferenceStackOid(),
      expanded: app.expandedReferenceStackOid(),
    };

    app.openReferenceStack('next-anchor', new FocusEvent('focusin'));
    const reopened = app.expandedReferenceStackOid();

    app.pinnedReferenceStackOid.set('second-stale-anchor');
    app.expandedReferenceStackOid.set('second-stale-anchor');
    list.scrollTop += 4000;
    list.dispatchEvent(new Event('scroll'));
    await frame();
    return {
      afterWheel,
      reopened,
      afterNativeScroll: {
        pinned: app.pinnedReferenceStackOid(),
        expanded: app.expandedReferenceStackOid(),
      },
    };
  });

  expect(result.afterWheel).toEqual({ pinned: null, expanded: null });
  expect(result.reopened).toBe('next-anchor');
  expect(result.afterNativeScroll).toEqual({ pinned: null, expanded: null });
});

test('frame-coordinated wheel input preserves distance, delta modes, and zoom gestures', async ({ page }) => {
  await loadLongHistory(page, 20_000);
  const result = await page.evaluate(async () => {
    const list = document.querySelector<HTMLElement>('.commit-list')!;
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    list.scrollTop = 10_000;
    await frame();
    let prevented = 0;
    for (let index = 0; index < 100; index += 1) {
      const wheel = new WheelEvent('wheel', { deltaY: 1, deltaMode: WheelEvent.DOM_DELTA_LINE, cancelable: true });
      list.dispatchEvent(wheel);
      if (wheel.defaultPrevented) prevented += 1;
    }
    await frame();
    const afterLines = list.scrollTop;
    const height = list.clientHeight;
    list.dispatchEvent(new WheelEvent('wheel', { deltaY: -1, deltaMode: WheelEvent.DOM_DELTA_PAGE, cancelable: true }));
    await frame();
    const afterPage = list.scrollTop;
    const zoom = new WheelEvent('wheel', { deltaY: 50, ctrlKey: true, cancelable: true });
    const horizontal = new WheelEvent('wheel', { deltaY: 50, shiftKey: true, cancelable: true });
    const cancelled = new WheelEvent('wheel', { deltaY: 5000, cancelable: true });
    cancelled.preventDefault();
    list.dispatchEvent(zoom);
    list.dispatchEvent(horizontal);
    list.dispatchEvent(cancelled);
    await frame();
    return { prevented, afterLines, afterPage, finalTop: list.scrollTop, height, zoomPrevented: zoom.defaultPrevented, horizontalPrevented: horizontal.defaultPrevented };
  });
  expect(result.prevented).toBe(100);
  expect(result.afterLines).toBe(14_000);
  expect(result.afterPage).toBe(14_000 - result.height);
  expect(result.finalTop).toBe(result.afterPage);
  expect(result.zoomPrevented).toBe(false);
  expect(result.horizontalPrevented).toBe(false);
  expect(await renderedRowProblems(page)).toEqual([]);
});

test('short initial history does not prefetch at the top but loads before the viewport reaches the end', async ({ page }) => {
  await loadLongHistory(page, 40);
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    const repository = git.repository();
    const observation = { historyReads: 0 };
    (window as any).__initialHistoryPrefetch = observation;
    (window as any).__TAURI_INTERNALS__ = { invoke: (command: string) => {
      if (command === 'load_more_commits') {
        observation.historyReads++;
        return Promise.resolve({ commits: [], historyTruncated: false });
      }
      return Promise.resolve(null);
    } };
    git.repositories.set([{ ...repository, historyTruncated: true }]);
  });
  await page.setViewportSize({ width: 1920, height: 1250 });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  // This is the tall, scrollable viewport where the old proximity check
  // requested an extra 160 commits at scrollTop zero.
  const listShape = await page.locator('.commit-list').evaluate(list => ({
    top: list.scrollTop, range: list.scrollHeight - list.clientHeight, height: list.clientHeight,
  }));
  expect(listShape.top).toBe(0);
  expect(listShape.range).toBeGreaterThan(0);
  expect(listShape.range).toBeLessThan(listShape.height);
  const reads = () => page.evaluate(() => (window as any).__initialHistoryPrefetch.historyReads);
  expect(await reads()).toBe(0);
  await page.locator('.commit-list').evaluate(list => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const target = Math.round((list.scrollHeight - list.clientHeight) * 0.75);
    // A keyboard jump primes the virtual rows before moving the DOM.
    app.graphScrollTop.set(target);
    list.scrollTop = target;
  });
  await expect.poll(reads).toBe(1);
  const remaining = await page.locator('.commit-list').evaluate(list => list.scrollHeight - list.clientHeight - list.scrollTop);
  expect(remaining).toBeGreaterThan(0);
});

test('underfilled history still loads without requiring an impossible scroll', async ({ page }) => {
  await loadLongHistory(page, 4);
  const list = page.locator('.commit-list');
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    const repository = git.repository();
    (window as any).__underfilledReads = 0;
    (window as any).__TAURI_INTERNALS__ = { invoke: (command: string) => {
      if (command === 'load_more_commits') {
        (window as any).__underfilledReads++;
        return Promise.resolve({ commits: [], historyTruncated: false });
      }
      return Promise.resolve(null);
    } };
    git.repositories.set([{ ...repository, historyTruncated: true }]);
  });
  await page.setViewportSize({ width: 1920, height: 1250 });
  expect(await list.evaluate(el => el.scrollHeight - el.clientHeight)).toBe(0);
  await expect.poll(() => page.evaluate(() => (window as any).__underfilledReads)).toBe(1);
});

test('moving the graph selection only rechecks the affected rows', async ({ page }) => {
  await loadLongHistory(page);
  const checked = await page.evaluate(async () => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const oid = (index: number) => index.toString(16).padStart(40, '0');
    const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await app.selectCommit(oid(1));
    await settle();
    const presenter = app.graphRowView();
    const original = presenter.stashForOid;
    const visited = new Set<string>();
    presenter.stashForOid = (id: string) => {
      visited.add(id);
      return original.call(presenter, id);
    };
    try {
      await app.selectCommit(oid(2));
      await settle();
      return [...visited].map(id => parseInt(id, 16)).sort();
    } finally {
      presenter.stashForOid = original;
    }
  });
  expect(checked).toEqual([1, 2]);
  const selected = page.locator('.commit-row.selected[data-commit-oid]');
  await expect(selected).toHaveAttribute('aria-pressed', 'true');
  await expect(selected).toHaveAttribute('tabindex', '0');
});

test('fine scrolling within the same row does not reslice the graph', async ({ page }) => {
  await loadLongHistory(page);
  const slices = await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const rows = app.visibleGraphRows();
    const top = app.graphWorktreeHeight() + 4000;
    app.graphScrollTop.set(top);
    app.virtualGraphWindow();
    let count = 0;
    const original = rows.slice;
    rows.slice = function (...args: number[]) {
      count++;
      return original.apply(this, args);
    };
    try {
      for (let offset = 1; offset <= 40; offset++) {
        app.graphScrollTop.set(top + offset);
        app.virtualGraphWindow();
      }
      return count;
    } finally {
      delete rows.slice;
      app.graphScrollTop.set(0);
    }
  });
  expect(slices).toBe(1);
});

test('checks the new page extent before requesting more history', async ({ page }) => {
  await loadLongHistory(page, 40);
  const list = page.locator('.commit-list');
  const initial = await list.evaluate(element => element.scrollHeight);
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    const repository = git.repository();
    const commits = Array.from({ length: 160 }, (_, index) => ({
      ...repository.commits[0], oid: (index + 40).toString(16).padStart(40, '0'), parents: [],
    }));
    (window as any).__pageReads = 0;
    (window as any).__TAURI_INTERNALS__ = { invoke: (command: string) => {
      if (command !== 'load_more_commits') return Promise.resolve(null);
      const first = ++(window as any).__pageReads === 1;
      return Promise.resolve({ commits: first ? commits : [], historyTruncated: first });
    } };
    git.repositories.set([{ ...repository, historyTruncated: true }]);
  });
  await list.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect.poll(() => list.evaluate(element => element.scrollHeight)).toBeGreaterThan(initial);
  const reads = () => page.evaluate(() => (window as any).__pageReads);
  expect(await reads()).toBe(1);
  await list.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect.poll(reads).toBe(2);
});

test('arrow navigation exposes the new selected row in the first frame while inspection is pending', async ({ page }) => {
  await loadLongHistory(page);
  const first = page.locator('.commit-row[data-commit-oid]').first();
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await first.focus();
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    app.git.inspectCommit = () => new Promise<void>(() => {});
    document.addEventListener('keydown', () => {
      requestAnimationFrame(() => {
        (window as any).__firstSelection = document.querySelector('.commit-row.selected[aria-pressed="true"]')
          ?.getAttribute('data-commit-oid') ?? 'missing';
      });
    }, { capture: true, once: true });
  });
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => page.evaluate(() => (window as any).__firstSelection)).toBe('1'.padStart(40, '0'));
  await expect(page.locator('.commit-row.selected')).toBeFocused();
});

async function prepareArrowInspection(page: Page): Promise<void> {
  await loadLongHistory(page);
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
    const calls: string[] = [];
    (window as any).__inspected = calls;
    (window as any).__TAURI_INTERNALS__ = { invoke: async (command: string, args: any) => {
      if (command !== 'inspect_commit') return null;
      calls.push(args.oid);
      return { oid: args.oid, message: 'Selected commit', files: [], signature: { status: 'unsigned' } };
    } };
  });
}

test('arrow repeats keep focus visible across virtual windows and reversal', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await loadLongHistory(page);
  const first = page.locator('.commit-row[data-commit-oid]').first();
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await first.focus();
  const problems = await page.evaluate(async () => {
    const list = document.querySelector<HTMLElement>('.commit-list')!;
    const problems: string[] = [];
    let index = 0;
    for (const [key, count] of [['ArrowDown', 75], ['ArrowUp', 55]] as const) {
      for (let step = 0; step < count; step++) {
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        await Promise.resolve();
        index += key === 'ArrowDown' ? 1 : -1;
        const row = list.querySelector<HTMLElement>('.commit-row.selected[data-commit-oid]');
        if (!row || row !== document.activeElement || row.dataset['commitOid'] !== index.toString(16).padStart(40, '0')) {
          problems.push(`focus or selection at ${key} ${index}`);
          break;
        }
        const viewport = list.getBoundingClientRect();
        const bounds = row.getBoundingClientRect();
        if (bounds.top < viewport.top - 1 || bounds.bottom > viewport.bottom + 1) {
          problems.push(`clipped row at ${key} ${index}`);
        }
      }
    }
    return problems;
  });
  expect(problems).toEqual([]);
  expect(await renderedRowProblems(page)).toEqual([]);
});

test('arrow navigation reopens the inspector and persists visibility only once', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await loadLongHistory(page);
  const panel = page.locator('#repository-commit-panel');
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    app.setPanelVisibility('commit-panel', false);
    const setItem = Storage.prototype.setItem;
    const writes: string[] = [];
    (window as any).__panelWrites = writes;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'git-khronos.ui.commit-panel') writes.push(value);
      setItem.call(this, key, value);
    };
  });
  await expect(panel).toHaveClass(/panel-hidden/);
  await page.locator('.commit-row[data-commit-oid]').first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(panel).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  expect(await page.evaluate(() => (window as any).__panelWrites)).toEqual(['true']);
});

test('rapid arrows select every row but only inspect the first and final commits', async ({ page }) => {
  await prepareArrowInspection(page);
  const result = await page.evaluate(async () => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    const calls = (window as any).__inspected;
    const visited = [];
    document.querySelector<HTMLElement>('.commit-row[data-commit-oid]')!.focus();
    // Send repeats to the actual focus owner, without waiting for a frame.
    for (let i = 0; i < 6; i++) {
      const event = new KeyboardEvent('keydown', { key: i < 4 ? 'ArrowDown' : 'ArrowUp', bubbles: true, cancelable: true });
      Object.defineProperty(event, 'timeStamp', { value: 100 + 33 * i });
      document.activeElement!.dispatchEvent(event);
      await Promise.resolve();
      visited.push(app.selectedCommit());
    }
    return { visited, calls: [...calls], busy: git.detailsBusy(), current: git.commitDetails() };
  });
  const sequence = [1, 2, 3, 4, 3, 2].map(index => String(index).padStart(40, '0'));
  expect(result).toEqual({ visited: sequence, calls: [sequence[0]], busy: true, current: null });
  await expect.poll(() => page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).git.commitDetails()?.oid))
    .toBe(sequence.at(-1));
  expect(await page.evaluate(() => (window as any).__inspected)).toEqual([sequence[0], sequence.at(-1)]);
});

test('a direct inspection supersedes a pending arrow read without waiting for it', async ({ page }) => {
  await prepareArrowInspection(page);
  const observed = await page.evaluate(async () => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    const calls = (window as any).__inspected;
    const [first, skipped, clicked] = git.repository().commits;
    const start = git.inspectCommit(first.oid, null, 100);
    const pending = git.inspectCommit(skipped.oid, null, 130);
    const click = git.inspectCommit(clicked.oid);
    const immediate = [...calls];
    await Promise.all([start, pending, click]);
    return { immediate, calls, expected: [first.oid, clicked.oid], selected: git.commitDetails()?.oid, busy: git.detailsBusy() };
  });
  expect(observed.immediate).toEqual(observed.expected);
  expect(observed.calls).toEqual(observed.expected);
  expect(observed.selected).toBe(observed.expected[1]);
  expect(observed.busy).toBe(false);
});
