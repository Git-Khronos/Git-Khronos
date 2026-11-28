import { expect, test, type Page } from '@playwright/test';

async function setup(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('#unstaged-files-list')).toBeVisible();
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
    const base = git.repository();
    const template = base.commits[0];
    const oids = ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40)];
    const commits = oids.map((oid, index) => ({ ...template, oid, shortOid: oid.slice(0, 7),
      summary: `Linear ${index}`, parents: oids[index + 1] ? [oids[index + 1]] : [] }));
    git.repositories.update((items: any[]) => items.map(item => item.id === base.id
      ? { ...item, path: "/owned/checkout 'kernel' $source", headOid: oids[0], commits } : item));
    const repository = git.repository();
    app.commitMessage.set('Keep the unrelated draft');
    const importRequest = { file: '/owned/series.mbox', bytes: 900, fingerprint: 'e'.repeat(40),
      headOid: repository.headOid, branch: 'refs/heads/main', count: 2 };
    const fixture = {
      repository, calls: [] as any[], selectedFile: '/owned/series.mbox' as string | null,
      destination: '/owned/out.mbox' as string | null, refused: false, stop: false, importRequest,
      holdSave: false, dryRunRefused: false, finishSave: null as ((value: string | null) => void) | null,
      setActive(active: boolean) {
        const repo = git.repositories().find((item: any) => item.id === repository.id);
        repo.status = { ...repo.status, mailPatchInProgress: active };
      },
    };
    (window as any).__mail = fixture;
    (window as any).__TAURI_INTERNALS__ = { invoke: (command: string, args: any) => {
      fixture.calls.push({ command, args });
      if (command === 'plugin:dialog|open') return Promise.resolve(fixture.selectedFile);
      if (command === 'plugin:dialog|save') return fixture.holdSave
        ? new Promise(resolve => { fixture.finishSave = resolve; }) : Promise.resolve(fixture.destination);
      if (command === 'review_mail_patch_export') {
        return Promise.resolve({ request: { oids: args.oids, bytes: 1234, fingerprint: 'f'.repeat(40), submissionVersion: args.submissionVersion, requestForComments: args.requestForComments, coverLetter: args.coverLetter, revisionNotes: args.revisionNotes, recipients: args.recipients, inReplyTo: args.inReplyTo?.replace(/^<|>$/g, '') },
          baseCommit: 'b'.repeat(40), commits: args.oids.map((oid: string, index: number) => ({ oid, authorName: 'A', authorEmail: 'a@example.test',
            subject: `Subject ${index}`, root: false, empty: index === 0, hasSignOff: index !== 0 })) });
      }
      if (command === 'prepare_system_mail_delivery') return Promise.resolve({
        token: 'one-time-owned-review', envelope: { sender: args.sender, ...args.request.recipients,
          messages: [{ filename: '0001.patch', subject: '[PATCH] Fixture' }] },
      });
      if (command === 'confirm_system_mail_delivery') return Promise.resolve(1);
      if (command === 'discard_mail_delivery_review') return Promise.resolve(true);
      if (command === 'dry_run_mail_delivery' && fixture.dryRunRefused) return Promise.reject({
        message: 'Git could not complete a bounded send-email dry run. Nothing was sent.',
      });
      if (command === 'review_mail_delivery_envelope' || command === 'dry_run_mail_delivery') return Promise.resolve({
        sender: args.sender, ...args.request.recipients,
        messages: [{ filename: '0001.patch', subject: '[PATCH] Fixture' }],
      });
      if (command === 'preview_mail_patch_message') return Promise.resolve({
        filename: args.messageIndex === 0 ? '0000-cover-letter.patch' : '0001.patch',
        text: args.messageIndex === 0 ? 'Subject: [PATCH 0/1] Cover example' : 'Subject: [PATCH 1/1] Patch example\n+<not markup>',
        bytes: args.messageIndex === 0 ? 32 : 100000,
        truncated: args.messageIndex !== 0, lossy: args.messageIndex !== 0,
      });
      if (command === 'compare_mail_patch_revisions') return Promise.resolve('1:  old ! 1:  new Refine the fixture');
      if (command === 'suggest_kernel_mail_recipients') return Promise.resolve({
        report: 'Maintainer <m@example.test> (maintainer:Example)\nlist@example.test (open list:Example)',
        addresses: ['m@example.test', 'list@example.test'],
      });
      if (command === 'check_kernel_mail_patches') return Promise.resolve({ clean: false, findings: 'WARNING: fixture patch' });
      if (command === 'check_mail_patch_whitespace') return Promise.resolve({ clean: false, findings: 'assets/file:2: trailing whitespace.' });
      if (command === 'export_mail_patch') return Promise.resolve(1234);
      if (command === 'export_mail_patch_files') return Promise.resolve(2);
      if (command === 'review_mail_patch_import') {
        if (fixture.refused) return Promise.reject({ kind: 'mailPatchRefused', message: 'Commit or stash tracked changes before applying mail patches.' });
        return Promise.resolve({ request: importRequest, patches: [
          { authorName: 'Ada', authorEmail: 'ada@example.test', subject: 'First change', empty: false },
          { authorName: 'Lin', authorEmail: 'lin@example.test', subject: 'Empty note', empty: true },
        ] });
      }
      if (command === 'import_mail_patch') {
        if (fixture.stop) {
          fixture.setActive(true);
          return Promise.resolve({ stopped: true, current: 2, total: 2, message: 'Patch is empty.', recoveryRef: 'refs/git-khronos/recovery/mail' });
        }
        return Promise.resolve({ stopped: false, current: null, total: null, message: '', recoveryRef: 'refs/git-khronos/recovery/mail' });
      }
      if (command === 'control_mail_patch') {
        fixture.setActive(false);
        return Promise.resolve({ stopped: false, current: null, total: null, message: fixture.controlMessage ?? '', recoveryRef: null });
      }
      if (['refresh_repository', 'refresh_repository_metadata', 'refresh_repository_status'].includes(command)) {
        const repo = git.repositories().find((item: any) => item.id === args.repoId);
        if (!repo) return Promise.reject(new Error('Unknown mail fixture repository'));
        return Promise.resolve(command === 'refresh_repository_status' ? repo.status : repo);
      }
      return Promise.reject(new Error(`Unexpected ${command}`));
    } };
  });
  await page.getByRole('button', { name: 'Preferences', exact: true }).click();
  await page.getByRole('dialog', { name: 'Preferences' }).getByRole('tab', { name: /^Git/ }).click();
  await expect(page.locator('gk-mail-patch-panel')).toBeVisible();
  await page.locator('gk-mail-patch-panel summary').click();
}

