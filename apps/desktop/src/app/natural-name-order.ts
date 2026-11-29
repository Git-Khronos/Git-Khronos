// Creating a locale comparator repeatedly inside Array.sort is costly on
// large path lists. Use the same default-locale numeric/base ordering.
let collator: Intl.Collator | undefined;

export function compareNaturalNames(left: string, right: string): number {
  return (collator ??= new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })).compare(left, right);
}
