/** English source text for an already-owned file review. */
export const FILE_CONFIRMATION_MESSAGES = {
  chooseForReview: 'Choose eligible files for a fresh discard review',
  choiceReady: 'No files have been changed. Select eligible files to review. A fresh preview is required before confirmation.',
  choiceEmpty: 'No files have been changed. Go back to recheck eligibility, or cancel to leave the working files unchanged.',
  blocked: 'Still blocked; these paths will remain unchanged:',
  tooLarge: ' · Too large to save for recovery',
  alsoExcluded: 'Also excluded from this operation:',
  excludedNotChanged: 'Conflicts, submodule working trees, and nested repositories are not changed.',
  eligibleFiles: 'Eligible files',
  selectAll: 'Select all eligible',
  selectShown: 'Select shown files',
  clearSelection: 'Clear selection',
  filterEligible: 'Filter eligible files by path',
  selectedCount: (selected: number, total: number): string => `${selected} of ${total} eligible files selected.`,
  shownCount: (count: number): string => `${count} shown. The filter does not change the selection.`,
  hiddenCount: (count: number): string => `${count} selected outside the filter.`,
  selectForReview: (path: string): string => `Select ${path} for fresh discard review`,
  noMatches: 'No eligible paths match this filter.',
  noEligible: 'No files are currently eligible.',
  preparingPreview: 'Preparing a fresh native preview…',
  blockedDiscard: 'No files were discarded. The paths below cannot be discarded with recovery.',
  chooseAgain: 'To continue, choose eligible files for a fresh preview.',
  recheckOrCancel: 'No files are currently eligible. Recheck eligibility after resolving the blockers, or cancel.',
  discardBulk: (untracked: number): string => `Restore tracked files to their staged contents and delete ${untracked} untracked files. Staged contents and ignored files remain untouched. A recovery capture is saved before discarding and remains available after restart.`,
  eligibleNotChanged: 'Eligible files, not changed:',
  excludedPaths: 'Also excluded: conflicts, submodule working trees, and nested repositories.',
  recovery: (restored: boolean): string => restored
    ? 'Discard these recovered edits again only if the captured patch still matches the working files.'
    : 'Apply the captured changes to the working files. Git checks the patch first and refuses conflicting edits. Staged contents are unchanged.',
  forget: 'Permanently remove this recovery capture. Working files are unchanged, but this capture can no longer recover discarded data.',
  discard: (untracked: boolean): string => untracked
    ? 'Delete this untracked file from disk. A recovery capture must be saved before discarding. Use Undo or Recovery History to restore it.'
    : 'Replace the working copy with the staged version. A recovery capture must be saved before discarding. Use Undo or Recovery History to restore it.',
  discardHunk: (number: number): string => `Discard only hunk ${number} from the working copy. Other staged and unstaged changes remain intact. Use Undo or Recovery History to restore it.`,
  stashSelection: 'Save the listed hunks in one stash before removing them. Staged selections are removed from the index and working files. Unstaged selections are removed only from working files. Unselected changes stay intact. Overlapping or changed hunks require a fresh selection.',
  hunkScope: (hunks: string, staged: boolean): string => staged ? `Hunks ${hunks} (staged)` : `Hunks ${hunks} (unstaged)`,
  stashHunk: (number: number): string => `Save hunk ${number} to Stashes before removing it from the working file. Other changes and the index are left alone.`,
  discardLines: (count: number): string => `Discard ${count} selected changed lines from the working copy. Other changes remain intact, and Undo can restore them.`,
  restore: (multiple: boolean, oid: string): string => multiple
    ? `Replace these files in the working directory with their state at ${oid} and stage the result for your next commit.`
    : `Replace this file in the working directory with its state at ${oid} and stage the result for your next commit.`,
  ignore: (untracked: boolean): string => untracked
    ? 'This adds or reuses a rule in the repository’s .gitignore. Tracked files stay tracked. No files are deleted or staged.'
    : 'This adds or reuses a rule in the repository’s .gitignore and stages removal of this file from Git’s index. The file stays on disk.',
  ignoreExtension: (untracked: boolean): string => untracked
    ? 'The rule may also ignore other untracked files and directories with this extension throughout the repository.'
    : 'The rule may also ignore other untracked files and directories with this extension throughout the repository. Other tracked files stay tracked.',
  ignoreDirectory: (untracked: boolean): string => untracked
    ? 'The rule may also ignore other untracked files in this directory and its subdirectories.'
    : 'The rule may also ignore other untracked files in this directory and its subdirectories. Other tracked files stay tracked.',
  linesRootOnly: 'Discarding individual lines is available only for files in the repository root.',
  capturedFiles: 'Files in this capture:',
  capturedPathsTruncated: 'Additional files are not shown. This action affects the entire capture.',
  capturedPathsUnavailable: (error: string, forget: boolean): string => forget
    ? `File list unavailable: ${error} This capture may contain files not shown here.`
    : `File list unavailable: ${error} This action may affect files not shown here.`,
  captureNotComparable: 'Changes to this capture after review cannot be detected. Inspect the saved patch before continuing.',
  refreshing: 'Refreshing the file list for a new preview…',
} as const;
