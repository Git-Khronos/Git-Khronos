import type { RepositorySnapshot } from '@git-khronos/contracts';

export function lfsCheckoutSummary(lfs: RepositorySnapshot['lfs'], metadataLoading = false): string {
  if (lfs.availabilityUnchecked) {
    return metadataLoading ? 'Checking Git LFS availability…' : 'Git LFS availability could not be checked.';
  }
  if (!lfs.available) return 'Not installed or unavailable';
  const version = lfs.version || 'Available';
  if (lfs.trackedFiles === null || lfs.pointerFiles === null) return `${version} · File counts unavailable`;
  return `${version} · ${lfs.trackedFiles} tracked ${lfs.trackedFiles === 1 ? 'file' : 'files'} · ${lfs.pointerFiles} not materialized`;
}
