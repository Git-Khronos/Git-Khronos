import { expect, test, type Page } from '@playwright/test';

type Review = 'publish' | 'force' | 'lfs' | 'retention';
const reviews: Review[] = ['publish', 'force', 'lfs', 'retention'];
const writes = ['publish_branch', 'push_repository', 'force_push_repository', 'checkout_branch', 'lfs_prune_objects', 'lfs_prune'];

async function open(page: Page, review: Review) {
  await page.evaluate(review => (window as any).__openRemoteReview(review), review);
  const modal = page.locator('[aria-modal=true]').last();
  await expect(modal).toBeVisible();
  if (review === 'lfs' || review === 'retention') {
    await expect(modal.getByRole('list', { name: 'Reviewed unreferenced LFS objects' })).toBeVisible();
    if (review === 'retention') await modal.locator('summary').click();
  }
  return modal;
}

function selector(review: Review) {
  return review === 'retention' ? '[aria-modal=true] .lfs-retention-prune button' : '[aria-modal=true] .confirm-action';
}

async function calls(page: Page) {
  return page.evaluate(writes => (window as any).__remoteReviewCalls.filter((entry: any) => writes.includes(entry.command)), writes);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#unstaged-files-list')).toBeVisible();
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'remote review boundary test' }));
    git.repositories.update((items: any[]) => items.map(item => ({ ...item,
      lfs: { available: true, enabled: true, version: 'git-lfs/3.7.1', trackedFiles: 2 } })));
    (window as any).__remoteReviewCalls = [];
    (window as any).__previewReplies = [];
    (window as any).__destinationReplies = [];
    (window as any).__preview = (letter = 'a') => ({ objects: [{ oid: letter.repeat(64), size: 2048 }],
      totalSize: 2048, remaining: 0, referenced: 1, recent: 0 });
    (window as any).__sourceId = git.repository().id;
    (window as any).__TAURI_INTERNALS__ = { invoke: (command: string, args: any) => {
      (window as any).__remoteReviewCalls.push({ command, args });
      if (command === 'review_push_destination') {
        if ((window as any).__holdDestinations) return new Promise((resolve, reject) => {
          (window as any).__destinationReplies.push({
            resolve: () => resolve({ state: 'd'.repeat(64), destinations: ['Owned destination fixture'] }),
            reject: () => reject({ kind: 'pushDestinationUnavailable', message: 'Owned destination inspection refusal' }),
          });
        });
        return Promise.resolve({ state: 'd'.repeat(64), destinations: ['Owned destination fixture'] });
      }
      if (command === 'lfs_prune_preview') {
        if ((window as any).__holdPreviews) return new Promise((resolve, reject) => {
          (window as any).__previewReplies.push({ resolve: (letter: string) => resolve((window as any).__preview(letter)),
            reject: () => reject({ kind: 'unsafeLfsPrune', message: 'Owned obsolete preview refusal' }) });
        });
        return Promise.resolve((window as any).__preview());
      }
      return Promise.resolve(git.repositories().find((item: any) => item.id === args?.repoId) ?? null);
    } };
    (window as any).__openRemoteReview = (review: Review) => {
      if (review === 'publish') {
        const repository = git.repository();
        git.repositories.update((items: any[]) => items.map(item => item.id === repository.id ? { ...item,
          branches: item.branches.map((branch: any) => branch.current ? { ...branch, upstream: null, upstreamTarget: null } : branch) } : item));
        app.pushCurrentBranch();
      } else if (review === 'force') app.requestForcePush();
      else app.requestLfsPrune();
    };
    (window as any).__changeRemoteScope = (kind: string) => {
      const repository = git.repository();
      if (kind === 'revisit') {
        const other = { ...repository, id: 'owned-remote-revisit', path: '/owned/remote-revisit' };
        git.repositories.update((items: any[]) => [...items, other]);
        git.activateRepository(other.id);
        git.activateRepository(repository.id);
        return;
      }
      if (kind === 'repository') {
        const other = { ...repository, id: 'owned-remote-review-B', path: '/owned/remote-review-B' };
        git.repositories.update((items: any[]) => [...items, other]);
        git.activeRepositoryId.set(other.id);
      } else git.repositories.update((items: any[]) => items.map(item => item.id === repository.id
        ? { ...item, path: '/owned/replaced-source-path' } : item));
    };
  });
});

async function branchPush(page: Page, branch = 'release', remote = 'origin') {
  await page.getByRole('button', { name: 'Local branch ' + branch, exact: true }).click({ button: 'right' });
  const action = page.getByRole('menuitem', { name: 'Push to ' + remote + '/' + branch });
  await expect(action).toBeEnabled();
  return action;
}

