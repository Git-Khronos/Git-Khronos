import { describe, expect, it } from 'vitest';
import { compareNaturalNames } from './natural-name-order';

describe('natural names', () => {
  it('preserves numeric, case-insensitive, accent-insensitive and stable tie ordering', () => {
    const names = ['Path/10.txt', 'Path/02.txt', 'café', 'CAFE', 'Path/2.txt', 'Path/[1].txt', 'sub β/5.txt'];
    const original = (left: string, right: string) =>
      left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });
    expect([...names].sort(compareNaturalNames)).toEqual([...names].sort(original));
    expect([...names].sort((left, right) => -compareNaturalNames(left, right)))
      .toEqual([...names].sort((left, right) => -original(left, right)));
    expect(compareNaturalNames('src/item2', 'src/item10')).toBeLessThan(0);
    expect(compareNaturalNames('café', 'CAFE')).toBe(original('café', 'CAFE'));
  });
});
