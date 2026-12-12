import type { PendingFileAction } from '../file-confirmation-details.component';

/** Copy rendered before the lazy file action details mount. */
export const FILE_REVIEW_SHELL_MESSAGES = {
  action: (action: PendingFileAction, confirming: boolean): string => {
    switch (action.kind) {
      case 'discard-bulk': return confirming ? 'Discard captured changes' : 'Discard unstaged changes';
      case 'recover-discard':
        if (confirming) return action.recovery?.restored ? 'Discard again' : 'Recover changes';
        return action.recovery?.restored ? 'Discard recovered changes again' : 'Recover discarded changes';
      case 'forget-discard': return confirming ? 'Remove capture' : 'Remove recovery capture';
      case 'discard': return 'Discard changes';
      case 'discard-hunk': return 'Discard hunk';
      case 'discard-lines': return 'Discard selected lines';
      case 'stash-hunk':
        return confirming ? 'Save to Stashes' : action.stashSelections ? 'Review stash selection' : 'Stash hunk';
      case 'restore-commit': {
        if (!confirming) return 'Restore from commit';
        const count = action.paths?.length ?? 1;
        return count === 1 ? 'Restore and stage file' : `Restore and stage ${count} files`;
      }
      case 'ignore': return action.untracked ? 'Add ignore rule' : 'Ignore and stop tracking';
    }
  },
  heading: (action: PendingFileAction): string => {
    if (action.stashSelections) return 'Stash selected hunks';
    const count = action.paths?.length ?? 0;
    return action.kind === 'restore-commit' && count > 1 ? `${count} selected files` : action.path;
  },
  reviewStale: 'The checkout, branch or HEAD changed. Cancel and open a fresh file review before continuing.',
  loadingReview: 'Loading file action review…',
  loadError: 'The file action review could not load. No changes were made. Restart the application to retry.',
  cancel: 'Cancel',
  backToBlockedReview: 'Back to blocked review',
  preparingPreview: 'Preparing preview…',
  previewSelected: 'Preview selected files',
  refreshingList: 'Refreshing file list…',
  chooseEligible: 'Choose eligible files…',
  recheck: 'Recheck eligibility',
} as const;
