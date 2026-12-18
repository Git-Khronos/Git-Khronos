import { describe, expect, it } from 'vitest';
import { createPreviewRepositories, createRepositoryPreview } from './repository-preview';

describe('browser preview workspace', () => {
  it('applies sample options without modifying future default snapshots', () => {
    const original = createRepositoryPreview();
    const [preview] = createPreviewRepositories(new URLSearchParams(
      'lfs-preview&sparse-preview&signing-preview&hosting-preview=gitlab&unmerged-branch-preview',
    ));
    expect(preview.lfs?.enabled).toBe(true);
    expect(preview.sparseCheckout?.enabled).toBe(true);
    expect(preview.signing?.format).toBe('ssh');
    expect(preview.remotes[0].fetchUrl).toContain('gitlab.com');
    expect(preview.branches.find(branch => branch.name === 'experiment/command-history')?.oid)
      .toBe(preview.commits[1].oid);
    expect(createPreviewRepositories(new URLSearchParams())).toEqual([original]);
  });

  it('applies clean status before adding an untracked directory and projecting linked tabs', () => {
    const [primary, linked] = createPreviewRepositories(new URLSearchParams(
      'worktree-tabs&clean-preview&untracked-directory-preview',
    ));
    expect(primary.status).toMatchObject({ entryCount: 1, untracked: 1, entries: [{ path: 'generated/' }] });
    expect(linked.id).not.toBe(primary.id);
    expect(linked.worktrees.filter(worktree => worktree.current).map(worktree => worktree.path))
      .toEqual([linked.path]);
    expect(primary.worktrees.find(worktree => worktree.current)?.path).toBe(primary.path);
  });

  it.each(['cherry-pick', 'revert'])('preserves %s conflict status', operation => {
    const [preview] = createPreviewRepositories(new URLSearchParams({ 'history-preview': operation }));
    expect(preview.status).toMatchObject({ historyOperation: operation, conflicted: 1 });
    expect(preview.status.entries.filter(entry => entry.conflicted)).toHaveLength(1);
  });
});
