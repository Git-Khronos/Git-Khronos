import { expect, test, type Page } from '@playwright/test';
async function open(page: Page) {
  await page.getByRole('button', { name: /^Workspace: / }).click();
  await page.getByRole('menuitem', { name: 'Reviews and checks', exact: true }).click();
  return page.getByRole('dialog', { name: 'Workspace center', exact: true });
}
async function openCi(page: Page) {
  const dialog = await open(page);
  await dialog.getByRole('button', { name: 'CI/CD', exact: true }).click();
  await expect(dialog.getByText('GitHub Actions', { exact: true })).toBeVisible();
  return dialog;
}
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.commit-row').first()).toBeVisible();
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const git = app.git;
    git.systemInfo.update((info: any) => ({ ...info, appVersion: 'renderer test' }));
    git.repositories.update((items: any[]) => items.map(repo => ({ ...repo, remotes: [{ name: 'origin', fetchUrl: 'git@github.com:team/repo.git', pushUrl: 'git@github.com:fork/repo.git' }] })));
    const fixture = { discussionFailure: null as string | null, issueAccount: 'U_reader', issueBody: 'Original issue text', issueLost: false, calls: [] as any[], hold: false, jobsHold: false, inlineHold: false, inlineSuggestion: false, threadsHold: false, jobsFail: false, fail: false, partial: false, rerun: false, pullHead: 'a'.repeat(40), emptyIssuesFirst: false, changedFilterAccount: false, finish: null as (() => void) | null };
    (window as any).__hosting = fixture;
    (window as any).__TAURI_INTERNALS__ = { invoke: async (command: string, args: any) => {
      fixture.calls.push({ command, args });
      if (command === 'load_hosted_issue') return { ...args.query, accountId: fixture.issueAccount, account: 'fixture-reader',
        repositoryId: 'R_owned', title: 'Original title', body: fixture.issueBody, updatedAt: '2026-01-02T03:04:05Z' };
      if (command === 'prepare_issue_edit') return { token: 'owned-token', edit: args.edit };
      if (command === 'discard_issue_edit') return true;
      if (command === 'submit_issue_edit') {
        if (fixture.issueLost) throw { kind: 'hostingIssueUncertain' };
        const { edit } = fixture.calls.find(call => call.command === 'prepare_issue_edit').args;
        return { ...edit.original, title: edit.title, body: edit.body };
      }
      if (command === 'load_hosting_page') {
        if (fixture.fail) throw { kind: 'hostingUnavailable', message: 'GitHub data could not be loaded.', hint: 'Check gh authentication.' };
        const index = args.query?.page ?? 1;
        const page = { repository: 'team/repo', page: index, nextPage: index < 3 ? index + 1 : null, mayHaveMore: index < 3, entries: fixture.emptyIssuesFirst && args.section === 'issues' && index === 1 ? [] : [{ issueId: args.section === "issues" ? "I_12" : undefined, number: String(11 + index), title: '<script>literal title</script>', state: `${args.query?.state ?? 'open'} · draft`, author: 'reviewer', url: `https://github.com/team/repo/${args.section === "issues" ? "issues" : "pull"}/${11 + index}`, branch: 'feature', commitOid: fixture.pullHead, body: 'Original pull description', runAttempt: 2 }] };
        if (fixture.hold) return new Promise(resolve => fixture.finish = () => resolve(page));
        return page;
      }
      if (command === 'load_hosted_filtered_pull_page') {
        const { page: index, filters, state, scope } = args.query;
        if (scope && fixture.changedFilterAccount) throw { kind: 'hostingStale', message: 'This filtered list belongs to a different GitHub account.', hint: null };
        const value = { scope: { repository: 'team/repo', repositoryId: '44', accountId: '791', state, filters }, account: 'fixture-reader',
          page: { repository: 'team/repo', page: index, nextPage: index === 1 ? 2 : null, mayHaveMore: index === 1,
            entries: index === 1 ? [] : [{ number: '33', title: 'Matching pull request', state, author: 'target', url: 'https://github.com/team/repo/pull/33', branch: 'feature-extra', commitOid: 'a'.repeat(40), body: '<b>literal</b>', runAttempt: null }] } };
        if (fixture.hold) return new Promise(resolve => fixture.finish = () => resolve(value));
        return value;
      }
      if (command === 'list_ci_providers') return (window as any).__ciProviders ?? [{ id: 'githubActions', label: 'GitHub Actions', available: true }];
      if (command === 'load_ci_runs') {
        if (fixture.fail) throw { kind: 'hostingUnavailable', message: 'GitHub data could not be loaded.', hint: 'Check gh authentication.' };
        const run = { id: '12', name: '<script>literal title</script>', status: 'failure', statusText: 'completed · failure', branch: 'feature', commitOid: 'a'.repeat(40), author: 'reviewer', url: 'https://github.com/team/repo/actions/runs/12', attempt: 2, hasDetails: true };
        const page = { provider: args.provider, repository: 'team/repo', page: args.query?.page ?? 1, nextPage: null, mayHaveMore: false, runs: [run] };
        if (fixture.hold) return new Promise(resolve => fixture.finish = () => resolve(page));
        return page;
      }
      if (command === 'load_hosted_review') {
        if (args.expectedHeadOid !== fixture.pullHead) throw { kind: 'hostingStale', message: 'The pull request changed while loading. Reload before reviewing.' };
        const query = args.query ?? { filesPage: 1, reviewsPage: 1, checksPage: 1, statusesPage: 1 };
        return { headOid: args.expectedHeadOid, baseBranch: 'main', headBranch: 'feature', query,
          ...(fixture.commitRevision ? { commitRevision: { repository: 'team/repo', repositoryNodeId: 'R_owned',
            pullNodeId: 'PR_owned', number: args.pullNumber, baseOid: 'b'.repeat(40), headOid: args.expectedHeadOid } } : {}),
          sections: { files: true, reviews: true, checks: !fixture.partial, statuses: !fixture.partial },
          warnings: fixture.partial ? ['Check runs could not be loaded.', 'Commit status contexts could not be loaded.'] : [],
          files: [{ path: query.filesPage === 1 ? 'file.ts' : 'file-page-2.ts', state: 'modified', additions: 1, deletions: 2, patch: null, commentBlobOid: null, commentLines: [] }],
          reviews: query.reviewsPage === 1 ? [
            { name: 'reviewer', state: 'CHANGES_REQUESTED', body: 'Test the edge case', commitOid: args.expectedHeadOid },
            { name: 'former', state: 'APPROVED', body: 'Old approval', commitOid: 'b'.repeat(40) },
          ] : [{ name: 'unknown', state: 'APPROVED', body: 'No revision', commitOid: '' }],
          currentReviews: [{ name: 'reviewer', state: 'APPROVED', commitOid: 'b'.repeat(40), submittedAt: '2026-10-31T00:00:00Z' }],
          checks: fixture.partial ? [] : fixture.rerun ? [
            { name: 'unit', state: 'completed · success', body: 'Check #43 · Suite #8' },
          ] : [
            { name: 'unit', state: 'completed · failure', body: 'Check #42 · Suite #8 · Started 2026-11-30T12:00:00Z' },
            { name: 'unit', state: 'completed · success', body: 'Check #41 · Suite #7' },
            { name: 'lint', state: 'queued', body: '' },
          ],
          legacyStatuses: fixture.partial ? [] : [{ name: 'external-ci', state: 'failure', body: 'Owned failed status' }], legacyState: fixture.partial ? null : 'failure',
          filesMayHaveMore: query.filesPage < 2, reviewsMayHaveMore: query.reviewsPage < 2, checksMayHaveMore: query.checksPage < 2, statusesMayHaveMore: query.statusesPage < 2 };
      }
      if (command === 'load_hosted_pull_commits') {
        if (fixture.commitRevisionStale) throw { kind: 'staleHostedPullRevision', message: 'The pull request head changed. Reload the pull request to view its new commits.' };
        const second = args.query.cursor === 'commits-next', oid = (second ? 'a' : 'c').repeat(40);
        return { revision: args.query.revision, account: 'fixture-reader', accountId: 'U_reader', total: 2,
          nextCursor: second ? null : 'commits-next',
          commits: [{ oid, headline: second ? 'Second owned commit' : '<b>First commit</b>', author: 'Fixture',
            committedAt: '2026-01-02T03:04:05Z', url: `https://github.com/team/repo/commit/${oid}` }] };
      }
      if (fixture.discussionFailure && (command === 'load_hosted_inline_comments' || command === 'load_hosted_threads')) {
        throw { kind: fixture.discussionFailure, message: 'Discussion unavailable.', hint: null };
      }
      if (command === 'load_hosted_inline_comments') {
        const page = args.query.page;
        const result = { account: 'fixture-reader', accountId: '791', page, mayHaveMore: page === 1,
          comments: [{ id: `${page}`, author: 'reviewer', path: 'file.ts',
            body: page === 1 ? '<b>literal review text</b>' : 'Comment on old revision',
            line: page === 1 ? 7 : null, side: page === 1 ? 'RIGHT' : null,
            bodyTruncated: false, fileComment: false, replyTo: page === 1 ? null : '1',
            suggestion: page === 1 && fixture.inlineSuggestion ? {
              startLine: 5, endLine: 7, replacement: '  <i>replacement</i>\n\tsecond line',
              url: 'https://github.com/team/repo/pull/12#discussion_r1',
            } : null }] };
        if (fixture.inlineHold) return new Promise(resolve => fixture.finish = () => resolve(result));
        return result;
      }
      if (command === 'prepare_local_hosted_suggestion') return {
        token: 'owned-local-token', review: { path: 'file.ts', headOid: args.selection.headOid,
          reference: 'refs/heads/feature', startLine: 5, endLine: 7, original: 'old\nold\nold\n',
          replacement: '  <i>replacement</i>\n\tsecond line' },
      };
      if (command === 'apply_local_hosted_suggestion') return { path: 'file.ts', status: 'saved', warning: null };
      if (command === 'discard_local_hosted_suggestion') return true;
      if (command === 'load_hosted_threads') {
        const second = args.query.cursor === 'next-cursor';
        const result = { account: 'fixture-reader', accountId: 'U_reader', nextCursor: second ? null : 'next-cursor',
          threads: [{ id: second ? 'PRRT_second' : 'PRRT_first', path: second ? 'old.ts' : '<b>literal.ts</b>',
            line: second ? null : 7, resolved: second, outdated: second, canChangeState: false, author: 'reviewer', url: null }] };
        if (fixture.threadsHold) return new Promise(resolve => fixture.finish = () => resolve(result));
        return result;
      }
      if (command === 'load_ci_job_log') {
        if (fixture.jobLogError) throw fixture.jobLogError;
        const result = { text: 'owned log <b>literal</b>\nsecond line', truncated: true };
        if (fixture.jobLogHeld) return new Promise(resolve => fixture.finishJobLog = () => resolve(result));
        return result;
      }
      if (command === 'load_ci_run_details') {
        if (fixture.jobsFail) throw { kind: 'hostingUnavailable', message: 'GitHub data could not be loaded.', hint: null };
        const value = { repository: args.selection.repository, runId: args.selection.runId, runAttempt: args.selection.runAttempt, headOid: args.selection.headOid, workflowName: 'CI', runStatus: 'completed', runConclusion: 'cancelled',
          runUrl: `https://github.com/team/repo/actions/runs/${args.selection.runId}/attempts/${args.selection.runAttempt}`, page: args.page, nextPage: args.page < 2 ? 2 : null, mayHaveMore: args.page < 2,
          jobs: [
            { id: '2', name: '<b>renderer</b>', status: 'completed', conclusion: 'failure', hasStepData: true, stepsTruncated: false, url: 'https://github.com/team/repo/actions/runs/12/job/2', steps: [{ number: 1, name: 'setup', status: 'completed', conclusion: 'success' }, { number: 2, name: 'unit tests', status: 'completed', conclusion: 'failure' }] },
            { id: '3', name: 'lint', status: 'completed', conclusion: 'failure', hasStepData: true, stepsTruncated: false, url: null, steps: [] },
            { id: '4', name: 'e2e', status: 'completed', conclusion: 'cancelled', hasStepData: false, stepsTruncated: false, url: null, steps: [] },
            { id: '5', name: 'docs', status: 'in_progress', conclusion: null, hasStepData: false, stepsTruncated: false, url: null, steps: [] }] };
        if (fixture.jobsHold) return new Promise(resolve => fixture.finish = () => resolve(value));
        return value;
      }
      if (command === 'create_branch_reference') {
        const repository = git.repository();
        return { ...repository, branches: [...repository.branches, {
          name: args.name, fullName: 'refs/heads/' + args.name, oid: args.oid, current: false, remote: false,
        }] };
      }
      if (command === 'cancel_git_operation') return true;
      if (command === 'refresh_repository' || command === 'refresh_repository_metadata') return git.repository();
      if (command === 'refresh_repository_status') return git.repository().status;
      return null;
    } };
  });
});

