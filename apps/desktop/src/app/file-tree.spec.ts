import { expect, it, vi } from 'vitest';
import { prepareFileTree } from './file-tree';

it('reuses rows and ordering on repeated directory toggles', () => {
  const files = ['folder10/file.txt', 'folder2/2.txt', 'folder2/10.txt', 'root.txt'].map(path => ({ path }));
  const make = vi.fn((kind: 'directory' | 'file', path: string, label: string, depth: number, file: { path: string } | null) => ({ kind, path, label, depth, file }));
  const visible = prepareFileTree(files, true, make);
  const collapsed = visible(new Set(['folder2']));
  expect(collapsed.map(row => [row.path, row.depth])).toEqual([
    ['folder2', 0], ['folder10', 0], ['folder10/file.txt', 1], ['root.txt', 0],
  ]);
  expect(make).toHaveBeenCalledTimes(4);
  const expanded = visible(new Set());
  expect(expanded.map(row => row.path)).toEqual([
    'folder2', 'folder2/2.txt', 'folder2/10.txt', 'folder10', 'folder10/file.txt', 'root.txt',
  ]);
  expect(expanded[0]).toBe(collapsed[0]);
  expect(expanded[4]).toBe(collapsed[2]);
  expect(expanded[2].file).toBe(files[2]);
  expect(make).toHaveBeenCalledTimes(6);
  const reopened = visible(new Set());
  expect(reopened[2]).toBe(expanded[2]);
  expect(make).toHaveBeenCalledTimes(6);
});

it('keeps directories before root files in descending order', () => {
  const files = ['test2/x', 'test10/a', 'z.txt', 'a.txt'].map(path => ({ path }));
  const visible = prepareFileTree(files, false, (_kind, path) => path);
  expect(visible(new Set())).toEqual(['test10', 'test10/a', 'test2', 'test2/x', 'z.txt', 'a.txt']);
});

it('does not alter literal file paths when skipping empty directory segments', () => {
  const paths = ['/top//deep/a.txt', 'middle/folder/', 'loose.txt', '///'];
  const visible = prepareFileTree(paths.map(path => ({ path })), true,
    (kind, path, label, depth) => ({ kind, path, label, depth }));
  const rows = visible(new Set());
  expect(rows.filter(row => row.kind === 'file').map(row => row.path).sort())
    .toEqual([...paths].sort());
  expect(rows).toContainEqual({ kind: 'directory', path: 'top/deep', label: 'deep', depth: 1 });
  expect(rows).toContainEqual({ kind: 'file', path: '/top//deep/a.txt', label: 'a.txt', depth: 2 });
  expect(rows).toContainEqual({ kind: 'file', path: 'middle/folder/', label: '', depth: 1 });
});