const calls = (page: Page, command: string) =>
  page.evaluate(name => (window as any).__mail.calls.filter((call: any) => call.command === name), command);

test('export reviews consecutive HEAD commits oldest first, then saves the exact reviewed series', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  const count = panel.getByLabel('Number of commits ending at HEAD');
  await count.fill('2');
  await count.press('Enter');
  await count.blur();
  const list = panel.getByRole('list', { name: 'Commits to export' }).locator('li');
  await expect(list).toHaveCount(2);
  await panel.getByRole('button', { name: 'Review series' }).click();
  const review = panel.getByRole('region', { name: 'Mail-patch export review' });
  await expect(review).toBeFocused();
  await expect(review).toContainText('Base commit: ' + 'b'.repeat(40));
  await expect(review).toContainText('Git am will stop on it');
  const signOffs = review.getByRole('list', { name: 'Patch sign-offs' });
  await expect(signOffs.getByRole('listitem')).toHaveText(['Subject 0 — No sign-off trailer', 'Subject 1 — Sign-off present']);
  const [reviewCall] = await calls(page, 'review_mail_patch_export');
  const head = await page.evaluate(() => (window as any).__mail.repository.headOid);
  expect(reviewCall.args.oids).toHaveLength(2);
  expect(reviewCall.args.oids[1]).toBe(head);
  await review.getByRole('button', { name: 'Save series…' }).click();
  await expect(panel.getByRole('status')).toContainText('Saved 2 patches (1234 bytes) to /owned/out.mbox');
  const [exportCall] = await calls(page, 'export_mail_patch');
  expect(exportCall.args.request.oids).toEqual(reviewCall.args.oids);
  await page.getByRole('button', { name: 'Close preferences' }).click();
  await expect(page.getByLabel('Commit summary', { exact: true })).toHaveValue('Keep the unrelated draft');
});

test('picks a known base directly and retires its review when the HEAD range changes', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  const base = panel.getByLabel('Start after base commit');
  await base.selectOption({ label: 'c'.repeat(12) + ' — ' + await page.evaluate(() => {
    return (window as any).__mail.repository.commits[2].subject;
  }) });
  await expect(panel.getByLabel('Number of commits ending at HEAD')).toHaveValue('2');
  await panel.getByRole('button', { name: 'Review series' }).click();
  const review = panel.getByRole('region', { name: 'Mail-patch export review' });
  await expect(review).toBeVisible();
  expect((await calls(page, 'review_mail_patch_export'))[0].args.oids).toEqual(['b'.repeat(40), 'a'.repeat(40)]);
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.repositories.update((items: any[]) => items.map(item => item.id === git.activeRepositoryId()
      ? { ...item, headOid: 'b'.repeat(40) } : item));
  });
  await expect(review).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Save series…' })).toHaveCount(0);
  expect(await calls(page, 'export_mail_patch')).toHaveLength(0);
});

for (const separate of [false, true]) {
  test(`rejects a stale ${separate ? 'separate-message' : 'mailbox'} destination after HEAD moves while the picker is open`, async ({ page }) => {
    await setup(page);
    await page.evaluate(() => { (window as any).__mail.holdSave = true; });
    const panel = page.locator('gk-mail-patch-panel');
    if (separate) await panel.getByLabel('Format for email submission').check();
    await panel.getByRole('button', { name: 'Review series' }).click();
    const review = panel.getByRole('region', { name: 'Mail-patch export review' });
    await review.getByRole('button', { name: separate ? 'Save separate patches…' : 'Save series…' }).click();
    await expect.poll(() => calls(page, 'plugin:dialog|save')).toHaveLength(1);
    await page.evaluate(() => {
      const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
      git.repositories.update((items: any[]) => items.map(item => item.id === git.activeRepositoryId()
        ? { ...item, headOid: 'b'.repeat(40) } : item));
    });
    await expect(review).toHaveCount(0);
    await page.evaluate(() => (window as any).__mail.finishSave('/owned/stale-export'));
    await expect(panel.getByRole('alert')).toContainText('The selected patch series changed while choosing a destination. Nothing was written.');
    expect(await calls(page, 'export_mail_patch')).toHaveLength(0);
    expect(await calls(page, 'export_mail_patch_files')).toHaveLength(0);
    await page.evaluate(() => {
      const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
      git.repositories.update((items: any[]) => items.map(item => item.id === git.activeRepositoryId()
        ? { ...item, headOid: 'a'.repeat(40) } : item));
    });
    await expect(review).toHaveCount(0);
  });
}

test('honors a confirmed destination when the chooser dismisses Preferences without changing checkout', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => { (window as any).__mail.holdSave = true; });
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  await panel.getByLabel('Cover letter (optional)').fill('Subject\n\nBody');
  await panel.getByRole('button', { name: 'Review series' }).click();
  await panel.getByRole('button', { name: 'Save separate patches…' }).click();
  await expect.poll(() => calls(page, 'plugin:dialog|save')).toHaveLength(1);
  await page.getByRole('button', { name: 'Close preferences' }).click();
  await expect(panel).toHaveCount(0);
  await page.evaluate(() => (window as any).__mail.finishSave('/owned/confirmed-output'));
  await expect.poll(() => calls(page, 'export_mail_patch_files')).toEqual([expect.objectContaining({
    args: expect.objectContaining({ destination: '/owned/confirmed-output', request: expect.objectContaining({ fingerprint: 'f'.repeat(40) }) }),
  })]);
  await page.getByRole('button', { name: 'Preferences', exact: true }).click();
  await page.getByRole('dialog', { name: 'Preferences' }).getByRole('tab', { name: /^Git/ }).click();
  await panel.locator('summary').first().click();
  await panel.getByText('Preview delivery with git send-email', { exact: true }).click();
  await expect(panel.getByLabel('Send-email dry-run command')).toContainText('/owned/confirmed-output/0000-cover-letter.patch');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { (window as any).__mail.copied = text; } },
    });
  });
  await panel.getByRole('button', { name: 'Copy patch folder path' }).click();
  await expect(panel.getByText('Copied patch folder path.', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__mail.copied)).toBe('/owned/confirmed-output');
});

