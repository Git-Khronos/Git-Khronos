import { expect, test, type Page } from '@playwright/test';
import type { Signal, WritableSignal } from '@angular/core';
import type { Branch, RepositorySnapshot } from '@git-khronos/contracts';

interface TestApp {
  git: {
    repository: () => RepositorySnapshot;
    busy: Signal<boolean>;
    error: WritableSignal<string | null>;
    activity: Signal<string>;
    activeRepositoryId: WritableSignal<string | null>;
    repositories: WritableSignal<RepositorySnapshot[]>;
    selectedWorkingTreeFile: WritableSignal<string | null>;
    checkout: (name: string) => Promise<unknown>;
    checkoutRemote: (name: string) => Promise<void>;
    checkoutCommit: (oid: string) => Promise<unknown>;
    createBranch: (name: string) => Promise<unknown>;
    createBranchAt: (name: string, oid: string) => Promise<unknown>;
    undo: () => Promise<void>;
  };
}

declare global {
  interface Window {
    ng: { getComponent: (element: Element | null) => TestApp };
    __TAURI_INTERNALS__: { invoke: (command: string, args: Record<string, string>) => Promise<unknown> };
    __branchCalls: Array<{ command: string; name: string; oid?: string }>;
    __otherCalls: string[];
    __completeBranchMutation: () => void;
    __completeBranchRecovery: () => void;
    __failNextBranchMutation: () => void;
  }
}

async function installBackend(page: Page, options: { fail?: boolean; hold?: boolean; holdRecovery?: boolean; remoteOutcome?: 'upToDate' | 'ahead' | 'diverged' } = {}): Promise<void> {
  await page.evaluate(({ fail, hold, holdRecovery, remoteOutcome }) => {
    const host = window;
    const app = host.ng.getComponent(document.querySelector('gk-app'));
    let snapshot = structuredClone(app.git.repository());
    // These journeys exercise checkout of available branches. Occupied-branch
    // navigation has separate real-interaction coverage in branch-checkout-worktree.
    snapshot.worktrees = snapshot.worktrees.filter(worktree => worktree.current);
    app.git.repositories.update(repositories => repositories.map(repository =>
      repository.id === snapshot.id ? snapshot : repository));
    let shouldFail = fail;
    host.__branchCalls = [];
    host.__otherCalls = [];
    host.__failNextBranchMutation = () => { shouldFail = true; };
    host.__TAURI_INTERNALS__ = {
      invoke: async (command, args) => {
        if (command === 'refresh_repository_status') return snapshot.status;
        if (command === 'refresh_repository') {
          if (holdRecovery) await new Promise<void>((resolve) => { host.__completeBranchRecovery = resolve; });
          return snapshot;
        }
        if (!['checkout_branch', 'sync_checkout_remote_branch', 'checkout_commit', 'create_branch', 'create_branch_at', 'create_branch_reference'].includes(command)) {
          host.__otherCalls.push(command);
          throw new Error(`Unexpected command: ${command}`);
        }
        host.__branchCalls.push({
          command,
          name: args['name'] ?? '',
          ...(args['oid'] ? { oid: args['oid'] } : {}),
        });
        if (hold) await new Promise<void>((resolve) => { host.__completeBranchMutation = resolve; });
        if (shouldFail) {
          shouldFail = false;
          throw new Error('Branch name is invalid. Choose a different name.');
        }
        if (command === 'checkout_commit') return snapshot;
        const remote = command === 'sync_checkout_remote_branch'
          ? snapshot.branches.find((candidate) => candidate.remote && candidate.name === args['name'])
          : null;
        if (command === 'sync_checkout_remote_branch' && !remote) throw new Error('Remote branch no longer exists.');
        const name = remote ? remote.name.slice(remote.name.indexOf('/') + 1) : args['name'];
        const branch = snapshot.branches.find((candidate) => !candidate.remote && candidate.name === name);
        const referenceOnly = command === 'create_branch_reference';
        const oid = command === 'create_branch_at' || referenceOnly ? args['oid'] : remote?.oid ?? branch?.oid ?? snapshot.headOid!;
        const branches = referenceOnly
          ? [...snapshot.branches]
          : snapshot.branches.map((candidate) => ({
            ...candidate,
            current: !candidate.remote && candidate.name === name,
            oid: remote && !candidate.remote && candidate.name === name ? remote.oid : candidate.oid,
          }));
        if (!branch) branches.push({
          ...snapshot.branches.find((candidate) => candidate.current)!,
          name,
          fullName: `refs/heads/${name}`,
          oid,
          current: !referenceOnly,
          remote: false,
          upstream: remote?.name ?? null,
          upstreamTarget: remote ? { remote: remote.name.split('/')[0], branch: name, trackingRef: remote.fullName } : null,
          tracking: null,
        } satisfies Branch);
        snapshot = referenceOnly
          ? { ...snapshot, branches }
          : { ...snapshot, branches, headOid: oid, status: { ...snapshot.status, branch: name } };
        return remote ? { snapshot, outcome: remoteOutcome ?? (branch ? 'updated' : 'created') } : snapshot;
      },
    };
  }, options);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.commit-row').first()).toBeVisible();
});

async function prepareRemoteDocsStack(page: Page, multiple: boolean): Promise<void> {
  await page.evaluate((multiple) => {
    const git = window.ng.getComponent(document.querySelector('gk-app')).git;
    const repository = git.repository();
    const oid = repository.branches.find((branch) => branch.remote && branch.name === 'origin/docs')!.oid;
    git.repositories.update((repositories) => repositories.map((candidate) => candidate.id !== repository.id ? candidate : {
      ...candidate,
      branches: candidate.branches.map((branch) => multiple && branch.name === 'upstream/docs' && branch.remote
        ? { ...branch, oid }
        : branch),
      commits: candidate.commits.map((commit) => commit.oid !== oid ? commit : {
        ...commit, decorations: [...commit.decorations, 'origin/docs', ...(multiple ? ['upstream/docs'] : [])],
      }),
    }));
  }, multiple);
}

test('keeps an empty branch draft editable and restores focus on Escape', async ({ page }) => {
  const newBranch = page.getByRole('button', { name: 'New branch', exact: true });
  await page.getByRole('button', { name: 'Local 3', exact: true }).click();
  await newBranch.click();
  const name = page.getByRole('textbox', { name: 'New branch name' });
  await expect(name).toBeFocused();
  await name.fill('');
  await expect(name).toBeVisible();
  await expect(name).toBeFocused();
  await expect(page.locator('.branch-create-form').getByRole('button', { name: 'Create', exact: true })).toBeDisabled();
  await name.fill('feature/editable');
  await name.press('Escape');
  await expect(name).toHaveCount(0);
  await expect(newBranch).toBeFocused();
});

test('returns focus to branch creation after opening it with a shortcut from the workspace', async ({ page }) => {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Control+b');
  const name = page.getByRole('textbox', { name: 'New branch name' });
  await expect(name).toBeFocused();
  await name.press('Escape');
  await expect(page.getByRole('button', { name: 'Create branch', exact: true }).first()).toBeFocused();
});

test('returns to branch options after cancelling branch creation opened there', async ({ page }) => {
  const toggle = page.getByRole('button', { name: 'Branch options' });
  await toggle.click();
  await page.getByRole('menu', { name: 'Branch options' }).getByRole('menuitem', { name: /Create branch/ }).click();
  await page.getByRole('textbox', { name: 'New branch name' }).press('Escape');
  await expect(toggle).toBeFocused();
});

test('reveals branch creation when another reference section is maximized and retains drafts', async ({ page }) => {
  const create = page.getByRole('button', { name: 'Create branch', exact: true }).first();
  await create.click();
  const name = page.getByRole('textbox', { name: 'New branch name' });
  await name.fill('feature/keep-my-draft');
  await page.locator('#reference-section-remote .sidebar-heading').dblclick();
  await expect(page.locator('#reference-section-remote')).toHaveClass(/maximized/);
  await create.click();
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('feature/keep-my-draft');
  await expect(page.locator('#reference-section-remote')).not.toHaveClass(/maximized/);
});

test('keeps creation reachable with a long filtered list and a short section', async ({ page }) => {
  await page.getByRole('separator', { name: 'Resize Local section' }).press('Home');
  await page.getByRole('searchbox', { name: 'Filter references' }).fill('no-matching-branch');
  await page.getByRole('button', { name: 'Create branch', exact: true }).first().click();
  const name = page.getByRole('textbox', { name: 'New branch name' });
  await expect(name).toBeFocused();
  await expect(page.locator('.branch-create-form').getByRole('button', { name: 'Create', exact: true })).toBeInViewport();
  await page.setViewportSize({ width: 700, height: 600 });
  await page.getByRole('button', { name: 'Create branch', exact: true }).first().click();
  await expect(name).toBeFocused();
  await expect(name).toBeInViewport();
});

