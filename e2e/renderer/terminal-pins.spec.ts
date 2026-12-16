import { expect, test, type Page } from '@playwright/test';

// Keep real workspace and pin storage across reloads, but never start a real shell.
// The native repository ID changes each visit; the checkout path does not.
async function savedCheckout(page: Page) {
  await page.goto('/');
  await expect(page.locator('.commit-row').first()).toBeVisible();
  const snapshot = await page.evaluate(() => {
    const repository = (window as any).ng.getComponent(document.querySelector('gk-app')).git.repository();
    const path = '/owned/terminal-pins';
    localStorage.setItem('git-khronos.workspaces.v1', JSON.stringify([{
      id: 'default', name: 'Default', repositoryPaths: [path], activeRepositoryPath: path,
    }]));
    return { ...repository, path, name: 'terminal-pins' };
  });
  await page.addInitScript(repository => {
    const scope = window as any;
    const visit = Number(sessionStorage.getItem('terminalVisit') ?? 0) + 1;
    sessionStorage.setItem('terminalVisit', String(visit));
    repository.id = `checkout-${visit}`;
    const calls: string[] = [];
    scope.terminalCalls = calls;
    // Old PTY clients are gone after reload, but a private backend can survive.
    // Scope it to the checkout path even if two layouts contain the same pin ID.
    const attached = new Map<string, string>();
    const callbacks = new Map<number, (event: unknown) => void>();
    const readers = new Map<string, (cancelled?: boolean) => void>();
    scope.disconnectClient = (sessionId: string) => {
      if (!attached.delete(sessionId)) throw new Error('No attached client');
      readers.get(sessionId)!();
    };
    let callback = 0;
    let session = 0;
    scope.isTauri = true;
    scope.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
    scope.__TAURI_INTERNALS__ = {
      transformCallback: (handler: (event: unknown) => void) => {
        callbacks.set(++callback, handler);
        return callback;
      },
      unregisterCallback: (id: number) => callbacks.delete(id),
      async invoke(command: string, args: any) {
        if (command === 'system_info') return {
          appVersion: 'terminal test', gitVersion: '2.53.0', gitSupported: true, minimumGitVersion: '2.39.0',
        };
        if (command === 'plugin:event|listen') {
          if (args.event === 'terminal-exit') {
            if (sessionStorage.getItem('holdExitListener')) {
              sessionStorage.removeItem('holdExitListener');
              await new Promise<void>(resolve => { scope.releaseExitListener = resolve; });
            }
          }
          return ++callback;
        }
        if (command === 'incoming_repository_links') return { requests: [], overflowed: false };
        if (command === 'repository_link_read_policies') return {};
        if (command === 'open_repository' && args.path === '/owned/second') {
          return { ...repository, id: 'second-' + visit, path: args.path, name: 'second' };
        }
        if (['open_repository', 'refresh_repository', 'refresh_repository_metadata'].includes(command)) return repository;
        if (command === 'refresh_repository_status') return repository.status;
        if (command.endsWith('_terminal_history')) {
          const key = 'test-history:' + args.pinId;
          if (command === 'enable_terminal_history') {
            if (scope.holdHistoryEnable) await new Promise<void>(resolve => { scope.releaseHistoryEnable = resolve; });
            sessionStorage.setItem(key, '{"truncated":false,"lines":[]}');
          }
          if (command === 'read_terminal_history') return JSON.parse(sessionStorage.getItem(key) ?? 'null');
          if (command === 'write_terminal_history') sessionStorage.setItem(key, JSON.stringify(args.history));
          if (command === 'clear_terminal_history') {
            if (scope.refuseHistoryClear) throw new Error('Clear failed');
            if (args.pinId) sessionStorage.removeItem(key);
            else Object.keys(sessionStorage).filter(k => k.startsWith('test-history:')).forEach(k => sessionStorage.removeItem(k));
          }
          return null;
        }
        if (command === 'resize_terminal') scope.resizeCount = (scope.resizeCount ?? 0) + 1;
        if (command === 'terminal_working_directory') {
          if (scope.holdDirectory) return new Promise(resolve => { scope.releaseDirectory = resolve; });
          return sessionStorage.getItem('observedDirectory');
        }
        if (['live_terminal_state', 'open_live_terminal', 'end_live_terminal', 'set_live_terminal_pinned'].includes(command)) {
          const path = args.repoId === repository.id ? repository.path
            : args.repoId === 'second-' + visit ? '/owned/second' : null;
          if (!path || !args.pinId) throw new Error('Invalid live terminal owner');
          const key = 'backend:' + path + ':' + args.pinId;
          const exists = sessionStorage.getItem(key) !== null;
          const connected = [...attached.values()].includes(key);
          if (command === 'live_terminal_state') {
            // Only the legacy registration test needs the event transport.
            if (sessionStorage.getItem('holdExitListener')) scope.isTauri = false;
            calls.push(`state:${args.repoId}:${args.pinId}`);
            if (sessionStorage.getItem('holdBackendCheck')) {
              sessionStorage.removeItem('holdBackendCheck');
              await new Promise<void>(resolve => { scope.releaseBackendCheck = resolve; });
            }
            if (sessionStorage.getItem('backendUnavailable')) return 'unavailable';
            return !exists ? 'missing' : connected ? 'attached' : 'running';
          }
          if (command === 'end_live_terminal') {
            calls.push(`end:${args.repoId}:${args.pinId}`);
            sessionStorage.removeItem(key);
            return null;
          }
          if (command === 'set_live_terminal_pinned') {
            calls.push(`pin:${args.pinned}:${args.repoId}:${args.pinId}`);
            if (!connected) throw new Error('Session is not attached');
            if (args.pinned && scope.refuseKeepAlive) throw new Error('Background mode unavailable');
            sessionStorage.setItem(key, args.pinned ? 'keep' : 'end-on-detach');
            return null;
          }
          calls.push(`${args.attach ? 'attach' : 'create'}:${args.repoId}:${args.pinId}`);
          if (args.attach && sessionStorage.getItem('failAttach')) throw new Error('Reconnection refused');
          if (connected || args.attach !== exists) throw new Error('Session state changed');
          if (!args.attach) sessionStorage.setItem(key, 'keep');
          const id = `client-${visit}-${++session}`;
          attached.set(id, key);
          return { id, label: 'bash', cwd: path };
        }
        if (command === 'read_terminal_output') {
          if (readers.has(args.sessionId)) throw new Error('Concurrent terminal read');
          return new Promise<ArrayBuffer>((resolve, reject) => {
            readers.set(args.sessionId, cancelled => {
              readers.delete(args.sessionId);
              if (cancelled) reject(new Error('Reader cancelled by close'));
              else resolve(Uint8Array.of(2).buffer);
            });
          });
        }
        if (command === 'close_terminal') {
          readers.get(args.sessionId)?.(true);
          if (scope.holdClose) await new Promise<void>(resolve => { scope.releaseClose = resolve; });
          const key = attached.get(args.sessionId);
          if (key && sessionStorage.getItem(key) === 'end-on-detach') sessionStorage.removeItem(key);
          attached.delete(args.sessionId);
        }
        if (command === 'open_terminal' || command === 'open_configured_terminal') {
          calls.push(`${command}:${args.repoId}`);
          scope.lastTerminalProfile = args.profile?.id ?? null;
          if (args.cwd) throw new Error('Missing directory: ' + args.cwd);
          if (sessionStorage.getItem('failShell')) throw new Error('Shell not available');
          return { id: `shell-${visit}-${++session}`, label: 'bash', cwd: repository.path };
        }
        if (command === 'close_terminal' || command === 'write_terminal') calls.push(`${command}:${args.sessionId}`);
        return null;
      },
    };
  }, snapshot);
  await page.reload();
  const opener = page.getByTitle('Open repository terminal (Alt+T or Ctrl+`)');
  await opener.click();
  const panel = page.locator('gk-terminal-panel');
  const button = (name: string) => panel.getByRole('button', { name, exact: true });
  const calls = () => page.evaluate(() => (window as any).terminalCalls as string[]);
  await expect(button('Pin bash 1')).toBeVisible();
  return { opener, panel, button, calls };
}

