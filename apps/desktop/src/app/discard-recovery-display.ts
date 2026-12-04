import type { DiscardRecovery } from '@git-khronos/contracts';

export function savedDiscardLabel(id: string): string {
  const nanos = Number(id.split('-')[0]);
  return Number.isFinite(nanos) ? new Date(nanos / 1_000_000).toLocaleString() : id;
}

export function savedDiscardReviewTitle(recovery: DiscardRecovery): string {
  const { paths, pathsTruncated, pathsError } = recovery;
  const scope = pathsError || !paths.length ? 'File list unavailable'
    : pathsTruncated ? 'Partial file list'
    : paths.length === 1 ? displayRecoveryPath(paths[0]) : `${paths.length} files`;
  return `${scope} — ${savedDiscardLabel(recovery.id)}`;
}

export function displayRecoveryPath(path: string): string {
  return /[\u0000-\u001f\u007f]/.test(path)
    ? JSON.stringify(path).replace(/\u007f/g, '\\u007f')
    : path;
}
