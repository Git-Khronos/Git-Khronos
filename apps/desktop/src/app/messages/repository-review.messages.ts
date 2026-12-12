import type { ReviewTextPart } from '../inline-review-text.component';

/** English source catalog for the lazy repository confirmation view. */
export const REPOSITORY_REVIEW_MESSAGES = {
  cancel: 'Cancel',
  removeRemoteTitle: 'Remove remote',
  removeRemoteWarning: 'This removes the remote configuration and its remote-tracking branches. The remote repository itself is not deleted.',
  removeRemote: 'Remove Remote',
  disableSparseTitle: 'Disable sparse checkout',
  updateSparseTitle: 'Update sparse checkout',
  restoreTreeQuestion: 'Restore the complete working tree?',
  applySelectionQuestion: 'Apply this directory selection?',
  restoreTreeWarning: 'Git will restore every tracked file. This can take time and use substantial disk space in a large repository.',
  selectedDirectories: 'Selected directories',
  selectionWarning: (count: number): string => {
    if (!count) return 'No directories are selected, so only root-level files will remain in the working tree. Changed or conflicted files stay and are listed.';
    return count === 1
      ? 'Git will keep 1 selected directory plus root-level files in the working tree. Changed or conflicted files stay and are listed.'
      : `Git will keep ${count} selected directories plus root-level files in the working tree. Changed or conflicted files stay and are listed.`;
  },
  sparseIndex: 'Index: Sparse',
  fullIndex: 'Index: Full',
  backToEdit: 'Back to Edit',
  restoreAllFiles: 'Restore All Files',
  applySelection: 'Apply Selection',
  removeWorktreeAndBranch: 'Remove worktree and delete branch',
  removeWorktree: 'Remove worktree',
  deleteBranchWarning: 'Remove this working directory and delete its branch. The branch tip is saved in Recovery History first.',
  removeWorktreeWarning: 'Detach and delete this working directory. Shared Git history is not removed.',
  forceRemoval: (count: number): string => count === 1
    ? 'Force removal and discard 1 uncommitted file'
    : `Force removal and discard ${count} uncommitted files`,
  removeAndDeleteBranch: 'Remove and delete branch',
  rewriteUpstream: 'Rewrite upstream history',
  forcePushTitle: (branch: string): string => `Force push ${branch}`,
  destinationHeading: (count: number): string => count === 1
    ? 'Configured push destination (credentials omitted):'
    : 'Configured push destinations (credentials omitted):',
  destinationsLabel: 'Configured push destinations',
  multipleDestinationsWarning: 'Git pushes to each destination. A later failure can leave earlier destinations updated; inspect the results before retrying.',
  configurationWarning: 'Git configuration is re-checked before starting the push. A change requires a new review.',
  reviewingDestinations: 'Reviewing configured push destinations…',
  checkout: (path: string): readonly ReviewTextPart[] => ['Checkout: ', { code: path }],
  forcePushScope: (local: string, remote: string, branch: string, fetched: string): readonly ReviewTextPart[] => [
    'Push local commit ', { code: local.slice(0, 12), title: local }, ' to ',
    { strong: `${remote}/${branch}` }, ' only if it still points to the fetched commit ',
    { code: fetched.slice(0, 12), title: fetched }, '.',
  ],
  forceWithLeaseHint: [
    'Git uses a pinned ', { code: '--force-with-lease' },
    '. If the remote changed after the fetch, the push is rejected even if a background fetch updates the local tracking ref.',
  ] satisfies readonly ReviewTextPart[],
  forcePushWithLease: 'Force Push with Lease',
  publishLabel: (branch: string): string => `Publish ${branch}`,
  publishTitle: 'Publish branch',
  publishDescription: 'Push this branch and remember the selected remote as its upstream for future Pull and Push actions.',
  remoteLabel: 'Remote',
  publishRemoteLabel: 'Publish remote',
  addRemoteWarning: 'No remotes are configured. Add a Git remote before publishing this branch.',
  addRemote: 'Add Remote',
  publishBranch: 'Publish Branch',
} as const;