test('reviews an explicit submission version, then invalidates the review when it changes', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  const version = panel.getByLabel('Patch series version');
  await version.fill('2');
  await version.blur();
  await panel.getByRole('button', { name: 'Review series' }).click();
  const review = panel.getByRole('region', { name: 'Mail-patch export review' });
  await expect(review).toContainText('Email submission format · version 2');
  expect((await calls(page, 'review_mail_patch_export'))[0].args.submissionVersion).toBe(2);
  await version.fill('3');
  await version.blur();
  await expect(review).toHaveCount(0);
  await panel.getByRole('button', { name: 'Review series' }).click();
  await review.getByRole('button', { name: 'Save series…' }).click();
  const [saveCall] = await calls(page, 'export_mail_patch');
  expect(saveCall.args.request.submissionVersion).toBe(3);
});

test('reviews RFC intent and invalidates the review if that intent changes', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  const rfc = panel.getByLabel('Request comments instead of application (RFC)');
  await expect(rfc).not.toBeChecked();
  await rfc.check();
  await panel.getByRole('button', { name: 'Review series' }).click();
  const review = panel.getByLabel('Mail-patch export review');
  await expect(review).toContainText('RFC PATCH');
  const [request] = await calls(page, 'review_mail_patch_export');
  expect(request.args.requestForComments).toBe(true);
  await rfc.uncheck();
  await expect(review).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Save separate patches…' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Review series' }).click();
  await expect(review).not.toContainText('RFC PATCH');
  expect((await calls(page, 'review_mail_patch_export'))[1].args.requestForComments).toBeNull();
});

test('reviews single-patch revision notes and invalidates the review when they change', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  const notes = panel.getByLabel('Single-patch revision notes (optional)');
  await expect(notes).toHaveCount(0);
  await panel.getByLabel('Number of commits ending at HEAD').fill('1');
  const version = panel.getByLabel('Patch series version');
  await version.fill('2');
  await version.press('Tab');
  await notes.fill('Changes in v2:\n- Address review feedback.');
  const button = panel.getByRole('button', { name: 'Review series' });
  await button.click();
  const reviewed = panel.getByRole('region', { name: 'Mail-patch export review' });
  await expect(reviewed).toContainText('Address review feedback.');
  const [review] = await calls(page, 'review_mail_patch_export');
  expect(review.args.revisionNotes).toBe('Changes in v2:\n- Address review feedback.');
  await notes.fill('Changes in v2:\n- Add a regression test.');
  await expect(reviewed).toHaveCount(0);
  await panel.getByLabel('Cover letter (optional)').fill('Cover\n\nChanges.');
  await expect(notes).toHaveCount(0);
  await expect(panel.getByText(/Draft revision notes are kept but not included/)).toBeVisible();
  await button.click();
  await expect(reviewed).toBeVisible();
  expect((await calls(page, 'review_mail_patch_export'))[1].args.revisionNotes).toBeNull();
});

test('reviews and saves the exact cover letter with the patch series', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  const input = panel.getByLabel('Cover letter (optional)');
  const draft = 'Subsystem improvement\n\nOverview.\n\nChanges in v2:\n- Explained scope.';
  await input.fill(draft);
  await panel.getByRole('button', { name: 'Review series' }).click();
  const review = panel.getByRole('region', { name: 'Mail-patch export review' });
  await expect(review.locator('pre')).toHaveText(draft);
  await input.fill(draft + '\n- Added a test.');
  await expect(review).toHaveCount(0);
  await panel.getByRole('button', { name: 'Review series' }).click();
  await review.getByRole('button', { name: 'Save series…' }).click();
  const [saveCall] = await calls(page, 'export_mail_patch');
  expect(saveCall.args.request.coverLetter).toBe(draft + '\n- Added a test.');
});

test('saves separate reviewed submission messages without invoking mailbox export', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  await panel.getByLabel('Cover letter (optional)').fill('Title\n\nMessage');
  await panel.getByRole('button', { name: 'Review series' }).click();
  await page.evaluate(() => {
    (window as any).__mail.destination = "/owned/patch 'test' $series";
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { (window as any).__mail.copied = text; } },
    });
  });
  await panel.getByRole('button', { name: 'Save separate patches…' }).click();
  await expect(panel.getByRole('status')).toContainText('Saved 2 message files');
  const [save] = await calls(page, 'export_mail_patch_files');
  expect(save.args.request.coverLetter).toBe('Title\n\nMessage');
  expect(await calls(page, 'export_mail_patch')).toHaveLength(0);
  await panel.getByText('Preview delivery with git send-email', { exact: true }).click();
  const handoff = panel.getByLabel('Send-email dry-run command');
  const quoted = `'/owned/patch '"'"'test'"'"' $series`;
  const checkout = `'/owned/checkout '"'"'kernel'"'"' $source'`;
  const expected = `git -C ${checkout} send-email --dry-run --no-format-patch --confirm=never ${quoted}/0000-cover-letter.patch' ${quoted}/0001.patch'`;
  await expect(handoff).toHaveText(expected);
  await panel.getByRole('button', { name: 'Copy dry-run command' }).click();
  await expect(panel.getByText('Copied dry-run command.', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__mail.copied)).toBe(expected);
});

test('shows a saved Windows-style folder without proposing a POSIX command', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => { (window as any).__mail.destination = String.raw`C:\fixture\patch series`; });
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  await panel.getByLabel('Cover letter (optional)').fill('Cover\n\nBody');
  await panel.getByRole('button', { name: 'Review series' }).click();
  await panel.getByRole('button', { name: 'Save separate patches…' }).click();
  await expect(panel.getByRole('button', { name: 'Copy patch folder path' })).toBeVisible();
  await expect(panel.getByText('Preview delivery with git send-email', { exact: true })).toHaveCount(0);
  await expect(panel).toContainText(String.raw`C:\fixture\patch series`);
});

