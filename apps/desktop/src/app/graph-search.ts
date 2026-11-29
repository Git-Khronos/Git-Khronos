type SearchableRow = {
  readonly commit: {
    readonly subject: string;
    readonly description: string;
    readonly authorName: string;
    readonly authorEmail: string;
    readonly oid: string;
  };
};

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
      commit.subject.toLocaleLowerCase().includes(query)
      || commit.description.toLocaleLowerCase().includes(query)
      || commit.authorName.toLocaleLowerCase().includes(query)
      || commit.authorEmail.toLocaleLowerCase().includes(query)
      || commit.oid.toLocaleLowerCase().startsWith(query));
    source = rows;
    previousQuery = query;
    previousMatches = matches;
    return matches;
  };
}
