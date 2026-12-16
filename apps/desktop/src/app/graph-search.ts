type SearchableRow = {
  readonly commit: {
    readonly subject: string;
    readonly description: string;
    readonly authorName: string;
    readonly authorEmail: string;
    readonly oid: string;
  };
};

function containsText(value: string, query: string): boolean {
  return value.length > 0 && value.toLocaleLowerCase().includes(query);
}

/** Extending a query can only remove matches, provided the graph is unchanged. */
export function createLoadedCommitSearch<Row extends SearchableRow>(): (rows: readonly Row[], query: string) => Row[] {
  let source: readonly Row[] | null = null;
  let previousQuery = '';
  let previousMatches: Row[] = [];
  return (rows, query) => {
    if (!query) {
      source = null;
      previousQuery = '';
      previousMatches = [];
      return previousMatches;
    }
    const candidates = source === rows && query.startsWith(previousQuery) ? previousMatches : rows;
    const matches = candidates.filter(({ commit }) =>
      containsText(commit.subject, query)
      || containsText(commit.description, query)
      || containsText(commit.authorName, query)
      || containsText(commit.authorEmail, query)
      || commit.oid.toLowerCase().startsWith(query));
    source = rows;
    previousQuery = query;
    previousMatches = matches;
    return matches;
  };
}
