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

  it('keeps exact boundaries across disjoint measurements and a partial last block', () => {
    const heights = Array<number>(513).fill(22.125);
    const rows = new DiffRowOffsets(heights);
    for (const batch of [
      [512, 127, 128, 0, 383, 257, 127],
      [128, 512, 1, 255],
    ]) {
      const changes = batch.map((index, i) => ({ index, height: 30.25 + i }));
      expect(rows.measure(changes)).toBe(true);
      for (const { index, height } of changes) heights[index] = height;
      let top = 0;
      for (const [index, height] of heights.entries()) {
        expect(rows.top(index)).toBe(top);
        expect(rows.indexAt(top)).toBe(index);
        top += height;
        expect(rows.indexAt(top - 0.125)).toBe(index);
      }
      expect(rows.top(heights.length)).toBe(top);
      expect(rows.indexAt(top)).toBe(heights.length - 1);
      expect(rows.window(top - 100, 100).after).toBe(0);
    }
  });
});