for (const disclosure of ['Inline review comments', 'Review conversations']) {
  test(`${disclosure}: only a stale response retires the captured PR and its checks`, async ({ page }) => {
    const dialog = await open(page);
    await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
    const inspect = dialog.getByRole('button', { name: 'Inspect #12', exact: true });
    await inspect.click();
    const inspection = dialog.getByRole('region', { name: 'Pull request inspection' });
    await inspection.getByText(disclosure, { exact: true }).click();
    const load = inspection.getByRole('button', { name: `Load ${disclosure.toLowerCase()}`, exact: true });
    await page.evaluate(() => (window as any).__hosting.discussionFailure = 'hostingUnavailable');
    await load.click();
    await expect(inspection.getByRole('alert')).toContainText('Discussion unavailable.');
    await expect(inspection).toContainText('completed · failure');
    await expect(inspection).toContainText('APPROVED');
    await page.evaluate(() => (window as any).__hosting.discussionFailure = 'hostingStale');
    await load.click();
    await expect(inspection).toHaveCount(0);
    await expect(inspect).toHaveCount(0);
    await expect(dialog.getByRole('alert')).toContainText('Discussion unavailable.');
  });
}

test('inline review comments load on demand, page with the same account, and discard a closed request', async ({ page }) => {
  const dialog = await open(page);
  const comments = dialog.locator('gk-hosted-inline-comments');
  const disclosure = comments.getByText('Inline review comments', { exact: true });
  const load = comments.getByRole('button', { name: 'Load inline review comments', exact: true });
  const calls = () => page.evaluate(() => (window as any).__hosting.calls.filter((call: any) => call.command === 'load_hosted_inline_comments'));
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await dialog.getByRole('button', { name: 'Inspect #12', exact: true }).click();
  await disclosure.click();
  expect(await calls()).toHaveLength(0);
  await page.evaluate(() => (window as any).__hosting.inlineHold = true);
  await load.click();
  await disclosure.click();
  await page.evaluate(() => {
    const fixture = (window as any).__hosting;
    fixture.inlineHold = false;
    fixture.finish();
  });

  await disclosure.click();
  await expect(comments.getByRole('listitem')).toHaveCount(0);
  await load.click();
  await expect(comments.getByRole('status')).toBeFocused();
  await expect(comments.getByRole('listitem')).toContainText('Head line 7');
  await expect(comments.getByRole('listitem')).toContainText('<b>literal review text</b>');
  await expect(comments.locator('blockquote b')).toHaveCount(0);
  await comments.getByRole('button', { name: 'Next inline review comments page' }).click();
  await expect(comments.getByRole('listitem')).toContainText('No line on the inspected commit');
  expect((await calls()).at(-1).args.query).toEqual({ pullNumber: 12, headOid: 'a'.repeat(40), page: 2, expectedAccountId: '791' });
});

