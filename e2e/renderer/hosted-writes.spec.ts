import { expect, test, type Page } from '@playwright/test';

async function open(page: Page) {
  await page.getByRole('button', { name: /^Workspace: / }).click();
  await page.getByRole('menuitem', { name: 'Reviews and checks', exact: true }).click();
  return page.getByRole('dialog', { name: 'Workspace center', exact: true });
}
async function inspect(page: Page) {
  const dialog = await open(page);
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await dialog.getByRole('button', { name: 'Inspect #12', exact: true }).click();
  return dialog;
}
async function create(page: Page) {
  const dialog = await open(page);
  await dialog.getByRole('button', { name: 'Create pull request', exact: true }).click();
  const form = dialog.getByRole('region', { name: 'Hosted submission', exact: true });
  await form.getByRole('combobox', { name: 'Source remote', exact: true }).selectOption('fork');
  await form.getByLabel('Local source branch', { exact: true }).fill('feature/owned');
  await form.getByLabel('Destination branch', { exact: true }).fill('main');
  await form.getByLabel('Pull request title', { exact: true }).fill('Original $(literal) title');
  await form.getByLabel('Description', { exact: true }).fill('<script>Original text</script>\nSecond line');
  return { dialog, form };
}
async function openInline(page: Page) {
  const dialog = await inspect(page);
  const comments = dialog.locator('gk-hosted-inline-comments');
  const disclosure = comments.getByText('Inline review comments', { exact: true });
  await disclosure.click();
  await comments.getByRole('button', { name: 'Load inline review comments', exact: true }).click();
  const reply = comments.getByRole('button', { name: 'Reply to comment #31', exact: true });
  await expect(comments.getByRole('button', { name: /^Reply to comment/ })).toHaveCount(1);
  await reply.click();
  const form = dialog.getByRole('region', { name: 'Hosted submission', exact: true });
  const text = form.getByLabel('Reply text', { exact: true });
  await expect(text).toBeFocused();
  return { comments, disclosure, reply, form, text };
}
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.commit-row').first()).toBeVisible();
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
    git.repositories.update((items: any[]) => items.map(repo => ({ ...repo, remotes: [
      { name: 'origin', fetchUrl: 'https://github.com/team/repo.git', pushUrl: 'https://github.com/team/repo.git' },
      { name: 'fork', fetchUrl: 'git@github.com:person/fork.git', pushUrl: 'git@github.com:person/fork.git' },
    ] })));
    const fixture = { calls: [] as any[], plans: {} as Record<string, any>, actor: 'owned-author', head: 'a'.repeat(40),
      cleanupBranch: null as string | null, pullAction: null as string | null, next: 1, applied: 0, uncertain: false, holdPrepare: false, holdSubmit: false, cancelAck: true,
      finishPrepare: null as (() => void) | null, finishSubmit: null as (() => void) | null,
      holdTemplate: false, finishTemplate: null as (() => void) | null, submittedBody: null as string | null };
    const conversation = { id: 'PRRT_owned', path: 'file.ts', line: 7, resolved: false,
      outdated: false, canChangeState: true, author: 'another-author', url: 'https://github.com/team/repo/pull/12#discussion_r31' };
    (window as any).__writes = fixture;
    (window as any).__TAURI_INTERNALS__ = { invoke: async (command: string, args: any) => {
      fixture.calls.push({ command, args });
      if (command === 'load_hosting_page') return { repository: 'team/repo', page: 1, nextPage: null, mayHaveMore: false,
        entries: [{ number: '12', title: 'Owned request', state: 'open', author: 'another-author', url: 'https://github.com/team/repo/pull/12', branch: 'feature', commitOid: fixture.head, body: 'Original change' }] };
      if (command === 'load_hosted_review') return { headOid: fixture.head, headBranch: 'feature', baseBranch: 'main',
        cleanupBranch: fixture.cleanupBranch, stateAction: fixture.pullAction, commitRevision: fixture.pullAction || fixture.cleanupBranch ? { repository: 'team/repo', number: 12, repositoryNodeId: 'R_owned', pullNodeId: 'PR_owned', baseOid: 'b'.repeat(40), headOid: fixture.head } : undefined,
        query: args.query,
        sections: { files: true, reviews: true, checks: true, statuses: true }, warnings: [], reviews: [], currentReviews: [], checks: [],
        files: args.query.filesPage === 1 ? [
          { path: 'src/owned.ts', state: 'renamed', additions: 1, deletions: 1, patch: null, commentBlobOid: 'd'.repeat(40), commentLines: [] },
          { path: 'src/deleted.ts', state: 'removed', additions: 0, deletions: 1, patch: '@@ -1 +0,0 @@\n-removed',
            commentBlobOid: 'f'.repeat(40), commentLines: [{ line: 1, side: 'LEFT', rangeStart: 1, excerpt: 'removed' }] },
        ] : [{ path: 'other.ts', state: 'modified', additions: 3, deletions: 1, patch: null, commentBlobOid: 'e'.repeat(40),
          commentLines: [{ line: 7, side: 'LEFT', rangeStart: 7, excerpt: '<b>removed</b>' },
            { line: 7, side: 'RIGHT', rangeStart: 7, excerpt: '<b>added</b>' },
            { line: 8, side: 'RIGHT', rangeStart: 7, excerpt: 'second' },
            { line: 10, side: 'RIGHT', rangeStart: 10, excerpt: '' }] }],
        legacyState: 'pending', legacyStatuses: [], filesMayHaveMore: args.query.filesPage === 1, reviewsMayHaveMore: false, checksMayHaveMore: false, statusesMayHaveMore: false };
      if (command === 'load_hosted_inline_comments') {
        const parent = { id: '31', path: 'file.ts', author: 'another-author', body: '<b>Original parent</b>',
          line: 7, side: 'RIGHT', fileComment: false, bodyTruncated: false, replyTo: null, suggestion: null };
        return { account: fixture.actor, accountId: '501', page: args.query.page, mayHaveMore: args.query.page === 1,
          comments: args.query.page === 1 ? [parent, { ...parent, id: '32', replyTo: '31' }] : [] };
      }
      if (command === 'load_hosted_threads') return { account: fixture.actor, accountId: 'U_owned',
        nextCursor: args.query.cursor ? null : 'owned-next', threads: [{ ...conversation }] };
      if (command === 'load_hosted_reviewer_page') {
        const { kind, page } = args.query;
        return { repository: 'team/repo', repositoryId: '44', account: fixture.actor, accountId: '501', number: 12,
          headOid: fixture.head, nextPage: null, truncated: false, candidates: [
            kind === 'team' ? { kind, id: '601', name: 'desktop-team', page } : { kind, id: '502', name: 'alice', page },
          ] };
      }
      if (command === 'load_hosted_pull_templates') {
        const source = { repository: 'team/repo', repositoryId: '44', accountId: '501', branch: 'release/default', revision: 'd'.repeat(40) };
        if (args.query.kind === 'list') return { kind: 'list', source, paths: ['.github/pull_request_template.md', 'docs/PULL_REQUEST_TEMPLATE/bug.md'] };
        const preview = { kind: 'preview', source, path: args.query.path, body: args.query.path.startsWith('docs/') ? '## Bug\n<img src="invalid">' : '## General' };
        if (fixture.holdTemplate) return new Promise(resolve => fixture.finishTemplate = () => resolve(preview));
        return preview;
      }
      if (command === 'prepare_hosted_write') {
        if (args.request.expectedHeadOid && args.request.expectedHeadOid !== fixture.head) throw { kind: 'hostingWriteRefused', message: 'The pull request changed. Reload hosted records.', hint: null };
        const preview = { token: `owned-${fixture.next++}`, plan: { repository: 'team/repo', actor: fixture.actor, actorId: '501',
          sourceRepository: args.request.kind === 'createPull' ? 'person/fork' : null, headOid: fixture.head, baseOid: 'b'.repeat(40),
          baseBranch: args.request.baseBranch ?? 'main',
          lineExcerpt: args.request.line?.startLine === 7 ? '7: <b>added</b>\n8: second'
            : args.request.line?.line === 7 ? (args.request.line.side === 'LEFT' ? '<b>removed</b>' : '<b>added</b>') : null,
          replyTarget: args.request.kind === 'reply' ? { author: 'another-author', path: 'file.ts', body: '<b>Original parent</b>', updatedAt: '2026-01-01T00:00:00Z' } : null,
          threadTarget: args.request.kind === 'threadState' ? { ...conversation } : null,
          request: structuredClone(args.request) } };
        fixture.plans[preview.token] = structuredClone(preview);
        if (fixture.holdPrepare) return new Promise(resolve => fixture.finishPrepare = () => resolve(preview));
        return preview;
      }
      if (command === 'discard_hosted_write_plan') { const present = !!fixture.plans[args.token]; delete fixture.plans[args.token]; return present; }
      if (command === 'execute_hosted_write') {
        const preview = fixture.plans[args.token]; delete fixture.plans[args.token];
        if (!preview) throw { kind: 'staleHostedWritePlan', message: 'That preview was already used.', hint: null };
        if (preview.plan.actor !== fixture.actor || preview.plan.headOid !== fixture.head) throw { kind: 'hostingWriteRefused', message: 'The account or head changed. Reload hosted records.', hint: null };
        fixture.applied++;
        fixture.submittedBody = preview.plan.request.body ?? null;
        const result = { repository: 'team/repo', number: 12, url: 'https://github.com/team/repo/pull/12', actor: fixture.actor,
          commitOid: preview.plan.request.kind === 'merge' ? 'c'.repeat(40) : fixture.head, notice: null,
          ...(preview.plan.request.kind === 'requestReviewers' ? { reviewerOutcome: {
            requested: preview.plan.request.selection.slice(0, 1),
            notConfirmed: preview.plan.request.selection.slice(1), acknowledged: false,
          } } : {}) };
        const error = { kind: 'hostingWriteUncertain', message: 'The write could not be confirmed. It may already have been applied.', hint: 'Inspect the provider before preparing another submission.' };
        if (fixture.holdSubmit) return new Promise((resolve, reject) => fixture.finishSubmit = () => fixture.uncertain ? reject(error) : resolve(result));
        if (fixture.uncertain) throw error;
        return result;
      }
      if (command === 'cancel_git_operation') return fixture.cancelAck;
      if (command === 'refresh_repository' || command === 'refresh_repository_metadata') return git.repository();
      if (command === 'refresh_repository_status') return git.repository().status;
      return null;
    } };
  });
});