test('compares the reviewed patch series with explicit previous commit IDs', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByRole('button', { name: 'Review series' }).click();
  await panel.getByText('Compare with previous patch series', { exact: true }).click();
  const compare = panel.getByRole('button', { name: 'Compare patch revisions' });
  await expect(compare).toBeDisabled();
  await panel.getByRole('button', { name: 'Use current base' }).click();
  await expect(panel.getByLabel('Previous base commit ID')).toHaveValue('b'.repeat(40));
  await panel.getByLabel('Previous base commit ID').fill('d'.repeat(40));
  const previousTip = panel.getByLabel('Previous tip commit ID');
  await previousTip.fill('e'.repeat(40));
  await compare.click();
  await expect(panel.getByLabel('Patch revision comparison')).toContainText('Refine the fixture');
  const [call] = await calls(page, 'compare_mail_patch_revisions');
  expect(call.args).toMatchObject({ previousBase: 'd'.repeat(40), previousTip: 'e'.repeat(40), request: { fingerprint: 'f'.repeat(40) } });
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { (window as any).__mail.copied = text; } },
    });
  });
  await panel.getByRole('button', { name: 'Copy range comparison' }).click();
  await expect(panel.getByText('Copied patch revision comparison.', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__mail.copied)).toBe('1:  old ! 1:  new Refine the fixture');
  await previousTip.fill('f'.repeat(40));
  await expect(panel.getByLabel('Patch revision comparison')).toHaveCount(0);
  expect(await calls(page, 'export_mail_patch')).toHaveLength(0);
});

test('captures previous range endpoints from saved branches as immutable commit IDs', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.repositories.update((items: any[]) => items.map(item => item.id === git.activeRepositoryId()
      ? { ...item, branches: [...item.branches, { fullName: 'refs/heads/topic-v1', name: 'topic-v1',
        oid: 'e'.repeat(40), current: false, remote: false }, { fullName: 'refs/heads/base-v1', name: 'base-v1',
        oid: 'd'.repeat(40), current: false, remote: false }] } : item));
  });
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByRole('button', { name: 'Review series' }).click();
  await panel.getByText('Compare with previous patch series', { exact: true }).click();
  await panel.getByLabel('Previous base from a saved ref').selectOption({ label: 'Branch: base-v1' });
  await panel.getByLabel('Previous tip from a saved ref').selectOption({ label: 'Branch: topic-v1' });
  await expect(panel.getByLabel('Previous base commit ID')).toHaveValue('d'.repeat(40));
  await expect(panel.getByLabel('Previous tip commit ID')).toHaveValue('e'.repeat(40));
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.repositories.update((items: any[]) => items.map(item => item.id === git.activeRepositoryId()
      ? { ...item, branches: item.branches.map((branch: any) => ['topic-v1', 'base-v1'].includes(branch.name)
        ? { ...branch, oid: 'f'.repeat(40) } : branch) } : item));
  });
  await panel.getByRole('button', { name: 'Compare patch revisions' }).click();
  const [comparison] = await calls(page, 'compare_mail_patch_revisions');
  expect(comparison.args.previousBase).toBe('d'.repeat(40));
  expect(comparison.args.previousTip).toBe('e'.repeat(40));
});

test('checks whitespace on the reviewed patches without saving or submitting', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByRole('button', { name: 'Review series' }).click();
  await panel.getByRole('button', { name: 'Check patch whitespace' }).click();
  await expect(panel.getByRole('status')).toContainText('Git found whitespace issues.');
  await expect(panel.getByLabel('Patch whitespace findings')).toContainText('assets/file:2: trailing whitespace.');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { (window as any).__mail.copied = text; } },
    });
  });
  await panel.getByRole('button', { name: 'Copy whitespace findings' }).click();
  await expect(panel.getByText('Copied whitespace findings.', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__mail.copied)).toBe('assets/file:2: trailing whitespace.');
  const [call] = await calls(page, 'check_mail_patch_whitespace');
  expect(call.args.request.fingerprint).toBe('f'.repeat(40));
  expect(await calls(page, 'export_mail_patch')).toHaveLength(0);
  await panel.getByRole('button', { name: 'Review series' }).click();
  await expect(panel.getByLabel('Patch whitespace findings')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Copy whitespace findings' })).toHaveCount(0);
});

test('kernel checkpatch is opt-in for the reviewed series and consumes consent', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  await panel.getByRole('button', { name: 'Review series' }).click();
  await panel.getByText('Linux kernel submission checks', { exact: true }).click();
  const run = panel.getByRole('button', { name: 'Run kernel checkpatch' });
  await expect(run).toBeDisabled();
  await panel.getByLabel("I trust this checkout's kernel scripts").check();
  await run.click();
  await expect(panel.getByLabel('Kernel checkpatch findings')).toContainText('WARNING: fixture patch');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { (window as any).__mail.copied = text; } },
    });
  });
  await panel.getByRole('button', { name: 'Copy checkpatch findings' }).click();
  await expect(panel.getByText('Copied checkpatch findings.', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__mail.copied)).toBe('WARNING: fixture patch');
  await expect(run).toBeDisabled();
  const [call] = await calls(page, 'check_kernel_mail_patches');
  expect(call.args.trustCheckout).toBe(true);
  expect(call.args.request.fingerprint).toBe('f'.repeat(40));
  expect(await calls(page, 'export_mail_patch')).toHaveLength(0);
});

test('suggests recipients from trusted kernel scripts without applying or sending them', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  await panel.getByRole('button', { name: 'Review series' }).click();
  await panel.getByText('Linux kernel submission checks', { exact: true }).click();
  const suggest = panel.getByRole('button', { name: 'Suggest kernel recipients' });
  await expect(suggest).toBeDisabled();
  await panel.getByLabel("I trust this checkout's kernel scripts").check();
  await suggest.click();
  await expect(panel.getByLabel('Suggested kernel recipients')).toContainText('m@example.test');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { (window as any).__mail.copied = text; } },
    });
  });
  await panel.getByRole('button', { name: 'Copy recipient suggestions' }).click();
  await expect(panel.getByText('Copied recipient suggestions.', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__mail.copied)).toContain('Maintainer <m@example.test> (maintainer:Example)');
  await panel.getByRole('button', { name: 'Copy suggested addresses' }).click();
  await expect(panel.getByText('Copied suggested addresses.', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__mail.copied)).toBe('m@example.test, list@example.test');
  await expect(panel.getByLabel('To addresses (optional)')).toHaveValue('');
  await expect(panel.getByLabel('Cc addresses (optional)')).toHaveValue('');
  await expect(suggest).toBeDisabled();
  const [call] = await calls(page, 'suggest_kernel_mail_recipients');
  expect(call.args.trustCheckout).toBe(true);
  expect(call.args.request.fingerprint).toBe('f'.repeat(40));
  expect(await calls(page, 'export_mail_patch')).toHaveLength(0);
});