test('restores a short Local section after the branch creator temporarily expands it', async ({ page }) => {
  const splitter = page.getByRole('separator', { name: 'Resize Local section' });
  await splitter.press('Home');
  await expect(splitter).toHaveAttribute('aria-valuenow', '70');
  await page.getByRole('button', { name: 'Create branch', exact: true }).first().click();
  const name = page.getByRole('textbox', { name: 'New branch name' });
  await expect(name).toBeInViewport();
  await expect(splitter).toHaveAttribute('aria-valuenow', '150');
  await splitter.click();
  await name.press('Escape');
  await expect(splitter).toHaveAttribute('aria-valuenow', '70');
  expect(await page.evaluate(() => localStorage.getItem('git-khronos.sidebar.section.local.height'))).toBe('70');
});

test('keeps an explicit Local section resize made while the branch creator is open', async ({ page }) => {
  const splitter = page.getByRole('separator', { name: 'Resize Local section' });
  await splitter.press('Home');
  await page.getByRole('button', { name: 'Create branch', exact: true }).first().click();
  await splitter.press('ArrowDown');
  await expect(splitter).toHaveAttribute('aria-valuenow', '160');
  await page.getByRole('textbox', { name: 'New branch name' }).press('Escape');
  await expect(splitter).toHaveAttribute('aria-valuenow', '160');
  expect(await page.evaluate(() => localStorage.getItem('git-khronos.sidebar.section.local.height'))).toBe('160');
});

test('keeps a pointer resize and automatic reset made while the branch creator is open', async ({ page }) => {
  const splitter = page.getByRole('separator', { name: 'Resize Local section' });
  const create = page.getByRole('button', { name: 'Create branch', exact: true }).first();
  await splitter.press('Home');
  await create.click();
  const box = (await splitter.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 25);
  await page.mouse.up();
  await page.getByRole('textbox', { name: 'New branch name' }).press('Escape');
  await expect(splitter).toHaveAttribute('aria-valuenow', '175');
  expect(await page.evaluate(() => localStorage.getItem('git-khronos.sidebar.section.local.height'))).toBe('175');

  await splitter.press('Home');
  await create.click();
  await splitter.dblclick();
  await page.getByRole('textbox', { name: 'New branch name' }).press('Escape');
  await expect(page.locator('#reference-section-local')).not.toHaveClass(/resized/);
  expect(await page.evaluate(() => localStorage.getItem('git-khronos.sidebar.section.local.height'))).toBeNull();
});

test('restores the Local section preference when changing repositories with the creator open', async ({ page }) => {
  const splitter = page.getByRole('separator', { name: 'Resize Local section' });
  await splitter.press('Home');
  await page.getByRole('button', { name: 'Create branch', exact: true }).first().click();
  await expect(splitter).toHaveAttribute('aria-valuenow', '150');
  await page.evaluate(() => {
    const git = window.ng.getComponent(document.querySelector('gk-app')).git;
    const first = git.repository();
    git.repositories.set([...git.repositories(), { ...structuredClone(first), id: 'other-repository' }]);
    git.activeRepositoryId.set('other-repository');
  });
  await expect(page.getByRole('textbox', { name: 'New branch name' })).toHaveCount(0);
  await expect(splitter).toHaveAttribute('aria-valuenow', '70');
  expect(await page.evaluate(() => localStorage.getItem('git-khronos.sidebar.section.local.height'))).toBe('70');
});

test('preserves branch names on failure, explains errors inline and supports retry', async ({ page }) => {
  await installBackend(page, { fail: true });
  await page.getByRole('button', { name: 'Create branch', exact: true }).first().click();
  const form = page.locator('.branch-create-form');
  const name = form.getByRole('textbox', { name: 'New branch name' });
  await name.fill('feature/retry');
  await form.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('Branch name is invalid');
  await expect(name).toHaveValue('feature/retry');
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toBeFocused();
  await form.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Switch branch, current feature/retry' })).toBeVisible();
});

for (const fail of [false, true]) {
  test(`does not steal focus after branch creation ${fail ? 'fails' : 'succeeds'}`, async ({ page }) => {
    await installBackend(page, { hold: true, fail });
    await page.getByRole('button', { name: 'Create branch', exact: true }).first().click();
    const form = page.locator('.branch-create-form');
    await form.getByRole('textbox').fill('feature/focus');
    await form.getByRole('button', { name: 'Create', exact: true }).click();
    await expect.poll(() => page.evaluate(() => typeof window.__completeBranchMutation)).toBe('function');
    const search = page.getByRole('searchbox', { name: 'Search loaded commits by message, SHA, or author' });
    await search.focus();
    await page.evaluate(() => window.__completeBranchMutation());
    if (fail) await expect(form.getByRole('alert')).toBeVisible();
    else await expect(form).toHaveCount(0);
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(search).toBeFocused();
  });
}

test('preserves branch errors and blocks retries while a failed operation refreshes the repository', async ({ page }) => {
  await installBackend(page, { fail: true, holdRecovery: true });
  await page.getByRole('button', { name: 'Create branch', exact: true }).first().click();
  const form = page.locator('.branch-create-form');
  const name = form.getByRole('textbox', { name: 'New branch name' });
  await name.fill('feature/refresh-retry');
  await form.getByRole('button', { name: 'Create', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__completeBranchRecovery)).toBe('function');
  await expect(name).toBeDisabled();
  await expect(page.getByRole('button', { name: /Switch branch, current/ })).toBeDisabled();
  await page.evaluate(() => {
    const git = window.ng.getComponent(document.querySelector('gk-app')).git;
    git.error.set(null);
    void git.checkout('main');
    void git.createBranch('duplicate');
    window.__completeBranchRecovery();
  });
  await expect(form.getByRole('alert')).toContainText('Branch name is invalid');
  await expect(name).toHaveValue('feature/refresh-retry');
  await expect(name).toBeFocused();
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([
    { command: 'create_branch', name: 'feature/refresh-retry' },
  ]);
  await form.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(form).toHaveCount(0);
});

test('keeps context branch creation editable after failure and retries at the chosen commit', async ({ page }) => {
  await installBackend(page, { fail: true, holdRecovery: true });
  const oid = 'f19b263a8af31408d5f665caf7a5508e108c0fd1';
  await page.locator(`[data-commit-oid="${oid}"]`).click({ button: 'right' });
  const menu = page.locator('.context-menu');
  await menu.locator('[data-create-context-branch]').click();
  const name = menu.getByRole('textbox', { name: 'Create branch here' });
  await name.fill('feature/from-commit');
  await menu.getByRole('button', { name: 'Create', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__completeBranchRecovery)).toBe('function');
  await expect(menu).toBeVisible();
  await expect(name).toBeDisabled();
  await expect(menu.getByRole('menuitem', { name: 'Checkout this commit' })).toBeDisabled();
  await page.evaluate(() => {
    window.ng.getComponent(document.querySelector('gk-app')).git.error.set(null);
    window.__completeBranchRecovery();
  });
  await expect(menu.getByRole('alert')).toContainText('Branch name is invalid');
  await expect(name).toHaveValue('feature/from-commit');
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toBeFocused();
  await menu.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(menu).toHaveCount(0);
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([
    { command: 'create_branch_at', name: 'feature/from-commit', oid },
    { command: 'create_branch_at', name: 'feature/from-commit', oid },
  ]);
  await expect(page.getByRole('button', { name: 'Switch branch, current feature/from-commit' })).toBeVisible();
});

for (const fail of [false, true]) {
  test(`does not steal focus after context branch creation ${fail ? 'fails' : 'succeeds'}`, async ({ page }) => {
    await installBackend(page, { hold: true, fail });
    await page.locator('[data-commit-oid="f19b263a8af31408d5f665caf7a5508e108c0fd1"]').click({ button: 'right' });
    const menu = page.locator('.context-menu');
    await menu.locator('[data-create-context-branch]').click();
    await menu.getByRole('textbox', { name: 'Create branch here' }).fill('feature/context-focus');
    await menu.getByRole('button', { name: 'Create', exact: true }).click();
    await expect.poll(() => page.evaluate(() => typeof window.__completeBranchMutation)).toBe('function');
    const search = page.getByRole('searchbox', { name: 'Search loaded commits by message, SHA, or author' });
    await search.focus();
    await page.evaluate(() => window.__completeBranchMutation());
    if (fail) await expect(menu.getByRole('alert')).toBeVisible();
    else await expect(menu).toHaveCount(0);
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(search).toBeFocused();
  });
}

test('blocks competing branch operations while a branch mutation is running', async ({ page }) => {
  await installBackend(page, { hold: true });
  await page.getByRole('button', { name: 'Create branch', exact: true }).first().click();
  const form = page.locator('.branch-create-form');
  await form.getByRole('textbox', { name: 'New branch name' }).fill('feature/once');
  await form.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(form.getByRole('textbox')).toBeDisabled();
  await expect(page.getByRole('button', { name: /Switch branch, current/ })).toBeDisabled();
  await page.evaluate(() => {
    const host = window;
    const git = host.ng.getComponent(document.querySelector('gk-app')).git;
    void git.checkout('main');
    void git.checkoutRemote('origin/docs');
    void git.createBranch('duplicate');
    void git.createBranchAt('duplicate-at', git.repository().headOid!);
  });
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([{ command: 'create_branch', name: 'feature/once' }]);
  await page.evaluate(() => window.__completeBranchMutation());
  await expect(form).toHaveCount(0);
});

