import type { ResetMode, ResetPreview } from '@git-khronos/contracts';
import type { PendingHistoryAction } from '../history-review-dialog.component';
import type { ReviewTextPart } from '../inline-review-text.component';

/** Copy for the lazy native Git history confirmation. No action authorization. */
export const HISTORY_REVIEW_MESSAGES = {
  heading: (review: PendingHistoryAction): string => {
    switch (review.kind) {
      case 'checkout-commit': return 'Check out a commit';
      case 'split': return 'Split stopped commit';
      case 'cherry-pick': return review.targetBranch
        ? `Cherry-pick onto ${review.targetBranch}`
        : review.oids.length === 1 ? 'Cherry-pick commit' : `Cherry-pick ${review.oids.length} commits`;
      case 'revert': return review.oids.length === 1 ? 'Revert commit' : `Revert ${review.oids.length} commits`;
      case 'reset': return 'Reset to commit';
    }
  },
  confirm: (review: PendingHistoryAction, noCommit: boolean, mode: ResetMode): string => {
    switch (review.kind) {
      case 'checkout-commit': return 'Check out detached HEAD';
      case 'split': return 'Begin split';
      case 'cherry-pick': return review.targetBranch
        ? `Cherry-pick onto ${review.targetBranch}`
        : review.oids.length === 1 ? 'Cherry-pick' : `Cherry-pick ${review.oids.length} commits`;
      case 'revert': return noCommit ? 'Apply inverse changes'
        : review.oids.length === 1 ? 'Revert' : `Revert ${review.oids.length} commits`;
      case 'reset': return `Reset ${mode}`;
    }
  },
  selectedCommits: (count: number): string => `${count} selected commits`,
  selectedCommit: 'Selected commit',
  staleCheckout: 'The branch, HEAD, or checkout has changed. Cancel and review the commit again.',
  splitPreparation: 'Stage selected files, hunks or lines and create at least two separate commits. New files become untracked until staged. Do not Amend: that would rewrite the parent. Every part uses your reviewed message and current commit identity options; original author and signatures are not automatically inherited.',
  splitRecovery: 'Continue requires a clean working tree and the same combined tree as the stopped commit. The original tip and stopped commit are saved for recovery. Abort may refuse split-created untracked files: review and stage only those files, or move them safely outside the repository, then retry. Unrelated untracked files are not deleted.',
  splitHelp: 'Learn about splitting commits…',
  cherryPickCurrent: (count: number, noCommit: boolean): string => {
    if (count === 1) return noCommit
      ? "Apply this commit's changes onto the current branch without committing."
      : "Apply this commit's changes onto the current branch as a new commit.";
    return noCommit
      ? 'Apply these commits in oldest-to-newest order onto the current branch without committing.'
      : 'Apply these commits in oldest-to-newest order onto the current branch as new commits.';
  },
  revertSingle: (noCommit: boolean): string => noCommit
    ? 'Apply this commit’s inverse changes to the index and working tree without creating a commit.'
    : 'Create a new commit that safely reverses this commit.',
  revertSequence: (noCommit: boolean): string => noCommit
    ? 'Apply inverse changes for selected commits in the reviewed newest-to-oldest order below without creating commits. Original history stays intact. Requires a clean working tree; the current tip is saved first. Conflicts pause the sequence: resolve and stage, then Continue without committing or Abort the whole sequence.'
    : 'Create one new inverse commit per selected commit, in the reviewed newest-to-oldest order below. Original history stays intact. Requires a clean working tree; the current tip is saved first. Conflicts pause the sequence: resolve and stage, then Continue, Skip the conflicted step, or Abort the whole sequence.',
  revertOrder: 'Reviewed revert order',
  revertHelp: 'Learn about ordered revert…',
  cherryPickWithoutCommit: 'Apply changes without creating commits',
  cherryPickWithoutCommitHint: 'Apply in reviewed order to the index and working tree. HEAD stays unchanged. Review the staged result and commit explicitly with your own message and identity. Requires a clean working tree; the original tip is saved. Conflicts pause a restart-safe sequence; stage resolutions and Continue without committing.',
  revertWithoutCommit: 'Apply inverse changes without creating commits',
  revertWithoutCommitHint: 'Apply inverse changes in the reviewed newest-to-oldest order. HEAD stays unchanged; review and commit the staged result explicitly. Requires a clean working tree and saves the original tip. Conflicts pause a restart-safe sequence; resolve and stage before Continue. Abort restores the original tracked state.',
  individualMergeReplay: 'Replay merge commits individually so each mainline parent can be reviewed.',
  mainline: 'Mainline parent (required)',
  chooseMainline: 'Choose a parent...',
  parent: (index: number, oid: string): string => `Parent ${index} · ${oid}`,
  mainlineHint: (cherryPick: boolean): string => cherryPick
    ? 'The selected parent is the baseline. Apply the merge difference relative to that parent. Parent 1 is not selected automatically. Commit or stash local changes first. The current tip is saved for recovery before execution.'
    : 'The selected parent is the baseline. Reverse the merge difference relative to that parent; the original merge remains in history. Parent 1 is not selected automatically. Commit or stash local changes first. The current tip is saved for recovery before execution.',
  mainlineHelp: 'Learn about merge mainline…',
  softReset: 'Soft',
  mixedReset: 'Mixed',
  hardReset: 'Hard',
  keepStaged: 'Keep changes staged',
  keepUnstaged: 'Keep changes unstaged',
  discardTracked: 'Discard tracked working changes',
  previewPending: 'Reading the complete reset scope...',
  reviewAffectedPaths: 'Review affected paths',
  uncapturedPaths: 'Untracked, ignored and submodule working contents are not captured. Hard reset refuses local obstructions instead of deleting them.',
  refreshPreview: 'Review a new preview',
  revertHookWarning: "A failed hook can leave an inverse step staged inside Git's sequence. Close this confirmation and review current changes. If Continue refuses staged changes, explicitly commit the reviewed inverse step, then Continue; or Abort the sequence. Do not replay the whole selection again.",
  mergeHookWarning: 'A failed hook can leave applied changes staged. Close this confirmation and review them before retrying. Use Continue or Abort if Git reports an active operation; otherwise commit explicitly or restore the original tip.',
  checkoutCommit: (oid: string, path: string): readonly ReviewTextPart[] => [
    'Check out ', { code: oid.slice(0, 8), title: oid }, ' in ', { strong: path }, '.',
  ],
  checkoutDetached: [
    'This leaves you in ', { strong: 'detached HEAD' },
    ', not on a branch. Existing branch pointers do not move. Switch back to a branch to resume work there, or create a branch to keep new commits.',
  ] satisfies readonly ReviewTextPart[],
  currentBranch: (branch: string): readonly ReviewTextPart[] => ['Current branch: ', { strong: branch }, '.'],
  splitScope: (oid: string): readonly ReviewTextPart[] => [
    'Move detached HEAD ', { code: oid.slice(0, 8), title: oid },
    " to its parent, keeping this commit's changes unstaged. Nothing is discarded or committed automatically. Requires a clean intentional Edit stop.",
  ],
  cherryPickTarget: (branch: string, noCommit: boolean): readonly ReviewTextPart[] => noCommit
    ? ['Switch to ', { strong: branch }, ", then apply this commit's changes there without committing."]
    : ['Switch to ', { strong: branch }, ", then apply this commit's changes there as a new commit."],
  resetBranch: (branch: string): readonly ReviewTextPart[] => [
    'Choose what happens to changes after moving ', { strong: branch },
    ' to this commit. Remote branches are not changed.',
  ],
  detachedHead: 'detached HEAD',
  resetScope: (from: string, to: string, count: number, mode: ResetPreview['mode']): readonly ReviewTextPart[] => [
    { code: from }, ' to ', { code: to },
    mode === 'mixed' ? ` · ${count} index paths affected` : ` · ${count} tracked paths affected`,
  ],
  resetRecovery: [
    'Original history and staged/unstaged tracked contents will be saved before resetting. Recover them on a new branch from ',
    { strong: 'Recovery History' }, ', even after restarting.',
  ] satisfies readonly ReviewTextPart[],
  cancel: 'Cancel',
} as const;