test('shell title changes do not resize a fixed terminal', async ({ page }) => {
  const { panel, button } = await savedCheckout(page);
  await expect(panel.locator('.xterm-screen')).toBeVisible();
  const writeTitle = async (title: string) => {
    await panel.evaluate((element, value) => new Promise<void>(resolve => {
      const component = (window as any).ng.getComponent(element);
      component.activeTab().terminal.write('\x1b]2;' + value + '\x07', resolve);
    }), title);
    await expect(button('Pin ' + title)).toBeVisible();
    await page.evaluate(() => new Promise<void>(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  };
  await writeTitle('prompt A');
  const resizes = () => page.evaluate(() => (window as any).resizeCount);
  const initial = await resizes();
  expect(initial).toBeGreaterThan(0);
  for (const title of ['prompt B', 'prompt C', 'prompt D']) await writeTitle(title);
  expect(await resizes()).toBe(initial);
});

test('only pinned tabs return, in order, without launching or focusing a shell', async ({ page }) => {
  const { panel, button, calls } = await savedCheckout(page);
  await button('Pin bash 1').click();
  await button('New terminal tab').click();
  await expect(button('Pin bash 2')).toBeVisible();
  await button('New terminal tab').click();
  await button('Pin bash 3').click();
  await expect(button('Unpin bash 3')).toBeVisible();

  await page.reload();
  const tabs = panel.getByRole('tab');
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(0)).toContainText('bash 1');
  await expect(tabs.nth(1)).toContainText('bash 3');
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(button('Start new shell')).toBeVisible();
  await expect(panel.locator(':focus')).toHaveCount(0);
  expect(await calls()).toEqual([]);

  await button('Start new shell').click();
  await expect(panel.locator('.xterm-screen')).toBeVisible();
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await panel.locator('.terminal-tab.active').getByRole('button', { name: /^Unpin / }).click();
  await expect(panel.locator('.xterm-screen')).toBeVisible();
  expect(await calls()).toEqual(['open_terminal:checkout-2']);

  await page.reload();
  await expect(tabs).toHaveCount(1);
  await expect(tabs.first()).toContainText('bash 1');
  expect(await calls()).toEqual([]);
});

test('hiding preserves a pin, but closing a restored tab forgets it without contacting a stale PTY', async ({ page }) => {
  const { opener, panel, button, calls } = await savedCheckout(page);
  await button('Pin bash 1').click();
  await button('Hide terminal panel').click();
  await expect(opener).toBeVisible();
  await page.reload();
  await expect(page.locator('.commit-row').first()).toBeVisible();
  await expect(panel).toBeHidden();
  await opener.click();
  await expect(button('Start new shell')).toBeVisible();
  await button('Close bash 1').click();
  await expect(panel).toBeHidden();
  expect(await calls()).toEqual([]);

  await page.reload();
  await opener.click();
  await expect(button('Pin bash 1')).toBeVisible();
  expect(await calls()).toEqual(['open_terminal:checkout-3']);
});

test('a failed fresh shell keeps its saved tab available without automatic retries', async ({ page }) => {
  const { panel, button, calls } = await savedCheckout(page);
  await button('Pin bash 1').click();
  await page.evaluate(() => sessionStorage.setItem('failShell', 'yes'));
  await page.reload();
  await button('Start new shell').click();
  await expect(panel.getByText('Shell not available')).toBeVisible();
  await button('Dismiss').click();
  await expect(button('Start new shell')).toBeVisible();
  expect(await calls()).toEqual(['open_terminal:checkout-2']);
  await page.evaluate(() => sessionStorage.removeItem('failShell'));
  await button('Start new shell').click();
  await expect(panel.locator('.xterm-screen')).toBeVisible();
  await expect(panel.getByRole('tab')).toHaveCount(1);
  await expect(button('Unpin bash 1')).toBeVisible();
  expect(await calls()).toEqual(['open_terminal:checkout-2', 'open_terminal:checkout-2']);
});

test('missing profiles never fall back to the default shell, including minimized restores', async ({ page }) => {
  const { panel, button, calls } = await savedCheckout(page);
  await button('Pin bash 1').click();
  await button('Minimize terminal').click();
  await expect(button('Restore terminal')).toBeVisible();
  await page.evaluate(() => {
    const key = 'git-khronos.terminal.pins.v1:/owned/terminal-pins';
    const pins = JSON.parse(localStorage.getItem(key)!);
    pins.tabs[0].profileId = 'removed';
    localStorage.setItem(key, JSON.stringify(pins));
  });
  await page.reload();
  await button('Restore terminal').click();
  await expect(panel.getByText(/Profile unavailable/)).toBeVisible();
  await expect(button('Start new shell')).toHaveCount(0);
  expect(await calls()).toEqual([]);
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith('git-khronos.terminal.pins.v1:')) throw new Error('Storage unavailable');
      save.call(this, key, value);
    };
  });
  await button('Use system shell').click();
  await expect(panel.getByRole('alert')).toContainText('Could not save terminal pins');
  await expect(panel.getByText(/Profile unavailable/)).toBeVisible();
  await expect(button('Start new shell')).toHaveCount(0);
  expect(await calls()).toEqual([]);
});

