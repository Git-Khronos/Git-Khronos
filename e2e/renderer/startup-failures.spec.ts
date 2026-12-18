import { expect, test, type Page } from '@playwright/test';
import { lazyChunkForExport, requestIsChunk } from './lazy-chunk-routing';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.commit-row').first()).toBeVisible();
});

test.afterEach(async ({ page }) => {
  // A visible row does not imply that other deferred chunk reads have finished.
  await page.unrouteAll({ behavior: 'wait' });
});

test('reports native startup failures without presenting sample data', { tag: '@daily-driver-smoke' }, async ({ page }) => {
  const result = await page.evaluate(async () => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    git.repositories.set([]);
    git.activeRepositoryId.set(null);
    git.systemInfo.set(null);
    git.error.set(null);
    (globalThis as any).isTauri = true;
    (window as any).__TAURI_INTERNALS__ = {
      invoke: async () => {
        throw new Error('Native bridge unavailable');
      },
    };

    await git.initialize();
    return {
      error: git.error(),
      repositoryCount: git.repositories().length,
      browserPreview: git.browserPreview(),
    };
  });

  expect(result).toEqual({
    error: 'Native bridge unavailable',
    repositoryCount: 0,
    browserPreview: false,
  });

  const toast = page.locator('.error-toast');
  await expect(toast).toBeVisible();
  await toast.getByRole('button', { name: 'Dismiss error' }).focus();
  await page.keyboard.press('Escape');
  await expect(toast).toBeHidden();
});

test('preserves saved repository paths and reports when none can be restored', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    const savedWorkspace = {
      id: 'default',
      name: 'Default',
      repositoryPaths: ['/repos/missing-project'],
      activeRepositoryPath: '/repos/missing-project',
    };
    localStorage.setItem('git-khronos.workspaces.v1', JSON.stringify([savedWorkspace]));
    git.workspaces.set([savedWorkspace]);
    git.activeWorkspaceId.set('default');
    git.repositories.set([]);
    git.activeRepositoryId.set(null);
    git.systemInfo.set(null);
    git.error.set(null);
    (globalThis as any).isTauri = true;
    (window as any).__TAURI_INTERNALS__ = {
      invoke: async (command: string) => {
        if (command === 'system_info') {
          return {
            appVersion: '0.1.0',
            gitVersion: '2.50.0',
            gitSupported: true,
            minimumGitVersion: '2.39.0',
          };
        }
        if (command === 'open_repository') throw new Error('Folder is unavailable');
        throw new Error(`Unexpected command: ${command}`);
      },
    };

    await git.initialize();
    return {
      restorePaths: [...git.savedRepositoryRestorePaths()],
      storedPaths: JSON.parse(localStorage.getItem('git-khronos.workspaces.v1')!)[0].repositoryPaths,
      repositoryCount: git.repositories().length,
    };
  });

  expect(result.restorePaths).toEqual([['/repos/missing-project', 'failed']]);
  expect(result.storedPaths).toEqual(['/repos/missing-project']);
  expect(result.repositoryCount).toBe(0);
});

type StartupLfsOutcome = 'available' | 'missing' | 'failed';