test('keeps branch reference navigation and context menus available during a mutation', async ({ page }) => {
  await installBackend(page, { hold: true });
  await page.getByRole('button', { name: 'Create branch', exact: true }).first().click();
  const form = page.locator('.branch-create-form');
  await form.getByRole('textbox').fill('feature/in-progress');
  await form.getByRole('button', { name: 'Create', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__completeBranchMutation)).toBe('function');

  const local = page.locator('#reference-section-local .branch-item:not(.current)').first();
  await expect(local).toBeEnabled();
  await local.click();
  await expect(local).toHaveClass(/tip-selected/);
  await local.click({ button: 'right' });
  const menu = page.locator('.context-menu');
  await expect(menu.getByRole('menuitem', { name: /^Merge \S+ into / })).toBeDisabled();
  await expect(menu.getByRole('menuitem', { name: /^Merge or rebase into / })).toBeDisabled();
  await expect(menu.getByRole('menuitem', { name: 'Copy branch name', exact: true })).toBeEnabled();
  await expect(menu.getByRole('menuitem', { name: 'Copy full ref', exact: true })).toBeEnabled();
  await page.keyboard.press('Escape');

  const remote = page.locator('.remote-branch-item').first();
  await expect(remote).toBeEnabled();
  await remote.click();
  await expect(remote).toHaveClass(/tip-selected/);
  await remote.click({ button: 'right' });
  await expect(menu.getByRole('menuitem', { name: 'Fetch and check out local branch' })).toBeDisabled();
  await expect(menu.getByRole('menuitem', { name: 'Copy remote branch name', exact: true })).toBeEnabled();
  await expect(menu.getByRole('menuitem', { name: 'Copy full ref', exact: true })).toBeEnabled();
  await page.keyboard.press('Escape');
  await remote.dblclick();
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([
    { command: 'create_branch', name: 'feature/in-progress' },
  ]);

  const stack = page.locator('[data-commit-oid="ca5fa80bf46c95b6c8d4296d47f3fd9e1e77d5c2"] .commit-ref-stack');
  await stack.locator('.reference-stack-trigger').click();
  const graphLocal = stack.locator('.grouped-reference-location.local').first();
  await expect(graphLocal).toBeEnabled();
  await expect(stack.locator('.grouped-reference-location.remote').first()).toBeEnabled();
  await graphLocal.click({ button: 'right' });
  await expect(menu.getByRole('menuitem', { name: /^Merge \S+ into / })).toBeDisabled();
  await expect(menu.getByRole('menuitem', { name: /^Merge or rebase into / })).toBeDisabled();
  await expect(menu.getByRole('menuitem', { name: 'Copy branch name', exact: true })).toBeEnabled();
  await expect(menu.getByRole('menuitem', { name: 'Copy full ref', exact: true })).toBeEnabled();
  await page.evaluate(() => window.__completeBranchMutation());
  await expect(form).toHaveCount(0);
});

test('keeps recovery busy and blocks undo and detached checkout until the branch error refresh finishes', async ({ page }) => {
  await installBackend(page, { holdRecovery: true });
  await page.evaluate(async () => {
    await window.ng.getComponent(document.querySelector('gk-app')).git.checkout('feature/partial-staging');
    window.__failNextBranchMutation();
  });
  await page.getByRole('button', { name: 'Create branch', exact: true }).first().click();
  const form = page.locator('.branch-create-form');
  await form.getByRole('textbox').fill('feature/failed-recovery');
  await form.getByRole('button', { name: 'Create', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__completeBranchRecovery)).toBe('function');
  await expect(page.getByRole('button', { name: 'Stage all changes' })).toBeDisabled();
  await page.evaluate(() => {
    window.ng.getComponent(document.querySelector('gk-app')).git.selectedWorkingTreeFile.set('unstaged:fixture.txt');
  });
  await page.keyboard.press('s');
  await page.evaluate(() => {
    window.ng.getComponent(document.querySelector('gk-app')).git.selectedWorkingTreeFile.set('staged:fixture.txt');
  });
  await page.keyboard.press('u');
  await page.keyboard.press('Control+Shift+S');
  await page.keyboard.press('Control+Shift+U');
  await page.keyboard.press('Control+Shift+Enter');
  await page.keyboard.press('Control+L');
  expect(await page.evaluate(() => window.__otherCalls)).toEqual([]);
  await page.evaluate(async () => {
    const git = window.ng.getComponent(document.querySelector('gk-app')).git;
    await Promise.all([git.undo(), git.checkoutCommit(git.repository().headOid!)]);
  });
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([
    { command: 'checkout_branch', name: 'feature/partial-staging' },
    { command: 'create_branch', name: 'feature/failed-recovery' },
  ]);
  await page.evaluate(() => window.__completeBranchRecovery());
  await expect(form.getByRole('alert')).toContainText('Branch name is invalid');
});

test('preserves checkout undo and redo for the repository where checkout started', async ({ page }) => {
  await installBackend(page, { hold: true });
  const firstRepositoryId = await page.evaluate(() => {
    const git = window.ng.getComponent(document.querySelector('gk-app')).git;
    const first = git.repository();
    git.repositories.set([...git.repositories(), {
      ...structuredClone(first), id: 'other-repository', name: 'Other repository',
      status: { ...first.status, branch: 'other-branch' },
    }]);
    void git.checkout('feature/partial-staging');
    return first.id;
  });
  await expect.poll(() => page.evaluate(() => typeof window.__completeBranchMutation)).toBe('function');
  await page.evaluate(() => {
    window.ng.getComponent(document.querySelector('gk-app')).git.activeRepositoryId.set('other-repository');
  });
  await expect(page.getByRole('button', { name: 'Switch branch, current other-branch' })).toBeVisible();
  await page.evaluate(() => {
    window.ng.getComponent(document.querySelector('gk-app')).git.selectedWorkingTreeFile.set('unstaged:other-repository.txt');
    window.__completeBranchMutation();
  });
  await expect.poll(() => page.evaluate(() => window.ng.getComponent(document.querySelector('gk-app')).git.busy())).toBe(false);
  expect(await page.evaluate(() =>
    window.ng.getComponent(document.querySelector('gk-app')).git.selectedWorkingTreeFile())).toBe('unstaged:other-repository.txt');
  await page.evaluate((id) => window.ng.getComponent(document.querySelector('gk-app')).git.activeRepositoryId.set(id), firstRepositoryId);
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toHaveAttribute('title', /Undo Checkout feature\/partial-staging/);
});

test('undoes and redoes a successful branch checkout', async ({ page }) => {
  await installBackend(page);
  await page.evaluate(async () => {
    await window.ng.getComponent(document.querySelector('gk-app')).git.checkout('feature/partial-staging');
  });
  await expect(page.getByRole('button', { name: 'Switch branch, current feature/partial-staging' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Switch branch, current main' })).toBeVisible();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Switch branch, current feature/partial-staging' })).toBeVisible();
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([
    { command: 'checkout_branch', name: 'feature/partial-staging' },
    { command: 'checkout_branch', name: 'main' },
    { command: 'checkout_branch', name: 'feature/partial-staging' },
  ]);
});

test('preserves another repository selection when branch failure recovery finishes', async ({ page }) => {
  await installBackend(page, { fail: true, holdRecovery: true });
  await page.getByRole('button', { name: 'Create branch', exact: true }).first().click();
  const form = page.locator('.branch-create-form');
  await form.getByRole('textbox').fill('feature/failed-in-other-tab');
  await form.getByRole('button', { name: 'Create', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__completeBranchRecovery)).toBe('function');
  await page.evaluate(() => {
    const git = window.ng.getComponent(document.querySelector('gk-app')).git;
    const first = git.repository();
    git.repositories.set([...git.repositories(), {
      ...structuredClone(first), id: 'other-repository', name: 'Other repository',
      status: { ...first.status, branch: 'other-branch' },
    }]);
    git.activeRepositoryId.set('other-repository');
  });
  await expect(page.getByRole('button', { name: 'Switch branch, current other-branch' })).toBeVisible();
  await page.evaluate(() => {
    window.ng.getComponent(document.querySelector('gk-app')).git.selectedWorkingTreeFile.set('unstaged:other-repository.txt');
    window.__completeBranchRecovery();
  });
  await expect.poll(() => page.evaluate(() => window.ng.getComponent(document.querySelector('gk-app')).git.busy())).toBe(false);
  expect(await page.evaluate(() =>
    window.ng.getComponent(document.querySelector('gk-app')).git.selectedWorkingTreeFile())).toBe('unstaged:other-repository.txt');
});

