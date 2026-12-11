import { expect, test } from '@playwright/test';

test('support diagnostics copy only allowlisted metadata and remain selectable on failure', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.commit-row').first()).toBeVisible();
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.systemInfo.update((info: any) => ({ ...info, appVersion: '0.2.0', gitVersion: '2.39.5 /private/git-build',
      minimumGitVersion: '2.39.0', gitSupported: true, windowsSubsystemForLinux: true, stashHunkAvailable: true }));
    git.activityLogs.set([{
      id: 'secret-entry', repositoryId: null, timestamp: Date.now(), description: 'Private work at /private/project',
      detail: 'https://private.example/repo', status: 'error', durationMs: null,
    }]);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (value: string) => { (window as any).__diagnosticsClipboard = value; },
    } });
  });
  await page.locator('.activity-status').click();
  const drawer = page.getByRole('region', { name: 'Activity logs' });
  await drawer.getByText('Support diagnostics', { exact: true }).click();
  const summary = drawer.getByRole('textbox', { name: 'Support diagnostic summary' });
  const copy = drawer.getByRole('button', { name: 'Copy diagnostic summary' });
  await expect(summary).toHaveValue(/Runtime: WSL\nGit: 2\.39\.5\nMinimum Git: 2\.39\.0/);
  await copy.click();
  await expect(drawer.getByRole('status')).toHaveText('Diagnostic summary copied.');
  const copied = await page.evaluate(() => (window as any).__diagnosticsClipboard);
  expect(copied).toBe(await summary.inputValue());
  expect(copied).not.toMatch(/private|secret-entry/);
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('Denied'); }; });
  await copy.click();
  await expect(drawer.getByRole('status')).toContainText('selected for manual copy');
  await expect(summary).toBeFocused();
  expect(await summary.evaluate((field: HTMLTextAreaElement) => field.selectionEnd - field.selectionStart)).toBe(copied.length);
});

for (const reading of [false, true]) {
  test(`concurrent ${reading ? 'read and stage' : 'stage and unstage'} preserve their own activity descriptions`, async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.commit-row').first()).toBeVisible();
    const descriptions = await page.evaluate(async reading => {
      const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
      const repository = git.repository();
      git.activityLogs.set([]);
      git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
      const finish: Record<string, (value?: unknown) => void> = {};
      (window as any).__TAURI_INTERNALS__ = { invoke: (command: string) => command === 'refresh_repository_status'
        ? Promise.resolve(repository.status) : new Promise(resolve => { finish[command] = resolve; }) };
      const first = reading
        ? git.run('Reading metadata…', async () => { await new Promise(resolve => { finish['read'] = resolve; }); }, repository.id)
        : git.stagePath('first.txt');
      const second = reading ? git.stagePath('second.txt') : git.unstagePath('second.txt');
      // Deliver both replies in the same turn, allowing their continuations to
      // interleave before the log entries are finalized.
      if (reading) { finish['read'](); finish['stage_path'](repository.status); }
      else { finish['stage_path'](repository.status); finish['unstage_path'](repository.status); }
      await Promise.all([first, second]);
      return git.activityLogs().map((entry: any) => ({ description: entry.description, status: entry.status }));
    }, reading);
    expect(descriptions).toEqual([
      { description: reading ? 'Reading metadata' : 'File staged', status: 'success' },
      { description: reading ? 'File staged' : 'File unstaged', status: 'success' },
    ]);
  });
}
