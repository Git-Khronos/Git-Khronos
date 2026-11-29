import { expect, test } from '@playwright/test';

const contexts = [
  { label: 'native Linux (default)', platform: 'Linux x86_64', native: true, linuxAliases: false },
  { label: 'native Linux (graphics compatibility)', platform: 'Linux x86_64', native: true, linuxAliases: true },
  { label: 'Linux browser preview', platform: 'Linux x86_64', native: false, linuxAliases: false },
  { label: 'native Windows', platform: 'Win32', native: true, linuxAliases: false },
  { label: 'native macOS', platform: 'MacIntel', native: true, linuxAliases: false },
] as const;

for (const context of contexts) {
  test(`bootstraps the expected font stack for ${context.label}`, async ({ page }) => {
    // These are browser fixtures, not native timing or glyph coverage tests.
    // Hold system_info so the font policy cannot depend on a native reply.
    await page.addInitScript(({ platform, native, linuxAliases }) => {
      Object.defineProperty(navigator, 'platform', { value: platform });
      const shell = window as Window & {
        isTauri?: boolean;
        __gkCompatibilityFonts?: boolean;
        __TAURI_INTERNALS__?: { invoke: (command: string) => Promise<unknown> };
      };
      shell.isTauri = native;
      shell.__gkCompatibilityFonts = linuxAliases || !native;
      if (native) {
        shell.__TAURI_INTERNALS__ = {
          invoke: (command) => command === 'system_info' ? new Promise(() => undefined) : Promise.resolve(null),
        };
      }
    }, context);
    await page.goto('/?welcome-preview');
    await expect(page.locator('gk-app')).toBeAttached();

    const fonts = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return {
        ui: style.getPropertyValue('--font-ui').trim(),
        mono: style.getPropertyValue('--font-mono').trim(),
      };
    });
    if (context.linuxAliases) {
      expect(fonts).toEqual({ ui: 'sans-serif', mono: 'monospace' });
    } else {
      expect(fonts.ui).toMatch(/^Inter,/);
      expect(fonts.mono).toContain('Consolas');
    }
  });
}