for (const fail of [false, true]) {
  test(`does not let a ${fail ? 'failed' : 'successful'} context creation alter a newer menu`, async ({ page }) => {
    await installBackend(page, { hold: true, fail });
    const first = page.locator('.commit-row[data-commit-oid]').nth(1);
    const second = page.locator('.commit-row[data-commit-oid]').nth(2);
    await first.click({ button: 'right' });
    const menu = page.locator('.context-menu');
    await menu.locator('[data-create-context-branch]').click();
    await menu.getByRole('textbox', { name: 'Create branch here' }).fill('feature/older-menu');
    await menu.getByRole('button', { name: 'Create', exact: true }).click();
    await expect.poll(() => page.evaluate(() => typeof window.__completeBranchMutation)).toBe('function');
    const previousHeading = await menu.locator('.context-heading strong').textContent();
    await second.click({ button: 'right', position: { x: 12, y: 10 } });
    await expect(menu.locator('.context-heading strong')).not.toHaveText(previousHeading!);
    const heading = await menu.locator('.context-heading strong').textContent();
    await page.evaluate(() => window.__completeBranchMutation());
    await expect(menu.getByRole('textbox', { name: 'Create branch here' })).toHaveCount(0);
    await menu.locator('[data-create-context-branch]').click();
    await expect(menu.getByRole('textbox', { name: 'Create branch here' })).toBeEnabled();
    await expect(menu.locator('.context-heading strong')).toHaveText(heading!);
    await expect(menu.getByRole('alert')).toHaveCount(0);
    await menu.getByRole('textbox', { name: 'Create branch here' }).fill('feature/newer-menu');
    await expect(menu.getByRole('textbox', { name: 'Create branch here' })).toHaveValue('feature/newer-menu');
  });
}

