import { expect, test, type Page } from '@playwright/test';
import { openPreviewRepository } from './preview-repository-ready';

const base = '1'.repeat(40);
const local = '2'.repeat(40);
const remote = '3'.repeat(40);
const unrelated = '4'.repeat(40);
const localRef = 'refs/heads/origin/topic';
const remoteRef = 'refs/remotes/origin/topic';

async function configureCheckouts(page: Page) {
  await openPreviewRepository(page, page.locator('.commit-row[data-commit-oid]').first());
  await page.evaluate(({ base, local, remote, unrelated, localRef, remoteRef }) => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    const source = git.repository(), sample = source.commits[0];
    const branch = (fullName: string, name: string, oid: string, remote = false) => ({
      fullName, name, oid, remote, current: name === 'main', upstream: null, upstreamTarget: null, tracking: null,
    });
    const commit = (oid: string, subject: string, decoration: string) => ({
      ...sample, oid, subject, parents: oid === base ? [] : [base], decorations: [decoration],
    });
    const branches = [
      branch('refs/heads/main', 'main', base),
      branch(localRef, 'origin/topic', local), branch(remoteRef, 'origin/topic', remote, true),
      branch('refs/remotes/upstream/other', 'upstream/other', unrelated, true),
    ];
    const commits = [
      commit(local, 'Local tip', localRef), commit(remote, 'Remote tip', remoteRef),
      commit(unrelated, 'Unrelated tip', 'refs/remotes/upstream/other'),
      commit(base, 'Shared base', 'HEAD -> refs/heads/main'),
    ];
    const first = { ...source, commits, branches, headOid: base };
    const second = { ...first, id: 'owned-other-checkout', path: '/owned/other-checkout' };
    git.repositories.set([first, second]);
    (window as any).__gkFilters = { app, git, first, second };
    app.loadGraphPreferences();
  }, { base, local, remote, unrelated, localRef, remoteRef });
}

const row = (page: Page, oid: string) => page.locator(`.commit-row[data-commit-oid="${oid}"]`);
const localToggle = (page: Page) => page.getByRole('button', { name: 'Hide origin/topic from graph', exact: true });
const remoteToggle = (page: Page) => page.getByRole('button', { name: 'Hide remote origin in graph', exact: true });
const filterBar = (page: Page) => page.locator('.reference-filter-bar');

async function visit(page: Page, checkout: 'first' | 'second') {
  await page.evaluate(checkout => {
    const state = (window as any).__gkFilters;
    state.app.activateRepository(state[checkout].id);
  }, checkout);
}

test('colliding names are independent and each checkout reloads its own filter', async ({ page }) => {
  await configureCheckouts(page);
  await expect(row(page, local)).toBeVisible();
  await expect(row(page, remote)).toBeVisible();
  await localToggle(page).press('Enter');
  await expect(row(page, local)).toHaveCount(0);
  await expect(row(page, remote)).toBeVisible();

  await visit(page, 'second');
  await expect(row(page, local)).toBeVisible();
  await remoteToggle(page).press('Enter');
  await expect(row(page, local)).toBeVisible();
  await expect(row(page, remote)).toHaveCount(0);
  await expect(row(page, unrelated)).toBeVisible();

  await visit(page, 'first');
  await expect(row(page, local)).toHaveCount(0);
  await expect(row(page, remote)).toBeVisible();
  await page.reload();
  await configureCheckouts(page);
  await expect(row(page, local)).toHaveCount(0);
  await expect(row(page, remote)).toBeVisible();
  const saved = await page.evaluate(() => {
    const { app, first, second } = (window as any).__gkFilters;
    const names = [first, second].map(checkout => `git-khronos.graph.${encodeURIComponent(checkout.path)}.references.hidden`);
    return { selected: app.hiddenBranches(), stored: names.map(key => JSON.parse(localStorage.getItem(key)!)) };
  });
  expect(saved).toEqual({ selected: [localRef], stored: [{ refs: [localRef] }, { refs: [remoteRef] }] });
});

