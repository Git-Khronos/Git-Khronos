import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#unstaged-files-list')).toBeVisible();
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    const repository = git.repository();
    const state: any = { app, git, repository, authoritative: repository, calls: [] };
    (window as any).__contextBranchScope = state;
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
    (window as any).__TAURI_INTERNALS__ = { invoke: (command: string, args: any) => {
      state.calls.push({ command, args });
      if (command === 'inspect_commit') return Promise.resolve({
        oid: args.oid, message: 'Shared tip', files: [], filesTruncated: false,
        signature: { status: 'unsigned', signer: null, key: null, fingerprint: null, trust: null },
      });
      if (command === 'create_branch_at' && state.hold) return new Promise(resolve => { state.finish = () => resolve(repository); });
      if (command === 'integrate_branch' && state.prepareMerge) {
        state.authoritative = {
          ...state.authoritative, status: { ...state.authoritative.status, operations: [{ kind: 'merge' }], staged: 1, conflicted: 0 },
        };
      }
      if (command === 'refresh_repository_status') return Promise.resolve(state.authoritative.status);
      return Promise.resolve(state.authoritative);
    } };
    state.replace = () => {
      app.openBranchMenu(new MouseEvent('contextmenu', { clientX: 600, clientY: 250 }), 'owned-replacement', repository.headOid);
      app.openContextBranchCreator(new Event('click'));
      app.contextBranchName.set('owned-newer-branch');
    };
    state.change = (kind: string) => {
      if (kind === 'repository') {
        const other = { ...repository, id: 'context-branch-B', path: '/owned/context-branch-B' };
        git.repositories.update((items: any[]) => [...items, other]); git.activeRepositoryId.set(other.id);
      } else git.repositories.update((items: any[]) => items.map(item => item.id === repository.id
        ? { ...item, path: '/owned/context-branch-replacement' } : item));
    };
  });
});

async function open(page: Page) {
  await page.getByRole('button', { name: 'Local branch feature/partial-staging', exact: true }).first().click({ button: 'right' });
  await page.locator('[data-create-context-branch]').click();
  const form = page.getByRole('form', { name: 'Create branch here' });
  await expect(form).toBeVisible();
  await form.getByRole('textbox').fill('owned-created-branch');
  return form;
}

async function openIntegrationMenu(page: Page) {
  await page.getByRole('button', { name: 'Local branch feature/partial-staging', exact: true }).first().click({ button: 'right' });
  const action = page.getByRole('menuitem', { name: 'Merge feature/partial-staging into main', exact: true });
  await expect(action).toBeEnabled();
  return action;
}

async function openLocalFastForward(page: Page) {
  await page.getByRole('button', { name: 'Local branch release', exact: true }).click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Actions for branch release', exact: true });
  await expect(menu.getByRole('menuitem', { name: 'Fast-forward main to release', exact: true })).toBeEnabled();
  const action = menu.getByRole('menuitem', { name: 'Fast-forward release to main', exact: true });
  await expect(action).toBeEnabled();
  return action;
}

function branchWrites(page: Page) {
  return page.evaluate(() => (window as any).__contextBranchScope.calls.filter((call: any) =>
    ['fast_forward_local_branch', 'integrate_branch', 'checkout_branch', 'checkout_commit', 'reset_to_commit',
      'execute_prepared_reset', 'push_repository', 'force_push_repository', 'publish_branch'].includes(call.command)));
}

// Keep topic second so using the stack's primary branch would target the wrong ref.
async function sharedTip(page: Page, surface: 'graph' | 'inspector', atHead: boolean) {
  const refs = await page.evaluate(atHead => {
    const state = (window as any).__contextBranchScope;
    const repo = state.repository;
    const oid = atHead ? repo.headOid : repo.branches.find((row: any) => row.name === 'release').oid;
    const topic = { name: 'topic', fullName: 'refs/heads/topic', oid, current: false, remote: false,
      upstream: null, upstreamTarget: null, tracking: null };
    state.authoritative = {
      ...repo, branches: [...repo.branches, topic,
        { ...topic, name: 'origin/topic', fullName: 'refs/remotes/origin/topic', remote: true }],
      commits: repo.commits.map((row: any) => row.oid !== oid ? row : {
        ...row, decorations: [...row.decorations, 'heads/topic', 'remotes/origin/topic'],
      }),
    };
    state.git.repositories.update((items: any[]) => items.map(item => item.id === repo.id ? state.authoritative : item));
    return { oid, head: repo.headOid, repoId: repo.id, pushUrl: repo.remotes.find((remote: any) => remote.name === 'origin').pushUrl };
  }, atHead);
  const row = page.locator(`.commit-row[data-commit-oid="${refs.oid}"]`);
  if (surface === 'inspector') await row.click();
  const stack = surface === 'graph' ? row.locator('.commit-ref-stack') : page.locator('.commit-detail-ref-stack');
  await stack.locator('.reference-stack-trigger').click();
  const group = stack.locator('.grouped-reference-row').filter({ has: page.getByText('topic', { exact: true }) });
  await expect(group.getByRole('menuitem', { name: 'Local branch topic' })).toBeVisible();
  return { ...refs, group, trigger: stack.locator('.reference-stack-trigger') };
}

