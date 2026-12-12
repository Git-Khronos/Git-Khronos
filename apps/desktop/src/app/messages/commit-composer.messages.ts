/** Commit readiness follows the original native checkout guards; these are only messages. */
export const COMMIT_COMPOSER_MESSAGES = {
  wrongFixupCheckout: 'The fixup target belongs to another checkout. Cancel fixup mode before committing here.',
  busy: 'Git is busy. Wait for the current operation to finish.',
  finishReplay: 'Finish the no-commit replay from the operation banner before creating another commit.',
  abortSplitPreparation: 'The split reset needs attention. Abort it from the operation banner before committing.',
  splitLimit: 'This split reached the 500-part safety limit. Continue or abort the rebase.',
  emptySplit: 'Empty commits are unavailable while splitting a commit.',
  stageSplit: 'Stage selected changes for the next split commit.',
  staleFixup: 'HEAD or branch changed since this fixup target was selected. Cancel and prepare it again.',
  stageFixup: 'Stage changes to create this fixup commit.',
  fixupReady: (subject: string): string => `Ready to create a fixup commit for “${subject}”. Only staged changes will be included; nothing will be pushed.`,
  stageBeforeCommit: 'Stage at least one changed file to continue.',
  summaryRequired: 'Write a commit summary to continue.',
  amendAction: 'amend the previous commit',
  emptyAction: 'create an empty commit',
  stagedAction: (count: number): string => count === 1 ? 'commit 1 staged file' : `commit ${count} staged files`,
  ready: (action: string): string => `Ready to ${action}.`,
  pushReady: (action: string, remote: string, branch: string): string => `Ready to ${action}, then push to ${remote}/${branch}.`,
  publishReady: (action: string, branch: string, remote?: string): string => remote !== undefined
    ? `Ready to ${action}, then review publishing ${branch} to ${remote}.`
    : `Ready to ${action}, then review publishing ${branch}.`,
  localReady: (action: string, detached: boolean): string => detached
    ? `Ready to ${action}. Detached HEAD: the commit stays local.`
    : `Ready to ${action}. No push destination is available. The commit stays local.`,
  pushSuffix: ' and push',
  publishSuffix: ' and review publishing',
  submit: (fixup: boolean, amend: boolean, count: number, allowEmpty: boolean): string => {
    if (fixup) return 'Create fixup commit';
    if (amend) return 'Amend previous commit';
    if (!count) return allowEmpty ? 'Create commit without staged changes' : 'Stage files to commit';
    return count === 1 ? 'Commit changes to 1 file' : `Commit changes to ${count} files`;
  },
  summary: 'Summary',
  summaryLabel: 'Commit summary',
  description: 'Description',
  descriptionLabel: 'Commit description',
  pushLabel: 'Push after committing',
  signLabel: 'Sign this commit',
  amendLabel: 'Amend previous commit',
  skipHooksLabel: 'Skip verification hooks',
  skipHooksWarning: "This commit will bypass Git's pre-commit and commit-msg hooks only. Other hooks may still run; their side effects are not rolled back.",
} as const;
