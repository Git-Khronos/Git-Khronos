import { expect, test } from '@playwright/test';

test('display changes remeasure automatic zoom without replacing the selected multiplier', async ({ page }) => {
  await page.goto('/');
  const zoom = page.getByRole('combobox', { name: 'Interface zoom', exact: true });
  await zoom.selectOption('125');
  await page.evaluate(() => {
    const w = window as any;
    const git = w.ng.getComponent(document.querySelector('gk-app')).git;
    const info = git.systemInfo();
    const callbacks = new Map<number, () => void>();
    let width = 1920, height = 1080, reads = 0, id = 0;
    Object.defineProperties(screen, {
      width: { configurable: true, get: () => { reads++; return width; } },
      height: { configurable: true, get: () => height },
    });
    let notify: (() => void) | undefined;
    let removed = false;
    w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
    w.__TAURI_INTERNALS__ = {
      transformCallback: (callback: () => void) => { callbacks.set(++id, callback); return id; },
      invoke: async (command: string, args: any) => {
        if (command === 'plugin:event|listen') {
          if (args.event === 'wsl-display-changed') notify = callbacks.get(args.handler);
          return args.handler;
        }
        if (command === 'plugin:event|unlisten' && args.event === 'wsl-display-changed') removed = true;
        return null;
      },
    };
    w.__display = {
      ready: () => !!notify && reads > 0,
      burst: () => { width = 3840; height = 2160; reads = 0; notify!(); notify!(); notify!(); },
      reads: () => reads,
      leave: () => git.systemInfo.set(info),
      removed: () => removed,
      stale: () => { width = 1920; height = 1080; reads = 0; notify!(); },
    };
    git.systemInfo.set({ ...info, appVersion: 'display fixture', windowsSubsystemForLinux: true });
  });
  await expect.poll(() => page.evaluate(() => (window as any).__display.ready())).toBe(true);
  await page.evaluate(() => (window as any).__display.burst());
  await expect(zoom).toHaveAttribute('data-auto-zoom', '175');
  expect(await page.evaluate(() => (window as any).__display.reads())).toBe(1);
  await expect(zoom).toHaveValue('125');
  await page.evaluate(() => (window as any).__display.leave());
  await expect.poll(() => page.evaluate(() => (window as any).__display.removed())).toBe(true);
  await page.evaluate(async () => {
    (window as any).__display.stale();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  expect(await page.evaluate(() => (window as any).__display.reads())).toBe(0);
});
