import { describe, expect, it } from 'vitest';
import { MAX_LAYOUT_TEXT, readPortableWorkspaceLayout, reviewPortableWorkspaceMapping, writePortableWorkspaceLayout } from './workspace-layout';

const layout = {
  repositories: [{ id: 'repo-2', label: 'Aplicación (pública)' }, { id: 'repo-1', label: 'Tests' }],
  activeId: 'repo-1',
};
const document = (value: object) => JSON.stringify({ format: 'git-khronos.workspace-layout', version: 1, ...layout, ...value });

describe('portable workspace layout', () => {
  it('exports only the reviewed portable fields and round-trips order and preferred tab', () => {
    const source = { ...layout, path: '/owned/private', id: 'local-workspace', credentials: 'not-for-sharing',
      repositories: layout.repositories.map(entry => ({ ...entry, path: 'C:\\owned\\private', remote: 'https://token@example.test/repo' })) };
    const text = writePortableWorkspaceLayout(source);
    expect(text).not.toBeNull();
    expect(text).not.toMatch(/private|credentials|token|local-workspace/);
    expect(readPortableWorkspaceLayout(text!)).toEqual({ layout });
  });

  it('rejects repeated IDs, dangling preferred tabs, and empty or oversized lists', () => {
    for (const repositories of [[], [layout.repositories[0], layout.repositories[0]],
      Array.from({ length: 51 }, (_, i) => ({ id: `repo-${i + 1}`, label: 'Test' }))]) {
      expect(readPortableWorkspaceLayout(document({ repositories })).error).toBeTruthy();
    }
    expect(readPortableWorkspaceLayout(document({ activeId: 'repo-999' })).error).toBeTruthy();
  });

  it('rejects unknown fields, versions, path-like labels and path-like identifiers', () => {
    for (const input of [
      document({ version: 2 }), document({ path: '/owned/private' }),
      ...['../private', '/owned/private', 'C:\\private', 'https://example.test/a', 'user@example.test', 'line\nfeed', '-()'].map(label =>
        document({ repositories: [{ id: 'repo-1', label }] })),
      document({ repositories: [{ id: '../repo', label: 'Owned repo' }] }),
      document({ repositories: [{ id: 'repo-1', label: 'Owned repo', source: '/owned/path' }] }),
    ]) {
      expect(readPortableWorkspaceLayout(input).error).toBeTruthy();
    }
  });

  it('bounds UTF-8 bytes and handles bad JSON without accepting legacy clone recipes', () => {
    for (const text of ['{', 'null', '[]', 'ñ'.repeat(MAX_LAYOUT_TEXT / 2 + 1),
      document({ format: 'git-khronos.clone-recipe' })]) {
      expect(readPortableWorkspaceLayout(text).error).toBeTruthy();
    }
  });
});

describe('portable workspace layout mapping', () => {
  it('requires an explicit decision for every entry and rejects duplicate resolved folders', () => {
    expect(reviewPortableWorkspaceMapping(layout, new Map([['repo-1', '/owned/A']])).error).toContain('explicitly omit');
    expect(reviewPortableWorkspaceMapping(layout, new Map([['repo-1', '/owned/A'], ['repo-2', '/owned/A']])).error).toContain('just one');
    expect(reviewPortableWorkspaceMapping(layout, new Map([['repo-1', null], ['repo-2', null]])).error).toContain('at least one');
  });

  it('keeps document ordering and reports an omitted preferred tab with an explicit replacement', () => {
    const paths = new Map<string, string | null>([['repo-1', '/mapped/one'], ['repo-2', '/mapped/two']]);
    expect(reviewPortableWorkspaceMapping(layout, paths)).toEqual({ mapping: {
      repositoryPaths: ['/mapped/two', '/mapped/one'], activeRepositoryPath: '/mapped/one', omittedIds: [],
    } });
    paths.set('repo-1', null);
    expect(reviewPortableWorkspaceMapping(layout, paths)).toEqual({ mapping: {
      repositoryPaths: ['/mapped/two'], activeRepositoryPath: '/mapped/two', omittedIds: ['repo-1'],
    } });
  });
});