test('a current incoming suggestion shows its literal replacement and opens only that GitHub comment', async ({ page }) => {
  const dialog = await open(page);
  const comments = dialog.locator('gk-hosted-inline-comments');
  await page.evaluate(() => (window as any).__hosting.inlineSuggestion = true);
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await dialog.getByRole('button', { name: 'Inspect #12', exact: true }).click();
  await comments.getByText('Inline review comments', { exact: true }).click();
  await comments.getByRole('button', { name: 'Load inline review comments', exact: true }).click();
  await expect(comments.getByRole('listitem')).toContainText('Head lines 5–7');
  expect(await comments.locator('pre code').textContent()).toBe('  <i>replacement</i>\n\tsecond line');
  await expect(comments.locator('pre i')).toHaveCount(0);
  await comments.getByRole('button', { name: 'Open suggestion #1 on GitHub', exact: true }).click();
  const calls = await page.evaluate(() => (window as any).__hosting.calls);
  expect(calls.filter((call: any) => call.command === 'open_external_url').map((call: any) => call.args.url))
    .toEqual(['https://github.com/team/repo/pull/12#discussion_r1']);
  expect(calls.filter((call: any) => /execute|apply|prepare_hosted_write/.test(call.command))).toEqual([]);
  await comments.getByRole('button', { name: 'Next inline review comments page' }).click();
  await expect(comments.getByRole('listitem')).toContainText('No line on the inspected commit');
  await expect(comments.getByRole('button', { name: 'Open suggestion #1 on GitHub', exact: true })).toHaveCount(0);
});

test('local suggestion confirmation uses the native token and a page change retires consent', async ({ page }) => {
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    app.git.systemInfo.update((info: any) => ({ ...info, hostedSuggestionLocalAvailable: true }));
    app.git.repositories.update((items: any[]) => items.map(repo => ({ ...repo, headOid: 'a'.repeat(40) })));
    (window as any).__hosting.inlineSuggestion = true;
  });
  const dialog = await open(page);
  const comments = dialog.locator('gk-hosted-inline-comments');
  const review = comments.getByRole('region', { name: 'Review local suggestion', exact: true });
  const prepare = comments.getByRole('button', { name: 'Review suggestion #1 locally', exact: true });
  const calls = (command: string) => page.evaluate(name => (window as any).__hosting.calls.filter((call: any) => call.command === name), command);
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await dialog.getByRole('button', { name: 'Inspect #12', exact: true }).click();
  await comments.getByText('Inline review comments', { exact: true }).click();
  await comments.getByRole('button', { name: 'Load inline review comments', exact: true }).click();
  await prepare.click();
  await expect(review).toBeFocused();
  await expect(review.locator('[aria-label="Original lines"]')).toContainText('old');
  await comments.getByRole('button', { name: 'Next inline review comments page' }).click();
  await expect(review).toHaveCount(0);
  expect(await calls('discard_local_hosted_suggestion')).toHaveLength(1);
  expect(await calls('apply_local_hosted_suggestion')).toHaveLength(0);
  await comments.getByRole('button', { name: 'Previous inline review comments page' }).click();
  await prepare.click();
  await review.getByRole('button', { name: 'Apply to working file', exact: true }).click();
  await expect.poll(async () => (await calls('apply_local_hosted_suggestion')).length).toBe(1);
  expect((await calls('prepare_local_hosted_suggestion'))[0].args.selection).toEqual({
    number: 12, headOid: 'a'.repeat(40), accountId: '791', commentId: '1',
  });
  const executed = (await calls('apply_local_hosted_suggestion'))[0].args;
  expect(executed.token).toBe('owned-local-token');
  expect(Object.keys(executed).sort()).toEqual(['operationId', 'repoId', 'token']);
  await expect(review).toHaveCount(0);
});

test('only explicit loads contact GitHub and inspections bind to the captured PR head', async ({ page }) => {
  const dialog = await open(page);
  expect(await page.evaluate(() => (window as any).__hosting.calls.filter((call: any) => call.command.startsWith('load_host')))).toHaveLength(0);
  await expect(dialog).toContainText('current account');
  await expect(dialog.getByLabel('GitHub remote', { exact: true })).toHaveValue('origin');
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await expect(dialog).toContainText('<script>literal title</script>');
  await expect(dialog).toContainText('More records may exist');
  await dialog.getByRole('button', { name: 'Inspect #12', exact: true }).click();
  const inspection = dialog.getByRole('region', { name: 'Pull request inspection', exact: true });
  await expect(inspection).toContainText('CHANGES_REQUESTED');
  await expect(inspection).toContainText('completed · failure');
  await expect(inspection).toContainText('a'.repeat(40));
  await inspection.getByText('file.ts · modified', { exact: false }).click();
  await expect(inspection).toContainText('No textual patch supplied');
  await expect(inspection).toContainText('More files may exist');
  const call = await page.evaluate(() => (window as any).__hosting.calls.find((call: any) => call.command === 'load_hosted_review'));
  expect(call.args).toMatchObject({ remote: 'origin', pullNumber: 12, expectedHeadOid: 'a'.repeat(40) });
  await dialog.getByLabel('Hosted section', { exact: true }).selectOption('issues');
  await expect(inspection).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Inspect #12', exact: true })).toHaveCount(0);
});

test('review conversations load independently, page by cursor and retire on close', async ({ page }) => {
  const dialog = await open(page);
  const threads = dialog.locator('gk-hosted-review-threads');
  const disclosure = threads.getByText('Review conversations', { exact: true });
  const load = threads.getByRole('button', { name: 'Load review conversations', exact: true });
  const requests = () => page.evaluate(() => (window as any).__hosting.calls
    .filter((call: any) => call.command === 'load_hosted_threads').map((call: any) => call.args.query));
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await dialog.getByRole('button', { name: 'Inspect #12', exact: true }).click();
  await disclosure.click();
  expect(await requests()).toHaveLength(0);
  await page.evaluate(() => (window as any).__hosting.threadsHold = true);
  await load.click();
  await expect(threads.getByRole('status')).toContainText('Loading');
  await disclosure.click();
  await expect.poll(() => page.evaluate(() => (window as any).__hosting.calls
    .some((call: any) => call.command === 'cancel_git_operation'))).toBeTruthy();
  await page.evaluate(() => {
    const fixture = (window as any).__hosting;
    fixture.threadsHold = false;
    fixture.finish();
  });
  await disclosure.click();
  await expect(threads.getByRole('listitem')).toHaveCount(0);
  await load.click();
  await expect(threads.getByRole('status')).toBeFocused();
  await expect(threads.getByRole('listitem')).toContainText('Open · <b>literal.ts</b> · Line 7');
  await expect(threads.getByRole('button', { name: 'Resolve conversation', exact: true })).toHaveCount(0);
  await expect(threads.locator('li b')).toHaveCount(0);
  await threads.getByRole('button', { name: 'Next review conversations page' }).click();
  await expect(threads.getByRole('listitem')).toContainText('Resolved · Outdated · old.ts');
  expect((await requests()).at(-1)).toEqual({ pullNumber: 12, headOid: 'a'.repeat(40), cursor: 'next-cursor', expectedAccountId: 'U_reader' });
  await threads.getByRole('button', { name: 'Previous review conversations page' }).click();
  await expect(threads.getByRole('listitem')).toContainText('Line 7');
  expect((await requests()).at(-1)).toMatchObject({ cursor: null, expectedAccountId: 'U_reader' });
});

