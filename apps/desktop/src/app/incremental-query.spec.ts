import { expect, it } from 'vitest';
import { createIncrementalQuery } from './incremental-query';

it('filters only previous matches on query extension and rechecks replacement lists', () => {
  const seen: string[] = [];
  const search = createIncrementalQuery<string>((row, query) => {
    seen.push(row);
    return row.includes(query);
  });
  const rows = ['alpha/one', 'beta/two', 'alpha/three'];
  expect(search(rows, '')).toBe(rows);
  expect(search(rows, 'alpha')).toEqual(['alpha/one', 'alpha/three']);
  expect(seen.splice(0)).toEqual(rows);
  expect(search(rows, 'alpha/th')).toEqual(['alpha/three']);
  expect(seen.splice(0)).toEqual(['alpha/one', 'alpha/three']);
  expect(search(['alpha/third'], 'alpha/th')).toEqual(['alpha/third']);
  expect(seen.splice(0)).toEqual(['alpha/third']);
  expect(search(rows, 'alpha')).toEqual(['alpha/one', 'alpha/three']);
});

it('reuses an exact query but restores excluded rows after backspace, replacement or clear', () => {
  const rows = ['alpha', 'alpine', 'beta'];
  let visits = 0;
  const search = createIncrementalQuery<string>((row, query) => {
    visits++;
    return row.includes(query);
  });

  const first = search(rows, 'alph');
  expect(search(rows, 'alph')).toBe(first);
  expect(visits).toBe(rows.length);

  expect(search(rows, 'al')).toEqual(['alpha', 'alpine']);
  expect(search(rows, 'bet')).toEqual(['beta']);
  expect(search(rows, '')).toBe(rows);
  expect(search(rows, 'alpha')).toEqual(['alpha']);
  expect(visits).toBe(4 * rows.length);
});
