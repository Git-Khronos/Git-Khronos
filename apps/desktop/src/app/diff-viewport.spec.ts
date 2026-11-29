import { describe, expect, it } from 'vitest';
import { DiffRowOffsets } from './diff-viewport';

describe('DiffRowOffsets', () => {
  it('bounds the first and distant windows without visiting intervening rows', () => {
    const rows = new DiffRowOffsets(Array<number>(6_000).fill(25));
    expect(rows.window(0, 500, 100)).toEqual({ start: 0, end: 25, before: 0, after: 149_375 });
    expect(rows.window(149_500, 500, 100)).toEqual({ start: 5_976, end: 6_000, before: 149_400, after: 0 });
  });

  it('updates offsets in a batch when wrapped lines are measured', () => {
    const rows = new DiffRowOffsets([25, 25, 25, 25]);
    expect(rows.measure([{ index: 1, height: 100 }, { index: 3, height: 45 }])).toBe(true);
    expect(rows.measure([{ index: 1, height: 100 }, { index: 3, height: 0 }])).toBe(false);
    expect(rows.top(2)).toBe(125);
    expect(rows.indexAt(124)).toBe(1);
    expect(rows.window(125, 20, 0)).toEqual({ start: 2, end: 3, before: 125, after: 45 });
  });
});