test('reports provider failures without substituting empty success', async ({ page }) => {
  const dialog = await open(page);
  await page.evaluate(() => (window as any).__hosting.fail = true);
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('GitHub data could not be loaded');
  await expect(dialog).not.toContainText('records loaded');
});

test('a late CI cancel rejection cannot publish feedback or unlock cancellation for a newer read', async ({ page }) => {
  const dialog = await openCi(page);
  const load = dialog.getByRole('button', { name: 'Load runs', exact: true });
  const cancel = dialog.getByRole('button', { name: 'Cancel request', exact: true });
  await page.evaluate(() => {
    const w = window as any, fixture = w.__hosting, bridge = w.__TAURI_INTERNALS__;
    fixture.hold = true;
    const invoke = bridge.invoke;
    fixture.cancels = [];
    bridge.invoke = (command: string, args: unknown) => command === 'cancel_git_operation'
      ? new Promise((resolve, reject) => fixture.cancels.push({ resolve, reject }))
      : invoke(command, args);
  });
  await load.click(); await cancel.click();
  await page.evaluate(() => (window as any).__hosting.finish());
  await load.click(); await cancel.click();
  await expect(cancel).toBeDisabled();
  await page.evaluate(async () => {
    (window as any).__hosting.cancels[0].reject(new Error('retired cancel'));
    await new Promise(resolve => setTimeout(resolve));
  });
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(cancel).toBeDisabled();
  await page.evaluate(() => {
    const f = (window as any).__hosting;
    f.cancels[1].resolve(true); f.finish(); f.hold = false;
  });
  await load.click();
  await expect(dialog).toContainText('<script>literal title</script>');
});

test('cancellation and closing reject late successful hosted responses', async ({ page }) => {
  let dialog = await open(page);
  await page.evaluate(() => (window as any).__hosting.hold = true);
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await dialog.getByRole('button', { name: 'Cancel hosted request', exact: true }).click();
  await page.evaluate(() => (window as any).__hosting.finish());
  await expect(dialog.getByRole('alert')).toContainText('cancelled');
  await expect(dialog).not.toContainText('records loaded');
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(() => (window as any).__hosting.finish());
  await expect.poll(() => page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).git.busy())).toBe(false);
  dialog = await open(page);
  await expect(dialog).not.toContainText('records loaded');
});

test('a changed fetch destination immediately hides earlier hosted state', async ({ page }) => {
  const dialog = await open(page);
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await expect(dialog).toContainText('records loaded');
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.repositories.update((items: any[]) => items.map(repo => ({ ...repo, remotes: [{ ...repo.remotes[0], fetchUrl: 'https://github.com/other/project.git' }] })));
  });
  await expect(dialog).not.toContainText('records loaded');
});