test('does not cherry-pick when switching to the requested target branch fails', async ({ page }) => {
  await installBackend(page, { fail: true, holdRecovery: true });
  const commit = page.locator('.commit-row[data-commit-oid]').filter({ hasText: 'Add hunk-level staging actions' });
  const dragHandle = commit.getByRole('button', { name: /Commit actions for Add hunk-level staging actions/ });
  const target = page.getByRole('button', { name: 'Local branch feature/partial-staging' });
  await commit.hover();
  await dragHandle.dragTo(target);
  const confirmation = page.getByRole('alertdialog');
  await confirmation.getByRole('button', { name: 'Cherry-pick onto feature/partial-staging' }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__completeBranchRecovery)).toBe('function');
  await page.evaluate(async () => {
    window.ng.getComponent(document.querySelector('gk-app')).git.error.set(null);
    window.__completeBranchRecovery();
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([
    { command: 'checkout_branch', name: 'feature/partial-staging' },
  ]);
  expect(await page.evaluate(() => window.__otherCalls)).not.toContain('cherry_pick_commits');
});

test('does not integrate branches when switching to the target branch fails', async ({ page }) => {
  await installBackend(page, { fail: true, holdRecovery: true });
  const source = page.getByRole('button', { name: /Local branch main, current/ });
  const target = page.getByRole('button', { name: 'Local branch feature/partial-staging' });
  await source.dragTo(target);
  const menu = page.getByRole('menu', { name: 'Branch drop actions' });
  await menu.getByRole('menuitem', { name: /Merge main into feature\/partial-staging/ }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__completeBranchRecovery)).toBe('function');
  await page.evaluate(async () => {
    window.ng.getComponent(document.querySelector('gk-app')).git.error.set(null);
    window.__completeBranchRecovery();
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([
    { command: 'checkout_branch', name: 'feature/partial-staging' },
  ]);
  expect(await page.evaluate(() => window.__otherCalls)).not.toContain('integrate_branch');
});

test('does not cherry-pick into a different repository after switching tabs during checkout', async ({ page }) => {
  await installBackend(page, { hold: true });
  await page.evaluate(() => {
    const git = window.ng.getComponent(document.querySelector('gk-app')).git;
    const first = git.repository();
    git.repositories.set([...git.repositories(), {
      ...structuredClone(first), id: 'other-repository', name: 'Other repository',
      status: { ...first.status, branch: 'other-branch' },
    }]);
  });
  const commit = page.locator('.commit-row[data-commit-oid]').filter({ hasText: 'Add hunk-level staging actions' });
  const dragHandle = commit.getByRole('button', { name: /Commit actions for Add hunk-level staging actions/ });
  const target = page.getByRole('button', { name: 'Local branch feature/partial-staging' });
  await commit.hover();
  await dragHandle.dragTo(target);
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cherry-pick onto feature/partial-staging' }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__completeBranchMutation)).toBe('function');
  await page.evaluate(() => {
    window.ng.getComponent(document.querySelector('gk-app')).git.activeRepositoryId.set('other-repository');
    window.__completeBranchMutation();
  });
  await expect.poll(() => page.evaluate(() => window.ng.getComponent(document.querySelector('gk-app')).git.busy())).toBe(false);
  expect(await page.evaluate(() => window.__otherCalls)).not.toContain('cherry_pick_commits');
});

test('creates a recovery branch without changing the current branch', async ({ page }) => {
  await installBackend(page);
  await page.getByRole('button', { name: 'Main menu' }).click();
  await page.getByRole('menuitem', { name: /Recovery History/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Recovery history' });
  const entry = dialog.locator('.recovery-entry').nth(1);
  const oid = await entry.locator('code').getAttribute('title');
  await entry.getByRole('button', { name: 'Create branch' }).click();
  const form = entry.locator('.recovery-branch-form');
  await form.getByLabel('New branch name').fill('recovery/keep-current');
  await form.getByRole('button', { name: /Create at/ }).click();
  await expect(form).toHaveCount(0);
  await expect(entry.getByRole('button', { name: 'Create branch' })).toBeFocused();
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([
    { command: 'create_branch_reference', name: 'recovery/keep-current', oid },
  ]);
  await expect(page.getByRole('button', { name: 'Switch branch, current main' })).toBeVisible();
});

for (const fail of [false, true]) {
  test(`does not steal focus after recovery branch creation ${fail ? 'fails' : 'succeeds'}`, async ({ page }) => {
    await installBackend(page, { hold: true, fail });
    await page.getByRole('button', { name: 'Main menu' }).click();
    await page.getByRole('menuitem', { name: /Recovery History/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Recovery history' });
    const entry = dialog.locator('.recovery-entry').nth(1);
    await entry.getByRole('button', { name: 'Create branch' }).click();
    const form = entry.locator('.recovery-branch-form');
    await form.getByLabel('New branch name').fill('recovery/focus');
    await form.getByRole('button', { name: /Create at/ }).click();
    await expect.poll(() => page.evaluate(() => typeof window.__completeBranchMutation)).toBe('function');
    const search = dialog.getByRole('searchbox', { name: 'Search recovery history' });
    await search.focus();
    await page.evaluate(() => window.__completeBranchMutation());
    if (fail) await expect(form.getByRole('alert')).toBeVisible();
    else await expect(form).toHaveCount(0);
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(search).toBeFocused();
  });
}

test('keeps a failed recovery branch draft with its original error for retry', async ({ page }) => {
  await installBackend(page, { fail: true, holdRecovery: true });
  await page.getByRole('button', { name: 'Main menu' }).click();
  await page.getByRole('menuitem', { name: /Recovery History/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Recovery history' });
  const entry = dialog.locator('.recovery-entry').nth(1);
  await entry.getByRole('button', { name: 'Create branch' }).click();
  const form = entry.locator('.recovery-branch-form');
  const name = form.getByLabel('New branch name');
  await name.fill('recovery/retry');
  await form.getByRole('button', { name: /Create at/ }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__completeBranchRecovery)).toBe('function');
  await page.evaluate(() => {
    window.ng.getComponent(document.querySelector('gk-app')).git.error.set(null);
    window.__completeBranchRecovery();
  });
  await expect(form.getByRole('alert')).toContainText('Branch name is invalid');
  await expect(name).toHaveValue('recovery/retry');
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toBeFocused();
  await form.getByRole('button', { name: /Create at/ }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Switch branch, current main' })).toBeVisible();
});

test('keeps non-mutating tag navigation available during branch recovery', async ({ page }) => {
  await installBackend(page, { fail: true, holdRecovery: true });
  await page.getByRole('button', { name: 'Create branch', exact: true }).first().click();
  const form = page.locator('.branch-create-form');
  await form.getByRole('textbox').fill('feature/tag-navigation');
  await form.getByRole('button', { name: 'Create', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__completeBranchRecovery)).toBe('function');
  await page.locator('#reference-section-tags .sidebar-heading').click();
  await page.locator('#reference-section-tags .tag-item').first().click({ button: 'right' });
  const menu = page.locator('.context-menu');
  await expect(menu.getByRole('menuitem', { name: 'View tagged commit' })).toBeEnabled();
  await menu.getByRole('menuitem', { name: 'View tagged commit' }).click();
  await expect(menu).toHaveCount(0);
  await page.evaluate(() => window.__completeBranchRecovery());
  await expect(form.getByRole('alert')).toContainText('Branch name is invalid');
});

test('keeps the branch picker open for search editing and restores focus after checkout', async ({ page }) => {
  await installBackend(page);
  const toggle = page.getByRole('button', { name: /Switch branch, current/ });
  await toggle.click();
  const picker = page.getByRole('dialog', { name: 'Switch branch', exact: true });
  const search = picker.getByRole('searchbox');
  await search.fill('feature/partial');
  await search.press('Home');
  await expect(search).toBeFocused();
  await search.press('End');
  await expect(search).toBeFocused();
  await picker.locator('.toolbar-nav-section').click();
  await expect(picker).toBeVisible();
  await search.focus();
  await search.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(picker).toBeVisible();
  await search.press('Enter');
  await expect(picker).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAccessibleName(/^Switch branch, current feature\/partial-staging,/);
});

test('returns focus after selecting the current branch from branch options', async ({ page }) => {
  const toggle = page.getByRole('button', { name: 'Branch options' });
  await toggle.click();
  await page.getByRole('menu', { name: 'Branch options' }).getByRole('menuitem', { name: /main Current branch/ }).click();
  await expect(toggle).toBeFocused();
});

for (const fail of [false, true]) {
  test(`returns focus after branch options checkout ${fail ? 'fails' : 'succeeds'}`, async ({ page }) => {
    await installBackend(page, { hold: true, fail });
    const toggle = page.getByRole('button', { name: 'Branch options' });
    await toggle.click();
    await page.getByRole('menu', { name: 'Branch options' }).getByRole('menuitem', { name: /feature\/partial-staging/ }).click();
    await expect.poll(() => page.evaluate(() => typeof window.__completeBranchMutation)).toBe('function');
    await page.evaluate(() => window.__completeBranchMutation());
    await expect(toggle).toBeFocused();
  });

  test(`returns focus after context branch checkout ${fail ? 'fails' : 'succeeds'}`, async ({ page }) => {
    await installBackend(page, { hold: true, fail });
    const branch = page.getByRole('button', { name: 'Local branch feature/partial-staging' });
    await branch.click({ button: 'right' });
    await page.locator('.context-menu').getByRole('menuitem', { name: 'Checkout branch' }).click();
    await expect.poll(() => page.evaluate(() => typeof window.__completeBranchMutation)).toBe('function');
    await page.evaluate(() => window.__completeBranchMutation());
    await expect(branch).toBeFocused();
  });
}

test('does not steal focus after a branch options checkout when the user has moved elsewhere', async ({ page }) => {
  await installBackend(page, { hold: true });
  await page.getByRole('button', { name: 'Branch options' }).click();
  await page.getByRole('menu', { name: 'Branch options' }).getByRole('menuitem', { name: /feature\/partial-staging/ }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__completeBranchMutation)).toBe('function');
  const search = page.getByRole('searchbox', { name: 'Search loaded commits by message, SHA, or author' });
  await search.focus();
  await page.evaluate(() => window.__completeBranchMutation());
  await expect.poll(() => page.evaluate(() => window.ng.getComponent(document.querySelector('gk-app')).git.busy())).toBe(false);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(search).toBeFocused();
});

test('does not steal focus after a context checkout when the user has moved elsewhere', async ({ page }) => {
  await installBackend(page, { hold: true });
  await page.getByRole('button', { name: 'Local branch feature/partial-staging' }).click({ button: 'right' });
  await page.locator('.context-menu').getByRole('menuitem', { name: 'Checkout branch' }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__completeBranchMutation)).toBe('function');
  const search = page.getByRole('searchbox', { name: 'Search loaded commits by message, SHA, or author' });
  await search.focus();
  await page.evaluate(() => window.__completeBranchMutation());
  await expect.poll(() => page.evaluate(() => window.ng.getComponent(document.querySelector('gk-app')).git.busy())).toBe(false);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(search).toBeFocused();
});

test('does not steal focus after checkout when the user has moved elsewhere', async ({ page }) => {
  await installBackend(page, { hold: true });
  await page.getByRole('button', { name: /Switch branch, current/ }).click();
  const picker = page.getByRole('dialog', { name: 'Switch branch', exact: true });
  await picker.getByRole('button', { name: /feature\/partial-staging/ }).click();
  await expect.poll(() => page.evaluate(() => typeof window.__completeBranchMutation)).toBe('function');
  const search = page.getByRole('searchbox', { name: 'Search loaded commits by message, SHA, or author' });
  await search.focus();
  await page.evaluate(() => window.__completeBranchMutation());
  await expect.poll(() => page.evaluate(() => window.ng.getComponent(document.querySelector('gk-app')).git.busy())).toBe(false);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(search).toBeFocused();
});

test('resizes panels at the rendered edge and preserves room for history at compact desktop widths', async ({ page }) => {
  await page.setViewportSize({ width: 1080, height: 720 });
  const sidebar = page.locator('#repository-reference-panel');
  const details = page.locator('#repository-commit-panel');
  const left = page.getByRole('separator', { name: 'Resize left panel', exact: true });
  const right = page.getByRole('separator', { name: 'Resize commit panel', exact: true });
  // Wait for the responsive panel constraints before sending End or measuring
  // the drag. WebKit can acknowledge a viewport resize before Angular renders it.
  await expect(left).toHaveAttribute('aria-valuemax', '350');
  for (const splitter of [left, right]) {
    await splitter.press('End');
    const panel = splitter === left ? sidebar : details;
    await expect.poll(async () =>
      Math.round((await panel.boundingBox())!.width) - Number(await splitter.getAttribute('aria-valuenow')),
    ).toBe(0);
  }
  const [leftBox, rightBox, workspaceBox, splitterBox] = await Promise.all([
    sidebar.boundingBox(), details.boundingBox(), page.locator('.workspace').boundingBox(), left.boundingBox(),
  ]);
  expect(rightBox!.x - leftBox!.x - leftBox!.width).toBeGreaterThanOrEqual(420);
  expect(rightBox!.x + rightBox!.width).toBeLessThanOrEqual(workspaceBox!.x + workspaceBox!.width);
  expect(splitterBox!.x + splitterBox!.width / 2).toBeCloseTo(leftBox!.x + leftBox!.width, 0);
  await sidebar.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect(left).toBeInViewport();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(left).toHaveAttribute('aria-valuemax', '420');
  const before = Number(await left.getAttribute('aria-valuenow'));
  const edge = (await left.boundingBox())!;
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
  await page.mouse.down();
  await page.mouse.move(edge.x + edge.width / 2 - 30, edge.y + edge.height / 2);
  await page.mouse.up();
  await expect(left).toHaveAttribute('aria-valuenow', String(before - 30));
});

test('keeps the diff viewer and full splitter hit areas aligned with resized panels', async ({ page }) => {
  await page.setViewportSize({ width: 1080, height: 720 });
  await page.goto('/?compare-commits&diff-viewer=split');
  const sidebar = page.locator('#repository-reference-panel');
  const details = page.locator('#repository-commit-panel');
  const diff = page.getByLabel('Diff viewer');
  const left = page.getByRole('separator', { name: 'Resize left panel', exact: true });
  const right = page.getByRole('separator', { name: 'Resize commit panel', exact: true });
  await expect(diff).toBeVisible();

  const expectAligned = async () => {
    await expect.poll(async () => {
      const [sidebarBox, detailsBox, diffBox] = await Promise.all([
        sidebar.boundingBox(), details.boundingBox(), diff.boundingBox(),
      ]);
      return !!sidebarBox && !!detailsBox && !!diffBox
        && Math.abs(diffBox.x - sidebarBox.x - sidebarBox.width) < 1
        && Math.abs(diffBox.x + diffBox.width - detailsBox.x) < 1;
    }).toBe(true);
  };
  await expectAligned();

  for (const [splitter, delta] of [[left, 24], [right, -20]] as const) {
    const box = (await splitter.boundingBox())!;
    expect(await splitter.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return [1, bounds.width - 1].every((offset) =>
        document.elementFromPoint(bounds.x + offset, bounds.y + bounds.height / 2) === element);
    })).toBe(true);
    const width = Number(await splitter.getAttribute('aria-valuenow'));
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + delta, box.y + box.height / 2);
    await page.mouse.up();
    await expect(splitter).toHaveAttribute('aria-valuenow', String(width + Math.abs(delta)));
    await expectAligned();
  }
  for (const width of [1440, 1051]) {
    await page.setViewportSize({ width, height: 720 });
    await expectAligned();
  }
});

for (const scrollbar of ['overlay', 'reserved'] as const) {
  test(`keeps graph markers and the commit-panel splitter independently clickable with ${scrollbar} scrollbars`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.addStyleTag({
      content: scrollbar === 'overlay'
        ? '.commit-list { scrollbar-width: none !important; } .commit-list::-webkit-scrollbar { display: none !important; }'
        : '.commit-list { overflow-y: scroll !important; scrollbar-gutter: stable !important; }',
    });
    const list = page.locator('.commit-list');
    const gutter = () => list.evaluate((element) => {
      if (!(element instanceof HTMLElement)) throw new Error('The commit list must be an HTML element.');
      return element.offsetWidth - element.clientWidth;
    });
    if (scrollbar === 'overlay') await expect.poll(gutter).toBe(0);
    else await expect.poll(gutter).toBeGreaterThan(0);
    await expect.poll(() => page.locator('.commit-list-shell').evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).getPropertyValue('--graph-scrollbar-gutter')))).toBe(await gutter());
    // A changed rail offset must not propagate into the virtualized rows.
    await expect(list.locator('.commit-row[data-commit-oid]').first())
      .toHaveCSS('--graph-scrollbar-gutter', '0px');

    await page.getByLabel('Search loaded commits by message, SHA, or author').fill('lane rendering');
    const marker = page.getByRole('button', { name: 'Search · Refine graph lane rendering' });
    const splitter = page.getByRole('separator', { name: 'Resize commit panel', exact: true });
    await expect(marker).toBeVisible();
    await list.evaluate((element) => { element.scrollLeft = element.scrollWidth; });
    await expect.poll(() => list.evaluate((element) =>
      element.scrollWidth - element.clientWidth - element.scrollLeft)).toBeLessThanOrEqual(1);
    const overlaps = await page.locator('.graph-scroll-markers').evaluate((rail) => {
      const actions = [...document.querySelectorAll<HTMLElement>('.commit-row .row-menu')]
        .map((action) => action.getBoundingClientRect());
      return [...rail.querySelectorAll<HTMLElement>('.graph-scroll-marker')].flatMap((element) => {
        const box = element.getBoundingClientRect();
        return actions.some((action) => box.left < action.right && action.left < box.right
          && box.top < action.bottom && action.top < box.bottom) ? [element.getAttribute('aria-label')] : [];
      });
    });
    expect(overlaps).toEqual([]);
    const markerBox = (await marker.boundingBox())!;
    const splitterBox = (await splitter.boundingBox())!;
    expect(markerBox.width).toBeGreaterThanOrEqual(24);
    expect(markerBox.height).toBeGreaterThanOrEqual(24);
    expect(markerBox.x + markerBox.width).toBeLessThanOrEqual(splitterBox.x);
    expect(await marker.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return [1, box.width / 2, box.width - 1].every((offset) =>
        element.contains(document.elementFromPoint(box.x + offset, box.y + box.height / 2)));
    })).toBe(true);
    expect(await splitter.evaluate((element, y) => {
      const box = element.getBoundingClientRect();
      return [1, box.width - 1].every((offset) => document.elementFromPoint(box.x + offset, y) === element);
    }, markerBox.y + markerBox.height / 2)).toBe(true);
    await marker.click({ position: { x: 1, y: markerBox.height / 2 } });
    await expect(page.locator('.commit-row.selected')).toContainText('Refine graph lane rendering');
    await page.locator('.commit-row[data-commit-oid]').filter({ hasNotText: 'Refine graph lane rendering' }).first().click();
    await marker.click({ position: { x: markerBox.width - 1, y: markerBox.height / 2 } });
    await expect(page.locator('.commit-row.selected')).toContainText('Refine graph lane rendering');

    await page.locator('.commit-row[data-commit-oid]').filter({ hasNotText: 'Refine graph lane rendering' }).first().click();
    await page.getByRole('button', { name: 'Hide Commit Panel' }).click();
    await expect(splitter).toHaveCount(0);
    const expandedMarkerBox = (await marker.boundingBox())!;
    const historyBox = (await page.getByRole('region', { name: 'Commit history' }).boundingBox())!;
    expect(expandedMarkerBox.x + expandedMarkerBox.width).toBeLessThanOrEqual(historyBox.x + historyBox.width);
    await marker.click({ position: { x: expandedMarkerBox.width - 1, y: expandedMarkerBox.height / 2 } });
    await expect(page.locator('.commit-row.selected')).toContainText('Refine graph lane rendering');
  });
}

