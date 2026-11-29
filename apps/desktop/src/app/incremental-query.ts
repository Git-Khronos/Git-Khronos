/** A longer normalized prefix query cannot add matches to an unchanged list. */
export function createIncrementalQuery<Row>(matches: (row: Row, query: string) => boolean) {
  let source: Row[] | null = null;
  let previousQuery = '';
  let previousMatches: Row[] = [];
  return (rows: Row[], query: string): Row[] => {
    if (!query) {
      source = null;
      previousQuery = '';
      previousMatches = [];
      return rows;
    }
    if (rows === source && query === previousQuery) return previousMatches;
    const candidates = rows === source && query.startsWith(previousQuery) ? previousMatches : rows;
    previousMatches = candidates.filter(row => matches(row, query));
    source = rows;
    previousQuery = query;
    return previousMatches;
  };
}