for (const configured of [true, false]) {
  test(`repair a missing pinned profile with the ${configured ? 'selected profile' : 'system shell'} without launching it`, async ({ page }) => {
    const { panel, button, calls } = await savedCheckout(page);
    await button('Pin bash 1').click();
    const key = 'git-khronos.terminal.pins.v1:/owned/terminal-pins';
    const pin = await page.evaluate(key => {
      const layout = JSON.parse(localStorage.getItem(key)!);
      const tab = layout.tabs[0];
      Object.assign(tab, { profileId: 'removed', historyLimit: 100, cwd: '/owned/terminal-pins/folder' });
      localStorage.setItem(key, JSON.stringify(layout));
      localStorage.setItem('git-khronos.tools.v1', JSON.stringify({
        version: 2, defaultTerminalId: 'other', defaultEditorId: null, defaultDiffId: null, defaultMergeId: null,
        profiles: ['other', 'build'].map(id => ({
          id, version: 1, name: id, role: 'terminal', executable: '/owned/' + id, arguments: [],
        })),
      }));
      return tab;
    }, key);
    await page.reload();
    const choice = button(configured ? 'Use build · /owned/build' : 'Use system shell');
    await expect(choice).toBeVisible();
    await choice.press('Enter');
    await expect(button('Start new shell')).toBeVisible();
    const selected = configured ? 'build' : null;
    const layout = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), key);
    expect(layout.tabs).toEqual([{ ...pin, profileId: selected, title: configured ? 'build 2' : 'Shell 2' }]);
    expect(layout.activeId).toBe(pin.id);
    expect(await calls()).toEqual([]);
    await page.reload();
    await expect(panel.getByText('Start in ' + pin.cwd)).toBeVisible();
    expect(await calls()).toEqual([]);
    await button('Start at repository root').click();
    await expect(panel.locator('.xterm-screen')).toBeVisible();
    await expect(panel.getByRole('tab')).toHaveCount(1);
    expect(await calls()).toEqual([(configured ? 'open_configured_terminal' : 'open_terminal') + ':checkout-3']);
    expect(await page.evaluate(() => (window as any).lastTerminalProfile)).toBe(selected);
  });
}

test('pinned worktrees restore lazily and switching between them starts no shell', async ({ page }) => {
  const { button, calls } = await savedCheckout(page);
  await button('Pin bash 1').click();
  await page.evaluate(() => {
    const workspaces = JSON.parse(localStorage.getItem('git-khronos.workspaces.v1')!);
    workspaces[0].repositoryPaths.push('/owned/second');
    localStorage.setItem('git-khronos.workspaces.v1', JSON.stringify(workspaces));
    const key = 'git-khronos.terminal.pins.v1:';
    const pins = JSON.parse(localStorage.getItem(key + '/owned/terminal-pins')!);
    pins.tabs[0].title = 'Second shell';
    pins.tabs[0].cwd = '/owned/second';
    localStorage.setItem(key + '/owned/second', JSON.stringify(pins));
  });
  await page.reload();
  const second = page.locator('.repo-tab-main').filter({ hasText: 'second' });
  await expect(second).toBeVisible({ timeout: 15000 });
  await expect(page.locator('gk-terminal-panel')).toHaveCount(1);
  await button('Unpin bash 1').waitFor();
  await second.click();
  await expect(button('Unpin Second shell')).toBeVisible();
  await expect(page.locator('gk-terminal-panel')).toHaveCount(2);
  await page.locator('.repo-tab-main').filter({ hasText: 'terminal-pins' }).click();
  await expect(button('Unpin bash 1')).toBeVisible();
  await expect(button('Unpin Second shell')).toBeHidden();
  expect(await calls()).toEqual([]);

  // Finish a delayed observation after leaving the checkout. Persist only the
  // directory, not the temporarily hidden panel or another worktree's tab.
  await page.evaluate(() => { (window as any).holdDirectory = true; });
  await button('Start new shell').click();
  await page.waitForFunction(() => !!(window as any).releaseDirectory);
  await second.click();
  await expect(button('Unpin Second shell')).toBeVisible();
  await page.evaluate(() => (window as any).releaseDirectory('/owned/terminal-pins/sub'));
  await expect.poll(() => page.evaluate(() => {
    const key = 'git-khronos.terminal.pins.v1:';
    return ['/owned/terminal-pins', '/owned/second'].map(path => {
      const layout = JSON.parse(localStorage.getItem(key + path)!);
      return [layout.visible, layout.tabs[0].cwd];
    });
  })).toEqual([[true, '/owned/terminal-pins/sub'], [true, '/owned/second']]);
});

test('a manual panel in another checkout respects a hidden-pin layout on return', async ({ page }) => {
  const { button, calls, opener } = await savedCheckout(page);
  await page.evaluate(() => {
    const workspaces = JSON.parse(localStorage.getItem('git-khronos.workspaces.v1')!);
    workspaces[0].repositoryPaths.push('/owned/second');
    localStorage.setItem('git-khronos.workspaces.v1', JSON.stringify(workspaces));
    localStorage.setItem('git-khronos.terminal.pins.v1:/owned/second', JSON.stringify({
      tabs: [{ id: 'hidden', title: 'Hidden job', cwd: '/owned/second', profileId: null, background: true }],
      activeId: 'hidden', visible: false, minimized: false, height: 245,
    }));
    sessionStorage.setItem('backend:/owned/second:hidden', 'keep');
  });
  await page.reload();
  await opener.click();
  await expect(button('Pin bash 1')).toBeVisible();
  const second = page.locator('.repo-tab-main').filter({ hasText: 'second' });
  await second.click();
  await expect(page.locator('.status-repository-path')).toHaveText('/owned/second');
  await expect(opener).toBeVisible();
  expect(await calls()).toEqual(['open_terminal:checkout-2']);
  await opener.click();
  await expect(button('Unpin Hidden job')).toBeVisible();
  await expect.poll(calls).toContain('attach:second-2:hidden');
  await button('Hide terminal panel').click();
  await page.locator('.repo-tab-main').filter({ hasText: 'terminal-pins' }).click();
  await opener.click();
  await expect(button('Pin bash 1')).toBeVisible();
  await second.click();
  await expect(page.locator('.status-repository-path')).toHaveText('/owned/second');
  await expect(opener).toBeVisible();
  expect((await calls()).filter(call => !call.startsWith('state:')))
    .toEqual(['open_terminal:checkout-2', 'attach:second-2:hidden']);
  expect(await page.evaluate(() => JSON.parse(
    localStorage.getItem('git-khronos.terminal.pins.v1:/owned/second')!,
  ).visible)).toBe(false);
});

test('a pinned folder must not fall back silently when it disappears', async ({ page }) => {
  const { panel, button, calls } = await savedCheckout(page);
  const folder = '/owned/terminal-pins/nested folder';
  await page.evaluate(path => sessionStorage.setItem('observedDirectory', path), folder);
  await button('Pin bash 1').click();
  await expect(panel.getByRole('tab')).toHaveAttribute('title', /nested folder$/);
  await page.reload();
  await expect(panel.getByText('Start in ' + folder)).toBeVisible();
  expect(await calls()).toEqual([]);
  await button('Start new shell').click();
  await expect(panel.getByText('Missing directory: ' + folder)).toBeVisible();
  expect(await calls()).toEqual(['open_terminal:checkout-2']);
  await button('Dismiss').click();
  await page.evaluate(() => sessionStorage.removeItem('observedDirectory'));
  await button('Start at repository root').click();
  await expect(panel.locator('.xterm-screen')).toBeVisible();
  await page.reload();
  await expect(panel.getByText('Start in /owned/terminal-pins', { exact: true })).toBeVisible();
  await expect(button('Start at repository root')).toHaveCount(0);
});

