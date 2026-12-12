import type { ReviewTextPart } from '../inline-review-text.component';

function commits(count: number): string {
  return count === 1 ? '1 commit' : `${count} commits`;
}

export const INTEGRATION_REVIEW_MESSAGES = {
  heading: 'Merge, rebase or fast-forward',
  reviewRebase: 'Review feature rebase',
  bringInto: (target: string): string => `Bring changes into ${target}`,
  workflowScope: (target: string, source: string): readonly ReviewTextPart[] => [
    { strong: target }, ' onto ', { strong: source },
    '. Only the feature branch can change. Reopen Branch workflows to review Finish afterward.',
  ],
  bringFrom: 'Bring changes from',
  chooseBranch: 'Choose a branch',
  changingBranch: 'Branch that changes',
  otherBranch: 'the other branch',
  swapDirection: 'Swap direction',
  swapHint: (target: string, source: string): string => `Bring ${target} into ${source} instead`,
  incoming: (count: number, source: string): string => `${commits(count)} coming from ${source}`,
  outgoing: (count: number, target: string): string => `${commits(count)} only on ${target}`,
  incomingLabel: 'Commits coming in',
  outgoingLabel: 'Commits only on the receiving branch',
  more: (count: number): string => `and ${count} more`,
  preserveMerges: 'Use the separate merge-preserving rebase if you need to retain topic merges.',
  chooseStrategy: (target: string): string => `How should ${target} get these changes?`,
  recommended: 'Recommended',
  compareFailure: (message: string): string => `Could not compare the branches: ${message} You can still choose an option; Git checks again when it runs.`,
  noConflict: 'No conflicts expected for the committed changes.',
  conflicts: (count: number): string => count === 1 ? 'Conflicts expected in 1 file.' : `Conflicts expected in ${count} files.`,
  unknownConflict: 'Git predicts a conflict but did not identify specific files.',
  conflictedPaths: 'Files expected to conflict',
  conflictUnavailable: (message: string): string => `Conflict check unavailable: ${message}`,
  retry: 'Retry conflict check',
  checking: 'Checking…',
  check: 'Check for conflicts',
  interactive: 'Pick, reorder or squash commits first…',
  cancel: 'Cancel',
  close: 'Close',
  fastForward: (target: string): string => `Fast-forward ${target}`,
  fastForwardHint: (target: string, source: string, behind: boolean): string => behind
    ? `Move ${target} ahead to ${source}. No new commit is created and nothing is rewritten.`
    : `Move ${target} ahead to ${source}. Works only when ${target} has no commits of its own.`,
  notFastForward: (target: string, source: string, count: number): string =>
    `Not possible: ${target} has ${commits(count)} that ${source} does not have.`,
  merge: (source: string, target: string): string => `Merge ${source} into ${target}`,
  mergeHint: (target: string, behind: boolean): string => behind
    ? `Git fast-forwards here because ${target} has no commits of its own.`
    : 'Adds a merge commit that joins both histories. Existing commits stay unchanged.',
  rebase: (target: string, source: string): string => `Rebase ${target} onto ${source}`,
  rebaseHint: (target: string, source: string, outgoing: number | null): string => outgoing !== null
    ? `Replays the ${commits(outgoing)} only on ${target} on top of ${source} for a straight history. Those commits get new IDs.`
    : `Replays commits only on ${target} on top of ${source} for a straight history. Those commits get new IDs.`,
  rebaseNotNeeded: (target: string): string => `Not needed: ${target} has no commits of its own to replay.`,
  squash: (source: string, target: string): string => `Squash ${source} into ${target}`,
  squashHint: (source: string, incoming: number): string => incoming
    ? `Stages the ${commits(incoming)} as one set of changes for you to commit. ${source} itself is not marked as merged.`
    : `Stages the changes as one set of changes for you to commit. ${source} itself is not marked as merged.`,
  chooseSource: (target: string): string => `Choose the branch whose changes ${target} should get.`,
  comparing: (source: string, target: string): string => `Comparing ${source} with ${target}…`,
  noComparison: (target: string, source: string): string => `${target} will get the changes from ${source}.`,
  nothingIncoming: (target: string, source: string, workflow: boolean): string => workflow
    ? `${target} already has every commit from ${source}. Nothing to bring in.`
    : `${target} already has every commit from ${source}. Nothing to bring in. Use Swap direction to update ${source} instead.`,
  sameCommit: (target: string, source: string): string => `${target} and ${source} point to the same commit. Nothing to do.`,
  unrelated: (target: string, source: string): string => `${target} and ${source} share no history. Git refuses to combine unrelated histories by default.`,
  behind: (target: string, source: string, incoming: number): string =>
    `${target} is ${commits(incoming)} behind ${source} and has nothing of its own, so it can simply move forward.`,
  diverged: (target: string, source: string, incoming: number, outgoing: number): string =>
    `Both branches changed: ${source} has ${commits(incoming)} that ${target} lacks, and ${target} has ${commits(outgoing)} of its own.`,
  publishedWarning: (published: number, workflow: boolean): string => {
    const warning = published === 1
      ? '1 of the commits being replayed is already pushed. Rebasing changes its ID, so you would need to force-push and collaborators would need to update.'
      : `${published} of the commits being replayed are already pushed. Rebasing changes their IDs, so you would need to force-push and collaborators would need to update.`;
    return warning + (workflow ? ' This action does not push.' : ' Merge avoids this.');
  },
  switchFirst: (target: string): string => `Git Khronos switches to ${target} first.`,
  localChanges: (count: number): string => count === 1
    ? 'You have 1 uncommitted change. Git stops without touching files it would overwrite; stash first to be safe.'
    : `You have ${count} uncommitted changes. Git stops without touching files it would overwrite; stash first to be safe.`,
  mergeRecovery: 'If the merge stops, open Conflicted Files and use Merge Tool for each file. Review the staged result, then choose Continue to create the merge commit.',
  rebaseRecovery: 'Rebase replays commits one at a time. If Git stops, resolve the files for that commit and continue. A merge preview cannot predict every replay conflict.',
  squashRecovery: 'Nothing is committed automatically: review the staged result, then commit it or discard it.',
  staleWorkflow: 'The checkout or workflow branch tips changed. Reload Branch workflows and review again.',
  workflowComparisonError: (message: string): string => `Could not compare the reviewed branches: ${message} No rebase can start.`,
  unrelatedWorkflow: 'The feature and development branch do not share a common history. No rebase can start.',
  chooseOption: 'Choose an option',
  noGitResponse: 'Git did not answer.',
} as const;
