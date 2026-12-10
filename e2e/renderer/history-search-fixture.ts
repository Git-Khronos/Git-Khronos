import { expect, type Page } from '@playwright/test';

export async function installHistoryFixture(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('.commit-row').first()).toBeVisible();
  await page.evaluate(() => {
    const app = (window as any).ng.getComponent(document.querySelector('gk-app'));
    const oldOid = 'a'.repeat(40);
    const parentOid = 'b'.repeat(40);
    const query = { message: '', author: '', oid: '', since: '', until: '', path: '', scope: '' };
    const entry = { oid: oldOid, authorName: 'Old Author', authorEmail: 'old@example.test', authoredAt: '2001-01-01T00:00:00Z', subject: 'Older than every loaded graph page' };
    const state = { app, oldOid, parentOid, query, entry, calls: [] as any[], searchPages: 0, filePages: 0, files: [] as any[], patch: '+historical source\n', location: null as any, locateGate: null as null | ((value: any) => void), locateHold: false, failNext: false, holdNext: false, reject: null as any };
    (window as any).__historyFixture = state;
    app.git.systemInfo.set({ appVersion: 'history fixture', gitVersion: '2.50.0', gitSupported: true, minimumGitVersion: '2.39.0' });
    (window as any).__TAURI_INTERNALS__ = {
      invoke: (command: string, args: any) => {
        state.calls.push({ command, args });
        if (command === 'search_repository_history') {
          if (state.holdNext) return new Promise((_, reject) => state.reject = reject);
          if (state.failNext) { state.failNext = false; return Promise.reject({ kind: 'historyTimeout', message: 'Query timed out. Narrow filters and retry.' }); }
          state.searchPages++;
          return Promise.resolve(state.searchPages === 1
            ? { entries: [entry], cursor: { query: args.query, revisions: [oldOid], offset: 200 }, scanned: 200, complete: false }
            : { entries: [], cursor: null, scanned: 30, complete: true });
        }
        if (command === 'cancel_git_operation') {
          state.holdNext = false;
          state.reject?.({ kind: 'operationCancelled', message: 'History search cancelled; results are incomplete.' });
          return Promise.resolve(true);
        }
        if (command === 'locate_history_diff_match') {
          if (state.locateHold) return new Promise(resolve => state.locateGate = resolve);
          return Promise.resolve(state.location);
        }
        if (command === 'search_tracked_files') return Promise.resolve({ paths: [], truncated: false });
        if (command === 'inspect_history_commit') return Promise.resolve({ ...entry, oid: args.oid, parents: [parentOid], description: 'Original commit metadata', decorations: [] });
        if (command === 'inspect_commit') return Promise.resolve({ oid: args.oid, message: entry.subject, signature: { status: 'unsigned' }, files: state.files, filesTruncated: false });
        if (command === 'inspect_commit_file') return Promise.resolve({ oid: args.oid, path: args.path, patch: state.patch, truncated: false });
        if (command === 'inspect_file_history_page') {
          state.filePages++;
          return Promise.resolve({ entries: [{ ...entry, oid: state.filePages === 1 ? oldOid : parentOid, path: state.filePages === 1 ? args.path : 'old.txt', previousPath: state.filePages === 1 ? 'old.txt' : null }],
            cursor: state.filePages === 1 ? { revision: args.revision, path: args.path, historicalPath: 'old.txt', offset: 100 } : null, complete: state.filePages > 1 });
        }
        if (command === 'inspect_blame_navigation') return Promise.resolve({ oid: oldOid, path: 'old.txt', parents: [parentOid], parentPath: 'before.txt' });
        if (command === 'compare_history_revisions') return Promise.resolve({ baseOid: parentOid, targetOid: oldOid, workingTree: false, lineTotalsPartial: false, files: [] });
        if (command === 'refresh_repository') return Promise.resolve(app.git.repository());
        if (command === 'refresh_repository_status') return Promise.resolve(app.git.repository().status);
        return Promise.reject({ message: `Unexpected history command ${command}` });
      },
    };
  });
}