test('remembers only the resized panel and restores compact automatic widths', async ({ page }) => {
  await page.setViewportSize({ width: 1080, height: 720 });
  const left = page.getByRole('separator', { name: 'Resize left panel', exact: true });
  const right = page.getByRole('separator', { name: 'Resize commit panel', exact: true });
  await expect(left).toHaveAttribute('aria-valuenow', '205');
  await expect(right).toHaveAttribute('aria-valuenow', '310');
  await left.click();
  expect(await page.evaluate(() => localStorage.getItem('git-khronos.panel.sidebar.width'))).toBeNull();
  const edge = (await left.boundingBox())!;
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
  await page.mouse.down();
  await page.mouse.move(edge.x + edge.width / 2 + 10, edge.y + edge.height / 2);
  await page.mouse.up();
  await expect(left).toHaveAttribute('aria-valuenow', '215');
  expect(await page.evaluate(() => localStorage.getItem('git-khronos.panel.details.width'))).toBeNull();
  await page.reload();
  await expect(left).toHaveAttribute('aria-valuenow', '215');
  await expect(right).toHaveAttribute('aria-valuenow', '310');
  await left.dblclick();
  await expect(left).toHaveAttribute('aria-valuenow', '205');
  await page.reload();
  await expect(left).toHaveAttribute('aria-valuenow', '205');
  await expect(right).toHaveAttribute('aria-valuenow', '310');
});

test('preserves a saved wide panel after clicking its clamped splitter', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 720 });
  const left = page.getByRole('separator', { name: 'Resize left panel', exact: true });
  await left.press('End');
  await expect(left).toHaveAttribute('aria-valuenow', '420');
  await page.setViewportSize({ width: 1080, height: 720 });
  await expect(left).toHaveAttribute('aria-valuenow', '350');
  await left.click();
  await left.press('End');
  await left.press('ArrowRight');
  expect(await page.evaluate(() => localStorage.getItem('git-khronos.panel.sidebar.width'))).toBe('420');
  await page.reload();
  await page.setViewportSize({ width: 1440, height: 720 });
  await expect(left).toHaveAttribute('aria-valuenow', '420');
});

test('preserves a saved wide inspector after a no-op keyboard resize at the viewport limit', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 720 });
  const right = page.getByRole('separator', { name: 'Resize commit panel', exact: true });
  await right.press('End');
  await expect(right).toHaveAttribute('aria-valuenow', '560');
  await page.setViewportSize({ width: 1080, height: 720 });
  await expect(right).toHaveAttribute('aria-valuenow', '490');
  await right.press('End');
  await right.press('ArrowLeft');
  expect(await page.evaluate(() => localStorage.getItem('git-khronos.panel.details.width'))).toBe('560');
  await page.setViewportSize({ width: 1440, height: 720 });
  await expect(right).toHaveAttribute('aria-valuenow', '560');
});

test('does not close a new branch draft after a repository switch ends a resize', async ({ page }) => {
  const name = page.getByRole('textbox', { name: 'New branch name' });
  await page.getByRole('button', { name: 'Create branch', exact: true }).first().click();
  await name.fill('before-repository-switch');
  const splitter = page.getByRole('separator', { name: 'Resize left panel', exact: true });
  await splitter.dispatchEvent('pointerdown', { pointerId: 20, isPrimary: true, button: 0, clientX: 250 });
  await page.locator('body').dispatchEvent('pointermove', { pointerId: 20, clientX: 275 });
  await page.evaluate(() => {
    const git = window.ng.getComponent(document.querySelector('gk-app')).git;
    const repository = git.repository();
    git.repositories.update((repositories) => [
      ...repositories,
      { ...repository, id: 'other-preview', path: `${repository.path}-other` },
    ]);
    git.activeRepositoryId.set('other-preview');
  });
  await expect(name).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.style.cursor)).toBe('');
  await page.getByRole('button', { name: 'Create branch', exact: true }).first().click();
  await name.fill('after-repository-switch');
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(name).toHaveValue('after-repository-switch');
});

test('gives reference splitters a full unobscured hit area and prevents resize sticking', async ({ page }) => {
  const splitter = page.getByRole('separator', { name: 'Resize Local section', exact: true });
  const box = (await splitter.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(12);
  expect(await splitter.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return [1, box.height - 1].every((offset) => document.elementFromPoint(box.x + box.width / 2, box.y + offset) === element);
  })).toBe(true);
  await splitter.focus();
  const before = Number(await splitter.getAttribute('aria-valuenow'));
  await splitter.dispatchEvent('pointerdown', { pointerId: 10, isPrimary: true, button: 0, clientY: box.y });
  await page.locator('body').dispatchEvent('pointermove', { pointerId: 11, clientY: box.y + 90 });
  await expect(splitter).toHaveAttribute('aria-valuenow', String(before));
  await page.locator('body').dispatchEvent('pointermove', { pointerId: 10, clientY: box.y + 30 });
  await expect(splitter).toHaveAttribute('aria-valuenow', String(before + 30));
  await page.locator('body').dispatchEvent('pointercancel', { pointerId: 10 });
  await page.locator('body').dispatchEvent('pointermove', { pointerId: 10, clientY: box.y + 90 });
  await expect(splitter).toHaveAttribute('aria-valuenow', String(before + 30));
  await expect.poll(() => page.evaluate(() => document.documentElement.style.userSelect)).toBe('');
  await splitter.dispatchEvent('pointerdown', { pointerId: 12, isPrimary: true, button: 2, clientY: box.y });
  await page.locator('body').dispatchEvent('pointermove', { pointerId: 12, clientY: box.y + 90 });
  await expect(splitter).toHaveAttribute('aria-valuenow', String(before + 30));
});