test('pages lists and scopes open, closed and all queries without loading on selection changes', async ({ page }) => {
  const dialog = await open(page);
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await expect(dialog.getByRole('navigation', { name: 'hosted records pages', exact: true })).toContainText('Page 1');
  await expect(dialog.getByRole('button', { name: 'Previous hosted records page', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Next hosted records page', exact: true }).click();
  await expect(dialog.getByRole('navigation', { name: 'hosted records pages', exact: true })).toContainText('Page 2');
  await expect(dialog.getByRole('button', { name: 'Inspect #13', exact: true })).toBeVisible();
  await expect(dialog.locator('[data-hosted-page-status]')).toBeFocused();
  await dialog.getByRole('button', { name: 'Previous hosted records page', exact: true }).click();
  await expect(dialog.getByRole('navigation', { name: 'hosted records pages', exact: true })).toContainText('Page 1');
  await dialog.getByLabel('Record state', { exact: true }).selectOption('closed');
  await expect(dialog).not.toContainText('records loaded');
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await expect(dialog).toContainText('closed · draft');
  const calls = await page.evaluate(() => (window as any).__hosting.calls.filter((call: any) => call.command === 'load_hosting_page'));
  expect(calls.map((call: any) => call.args.query)).toEqual([{ page: 1, state: 'open', branch: null }, { page: 2, state: 'open', branch: null }, { page: 1, state: 'open', branch: null }, { page: 1, state: 'closed', branch: null }]);
  await dialog.getByLabel('Record state', { exact: true }).selectOption('all');
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await expect(dialog).toContainText('all · draft');
});

test('an empty issues page still permits advancing past pull-request records', async ({ page }) => {
  const dialog = await open(page);
  await page.evaluate(() => (window as any).__hosting.emptyIssuesFirst = true);
  await dialog.getByLabel('Hosted section', { exact: true }).selectOption('issues');
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await expect(dialog).toContainText('No records on this API page');
  await dialog.getByRole('button', { name: 'Next hosted records page', exact: true }).click();
  await expect(dialog).toContainText('1 records loaded');
  await expect(dialog.getByRole('navigation', { name: 'hosted records pages', exact: true })).toContainText('Page 2');
});

test('binds detail pages to the captured head and distinguishes historical decisions and legacy failures', async ({ page }) => {
  const dialog = await open(page);
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await dialog.getByRole('button', { name: 'Inspect #12', exact: true }).click();
  const inspection = dialog.getByRole('region', { name: 'Pull request inspection', exact: true });
  await expect(inspection.getByRole('list', { name: 'Latest submitted review decisions', exact: true })).toContainText('APPROVED');
  await expect(inspection.getByRole('listitem').filter({ hasText: 'APPROVED' })).toContainText('Review on another commit: ' + 'b'.repeat(40));
  const history = inspection.getByRole('article');
  await expect(history.filter({ hasText: 'Old approval' })).toContainText('Review on another commit: ' + 'b'.repeat(40));
  await expect(history.filter({ hasText: 'Test the edge case' })).toContainText('Review on inspected head');
  await expect(inspection).toContainText('Earlier attempts may be omitted');
  await expect(inspection.locator('p').filter({ hasText: 'unit · completed · failure' })).toContainText('Check #42 · Suite #8');
  await expect(inspection.locator('p').filter({ hasText: 'unit · completed · success' })).toContainText('Check #41 · Suite #7');
  await expect(inspection.locator('p').filter({ hasText: 'lint · queued' })).toContainText('Run details unavailable');
  await expect(inspection).toContainText('Provider combined commit-status state: failure');
  await expect(inspection).toContainText('external-ci · failure');
  for (const [name, field] of [['changed files', 'filesPage'], ['review history', 'reviewsPage'], ['check runs', 'checksPage'], ['status contexts', 'statusesPage']] as const) {
    await inspection.getByRole('button', { name: `Next ${name} page`, exact: true }).click();
    await expect(inspection.getByRole('navigation', { name: `${name} pages`, exact: true })).toContainText('Page 2');
    const call = await page.evaluate(() => (window as any).__hosting.calls.filter((call: any) => call.command === 'load_hosted_review').at(-1));
    await expect(inspection.getByRole('button', { name: `Next ${name} page`, exact: true })).toBeDisabled();
    expect(call.args.query[field]).toBe(2);
    expect(call.args.expectedHeadOid).toBe('a'.repeat(40));
  }
  await expect(inspection).toContainText('file-page-2.ts');
  await expect(history.filter({ hasText: 'No revision' })).toContainText('Review commit unknown');
  await expect(history.filter({ hasText: 'Old approval' })).toHaveCount(0);
});

test('refresh replaces rerun results on the captured head and retires the snapshot on drift', async ({ page }) => {
  const dialog = await open(page);
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  const inspect = dialog.getByRole('button', { name: 'Inspect #12', exact: true });
  await inspect.click();
  const region = dialog.getByRole('region', { name: 'Pull request inspection' });
  const refresh = region.getByRole('button', { name: 'Refresh inspection' });
  await region.getByRole('button', { name: 'Next check runs page' }).click();
  await expect(region.getByRole('navigation', { name: 'check runs pages' })).toContainText('Page 2');
  await expect(region).toContainText('Check #42');
  await page.evaluate(() => (window as any).__hosting.rerun = true);
  await refresh.click();
  await expect(region).toContainText('Check #43 · Suite #8');
  await expect(region).not.toContainText('Check #42');
  await expect(region.getByRole('navigation', { name: 'check runs pages' })).toContainText('Page 1');
  await page.evaluate(() => (window as any).__hosting.pullHead = 'c'.repeat(40));
  await refresh.click();
  await expect(dialog).toContainText('The pull request changed while loading');
  await expect(region).toHaveCount(0);
  await expect(inspect).toHaveCount(0);
  const heads = await page.evaluate(() => (window as any).__hosting.calls
    .filter((c: any) => c.command === 'load_hosted_review').map((c: any) => c.args.expectedHeadOid));
  expect(heads).toEqual(Array(4).fill('a'.repeat(40)));
});

test('an approval follows its original commit through a head change and check rerun', async ({ page }) => {
  const dialog = await open(page);
  const load = dialog.getByRole('button', { name: 'Load from GitHub', exact: true });
  const inspect = dialog.getByRole('button', { name: 'Inspect #12', exact: true });
  const region = dialog.getByRole('region', { name: 'Pull request inspection' });
  const refresh = region.getByRole('button', { name: 'Refresh inspection' });
  const approval = region.getByRole('listitem').filter({ hasText: 'APPROVED' });
  const historical = 'Review on another commit: ' + 'b'.repeat(40);

  await page.evaluate(() => (window as any).__hosting.pullHead = 'b'.repeat(40));
  await load.click();
  await inspect.click();
  await expect(approval).toContainText('Review on inspected head');
  await page.evaluate(() => (window as any).__hosting.pullHead = 'c'.repeat(40));
  await refresh.click();
  await expect(dialog).toContainText('The pull request changed while loading');
  await expect(region).toHaveCount(0);
  await expect(inspect).toHaveCount(0);

  await load.click();
  await inspect.click();
  await expect(region).toContainText('Head commit: ' + 'c'.repeat(40));
  await expect(approval).toContainText(historical);
  await expect(region).toContainText('Check #42');
  await page.evaluate(() => (window as any).__hosting.rerun = true);
  await refresh.click();
  await expect(region).toContainText('Check #43');
  await expect(region).not.toContainText('Check #42');
  await expect(approval).toContainText(historical);
  await expect(region.getByRole('article').filter({ hasText: 'Old approval' })).toContainText(historical);
});

test('unavailable checks remain explicit while accessible files and review history stay usable', async ({ page }) => {
  const dialog = await open(page);
  await page.evaluate(() => (window as any).__hosting.partial = true);
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await dialog.getByRole('button', { name: 'Inspect #12', exact: true }).click();
  const inspection = dialog.getByRole('region', { name: 'Pull request inspection', exact: true });
  await expect(inspection.getByRole('alert').first()).toContainText('could not be loaded');
  await expect(inspection).toContainText('file.ts');
  await expect(inspection).toContainText('CHANGES_REQUESTED');
  await expect(inspection).not.toContainText('No check runs returned');
  await expect(inspection).not.toContainText('Provider combined commit-status state');
});

test('cancelling a subsequent list page discards its late reply and never restores the old page as fresh', async ({ page }) => {
  const dialog = await open(page);
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await page.evaluate(() => (window as any).__hosting.hold = true);
  await dialog.getByRole('button', { name: 'Next hosted records page', exact: true }).click();
  await dialog.getByRole('button', { name: 'Cancel hosted request', exact: true }).click();
  await page.evaluate(() => (window as any).__hosting.finish());
  await expect(dialog.getByRole('alert')).toContainText('cancelled');
  await expect(dialog).not.toContainText('records loaded');
  await expect(dialog.getByRole('button', { name: 'Inspect #13', exact: true })).toHaveCount(0);
});

test('workflow runs drill into the pinned attempt, show distinct states and keep the list on failure', async ({ page }) => {
  const dialog = await openCi(page);
  await dialog.getByRole('button', { name: 'Load runs', exact: true }).click();
  const opener = dialog.getByRole('button', { name: 'View jobs for #12', exact: true });
  await page.evaluate(() => (window as any).__hosting.jobsFail = true);
  await opener.click();
  const detail = dialog.getByRole('region', { name: 'Run jobs', exact: true });
  await expect(detail.getByRole('alert')).toContainText('could not be loaded');
  await page.evaluate(() => (window as any).__hosting.jobsFail = false);
  await detail.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(detail.locator('[data-workflow-detail-heading]')).toBeFocused();
  await expect(detail).toContainText('run 12 · attempt 2');
  await expect(detail).toContainText('2 failed or timed out, 1 cancelled, 1 not completed, 0 succeeded');
  await expect(detail).toContainText('<b>renderer</b> · failure');
  await expect(detail).toContainText('Step 2: unit tests · failure');
  await expect(detail).toContainText('GitHub did not report a failed step');
  await expect(detail).toContainText('No step data was reported for this job');
  await expect(detail.getByRole('button', { name: 'Open job log on GitHub', exact: true })).toHaveCount(1);
  await detail.getByRole('button', { name: 'Open job log on GitHub', exact: true }).click();
  await detail.getByRole('button', { name: 'Open run attempt on GitHub', exact: true }).click();
  const opened = await page.evaluate(() => (window as any).__hosting.calls.filter((call: any) => call.command === 'open_external_url').map((call: any) => call.args.url));
  expect(opened).toEqual(['https://github.com/team/repo/actions/runs/12/job/2', 'https://github.com/team/repo/actions/runs/12/attempts/2']);
  await detail.getByRole('button', { name: 'Next workflow jobs page', exact: true }).click();
  await expect(detail.getByRole('navigation', { name: 'workflow jobs pages', exact: true })).toContainText('Page 2');
  const calls = await page.evaluate(() => (window as any).__hosting.calls.filter((call: any) => call.command === 'load_ci_run_details'));
  expect(calls.at(-1).args).toMatchObject({ remote: 'origin', provider: 'githubActions', page: 2, selection: { repository: 'team/repo', runId: '12', runAttempt: 2, headOid: 'a'.repeat(40) } });
  expect(await page.evaluate(() => (window as any).__hosting.calls.map((call: any) => call.command).filter((name: string) => /write|merge|rerun|cancel_run/.test(name)))).toEqual([]);
  await detail.getByRole('button', { name: 'Back to runs', exact: true }).click();
  await expect(opener).toBeFocused();
  await expect(dialog).toContainText('1 runs loaded');
});

async function selectedJobLog(page: Page) {
  const dialog = await openCi(page);
  await dialog.getByRole('button', { name: 'Load runs', exact: true }).click();
  await dialog.getByRole('button', { name: 'View jobs for #12', exact: true }).click();
  const jobs = dialog.getByRole('region', { name: 'Run jobs', exact: true });
  const job = jobs.getByRole('article').filter({ hasText: '<b>renderer</b>' });
  await expect(job).toContainText('Step 2: unit tests · failure');
  return { jobs, job };
}

test('reads only the selected workflow job on demand and keeps log text inert', async ({ page }) => {
  const { jobs, job } = await selectedJobLog(page);
  const commands = () => page.evaluate(() => (window as any).__hosting.calls.filter((call: any) => call.command === 'load_ci_job_log'));
  expect(await commands()).toEqual([]);
  await expect(jobs.getByRole('article').filter({ hasText: 'docs · in progress' }).getByRole('button', { name: 'Read job log' })).toHaveCount(0);
  await job.getByRole('button', { name: 'Read job log' }).click();
  const log = job.getByRole('region', { name: 'Selected job log' });
  await expect(log.getByRole('region', { name: 'Job log text' })).toHaveText('owned log <b>literal</b> second line');
  await expect(log.locator('pre b')).toHaveCount(0);
  await expect(log).toContainText('Only the beginning is shown');
  expect(await commands()).toEqual([expect.objectContaining({ args: expect.objectContaining({
    remote: 'origin', provider: 'githubActions', page: 1, job: '2',
    selection: { repository: 'team/repo', runId: '12', runAttempt: 2, headOid: 'a'.repeat(40) },
  }) })]);
  await expect(job.getByRole('button', { name: 'Open job log on GitHub' })).toBeVisible();
  await log.getByRole('button', { name: 'Close log' }).click();
  await expect(job.getByRole('button', { name: 'Read job log' })).toBeFocused();
});

test('expired job logs keep browser fallback and changing pages discards a late reply', async ({ page }) => {
  const { jobs, job } = await selectedJobLog(page);
  await page.evaluate(() => (window as any).__hosting.jobLogError = {
    kind: 'ciLogExpired', message: 'Temporary job log expired.',
  });
  await job.getByRole('button', { name: 'Read job log' }).click();
  const log = job.getByRole('region', { name: 'Selected job log' });
  await expect(log.getByRole('alert')).toHaveText('Temporary job log expired.');
  await expect(job.getByRole('button', { name: 'Open job log on GitHub' })).toBeVisible();
  await page.evaluate(() => {
    const fixture = (window as any).__hosting;
    fixture.jobLogError = null; fixture.jobLogHeld = true;
  });
  await log.getByRole('button', { name: 'Retry job log' }).click();
  await expect(log).toContainText('Reading the selected job log');
  await jobs.getByRole('button', { name: 'Next workflow jobs page', exact: true }).click();
  await expect(log).toHaveCount(0);
  await page.evaluate(() => (window as any).__hosting.finishJobLog());
  await expect(jobs).not.toContainText('owned log');
  expect(await page.evaluate(() => (window as any).__hosting.calls.some((call: any) => call.command === 'cancel_git_operation'))).toBe(true);
});

test('workflow detail replies are discarded after cancellation or a changed selection', async ({ page }) => {
  const dialog = await openCi(page);
  await dialog.getByRole('button', { name: 'Load runs', exact: true }).click();
  await page.evaluate(() => (window as any).__hosting.jobsHold = true);
  await dialog.getByRole('button', { name: 'View jobs for #12', exact: true }).click();
  await dialog.getByRole('button', { name: 'Cancel request', exact: true }).click();
  await page.evaluate(() => (window as any).__hosting.finish());
  const detail = dialog.getByRole('region', { name: 'Run jobs', exact: true });
  await expect(detail.getByRole('alert')).toContainText('cancelled');
  await expect(detail).not.toContainText('unit tests');
  await detail.getByRole('button', { name: 'Retry', exact: true }).click();
  await detail.getByRole('button', { name: 'Back to runs', exact: true }).click();
  await page.evaluate(() => (window as any).__hosting.finish());
  await expect(dialog.getByRole('region', { name: 'Run jobs', exact: true })).toHaveCount(0);
  await expect(dialog).not.toContainText('unit tests');
  await expect(dialog).toContainText('1 runs loaded');
});

test('workflow detail never survives a changed remote or a closed dialog', async ({ page }) => {
  let dialog = await openCi(page);
  await dialog.getByRole('button', { name: 'Load runs', exact: true }).click();
  await page.evaluate(() => (window as any).__hosting.jobsHold = true);
  await dialog.getByRole('button', { name: 'View jobs for #12', exact: true }).click();
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.repositories.update((items: any[]) => items.map(repo => ({ ...repo, remotes: [{ ...repo.remotes[0], fetchUrl: 'https://github.com/other/project.git' }] })));
  });
  await page.evaluate(() => (window as any).__hosting.finish());
  await expect(dialog).not.toContainText('unit tests');
  await expect(dialog).not.toContainText('runs loaded');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  dialog = await open(page);
  await expect(dialog).not.toContainText('unit tests');
  await expect(dialog.getByRole('region', { name: 'Run jobs', exact: true })).toHaveCount(0);
});

test('the Runs toolbar button opens workflow runs for the current branch and loads them once', async ({ page }) => {
  await page.locator('[data-workflow-runs]').click();
  const dialog = page.getByRole('dialog', { name: 'Workspace center', exact: true });
  await expect(dialog.getByText('GitHub Actions', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'View jobs for #12', exact: true })).toBeVisible();
  const branch = await page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).git.repository().status.branch);
  const loads = () => page.evaluate(() => (window as any).__hosting.calls.filter((call: any) => call.command === 'load_ci_runs').map((call: any) => call.args));
  const first = await loads();
  expect(first).toHaveLength(1);
  expect(first[0]).toMatchObject({ provider: 'githubActions', query: { page: 1, branch } });
  await dialog.locator('[data-branch-filter]').uncheck();
  await expect(dialog.getByRole('button', { name: 'View jobs for #12', exact: true })).toHaveCount(0);
  expect(await loads()).toHaveLength(1);
  await dialog.getByRole('button', { name: 'Load runs', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'View jobs for #12', exact: true })).toBeVisible();
  expect((await loads())[1].query.branch).toBeNull();
});

