import { describe, expect, it } from 'vitest';
import { createLoadedCommitSearch } from './graph-search';

const commit = {
  subject: 'Resolve Café',
  description: 'Body has a DETAIL',
  authorName: 'Alex Example',
  authorEmail: 'Author@Example.test',
  oid: 'ABCD1234',
};

describe('loaded commit search', () => {
  it('keeps fields independent and matches only prefixes of object IDs', () => {
    const search = createLoadedCommitSearch();
    const rows = [{ commit }];
    for (const query of ['café', 'detail', 'alex example', 'author@example.test', 'abcd1']) {
      expect(search(rows, query), query).toEqual(rows);
    }
    for (const query of ['café body', 'example author', 'cd12', 'missing', '']) {
      expect(search(rows, query), query).toEqual([]);
    }
  });

  it('searches past empty descriptions and keeps locale-aware text distinct from hex IDs', () => {
    const search = createLoadedCommitSearch();
    const rows = [{ commit: { ...commit, description: '', authorName: 'İpek', authorEmail: 'dev@example.net' } }];
    expect(search(rows, 'İpek'.toLocaleLowerCase())).toEqual(rows);
    expect(search(rows, 'dev@example.net')).toEqual(rows);
    expect(search(rows, 'abcd1234')).toEqual(rows);
    expect(search(rows, 'detail')).toEqual([]);
  });

  it('matches repeated names and distinct emails beyond the author lookup limit', () => {
    const search = createLoadedCommitSearch();
    const rows = Array.from({ length: 600 }, (_, index) => ({
      commit: { ...commit, authorName: 'Shared Name', authorEmail: `writer-${index}@example.test` },
    }));
    expect(search(rows, 'shared')).toEqual(rows);
    expect(search(rows, 'shared x')).toEqual([]);
    expect(search(rows, 'writer-')).toEqual(rows);
    expect(search(rows, 'writer-599')).toEqual([rows[599]]);
  });

  it('does not rescan excluded rows as the query grows', () => {
    const search = createLoadedCommitSearch();
    let excludedReads = 0;
    const hit = { commit: { ...commit, subject: 'incremental marker' } };
    const excluded = { commit: { ...commit, get description() {
      excludedReads += 1;
      return 'Not a result';
    } } };
    const rows = [hit, excluded];
    expect(search(rows, 'incremental')).toEqual([hit]);
    expect(excludedReads).toBe(1);
    expect(search(rows, 'incremental marker')).toEqual([hit]);
    expect(excludedReads).toBe(1);
  });

  it('restarts after backspace, clearing, or replacing graph rows', () => {
    const search = createLoadedCommitSearch();
    const old = { commit };
    const other = { commit: { ...commit, subject: 'Resolve corner' } };
    const rows = [old, other];
    expect(search(rows, 'resolve')).toEqual(rows);
    expect(search(rows, 'resolve ca')).toEqual([old]);
    expect(search(rows, 'resolve')).toEqual(rows);
    expect(search(rows, '')).toEqual([]);
    expect(search(rows, 'resolve co')).toEqual([other]);
    const replacement = { commit: { ...commit, description: 'A'.repeat(10_000) + ' Resolve corner case' } };
    expect(search([replacement], 'resolve corner')).toEqual([replacement]);
  });
});