test('conversation resolution needs a fresh preview and paging retires prior consent', async ({ page }) => {
  const dialog = await inspect(page);
  const threads = dialog.locator('gk-hosted-review-threads');
  const resolve = threads.getByRole('button', { name: 'Resolve conversation', exact: true });
  const form = dialog.getByRole('region', { name: 'Hosted submission', exact: true });
  await threads.getByText('Review conversations', { exact: true }).click();
  await threads.getByRole('button', { name: 'Load review conversations', exact: true }).click();
  await resolve.click();
  await expect(form.getByRole('heading', { name: 'Resolve a conversation on #12' })).toBeFocused();
  await expect(form.locator('textarea')).toHaveCount(0);
  await form.getByRole('button', { name: 'Prepare submission preview' }).click();
  await expect(form.locator('[data-write-preview]')).toBeFocused();
  await expect(form).toContainText('Open → Resolved');
  await expect(form).toContainText('owned-author');
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
  await threads.getByRole('button', { name: 'Next review conversations page' }).click();
  await expect(form).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as any).__writes.calls
    .filter((call: any) => call.command === 'discard_hosted_write_plan').map((call: any) => call.args.token))).toEqual(['owned-1']);
  await resolve.click();
  await form.getByRole('button', { name: 'Prepare submission preview' }).click();
  await form.getByRole('button', { name: 'Resolve conversation on #12', exact: true }).click();
  await expect(form.locator('[data-write-receipt]')).toBeFocused();
  const calls = await page.evaluate(() => (window as any).__writes.calls);
  expect(calls.filter((call: any) => call.command === 'prepare_hosted_write').at(-1).args.request).toEqual({
    kind: 'threadState', number: 12, expectedHeadOid: 'a'.repeat(40), viewerId: 'U_owned', threadId: 'PRRT_owned', resolve: true,
  });
  expect(calls.filter((call: any) => call.command === 'execute_hosted_write').map((call: any) => call.args.token)).toEqual(['owned-2']);
});

