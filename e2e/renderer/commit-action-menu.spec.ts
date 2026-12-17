import { expect, test, type Page } from '@playwright/test';
import { openPreviewRepository } from './preview-repository-ready';

const commitSubject = 'Polish repository activity drawer';

async function openCommitMenu(page: Page) {
  const trigger = page.getByRole('button', { name: `Commit actions for ${commitSubject}`, exact: true });
  await trigger.click();
  const menu = page.getByRole('menu', { name: `Actions for commit ${commitSubject}`, exact: true });
  await expect(menu).toBeVisible();
  return { menu, trigger };
}

test.beforeEach(async ({ page }) => {
  await openPreviewRepository(page, page.locator('.commit-row[data-commit-oid]').first());
});

test('Home reveals the focused first commit action under a sticky heading', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  const { menu } = await openCommitMenu(page);
  const first = menu.getByRole('menuitem', { name: 'Checkout this commit', exact: true });
  await expect(first).toBeFocused();
  // Scrolling does not change focus. Home must reveal even an already-focused item.
  await menu.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect.poll(() => menu.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press('Home');
  await expect(first).toBeFocused();
  expect(await first.evaluate(element => {
    const box = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  })).toBe(true);
});

test('groups commit actions and restores the row action trigger after keyboard dismissal', async ({ page }) => {
  const { menu, trigger } = await openCommitMenu(page);
  await expect(menu.locator('.context-section-label')).toHaveText([
    'Inspect or checkout',
    'History operations',
    'Move current branch',
    'Create reference',
  ]);

  const checkout = menu.getByRole('menuitem', { name: 'Checkout this commit', exact: true });
  const copy = menu.getByRole('menuitem', { name: 'Copy commit SHA', exact: true });
  const createTag = menu.getByRole('menuitem', { name: 'Create tag here…', exact: true });
  await expect(checkout).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(copy).toBeFocused();
  await page.keyboard.press('End');
  await expect(createTag).toBeFocused();
  await page.keyboard.press('Home');
  await expect(checkout).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('keeps multi-commit actions legible and disables commands that require one commit', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 720 });
  const subject = await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const commits = app.visibleGraphRows().map((row: any) => row.commit)
      .filter((commit: any) => commit && !app.stashForOid(commit.oid)).slice(0, 3);
    app.selectedCommits.set(commits.map((commit: any) => commit.oid));
    app.commitSelectionAnchor.set(commits[0].oid);
    app.selectedCommit.set(commits[0].oid);
    return commits[0].subject;
  });

  await page.getByRole('button', { name: `Commit actions for ${subject}`, exact: true }).click();
  const menu = page.getByRole('menu', { name: 'Actions for 3 selected commits', exact: true });
  await expect(menu).toBeVisible();
  await expect(menu).toContainText('Oldest to newest');
  await expect(menu.getByRole('menuitem', { name: 'Checkout this commit', exact: true })).toBeDisabled();
  await expect(menu.getByRole('menuitem', { name: 'Compare with working directory', exact: true })).toBeDisabled();
  await expect(menu.getByRole('menuitem', { name: 'Cherry-pick 3 commits', exact: true })).toBeEnabled();
  await expect(menu.getByRole('menuitem', { name: 'Revert 3 commits', exact: true })).toBeEnabled();
  await expect(menu.getByRole('menuitem', { name: 'Reset to this commit…', exact: true })).toBeDisabled();

  const bounds = await menu.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(8);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(820 - 8);
  expect(bounds!.y).toBeGreaterThanOrEqual(8);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(720);
});

async function checkoutFixture(page: Page) {
  return page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    const snapshot = git.repository();
    const target = snapshot.commits.find((commit: any) => commit.subject === 'Polish repository activity drawer');
    const calls: { command: string; args: unknown }[] = [];
    (window as any).__checkoutCommitCalls = calls;
    (window as any).__TAURI_INTERNALS__ = { invoke: async (command: string, args: any) => {
      calls.push({ command, args });
      if (command === 'checkout_commit') return { ...snapshot, headOid: target.oid,
        status: { ...snapshot.status, branch: null } };
      return snapshot;
    } };
    return { head: snapshot.headOid, branch: snapshot.status.branch, oid: target.oid, id: snapshot.id, path: snapshot.path };
  });
}