test('solo remote from the real context menu leaves the similarly named local tip out', async ({ page }) => {
  await configureCheckouts(page);
  await page.getByRole('list', { name: 'Remote branches' }).getByRole('button', { name: 'Remote branch origin/topic', exact: true }).press('Shift+F10');
  const menu = page.getByRole('menu').filter({ hasText: 'Remote branch' });
  await menu.getByRole('menuitem', { name: 'Solo branch', exact: true }).click();
  await expect(filterBar(page)).toContainText('SOLO MODE');
  await expect(row(page, remote)).toBeVisible();
  await expect(row(page, local)).toHaveCount(0);
  await expect(row(page, unrelated)).toHaveCount(0);
});

test('a replaced or retired branch or remote menu cannot persist visibility', async ({ page }) => {
  await configureCheckouts(page);
  const state = await page.evaluate(({ local }) => {
    const { app, git, first, second } = (window as any).__gkFilters;
    const event = () => new MouseEvent('contextmenu', { clientX: 120, clientY: 210 });
    app.openBranchMenu(event(), 'origin/topic', local);
    const branch = app.contextMenu();
    app.openRemoteGroupMenu(event(), 'origin');
    const remote = app.remoteGroupMenu();
    app.activateRepository(second.id);
    app.activateRepository(first.id);
    const before = JSON.stringify({ ...localStorage });
    // Model a late rendered action even if its old overlay survived.
    app.actionOverlays.open({ kind: 'context', value: branch });
    app.toggleContextBranchFilter(branch, false);
    app.actionOverlays.open({ kind: 'remoteGroup', value: remote });
    app.toggleRemoteGroupFilter(remote, true);
    return { oldVisit: branch.repositoryVisit, currentVisit: git.activeRepositoryReadScope(),
      writes: before !== JSON.stringify({ ...localStorage }), hidden: app.hiddenBranches(), solo: app.soloBranches() };
  }, { local });
  expect(state.oldVisit).not.toBe(state.currentVisit);
  expect(state).toMatchObject({ writes: false, hidden: [], solo: [] });
});

test('legacy short-name filters retain old visibility until the user can choose independently', async ({ page }) => {
  await configureCheckouts(page);
  await page.evaluate(() => {
    const { app } = (window as any).__gkFilters;
    localStorage.setItem(app.graphPreferenceKey('references.hidden'), JSON.stringify(['origin/topic']));
    app.loadGraphPreferences();
  });
  await expect(row(page, local)).toHaveCount(0);
  await expect(row(page, remote)).toHaveCount(0);
  await page.getByRole('button', { name: 'Show origin/topic in graph', exact: true }).press('Enter');
  await expect(row(page, local)).toBeVisible();
  await expect(row(page, remote)).toHaveCount(0);
  expect(await page.evaluate(() => {
    const { app } = (window as any).__gkFilters;
    return JSON.parse(localStorage.getItem(app.graphPreferenceKey('references.hidden'))!);
  })).toEqual({ refs: [remoteRef] });
});

for (const scope of ['local', 'remote'] as const) {
  test(`smart visibility keeps the exact ${scope} upstream tip`, async ({ page }) => {
    await configureCheckouts(page);
    await page.evaluate(({ scope, remoteRef }) => {
      const { git, app } = (window as any).__gkFilters;
      const snapshot = git.repository();
      git.repositories.update((items: any[]) => items.map(item => item.id === snapshot.id ? {
        ...snapshot,
        branches: snapshot.branches.map((branch: any) => branch.current ? {
          ...branch, upstream: 'origin/topic',
          upstreamTarget: scope === 'remote' ? { remote: 'origin', branch: 'topic', trackingRef: remoteRef } : null,
        } : branch),
      } : item));
      app.setSmartBranchVisibility(true);
    }, { scope, remoteRef });
    await expect(filterBar(page)).toContainText('SMART BRANCHES');
    await expect(row(page, scope === 'local' ? local : remote)).toBeVisible();
    await expect(row(page, scope === 'local' ? remote : local)).toHaveCount(0);
    await expect(row(page, unrelated)).toHaveCount(0);
  });
}