test('inline replies preview the current parent and account before sending plain text once', async ({ page }) => {
  const { form, text } = await openInline(page);
  await text.fill('<em>Exact reply</em>\nsecond line');
  await form.getByRole('button', { name: 'Prepare submission preview' }).click();
  await expect(form.locator('[data-write-preview]')).toBeFocused();
  await expect(form).toContainText('Pull request #12');
  await expect(form).toContainText('owned-author');
  await expect(form).toContainText('<b>Original parent</b>');
  await expect(form).toContainText('<em>Exact reply</em>');
  await expect(form.locator('pre b, pre em')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
  expect(await page.evaluate(() => (window as any).__writes.calls.find((call: any) => call.command === 'prepare_hosted_write').args.request)).toEqual({
    kind: 'reply', number: 12, expectedHeadOid: 'a'.repeat(40), expectedAccountId: '501', commentId: '31',
    body: '<em>Exact reply</em>\nsecond line',
  });
  await form.getByRole('button', { name: 'Send reply to comment #31', exact: true }).click();
  await expect(form.locator('[data-write-receipt]')).toBeFocused();
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(1);
});

test('changing inline page discards a prepared reply without dispatching', async ({ page }) => {
  const { comments, reply, form, text } = await openInline(page);
  await form.getByRole('button', { name: 'Close submission' }).click();
  await expect(reply).toBeFocused();
  await reply.click();
  await text.fill('Unsent reply');
  await form.getByRole('button', { name: 'Prepare submission preview' }).click();
  await expect(form.locator('[data-write-preview]')).toBeFocused();
  await comments.getByRole('button', { name: 'Next inline review comments page' }).click();
  await expect(form).toHaveCount(0);
  await expect(comments.getByRole('status')).toContainText('page 2');
  const calls = await page.evaluate(() => (window as any).__writes.calls.map((call: any) => call.command));
  expect(calls).toContain('discard_hosted_write_plan');
  expect(calls).not.toContain('execute_hosted_write');
});

test('a file comment stays bound to its changed-file page and needs explicit confirmation', async ({ page }) => {
  const dialog = await inspect(page);
  const selectFile = async (path: string) => {
    await dialog.locator('summary').filter({ hasText: path }).click();
    const opener = dialog.getByRole('button', { name: `Comment on file ${path}`, exact: true });
    await opener.press('Enter');
    const form = dialog.getByRole('region', { name: 'Hosted submission', exact: true });
    const input = form.getByLabel('File comment text', { exact: true });
    await expect(input).toBeFocused();
    await input.fill('Whole file <comment>');
    await form.getByRole('button', { name: 'Prepare submission preview' }).click();
    await expect(form.locator('[data-write-preview]')).toBeFocused();
    await expect(form).toContainText(`Entire file on pull request #12: ${path}`);
    return form;
  };
  await dialog.locator('summary').filter({ hasText: 'src/deleted.ts' }).click();
  await expect(dialog.getByRole('button', { name: 'Comment on file src/deleted.ts', exact: true })).toHaveCount(0);
  const oldForm = await selectFile('src/owned.ts');
  await dialog.getByRole('button', { name: 'Next changed files page' }).click();
  await expect(oldForm).toHaveCount(0);
  const form = await selectFile('other.ts');
  const requests = await page.evaluate(() => (window as any).__writes.calls
    .filter((call: any) => call.command === 'prepare_hosted_write').map((call: any) => call.args.request));
  expect(requests[1]).toEqual({ kind: 'fileComment', number: 12, expectedHeadOid: 'a'.repeat(40), filesPage: 2,
    path: 'other.ts', expectedBlobOid: 'e'.repeat(40), line: null, body: 'Whole file <comment>' });
  expect(await page.evaluate(() => Object.keys((window as any).__writes.plans))).toEqual(['owned-2']);
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
  await form.getByRole('button', { name: 'Publish file comment on #12', exact: true }).click();
  await expect(form.locator('[data-write-receipt]')).toBeFocused();
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(1);
});

test('an added-line comment requires a line selection and previews its precise anchor', async ({ page }) => {
  const dialog = await inspect(page);
  await dialog.locator('summary').filter({ hasText: 'src/owned.ts' }).click();
  await expect(dialog.getByRole('button', { name: 'Comment on file src/owned.ts', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^Comment on added line in/ })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Next changed files page' }).click();
  await dialog.locator('summary').filter({ hasText: 'other.ts' }).click();
  await dialog.getByRole('button', { name: 'Comment on added line in other.ts', exact: true }).press('Enter');
  const form = dialog.getByRole('region', { name: 'Hosted submission', exact: true });
  const lines = form.getByRole('combobox', { name: 'Added line', exact: true });
  const prepare = form.getByRole('button', { name: 'Prepare submission preview' });
  await expect(lines).toBeFocused();
  await form.getByLabel('Line comment text').fill('Review the added line');
  await expect(prepare).toBeDisabled();
  await lines.selectOption('7');
  await prepare.click();
  await expect(form.locator('[data-write-preview]')).toBeFocused();
  await expect(form).toContainText('Added line 7 on pull request #12');
  await expect(form).toContainText('<b>added</b>');
  await expect(form.locator('pre b')).toHaveCount(0);
  await form.getByRole('button', { name: 'Edit request' }).click();
  await expect(lines).toBeFocused();
  await expect(lines).toHaveValue('7');
  await prepare.click();
  expect(await page.evaluate(() => (window as any).__writes.calls
    .filter((call: any) => call.command === 'prepare_hosted_write').at(-1).args.request)).toMatchObject({
    kind: 'fileComment', path: 'other.ts', line: { line: 7, side: 'RIGHT', startLine: null }, filesPage: 2, expectedHeadOid: 'a'.repeat(40),
  });
  await form.getByRole('button', { name: 'Publish line comment on #12' }).click();
  await expect(form.locator('[data-write-receipt]')).toBeFocused();
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(1);
});

test('a removed-line comment never selects the overlapping added line or publishes on selection', async ({ page }) => {
  const dialog = await inspect(page);
  await dialog.locator('summary').filter({ hasText: 'src/deleted.ts' }).click();
  await expect(dialog.getByRole('button', { name: 'Comment on removed line in src/deleted.ts', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Comment on added line in src/deleted.ts', exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Next changed files page' }).click();
  await dialog.locator('summary').filter({ hasText: 'other.ts' }).click();
  const opener = dialog.getByRole('button', { name: 'Comment on removed line in other.ts', exact: true });
  await opener.press('Enter');
  const form = dialog.getByRole('region', { name: 'Hosted submission', exact: true });
  const lines = form.getByRole('combobox', { name: 'Removed line', exact: true });
  await expect(lines).toBeFocused();
  await expect(lines.locator('option')).toHaveText(['Choose a removed line', '7: <b>removed</b>']);
  await form.getByLabel('Line comment text').fill('Review the removal');
  await lines.selectOption('7');
  await form.getByRole('button', { name: 'Prepare submission preview' }).click();
  await expect(form.locator('[data-write-preview]')).toBeFocused();
  await expect(form).toContainText('Removed line 7 on pull request #12');
  await expect(form).toContainText('<b>removed</b>');
  await expect(form.locator('pre b')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__writes.calls
    .find((call: any) => call.command === 'prepare_hosted_write').args.request)).toMatchObject({
    kind: 'fileComment', path: 'other.ts', line: { line: 7, side: 'LEFT', startLine: null }, filesPage: 2,
  });
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
  await form.getByRole('button', { name: 'Publish line comment on #12' }).click();
  await expect(form.locator('[data-write-receipt]')).toBeFocused();
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(1);
});

test('a range stays within its diff block, resets on start change, and previews both lines', async ({ page }) => {
  const dialog = await inspect(page);
  await dialog.getByRole('button', { name: 'Next changed files page' }).click();
  await dialog.locator('summary').filter({ hasText: 'other.ts' }).click();
  await dialog.getByRole('button', { name: 'Comment on added line in other.ts', exact: true }).press('Enter');
  const form = dialog.getByRole('region', { name: 'Hosted submission', exact: true });
  const start = form.getByRole('combobox', { name: 'Added line', exact: true });
  const end = form.getByRole('combobox', { name: 'End line (optional)', exact: true });
  await expect(end).toHaveCount(0);
  await start.selectOption('7');
  await expect(end.locator('option')).toHaveText(['Comment on one line', '8: second']);
  await end.selectOption('8');
  await start.selectOption('10');
  await expect(end).toHaveCount(0);
  await start.selectOption('7');
  await expect(end).toHaveValue('');
  await end.selectOption('8');
  await form.getByLabel('Line comment text').fill('Review both lines');
  await form.getByRole('button', { name: 'Prepare submission preview' }).click();
  await expect(form.locator('[data-write-preview]')).toBeFocused();
  await expect(form).toContainText('Added lines 7–8 on pull request #12');
  await expect(form.locator('pre').first()).toHaveText('7: <b>added</b> 8: second');
  expect(await page.evaluate(() => (window as any).__writes.calls
    .find((call: any) => call.command === 'prepare_hosted_write').args.request.line)).toEqual({
    startLine: 7, line: 8, side: 'RIGHT',
  });
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
  await form.getByRole('button', { name: 'Publish line comment on #12' }).click();
  await expect(form.locator('[data-write-receipt]')).toBeFocused();
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(1);
});

test('a suggestion previews literal replacement code and requires a separate publish action', async ({ page }) => {
  const dialog = await inspect(page);
  await dialog.locator('summary').filter({ hasText: 'src/deleted.ts' }).click();
  await expect(dialog.getByRole('button', { name: 'Suggest a change in src/deleted.ts', exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Next changed files page' }).click();
  await dialog.locator('summary').filter({ hasText: 'other.ts' }).click();
  await dialog.getByRole('button', { name: 'Suggest a change in other.ts', exact: true }).press('Enter');
  const form = dialog.getByRole('region', { name: 'Hosted submission', exact: true });
  const lines = form.getByRole('combobox', { name: 'Added line', exact: true });
  const code = form.getByRole('textbox', { name: 'Replacement code' });
  const replacement = '  <em>new</em>\n\tsecond';
  await expect(lines).toBeFocused();
  await code.fill(replacement);
  await expect(form.getByRole('button', { name: 'Prepare submission preview' })).toBeDisabled();
  await lines.selectOption('7');
  await form.getByRole('combobox', { name: 'End line (optional)', exact: true }).selectOption('8');
  await form.getByRole('button', { name: 'Prepare submission preview' }).click();
  await expect(form.locator('[data-write-preview]')).toBeFocused();
  await expect(form).toContainText('Added lines 7–8 on pull request #12');
  await expect(form).toContainText('This does not apply the replacement.');
  expect(await form.locator('pre').last().textContent()).toBe(replacement);
  await expect(form.locator('pre em')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__writes.calls
    .find((call: any) => call.command === 'prepare_hosted_write').args.request)).toMatchObject({
    kind: 'fileComment', suggestion: true, line: { startLine: 7, line: 8, side: 'RIGHT' }, body: replacement,
  });
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
  await form.getByRole('button', { name: 'Publish suggestion on #12' }).click();
  await expect(form.locator('[data-write-receipt]')).toBeFocused();
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(1);
});

test('fork draft creation previews the account and exact text before a single immutable submission', async ({ page }) => {
  const { form } = await create(page);
  expect(await page.evaluate(() => (window as any).__writes.calls.filter((call: any) => call.command.includes('hosted_write')))).toHaveLength(0);
  await form.getByLabel('Pull request title', { exact: true }).press('Enter');
  await expect(form.locator('[data-write-preview]')).toBeFocused();
  await expect(form).toContainText('owned-author');
  await expect(form).toContainText('person/fork');
  await expect(form).toContainText('feature/owned');
  await expect(form).toContainText('a'.repeat(40));
  await expect(form).toContainText('<script>Original text</script>');
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
  const request = await page.evaluate(() => (window as any).__writes.calls.find((call: any) => call.command === 'prepare_hosted_write').args.request);
  expect(request).toEqual({ kind: 'createPull', headRemote: 'fork', headBranch: 'feature/owned', baseBranch: 'main', title: 'Original $(literal) title', body: '<script>Original text</script>\nSecond line', draft: true });
  await page.evaluate(() => (window as any).__writes.holdSubmit = true);
  await form.getByRole('button', { name: 'Create draft pull request', exact: true }).click({ clickCount: 2 });
  await page.evaluate(() => (window as any).__writes.finishSubmit());
  await expect(form.locator('[data-write-receipt]')).toBeFocused();
  await expect(form).toContainText('Provider confirmed');
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(1);
  const execution = await page.evaluate(() => (window as any).__writes.calls.find((call: any) => call.command === 'execute_hosted_write').args);
  expect(Object.keys(execution).sort()).toEqual(['operationId', 'repoId', 'token']);
  expect(execution.token).toBe('owned-1');
});

test('target-refusal keeps the file comment draft but removes stale checks', async ({ page }) => {
  const dialog = await inspect(page);
  await dialog.locator('summary').filter({ hasText: 'src/owned.ts' }).click();
  await dialog.getByRole('button', { name: 'Comment on file src/owned.ts', exact: true }).click();
  const form = dialog.getByRole('region', { name: 'Hosted submission' });
  const draft = form.getByLabel('File comment text', { exact: true });
  await draft.fill('Comment intended for the previous commit');
  await form.getByRole('button', { name: 'Prepare submission preview' }).click();
  const publish = form.getByRole('button', { name: 'Publish file comment on #12' });
  await expect(publish).toBeVisible();
  await page.evaluate(() => { (window as any).__writes.head = 'b'.repeat(40); });
  await publish.click();
  await expect(form.getByRole('alert')).toContainText('changed');
  await expect(draft).toHaveValue('Comment intended for the previous commit');
  await expect(dialog.getByRole('region', { name: 'Pull request inspection' })).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
});

for (const stage of ['discover', 'prepare', 'submit']) {
  test(`target-refusal at reviewer ${stage} retires stale eligibility and inspection`, async ({ page }) => {
    const dialog = await inspect(page);
    await dialog.getByRole('button', { name: 'Request reviewers', exact: true }).click();
    const form = dialog.getByRole('region', { name: 'Hosted submission', exact: true });
    await form.getByRole('button', { name: 'List eligible collaborators' }).click();
    await form.getByRole('button', { name: '@alice', exact: true }).click();
    const prepare = form.getByRole('button', { name: 'Prepare submission preview' });
    await expect(prepare).toBeEnabled();
    const submit = form.getByRole('button', { name: 'Request reviewed recipients on #12' });
    if (stage === 'submit') {
      await prepare.click();
      await expect(submit).toBeVisible();
    }
    await page.evaluate(() => { (window as any).__writes.head = 'b'.repeat(40); });
    if (stage === 'discover') await form.getByRole('button', { name: 'List eligible teams' }).click();
    else if (stage === 'submit') await submit.click();
    else await prepare.click();
    await expect(form.getByRole('alert')).toContainText(/changed|does not match/);
    await expect(dialog.getByRole('region', { name: 'Pull request inspection' })).toHaveCount(0);
    await expect(form.getByRole('list', { name: 'Eligible reviewers' })).toHaveCount(0);
    await expect(form.getByRole('list', { name: 'Selected reviewers' })).toHaveCount(0);
    await expect(prepare).toBeDisabled();
    expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
  });
}

test('head-refusal on an older draft preserves a freshly inspected head', async ({ page }) => {
  const dialog = await inspect(page);
  await dialog.getByRole('button', { name: 'Review pull request', exact: true }).click();
  const form = dialog.getByRole('region', { name: 'Hosted submission', exact: true });
  await form.getByLabel('Review text', { exact: true }).fill('For the previous head');
  await page.evaluate(() => { (window as any).__writes.head = 'b'.repeat(40); });
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await dialog.getByRole('button', { name: 'Inspect #12', exact: true }).click();
  const inspection = dialog.getByRole('region', { name: 'Pull request inspection', exact: true });
  await expect(inspection).toContainText('b'.repeat(40));
  await form.getByRole('button', { name: 'Prepare submission preview', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('changed');
  await expect(form).toContainText('a'.repeat(40));
  await expect(inspection).toContainText('b'.repeat(40));
});

for (const stage of ['prepare', 'submit']) {
  for (const action of ['Review', 'Merge']) {
    test(`head-refusal during ${action} ${stage} retires the inspection but preserves the draft`, async ({ page }) => {
      const dialog = await inspect(page);
      const inspection = dialog.getByRole('region', { name: 'Pull request inspection', exact: true });
      await dialog.getByRole('button', { name: `${action} pull request`, exact: true }).click();
      const form = dialog.getByRole('region', { name: 'Hosted submission', exact: true });
      const draft = form.getByLabel(action === 'Review' ? 'Review text' : 'Description', { exact: true });
      await draft.fill('Draft for original head');
      await expect(inspection).toBeVisible();
      const prepare = form.getByRole('button', { name: 'Prepare submission preview', exact: true });
      const submit = form.getByRole('button', { name: /^(Submit review comment for|Merge pull request) #12$/ });
      if (stage === 'submit') {
        await prepare.click();
        await expect(submit).toBeVisible();
      }
      await page.evaluate(() => { (window as any).__writes.head = 'b'.repeat(40); });
      if (stage === 'prepare') await prepare.click();
      else await submit.click();
      await expect(form.getByRole('alert')).toContainText('changed');
      await expect(draft).toHaveValue('Draft for original head');
      expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
      await expect(inspection).toHaveCount(0);
    });
  }
}
for (const [event, label] of [['approve', 'Submit approval'], ['requestChanges', 'Submit change request'], ['comment', 'Submit review comment']] as const) {
  test(`submits an explicit ${event} review for the captured commit`, async ({ page }) => {
    const dialog = await inspect(page);
    await dialog.getByRole('button', { name: 'Review pull request', exact: true }).click();
    const form = dialog.getByRole('region', { name: 'Hosted submission', exact: true });
    await form.getByRole('combobox', { name: 'Review action', exact: true }).selectOption(event);
    if (event !== 'approve') await form.getByLabel('Review text', { exact: true }).fill('Original review text');
    await form.getByRole('button', { name: 'Prepare submission preview', exact: true }).click();
    const request = await page.evaluate(() => (window as any).__writes.calls.find((call: any) => call.command === 'prepare_hosted_write').args.request);
    expect(request).toMatchObject({ kind: 'review', event, number: 12, expectedHeadOid: 'a'.repeat(40) });
    await form.getByRole('button', { name: `${label} for #12`, exact: true }).click();
    await expect(form).toContainText('Provider confirmed');
    await expect(dialog.getByRole('region', { name: 'Pull request inspection', exact: true })).toHaveCount(0);
  });
}
for (const [method, label] of [['merge', 'Merge pull request'], ['squash', 'Squash and merge'], ['rebase', 'Rebase and merge']] as const) {
  test(`prepares ${method} with head preconditions and retains only applicable merge text`, async ({ page }) => {
    const dialog = await inspect(page);
    await dialog.getByRole('button', { name: 'Merge pull request', exact: true }).click();
    const form = dialog.getByRole('region', { name: 'Hosted submission', exact: true });
    await form.getByLabel('Optional commit title', { exact: true }).fill('Owned merge title');
    await form.getByLabel('Description', { exact: true }).fill('Owned merge body');
    await form.getByRole('combobox', { name: 'Merge method', exact: true }).selectOption(method);
    await form.getByRole('button', { name: 'Prepare submission preview', exact: true }).click();
    const request = await page.evaluate(() => (window as any).__writes.calls.find((call: any) => call.command === 'prepare_hosted_write').args.request);
    expect(request).toEqual({ kind: 'merge', method, number: 12, expectedHeadOid: 'a'.repeat(40), title: method === 'rebase' ? '' : 'Owned merge title', body: method === 'rebase' ? '' : 'Owned merge body' });
    if (method === 'rebase') await expect(form).not.toContainText('Owned merge body');
    await form.getByRole('button', { name: `${label} #12`, exact: true }).click();
    await expect(form).toContainText('c'.repeat(40));
  });
}

test('editing discards the earlier token and requires a newly reviewed preview', async ({ page }) => {
  const { form } = await create(page);
  await form.getByRole('button', { name: 'Prepare submission preview', exact: true }).click();
  await form.getByRole('button', { name: 'Edit request', exact: true }).click();
  await form.getByLabel('Pull request title', { exact: true }).fill('Revised original title');
  await form.getByRole('button', { name: 'Prepare submission preview', exact: true }).click();
  await expect(form).toContainText('Revised original title');
  await form.getByRole('button', { name: 'Create draft pull request', exact: true }).click();
  const calls = await page.evaluate(() => (window as any).__writes.calls);
  expect(calls.find((call: any) => call.command === 'discard_hosted_write_plan').args.token).toBe('owned-1');
  expect(calls.find((call: any) => call.command === 'execute_hosted_write').args.token).toBe('owned-2');
});

test('a changed account refuses the old preview and preserves editable text', async ({ page }) => {
  const { form } = await create(page);
  await form.getByRole('button', { name: 'Prepare submission preview', exact: true }).click();
  await page.evaluate(() => (window as any).__writes.actor = 'changed-account');
  await form.getByRole('button', { name: 'Create draft pull request', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('account or head changed');
  await expect(form.getByLabel('Pull request title', { exact: true })).toHaveValue('Original $(literal) title');
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
  await form.getByRole('button', { name: 'Prepare submission preview', exact: true }).click();
  await expect(form).toContainText('changed-account');
});

test('an applied write with a lost reply remains unconfirmed and cannot replay its token', async ({ page }) => {
  const { dialog, form } = await create(page);
  await form.getByRole('button', { name: 'Prepare submission preview', exact: true }).click();
  await page.evaluate(() => (window as any).__writes.uncertain = true);
  await form.getByRole('button', { name: 'Create draft pull request', exact: true }).click();
  await expect(form).toContainText('may already have been applied');
  await expect(form.getByRole('button', { name: 'Create draft pull request', exact: true })).toHaveCount(0);
  await expect(form.getByRole('button', { name: 'Prepare submission preview', exact: true })).toHaveCount(0);
  await form.getByRole('button', { name: 'Inspect result on GitHub', exact: true }).click();
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(1);
  await expect(dialog).not.toContainText('Provider confirmed the submission');
});

test('cancelled preparation discards a late preview without submitting it', async ({ page }) => {
  const { form } = await create(page);
  await page.evaluate(() => (window as any).__writes.holdPrepare = true);
  await form.getByRole('button', { name: 'Prepare submission preview', exact: true }).click();
  await form.getByRole('button', { name: 'Cancel preparation', exact: true }).click();
  await page.evaluate(() => (window as any).__writes.finishPrepare());
  await expect(form.getByRole('alert')).toContainText('cancelled');
  await expect(form.locator('[data-write-preview]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
  await expect.poll(() => page.evaluate(() => (window as any).__writes.calls.filter((call: any) => call.command === 'discard_hosted_write_plan').length)).toBe(1);
});

test('stopping a submitted write preserves an unknown outcome when its reply is lost', async ({ page }) => {
  const { form } = await create(page);
  await form.getByRole('button', { name: 'Prepare submission preview', exact: true }).click();
  await page.evaluate(() => Object.assign((window as any).__writes, { holdSubmit: true, uncertain: true, cancelAck: false }));
  await form.getByRole('button', { name: 'Create draft pull request', exact: true }).click();
  await form.getByRole('button', { name: 'Stop waiting for submission', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('not yet acknowledged');
  await page.evaluate(() => (window as any).__writes.finishSubmit());
  await expect(form).toContainText('may already have been applied');
  await expect(form).not.toContainText('Provider confirmed');
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(1);
});

test('closing while a write completes preserves its definite confirmation in activity history', async ({ page }) => {
  const { dialog, form } = await create(page);
  await form.getByRole('button', { name: 'Prepare submission preview', exact: true }).click();
  await page.evaluate(() => (window as any).__writes.holdSubmit = true);
  await form.getByRole('button', { name: 'Create draft pull request', exact: true }).click();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(() => (window as any).__writes.finishSubmit());
  await expect.poll(() => page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).git.activityLogs().some((entry: any) => entry.status === 'success' && entry.description.includes('GitHub submission confirmed')))).toBe(true);
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(1);
});

test('compact submission fields and the reviewed action remain keyboard accessible without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 780 });
  const { form } = await create(page);
  await form.getByRole('button', { name: 'Prepare submission preview', exact: true }).click();
  await expect(form.locator('[data-write-preview]')).toBeFocused();
  expect(await form.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await form.getByRole('button', { name: 'Create draft pull request', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(form).toContainText('Provider confirmed');
});

test('preparation reports a ready preview in activity history without submitting', async ({ page }) => {
  const { dialog, form } = await create(page);
  await form.getByRole('button', { name: 'Prepare submission preview', exact: true }).click();
  await expect(form.locator('[data-write-preview]')).toBeFocused();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect.poll(() => page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    return git.activityLogs().some((entry: any) => entry.status === 'success' && entry.description === 'GitHub submission preview ready. Review before submitting.');
  })).toBe(true);
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
});

for (const [field, length] of [['Optional commit title', 257], ['Description', 65537]] as const) {
  test(`rebase ignores an overlength hidden ${field} while retaining the editable draft`, async ({ page }) => {
    const dialog = await inspect(page);
    await dialog.getByRole('button', { name: 'Merge pull request', exact: true }).click();
    const form = dialog.getByRole('region', { name: 'Hosted submission', exact: true });
    const draft = 'x'.repeat(length);
    await form.getByLabel(field, { exact: true }).fill(draft);
    const prepare = form.getByRole('button', { name: 'Prepare submission preview', exact: true });
    await expect(prepare).toBeDisabled();
    const method = form.getByRole('combobox', { name: 'Merge method', exact: true });
    await method.selectOption('rebase');
    await expect(prepare).toBeEnabled();
    await method.selectOption('merge');
    await expect(form.getByLabel(field, { exact: true })).toHaveValue(draft);
    await expect(prepare).toBeDisabled();
    await method.selectOption('rebase');
    await prepare.click();
    const request = await page.evaluate(() => (window as any).__writes.calls.find((call: any) => call.command === 'prepare_hosted_write').args.request);
    expect(request).toEqual({ kind: 'merge', method: 'rebase', number: 12, expectedHeadOid: 'a'.repeat(40), title: '', body: '' });
    expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
  });
}

test('repository templates are inert and append only by choice; submission sends the reviewed text', async ({ page }) => {
  const { form } = await create(page);
  const description = form.getByLabel('Description', { exact: true });
  const original = '<script>Original text</script>\nSecond line';
  const picker = form.getByRole('group', { name: 'Repository pull-request templates' });
  await expect.poll(() => page.evaluate(() => (window as any).__writes.calls
    .filter((call: any) => call.command === 'load_hosted_pull_templates').length)).toBe(0);
  await picker.getByRole('button', { name: 'Find repository templates' }).click();
  await expect(picker).toContainText('team/repo');
  await expect(picker).toContainText('release/default');
  const template = picker.getByLabel('Pull-request template');
  const preview = picker.locator('[data-template-preview]');
  await template.selectOption('.github/pull_request_template.md');
  await expect(preview).toHaveText('## General');
  await description.fill(original + '\nManual edit');
  await template.selectOption('docs/PULL_REQUEST_TEMPLATE/bug.md');
  await expect(preview).toContainText('<img src="invalid">');
  await expect(preview.locator('img')).toHaveCount(0);
  await template.selectOption('');
  await expect(preview).toHaveCount(0);
  await expect(description).toHaveValue(original + '\nManual edit');
  await template.selectOption('docs/PULL_REQUEST_TEMPLATE/bug.md');
  await picker.getByRole('button', { name: 'Append template to description' }).click();
  const exact = original + '\nManual edit\n\n## Bug\n<img src="invalid">';
  await expect(description).toHaveValue(exact);
  await form.getByRole('button', { name: 'Prepare submission preview' }).click();
  await expect(form.locator('[data-write-preview] pre')).toHaveJSProperty('textContent', exact);
  const before = await page.evaluate(() => ({
    applied: (window as any).__writes.applied,
    reads: (window as any).__writes.calls.filter((call: any) => call.command === 'load_hosted_pull_templates').map((call: any) => call.args.remote),
    prepare: (window as any).__writes.calls.find((call: any) => call.command === 'prepare_hosted_write').args.request,
  }));
  expect(before).toMatchObject({ applied: 0, reads: ['origin', 'origin', 'origin', 'origin'], prepare: { headRemote: 'fork', baseBranch: 'main', body: exact } });
  await form.getByRole('button', { name: 'Create draft pull request', exact: true }).click();
  await expect(form.locator('[data-write-receipt]')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__writes.submittedBody)).toBe(exact);
});

test('obsolete or retired template reads cannot replace the draft or enter its reviewed body', async ({ page }) => {
  const { form } = await create(page);
  const picker = form.getByRole('group', { name: 'Repository pull-request templates' });
  const description = form.getByLabel('Description', { exact: true });
  await description.fill('My draft survives');
  await picker.getByRole('button', { name: 'Find repository templates' }).click();
  const selector = picker.getByLabel('Pull-request template');
  await page.evaluate(() => { (window as any).__writes.holdTemplate = true; });
  await selector.selectOption('.github/pull_request_template.md');
  await expect(picker.getByRole('button', { name: 'Cancel template read' })).toBeVisible();
  await page.evaluate(() => { (window as any).__writes.holdTemplate = false; });
  await selector.selectOption('docs/PULL_REQUEST_TEMPLATE/bug.md');
  await expect(picker.locator('[data-template-preview]')).toContainText('## Bug');
  await page.evaluate(() => (window as any).__writes.finishTemplate());
  await expect(picker.locator('[data-template-preview]')).toContainText('## Bug');
  await expect(description).toHaveValue('My draft survives');
  await page.evaluate(() => { const fixture = (window as any).__writes; fixture.holdTemplate = true; fixture.finishTemplate = null; });
  await selector.selectOption('.github/pull_request_template.md');
  await expect(picker.getByRole('button', { name: 'Cancel template read' })).toBeVisible();
  await form.getByRole('button', { name: 'Prepare submission preview' }).click();
  await expect(form.locator('[data-write-preview] pre')).toHaveText('My draft survives');
  await page.evaluate(() => (window as any).__writes.finishTemplate());
  await expect(form.locator('[data-write-preview] pre')).toHaveText('My draft survives');
  await form.getByRole('button', { name: 'Edit request' }).click();
  await expect(description).toHaveValue('My draft survives');
  await expect(picker.locator('[data-template-preview]')).toHaveCount(0);
});

test('reviews exact GitHub user and team requests and reconciles a partial outcome without resubmitting', async ({ page }) => {
  const dialog = await inspect(page);
  await dialog.getByRole('button', { name: 'Request reviewers', exact: true }).click();
  const form = dialog.getByRole('region', { name: 'Hosted submission', exact: true });
  const calls = (command: string) => page.evaluate((name) =>
    (window as any).__writes.calls.filter((call: any) => call.command === name).map((call: any) => call.args), command);
  expect(await calls('load_hosted_reviewer_page')).toEqual([]);
  await form.getByRole('button', { name: 'List eligible collaborators' }).click();
  await form.getByRole('button', { name: '@alice', exact: true }).click();
  await form.getByRole('button', { name: 'List eligible teams' }).click();
  await form.getByRole('button', { name: 'Team desktop-team', exact: true }).click();
  await form.getByRole('button', { name: 'Prepare submission preview' }).click();
  const preview = form.locator('[data-write-preview]');
  await expect(preview).toContainText('owned-author');
  await expect(preview).toContainText('team/repo');
  await expect(preview.getByRole('list', { name: 'Reviewers to request' }).getByRole('listitem')).toHaveText(['@alice', 'Team desktop-team']);
  expect(await calls('execute_hosted_write')).toHaveLength(0);
  expect((await calls('load_hosted_reviewer_page')).map(({ query }: any) => query)).toEqual([
    expect.objectContaining({ number: 12, kind: 'user', expectedRepository: 'team/repo', expectedRepositoryId: null, expectedAccountId: null }),
    expect.objectContaining({ number: 12, kind: 'team', expectedRepository: 'team/repo', expectedRepositoryId: '44', expectedAccountId: '501' }),
  ]);
  expect((await calls('prepare_hosted_write'))[0].request).toEqual({ kind: 'requestReviewers', number: 12,
    expectedHeadOid: 'a'.repeat(40), expectedRepository: 'team/repo', expectedRepositoryId: '44', expectedAccountId: '501',
    selection: [{ id: '502', kind: 'user', name: 'alice', page: 1 }, { id: '601', kind: 'team', name: 'desktop-team', page: 1 }],
  });
  const submit = preview.getByRole('button', { name: 'Request reviewed recipients on #12' });
  await submit.click();
  const receipt = form.locator('[data-write-receipt]');
  await expect(receipt).toContainText('Now requested: @alice');
  await expect(receipt).toContainText('Not confirmed: Team desktop-team');
  await expect(receipt).toContainText('GitHub did not acknowledge the submission');
  await expect(submit).toHaveCount(0);
  expect(await calls('execute_hosted_write')).toHaveLength(1);
});

for (const action of ['close', 'reopen'] as const) {
  test(`pull state ${action} requires explicit reviewed consent and retires stale identity`, async ({ page }) => {
    await page.evaluate(value => (window as any).__writes.pullAction = value, action);
    const dialog = await inspect(page);
    const verb = action === 'close' ? 'Close' : 'Reopen';
    await dialog.getByRole('button', { name: verb + ' pull request…', exact: true }).click();
    const form = dialog.getByRole('region', { name: 'Hosted submission' });
    await expect(form.getByRole('heading', { name: verb + ' pull request #12' })).toBeFocused();
    await expect(form.locator('textarea')).toHaveCount(0);
    await form.getByRole('button', { name: 'Prepare submission preview' }).click();
    await expect(form.locator('[data-write-preview]')).toBeFocused();
    await expect(form).toContainText('owned-author');
    await expect(form).toContainText(action === 'close' ? 'Open → Closed' : 'Closed → Open');
    expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
    const submit = form.getByRole('button', { name: verb + ' pull request #12', exact: true });
    if (action === 'close') {
      await page.evaluate(() => (window as any).__writes.actor = 'other');
      await submit.click();
      await expect(form).toContainText('The account or head changed');
      expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
    } else {
      await page.evaluate(() => (window as any).__writes.uncertain = true);
      await submit.click();
      await expect(form).toContainText('Its preview cannot be reused');
      expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(1);
    }
    await expect(submit).toHaveCount(0);
    await expect(form.locator('[data-write-receipt]')).toHaveCount(0);
  });
}

test('merged source branch deletion requires a separate review and explicit confirmation', async ({ page }) => {
  await page.evaluate(() => (window as any).__writes.cleanupBranch = 'topic/owned');
  const dialog = await inspect(page);
  await dialog.getByRole('button', { name: 'Review source branch deletion…' }).click();
  const form = dialog.getByRole('region', { name: 'Hosted submission' });
  await expect(form.locator('textarea')).toHaveCount(0);
  await form.getByRole('button', { name: 'Prepare submission preview' }).click();
  const preview = form.locator('[data-write-preview]');
  await expect(preview).toContainText('refs/heads/topic/owned');
  await expect(preview).toContainText('team/repo');
  await expect(preview).toContainText('Git uses its own push credentials');
  const request = await page.evaluate(() => Object.values((window as any).__writes.plans as Record<string, any>)[0].plan.request);
  expect(request).toMatchObject({ kind: 'cleanupBranch', branch: 'topic/owned', revision: { number: 12, repositoryNodeId: 'R_owned', pullNodeId: 'PR_owned' } });
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
  await form.getByRole('button', { name: 'Delete remote branch topic/owned', exact: true }).click();
  await expect(form.locator('[data-write-receipt]')).toContainText('Remote branch deleted');
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(1);
});

test('pull state review retires on a new inspection', async ({ page }) => {
  await page.evaluate(() => (window as any).__writes.pullAction = 'close');
  const dialog = await inspect(page);
  await expect(dialog.getByRole('button', { name: 'Review source branch deletion…' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close pull request…', exact: true }).click();
  await dialog.getByRole('button', { name: 'Prepare submission preview' }).click();
  await expect(dialog.locator('[data-write-preview]')).toBeVisible();
  await dialog.getByRole('button', { name: 'Inspect #12', exact: true }).click();
  await expect(dialog.getByRole('region', { name: 'Hosted submission' })).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__writes.applied)).toBe(0);
});
