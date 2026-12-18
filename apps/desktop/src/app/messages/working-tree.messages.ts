/** Common English labels for the Changes panel and its accessible controls. */
export const WORKING_TREE_MESSAGES = {
  directoryTitle: 'Working directory',
  directoryNavigation: 'Working Directory',
  unavailable: 'Changes unavailable',
  loading: 'Loading changes…',
  count: (count: number): string => `${count} changed files`,
  statusLabel: 'Working directory status',
  loadError: 'Could not load working directory changes.',
  retry: 'Retry',
  loadingStatus: 'Loading working directory changes…',
  filesOn: (count: number): string => count === 1 ? '1 file change on' : `${count} file changes on`,
  options: 'Working directory options',
  sort: (ascending: boolean): string => ascending ? 'Sort files descending' : 'Sort files ascending',
  filterLabel: 'Filter changed files',
  filterPlaceholder: 'Filter files',
  clearFilter: 'Clear file filter',
  clearFilterTitle: 'Clear file filter (Esc)',
  layoutLabel: 'File list layout',
  path: 'Path',
  tree: 'Tree',
  conflicts: (loaded: number, total: number): string => loaded < total
    ? `Conflicted Files (${loaded} of ${total})` : `Conflicted Files (${total})`,
  staged: (count: number): string => `Staged Files (${count})`,
  unstaged: (count: number): string => `Unstaged Files (${count})`,
  stagedLabel: 'Staged files',
  unstagedLabel: 'Unstaged files',
  stageAll: 'Stage all changes',
  stageAllCompact: 'Stage all',
  unstageAll: 'Unstage all',
  mergeTool: 'Merge Tool',
  openMergeTool: (path: string): string => `Open Merge Tool for ${path}`,
  stagePath: (staged: boolean, path: string): string => staged ? `Unstage ${path}` : `Stage ${path}`,
  inspectPath: (directory: boolean, staged: boolean, path: string): string => directory
    ? `Show files in ${path}` : staged ? `View staged changes in ${path}` : `View changes in ${path}`,
  selectDiscard: (path: string): string => `Select ${path} for discard`,
  discardPath: (path: string): string => `Discard changes in ${path}`,
  waitBeforeDiscard: 'Wait for the current Git operation before discarding changes',
  discardAllUnstaged: 'Discard all unstaged changes',
  showMore: (loaded: number, total: number): string => `Show 1,000 more files · ${loaded} of ${total}`,
  loadingMore: 'Loading more changed files…',
  noFiles: (section: string, filtered: boolean): string => {
    if (section === 'staged') return filtered ? 'No matching staged files' : 'No staged files';
    return filtered ? 'No matching unstaged files' : 'No unstaged files';
  },
  loadedMatches: (count: number): string => count === 1 ? '1 loaded match' : `${count} loaded matches`,
  discardSelectionLabel: 'Select unstaged files for discard',
  discardSelection: (count: number, hidden: number, expanded: boolean, noMatches: boolean): string => {
    if (count) return hidden ? `${count} selected · ${hidden} hidden by the filter` : `${count} selected`;
    if (!expanded) return 'Expand Unstaged Files to select files';
    return noMatches ? 'Clear the filter to select unstaged files' : 'Select files below';
  },
  discardSelected: 'Discard selected…',
  cancelSelection: 'Cancel selection',
  fileNavigationHelp: 'On a file name, use Up or Down to preview the previous or next file. Focus a file list and use Home or End to reach the first or last files. Use Tab to move through visible file actions.',
  filterLoaded: 'The filter only searches loaded files. Show more files to search further.',
  conflictsOutside: 'Conflicted files are outside the loaded list. Show more files to find them.',
  moreConflictsOutside: 'More conflicted files are outside the loaded list. Show more files to find them.',
  unstagedOutside: 'Unstaged changes are outside the loaded list. Show more files to find them.',
  stagedOutside: 'Staged changes are outside the loaded list. Show more files to find them.',
  noFilteredConflicts: 'No loaded conflicts match the file filter.',
} as const;