async function holdSavedRepositoryStartup(
  page: Page, holdStatus = false, earlyStatus = false, lfsOutcome?: StartupLfsOutcome, fallbackPath?: string,
  visitRace = false, holdZoom = false,
) {
  await page.goto('/');
  await expect(page.locator('.commit-row').first()).toBeVisible();
  const snapshot = await page.evaluate(() => ({
    ...(window as any).ng.getComponent(document.querySelector('gk-app')).git.repository(),
    id: 'saved-startup',
    path: '/owned/startup-project',
    name: 'startup-project',
  }));
  await page.addInitScript(({ repository, holdStatus, earlyStatus, lfsOutcome, fallbackPath, visitRace, holdZoom }) => {
    const scope = window as any;
    const fixture: any = { mounts: 0, calls: [] };
    scope.__savedStartup = fixture;
    const workspace = { id: 'default', name: 'Default',
      repositoryPaths: fallbackPath ? [fallbackPath, repository.path] : [repository.path],
      activeRepositoryPath: repository.path };
    localStorage.setItem('git-khronos.workspaces.v1', JSON.stringify(visitRace
      ? [workspace, { id: 'away', name: 'Away', repositoryPaths: [], activeRepositoryPath: null }]
      : [workspace]));
    if (visitRace) {
      localStorage.setItem('git-khronos.active-workspace.v1', workspace.id);
      fixture.ownedOpenCount = 0;
      fixture.laterReads = [];
      const status = (path: string) => ({
        ...repository.status, staged: 0, unstaged: 0, untracked: 1, conflicted: 0, filesUnscanned: false,
        entryCount: 1, entriesTruncated: false,
        entries: [{ path, indexStatus: '?', worktreeStatus: '?', conflicted: false }],
      });
      fixture.retiredStatus = status('retired.txt');
      fixture.current = { ...repository, status: status('current.txt') };
      fixture.moveCheckout = (checkout: 'branch' | 'head') => {
        if (checkout === 'branch') {
          fixture.current.status = { ...fixture.current.status, branch: 'current-branch' };
        } else {
          const headOid = '8'.repeat(40);
          fixture.current = { ...fixture.current, headOid,
            commits: fixture.current.commits.map((item: any, i: number) => i ? item : { ...item, oid: headOid }) };
        }
      };
    }
    localStorage.setItem('git-khronos.recent-repositories.v1', JSON.stringify([repository.path]));
    new MutationObserver(records => {
      fixture.mounts += records.flatMap(record => [...record.addedNodes]).filter(node =>
        node instanceof Element && (node.matches('gk-welcome-launcher') || node.querySelector('gk-welcome-launcher')),
      ).length;
    }).observe(document, { subtree: true, childList: true });
    scope.isTauri = true;
    if (holdZoom) localStorage.setItem('git-khronos.ui.zoom-multiplier', '125');
    scope.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback: () => 1,
      unregisterCallback: () => undefined,
      invoke(command: string, args: any) {
        fixture.calls.push({ command, args });
        if (holdZoom && command === 'plugin:webview|set_webview_zoom') {
          return new Promise(resolve => { fixture.releaseZoom = () => resolve(null); });
        }
        if (command === 'system_info') return new Promise(resolve => {
          fixture.start = () => resolve({ appVersion: 'owned native startup', gitVersion: '2.53.0', gitSupported: true,
            minimumGitVersion: '2.39.0', experimentalEarlyStatus: earlyStatus });
        });
        if (command === 'plugin:event|listen') return Promise.resolve(1);
        if (command === 'incoming_repository_links') return Promise.resolve({ requests: [], overflowed: false });
        if (command === 'repository_link_read_policies') return Promise.resolve({});
        if (command === 'open_repository' && visitRace && ++fixture.ownedOpenCount > 1) {
          return Promise.resolve({ ...fixture.current, status: { ...fixture.current.status, filesUnscanned: true,
            entries: [], entryCount: 0, untracked: 0 } });
        }
        if (command === 'open_repository') return new Promise((resolve, reject) => {
          fixture.success = () => {
            const target = args.path === repository.path
              ? repository : { ...repository, path: args.path, name: args.path.split('/').at(-1) };
            const opened = holdStatus || lfsOutcome
              ? { ...target, status: { ...target.status, filesUnscanned: true } } : target;
            resolve(lfsOutcome ? { ...opened, lfs: { ...opened.lfs, enabled: true, available: false, version: null,
              trackedFiles: null, pointerFiles: null,
              ...(args.deferLfsAvailability === true ? { availabilityUnchecked: true } : {}),
            } } : opened);
          };
          fixture.failure = () => reject(new Error('Owned repository unavailable'));
        });
        if (command === 'refresh_repository' && lfsOutcome) {
          return new Promise((resolve, reject) => {
            fixture.lfsMetadataReady = () => {
              if (lfsOutcome === 'failed') {
                reject(new Error('Owned metadata refresh failed'));
                return;
              }
              const available = lfsOutcome === 'available';
              resolve({ ...repository, lfs: { ...repository.lfs, enabled: true, available,
                version: available ? 'git-lfs/3.7.1' : null,
                trackedFiles: available ? 1 : null, pointerFiles: available ? 1 : null,
              } });
            };
          });
        }
        if (command === 'lfs_tracking_rules' && lfsOutcome) return Promise.resolve({
          patterns: [{ pattern: '*.psd', source: '.gitattributes', lockable: false, tracked: true }],
          state: 'owned-lfs-rules', rootAttributes: '*.psd filter=lfs diff=lfs merge=lfs -text\n',
        });
        if (command === 'refresh_repository' && args.includeInitialFileStatus === true && visitRace) {
          return new Promise(resolve => fixture.laterReads.push(() => resolve(fixture.current)));
        }
        if (command === 'refresh_repository' && holdStatus && args.includeInitialFileStatus === true) {
          return new Promise(resolve => { fixture.statusReady = () => resolve(repository); });
        }
        if (command === 'refresh_repository_status' && args.startupCheckout) {
          return new Promise((resolve, reject) => {
            fixture.earlyStatusReady = () => resolve(visitRace ? fixture.retiredStatus : repository.status);
            fixture.earlyStatusError = () => reject({ kind: 'gitFailure', message: 'Owned retired status error' });
          });
        }
        if (command === 'refresh_repository' && args.startupCheckout) {
          return new Promise(resolve => { fixture.metadataReady = () =>
            resolve({ ...repository, status: { ...repository.status, entries: [], entryCount: 0, filesUnscanned: true } });
          });
        }
        if (command === 'refresh_repository' || command === 'refresh_repository_metadata') return Promise.resolve(repository);
        if (command === 'refresh_repository_status') return Promise.resolve(repository.status);
        return Promise.resolve(null);
      },
    };
  }, { repository: snapshot, holdStatus, earlyStatus, lfsOutcome, fallbackPath, visitRace, holdZoom });
  // WebKit can wait for the intentionally held workspace chunk before load.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.start)).toBe('function');
}

test('restores a saved repository without mounting the welcome launcher', { tag: '@daily-driver-smoke' }, async ({ page }) => {
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      const status = document.querySelector('.startup-frame [role=status]');
      if (!status || document.querySelector('gk-app')) return;
      const frame = status.closest('.startup-frame')!;
      const changes: string[] = [];
      Object.assign(window, { initialStatus: status, initialMessage: status.textContent, frameChanges: changes });
      observer.disconnect();
      // Text updates are expected. Catch even briefly mounted controls and
      // replaced elements that a final visibility assertion would miss.
      new MutationObserver(records => {
        for (const record of records) {
          for (const node of [...record.addedNodes, ...record.removedNodes]) {
            if (node instanceof Element) changes.push(node.tagName);
          }
        }
      }).observe(frame, { childList: true, subtree: true });
    });
    observer.observe(document, { childList: true, subtree: true });
  });
  await holdSavedRepositoryStartup(page);
  const startup = page.locator('.startup-frame');
  await expect(startup.getByRole('status')).toHaveText('Opening startup-project…');
  await expect(startup.getByRole('main')).toHaveAttribute('aria-busy', 'true');
  expect(await startup.getByRole('main').evaluate(main => ({
    top: main.getBoundingClientRect().top,
    leftPane: getComputedStyle(main, '::before').content,
    rightPane: getComputedStyle(main, '::after').content,
  }))).toEqual({ top: 0, leftPane: 'none', rightPane: 'none' });
  await expect(startup.locator('h1, img, button, .startup-mark')).toHaveCount(0);
  expect(await startup.getByRole('status').evaluate(element => ({
    message: (window as any).initialMessage,
    persisted: element === (window as any).initialStatus,
    insideBusyRegion: !!element.closest('[aria-busy=true]'),
  }))).toEqual({ message: 'Loading your workspace…', persisted: true, insideBusyRegion: false });
  await expect(startup).toBeVisible();
  await expect(page.locator('gk-welcome-launcher')).toHaveCount(0);
  await page.evaluate(() => (window as any).__savedStartup.start());
  await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.success)).toBe('function');
  await expect(startup).toBeVisible();
  expect(await page.evaluate(() => (window as any).frameChanges)).toEqual([]);
  await expect(page.locator('.repository-restore-banner')).toHaveCount(0);
  const phases = () => page.evaluate(() => performance.getEntriesByType('mark')
    .filter(entry => entry.name.startsWith('gk:startup:') && !entry.name.startsWith('gk:startup:graph-module-'))
    .map(entry => entry.name.slice('gk:startup:'.length)));
  expect(await phases()).toEqual([
    'workspace-import-start', 'workspace-import-ready', 'workspace-created',
    'system-info-ready', 'incoming-links-ready', 'repository-open-start',
  ]);
  await page.evaluate(() => (window as any).__savedStartup.success());
  await expect(page.locator('.commit-row').first()).toBeVisible();
  await expect(startup).toHaveCount(0);
  await expect(page.locator('#saved-repository-restore-warning')).toBeEmpty();
  expect((await phases()).slice(-3)).toEqual(['repository-open-start', 'repository-open-ready', 'repository-active']);
  expect(await page.evaluate(() => (window as any).__savedStartup.mounts)).toBe(0);
});