test('saving output requires an explicit choice per pin, and checkout clear stops all saves', async ({ page }) => {
  const { button, panel, calls } = await savedCheckout(page);
  const saved = () => page.evaluate(() => Object.keys(sessionStorage).filter(k => k.startsWith('test-history:')).length);
  await button('Terminal history').click();
  await expect(panel.getByText('Pin this tab to keep its output.')).toBeVisible();
  await button('Back to terminal').click();
  for (const index of [1, 2]) {
    if (index === 2) await button('New terminal tab').click();
    await button('Pin bash ' + index).click();
    await button('Terminal history').click();
    await expect(button('Keep 500 lines')).toBeVisible();
    expect(await saved()).toBe(index - 1);
    await button('Keep 500 lines').click();
    await expect(panel.locator('.history-saved')).toBeVisible();
    await button('Back to terminal').click();
  }
  await page.reload();
  await button('Terminal history').click();
  await expect(panel.getByText('Up to 500 lines')).toBeVisible();
  expect(await saved()).toBe(2);
  await button('Clear all history for this checkout').click();
  await button('Cancel').click();
  expect(await saved()).toBe(2);
  await button('Clear all history for this checkout').click();
  await panel.getByRole('button', { name: /^Confirm clear for / }).click();
  await expect(button('Keep 100 lines')).toBeEnabled();
  expect(await saved()).toBe(0);
  await page.reload();
  await expect(panel.getByRole('tab')).toHaveCount(2);
  await expect(panel.locator('.terminal-history-button.recording')).toHaveCount(0);
  expect(await calls()).toEqual([]);
});

test('closing a repository keeps the last parsed output for its reopened pin', async ({ page }) => {
  const { button, panel, calls } = await savedCheckout(page);
  await button('Pin bash 1').click();
  await button('Terminal history').click();
  await button('Keep 100 lines').click();
  await expect(panel.locator('.history-saved')).toBeVisible();
  await button('Back to terminal').click();
  await panel.evaluate(async element => {
    const scope = window as any;
    const terminal = scope.ng.getComponent(element).activeTab().terminal;
    const app = scope.ng.getComponent(document.querySelector('gk-app'));
    await new Promise<void>(resolve => terminal.write('last before repository close', resolve));
    app.closeRepository(app.git.activeRepositoryId());
  });
  await expect(panel).toHaveCount(0);
  await page.getByRole('button', { name: /^Reopen terminal-pins\b/ }).click();
  await button('Terminal history').click();
  await expect(panel.locator('.history-lines')).toContainText('last before repository close');
  expect((await calls()).filter(call => call.startsWith('open_terminal:'))).toHaveLength(1);
});

for (const [action, selector, result] of [
  ['switching tabs', '.terminal-tab-main', '.terminal-tab:first-child.active'],
  ['hiding the panel', '[aria-label="Hide terminal panel"]', '.terminal-panel.inactive'],
  ['minimizing the panel', '[aria-label="Minimize terminal"]', '.terminal-panel.minimized'],
]) {
  test(action + ' checkpoints the last parsed output before the periodic save', async ({ page }) => {
    const { button, panel } = await savedCheckout(page);
    await button('New terminal tab').click();
    await button('Pin bash 2').click();
    await button('Terminal history').click();
    await button('Keep 100 lines').click();
    await expect(panel.locator('.history-saved')).toBeVisible();
    await button('Back to terminal').click();
    const saved = await panel.evaluate(async (element, { selector, result }) => {
      const component = (window as any).ng.getComponent(element);
      const { terminal, pinId } = component.activeTab();
      await new Promise<void>(resolve => terminal.write('last before switch', resolve));
      await new Promise<void>(resolve => {
        const observer = new MutationObserver(() => {
          if (!element.querySelector(result)) return;
          observer.disconnect();
          resolve();
        });
        observer.observe(element, { subtree: true, attributeFilter: ['class'] });
        element.querySelector<HTMLButtonElement>(selector)!.click();
      });
      // Read through the checkout queue without opening the history viewer,
      // which would itself trigger a checkpoint and mask a missed save.
      return JSON.stringify(await component.journal.read(pinId));
    }, { selector, result });
    expect(saved).toContain('last before switch');
  });
}

test('reopening terminal history immediately includes newly parsed output', async ({ page }) => {
  const { button, panel } = await savedCheckout(page);
  await button('Pin bash 1').click();
  await button('Terminal history').click();
  await button('Keep 100 lines').click();
  await expect(panel.locator('.history-saved')).toBeVisible();
  await button('Back to terminal').click();
  await panel.evaluate(async element => {
    const terminal = (window as any).ng.getComponent(element).activeTab().terminal;
    await new Promise<void>(resolve => terminal.write('just parsed', resolve));
    element.querySelector<HTMLButtonElement>('.terminal-history-button')!.click();
  });
  await expect(panel.locator('.history-lines')).toContainText('just parsed');
});

for (const failure of ['layout', 'history'] as const) {
  test('pin-cleanup retry after a refused ' + failure + ' deletion never closes the PTY twice', async ({ page }) => {
    const { button, calls, panel, opener } = await savedCheckout(page);
    await button('Pin bash 1').click();
    if (failure === 'history') {
      await button('Terminal history').click();
      await button('Keep 100 lines').click();
      await expect(panel.locator('.history-saved')).toBeVisible();
      await button('Back to terminal').click();
    }
    await page.evaluate(failure => {
      const scope = window as any;
      scope.refuseHistoryClear = failure === 'history';
      scope.refuseLayoutClear = failure === 'layout';
      const remove = Storage.prototype.removeItem;
      Storage.prototype.removeItem = function(key) {
        if (scope.refuseLayoutClear && key.startsWith('git-khronos.terminal.pins.v1:')) {
          throw new Error('Storage unavailable');
        }
        remove.call(this, key);
      };
    }, failure);
    await button('Close bash 1').click();
    await expect(button('Retry closing terminal')).toBeVisible();
    await page.evaluate(() => {
      (window as any).refuseHistoryClear = false;
      (window as any).refuseLayoutClear = false;
    });
    await button('Retry closing terminal').click();
    await expect(panel).toHaveCount(0);
    expect((await calls()).filter(call => call.startsWith('close_terminal:'))).toHaveLength(1);
    expect(await page.evaluate(() => localStorage.getItem('git-khronos.terminal.pins.v1:/owned/terminal-pins'))).toBeNull();
    expect(await page.evaluate(() => Object.keys(sessionStorage).filter(k => k.startsWith('test-history:')))).toEqual([]);
    await page.reload();
    await expect(opener).toBeVisible();
    await expect(panel).toHaveCount(0);
  });
}