test('ends panel, graph, working-tree and terminal gestures when the window loses focus', async ({ page }) => {
  for (const name of ['Resize left panel', 'Resize Branch and Tag column', 'Resize Unstaged Files section', 'Resize terminal']) {
    if (name.includes('Unstaged')) await page.locator('.wip-nav').click();
    if (name.includes('terminal')) await page.locator('.toolbar-terminal-direct').click();
    const splitter = page.getByRole('separator', { name, exact: true });
    const before = await splitter.getAttribute('aria-valuenow');
    await splitter.dispatchEvent('pointerdown', { pointerId: 15, isPrimary: true, button: 0, clientX: 100, clientY: 100 });
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.locator('body').dispatchEvent('pointermove', { pointerId: 15, clientX: 200, clientY: 200 });
    await expect(splitter).toHaveAttribute('aria-valuenow', before!);
    await expect.poll(() => page.evaluate(() => document.documentElement.style.cursor)).toBe('');
  }
});

test('double-clicking a single graph branch checks it out without checking out on a single click', async ({ page }) => {
  await installBackend(page);
  const branch = page.locator('.commit-row .branch-column .ref-pill.local', { hasText: 'feature/partial-staging' });
  await branch.click();
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([]);
  await branch.dblclick();
  await expect.poll(() => page.evaluate(() => window.__branchCalls))
    .toEqual([{ command: 'checkout_branch', name: 'feature/partial-staging' }]);
  await expect.poll(() => page.evaluate(() => window.ng.getComponent(document.querySelector('gk-app')).git.repository().status.branch))
    .toBe('feature/partial-staging');
});

test('Shift+Enter checks out a focused graph branch while Enter only views its tip', async ({ page }) => {
  await installBackend(page);
  const pill = page.locator('.commit-row .branch-column .ref-pill.local', { hasText: 'feature/partial-staging' });
  await pill.press('Enter');
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([]);
  await pill.press('Shift+Enter');
  await expect.poll(() => page.evaluate(() => window.__branchCalls))
    .toEqual([{ command: 'checkout_branch', name: 'feature/partial-staging' }]);
  await expect.poll(() => page.evaluate(() => window.ng.getComponent(document.querySelector('gk-app')).git.repository().status.branch))
    .toBe('feature/partial-staging');
  await expect(pill).not.toHaveAttribute('aria-keyshortcuts', 'Shift+Enter');
});

test('Shift+Enter ignores a repeating key or a branch rendered for a retired checkout', async ({ page }) => {
  await installBackend(page);
  const pill = page.locator('.commit-row .branch-column .ref-pill.local', { hasText: 'feature/partial-staging' });
  await expect(pill).toHaveAttribute('aria-keyshortcuts', 'Shift+Enter');
  await pill.dispatchEvent('keydown', { key: 'Enter', shiftKey: true, repeat: true });
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([]);
  await pill.evaluate(element => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    const other = { ...structuredClone(git.repository()), id: 'new-keyboard-checkout', path: '/owned/new-keyboard-checkout' };
    git.repositories.update((repositories: any[]) => [...repositories, other]);
    git.activeRepositoryId.set(other.id);
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }));
  });
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([]);
});

test('double-clicking a collapsed graph reference checks out its non-current local branch', async ({ page }) => {
  await installBackend(page);
  const releaseStack = page.locator('.commit-ref-stack', { has: page.locator('.reference-stack-trigger', { hasText: 'release' }) });
  await releaseStack.locator('.reference-stack-trigger').click();
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([]);
  await releaseStack.locator('.reference-stack-trigger').dblclick();
  await expect.poll(() => page.evaluate(() => window.__branchCalls))
    .toEqual([{ command: 'checkout_branch', name: 'release' }]);
  await expect.poll(() => page.evaluate(() => window.ng.getComponent(document.querySelector('gk-app')).git.repository().status.branch))
    .toBe('release');
  await expect(page.locator('.commit-ref-stack.pointer-expanded')).toHaveCount(0);

  await releaseStack.locator('.reference-stack-trigger').dblclick();
  expect(await page.evaluate(() => window.__branchCalls)).toHaveLength(1);
  await expect(page.locator('.commit-ref-stack.pointer-expanded')).toHaveCount(0);
});

test('double-clicking an expanded graph reference label checks out its local branch', async ({ page }) => {
  await installBackend(page);
  const releaseStack = page.locator('.commit-ref-stack', { has: page.locator('.reference-stack-trigger', { hasText: 'release' }) });
  await releaseStack.locator('.reference-stack-trigger').click();
  await expect(releaseStack).toHaveClass(/pointer-expanded/);
  await releaseStack.locator('.grouped-reference-label', { hasText: 'release' }).dblclick();
  await expect.poll(() => page.evaluate(() => window.__branchCalls))
    .toEqual([{ command: 'checkout_branch', name: 'release' }]);
  await expect(page.locator('.commit-ref-stack.pointer-expanded')).toHaveCount(0);
});

test('double-clicking a local location inside a graph stack checks out exactly once', async ({ page }) => {
  await installBackend(page);
  const releaseStack = page.locator('.commit-ref-stack', { has: page.locator('.reference-stack-trigger', { hasText: 'release' }) });
  await releaseStack.locator('.reference-stack-trigger').click();
  await releaseStack.getByRole('menuitem', { name: 'Local branch release' }).dblclick();
  await expect.poll(() => page.evaluate(() => window.__branchCalls))
    .toEqual([{ command: 'checkout_branch', name: 'release' }]);
});

test('requires a remote selection before checking out a group with multiple remote locations', async ({ page }) => {
  await installBackend(page);
  const stack = page.locator('.commit-ref-stack', { has: page.locator('.reference-stack-trigger', { hasText: 'main' }) });
  await stack.locator('.reference-stack-trigger').dblclick();
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([]);
  await expect(stack).toHaveClass(/pointer-expanded/);
  await expect(stack.getByText('Double-click a remote', { exact: true })).toBeVisible();
  await expect(stack.getByRole('menuitem', { name: 'Remote branch origin/main' })).toBeVisible();
  await expect(stack.getByRole('menuitem', { name: 'Remote branch upstream/main' })).toBeVisible();

  await stack.locator('.grouped-reference-label', { hasText: 'main' }).dblclick();
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([]);
  await expect(stack).toHaveClass(/pointer-expanded/);
  await stack.getByRole('menuitem', { name: 'Remote branch upstream/main' }).dblclick();
  await expect.poll(() => page.evaluate(() => window.__branchCalls))
    .toEqual([{ command: 'sync_checkout_remote_branch', name: 'upstream/main' }]);
  await expect.poll(() => page.evaluate(() => window.ng.getComponent(document.querySelector('gk-app')).git.error()))
    .toBeNull();
});

for (const activation of ['dblclick', 'keyboard'] as const) {
  test(`updates an existing branch from a remote hidden in a mixed graph chip using ${activation}`, async ({ page }) => {
    await page.evaluate(() => {
      const git = window.ng.getComponent(document.querySelector('gk-app')).git;
      const repository = git.repository();
      const main = repository.branches.find(branch => !branch.remote && branch.name === 'main')!;
      const remote = repository.branches.find(branch => branch.remote && branch.name === 'origin/main')!;
      const oid = remote.oid;
      git.repositories.update(repositories => repositories.map(candidate => candidate.id !== repository.id ? candidate : {
        ...candidate,
        headOid: oid,
        status: { ...candidate.status, branch: 'dev' },
        branches: [
          ...candidate.branches.map(branch => branch.name === 'main' && !branch.remote ? { ...branch, current: false } : branch),
          { ...main, name: 'dev', fullName: 'refs/heads/dev', oid, current: true, upstream: null, upstreamTarget: null },
        ],
        commits: candidate.commits.map(commit => commit.oid !== oid ? commit : {
          ...commit, decorations: ['HEAD -> dev', 'origin/main', 'tag: mixed-chip'],
        }),
      }));
    });
    await installBackend(page);
    const stack = page.locator('.commit-ref-stack', { has: page.locator('.reference-stack-trigger', { hasText: 'dev' }) });
    await stack.locator('.reference-stack-trigger').click();
    const remote = stack.getByRole('menuitem', { name: 'Remote branch origin/main' });
    if (activation === 'keyboard') {
      await remote.focus();
      await remote.press('Enter');
    } else {
      await remote.dblclick();
    }
    await expect.poll(() => page.evaluate(() => window.__branchCalls))
      .toEqual([{ command: 'sync_checkout_remote_branch', name: 'origin/main' }]);
    await expect.poll(() => page.evaluate(() => window.ng.getComponent(document.querySelector('gk-app')).git.repository().status.branch))
      .toBe('main');
  });
}

for (const [outcome, message] of [
  ['upToDate', 'already up to date'],
  ['ahead', 'local commits are ahead'],
  ['diverged', 'histories diverged. Review and choose merge or rebase.'],
] as const) {
  test(`reports ${outcome} after remote checkout`, async ({ page }) => {
    await installBackend(page, { remoteOutcome: outcome });
    await page.locator('#reference-section-local').getByLabel('Remote branch origin/main', { exact: true })
      .click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Fetch and check out local branch' }).click();
    await expect.poll(() => page.evaluate(() => window.ng.getComponent(document.querySelector('gk-app')).git.activity()))
      .toContain(message);
  });
}