test('names the saved checkout and announces a fallback without moving focus', async ({ page }) => {
  const fallbackPath = '/owned/fallback-checkout';
  await holdSavedRepositoryStartup(page, false, false, undefined, fallbackPath);
  const status = page.locator('.startup-frame').getByRole('status');
  await expect(status).toHaveText('Opening startup-project…');
  await expect(page.locator('.startup-frame button')).toHaveCount(0);
  const focus = await page.evaluateHandle(() => document.activeElement);
  await page.evaluate(() => (window as any).__savedStartup.start());
  const attempts = () => page.evaluate(() => (window as any).__savedStartup.calls
    .filter((call: { command: string }) => call.command === 'open_repository')
    .map((call: { args: { path: string } }) => call.args.path));
  await expect.poll(attempts).toEqual(['/owned/startup-project']);
  await page.evaluate(() => (window as any).__savedStartup.failure());
  await expect.poll(attempts).toEqual(['/owned/startup-project', fallbackPath]);
  await expect(status).toHaveText('Opening fallback-checkout…');
  expect(await page.evaluate(before => document.activeElement === before, focus)).toBe(true);
  await expect(page.locator('.startup-frame button, gk-welcome-launcher')).toHaveCount(0);
  await page.evaluate(() => (window as any).__savedStartup.success());
  await expect(page.locator('.commit-row').first()).toBeVisible();
  await expect(status).toHaveCount(0);
});

test('measures startup status dispatch separately from its reply', async ({ page }) => {
  await holdSavedRepositoryStartup(page, true);
  await page.evaluate(() => (window as any).__savedStartup.start());
  await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.success)).toBe('function');
  await page.evaluate(() => (window as any).__savedStartup.success());
  await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.statusReady)).toBe('function');
  const phases = () => page.evaluate(() => performance.getEntriesByType('mark')
    .filter(entry => entry.name.startsWith('gk:startup:status-'))
    .map(entry => entry.name.slice('gk:startup:status-'.length)));
  const dispatched = ['timer-scheduled', 'timer-fired', 'refresh-begin', 'ipc-dispatch'];
  await expect(page.locator('.commit-row[data-commit-oid]').first()).toBeVisible();
  await expect(page.locator('.wip-nav small')).toHaveText('Loading changes…');
  await expect(page.locator('#unstaged-files-list .file-row, #staged-files-list .file-row')).toHaveCount(0);
  expect(await phases()).toEqual(dispatched);
  await page.evaluate(() => (window as any).__savedStartup.statusReady());
  await expect.poll(phases).toEqual([
    ...dispatched, 'ipc-ready', 'snapshot-published', 'file-window-start',
    'file-window-ready', 'file-row-after-render', 'file-row-next-frame',
  ]);
});

for (const select of [false, true]) {
  test(`delayed restored status respects graph ${select ? 'selection' : 'focus without selection'}`, async ({ page }) => {
    await holdSavedRepositoryStartup(page, true);
    await page.evaluate(() => (window as any).__savedStartup.start());
    await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.success)).toBe('function');
    await page.evaluate(() => (window as any).__savedStartup.success());
    await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.statusReady)).toBe('function');
    const row = page.locator('.commit-row[data-commit-oid]').first();
    await row.focus();
    await expect(row).toBeFocused();
    if (select) {
      await row.press('Enter');
      await expect(row).toHaveClass(/selected/);
    } else {
      await row.blur();
    }
    await page.evaluate(() => (window as any).__savedStartup.statusReady());
    await expect(page.locator('.wip-nav small')).not.toHaveText('Loading changes…');
    const files = page.locator('#unstaged-files-list .file-row, #staged-files-list .file-row');
    if (select) {
      await expect(row).toHaveClass(/selected/);
      await expect(files).toHaveCount(0);
      await page.locator('.wip-nav').click();
    }
    await expect(page.locator('.wip-nav')).toHaveClass(/selected/);
    await expect(files.first()).toBeVisible();
  });
}

