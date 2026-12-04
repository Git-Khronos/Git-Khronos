import type { RepositoryStatus, WorkingTreeEntry } from '@git-khronos/contracts';
import type { IconName } from './icon-shapes';

type EntryUpdate = (entry: WorkingTreeEntry) => WorkingTreeEntry | null;

const isUntracked = (entry: WorkingTreeEntry) => entry.indexStatus === '?';
const isClean = (status: string) => status === ' ' || status === '!';

function contribution(entry: WorkingTreeEntry) {
  if (entry.conflicted) return { staged: 0, unstaged: 0, untracked: 0, conflicted: 1 };
  if (isUntracked(entry)) return { staged: 0, unstaged: 0, untracked: 1, conflicted: 0 };
  return {
    staged: isClean(entry.indexStatus) ? 0 : 1,
    unstaged: isClean(entry.worktreeStatus) ? 0 : 1,
    untracked: 0,
    conflicted: 0,
  };
}

/** Matches a path or, for collapsed untracked directories (`dir/`), anything inside it. */
function covers(entryPath: string, path: string): boolean {
  return entryPath === path || (path.endsWith('/') && entryPath.startsWith(path));
}

/**
 * Applies a predicted per-entry change and keeps the summary counters
 * consistent, so the change lists update before Git reports back.
 * Entries beyond a truncated list are left for the authoritative refresh.
 */
function applyEntryUpdate(
  status: RepositoryStatus,
  matches: (entry: WorkingTreeEntry) => boolean,
  update: EntryUpdate,
): RepositoryStatus {
  let changed = false;
  const counts = {
    staged: status.staged,
    unstaged: status.unstaged,
    untracked: status.untracked,
    conflicted: status.conflicted,
    entryCount: status.entryCount,
  };
  const entries: WorkingTreeEntry[] = [];
  for (const entry of status.entries) {
    if (entry.conflicted || !matches(entry)) {
      entries.push(entry);
      continue;
    }
    const next = update(entry);
    if (next && next.indexStatus === entry.indexStatus && next.worktreeStatus === entry.worktreeStatus) {
      entries.push(entry);
      continue;
    }
    changed = true;
    const before = contribution(entry);
    counts.staged -= before.staged;
    counts.unstaged -= before.unstaged;
    counts.untracked -= before.untracked;
    counts.conflicted -= before.conflicted;
    if (next) {
      const after = contribution(next);
      counts.staged += after.staged;
      counts.unstaged += after.unstaged;
      counts.untracked += after.untracked;
      counts.conflicted += after.conflicted;
      entries.push(next);
    } else {
      counts.entryCount -= 1;
    }
  }
  return changed ? { ...status, ...counts, entries } : status;
}

function stagedEntry(entry: WorkingTreeEntry): WorkingTreeEntry | null {
  if (isUntracked(entry)) return { ...entry, indexStatus: 'A', worktreeStatus: ' ' };
  if (isClean(entry.worktreeStatus)) return entry;
  if (entry.worktreeStatus === 'D') {
    return entry.indexStatus === 'A' ? null : { ...entry, indexStatus: 'D', worktreeStatus: ' ' };
  }
  return {
    ...entry,
    indexStatus: isClean(entry.indexStatus) ? entry.worktreeStatus : entry.indexStatus,
    worktreeStatus: ' ',
  };
}

function unstagedEntry(entry: WorkingTreeEntry): WorkingTreeEntry | null {
  if (isUntracked(entry) || isClean(entry.indexStatus)) return entry;
  // Renames and copies split into two entries; wait for Git to report them.
  if (entry.indexStatus === 'R' || entry.indexStatus === 'C') return entry;
  if (entry.indexStatus === 'A') {
    return entry.worktreeStatus === 'D' ? null : { ...entry, indexStatus: '?', worktreeStatus: '?' };
  }
  return {
    ...entry,
    indexStatus: ' ',
    worktreeStatus: isClean(entry.worktreeStatus) ? entry.indexStatus : entry.worktreeStatus,
  };
}

function discardedEntry(entry: WorkingTreeEntry): WorkingTreeEntry | null {
  if (isUntracked(entry)) return null;
  if (isClean(entry.indexStatus)) return null;
  // `restore --worktree` copies the index version back, keeping staged content.
  return { ...entry, worktreeStatus: ' ' };
}

