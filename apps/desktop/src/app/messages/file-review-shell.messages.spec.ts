import { describe, expect, it } from 'vitest';
import type { PendingFileAction } from '../file-confirmation-details.component';
import { FILE_REVIEW_SHELL_MESSAGES as copy } from './file-review-shell.messages';

describe('file review source messages', () => {
  it.each([
    [{ kind: 'discard-bulk' }, 'Discard unstaged changes', 'Discard captured changes'],
    [{ kind: 'discard' }, 'Discard changes', 'Discard changes'],
    [{ kind: 'discard-hunk' }, 'Discard hunk', 'Discard hunk'],
    [{ kind: 'discard-lines' }, 'Discard selected lines', 'Discard selected lines'],
    [{ kind: 'forget-discard' }, 'Remove recovery capture', 'Remove capture'],
    [{ kind: 'recover-discard' }, 'Recover discarded changes', 'Recover changes'],
    [{ kind: 'stash-hunk' }, 'Stash hunk', 'Save to Stashes'],
    [{ kind: 'stash-hunk', stashSelections: [] }, 'Review stash selection', 'Save to Stashes'],
    [{ kind: 'restore-commit' }, 'Restore from commit', 'Restore and stage file'],
    [{ kind: 'restore-commit', paths: ['one', 'two'] }, 'Restore from commit', 'Restore and stage 2 files'],
    [{ kind: 'ignore' }, 'Ignore and stop tracking', 'Ignore and stop tracking'],
    [{ kind: 'ignore', untracked: true }, 'Add ignore rule', 'Add ignore rule'],
  ] satisfies [Partial<PendingFileAction>, string, string][])('keeps label and confirmation for %j', (overrides, heading, confirmation) => {
    const action: PendingFileAction = { kind: 'discard', path: 'example', untracked: false, ...overrides };
    expect(copy.action(action, false)).toBe(heading);
    expect(copy.action(action, true)).toBe(confirmation);
  });
});