for (const outcome of ['available', 'missing', 'failed'] as const) {
  test(`saved startup distinguishes unchecked Git LFS from ${outcome === 'failed' ? 'a failed check' : outcome}`, async ({ page }) => {
    await page.setViewportSize({ width: 1800, height: 900 });
    await holdSavedRepositoryStartup(page, false, false, outcome);
    await page.evaluate(() => (window as any).__savedStartup.start());
    await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.success)).toBe('function');
    expect(await page.evaluate(() => (window as any).__savedStartup.calls.find((entry: { command: string }) =>
      entry.command === 'open_repository')?.args)).toMatchObject({
      path: '/owned/startup-project', deferLfsAvailability: true,
    });
    await page.evaluate(() => (window as any).__savedStartup.success());
    await expect(page.locator('.commit-row[data-commit-oid]').first()).toBeVisible();
    const pull = page.getByRole('button', { name: 'Pull Git LFS objects', exact: true });
    await expect(pull).toHaveAccessibleDescription('Checking Git LFS availability…');
    await expect(pull).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Git LFS options', exact: true })).toBeEnabled();
    await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.lfsMetadataReady)).toBe('function');
    await page.evaluate(() => (window as any).__savedStartup.lfsMetadataReady());
    if (outcome === 'available') {
      await expect(pull).toHaveAccessibleDescription('1 LFS file not materialized');
      await expect(pull).toBeEnabled();
    } else {
      await expect(pull).toHaveAccessibleDescription(outcome === 'missing'
        ? 'Git LFS is not installed or unavailable' : 'Git LFS availability could not be checked.');
      await expect(pull).toBeDisabled();
    }
    if (outcome === 'failed') {
      await page.getByRole('button', { name: 'Preferences', exact: true }).click();
      const preferences = page.getByRole('dialog', { name: 'Preferences' });
      await preferences.getByRole('tab', { name: /^Git/ }).click();
      await expect(preferences.getByText('Git LFS availability could not be checked.', { exact: true })).toBeVisible();
      await preferences.getByRole('button', { name: 'Manage tracking patterns…', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'LFS tracking patterns' })).toContainText('*.psd');
    }
  });
}

for (const revisit of [false, true]) {
  test(`experimental first status ${revisit ? 'cannot publish on a later visit' : 'does not wait for history or scan again during metadata hydration'}`, async ({ page }) => {
    await holdSavedRepositoryStartup(page, true, true);
    await page.evaluate(() => (window as any).__savedStartup.start());
    await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.success)).toBe('function');
    await page.evaluate(() => {
      const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
      // Incidental focus events are independent of the two owned startup reads.
      git.refreshStatusInBackground = async () => false;
      git.historyLoading.set(true);
      (window as any).__savedStartup.success();
    });
    await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.earlyStatusReady)).toBe('function');
    const calls = () => page.evaluate(() => (window as any).__savedStartup.calls.filter((call: any) => call.command.startsWith('refresh_repository')));
    const rows = page.locator('#staged-files-list .file-row, #unstaged-files-list .file-row');
    await expect(rows).toHaveCount(0);
    expect(await calls()).toEqual([{
      command: 'refresh_repository_status', args: {
        repoId: 'saved-startup', startupCheckout: { headOid: expect.any(String), branch: expect.any(String) },
      },
    }]);
    if (revisit) {
      await page.evaluate(() => {
        const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
        const repository = git.repository();
        const other = { ...repository, id: 'other-startup', path: '/owned/other-startup' };
        git.repositories.update((items: any[]) => [...items, other]);
        git.activateRepository(other.id);
        git.activateRepository(repository.id);
        git.historyLoading.set(false);
        (window as any).__savedStartup.earlyStatusReady();
      });
      await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.statusReady)).toBe('function');
      await expect(rows).toHaveCount(0);
      expect((await calls()).filter((call: any) => call.args.includeInitialFileStatus)).toHaveLength(1);
      await page.evaluate(() => (window as any).__savedStartup.statusReady());
      await expect(rows.first()).toBeVisible();
    } else {
      await page.evaluate(() => (window as any).__savedStartup.earlyStatusReady());
      await expect(rows.first()).toBeVisible();
      expect(await calls()).toHaveLength(1);
      await page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).git.historyLoading.set(false));
      await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.metadataReady)).toBe('function');
      await page.evaluate(() => (window as any).__savedStartup.metadataReady());
      await expect.poll(() => page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).git.repositoryMetadataState())).toBe('ready');
      await expect(rows.first()).toBeVisible();
      const reads = await calls();
      expect(reads).toEqual([reads[0], { command: 'refresh_repository', args: reads[0].args }]);
    }
  });
}

for (const visit of ['workspace', 'reopen'] as const) {
  for (const checkout of ['same', 'branch', 'head'] as const) {
    for (const outcome of ['success', 'error'] as const) {
      test(`first-status visit matrix: drops retired ${outcome} after ${visit} with ${checkout} checkout`, async ({ page }) => {
        await holdSavedRepositoryStartup(page, true, true, undefined, undefined, true);
        await page.evaluate(() => (window as any).__savedStartup.start());
        await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.success)).toBe('function');
        await page.evaluate(() => {
          const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
          git.refreshStatusInBackground = async () => false;
          (window as any).__savedStartup.success();
        });
        await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.earlyStatusReady)).toBe('function');
        const panel = page.getByRole('region', { name: 'Working directory status' });
        await expect(panel.getByRole('status')).toHaveText('Loading working directory changes…');

        await page.evaluate(async ({ visit, checkout }) => {
          const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
          const fixture = (window as any).__savedStartup;
          fixture.original = { id: git.repository().id, scope: git.activeCheckoutScope(), head: git.repository().headOid, branch: git.repository().status.branch };
          if (visit === 'workspace') await git.switchWorkspace('away');
          else git.closeRepository();
          if (checkout !== 'same') fixture.moveCheckout(checkout);
          if (visit === 'workspace') await git.switchWorkspace('default');
          else await git.reopenClosedRepository();
          fixture.returned = { id: git.repository().id, scope: git.activeCheckoutScope(), head: git.repository().headOid, branch: git.repository().status.branch };
        }, { visit, checkout });

        const state = await page.evaluate(() => {
          const { original, returned, calls, current } = (window as any).__savedStartup;
          return { original, returned, targetHead: current.headOid, targetBranch: current.status.branch,
            anchored: calls.filter((entry: any) => entry.command === 'refresh_repository_status' && entry.args.startupCheckout) };
        });
        expect(state.original.id).toBe(state.returned.id);
        expect(state.original.scope).not.toBe(state.returned.scope);
        expect(state.original.head !== state.targetHead).toBe(checkout === 'head');
        expect(state.original.branch !== state.targetBranch).toBe(checkout === 'branch');
        expect(state.anchored).toEqual([{ command: 'refresh_repository_status', args: {
          repoId: state.original.id, startupCheckout: { headOid: state.original.head, branch: state.original.branch },
        } }]);
        await expect(panel.getByRole('status')).toHaveText('Loading working directory changes…');
        await page.evaluate(outcome => {
          const fixture = (window as any).__savedStartup;
          if (outcome === 'success') fixture.earlyStatusReady();
          else fixture.earlyStatusError();
        }, outcome);
        await expect.poll(() => page.evaluate(() => (window as any).__savedStartup.laterReads.length)).toBe(1);
        await expect(panel.getByRole('status')).toHaveText('Loading working directory changes…');
        await expect(panel.getByRole('alert')).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'View changes in retired.txt' })).toHaveCount(0);
        await page.evaluate(() => (window as any).__savedStartup.laterReads.shift()());
        await expect(page.getByRole('button', { name: 'View changes in current.txt' })).toBeVisible();
        await expect(page.locator(`.commit-row[data-commit-oid="${state.targetHead}"]`).first()).toBeVisible();
        await expect(page.getByRole('button', { name: 'View changes in retired.txt' })).toHaveCount(0);
        await expect(panel).toHaveCount(0);
      });
    }
  }
}