test('explicit commit checkout explains detached HEAD and sends the reviewed selection once', async ({ page }) => {
  const fixture = await checkoutFixture(page);
  const { menu } = await openCommitMenu(page);
  await menu.getByRole('menuitem', { name: 'Checkout this commit', exact: true }).click();
  const review = page.getByRole('alertdialog', { name: commitSubject });
  await expect(review).toBeVisible();
  await expect(review).toContainText('detached HEAD');
  await expect(review).toContainText(fixture.path);
  await expect(review).toContainText(fixture.oid.slice(0, 8));
  await expect(review.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  expect(await page.evaluate(() => (window as any).__checkoutCommitCalls.filter((call: any) => call.command === 'checkout_commit'))).toEqual([]);
  await review.getByRole('button', { name: 'Check out detached HEAD', exact: true }).click();
  await expect(review).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__checkoutCommitCalls.filter((call: any) => call.command === 'checkout_commit')))
    .toEqual([{ command: 'checkout_commit', args: { repoId: fixture.id, oid: fixture.oid, expectedHeadOid: fixture.head, expectedBranch: fixture.branch } }]);
});

test('cancel and a same-tip branch change cannot trigger a detached checkout', async ({ page }) => {
  const fixture = await checkoutFixture(page);
  const first = await openCommitMenu(page);
  await first.menu.getByRole('menuitem', { name: 'Checkout this commit', exact: true }).click();
  const review = page.getByRole('alertdialog', { name: commitSubject });
  await review.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(first.trigger).toBeFocused();
  const { menu } = await openCommitMenu(page);
  await menu.getByRole('menuitem', { name: 'Checkout this commit', exact: true }).click();
  await page.evaluate(fixture => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.repositories.update((items: any[]) => items.map(repo => repo.id === fixture.id
      ? { ...repo, status: { ...repo.status, branch: 'switched-at-same-tip' } } : repo));
  }, fixture);
  await expect(review.getByRole('alert')).toContainText('changed');
  await expect(review.getByRole('button', { name: 'Check out detached HEAD', exact: true })).toBeDisabled();
  expect(await page.evaluate(() => (window as any).__checkoutCommitCalls.filter((call: any) => call.command === 'checkout_commit'))).toEqual([]);
});

test('copying a commit SHA closes its menu and returns keyboard focus', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } });
  });
  const { menu, trigger } = await openCommitMenu(page);
  await menu.getByRole('menuitem', { name: 'Copy commit SHA', exact: true }).press('Enter');
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('a late clipboard result does not dismiss a reopened commit menu', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: () => new Promise<void>(resolve => { (window as any).__finishGraphCopy = resolve; }),
    } });
  });
  const { menu, trigger } = await openCommitMenu(page);
  await menu.getByRole('menuitem', { name: 'Copy commit SHA', exact: true }).press('Enter');
  await expect.poll(() => page.evaluate(() => typeof (window as any).__finishGraphCopy)).toBe('function');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await trigger.press('Enter');
  await expect(menu).toBeVisible();
  await page.evaluate(async () => {
    (window as any).__finishGraphCopy();
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  await expect(menu).toBeVisible();
});

test('version description distinguishes an untagged commit from a copyable release label', async ({ page }) => {
  await page.evaluate(() => {
    const host = window as any;
    const git = host.ng.getComponent(document.querySelector('gk-app')).git;
    git.systemInfo.update((v: any) => ({ ...v, appVersion: 'renderer test' }));
    let calls = 0;
    host.__TAURI_INTERNALS__ = { invoke: (cmd: string) => Promise.resolve(cmd === 'describe_commit' && ++calls > 1 ? 'v2-4-gabcd123' : null) };
  });
  const { menu } = await openCommitMenu(page);
  const describe = menu.getByRole('menuitem', { name: 'Find version description' });
  await describe.click();
  await expect(menu.getByText('No tag is reachable', { exact: false })).toBeVisible();
  await describe.click();
  await expect(menu.getByRole('menuitem', { name: 'Copy version: v2-4-gabcd123' })).toBeVisible();
});