test('verifies explicit sender and recipients against the reviewed series without sending', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  await panel.getByLabel('To addresses (optional)').fill('maintainer@example.test');
  await panel.getByLabel('Cc addresses (optional)').fill('list@example.test');
  await panel.getByRole('button', { name: 'Review series' }).click();
  await panel.getByText('Review sender and recipients', { exact: true }).click();
  const sender = panel.getByLabel('Intended sender email address');
  const check = panel.getByRole('button', { name: 'Verify sender and recipients' });
  const result = panel.getByRole('region', { name: 'Verified submission addresses' });
  await expect(check).toBeDisabled();
  await sender.fill('author@example.test');
  await check.click();
  await expect(result).toContainText('Intended From: author@example.test');
  await expect(result).toContainText('To: maintainer@example.test');
  await expect(result).toContainText('Cc: list@example.test');
  await expect(result).toContainText('[PATCH] Fixture');
  const [call] = await calls(page, 'review_mail_delivery_envelope');
  expect(call.args.sender).toBe('author@example.test');
  expect(call.args.request.fingerprint).toBe('f'.repeat(40));
  const dry = panel.getByRole('button', { name: 'Run offline git send-email dry run' });
  await dry.click();
  await expect(result).toContainText('Offline Git dry run verified');
  expect((await calls(page, 'dry_run_mail_delivery'))[0].args).toEqual(call.args);
  await page.evaluate(() => { (window as any).__mail.dryRunRefused = true; });
  await dry.click();
  await expect(panel.getByRole('alert')).toContainText('Nothing was sent');
  await expect(result).toHaveCount(0);
  await page.evaluate(() => { (window as any).__mail.dryRunRefused = false; });
  await dry.click();
  await expect(result).toContainText('Offline Git dry run verified');
  await sender.fill('changed@example.test');
  await expect(result).toHaveCount(0);
  expect(await calls(page, 'export_mail_patch_files')).toHaveLength(0);
});

test('system sendmail requires a prepared review and separate consent, then consumes it', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  await panel.getByLabel('To addresses (optional)').fill('maintainer@example.test');
  await panel.getByRole('button', { name: 'Review series' }).click();
  await panel.getByText('Review sender and recipients', { exact: true }).click();
  const sender = panel.getByLabel('Intended sender email address');
  await sender.fill('author@example.test');
  const prepare = panel.getByRole('button', { name: 'Prepare delivery with system sendmail' });
  const send = panel.getByRole('button', { name: 'Send reviewed patches' });
  const consent = panel.getByRole('checkbox', { name: 'I reviewed the sender, recipients and messages and want to send them' });
  await expect(send).toHaveCount(0);
  await prepare.click();
  await expect(panel.getByRole('region', { name: 'Verified submission addresses' })).toBeFocused();
  await expect(send).toBeDisabled();
  expect(await calls(page, 'confirm_system_mail_delivery')).toHaveLength(0);
  await consent.check();
  await sender.fill('changed@example.test');
  await expect(send).toHaveCount(0);
  await expect.poll(() => calls(page, 'discard_mail_delivery_review')).toHaveLength(1);
  expect((await calls(page, 'discard_mail_delivery_review'))[0].args.token).toBe('one-time-owned-review');
  await prepare.click();
  await expect(consent).not.toBeChecked();
  await consent.check();
  await panel.getByRole('button', { name: 'Cancel delivery review' }).click();
  await expect(prepare).toBeFocused();
  await expect(send).toHaveCount(0);
  await expect.poll(() => calls(page, 'discard_mail_delivery_review')).toHaveLength(2);
  expect(await calls(page, 'confirm_system_mail_delivery')).toHaveLength(0);
  await prepare.click();
  await expect(consent).not.toBeChecked();
  await consent.check();
  await send.click();
  await expect(panel.getByText(/accepted by system sendmail.*Final delivery is not confirmed/)).toBeFocused();
  await expect(send).toHaveCount(0);
  expect(await calls(page, 'confirm_system_mail_delivery')).toHaveLength(1);
  expect((await calls(page, 'confirm_system_mail_delivery'))[0].args.token).toBe('one-time-owned-review');
  expect(await calls(page, 'discard_mail_delivery_review')).toHaveLength(2);
});