test('opens the checkout while zoom is pending but measures the first graph only after zoom', async ({ page }) => {
  await holdSavedRepositoryStartup(page, false, false, undefined, undefined, false, true);
  await page.evaluate(() => (window as any).__savedStartup.start());
  await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.success)).toBe('function');
  await page.evaluate(() => (window as any).__savedStartup.success());
  await expect.poll(() => page.evaluate(() => {
    const fixture = (window as any).__savedStartup;
    return !!fixture.releaseZoom && ['graph-module-ready', 'repository-active'].every(
      name => performance.getEntriesByName('gk:startup:' + name).length > 0);
  })).toBe(true);
  await expect(page.locator('gk-graph-viewport')).toHaveCount(0);
  await page.evaluate(() => {
    const fixture = (window as any).__savedStartup;
    const observer = new MutationObserver(() => {
      if (!document.querySelector('.commit-row[data-commit-oid]')) return;
      observer.disconnect();
      requestAnimationFrame(() => {
        fixture.complete = !!document.querySelector('.wip-row[role="button"]')
          && !document.querySelector('.graph-row-fallback');
      });
    });
    observer.observe(document, { subtree: true, childList: true });
    fixture.releaseZoom();
  });
  await expect(page.locator('.commit-row[data-commit-oid]').first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__savedStartup.complete)).toBe(true);
});

test('prepares the session during workspace loading but waits for its owner to open Git', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let visits = 0;
  await page.route('**/chunk-*.js', async route => {
    const response = await route.fetch();
    const body = await response.text();
    // The first visit is the preview used to seed a saved checkout.
    if (body.includes('AppComponent') && body.includes('restoreCommitDraft') && ++visits === 2) await gate;
    await route.fulfill({ response, body });
  });
  const commands = () => page.evaluate(() => (window as any).__savedStartup.calls.map((call: { command: string }) => call.command));
  try {
    await holdSavedRepositoryStartup(page);
    await page.evaluate(() => (window as any).__savedStartup.start());
    await expect.poll(commands).toContain('incoming_repository_links');
    await expect.poll(commands).toContain('repository_link_read_policies');
    await expect(page.locator('gk-app')).toHaveCount(0);
    expect(await commands()).not.toContain('open_repository');
  } finally {
    release();
  }
  await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.success)).toBe('function');
  await page.evaluate(() => (window as any).__savedStartup.success());
  await expect(page.locator('.commit-row').first()).toBeVisible();
  const calls = await commands();
  for (const command of ['system_info', 'incoming_repository_links', 'repository_link_read_policies', 'open_repository']) {
    expect(calls.filter((name: string) => name === command)).toHaveLength(1);
  }
});

test('loads incoming-link code during system detection without subscribing early', async ({ page }) => {
  let moduleRequested = false;
  await page.route('**/chunk-*.js', async route => {
    const response = await route.fetch();
    const body = await response.text();
    if (body.includes('IncomingLinksController') && body.includes('confirmedDismissals')) moduleRequested = true;
    await route.fulfill({ response, body });
  });
  await holdSavedRepositoryStartup(page);
  await expect.poll(() => moduleRequested).toBe(true);
  const startupCommands = () => page.evaluate(() => (window as any).__savedStartup.calls.map((entry: { command: string }) => entry.command));
  expect(await startupCommands()).not.toContain('incoming_repository_links');
  expect(await page.evaluate(() => (window as any).__savedStartup.calls.some((entry: any) =>
    entry.command === 'plugin:event|listen' && entry.args.event === 'incoming-repository-links-changed'))).toBe(false);
  await page.evaluate(() => (window as any).__savedStartup.start());
  await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.success)).toBe('function');
  expect(await startupCommands()).toContain('incoming_repository_links');
  await page.evaluate(() => (window as any).__savedStartup.success());
  await expect(page.locator('.commit-row').first()).toBeVisible();
});