test('the Runs toolbar button is unavailable without a GitHub remote', async ({ page }) => {
  await page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).git.repositories.update((items: any[]) => items.map(repo => ({ ...repo, remotes: [] }))));
  await expect(page.locator('[data-workflow-runs]')).toBeDisabled();
});

test('the CI/CD sidebar group loads branch runs on expansion and opens the jobs of a chosen run', async ({ page }) => {
  const toggle = page.locator('[data-runs-toggle]');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(await page.evaluate(() => (window as any).__hosting.calls.filter((call: any) => call.command === 'load_ci_runs').length)).toBe(0);
  await toggle.click();
  const run = page.locator('[data-run="12"]');
  await expect(run).toBeVisible();
  const sidebar = page.getByRole('region', { name: 'CI/CD', exact: true });
  const badge = sidebar.locator('.body').getByRole('img', { name: 'GitHub Actions' });
  const hint = badge.getByText('GitHub Actions', { exact: true });
  await badge.hover({ position: { x: 1, y: 1 } });
  await expect(hint).toBeInViewport({ ratio: 1 });
  await toggle.hover();
  await expect(hint).toBeHidden();
  await badge.focus();
  await expect(hint).toBeInViewport({ ratio: 1 });
  await expect(sidebar.locator('.heading gk-ci-provider-picker')).toHaveCount(0);
  await expect(sidebar.getByRole('combobox')).toHaveCount(0);
  const branch = await page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).git.repository().status.branch);
  const calls = await page.evaluate(() => (window as any).__hosting.calls.filter((call: any) => call.command === 'load_ci_runs').map((call: any) => call.args));
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ provider: 'githubActions', query: { page: 1, branch } });
  await page.locator('[data-run-link="12"]').click();
  const opened = await page.evaluate(() => (window as any).__hosting.calls.filter((call: any) => call.command === 'open_external_url').map((call: any) => call.args.url));
  expect(opened).toHaveLength(1);
  expect(opened[0]).toMatch(/^https:\/\/github\.com\//);
  await run.click();
  const dialog = page.getByRole('dialog', { name: 'Workspace center', exact: true });
  await expect(dialog.getByRole('region', { name: 'Run jobs', exact: true })).toBeVisible();
});

test('resizes the CI/CD section at the boundary above Submodules', async ({ page }) => {
  const toggle = page.locator('[data-runs-toggle]');
  const handle = page.getByRole('separator', { name: 'Resize CI/CD section' });
  const section = page.locator('#reference-section-ci');
  await expect(handle).toHaveCount(0);
  await toggle.click();
  await expect(page.locator('[data-run="12"]')).toBeVisible();
  await handle.scrollIntoViewIfNeeded();
  const box = (await handle.boundingBox())!;
  const height = (await section.boundingBox())!.height;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 32);
  await page.mouse.up();
  await expect.poll(async () => (await section.boundingBox())!.height).toBe(height + 32);
  await handle.press('End');
  await expect(section).toHaveCSS('height', '420px');
  await toggle.click();
  await expect(handle).toHaveCount(0);
  await toggle.click();
  await expect(section).toHaveCSS('height', '420px');
  await handle.dblclick();
  await expect.poll(async () => (await section.boundingBox())!.height).toBe(height);
});