test('SMTP review binds TLS endpoint and auth account before a one-time send', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  await panel.getByLabel('To addresses (optional)').fill('maintainer@example.test');
  await panel.getByRole('button', { name: 'Review series' }).click();
  await panel.getByText('Review sender and recipients', { exact: true }).click();
  await panel.getByLabel('Intended sender email address').fill('author@example.test');
  const smtpDisclosure = panel.getByText('Direct SMTP delivery', { exact: true });
  await smtpDisclosure.click();
  await panel.getByLabel('SMTP server hostname').fill('mail.example.test');
  await panel.getByLabel('SMTP username (optional)').fill('account@example.test');
  const encryption = panel.getByLabel('SMTP encryption');
  const port = panel.getByLabel('SMTP port');
  const prepare = panel.getByRole('button', { name: 'Prepare SMTP delivery' });
  const send = panel.getByRole('button', { name: 'Send reviewed patches' });
  await expect(port).toHaveValue('587');
  await prepare.click();
  await expect(send).toBeDisabled();
  await expect(panel.getByRole('region', { name: 'Verified submission addresses' })).toContainText('mail.example.test:587');
  expect(await calls(page, 'confirm_system_mail_delivery')).toHaveLength(0);
  await smtpDisclosure.click();
  await panel.getByRole('button', { name: 'Cancel delivery review' }).click();
  await expect(smtpDisclosure).toBeFocused();
  await expect.poll(() => calls(page, 'discard_mail_delivery_review')).toHaveLength(1);
  await smtpDisclosure.click();
  await encryption.selectOption('implicitTls');
  await expect(port).toHaveValue('465');
  await expect(send).toHaveCount(0);
  await port.clear();
  await expect(prepare).toBeDisabled();
  await port.fill('65536');
  await expect(prepare).toBeDisabled();
  await port.fill('2465');
  await encryption.selectOption('startTls');
  await expect(port).toHaveValue('2465');
  await encryption.selectOption('implicitTls');
  await expect(port).toHaveValue('2465');
  await prepare.click();
  await expect(send).toBeDisabled();
  expect((await calls(page, 'prepare_system_mail_delivery')).map(call => call.args.smtp)).toEqual([
    { host: 'mail.example.test', port: 587, tls: 'startTls', username: 'account@example.test' },
    { host: 'mail.example.test', port: 2465, tls: 'implicitTls', username: 'account@example.test' },
  ]);
  await panel.getByRole('checkbox', { name: 'I reviewed the sender, recipients and messages and want to send them' }).check();
  await send.click();
  await expect(panel.getByText(/accepted by SMTP server.*Final delivery is not confirmed/)).toBeVisible();
  expect(await calls(page, 'confirm_system_mail_delivery')).toHaveLength(1);
  expect((await calls(page, 'confirm_system_mail_delivery'))[0].args).toEqual({
    repoId: expect.any(String), token: 'one-time-owned-review', operationId: expect.any(String),
  });
  await page.getByRole('button', { name: 'Close preferences' }).click();
  await page.getByRole('button', { name: 'Preferences', exact: true }).click();
  await page.getByRole('dialog', { name: 'Preferences' }).getByRole('tab', { name: /^Git/ }).click();
  await panel.locator('summary').first().click();
  await panel.getByRole('button', { name: 'Review series' }).click();
  await panel.getByText('Review sender and recipients', { exact: true }).click();
  await panel.getByText('Direct SMTP delivery', { exact: true }).click();
  await expect(panel.getByLabel('Intended sender email address')).toHaveValue('author@example.test');
  await expect(panel.getByLabel('SMTP server hostname')).toHaveValue('mail.example.test');
  await expect(panel.getByLabel('SMTP username (optional)')).toHaveValue('account@example.test');
  await expect(encryption).toHaveValue('implicitTls');
  await expect(port).toHaveValue('2465');
  await expect(send).toHaveCount(0);
  await panel.getByRole('button', { name: 'Clear mail connection settings' }).click();
  await expect(panel.getByLabel('SMTP server hostname')).toHaveValue('');
  await expect(port).toHaveValue('587');
  expect(await calls(page, 'confirm_system_mail_delivery')).toHaveLength(1);
});

test('previews one reviewed message at a time, including a cover letter', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  await panel.getByLabel('Cover letter (optional)').fill('Cover example\n\nContext');
  await panel.getByRole('button', { name: 'Review series' }).click();
  await panel.getByText('Preview exported messages', { exact: true }).click();
  const select = panel.getByLabel('Message to preview');
  const load = panel.getByRole('button', { name: 'Load message preview' });
  const message = panel.getByLabel('Generated patch message');
  await expect(select).toHaveValue('0');
  await load.click();
  await expect(message).toContainText('Subject: [PATCH 0/1] Cover example');
  await select.selectOption('1');
  await expect(message).toHaveCount(0);
  await load.click();
  await expect(message).toContainText('+<not markup>');
  await expect(panel.getByText(/Preview limited to the first 64 KiB/)).toBeVisible();
  await expect(panel.getByText(/Non-UTF-8 bytes are replaced/)).toBeVisible();
  expect((await calls(page, 'preview_mail_patch_message')).map(call => call.args.messageIndex)).toEqual([0, 1]);
  await panel.getByLabel('Cover letter (optional)').fill('Changed draft');
  await expect(message).toHaveCount(0);
  expect(await calls(page, 'export_mail_patch')).toHaveLength(0);
});

test('adds only chosen kernel recipients to the draft and requires a fresh review', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  const review = panel.getByRole('button', { name: 'Review series' });
  const to = panel.getByLabel('To addresses (optional)');
  const cc = panel.getByLabel('Cc addresses (optional)');
  await to.fill('existing@example.test, M@example.test');
  await cc.fill('reviewer@example.test');
  await review.click();
  await panel.getByText('Linux kernel submission checks', { exact: true }).click();
  await panel.getByLabel("I trust this checkout's kernel scripts").check();
  await panel.getByRole('button', { name: 'Suggest kernel recipients' }).click();
  const add = panel.getByRole('button', { name: 'Add selected recipients to draft' });
  await panel.getByLabel('m@example.test', { exact: true }).selectOption('cc');
  await add.click();
  await expect(panel.getByRole('alert')).toContainText('not already in To or Cc');
  await panel.getByLabel('list@example.test', { exact: true }).selectOption('cc');
  await add.click();
  await expect(to).toHaveValue('existing@example.test, M@example.test');
  await expect(cc).toHaveValue('reviewer@example.test, list@example.test');
  await expect(review).toBeFocused();
  await expect(panel.getByRole('region', { name: 'Mail-patch export review' })).toHaveCount(0);
  expect(await calls(page, 'review_mail_patch_export')).toHaveLength(1);
  expect(await calls(page, 'export_mail_patch')).toHaveLength(0);
  await review.click();
  expect((await calls(page, 'review_mail_patch_export'))[1].args.recipients).toEqual({
    to: ['existing@example.test', 'M@example.test'], cc: ['reviewer@example.test', 'list@example.test'],
  });
});

test('copies the exact reviewed base and reports clipboard denial without changing the series', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { (window as any).__mail.copied = text; } },
    });
  });
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByRole('button', { name: 'Review series' }).click();
  const review = panel.getByRole('region', { name: 'Mail-patch export review' });
  await review.getByRole('button', { name: 'Copy base commit' }).click();
  await expect(review.getByRole('status')).toHaveText('Copied base commit.');
  expect(await page.evaluate(() => (window as any).__mail.copied)).toBe('b'.repeat(40));
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => { throw new Error('denied'); } },
    });
  });
  await review.getByRole('button', { name: 'Copy base commit' }).click();
  await expect(review.getByRole('status')).toContainText('Could not copy base commit');
  await expect(review.getByRole('button', { name: 'Save series…' })).toBeEnabled();
});