test('applies saved columns on the first graph frame without waiting for the repository listener', async ({ page }) => {
  await holdSavedRepositoryStartup(page);
  await page.evaluate(() => {
    const { __savedStartup: fixture, __TAURI_INTERNALS__: native } = window as any;
    localStorage.setItem(`git-khronos.graph.${encodeURIComponent('/owned/startup-project')}.column.sha.visible`, 'true');
    const invoke = native.invoke;
    native.invoke = (command: string, args: any) => {
      if (command === 'plugin:event|listen' && args.event === 'repository-changed') {
        return new Promise(resolve => { fixture.releaseListener = () => resolve(1); });
      }
      return invoke(command, args);
    };
    const observer = new MutationObserver(() => {
      if (!document.querySelector('.commit-row[data-commit-oid]')) return;
      observer.disconnect();
      requestAnimationFrame(() => {
        fixture.firstFrameHasSha = !!document.querySelector('.graph-columns [aria-label="Resize SHA column"]');
      });
    });
    observer.observe(document, { childList: true, subtree: true });
    fixture.start();
  });
  await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.success)).toBe('function');
  await page.evaluate(() => (window as any).__savedStartup.success());
  await expect.poll(() => page.evaluate(() => {
    const fixture = (window as any).__savedStartup;
    return typeof fixture.releaseListener === 'function' && fixture.firstFrameHasSha !== undefined;
  })).toBe(true);
  expect(await page.evaluate(() => {
    const fixture = (window as any).__savedStartup;
    fixture.releaseListener();
    return fixture.firstFrameHasSha;
  })).toBe(true);
});

test('requests the graph module during a saved restore without mounting it early', async ({ page }) => {
  let graphChunk: string | null = null;
  let graphRequested = false;
  await page.route('**/chunk-*.js', async route => {
    const response = await route.fetch();
    const body = await response.text();
    graphChunk = lazyChunkForExport(body, 'GraphViewportComponent') ?? graphChunk;
    graphRequested ||= requestIsChunk(route.request().url(), graphChunk);
    await route.fulfill({ response, body });
  });
  await holdSavedRepositoryStartup(page);
  await page.evaluate(() => (window as any).__savedStartup.start());
  await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.success)).toBe('function');
  await expect.poll(() => graphRequested).toBe(true);
  await expect.poll(() => page.evaluate(() => performance.getEntriesByName('gk:startup:graph-module-ready').length)).toBe(1);
  const marks = await page.evaluate(() => performance.getEntriesByType('mark')
    .filter(entry => entry.name.startsWith('gk:startup:graph-module-')).map(entry => entry.name));
  expect(marks).toEqual(['gk:startup:graph-module-start', 'gk:startup:graph-module-ready']);
  await expect(page.locator('gk-graph-viewport')).toHaveCount(0);
  await page.evaluate(() => (window as any).__savedStartup.success());
  await expect(page.locator('gk-graph-viewport .commit-row').first()).toBeVisible();
});

test('shows the welcome launcher after startup cannot restore a saved repository', async ({ page }) => {
  await holdSavedRepositoryStartup(page);
  await page.evaluate(() => (window as any).__savedStartup.start());
  await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.failure)).toBe('function');
  await expect(page.locator('gk-welcome-launcher')).toHaveCount(0);
  await page.evaluate(() => (window as any).__savedStartup.failure());
  await expect(page.locator('gk-welcome-launcher').getByRole('button', { name: /Open repository/ })).toBeVisible();
  const warning = page.locator('#saved-repository-restore-warning');
  await expect(warning).toBeVisible();
  await expect(warning).toHaveAttribute('role', 'status');
  await expect(warning).toContainText('1 saved repository couldn’t open.');
  await expect(page.locator('.repository-restore-banner')).toHaveCount(0);
  await expect(page.locator('.error-toast')).toHaveCount(0);
  const toggle = page.getByRole('button', { name: /^Workspace:/ });
  const review = page.getByRole('menuitem', { name: 'Repository overview', exact: true });
  const overview = page.getByRole('dialog', { name: 'Workspace center', exact: true });
  await expect(toggle).toHaveAccessibleDescription(/1 saved repository couldn’t open/);
  const reviewSaved = page.getByRole('button', { name: 'Review saved repositories' });
  await reviewSaved.press('Enter');
  await expect(overview.getByRole('listitem').filter({ hasText: '/owned/startup-project' })).toContainText('Couldn’t open');
  await page.keyboard.press('Escape');
  await expect(overview).toHaveCount(0);
  await expect(reviewSaved).toBeFocused();
  await toggle.press('Enter');
  await review.press('Enter');
  await expect(overview.getByRole('listitem').filter({ hasText: '/owned/startup-project' })).toContainText('Couldn’t open');
  await page.keyboard.press('Escape');
  await expect(overview).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await toggle.press('Enter');
  await review.press('Enter');
  await overview.getByRole('button', { name: 'Retry opening /owned/startup-project', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__savedStartup.calls.filter((call: any) => call.command === 'open_repository').length)).toBe(2);
  await page.evaluate(() => (window as any).__savedStartup.success());
  await expect(page.locator('.commit-row').first()).toBeVisible();
  await expect(page.locator('#saved-repository-restore-warning')).toBeEmpty();
});

test('a keyboard user can request the launcher before saved restoration completes', async ({ page }) => {
  await holdSavedRepositoryStartup(page);
  await expect(page.locator('.startup-frame [role=status]')).toHaveText('Opening startup-project…');
  await page.keyboard.press('Control+t');
  await expect(page.locator('gk-welcome-launcher').getByRole('button', { name: /Open repository/ })).toBeFocused();
  await page.evaluate(() => (window as any).__savedStartup.start());
  await expect.poll(() => page.evaluate(() => typeof (window as any).__savedStartup.success)).toBe('function');
  await page.evaluate(() => (window as any).__savedStartup.success());
  await expect(page.locator('.commit-row').first()).toBeVisible();
  await expect(page.locator('gk-welcome-launcher')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__savedStartup.calls.filter((call: any) => call.command === 'open_repository').length)).toBe(1);
});