test('checks out an unambiguous remote graph reference as a local tracking branch', async ({ page }) => {
  await prepareRemoteDocsStack(page, false);
  await installBackend(page);
  await page.locator('.commit-ref-stack', { has: page.locator('.reference-stack-trigger', { hasText: 'docs' }) })
    .locator('.reference-stack-trigger').dblclick();
  await expect.poll(() => page.evaluate(() => window.__branchCalls))
    .toEqual([{ command: 'sync_checkout_remote_branch', name: 'origin/docs' }]);
  await expect.poll(() => page.evaluate(() => {
    const repository = window.ng.getComponent(document.querySelector('gk-app')).git.repository();
    const local = repository.branches.find((branch) => !branch.remote && branch.name === 'docs');
    const remote = repository.branches.find((branch) => branch.remote && branch.name === 'origin/docs');
    return [repository.status.branch, local?.current, local?.upstream, repository.headOid === remote?.oid];
  })).toEqual(['docs', true, 'origin/docs', true]);
});

test('creates a tracking branch for the explicitly selected remote location', async ({ page }) => {
  await prepareRemoteDocsStack(page, true);
  await installBackend(page);
  const stack = page.locator('.commit-ref-stack', { has: page.locator('.reference-stack-trigger', { hasText: 'docs' }) });
  await stack.locator('.reference-stack-trigger').dblclick();
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([]);
  await stack.getByRole('menuitem', { name: 'Remote branch upstream/docs' }).dblclick();
  await expect.poll(() => page.evaluate(() => window.__branchCalls))
    .toEqual([{ command: 'sync_checkout_remote_branch', name: 'upstream/docs' }]);
  await expect.poll(() => page.evaluate(() => {
    const repository = window.ng.getComponent(document.querySelector('gk-app')).git.repository();
    const local = repository.branches.find((branch) => !branch.remote && branch.name === 'docs');
    const remote = repository.branches.find((branch) => branch.remote && branch.name === 'upstream/docs');
    return [repository.status.branch, local?.current, local?.upstream, repository.headOid === remote?.oid];
  })).toEqual(['docs', true, 'upstream/docs', true]);
});

test('fetches and updates an existing local branch from the selected remote', async ({ page }) => {
  await page.evaluate(() => {
    const git = window.ng.getComponent(document.querySelector('gk-app')).git;
    const repository = git.repository();
    const oid = repository.branches.find((branch) => branch.remote && branch.name === 'origin/main')!.oid;
    git.repositories.update((repositories) => repositories.map((candidate) => candidate.id !== repository.id ? candidate : {
      ...candidate,
      commits: candidate.commits.map((commit) => commit.oid !== oid ? commit : {
        ...commit, decorations: ['origin/main', 'tag: remote-tip'],
      }),
    }));
  });
  await installBackend(page);
  await page.locator('.commit-ref-stack', { has: page.locator('.reference-stack-trigger', { hasText: 'main' }) })
    .locator('.reference-stack-trigger').dblclick();
  await expect.poll(() => page.evaluate(() => window.__branchCalls))
    .toEqual([{ command: 'sync_checkout_remote_branch', name: 'origin/main' }]);
  await expect.poll(() => page.evaluate(() => window.ng.getComponent(document.querySelector('gk-app')).git.error()))
    .toBeNull();
  await expect.poll(() => page.evaluate(() => {
    const repository = window.ng.getComponent(document.querySelector('gk-app')).git.repository();
    return [repository.status.branch, repository.headOid === repository.branches.find(branch => branch.name === 'origin/main')?.oid];
  })).toEqual(['main', true]);
});

test('an exact branch is reachable beyond the row cap and partial Enter does not guess a checkout', async ({ page }) => {
  await page.evaluate(() => {
    const { git } = window.ng.getComponent(document.querySelector('gk-app'));
    const source = git.repository();
    const base = source.branches.find(branch => branch.current)!;
    const decoys = Array.from({ length: 90 }, (_, i): Branch => ({
      ...base, current: false, name: `a${i}/release-candidate`, fullName: `refs/heads/a${i}/release-candidate`,
      upstream: null, upstreamTarget: null, tracking: null,
    }));
    git.repositories.update(items => items.map(repo => repo.id === source.id
      ? { ...repo, branches: [...repo.branches, ...decoys, { ...decoys[0], name: 'release-candidate', fullName: 'refs/heads/release-candidate' }] }
      : repo));
  });
  await installBackend(page);
  const opener = page.getByRole('button', { name: /Switch branch, current/ });
  await opener.click();
  const picker = page.getByRole('dialog', { name: 'Switch branch', exact: true });
  const search = picker.getByRole('searchbox');
  await search.fill('release-cand');
  await expect(picker.locator('#branch-picker-result-count')).toHaveText('80 of 91 branch choices shown');
  await expect(picker.getByText('Several branches match.', { exact: false })).toBeVisible();
  await search.press('Enter');
  await expect(search).toBeFocused();
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([]);
  await search.fill('release-candidate');
  await expect(picker.locator('#branch-picker-result-count')).toHaveText('1 of 1 branch choices shown');
  await expect(picker.getByRole('button', { name: /^release-candidate Local branch/ })).toBeVisible();
  await search.press('Enter');
  await expect(opener).toHaveAccessibleName(/^Switch branch, current release-candidate,/);
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([{ command: 'checkout_branch', name: 'release-candidate' }]);
});

for (const input of ['upstream/docs', 'refs/remotes/upstream/docs']) {
  test(`picker displays and dispatches the explicitly selected remote for ${input}`, async ({ page }) => {
    await installBackend(page);
    await page.getByRole('button', { name: /Switch branch, current/ }).click();
    const picker = page.getByRole('dialog', { name: 'Switch branch', exact: true });
    const search = picker.getByRole('searchbox');
    await search.fill(input);
    await expect(picker.getByRole('button', { name: /Remote branch docs, fetch and check out local branch from upstream\/docs/ })).toBeVisible();
    await expect(picker.getByText('Track origin/docs', { exact: false })).toHaveCount(0);
    await search.press('Enter');
    await expect(picker).toHaveCount(0);
    expect(await page.evaluate(() => window.__branchCalls)).toEqual([{ command: 'sync_checkout_remote_branch', name: 'upstream/docs' }]);
  });
}

test('an unavailable qualified branch neither switches nor prefills a new branch name', async ({ page }) => {
  await installBackend(page);
  await page.getByRole('button', { name: /Switch branch, current/ }).click();
  const picker = page.getByRole('dialog', { name: 'Switch branch', exact: true });
  const search = picker.getByRole('searchbox');
  await search.fill('refs/heads/not-available');
  await expect(picker.getByText('No branches found')).toBeVisible();
  await search.press('Enter');
  await expect(search).toBeFocused();
  await expect(page.getByRole('form', { name: 'Create branch' })).toHaveCount(0);
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([]);
});

test('the compact branch switcher accepts qualified refs and shows the real target', async ({ page }) => {
  await page.setViewportSize({ width: 550, height: 720 });
  await installBackend(page);
  await page.getByRole('button', { name: 'More repository actions' }).click();
  await page.getByRole('menuitem', { name: /Switch branch/ }).click();
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  const search = palette.getByRole('combobox', { name: 'Search branches' });
  await search.fill('refs/heads/main');
  await expect(palette.getByRole('option')).toHaveCount(1);
  await expect(palette.getByRole('option', { name: /^main/ })).toBeDisabled();
  await search.press('Enter');
  await expect(palette).toBeVisible();
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([]);
  await search.fill('refs/remotes/upstream/docs');
  const result = palette.getByRole('option', { name: /docs.*Track upstream\/docs/ });
  await expect(result).toBeVisible();
  await search.press('Enter');
  await expect(palette).toHaveCount(0);
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([{ command: 'sync_checkout_remote_branch', name: 'upstream/docs' }]);
});

test('a branch row cannot switch the new repository before the old picker is removed', async ({ page }) => {
  await installBackend(page);
  const opener = page.getByRole('button', { name: /Switch branch, current/ });
  await opener.click();
  const picker = page.getByRole('dialog', { name: 'Switch branch', exact: true });
  await picker.getByRole('searchbox').fill('refs/heads/release');
  const row = picker.getByRole('button', { name: /^release Local branch/ });
  await row.evaluate(button => {
    const { git } = window.ng.getComponent(document.querySelector('gk-app'));
    const next = { ...git.repository(), id: 'other-branch-picker-visit', path: '/owned/other-picker-visit' };
    git.repositories.update(repos => [...repos, next]);
    git.activeRepositoryId.set(next.id);
    (button as HTMLButtonElement).click();
  });
  await expect(picker).toHaveCount(0);
  await expect(opener).toHaveAttribute('aria-expanded', 'false');
  expect(await page.evaluate(() => window.__branchCalls)).toEqual([]);
});