test('reviews only explicit To and Cc addresses without sending', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  await panel.getByLabel('To addresses (optional)').fill('maintainer@example.test');
  await panel.getByLabel('Reply to Message-ID (optional)').fill('<previous@example.test>');
  const cc = panel.getByLabel('Cc addresses (optional)');
  await cc.fill('list@example.test, review@example.test');
  await panel.getByRole('button', { name: 'Review series' }).click();
  const review = panel.getByRole('region', { name: 'Mail-patch export review' });
  await expect(review).toContainText('To: maintainer@example.test');
  await expect(review).toContainText('Cc: list@example.test, review@example.test');
  await expect(review).toContainText('Replies to: <previous@example.test>');
  expect((await calls(page, 'review_mail_patch_export'))[0].args.inReplyTo).toBe('<previous@example.test>');
  expect((await calls(page, 'review_mail_patch_export'))[0].args.recipients).toEqual({
    to: ['maintainer@example.test'], cc: ['list@example.test', 'review@example.test'],
  });
  await cc.fill('other@example.test');
  await expect(review).toHaveCount(0);
  expect(await calls(page, 'export_mail_patch')).toHaveLength(0);
});

test('out-of-range counts clamp to available history and cancelled save writes nothing', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  const count = panel.getByLabel('Number of commits ending at HEAD');
  await count.fill('9999');
  await count.blur();
  const available = await page.evaluate(() => {
    const repo = (window as any).__mail.repository;
    const byOid = new Map(repo.commits.map((commit: any) => [commit.oid, commit]));
    let commit: any = byOid.get(repo.headOid), length = 0;
    while (commit && commit.parents.length <= 1) { length++; commit = byOid.get(commit.parents[0]); }
    return length;
  });
  await expect(count).toHaveValue(String(available));
  await panel.getByRole('button', { name: 'Review series' }).click();
  await page.evaluate(() => { (window as any).__mail.destination = null; });
  await panel.getByRole('button', { name: 'Save series…' }).click();
  await expect(panel.getByRole('status')).toContainText('No file written');
  expect(await calls(page, 'export_mail_patch')).toHaveLength(0);
});

test('import review lists authors and empty patches before applying with recovery', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByRole('button', { name: 'Choose series to apply…' }).click();
  const review = panel.getByRole('region', { name: 'Mail-patch import review' });
  await expect(review).toBeFocused();
  await expect(review).toContainText('Apply 2 patches on main');
  await expect(review.getByRole('list', { name: 'Patches to apply' })).toContainText('Ada <ada@example.test>');
  await expect(review).toContainText('empty: Git am will stop');
  expect(await calls(page, 'import_mail_patch')).toHaveLength(0);
  await review.getByRole('button', { name: 'Apply patches' }).click();
  await expect(panel.getByRole('status')).toContainText('Applied 2 patches. Original tip saved at refs/git-khronos/recovery/mail');
  const [call] = await calls(page, 'import_mail_patch');
  expect(call.args.request).toEqual(await page.evaluate(() => (window as any).__mail.importRequest));
  expect((await calls(page, 'refresh_repository')).length).toBeGreaterThan(0);
});

test('a paused application exposes Continue, Skip and Abort and clears after control', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await page.evaluate(() => { (window as any).__mail.stop = true; });
  await panel.getByRole('button', { name: 'Choose series to apply…' }).click();
  await panel.getByRole('button', { name: 'Apply patches' }).click();
  const stop = panel.getByRole('region', { name: 'Mail-patch application paused' });
  await expect(stop).toBeVisible();
  await expect(stop).toContainText('Patch 2 of 2');
  await expect(stop.getByLabel('Git am report')).toContainText('Patch is empty');
  await expect(stop).toBeFocused();
  await expect(panel.getByRole('button', { name: 'Choose series to apply…' })).toHaveCount(0);
  await stop.getByRole('button', { name: 'Skip this patch' }).click();
  await expect(stop).toHaveCount(0);
  const [control] = await calls(page, 'control_mail_patch');
  expect(control.args.action).toBe('skip');
  await expect(panel.getByRole('status')).toContainText('Skipped the current patch');
  await expect(panel.getByRole('status')).not.toContainText('All remaining patches applied');
});

test('an existing paused application found after reload offers Abort without prior review', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    const fixture = (window as any).__mail;
    fixture.controlMessage = 'You seem to have moved HEAD since the last am failure.\nNot rewinding to ORIG_HEAD';
    fixture.setActive(true);
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    return app.git.refreshRepositoryInBackground(fixture.repository.id);
  });
  const panel = page.locator('gk-mail-patch-panel');
  const stop = panel.getByRole('region', { name: 'Mail-patch application paused' });
  await expect(stop).toBeVisible();
  await stop.getByRole('button', { name: 'Abort' }).click();
  await expect(panel.getByRole('status')).toContainText('Mail-patch application ended');
  await expect(panel.getByLabel('Git am report')).toContainText('Not rewinding to ORIG_HEAD');
  await expect(panel.getByRole('status')).not.toContainText('back at its original tip');
  expect((await calls(page, 'control_mail_patch'))[0].args.action).toBe('abort');
});

test('refused review focuses the error and applies nothing', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await page.evaluate(() => { (window as any).__mail.refused = true; });
  await panel.getByRole('button', { name: 'Choose series to apply…' }).click();
  await expect(panel.getByRole('alert')).toContainText('Commit or stash tracked changes');
  await expect(panel.getByRole('alert')).toBeFocused();
  expect(await calls(page, 'import_mail_patch')).toHaveLength(0);
  await page.evaluate(() => { (window as any).__mail.refused = false; (window as any).__mail.selectedFile = null; });
  await panel.getByRole('button', { name: 'Choose series to apply…' }).click();
  await expect(panel.getByRole('status')).toContainText('Nothing was applied');
  expect(await calls(page, 'review_mail_patch_import')).toHaveLength(1);
});