test('the CI/CD sidebar group reports failures and is absent without a GitHub remote', async ({ page }) => {
  await page.evaluate(() => (window as any).__hosting.fail = true);
  await page.locator('[data-runs-toggle]').click();
  await expect(page.locator('#sidebar-runs-list').getByRole('alert')).toContainText('could not be loaded');
  await page.evaluate(() => (window as any).ng.getComponent(document.querySelector('gk-app')).git.repositories.update((items: any[]) => items.map(repo => ({ ...repo, remotes: [] }))));
  await expect(page.locator('[data-runs-toggle]')).toHaveCount(0);
});

test('the CI/CD sidebar switches between available providers using the keyboard', async ({ page }) => {
  await page.evaluate(() => (window as any).__ciProviders = [
    { id: 'githubActions', label: 'GitHub Actions', available: true },
    { id: 'fixtureUnavailable', label: 'Unavailable service', available: false },
    { id: 'fixtureCi', label: 'Fixture CI', available: true },
  ]);
  await page.locator('[data-runs-toggle]').click();
  const picker = page.getByRole('combobox', { name: 'CI/CD provider' });
  await expect(picker).toBeEnabled();
  await expect(picker.locator('option')).toHaveText(['GitHub Actions', 'Fixture CI']);
  await picker.focus();
  await picker.press('ArrowDown');
  await expect(picker).toHaveValue('fixtureCi');
  await expect.poll(() => page.evaluate(() => (window as any).__hosting.calls
    .filter((call: any) => call.command === 'load_ci_runs').map((call: any) => call.args.provider)))
    .toEqual(['githubActions', 'fixtureCi']);
  await page.locator('[data-run="12"]').click();
  const dialog = page.getByRole('dialog', { name: 'Workspace center' });
  await expect(dialog.getByRole('combobox', { name: 'CI/CD provider' })).toHaveValue('fixtureCi');
  await expect(dialog.getByRole('region', { name: 'Run jobs' })).toBeVisible();
});

test('exact pull-request filters combine across empty provider pages and keep scope when paging back', async ({ page }) => {
  const dialog = await open(page);
  await dialog.getByText('Filter pull requests across pages', { exact: true }).click();
  await dialog.getByLabel('Title or description text').fill('literal');
  await dialog.getByLabel('Author login', { exact: true }).fill('target');
  await dialog.getByLabel('Source branch', { exact: true }).fill('feature');
  await dialog.getByRole('checkbox', { name: 'Exclude matching source branch' }).check();
  await dialog.getByLabel('Destination branch', { exact: true }).fill('main');
  await dialog.getByLabel('Record state').selectOption('closed');
  const load = dialog.getByRole('button', { name: 'Load from GitHub' });
  await load.click();
  await expect(dialog.getByText('No pull requests match on this page.')).toBeVisible();
  await expect(dialog.getByText('Filtered GitHub pull requests for team/repo · Account: fixture-reader')).toBeVisible();
  await dialog.getByRole('button', { name: 'Next hosted records page' }).click();
  await expect(dialog.getByRole('heading', { name: '#33 Matching pull request' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Previous hosted records page' }).click();
  await expect(dialog.getByText('No pull requests match on this page.')).toBeVisible();
  const calls = await page.evaluate(() => (window as any).__hosting.calls.filter(
    (call: any) => call.command === 'load_hosted_filtered_pull_page').map((call: any) => [call.args.remote, call.args.query]));
  const filters = { text: 'literal', author: { value: 'target', exclude: false }, head: { value: 'feature', exclude: true }, base: { value: 'main', exclude: false } };
  const scope = { repository: 'team/repo', repositoryId: '44', accountId: '791', state: 'closed', filters };
  expect(calls).toEqual([
    ['origin', { page: 1, state: 'closed', filters, scope: null }],
    ['origin', { page: 2, state: 'closed', filters, scope }],
    ['origin', { page: 1, state: 'closed', filters, scope }],
  ]);
  await page.evaluate(() => { (window as any).__hosting.changedFilterAccount = true; });
  await dialog.getByRole('button', { name: 'Next hosted records page' }).click();
  await expect(dialog.getByRole('alert')).toContainText('different GitHub account');
  await expect(dialog.getByRole('button', { name: 'Inspect #33' })).toHaveCount(0);
});

test('editing pull-request filters cancels the in-flight query even when the draft returns to the same value', async ({ page }) => {
  const dialog = await open(page);
  await dialog.getByText('Filter pull requests across pages', { exact: true }).click();
  const author = dialog.getByLabel('Author login', { exact: true });
  const load = dialog.getByRole('button', { name: 'Load from GitHub' });
  await author.fill('first');
  await page.evaluate(() => { (window as any).__hosting.hold = true; });
  await load.click();
  await expect(dialog.getByText('Loading hosted data…')).toBeVisible();
  await author.fill('second');
  await author.fill('first');
  const cancellations = () => page.evaluate(() => {
    const calls = (window as any).__hosting.calls;
    const pending = calls.find((call: any) => call.command === 'load_hosted_filtered_pull_page');
    return calls.filter((call: any) => call.command === 'cancel_git_operation' && call.args.operationId === pending?.args.operationId).length;
  });
  await expect.poll(cancellations).toBe(1);
  await page.evaluate(() => { const fixture = (window as any).__hosting; fixture.hold = false; fixture.finish(); });
  await expect(load).toBeEnabled();
  await expect(dialog.getByText('Filtered GitHub pull requests for team/repo · Account: fixture-reader')).toHaveCount(0);
  await load.click();
  await expect(dialog.getByText('No pull requests match on this page.')).toBeVisible();
  await dialog.getByLabel('Hosted section').selectOption('issues');
  await expect(dialog.getByText('Filter pull requests across pages', { exact: true })).toHaveCount(0);
  await load.click();
  await expect(dialog.getByText('1 records loaded for team/repo.', { exact: false })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__hosting.calls.filter(
    (call: any) => call.command === 'load_hosting_page').at(-1)?.args.section)).toBe('issues');
});

async function openIssueBranch(page: Page) {
  const dialog = await open(page);
  await dialog.getByLabel('Hosted section').selectOption('issues');
  await dialog.getByRole('button', { name: 'Load from GitHub' }).click();
  await dialog.getByRole('button', { name: 'Review local branch for issue #12' }).click();
  return { dialog, panel: dialog.getByRole('region', { name: 'Local branch from GitHub issue' }) };
}

test('GitHub issue branch creation reviews the exact issue and an editable local base before dispatch', async ({ page }) => {
  const { panel } = await openIssueBranch(page);
  await expect(panel).toContainText('https://github.com/team/repo/issues/12');
  await expect(panel).toContainText('<script>literal title</script>');
  await expect(panel.locator('script')).toHaveCount(0);
  await expect(panel.getByLabel('New branch name')).toHaveValue(/^issue\/12-/);
  await panel.getByLabel('New branch name').fill('fix/owned-12');
  await panel.getByLabel('Local base branch').selectOption('release');
  await panel.getByRole('button', { name: 'Review local branch', exact: true }).click();
  await expect(panel.locator('[data-issue-branch-review]')).toBeFocused();
  await expect(panel.locator('[data-issue-branch-review]')).toContainText('Local base: release');
  const getCalls = () => page.evaluate(() => (window as any).__hosting.calls);
  expect((await getCalls()).filter((call: any) => call.command === 'create_branch_reference')).toHaveLength(0);
  await panel.getByRole('button', { name: 'Create reviewed local branch' }).click();
  await expect(panel.getByRole('status')).toContainText('Created local branch fix/owned-12');
  const calls = await getCalls();
  const created = calls.filter((call: any) => call.command === 'create_branch_reference');
  expect(created).toHaveLength(1);
  expect(created[0].args).toMatchObject({ name: 'fix/owned-12', oid: expect.stringMatching(/^[a-f0-9]{40}$/),
    review: { remote: 'origin', repository: 'team/repo', issueNumber: 12, checkoutBranch: 'main', baseBranch: 'release' } });
  expect(calls.some((call: any) => /execute_hosted_write|^push_|^checkout_branch/.test(call.command))).toBe(false);
});

test('GitHub issue branch review cannot be applied after its base or checkout moves', async ({ page }) => {
  const { dialog, panel } = await openIssueBranch(page);
  await panel.getByLabel('Local base branch').selectOption('release');
  await panel.getByRole('button', { name: 'Review local branch', exact: true }).click();
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.repositories.update((items: any[]) => items.map(repo => ({ ...repo, branches: repo.branches.map((branch: any) => branch.name === 'release'
      ? { ...branch, oid: 'd'.repeat(40) } : branch) })));
  });
  await expect(panel.getByRole('button', { name: 'Create reviewed local branch' })).toBeDisabled();
  await page.evaluate(() => {
    const git = (window as any).ng.getComponent(document.querySelector('gk-app')).git;
    git.repositories.update((items: any[]) => items.map(repo => ({ ...repo, status: { ...repo.status, branch: 'another-branch' } })));
  });
  await expect(dialog.getByRole('region', { name: 'Local branch from GitHub issue' })).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__hosting.calls.filter(
    (call: any) => call.command === 'create_branch_reference'))).toHaveLength(0);
});