test('a failed history clear never resumes saving on restart and remains retryable', async ({ page }) => {
  const { button, panel } = await savedCheckout(page);
  await button('Pin bash 1').click();
  await button('Terminal history').click();
  await button('Keep 100 lines').click();
  await expect(panel.locator('.history-saved')).toBeVisible();
  await page.evaluate(() => { (window as any).refuseHistoryClear = true; });
  await button('Clear and turn off').click();
  await expect(panel.getByRole('alert')).toBeVisible();

  await page.reload();
  await button('Start new shell').click();
  await expect(panel.locator('.xterm-screen')).toBeVisible();
  await panel.evaluate(async element => {
    const component = (window as any).ng.getComponent(element);
    await new Promise<void>(resolve => component.activeTab().terminal.write('after-clear', resolve));
    component.savePendingHistory();
    await component.journal.read(component.activeTab().pinId);
  });
  const records = () => page.evaluate(() => Object.entries(sessionStorage)
    .filter(([key]) => key.startsWith('test-history:')).map(([, value]) => value));
  expect(await records()).toHaveLength(1);
  expect((await records()).join('')).not.toContain('after-clear');
  await expect(panel.locator('.terminal-history-button.recording')).toHaveCount(0);
  await button('Terminal history').click();
  await expect(panel.getByRole('alert')).toContainText('Saving is off');
  await button('Retry clear').click();
  await expect(button('Keep 100 lines')).toBeEnabled();
  expect(await records()).toHaveLength(0);
});

test('unpin waits for saved output removal and never closes the running tab', async ({ page }) => {
  const { button, panel, calls } = await savedCheckout(page);
  await button('Pin bash 1').click();
  await button('Terminal history').click();
  await button('Keep 100 lines').click();
  await expect(panel.locator('.history-saved')).toBeVisible();
  await button('Back to terminal').click();
  await page.evaluate(() => { (window as any).refuseHistoryClear = true; });
  await button('Unpin bash 1').click();
  await expect(panel.getByRole('alert')).toBeVisible();
  await expect(button('Unpin bash 1')).toBeVisible();
  await page.evaluate(() => { (window as any).refuseHistoryClear = false; });
  await button('Unpin bash 1').click();
  await expect(button('Pin bash 1')).toBeVisible();
  await expect(panel.locator('.xterm-screen')).toBeVisible();
  expect(await calls()).toEqual(['open_terminal:checkout-1']);
  expect(await page.evaluate(() => Object.keys(sessionStorage).some(k => k.startsWith('test-history:')))).toBe(false);
});

async function backgroundTab(page: Page) {
  const checkout = await savedCheckout(page);
  const { panel, calls } = checkout;
  const sessions = panel.locator('.terminal-sessions-button:visible');
  const pin = panel.locator('.terminal-tab.active.live .terminal-pin');
  const screen = panel.locator('.terminal-host.active .xterm-screen');
  const launches = async () => (await calls()).filter(call => /^(create|attach|open_terminal|open_configured_terminal):/.test(call));
  await sessions.click();
  await panel.locator('.terminal-new-live').click();
  await expect(pin).toHaveClass(/pinned/);
  await expect(screen).toBeVisible();
  const pinId = await page.evaluate(() => JSON.parse(localStorage.getItem('git-khronos.terminal.pins.v1:/owned/terminal-pins')!).tabs[0].id);
  expect(await launches()).toEqual(['open_terminal:checkout-1', 'create:checkout-1:' + pinId]);
  return { ...checkout, sessions, pin, screen, launches, pinId, backend: 'backend:/owned/terminal-pins:' + pinId };
}

test('pin-cleanup after ending a background job does not repeat End or close a sibling', async ({ page }) => {
  const { button, calls, panel, sessions, pinId } = await backgroundTab(page);
  await button('Terminal history').click();
  await button('Keep 100 lines').click();
  await expect(panel.locator('.history-saved')).toBeVisible();
  await button('Back to terminal').click();
  await page.evaluate(() => { (window as any).refuseHistoryClear = true; });
  await sessions.click();
  await panel.locator('.terminal-end-live').click();
  await panel.locator('.terminal-confirm-end').click();
  await expect(button('Retry closing terminal')).toBeVisible();
  await page.evaluate(() => { (window as any).refuseHistoryClear = false; });
  await button('Retry closing terminal').click();
  await expect(panel.getByRole('tab')).toHaveCount(1);
  await expect(button('Pin bash 1')).toBeVisible();
  expect((await calls()).filter(call => call.startsWith('end:'))).toEqual(['end:checkout-1:' + pinId]);
  expect((await calls()).filter(call => call.startsWith('close_terminal:'))).toHaveLength(1);
});

test('a disconnect during history enable preserves the choice on the same live pin', async ({ page }) => {
  const { panel, button, screen, launches, pinId } = await backgroundTab(page);
  const client = await panel.locator('.terminal-host.active').getAttribute('data-terminal-id');
  await page.evaluate(() => { (window as any).holdHistoryEnable = true; });
  await button('Terminal history').click();
  await button('Keep 100 lines').click();
  await page.waitForFunction(() => !!(window as any).releaseHistoryEnable);
  await page.evaluate(id => (window as any).disconnectClient(id), client);
  await expect(panel.locator('.terminal-reattach')).toBeVisible();
  await page.evaluate(() => (window as any).releaseHistoryEnable());
  await expect(panel.locator('.terminal-history-button.recording')).toBeVisible();
  await expect(screen).toHaveCount(0);
  expect(await launches()).toEqual(['open_terminal:checkout-1', 'create:checkout-1:' + pinId]);
  await page.reload();
  await expect(screen).toBeVisible();
  await expect(panel.locator('.terminal-history-button.recording')).toBeVisible();
  await button('Terminal history').click();
  await expect(panel.getByText('Up to 100 lines')).toBeVisible();
  expect(await launches()).toEqual(['attach:checkout-2:' + pinId]);
});

test('interrupted-probe: hiding during legacy listener registration defers automatic attach until return', async ({ page }) => {
  const { panel, button, opener, screen, launches, calls, pinId } = await backgroundTab(page);
  await page.evaluate(() => sessionStorage.setItem('holdExitListener', 'yes'));
  await page.reload();
  await page.waitForFunction(() => !!(window as any).releaseExitListener);
  await button('Hide terminal panel').click();
  await expect(opener).toBeVisible();
  await page.evaluate(() => (window as any).releaseExitListener());
  await expect.poll(() => panel.evaluate(element => (window as any).ng.getComponent(element).opening())).toBe(false);
  expect(await launches()).toEqual([]);
  await opener.click();
  await expect(screen).toBeVisible();
  expect(await launches()).toEqual(['attach:checkout-2:' + pinId]);
  expect((await calls()).filter(call => call === 'state:checkout-2:' + pinId)).toHaveLength(2);
});