export function predictStagePath(status: RepositoryStatus, path: string): RepositoryStatus {
  return applyEntryUpdate(status, (entry) => covers(entry.path, path), stagedEntry);
}

export function predictUnstagePath(status: RepositoryStatus, path: string): RepositoryStatus {
  return applyEntryUpdate(status, (entry) => entry.path === path, unstagedEntry);
}

export function predictStageAll(status: RepositoryStatus): RepositoryStatus {
  return applyEntryUpdate(status, () => true, stagedEntry);
}

export function predictUnstageAll(status: RepositoryStatus): RepositoryStatus {
  return applyEntryUpdate(status, () => true, unstagedEntry);
}

export function predictDiscardPath(status: RepositoryStatus, path: string): RepositoryStatus {
  return applyEntryUpdate(status, (entry) => covers(entry.path, path), discardedEntry);
}

/**
 * Fast snapshots omit untracked files to keep mutations cheap. Retain known
 * entries and unlisted totals until the next status refresh, without counting
 * a file again when the snapshot already contains it.
 */
export function preserveUntrackedEntries(
  previous: RepositoryStatus,
  next: RepositoryStatus,
): RepositoryStatus {
  // A fast metadata read doesn't undo an already loaded working-tree view.
  // For a newly opened checkout, only the full status read ends the placeholder.
  if (next.filesUnscanned && !previous.filesUnscanned) next = { ...next, filesUnscanned: undefined };
  if (next.untracked > 0 || previous.untracked === 0) return next;
  const known = new Set(next.entries.map((entry) => entry.path));
  const previousUntracked = previous.entries.filter(isUntracked);
  const carried = previousUntracked.filter((entry) => !known.has(entry.path));
  const alreadyIncluded = previousUntracked.length - carried.length;
  const untracked = previous.untracked - alreadyIncluded;
  if (!untracked) return next;
  return {
    ...next,
    untracked,
    entryCount: next.entryCount + untracked,
    entriesTruncated: next.entriesTruncated || previous.entriesTruncated,
    entries: [...next.entries, ...carried],
  };
}

const CHANGE_BADGES: Record<string, { label: string; icon: IconName }> = {
  M: { label: 'Modified', icon: 'edit' },
  T: { label: 'Type change', icon: 'refresh' },
  A: { label: 'Added', icon: 'file-add' },
  D: { label: 'Deleted', icon: 'minus' },
  R: { label: 'Renamed', icon: 'move' },
  C: { label: 'Copied', icon: 'copy' },
};

const CONFLICT_DESCRIPTIONS: Record<string, string> = {
  UU: 'both sides modified this file',
  AA: 'both sides added this file',
  DD: 'both sides deleted this file',
  AU: 'added on this branch, changed on the other',
  UA: 'added on the other branch, changed on this one',
  DU: 'deleted on this branch, changed on the other',
  UD: 'deleted on the other branch, changed on this one',
};

export function workingTreeStatusBadge(entry: WorkingTreeEntry, staged: boolean): {
  code: string; label: string; icon: IconName; description: string;
} {
  if (entry.conflicted) {
    const detail = CONFLICT_DESCRIPTIONS[`${entry.indexStatus}${entry.worktreeStatus}`];
    return { code: 'U', label: 'Conflict', icon: 'warning', description: detail ? `Merge conflict: ${detail}` : 'Merge conflict' };
  }
  if (isUntracked(entry)) {
    const folder = entry.path.endsWith('/');
    return { code: '?', label: 'Untracked', icon: folder ? 'folder-git' : 'file', description: `New ${folder ? 'folder' : 'file'}, not tracked by Git yet` };
  }
  const code = staged ? entry.indexStatus : entry.worktreeStatus;
  const badge = CHANGE_BADGES[code];
  const source = code === 'R' || code === 'C' ? entry.previousPath : null;
  const moved = code === 'R' && source &&
    entry.path.slice(entry.path.lastIndexOf('/') + 1) === source.slice(source.lastIndexOf('/') + 1);
  const label = moved ? 'Moved' : badge?.label ?? 'Changed';
  const change = source ? `${label} from ${source}` : code === 'T' ? 'File type changed' : badge ? label : `Changed (${code.trim() || 'unknown'})`;
  return { code, label, icon: badge?.icon ?? 'file', description: `${change}, ${staged ? 'staged for the next commit' : 'not staged yet'}` };
}