for (const [branch, remote, hint] of [
  ['release', 'origin', ''],
  ['release', 'upstream', 'Change upstream from origin/release'],
  ['feature/partial-staging', 'origin', 'Set upstream'],
]) {
  test(`push branch sends ${branch} directly to ${remote} without checking it out`, async ({ page }) => {
    const expected = await page.evaluate(({ branch, remote }) => {
      const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
      const repository = git.repository();
      const expectedPushUrl = 'https://example.test/owned-push.git';
      git.repositories.update((items: any[]) => items.map(item => item.id !== repository.id ? item : {
        ...item, remotes: item.remotes.map((destination: any) => destination.name === remote
          ? { ...destination, pushUrl: expectedPushUrl } : destination),
      }));
      return { repoId: repository.id, branch, remote, expectedPushUrl,
        expectedBranchOid: repository.branches.find((item: any) => item.fullName === 'refs/heads/' + branch).oid };
    }, { branch, remote });
    await branchPush(page, branch, remote);
    await page.keyboard.press('Escape');
    expect(await calls(page)).toEqual([]);

    const action = await branchPush(page, branch, remote);
    await expect(action).toHaveAccessibleName('Push to ' + remote + '/' + branch + (hint ? ' ' + hint : ''));
    if (hint) await expect(action).toContainText(hint);
    else await expect(action).not.toContainText(/(set|change) upstream/i);
    await action.click();
    await expect.poll(() => calls(page)).toEqual([{ command: 'publish_branch', args: expect.objectContaining(expected) }]);
    await expect(page.getByRole('dialog', { name: 'Publish ' + branch })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Local branch main, current/ })).toBeVisible();
  });
}

for (const moved of ['tip', 'push URL']) {
  test(`push branch refuses a changed ${moved} before the menu redraws`, async ({ page }) => {
    const action = await branchPush(page);
    await action.evaluate((button, moved) => {
      const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
      const id = git.repository().id;
      git.repositories.update((items: any[]) => items.map(item => {
        if (item.id !== id) return item;
        if (moved === 'tip') return { ...item, branches: item.branches.map((branch: any) =>
          branch.fullName === 'refs/heads/release' ? { ...branch, oid: 'a'.repeat(40) } : branch) };
        return { ...item, remotes: item.remotes.map((remote: any) =>
          remote.name === 'origin' ? { ...remote, pushUrl: 'https://example.test/replaced.git' } : remote) };
      }));
      (button as HTMLButtonElement).click();
    }, moved);
    await expect(action).not.toBeVisible();
    expect(await calls(page)).toEqual([]);
  });
}

for (const review of reviews) {
  for (const change of ['repository', 'path']) {
    test(`${review} refuses an outgoing confirmation after a ${change} switch`, async ({ page }) => {
      const modal = await open(page, review);
      // A deferred review shell can be visible before its action is wired.
      // Capture an actionable control so the stale click exercises the guard.
      await expect(page.locator(selector(review))).toBeEnabled();
      await page.evaluate(({ change, control }) => {
        const button = document.querySelector<HTMLButtonElement>(control)!;
        (window as any).__changeRemoteScope(change);
        button.click();
      }, { change, control: selector(review) });
      expect(await calls(page)).toEqual([]);
      await expect(modal).not.toBeVisible();
    });
  }

  test(`${review} valid confirmation keeps its reviewed repository`, async ({ page }) => {
    await open(page, review);
    const force = review === 'force' ? await page.evaluate(() => {
      const review = (window as any).ng.getComponent(document.querySelector('gk-app')).pendingForcePush();
      return { remote: review.remote, branch: review.remoteBranch,
        expectedRemoteOid: review.expectedRemoteOid, expectedHeadOid: review.expectedHeadOid, expectedDestinationState: 'd'.repeat(64) };
    }) : null;
    await page.locator(selector(review)).click();
    const actual = await calls(page);
    expect(actual).toHaveLength(1);
    expect(actual[0].args.repoId).toBe(await page.evaluate(() => (window as any).__sourceId));
    if (review === 'force') expect(actual[0].args).toMatchObject(force!);
    if (review === 'lfs') expect(actual[0].args.preview.objects[0].oid).toBe('a'.repeat(64));
  });

  for (const action of ['confirm', 'cancel']) {
    test(`${review} obsolete ${action} cannot consume a replacement`, async ({ page }) => {
      const modal = await open(page, review);
      const outgoing = action === 'confirm' ? page.locator(selector(review))
        : modal.locator('footer').getByRole('button', { name: 'Cancel', exact: true });
      // Resolve the real control, not the deferred loading shell, before
      // replacing the review and activating the older control in one turn.
      await expect(outgoing).toBeEnabled();
      await outgoing.evaluate((button: HTMLButtonElement, review) => {
        (window as any).__openRemoteReview(review);
        button.click();
      }, review);
      expect(await calls(page)).toEqual([]);
      await expect(page.locator('[aria-modal=true]')).toBeVisible();
    });
  }
}