for (const survived of [true, false]) {
  test(`interrupted-probe: restoring a minimized panel rechecks a job that ${survived ? 'survived' : 'ended'}`, async ({ page }) => {
    const { panel, button, screen, launches, calls, pinId, backend } = await backgroundTab(page);
    await page.evaluate(() => sessionStorage.setItem('holdBackendCheck', 'yes'));
    await page.reload();
    await expect(panel.getByText('Checking background session…')).toBeVisible();
    await button('Minimize terminal').click();
    await expect(button('Restore terminal')).toBeVisible();
    await page.evaluate(() => (window as any).releaseBackendCheck());
    await expect.poll(() => panel.evaluate((element, pin) =>
      (window as any).ng.getComponent(element).backend().get(pin) !== 'checking', pinId)).toBe(true);
    expect(await launches()).toEqual([]);
    if (!survived) await page.evaluate(key => sessionStorage.removeItem(key), backend);
    await button('Restore terminal').click();
    if (survived) {
      await expect(screen).toBeVisible();
      await expect(panel.locator('.xterm-helper-textarea:focus')).toHaveCount(0);
      expect(await launches()).toEqual(['attach:checkout-2:' + pinId]);
    } else {
      await expect(panel.locator('.terminal-live-ended')).toBeVisible();
      await expect(button('Start new shell')).toBeVisible();
      expect(await launches()).toEqual([]);
    }
    expect((await calls()).filter(call => call === 'state:checkout-2:' + pinId)).toHaveLength(2);
  });
}

for (const keepViewing of [true, false]) {
  test(`history changes during a live session check preserve ${keepViewing ? 'manual' : 'automatic'} reconnect`, async ({ page }) => {
    const { panel, button, screen, launches, pinId } = await backgroundTab(page);
    await page.evaluate(() => sessionStorage.setItem('holdBackendCheck', 'yes'));
    await page.reload();
    await expect(panel.getByText('Checking background session…')).toBeVisible();
    await button('Terminal history').click();
    await button('Keep 100 lines').click();
    await expect(button('Clear and turn off')).toBeEnabled();
    if (!keepViewing) await button('Back to terminal').click();
    await page.evaluate(() => (window as any).releaseBackendCheck());
    if (keepViewing) {
      await expect(panel.locator('.terminal-reattach')).toBeAttached();
      expect(await launches()).toEqual([]);
      await button('Back to terminal').click();
      await panel.locator('.terminal-reattach').click();
    }
    await expect(screen).toBeVisible();
    await expect(panel.locator('.terminal-history-button.recording')).toBeVisible();
    expect(await launches()).toEqual(['attach:checkout-2:' + pinId]);
  });
}

test('detaching a live pin retains parsed output before the next periodic save', async ({ page }) => {
  const { panel, button, sessions } = await backgroundTab(page);
  await button('Terminal history').click();
  await button('Keep 100 lines').click();
  await expect(panel.locator('.history-saved')).toBeVisible();
  await button('Back to terminal').click();
  await sessions.click();
  await expect(panel.locator('.terminal-detach')).toBeVisible();
  await panel.evaluate(async element => {
    const component = (window as any).ng.getComponent(element);
    const terminal = component.activeTab().terminal;
    await new Promise<void>(resolve => terminal.write('last parsed line', resolve));
    element.querySelector<HTMLButtonElement>('.terminal-detach')!.click();
  });
  await expect(panel.locator('.terminal-reattach')).toBeVisible();
  await button('Terminal history').click();
  await expect(panel.getByText('last parsed line', { exact: true })).toBeVisible();
});

test('restarting reconnects the selected live pin once without stealing focus; detach is not end', async ({ page }) => {
  const { panel, pin, sessions, screen, launches, calls, pinId, backend } = await backgroundTab(page);
  await page.reload();
  await expect(screen).toBeVisible();
  await expect(pin).toHaveClass(/pinned/);
  await expect(panel.getByRole('tab')).toHaveCount(1);
  await expect(panel.locator(':focus')).toHaveCount(0);
  const attach = 'attach:checkout-2:' + pinId;
  expect(await launches()).toEqual([attach]);

  // The pending read may reject before native cleanup acknowledges detach.
  await page.evaluate(() => { (window as any).holdClose = true; });
  await sessions.click();
  await panel.locator('.terminal-detach').click();
  await page.waitForFunction(() => !!(window as any).releaseClose);
  await expect(panel.locator('.terminal-error')).toHaveCount(0);
  await page.evaluate(() => {
    (window as any).holdClose = false;
    (window as any).releaseClose();
  });
  await expect(panel.locator('.terminal-reattach')).toBeVisible();
  await expect(screen).toHaveCount(0);
  expect(await page.evaluate(key => sessionStorage.getItem(key), backend)).toBe('keep');
  expect(await launches()).toEqual([attach]);
  await panel.getByRole('button', { name: 'Minimize terminal' }).click();
  await panel.getByRole('button', { name: 'Restore terminal' }).click();
  await expect(panel.locator('.terminal-reattach')).toBeVisible();
  expect(await launches()).toEqual([attach]);
  await panel.locator('.terminal-reattach').click();
  await expect(screen).toBeVisible();
  expect(await launches()).toEqual([attach, attach]);

  await sessions.click();
  await panel.locator('.terminal-end-live').click();
  await expect(panel.locator('.terminal-confirm-end')).toBeVisible();
  expect((await calls()).filter(call => call.startsWith('end:'))).toEqual([]);
  await panel.locator('.terminal-confirm-end').click();
  await expect(panel).toBeHidden();
  expect((await calls()).filter(call => call.startsWith('end:'))).toEqual(['end:checkout-2:' + pinId]);
  expect(await page.evaluate(key => sessionStorage.getItem(key), backend)).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('git-khronos.terminal.pins.v1:/owned/terminal-pins'))).toBeNull();
});

test('a new background tab does not reuse a restored job name in the end prompt', async ({ page }) => {
  const { panel, sessions, screen, pinId, backend } = await backgroundTab(page);
  await page.reload();
  await expect(screen).toBeVisible();
  const tabs = panel.getByRole('tab');
  await expect(tabs).toHaveText(['Shell 2']);
  await sessions.click();
  await panel.locator('.terminal-new-live').click();
  await expect(panel.locator('.terminal-tab.live')).toHaveCount(2);
  await expect(tabs).toHaveText(['Shell 2', 'Shell 3']);
  await sessions.click();
  await panel.locator('.terminal-end-live').click();
  await expect(panel.locator('.terminal-sessions strong')).toHaveText('End Shell 3?');
  await panel.locator('.terminal-confirm-end').click();
  await expect(tabs).toHaveText(['Shell 2']);
  expect(await page.evaluate(key => sessionStorage.getItem(key), backend)).toBe('keep');
  await page.reload();
  await expect(screen).toBeVisible();
  await expect(tabs).toHaveText(['Shell 2']);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem(
    'git-khronos.terminal.pins.v1:/owned/terminal-pins')!).tabs[0].id)).toBe(pinId);
});