test('local commit note is reviewed, saved and removed without editing the commit', async ({ page }) => {
  await page.evaluate(() => {
    const host = window as any;
    const git = host.ng.getComponent(document.querySelector('gk-app')).git;
    git.systemInfo.update((v: any) => ({ ...v, appVersion: 'renderer test' }));
    let text: string | null = null;
    host.__noteWrites = [];
    host.__TAURI_INTERNALS__ = { invoke: (cmd: string, args: any) => {
      if (cmd === 'review_commit_note') return Promise.resolve({ oid: args.oid, notesTip: text ? 'b'.repeat(40) : null, text });
      if (cmd === 'save_commit_note') { host.__noteWrites.push(args); text = args.text; }
      return Promise.resolve(null);
    } };
  });
  const { menu } = await openCommitMenu(page);
  const action = menu.getByRole('menuitem', { name: 'Local commit note…' });
  await action.click();
  const dialog = page.getByRole('dialog', { name: 'Local commit note' });
  await expect(dialog.getByText('No local note yet.')).toBeVisible();
  await dialog.getByLabel('Annotation').fill('Release checklist');
  await dialog.getByRole('button', { name: 'Save note' }).click();
  await expect(dialog.getByText('Local note saved.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await action.click();
  await expect(dialog.getByLabel('Annotation')).toHaveValue('Release checklist');
  await dialog.getByRole('button', { name: 'Remove note…' }).click();
  await dialog.getByRole('button', { name: 'Keep note' }).click();
  expect(await page.evaluate(() => (window as any).__noteWrites.length)).toBe(1);
  await dialog.getByRole('button', { name: 'Remove note…' }).click();
  await dialog.getByRole('button', { name: 'Confirm removal' }).click();
  await expect(dialog.getByText('Local note removed.')).toBeVisible();
  const writes = await page.evaluate(() => (window as any).__noteWrites);
  expect(writes[1].review.oid).toBe(writes[0].review.oid);
  expect(writes[1].review.text).toBe('Release checklist');
  expect(writes[1].text).toBeNull();
});

test('drop preview pins the selected commit and checkout tip and offers no apply step', async ({ page }) => {
  await page.evaluate(() => {
    const host = window as any, git = host.ng.getComponent(document.querySelector('gk-app')).git;
    git.systemInfo.update((v: any) => ({ ...v, appVersion: 'renderer test' }));
    host.__dropReads = [];
    host.__TAURI_INTERNALS__ = { invoke: (cmd: string, args: any) => {
      if (cmd !== 'preview_history_drop') return Promise.resolve(null);
      host.__dropReads.push(args);
      return Promise.resolve({ summary: '18 files changed', paths: [{ path: 'src/removed guide.md', change: 'Removed' }], pathsTruncated: true });
    } };
  });
  const { menu } = await openCommitMenu(page);
  const action = menu.getByRole('menuitem', { name: 'Preview dropping this commit' });
  await action.focus(); await action.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Commit drop preview' });
  await expect(dialog.getByRole('button', { name: 'Close preview' })).toBeFocused();
  await expect(dialog.getByRole('status')).toContainText('18 files changed');
  await expect(dialog.getByRole('status')).toContainText('Partial list: showing 1 path.');
  await expect(dialog.getByRole('listitem')).toContainText('src/removed guide.md');
  await expect(dialog.getByText('Removed', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(action).toBeFocused();
  expect(await page.evaluate(() => {
    const host = window as any, app = host.ng.getComponent(document.querySelector('gk-app'));
    return host.__dropReads.length === 1 && host.__dropReads[0].tip === app.git.repository().headOid
      && host.__dropReads[0].repoId === app.git.activeRepositoryId() && host.__dropReads[0].oid === app.git.repository().commits.find((c: any) => c.subject === 'Polish repository activity drawer').oid;
  })).toBe(true);
});

test('late history simulation never fills a reopened commit menu', async ({ page }) => {
  await page.evaluate(() => {
    const host = window as any, git = host.ng.getComponent(document.querySelector('gk-app')).git;
    git.systemInfo.update((v: any) => ({ ...v, appVersion: 'renderer test' }));
    host.__TAURI_INTERNALS__ = { invoke: (cmd: string) => {
      if (cmd !== 'preview_history_drop') return Promise.resolve(null);
      return new Promise(resolve => { host.__finishDrop = () => resolve({ summary: 'stale preview', paths: [], pathsTruncated: false }); });
    } };
  });
  const { menu, trigger } = await openCommitMenu(page);
  const action = menu.getByRole('menuitem', { name: 'Preview dropping this commit' });
  await action.click();
  const dialog = page.getByRole('dialog', { name: 'Commit drop preview' });
  await expect(dialog.getByRole('status')).toContainText('Simulating');
  await dialog.getByRole('button', { name: 'Close preview' }).press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(action).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(menu).toBeVisible();
  await page.evaluate(async () => { (window as any).__finishDrop(); await new Promise(resolve => setTimeout(resolve, 0)); });
  await expect(action).toBeEnabled();
  await expect(dialog).toHaveCount(0);
  await expect(menu.getByText('stale preview', { exact: false })).toHaveCount(0);
});

test('drop preview scrolls long filenames on a compact viewport without losing its close button', async ({ page }) => {
  await page.evaluate(() => {
    const host = window as any, git = host.ng.getComponent(document.querySelector('gk-app')).git;
    git.systemInfo.update((v: any) => ({ ...v, appVersion: 'renderer test' }));
    host.__TAURI_INTERNALS__ = { invoke: (cmd: string) => Promise.resolve(cmd === 'preview_history_drop'
      ? { summary: '12 files changed', paths: Array.from({ length: 12 }, (_, i) => ({ change: 'Type changed', path: '"' + 'longfilename'.repeat(16) + '-' + i + '"' })), pathsTruncated: false }
      : null) };
  });
  const { menu } = await openCommitMenu(page);
  await menu.getByRole('menuitem', { name: 'Preview dropping this commit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Commit drop preview' });
  await expect(dialog.getByRole('listitem')).toHaveCount(12);
  await page.setViewportSize({ width: 480, height: 400 });
  const results = dialog.getByRole('region', { name: 'Simulation results' });
  await expect.poll(() => results.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight > el.clientHeight)).toBe(true);
  await results.focus(); await page.keyboard.press('End');
  await expect.poll(() => results.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await expect(dialog.getByRole('button', { name: 'Close preview' })).toBeInViewport({ ratio: 1 });
  await expect(dialog).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Close preview' })).toBeFocused();
});

test('drop preview distinguishes a failed simulation from a successful empty result and can retry', async ({ page }) => {
  await page.evaluate(() => {
    const host = window as any, git = host.ng.getComponent(document.querySelector('gk-app')).git;
    git.systemInfo.update((v: any) => ({ ...v, appVersion: 'renderer test' }));
    let fail = true;
    host.__TAURI_INTERNALS__ = { invoke: (cmd: string) => {
      if (cmd !== 'preview_history_drop') return Promise.resolve(null);
      if (fail) { fail = false; return Promise.reject(Error('Simulation unavailable')); }
      return Promise.resolve({ summary: 'No net file changes.', paths: [], pathsTruncated: false });
    } };
  });
  const { menu } = await openCommitMenu(page);
  const action = menu.getByRole('menuitem', { name: 'Preview dropping this commit' });
  await action.click();
  const dialog = page.getByRole('dialog', { name: 'Commit drop preview' });
  await expect(dialog.getByRole('alert')).toContainText('Simulation unavailable');
  await expect(dialog.getByRole('list')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Retry preview' }).click();
  await expect(dialog.getByRole('status')).toContainText('No net file changes.');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Close preview' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Close preview' }).click();
  await expect(action).toBeFocused();
});

test('a checkout switch retires a pending drop dialog even at the same tip', async ({ page }) => {
  await page.evaluate(() => {
    const host = window as any, git = host.ng.getComponent(document.querySelector('gk-app')).git;
    git.systemInfo.update((v: any) => ({ ...v, appVersion: 'renderer test' }));
    host.__TAURI_INTERNALS__ = { invoke: (cmd: string) => cmd === 'preview_history_drop'
      ? new Promise(resolve => { host.__finishDrop = () => resolve({ summary: 'stale checkout', paths: [], pathsTruncated: false }); })
      : Promise.resolve(null) };
  });
  const { menu } = await openCommitMenu(page);
  await menu.getByRole('menuitem', { name: 'Preview dropping this commit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Commit drop preview' });
  await expect(dialog.getByRole('status')).toContainText('Simulating');
  await page.evaluate(() => {
    const host = window as any, git = host.ng.getComponent(document.querySelector('gk-app')).git;
    git.repositories.update((repos: any[]) => repos.map(r => r.id === git.activeRepositoryId()
      ? { ...r, status: { ...r.status, branch: 'another-branch-at-same-tip' } } : r));
    host.__finishDrop();
  });
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('stale checkout', { exact: true })).toHaveCount(0);
});