test('keeps a submission draft across Preferences reopen but never restores its review', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  await panel.getByLabel('Cover letter (optional)').fill('Draft title\n\nKeep this text.');
  await panel.getByLabel('To addresses (optional)').fill('reviewer@example.test');
  await panel.getByRole('button', { name: 'Review series' }).click();
  await expect(panel.getByRole('region', { name: 'Mail-patch export review' })).toBeVisible();
  await page.getByRole('button', { name: 'Close preferences' }).click();
  await page.getByRole('button', { name: 'Preferences', exact: true }).click();
  await page.getByRole('dialog', { name: 'Preferences' }).getByRole('tab', { name: /^Git/ }).click();
  await panel.locator('summary').first().click();
  await expect(panel.getByLabel('Format for email submission')).toBeChecked();
  await expect(panel.getByLabel('Cover letter (optional)')).toHaveValue('Draft title\n\nKeep this text.');
  await expect(panel.getByLabel('To addresses (optional)')).toHaveValue('reviewer@example.test');
  await expect(panel.getByRole('region', { name: 'Mail-patch export review' })).toHaveCount(0);

  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.repositories.update((items: any[]) => items.map(item => item.id === git.activeRepositoryId()
      ? { ...item, headOid: 'b'.repeat(40) } : item));
  });
  await expect(panel.getByLabel('Format for email submission')).not.toBeChecked();
  await panel.getByLabel('Format for email submission').check();
  await expect(panel.getByLabel('To addresses (optional)')).toHaveValue('');
  await expect(panel.getByLabel('Cover letter (optional)')).toHaveValue('');
  await panel.getByRole('button', { name: 'Clear submission draft' }).click();
  await expect(panel.getByLabel('Format for email submission')).not.toBeChecked();
});

test('links the previous kernel series in the cover instead of threading the new revision', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  await panel.getByLabel('Number of commits ending at HEAD').fill('2');
  await panel.getByLabel('Patch series version').fill('2');
  const cover = panel.getByLabel('Cover letter (optional)');
  await cover.fill('Example series\n\nRevision notes.');
  const reply = panel.getByLabel('Reply to Message-ID (optional)');
  await reply.fill('<v1+review@example.test>');
  const move = panel.getByRole('button', { name: 'Link previous revision in cover instead' });
  await move.click();
  await expect(reply).toHaveValue('');
  await expect(cover).toHaveValue('Example series\n\nRevision notes.\n\nPrevious revision: https://lore.kernel.org/v1%2Breview@example.test/\n');
  await panel.getByRole('button', { name: 'Review series' }).click();
  const [review] = await calls(page, 'review_mail_patch_export');
  expect(review.args.inReplyTo).toBeNull();
  expect(review.args.coverLetter).toContain('https://lore.kernel.org/');
});

test('links an earlier single patch in revision notes without threading the email', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  await panel.getByLabel('Number of commits ending at HEAD').fill('1');
  await panel.getByLabel('Patch series version').fill('2');
  const reply = panel.getByLabel('Reply to Message-ID (optional)');
  await reply.fill('https://lore.kernel.org/all/old%2Bpatch%40example.test/');
  const notes = panel.getByLabel('Single-patch revision notes (optional)');
  await notes.fill('Changes in v2: fix the regression.');
  await panel.getByRole('button', { name: 'Link previous revision in notes instead' }).click();
  await expect(reply).toHaveValue('');
  await expect(notes).toBeFocused();
  await expect(notes).toHaveValue('Changes in v2: fix the regression.\n\nPrevious revision: https://lore.kernel.org/old%2Bpatch@example.test/\n');
  await panel.getByRole('button', { name: 'Review series' }).click();
  const [review] = await calls(page, 'review_mail_patch_export');
  expect(review.args.inReplyTo).toBeNull();
  expect(review.args.coverLetter).toBeNull();
  expect(review.args.revisionNotes).toContain('https://lore.kernel.org/old%2Bpatch@example.test/');
});

test('extracts a kernel archive Message-ID only from a recognized permalink', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  const reply = panel.getByLabel('Reply to Message-ID (optional)');
  const convert = panel.getByRole('button', { name: 'Use Message-ID from lore link' });
  for (const invalid of [
    'https://lore.kernel.org.example.test/all/discussion@example.test/',
    'https://lore.kernel.org/all/discussion%0A@example.test/',
    'https://lore.kernel.org/all/discussion@example.test/raw',
  ]) {
    await reply.fill(invalid);
    await expect(convert).toHaveCount(0);
  }
  await reply.fill('https://lore.kernel.org/linux-kernel/discussion%2B1%40example.test/');
  await convert.click();
  await expect(reply).toHaveValue('<discussion+1@example.test>');
  await expect(reply).toBeFocused();
  expect(await calls(page, 'review_mail_patch_export')).toHaveLength(0);
  await panel.getByRole('button', { name: 'Review series' }).click();
  const [review] = await calls(page, 'review_mail_patch_export');
  expect(review.args.inReplyTo).toBe('<discussion+1@example.test>');
});

test('opens the kernel submission guide without losing the draft', async ({ page }) => {
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByLabel('Format for email submission').check();
  const cover = panel.getByLabel('Cover letter (optional)');
  await cover.fill('Keep me');
  const opener = panel.getByRole('button', { name: 'Learn about kernel patch submission…' });
  await opener.click();
  const guide = page.getByRole('dialog', { name: 'Git command reference' });
  await expect(guide).toContainText('Developer Certificate of Origin');
  await expect(guide.getByRole('button', { name: /Official manual: Prepare a Linux kernel/ })).toBeVisible();
  await expect(guide.getByRole('button', { name: /Official manual: kernel patch submission checklist/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  await expect(cover).toHaveValue('Keep me');
});

test('cancel returns focus to the chooser and help opens without applying', async ({ page }) => {
  await page.setViewportSize({ width: 560, height: 720 });
  await setup(page);
  const panel = page.locator('gk-mail-patch-panel');
  await panel.getByRole('button', { name: 'Choose series to apply…' }).click();
  await panel.getByRole('region', { name: 'Mail-patch import review' }).getByRole('button', { name: 'Cancel' }).click();
  await expect(panel.getByRole('button', { name: 'Choose series to apply…' })).toBeFocused();
  const opener = panel.getByRole('button', { name: 'Learn about format-patch and am…' });
  await opener.click();
  await expect(page.getByRole('dialog', { name: 'Git command reference' })).toContainText('No three-way fallback');
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  expect(await calls(page, 'import_mail_patch')).toHaveLength(0);
});