test('a refused repin prevents destructive detach and can retry on the same client', async ({ page }) => {
  const { panel, sessions, pin, screen, backend, launches } = await backgroundTab(page);
  const lifetime = () => page.evaluate(key => sessionStorage.getItem(key), backend);
  await pin.click();
  await expect.poll(lifetime).toBe('end-on-detach');
  await page.evaluate(() => { (window as any).refuseKeepAlive = true; });
  await pin.click();
  await sessions.click();
  await expect(panel.locator('.terminal-sessions')).toBeVisible();
  await expect(panel.locator('.terminal-detach')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Back to terminal' }).click();
  const retry = panel.getByRole('button', { name: 'Retry background mode' });
  await expect(retry).toBeVisible();
  await expect(panel.getByRole('alert')).toContainText('Quitting may stop this job');
  const warning = await panel.locator('.lifetime-warning').boundingBox();
  expect(warning!.y + warning!.height).toBeLessThanOrEqual((await screen.boundingBox())!.y);
  await retry.click();
  await expect(retry).toBeEnabled();
  expect(await lifetime()).toBe('end-on-detach');
  await page.evaluate(() => { (window as any).refuseKeepAlive = false; });
  await retry.click();
  await expect.poll(lifetime).toBe('keep');
  await expect(retry).toHaveCount(0);
  await expect(screen).toBeVisible();
  await sessions.click();
  await panel.locator('.terminal-detach').click();
  await expect(panel.locator('.terminal-reattach')).toBeVisible();
  expect(await lifetime()).toBe('keep');
  expect(await launches()).toHaveLength(2);
});

test('unpin and repin change the live client lifetime without replacing the process', async ({ page }) => {
  const { panel, pin, screen, calls, pinId, backend } = await backgroundTab(page);
  const host = panel.locator('.terminal-host.active');
  const client = await host.getAttribute('data-terminal-id');
  const savedFolder = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('git-khronos.terminal.pins.v1:/owned/terminal-pins')!).tabs[0].cwd);
  const oldFolder = '/owned/terminal-pins/old';
  const newFolder = '/owned/terminal-pins/new';
  await page.evaluate(path => sessionStorage.setItem('observedDirectory', path), oldFolder);
  await expect.poll(savedFolder).toBe(oldFolder);
  await pin.click();
  await expect(pin).not.toHaveClass(/pinned/);
  expect(await page.evaluate(key => sessionStorage.getItem(key), backend)).toBe('end-on-detach');
  expect(await page.evaluate(() => localStorage.getItem('git-khronos.terminal.pins.v1:/owned/terminal-pins'))).toBeNull();
  // The shell changed directory while unpinned, and is now silent.
  await page.evaluate(path => sessionStorage.setItem('observedDirectory', path), newFolder);
  await pin.click();
  await expect(pin).toHaveClass(/pinned/);
  expect(await page.evaluate(key => sessionStorage.getItem(key), backend)).toBe('keep');
  expect((await calls()).filter(call => !call.startsWith('state:'))).toEqual([
    'open_terminal:checkout-1', 'create:checkout-1:' + pinId,
    'pin:false:checkout-1:' + pinId, 'pin:true:checkout-1:' + pinId,
  ]);
  await expect.poll(savedFolder).toBe(newFolder);
  await expect(screen).toBeVisible();
  expect(await host.getAttribute('data-terminal-id')).toBe(client);
});

test('losing a live backend leaves a dormant pin and never implicitly repeats the launch', async ({ page }) => {
  const { panel, backend, launches, button, screen } = await backgroundTab(page);
  await page.evaluate(key => sessionStorage.removeItem(key), backend);
  await page.reload();
  await expect(panel.locator('.terminal-saved .terminal-live-ended')).toBeVisible();
  await expect(screen).toHaveCount(0);
  expect(await launches()).toEqual([]);
  await button('Start new shell').click();
  await expect(screen).toBeVisible();
  expect(await launches()).toEqual(['open_terminal:checkout-2']);
  await page.reload();
  await expect(button('Start new shell')).toBeVisible();
  expect(await launches()).toEqual([]);
});

test('forgetting an unavailable background pin confirms and retries cleanup without ending the job', async ({ page }) => {
  const { panel, button, calls, backend, pinId } = await backgroundTab(page);
  await button('Terminal history').click();
  await button('Keep 100 lines').click();
  await expect(panel.locator('.history-saved')).toBeVisible();
  await button('Back to terminal').click();
  await page.evaluate(() => sessionStorage.setItem('backendUnavailable', 'true'));
  await page.reload();
  await button('Forget saved tab…').click();
  await expect(panel.getByText(/session may still be running/)).toBeVisible();
  await button('Cancel').click();
  await expect(panel.locator('.terminal-live-unavailable')).toBeVisible();
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('git-khronos.terminal.pins.v1:/owned/terminal-pins') ?? 'null'));
  expect((await saved()).tabs[0]).toMatchObject({ id: pinId, background: true, historyLimit: 100 });
  await page.evaluate(() => { (window as any).refuseHistoryClear = true; });
  await panel.locator('.terminal-tab-close').click();
  await button('Forget saved tab').click();
  await expect(button('Retry closing terminal')).toBeVisible();
  expect((await saved()).tabs[0]).toMatchObject({ id: pinId, background: true, historyLimit: 'clear-pending' });
  await page.evaluate(() => { (window as any).refuseHistoryClear = false; });
  await button('Retry closing terminal').click();
  await button('Forget saved tab').click();
  await expect(panel).toHaveCount(0);
  expect(await saved()).toBeNull();
  expect(await page.evaluate(key => sessionStorage.getItem(key), backend)).toBe('keep');
  expect(await page.evaluate(id => sessionStorage.getItem('test-history:' + id), pinId)).toBeNull();
  expect(await calls()).toEqual(['state:checkout-2:' + pinId]);
});

