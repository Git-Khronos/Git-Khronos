import { compareNaturalNames } from './natural-name-order';

export interface BranchOrderItem {
  readonly name: string;
  readonly current: boolean;
}

export function orderBranchesCurrentFirst<T extends BranchOrderItem>(branches: readonly T[]): T[] {
  return [...branches].sort((left, right) =>
    Number(right.current) - Number(left.current)
      || compareNaturalNames(left.name, right.name)
      || left.name.localeCompare(right.name));
}