for (const surface of ['graph', 'inspector'] as const) {
  test(`expanded ${surface} branch name on HEAD pushes the clicked branch, not the current one`, async ({ page }) => {
    const { group, repoId, oid, pushUrl } = await sharedTip(page, surface, true);
    await group.locator('.grouped-reference-label').click({ button: 'right' });
    const menu = page.getByRole('menu', { name: 'Actions for branch topic', exact: true });
    await expect(menu.getByRole('menuitem', { name: 'Fast-forward topic to main', exact: true })).toBeDisabled();
    await menu.getByRole('menuitem', { name: /^Push to origin\/topic/ }).click();
    await expect.poll(() => branchWrites(page)).toEqual([{ command: 'publish_branch', args: expect.objectContaining({
      repoId, remote: 'origin', branch: 'topic', expectedBranchOid: oid, expectedPushUrl: pushUrl,
    }) }]);
  });

  test(`expanded ${surface} branch name away from HEAD fast-forwards only the clicked branch`, async ({ page }) => {
    const { group, repoId, oid, head } = await sharedTip(page, surface, false);
    await group.locator('.grouped-reference-label').click({ button: 'right' });
    const menu = page.getByRole('menu', { name: 'Actions for branch topic', exact: true });
    await menu.getByRole('menuitem', { name: 'Fast-forward topic to main', exact: true }).click();
    await expect.poll(() => branchWrites(page)).toEqual([{ command: 'fast_forward_local_branch', args: {
      repoId, branch: 'topic', expectedBranchOid: oid, currentBranch: 'main', expectedHeadOid: head,
    } }]);
  });

  test(`expanded ${surface} remote icon still targets its remote when a local shares the name`, async ({ page }) => {
    const { group } = await sharedTip(page, surface, true);
    await group.getByRole('menuitem', { name: 'Remote branch origin/topic' }).click({ button: 'right' });
    const menu = page.locator('.context-menu[role="menu"]').filter({ hasText: 'origin/topic' });
    await expect(menu.getByRole('menuitem', { name: 'Copy remote branch name' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /^Push to |^Fast-forward / })).toHaveCount(0);
    expect(await branchWrites(page)).toEqual([]);
  });

  test(`expanded ${surface} branch name returns focus to its stack trigger on Escape`, async ({ page }) => {
    const { group, trigger } = await sharedTip(page, surface, true);
    await group.locator('.grouped-reference-label').click({ button: 'right' });
    const menu = page.getByRole('menu', { name: 'Actions for branch topic', exact: true });
    await expect(menu.getByRole('menuitem', { name: 'Checkout branch', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(await branchWrites(page)).toEqual([]);
  });
}

test('local fast-forward moves the selected branch to the checked-out tip without switching or publishing', async ({ page }) => {
  const action = await openLocalFastForward(page);
  const expected = await page.evaluate(() => {
    const { repository } = (window as any).__contextBranchScope;
    const release = repository.branches.find((branch: any) => branch.fullName === 'refs/heads/release');
    return { repoId: repository.id, branch: 'release', expectedBranchOid: release.oid,
      currentBranch: 'main', expectedHeadOid: repository.headOid };
  });
  expect(expected.expectedBranchOid).not.toBe(expected.expectedHeadOid);
  await action.click();
  await expect.poll(() => branchWrites(page)).toEqual([{ command: 'fast_forward_local_branch', args: expected }]);
  await expect(action).toHaveCount(0);
  await expect(page.locator('[aria-modal=true]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Local branch main, current/ })).toBeVisible();
});

for (const change of ['selected tip', 'HEAD', 'same-OID checkout', 'linked worktree', 'repository path']) {
  test(`local fast-forward refuses an outgoing action after a changed ${change}`, async ({ page }) => {
    const action = await openLocalFastForward(page);
    await action.evaluate((button, change) => {
      const { git, repository } = (window as any).__contextBranchScope;
      git.repositories.update((items: any[]) => items.map(item => {
        if (item.id !== repository.id) return item;
        if (change === 'repository path') return { ...item, path: '/owned/changed-path' };
        if (change === 'linked worktree') {
          const release = item.branches.find((branch: any) => branch.name === 'release');
          return { ...item, worktrees: item.worktrees.map((worktree: any) =>
            worktree.current ? worktree : { ...worktree, branch: 'release', oid: release.oid }) };
        }
        if (change === 'same-OID checkout') {
          const current = item.branches.find((branch: any) => branch.current);
          return { ...item, status: { ...item.status, branch: 'other' },
            branches: [...item.branches.map((branch: any) => branch.current ? { ...branch, current: false } : branch),
              { ...current, name: 'other', fullName: 'refs/heads/other' }],
            worktrees: item.worktrees.map((worktree: any) => worktree.current ? { ...worktree, branch: 'other' } : worktree),
          };
        }
        const oid = 'b'.repeat(40);
        const target = change === 'HEAD' ? 'main' : 'release';
        return { ...item, headOid: change === 'HEAD' ? oid : item.headOid,
          branches: item.branches.map((branch: any) => branch.name === target ? { ...branch, oid } : branch) };
      }));
      (button as HTMLButtonElement).click();
    }, change);
    await expect(action).toHaveCount(0);
    expect(await branchWrites(page)).toEqual([]);
  });
}

test('local fast-forward is disabled for an equal tip or a branch used by another worktree', async ({ page }) => {
  await page.evaluate(() => {
    const { git, repository } = (window as any).__contextBranchScope;
    git.repositories.update((items: any[]) => items.map(item => item.id !== repository.id ? item : {
      ...item, branches: item.branches.map((branch: any) => branch.name === 'release' ? { ...branch, oid: item.headOid } : branch),
    }));
  });
  for (const name of ['release', 'feature/partial-staging']) {
    await page.getByRole('button', { name: 'Local branch ' + name, exact: true }).click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Fast-forward ' + name + ' to main', exact: true })).toBeDisabled();
    await page.keyboard.press('Escape');
  }
  expect(await branchWrites(page)).toEqual([]);
});

for (const side of ['source', 'head', 'checkout']) {
  test(`context menu integration refuses a changed ${side} before dispatch`, async ({ page }) => {
    const action = await openIntegrationMenu(page);
    await action.evaluate((button, side) => {
      const s = (window as any).__contextBranchScope;
      s.git.repositories.update((items: any[]) => items.map(item => {
        if (item.id !== s.repository.id) return item;
        if (side === 'head') return { ...item, headOid: 'c'.repeat(40) };
        if (side === 'checkout') return { ...item, status: { ...item.status, branch: 'release' } };
        return { ...item, branches: item.branches.map((branch: any) =>
          branch.name === 'feature/partial-staging' ? { ...branch, oid: 'b'.repeat(40) } : branch) };
      }));
      (button as HTMLButtonElement).click();
    }, side);
    expect(await page.evaluate(() => (window as any).__contextBranchScope.calls.filter((call: any) => call.command === 'integrate_branch'))).toEqual([]);
    await expect.poll(() => page.evaluate(() => (window as any).__contextBranchScope.git.error())).toContain('Open the branch menu again');
  });
}

test('a changed checkout path retires the old branch menu without dispatching into the new visit', async ({ page }) => {
  const action = await openIntegrationMenu(page);
  const error = await action.evaluate(button => {
    const s = (window as any).__contextBranchScope;
    s.git.repositories.update((items: any[]) => items.map(item =>
      item.id === s.repository.id ? { ...item, path: '/owned/changed-path' } : item));
    (button as HTMLButtonElement).click();
    return s.git.error();
  });
  // Unlike a moved ref in the same visit, a path change retires the
  // whole menu. It must not report an error into the replacement visit.
  expect(error).toBeNull();
  await expect(action).toHaveCount(0);
  await expect(page.locator('.status-repository-path')).toHaveText('/owned/changed-path');
  await expect(await openIntegrationMenu(page)).toBeEnabled();
  expect(await page.evaluate(() => (window as any).__contextBranchScope.calls.filter((call: any) =>
    call.command === 'integrate_branch'))).toEqual([]);
});

test('context menu integration sends the exact source and receiving checkout to native', async ({ page }) => {
  const action = await openIntegrationMenu(page);
  const expected = await page.evaluate(() => {
    const s = (window as any).__contextBranchScope;
    const target = s.repository.branches.find((b: any) => b.name === 'main');
    const source = s.repository.branches.find((b: any) => b.name === 'feature/partial-staging');
    return { repoId: s.repository.id, name: source.name, strategy: 'merge', review: {
      sourceBranch: source.name, sourceOid: source.oid, receivingBranch: target.name, receivingOid: target.oid,
    } };
  });
  await action.click();
  await expect.poll(() => page.evaluate(() => (window as any).__contextBranchScope.calls.filter((call: any) => call.command === 'integrate_branch')))
    .toMatchObject([{ args: expected }]);
});

test('context Merge reports a prepared merge instead of claiming completion', async ({ page }) => {
  const action = await openIntegrationMenu(page);
  await page.evaluate(() => {
    const state = (window as any).__contextBranchScope;
    state.prepareMerge = true;
  });
  await action.click();
  await expect(page.locator('.activity-status')).toContainText('Merge prepared, not committed');
});

async function openRebaseReview(page: Page) {
  await openIntegrationMenu(page);
  await page.getByRole('menuitem', { name: 'Rebase main onto feature/partial-staging…', exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: 'feature/partial-staging' });
  await expect(dialog).toContainText('rebasing main onto feature/partial-staging');
  return dialog;
}

for (const side of ['source', 'checkout']) {
  test(`context rebase review refuses a changed ${side} before dispatch`, async ({ page }) => {
    const dialog = await openRebaseReview(page);
    await page.evaluate(async side => {
      const s = (window as any).__contextBranchScope;
      const current = s.git.repository();
      // The native fixture must agree with the simulated external move:
      // a background status poll can legitimately run before the final click.
      s.authoritative = side === 'checkout' ? { ...current, status: { ...current.status, branch: 'release' } }
          : { ...current, branches: current.branches.map((branch: any) =>
            branch.name === 'feature/partial-staging' ? { ...branch, oid: 'd'.repeat(40) } : branch) };
      s.git.repositories.update((items: any[]) => items.map(item =>
        item.id === current.id ? s.authoritative : item));
      await s.git.refreshStatusInBackground(current.id, true);
    }, side);
    await expect(dialog).toContainText('rebasing main onto feature/partial-staging');
    await expect.poll(() => page.evaluate(side => {
      const current = (window as any).__contextBranchScope.git.repository();
      return side === 'checkout' ? current.status.branch
        : current.branches.find((branch: any) => branch.name === 'feature/partial-staging').oid;
    }, side)).toBe(side === 'checkout' ? 'release' : 'd'.repeat(40));
    await dialog.getByRole('button', { name: 'Rebase', exact: true }).click();
    expect(await page.evaluate(() => (window as any).__contextBranchScope.calls.filter((call: any) => call.command === 'integrate_branch'))).toEqual([]);
    await expect.poll(() => page.evaluate(() => (window as any).__contextBranchScope.git.error())).toContain('Open the branch menu again');
  });
}

test('context rebase review sends its exact two tips to native', async ({ page }) => {
  const dialog = await openRebaseReview(page);
  const expected = await page.evaluate(() => {
    const s = (window as any).__contextBranchScope;
    return {
      strategy: 'rebase', name: 'feature/partial-staging', repoId: s.repository.id,
      review: { sourceBranch: 'feature/partial-staging', receivingBranch: 'main', receivingOid: s.repository.headOid,
        sourceOid: s.repository.branches.find((branch: any) => branch.name === 'feature/partial-staging').oid },
    };
  });
  await dialog.getByRole('button', { name: 'Rebase', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__contextBranchScope.calls.filter((call: any) => call.command === 'integrate_branch')))
    .toMatchObject([{ args: expected }]);
});

for (const change of ['repository', 'path']) {
  test(`context branch creation rejects a pre-effect ${change} change`, async ({ page }) => {
    await open(page);
    await page.evaluate(change => {
      const submit = document.querySelector<HTMLButtonElement>('.context-create-branch-form button[type=submit]')!;
      (window as any).__contextBranchScope.change(change); submit.click();
    }, change);
    expect(await page.evaluate(() => (window as any).__contextBranchScope.calls.filter((call: any) => call.command === 'create_branch_at'))).toEqual([]);
  });
}

for (const action of ['confirm', 'cancel', 'field']) {
  test(`outgoing context branch ${action} cannot consume a replacement creator`, async ({ page }) => {
    const form = await open(page);
    await page.evaluate(action => {
      const old = document.querySelector<HTMLFormElement>('.context-create-branch-form')!;
      const state = (window as any).__contextBranchScope;
      state.replace();
      if (action === 'field') {
        const input = old.querySelector<HTMLInputElement>('input')!;
        input.value = 'obsolete-field'; input.dispatchEvent(new Event('input', { bubbles: true }));
      } else old.querySelector<HTMLButtonElement>(action === 'confirm' ? '[type=submit]' : '[aria-label="Cancel branch creation"]')!.click();
    }, action);
    expect(await page.evaluate(() => (window as any).__contextBranchScope.calls.filter((call: any) => call.command === 'create_branch_at'))).toEqual([]);
    await expect(form).toBeVisible();
    await expect(form.getByRole('textbox')).toHaveValue('owned-newer-branch');
  });
}

for (const [kind, flags] of Object.entries({ control: { ctrlKey: true }, repeat: { repeat: true }, composing: { isComposing: true } })) {
  test(`context creator cancels ${kind} Enter default submission`, async ({ page }) => {
    const form = await open(page);
    expect(await form.getByRole('textbox').evaluate((input, flags) => {
      const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true, ...flags });
      input.dispatchEvent(event); return event.defaultPrevented;
    }, flags)).toBe(true);
    await expect(form).toBeVisible();
    expect(await page.evaluate(() => (window as any).__contextBranchScope.calls.filter((call: any) => call.command === 'create_branch_at'))).toEqual([]);
  });
}

test('context branch creator retains one explicit valid dispatch at its selected tip', async ({ page }) => {
  const form = await open(page);
  const expected = await page.evaluate(() => {
    const state = (window as any).__contextBranchScope;
    return { repoId: state.repository.id, oid: state.app.contextMenu().oid, name: 'owned-created-branch' };
  });
  await form.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(form).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__contextBranchScope.calls.filter((call: any) => call.command === 'create_branch_at')))
    .toMatchObject([{ args: expected }]);
});

for (const action of ['confirm', 'cancel', 'field']) {
  test(`same-menu reopened creator rejects its outgoing ${action}`, async ({ page }) => {
    const form = await open(page);
    await page.evaluate(action => {
      const old = document.querySelector<HTMLFormElement>('.context-create-branch-form')!;
      const s = (window as any).__contextBranchScope;
      s.app.closeContextBranchCreator();
      s.app.openContextBranchCreator(new Event('click'));
      s.app.contextBranchName.set('owned-reopened-branch');
      if (action === 'field') {
        const field = old.querySelector<HTMLInputElement>('input')!;
        field.value = 'obsolete-field'; field.dispatchEvent(new Event('input', { bubbles: true }));
      } else old.querySelector<HTMLButtonElement>(action === 'confirm' ? '[type=submit]' : '[aria-label="Cancel branch creation"]')!.click();
    }, action);
    await expect(form.getByRole('textbox')).toHaveValue('owned-reopened-branch');
    expect(await page.evaluate(() => (window as any).__contextBranchScope.calls.filter((call: any) => call.command === 'create_branch_at'))).toEqual([]);
  });
}

test('held context creation cannot rewrite frozen options or consume a reopened creator', async ({ page }) => {
  const form = await open(page);
  await page.evaluate(() => { (window as any).__contextBranchScope.hold = true; });
  await form.getByRole('button', { name: 'Create', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__contextBranchScope.finish)).toBe('function');
  await expect(form.getByRole('textbox')).toBeDisabled();
  await form.getByRole('textbox').evaluate(input => {
    (input as HTMLInputElement).value = 'obsolete-pending-field';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(await page.evaluate(() => (window as any).__contextBranchScope.app.contextBranchName())).toBe('owned-created-branch');
  await page.evaluate(() => {
    const s = (window as any).__contextBranchScope;
    s.app.closeContextBranchCreator(); s.app.openContextBranchCreator(new Event('click'));
    s.app.contextBranchName.set('owned-after-pending'); s.finish();
  });
  await expect.poll(() => page.evaluate(() => (window as any).__contextBranchScope.git.busy())).toBe(false);
  await expect(form.getByRole('textbox')).toHaveValue('owned-after-pending');
  await expect(form.getByRole('textbox')).toBeEnabled();
  expect(await page.evaluate(() => (window as any).__contextBranchScope.calls.filter((call: any) => call.command === 'create_branch_at'))).toHaveLength(1);
});

test('plain Enter creates once and modifier palette shortcuts stay local', async ({ page }) => {
  const form = await open(page);
  await form.getByRole('textbox').press('Control+p');
  await expect(page.locator('gk-command-palette')).toHaveCount(0);
  await expect(form).toContainText(await page.evaluate(() => (window as any).__contextBranchScope.repository.path));
  await form.getByRole('textbox').press('Enter');
  await expect(form).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__contextBranchScope.calls.filter((call: any) => call.command === 'create_branch_at'))).toHaveLength(1);
});