test('keeps a local-open entry point if the welcome code cannot load', async ({ page }) => {
  let welcomeChunk: string | null = null;
  await page.route('**/chunk-*.js', async route => {
    const response = await route.fetch();
    const body = await response.text();
    welcomeChunk = lazyChunkForExport(body, 'WelcomeLauncherComponent') ?? welcomeChunk;
    if (requestIsChunk(route.request().url(), welcomeChunk)) await route.abort();
    else await route.fulfill({ response, body });
  });
  await holdSavedRepositoryStartup(page);
  await expect(page.locator('.startup-frame [role=status]')).toHaveText('Opening startup-project…');
  await page.keyboard.press('Meta+t');
  const fallback = page.getByRole('main', { name: 'Repository launcher unavailable' });
  await expect(fallback.getByRole('alert')).toContainText('The launcher could not load.');
  await expect(fallback.getByRole('button', { name: 'Open repository…' })).toBeEnabled();
  expect(await page.evaluate(() => (window as any).__savedStartup.calls.filter((call: any) => call.command === 'open_repository'))).toEqual([]);
});


test('preserves unavailable paths when another saved repository restores', async ({ page }) => {
  await page.evaluate(async () => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    const snapshot = { ...git.repository(), path: '/repos/available-project' };
    const savedWorkspace = {
      id: 'default', name: 'Default',
      repositoryPaths: ['/repos/missing-project', snapshot.path],
      activeRepositoryPath: '/repos/missing-project',
    };
    const other = { id: 'other', name: 'Other', repositoryPaths: [], activeRepositoryPath: null };
    localStorage.setItem('git-khronos.workspaces.v1', JSON.stringify([savedWorkspace, other]));
    git.workspaces.set([savedWorkspace, other]);
    git.activeWorkspaceId.set('default');
    git.repositories.set([]);
    git.activeRepositoryId.set(null);
    git.error.set(null);
    (globalThis as any).isTauri = true;
    (window as any).__TAURI_INTERNALS__ = {
      invoke: async (command: string, args: { path?: string }) => {
        if (command === 'system_info') return { appVersion: '0.1.0', gitVersion: '2.50.0', gitSupported: true, minimumGitVersion: '2.39.0' };
        if (command === 'open_repository') {
          if (args.path === snapshot.path) return snapshot;
          throw new Error('Folder is unavailable');
        }
        if (command === 'refresh_repository') return snapshot;
        if (command === 'refresh_repository_status') return snapshot.status;
        throw new Error(`Unexpected command: ${command}`);
      },
    };
    await git.initialize();
  });
  await expect(page.locator('#saved-repository-restore-warning')).toContainText('1 saved repository couldn’t open.');
  await expect(page.locator('.repository-restore-banner')).toHaveCount(0);
  const state = await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    return {
      restoredPaths: git.repositories().map((repo: { path: string }) => repo.path),
      savedPaths: JSON.parse(localStorage.getItem('git-khronos.workspaces.v1')!)[0].repositoryPaths,
    };
  });
  expect(state.restoredPaths).toEqual(['/repos/available-project']);
  expect(state.savedPaths).toEqual(['/repos/missing-project', '/repos/available-project']);

  await page.evaluate(async () => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.activateRepository(git.activeRepositoryId());
    await git.switchWorkspace('other');
  });
  const afterSwitch = await page.evaluate(() => JSON.parse(localStorage.getItem('git-khronos.workspaces.v1')!)[0].repositoryPaths);
  expect(afterSwitch).toEqual(['/repos/missing-project', '/repos/available-project']);

  await page.evaluate(async () => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    await git.switchWorkspace('default');
    git.closeRepository(git.activeRepositoryId());
  });
  const afterClose = await page.evaluate(() => JSON.parse(localStorage.getItem('git-khronos.workspaces.v1')!)[0].repositoryPaths);
  expect(afterClose).toEqual(['/repos/missing-project']);
});