test('publish from a previous checkout visit cannot dispatch', async ({ page }) => {
  const modal = await open(page, 'publish');
  const confirm = modal.getByRole('button', { name: 'Publish Branch', exact: true });
  await expect(confirm).toBeEnabled();
  await confirm.evaluate(button => {
    (window as any).__changeRemoteScope('revisit');
    (button as HTMLButtonElement).click();
  });
  await expect(modal).toBeHidden();
  expect(await calls(page)).toEqual([]);
});

test('an obsolete publish selector cannot change a replacement draft', async ({ page }) => {
  await open(page, 'publish');
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const outgoing = document.querySelector<HTMLSelectElement>('[name=publishRemote]')!;
    (window as any).__openRemoteReview('publish');
    app.publishRemote.set('replacement-choice');
    outgoing.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(await page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).publishRemote())).toBe('replacement-choice');
});

for (const review of ['lfs', 'retention'] as const) {
  test(`${review} refuses an outgoing confirmation after a synchronous checkout revisit`, async ({ page }) => {
    const modal = await open(page, review);
    const confirm = page.locator(selector(review));
    await expect(confirm).toBeEnabled();
    await confirm.evaluate(button => {
      (window as any).__changeRemoteScope('revisit');
      (button as HTMLButtonElement).click();
    });
    await expect(modal).toBeHidden();
    expect(await calls(page)).toEqual([]);
  });
}

for (const outcome of ['success', 'failure']) {
  test(`an old LFS preview ${outcome} cannot overwrite or close a newer review`, async ({ page }) => {
    await page.evaluate(() => (window as any).__holdPreviews = true);
    await page.evaluate(() => (window as any).__openRemoteReview('lfs'));
    await expect.poll(() => page.evaluate(() => (window as any).__previewReplies.length)).toBe(1);
    await page.evaluate(() => (window as any).__openRemoteReview('lfs'));
    await expect.poll(() => page.evaluate(() => (window as any).__previewReplies.length)).toBe(2);
    await page.evaluate(() => (window as any).__previewReplies[1].resolve('b'));
    await expect(page.locator('.lfs-prune-list')).toContainText('bbbbbbbbbbbb');
    await page.evaluate(outcome => outcome === 'success' ? (window as any).__previewReplies[0].resolve('a')
      : (window as any).__previewReplies[0].reject(), outcome);
    await expect.poll(() => page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).git.busy())).toBe(false);
    await expect(page.locator('.lfs-prune-list')).toContainText('bbbbbbbbbbbb');
    expect(await calls(page)).toEqual([]);
  });
}

test('an old preview finally block cannot end a newer LFS loading state', async ({ page }) => {
  await page.evaluate(() => (window as any).__holdPreviews = true);
  await page.evaluate(() => (window as any).__openRemoteReview('lfs'));
  await page.evaluate(() => (window as any).__openRemoteReview('lfs'));
  await expect.poll(() => page.evaluate(() => (window as any).__previewReplies.length)).toBe(2);
  await page.evaluate(() => (window as any).__previewReplies[0].resolve('a'));
  await expect.poll(() => page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).lfsPruneReviewing())).toBe(true);
  expect(await page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).lfsPrunePreview())).toBeNull();
  await page.evaluate(() => (window as any).__previewReplies[1].resolve('b'));
  await expect(page.locator('.lfs-prune-list')).toContainText('bbbbbbbbbbbb');
});

test('LFS preview arrival does not steal focus from the advanced section', async ({ page }) => {
  await page.evaluate(() => (window as any).__holdPreviews = true);
  await page.evaluate(() => (window as any).__openRemoteReview('lfs'));
  const summary = page.locator('gk-lfs-prune-dialog summary');
  await summary.click();
  await expect(summary).toBeFocused();
  await page.evaluate(() => (window as any).__previewReplies[0].resolve('a'));
  await expect(page.locator('.lfs-prune-list')).toBeVisible();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(summary).toBeFocused();
});