test('pages the inspected PR commits, opens the exact OID, and removes stale revision rows', async ({ page }) => {
  await page.evaluate(() => (window as any).__hosting.commitRevision = true);
  const dialog = await open(page);
  await dialog.getByRole('button', { name: 'Load from GitHub', exact: true }).click();
  await dialog.getByRole('button', { name: 'Inspect #12', exact: true }).click();
  const panel = dialog.locator('gk-hosted-pull-commits');
  const calls = (command: string) => page.evaluate((name) =>
    (window as any).__hosting.calls.filter((call: any) => call.command === name).map((call: any) => call.args), command);
  await panel.getByText('Commits in this pull request', { exact: true }).click();
  expect(await calls('load_hosted_pull_commits')).toHaveLength(0);
  await panel.getByRole('button', { name: 'Load pull request commits' }).click();
  const first = panel.getByRole('button', { name: '<b>First commit</b>', exact: true });
  await expect(first).toBeVisible();
  await expect(panel.locator('ol b')).toHaveCount(0);
  await first.click();
  expect((await calls('open_external_url')).at(-1)?.url).toBe(`https://github.com/team/repo/commit/${'c'.repeat(40)}`);
  await panel.getByRole('button', { name: 'Next commits page' }).click();
  await expect(panel.getByRole('button', { name: 'Second owned commit' })).toBeVisible();
  expect((await calls('load_hosted_pull_commits')).at(-1)?.query).toEqual({ revision: { repository: 'team/repo',
    repositoryNodeId: 'R_owned', pullNodeId: 'PR_owned', number: 12, baseOid: 'b'.repeat(40), headOid: 'a'.repeat(40) },
    cursor: 'commits-next', expectedAccountId: 'U_reader', expectedTotal: 2,
  });
  await page.evaluate(() => (window as any).__hosting.commitRevisionStale = true);
  await panel.getByRole('button', { name: 'Previous commits page' }).click();
  await expect(dialog.getByRole('alert')).toContainText('The pull request head changed');
  await expect(dialog.getByRole('region', { name: 'Pull request inspection' })).toHaveCount(0);
});

async function openIssueDraft(page: Page) {
  const dialog = await open(page);
  await dialog.getByLabel('Hosted section').selectOption('issues');
  await dialog.getByRole('button', { name: 'Load from GitHub' }).click();
  await dialog.getByRole('button', { name: 'Edit issue #12…' }).click();
  const panel = dialog.locator('gk-hosted-issue-editor');
  await expect(panel.getByLabel('Issue title')).toHaveValue('Original title');
  return panel;
}

test('issue draft retains local edits across account mismatch and concurrent text changes', async ({ page }) => {
  const panel = await openIssueDraft(page);
  await panel.getByLabel('Issue title').fill('Revised title');
  const review = panel.getByRole('button', { name: 'Review issue changes' });
  await page.evaluate(() => (window as any).__hosting.issueAccount = 'different');
  await review.click();
  await expect(panel).toContainText('Your draft was not transferred');
  await page.evaluate(() => Object.assign((window as any).__hosting, { issueAccount: 'U_reader', issueBody: 'Concurrent text' }));
  await review.click();
  await expect(panel).toContainText('Concurrent text');
  await expect(panel.getByLabel('Issue title')).toHaveValue('Revised title');
  await expect(review).toBeDisabled();
  await expect(panel.getByRole('button', { name: 'Resolve manually on GitHub' })).toBeVisible();
  await panel.getByRole('button', { name: 'Compare draft against latest version' }).click();
  await expect(panel.getByLabel('Issue title')).toHaveValue('Revised title');
  await expect(panel.getByLabel('Issue description')).toHaveValue('Concurrent text');
  await review.click();
  await expect(panel).toContainText('New title');
  await expect(panel).not.toContainText('New description');
  await expect(panel).toContainText('another edit to the same field');
  expect(await page.evaluate(() => (window as any).__hosting.calls.some((c: any) => c.command === 'submit_issue_edit'))).toBe(false);
});

test('issue draft keeps overlapping local edits visible against the latest description', async ({ page }) => {
  const panel = await openIssueDraft(page);
  await panel.getByLabel('Issue description').fill('My draft');
  await page.evaluate(() => (window as any).__hosting.issueBody = 'Other edit');
  const review = panel.getByRole('button', { name: 'Review issue changes' });
  await review.click();
  await expect(review).toBeDisabled();
  await panel.getByRole('button', { name: 'Compare draft against latest version' }).click();
  await expect(panel.getByLabel('Issue description')).toHaveValue('My draft');
  await review.click();
  await expect(panel.locator('pre')).toHaveText(['Other edit', 'My draft']);
  expect(await page.evaluate(() => (window as any).__hosting.calls.some((c: any) => c.command === 'submit_issue_edit'))).toBe(false);
});

for (const lost of [false, true]) {
  test('issue draft only submits its reviewed token once: ' + (lost ? 'uncertain' : 'confirmed'), async ({ page }) => {
    const panel = await openIssueDraft(page);
    const text = '<em>New description</em>\nNext line';
    await panel.getByLabel('Issue description').fill(text);
    await panel.getByRole('button', { name: 'Review issue changes' }).click();
    await expect(panel).toContainText('another edit to the same field');
    await expect(panel).toContainText('Original issue text');
    await expect(panel).toContainText(text);
    await expect(panel.locator('em')).toHaveCount(0);
    await page.evaluate(value => (window as any).__hosting.issueLost = value, lost);
    const submit = panel.getByRole('button', { name: 'Save reviewed changes to #12' });
    await submit.click();
    await expect(panel).toContainText(lost ? 'Nothing was retried' : 'GitHub confirmed');
    await expect(submit).toHaveCount(0);
    const sent = await page.evaluate(() => (window as any).__hosting.calls.filter((c: any) => c.command === 'submit_issue_edit'));
    expect(sent).toHaveLength(1);
    expect(sent[0].args).toEqual({ token: 'owned-token', operationId: expect.any(String), repoId: expect.any(String) });
  });
}