test('marks queued restores and prevents a duplicate retry from Repository Overview', async ({ page }) => {
  await page.evaluate(async () => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    const snapshot = git.repository();
    const primary = { ...snapshot, path: '/owned/primary' };
    const queued = '/owned/queued';
    const workspace = { id: 'target', name: 'Target', repositoryPaths: [primary.path, queued], activeRepositoryPath: primary.path };
    git.workspaces.update((workspaces: any[]) => [...workspaces, workspace]);
    git.systemInfo.set({ appVersion: 'owned fixture' });
    (window as any).__TAURI_INTERNALS__ = {
      invoke: async (command: string, args: { path?: string }) => {
        if (command === 'open_repository' && args.path === primary.path) return primary;
        if (command === 'open_repository' && args.path === queued) return new Promise((_, reject) => {
          (window as any).failQueuedRestore = () => reject(new Error('Checkout unavailable'));
        });
        if (command === 'refresh_repository' || command === 'refresh_repository_metadata') return primary;
        if (command === 'refresh_repository_status') return primary.status;
        return null;
      },
    };
    await git.switchWorkspace(workspace.id);
  });
  await expect(page.locator('.repository-restore-banner')).toHaveCount(0);
  await expect(page.locator('#saved-repository-restore-warning')).toBeEmpty();
  await page.setViewportSize({ width: 620, height: 900 });
  const launcher = page.getByRole('button', { name: 'Open left panel', exact: true });
  await expect(launcher).toBeVisible();
  await expect.poll(() => launcher.evaluate(button => {
    const workspace = document.querySelector('#repository-workspace')!;
    return button.getBoundingClientRect().top - workspace.getBoundingClientRect().top;
  })).toBeCloseTo(4, 0);
  await page.getByRole('button', { name: 'Workspace: Target', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Repository overview', exact: true }).click();
  const overview = page.getByRole('dialog', { name: 'Workspace center', exact: true });
  const row = overview.getByRole('listitem').filter({ hasText: '/owned/queued' });
  const retry = row.getByRole('button', { name: 'Retry opening /owned/queued', exact: true });
  await expect(row.getByText('Opening', { exact: true })).toBeVisible();
  await expect(retry).toBeDisabled();
  await expect.poll(() => page.evaluate(() => typeof (window as any).failQueuedRestore)).toBe('function');
  await page.evaluate(() => (window as any).failQueuedRestore());
  await expect(row.getByText('Couldn’t open', { exact: true })).toBeVisible();
  await expect(page.locator('#saved-repository-restore-warning')).toContainText('1 saved repository couldn’t open.');
  await expect(retry).toBeEnabled();
  await row.getByRole('button', { name: 'Remove /owned/queued from workspace', exact: true }).click();
  await expect(overview.getByRole('status').filter({ hasText: 'No files were changed.' })).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(page.locator('#saved-repository-restore-warning')).toBeEmpty();
});

test('announces operation outcomes in a persistent status region', async ({ page }) => {
  const status = page.locator('[data-git-operation-status]');
  await expect(status).toHaveAttribute('role', 'status');
  await expect(status).toHaveAttribute('aria-live', 'polite');
  await page.evaluate(() => {
    (window as any).ng.getComponent(document.querySelector('gk-app')).git.activity.set('Fetch completed');
  });
  await expect(status).toHaveText('Git status: Fetch completed');
});

test('shows LFS entries without full working-tree files in the toolbar and options', async ({ page }) => {
  await page.goto('/?lfs-preview');
  await expect(page.locator('.lfs-pointer-count')).toHaveText('2');
  await page.getByRole('button', { name: 'Git LFS options', exact: true }).click();
  await expect(page.locator('.lfs-menu-status')).toContainText('2 not materialized');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Preferences', exact: true }).click();
  await page.getByRole('tab', { name: /^Git Features/ }).click();
  await expect(page.locator('#preference-lfs')).toContainText('12 tracked files');
  await expect(page.locator('#preference-lfs')).toContainText('2 not materialized');
});

test('discloses an unavailable LFS count without reporting zero or blocking LFS work', async ({ page }) => {
  await page.goto('/?lfs-preview');
  const pull = page.getByRole('button', { name: 'Pull Git LFS objects', exact: true });
  await expect(page.locator('.lfs-pointer-count')).toHaveText('2');
  await expect(pull).toHaveAccessibleDescription('2 LFS files not materialized');
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.repositories.update((repositories: any[]) => repositories.map(repo => ({
      ...repo, lfs: { ...repo.lfs, pointerFiles: null },
    })));
  });
  await expect(page.locator('.lfs-pointer-count')).toHaveCount(0);
  await expect(pull.locator('.lfs-count-unknown')).toHaveText('?');
  await expect(pull).toHaveAccessibleDescription('LFS file counts unavailable');
  await expect(pull).toBeEnabled();
  await page.getByRole('button', { name: 'Git LFS options', exact: true }).click();
  await expect(page.locator('.lfs-menu-status')).toContainText('File counts unavailable');
  await expect(page.locator('.lfs-menu-status')).not.toContainText('12 tracked files');
  await expect(page.getByRole('menuitem', { name: /Pull LFS objects/ })).toBeEnabled();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Preferences', exact: true }).click();
  await page.getByRole('tab', { name: /^Git Features/ }).click();
  const settings = page.locator('#preference-lfs');
  await expect(settings).toContainText('File counts unavailable');
  await expect(settings).not.toContainText('12 tracked files');
  await expect(settings.getByRole('button', { name: 'Manage tracking patterns…' })).toBeEnabled();
});

test('an incomplete LFS configuration read does not offer initialization', async ({ page }) => {
  await page.goto('/?lfs-preview');
  const setEnablement = (state: 'checking' | 'incomplete' | 'known') => page.evaluate(state => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.repositories.update((repositories: any[]) => repositories.map(repo => ({
      ...repo, lfs: { ...repo.lfs, enabled: false, available: true, enablementUnknown: state !== 'known' },
    })));
    git.setDeferredMetadataState(git.activeRepositoryId(), state === 'checking' ? 'loading' : undefined);
  }, state);
  await page.getByRole('button', { name: 'Preferences', exact: true }).click();
  await page.getByRole('tab', { name: /^Git Features/ }).click();
  const settings = page.locator('#preference-lfs');
  const initialize = settings.getByRole('button', { name: 'Initialize Git LFS' });
  await setEnablement('checking');
  await expect(settings.getByRole('status')).toContainText('Checking this repository');
  await expect(initialize).toHaveCount(0);
  await setEnablement('incomplete');
  await expect(settings.getByRole('status')).toContainText('configuration could not be checked');
  await expect(initialize).toHaveCount(0);
  await setEnablement('known');
  await expect(settings.getByRole('status')).toHaveCount(0);
  await expect(initialize).toBeEnabled();
});

test('LFS toolbar distinguishes a measured zero from an unavailable executable', async ({ page }) => {
  await page.goto('/?lfs-preview');
  const pull = page.getByRole('button', { name: 'Pull Git LFS objects', exact: true });
  await expect(pull).toBeEnabled();
  const setLfs = (available: boolean, pointerFiles: number | null) => page.evaluate(({ available, pointerFiles }) => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.repositories.update((repositories: any[]) => repositories.map(repo => ({
      ...repo, lfs: { ...repo.lfs, available, pointerFiles },
    })));
  }, { available, pointerFiles });
  await setLfs(true, 0);
  await expect(pull).toHaveAccessibleDescription('No LFS files to materialize');
  await expect(pull.locator('.lfs-count-unknown')).toHaveCount(0);
  await page.getByRole('button', { name: 'Git LFS options', exact: true }).click();
  await expect(page.locator('.lfs-menu-status')).toContainText('12 tracked files · 0 not materialized');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Preferences', exact: true }).click();
  await page.getByRole('tab', { name: /^Git Features/ }).click();
  await expect(page.locator('#preference-lfs')).toContainText('12 tracked files · 0 not materialized');
  await page.getByRole('button', { name: 'Close preferences', exact: true }).click();
  await setLfs(false, null);
  await expect(pull).toHaveAccessibleDescription('Git LFS is not installed or unavailable');
  await expect(pull).toBeDisabled();
  await expect(pull.locator('.lfs-count-unknown')).toHaveCount(0);
});