for (const change of ['repository', 'replacement']) {
  test(`an outgoing Add Remote action cannot consume a ${change} publish review`, async ({ page }) => {
    await page.evaluate(() => {
      const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
      git.repositories.update((items: any[]) => items.map(item => ({ ...item, remotes: [] })));
    });
    const modal = await open(page, 'publish');
    await expect(modal.getByRole('button', { name: 'Add Remote', exact: true })).toBeVisible();
    await page.evaluate(change => {
      const outgoing = document.querySelector<HTMLButtonElement>('.publish-empty button')!;
      if (change === 'repository') (window as any).__changeRemoteScope(change);
      else (window as any).__openRemoteReview('publish');
      outgoing.click();
    }, change);
    await expect(page.getByRole('dialog', { name: 'Add Remote', exact: true })).toHaveCount(0);
    if (change === 'replacement') await expect(page.getByRole('dialog', { name: /Publish / })).toBeVisible();
    expect(await calls(page)).toEqual([]);
  });
}

test('a valid Add Remote handoff retains its publish source checkout', async ({ page }) => {
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.repositories.update((items: any[]) => items.map(item => ({ ...item, remotes: [] })));
  });
  const modal = await open(page, 'publish');
  await modal.getByRole('button', { name: 'Add Remote', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Add Remote', exact: true });
  await expect(editor).toBeVisible();
  const owner = await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    return app.remoteEditorOwner();
  });
  expect(owner.repositoryId).toBe(await page.evaluate(() => (window as any).__sourceId));
  await expect(editor).toContainText(owner.repositoryPath);
  expect(await calls(page)).toEqual([]);
});


test('force refuses an outgoing confirmation after a synchronous checkout revisit', async ({ page }) => {
  const modal = await open(page, 'force');
  const confirm = modal.getByRole('button', { name: 'Force Push with Lease', exact: true });
  await expect(confirm).toBeEnabled();
  await confirm.evaluate(button => {
    (window as any).__changeRemoteScope('revisit');
    (button as HTMLButtonElement).click();
  });
  await expect(modal).toBeHidden();
  expect(await calls(page)).toEqual([]);
});

for (const retirement of ['cancel', 'repository', 'path', 'revisit']) {
  test(`a late force destination review cannot reopen its ${retirement} source`, async ({ page }) => {
    await page.evaluate(() => (window as any).__holdDestinations = true);
    const modal = await open(page, 'force');
    await expect(modal.getByRole('status')).toHaveText('Reviewing configured push destinations…');
    await expect(modal.getByRole('button', { name: 'Force Push with Lease', exact: true })).toBeDisabled();
    await expect.poll(() => page.evaluate(() => (window as any).__destinationReplies.length)).toBe(1);
    if (retirement === 'cancel') await modal.getByRole('button', { name: 'Cancel', exact: true }).click();
    else await page.evaluate(retirement => (window as any).__changeRemoteScope(retirement), retirement);
    await expect(modal).not.toBeVisible();
    await page.evaluate(() => (window as any).__destinationReplies[0].resolve());
    await expect.poll(() => page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).git.busy())).toBe(false);
    await expect(modal).not.toBeVisible();
    expect(await page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).forcePushDestination())).toBeNull();
    expect(await calls(page)).toEqual([]);
  });
}

test('a failed force destination inspection preserves the error and dispatches no push', async ({ page }) => {
  await page.evaluate(() => (window as any).__holdDestinations = true);
  const modal = await open(page, 'force');
  await expect(modal.getByRole('button', { name: 'Force Push with Lease', exact: true })).toBeDisabled();
  await expect.poll(() => page.evaluate(() => (window as any).__destinationReplies.length)).toBe(1);
  await page.evaluate(() => (window as any).__destinationReplies[0].reject());
  await expect(modal).not.toBeVisible();
  await expect(page.locator('gk-error-toast')).toContainText('Owned destination inspection refusal');
  expect(await calls(page)).toEqual([]);
});


test('the reviewed push destination list participates in the confirmation keyboard cycle', async ({ page }) => {
  const modal = await open(page, 'force');
  const list = modal.getByRole('list', { name: 'Configured push destinations' });
  await expect(list).toContainText('Owned destination fixture');
  const cancel = modal.getByRole('button', { name: 'Cancel', exact: true });
  await cancel.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(list).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(modal.getByRole('button', { name: 'Force Push with Lease', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(list).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(modal).not.toBeVisible();
  expect(await calls(page)).toEqual([]);
});