for (const failure of ['backendUnavailable', 'failAttach'] as const) {
  test(`${failure}: recovery requires an explicit retry and never starts a duplicate`, async ({ page }) => {
    const { panel, button, screen, launches, pinId } = await backgroundTab(page);
    await page.evaluate(key => sessionStorage.setItem(key, 'true'), failure);
    await page.reload();
    const attach = 'attach:checkout-2:' + pinId;
    const attempts = failure === 'failAttach' ? [attach] : [];
    if (failure === 'failAttach') {
      await expect(panel.locator('.terminal-error')).toBeVisible();
      await button('Dismiss').click();
    }
    await expect(panel.locator('.terminal-live-unavailable')).toBeVisible();
    await expect(screen).toHaveCount(0);
    expect(await launches()).toEqual(attempts);
    await page.evaluate(key => sessionStorage.removeItem(key), failure);
    await button('Check again').click();
    await expect(panel.locator('.terminal-reattach')).toBeVisible();
    expect(await launches()).toEqual(attempts);
    await panel.locator('.terminal-reattach').click();
    await expect(screen).toBeVisible();
    expect(await launches()).toEqual([...attempts, attach]);
  });
}

test('close all ends only the current checkout even with an identical pin ID elsewhere', async ({ page }) => {
  const { panel, sessions, screen, button, pinId, calls } = await backgroundTab(page);
  await page.evaluate(id => {
    const key = 'git-khronos.terminal.pins.v1:';
    const pins = JSON.parse(localStorage.getItem(key + '/owned/terminal-pins')!);
    pins.tabs[0].cwd = '/owned/second';
    localStorage.setItem(key + '/owned/second', JSON.stringify(pins));
    sessionStorage.setItem('backend:/owned/second:' + id, 'keep');
    const workspaces = JSON.parse(localStorage.getItem('git-khronos.workspaces.v1')!);
    workspaces[0].repositoryPaths.push('/owned/second');
    localStorage.setItem('git-khronos.workspaces.v1', JSON.stringify(workspaces));
  }, pinId);
  await page.reload();
  await expect(screen).toBeVisible();
  await button('New terminal tab').click();
  await expect(panel.getByRole('tab')).toHaveCount(2);
  await sessions.click();
  await panel.locator('.terminal-close-all').click();
  await expect(panel.locator('.terminal-confirm-all')).toBeVisible();
  expect((await calls()).filter(call => call.startsWith('end:'))).toEqual([]);
  await panel.locator('.terminal-confirm-all').click();
  await expect(panel).toBeHidden();
  expect((await calls()).filter(call => call.startsWith('end:'))).toEqual(['end:checkout-2:' + pinId]);
  expect((await calls()).some(call => call.includes('second-2'))).toBe(false);
  expect(await page.evaluate(id => [
    localStorage.getItem('git-khronos.terminal.pins.v1:/owned/terminal-pins'),
    sessionStorage.getItem('backend:/owned/second:' + id),
  ], pinId)).toEqual([null, 'keep']);
  await page.locator('.repo-tab-main').filter({ hasText: 'second' }).click();
  await expect(screen).toBeVisible();
  expect((await calls()).filter(call => call.startsWith('attach:'))).toEqual([
    'attach:checkout-2:' + pinId, 'attach:second-2:' + pinId,
  ]);
});

test('pinned names survive shell titles, restart and fresh launch without storing commands', async ({ page }) => {
  const { panel, button } = await savedCheckout(page);
  const sessions = panel.locator('.terminal-sessions-button:visible');
  const name = panel.getByRole('textbox', { name: 'Pinned tab name' });
  const title = () => panel.evaluate(element => new Promise<void>(resolve => {
    (window as any).ng.getComponent(element).activeTab().terminal.write('\x1b]2;private command\x07', resolve);
  }));
  await button('Pin bash 1').click();
  await title();
  await sessions.click();
  await expect(name).toHaveValue('bash 1');
  await name.fill('  API   logs  ');
  await name.press('Enter');
  await expect(button('Unpin API logs')).toBeVisible();
  await title();
  await expect(button('Unpin API logs')).toBeVisible();
  const saved = () => page.evaluate(() => localStorage.getItem('git-khronos.terminal.pins.v1:/owned/terminal-pins')!);
  expect(await saved()).not.toContain('private command');
  const before = await saved();
  await page.reload();
  await expect(button('Unpin API logs')).toBeVisible();
  await expect(panel.locator('.xterm')).toHaveCount(0);
  await sessions.click();
  await name.fill('discarded');
  await name.press('Escape');
  expect(await saved()).toBe(before);
  await button('Start new shell').click();
  await expect(panel.locator('.xterm-screen')).toBeVisible();
  await title();
  await expect(button('Unpin API logs')).toBeVisible();
  await sessions.click();
  await button('Use automatic name').click();
  await expect(button('Unpin bash 1')).toBeVisible();
  expect(await saved()).not.toContain('API logs');
});

test('pinned names reject blank or conflicting labels and can retry a refused save', async ({ page }) => {
  const { panel, button } = await savedCheckout(page);
  await button('Pin bash 1').click();
  await button('New terminal tab').click();
  await button('Pin bash 2').click();
  await panel.locator('.terminal-sessions-button:visible').click();
  const name = panel.getByRole('textbox', { name: 'Pinned tab name' });
  await name.fill('   ');
  await button('Save name').click();
  await expect(panel.getByText('Enter a tab name.')).toBeVisible();
  await name.fill('bash  1');
  await button('Save name').click();
  await expect(panel.getByText(/Choose a different name/)).toBeVisible();
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith('git-khronos.terminal.pins.v1:')) {
        Storage.prototype.setItem = save;
        throw new Error('Storage unavailable');
      }
      save.call(this, key, value);
    };
  });
  await name.fill('Tests');
  await button('Save name').click();
  await expect(panel.getByText(/Could not save this name/)).toBeVisible();
  await expect(button('Unpin bash 2')).toBeVisible();
  await button('Save name').click();
  await expect(button('Unpin Tests')).toBeVisible();
  await page.reload();
  await expect(button('Unpin Tests')).toBeVisible();
  await expect(button('Unpin bash 1')).toBeVisible();
});

test('Windows history is independent of tmux and restores output without starting a shell', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'Win32' }));
  const { button, panel, calls } = await savedCheckout(page);
  await panel.locator('.terminal-sessions-button:visible').click();
  await expect(button('Start new background tab')).toHaveCount(0);
  await button('Back to terminal').click();
  await button('Pin bash 1').click();
  await button('Terminal history').click();
  await expect(button('Keep 100 lines')).toBeVisible();
  await expect(panel.getByText(/protected by your Windows account/)).toBeVisible();
  await button('Keep 100 lines').click();
  await expect(panel.locator('.history-saved')).toBeVisible();
  await button('Back to terminal').click();
  await panel.evaluate(element => new Promise<void>(resolve => {
    (window as any).ng.getComponent(element).activeTab().terminal.write('previous output', resolve);
  }));
  await button('Terminal history').click();
  await expect(panel.locator('.history-lines')).toContainText('previous output');
  await page.reload();
  await button('Terminal history').click();
  await expect(panel.locator('.history-lines')).toContainText('previous output');
  await button('Clear and turn off').click();
  await expect(button('Keep 100 lines')).toBeEnabled();
  expect((await calls()).filter(call => call.startsWith('open_terminal:'))).toEqual([]);
});
