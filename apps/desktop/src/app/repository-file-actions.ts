import { ipc, type FileMoveReview, type RepositorySnapshot } from '@git-khronos/contracts';
import type { GitKhronosService } from './git-khronos.service';

export interface RepositoryFileActionResult {
  status: 'success' | 'error' | 'cancelled';
  error: string | null;
  refreshError: string | null;
  mayHaveChanged: boolean;
}

export type RepositoryFileDeletion = { expectedHeadOid: string; expectedBranch: string | null } | { discardToken: string };

export interface RepositoryFileActionLifecycle {
  begin(): () => void;
  bump(): void;
  generation(): number;
  store(snapshot: RepositorySnapshot): void;
  refresh(): Promise<void>;
  clearInspection(): void;
  recordDiscard(): void;
  recordDiscardFailure(error: unknown): boolean;
  recordTrackedDeleteFailure(error: unknown): boolean;
}

export async function runRepositoryFileAction(
  git: GitKhronosService,
  lifecycle: RepositoryFileActionLifecycle,
  action: 'create' | RepositoryFileDeletion | { move: FileMoveReview },
  repositoryId: string,
  repositoryPath: string,
  path: string,
): Promise<RepositoryFileActionResult> {
  const repository = git.repositories().find(item => item.id === repositoryId && item.path === repositoryPath);
  if (!repository || git.activeRepositoryId() !== repositoryId || git.busy()) {
    return { status: 'error', error: 'The selected repository is no longer available for this action.', refreshError: null, mayHaveChanged: false };
  }
  const description = action === 'create' ? 'Creating file' : 'move' in action ? 'Moving file' : 'Deleting file';
  const finishHistoryBarrier = lifecycle.begin();
  lifecycle.bump();
  const generation = lifecycle.generation();
  let failure: string | null = null;
  let refreshError: string | null = null;
  let mayHaveChanged = false;
  const workspaceId = git.activeWorkspaceId();
  const checkout = git.activeCheckoutScope();
  const visit = git.activeRepositoryReadScope();
  const ownsRepository = () => git.activeWorkspaceId() === workspaceId
    && git.repositories().some(item => item.id === repositoryId && item.path === repositoryPath);
  try {
    const status = await git.run(`${description}…`, async report => {
      let result;
      try {
        if (action !== 'create' && (checkout !== git.activeCheckoutScope() || ('move' in action && visit !== git.activeRepositoryReadScope()))) {
          throw { kind: 'move' in action ? 'fileMoveRefused' : 'discardToken' in action ? 'staleDiscard' : 'repositoryFileRefused', message: 'The checkout changed. Review the file again before continuing.' };
        }
        result = action === 'create'
          ? await ipc.create_repository_file({ repoId: repositoryId, path })
          : 'move' in action ? await ipc.move_repository_file({ repoId: repositoryId, review: action.move })
          : 'expectedHeadOid' in action
            ? await ipc.delete_repository_file({ repoId: repositoryId, path, ...action })
            : await ipc.delete_untracked_repository_file({ repoId: repositoryId, path, token: action.discardToken });
      } catch (error: unknown) {
        failure = git.formatError(error);
        if (action !== 'create' && 'discardToken' in action) {
          mayHaveChanged = lifecycle.recordDiscardFailure(error);
          const reportedByBackend = typeof error === 'object' && error !== null && 'kind' in error
            && (error.kind === 'discardFailedWithRecovery' || error.kind === 'discardRefreshFailed');
          if (mayHaveChanged && !reportedByBackend) {
            failure += ' The file may have changed. Refresh the repository and review discarded-change recovery before retrying.';
          }
        }
        if (action !== 'create' && 'expectedHeadOid' in action) {
          mayHaveChanged = lifecycle.recordTrackedDeleteFailure(error);
          const reportedByBackend = typeof error === 'object' && error !== null
            && 'kind' in error && error.kind === 'repositoryFileDeletionUncertain';
          if (mayHaveChanged && !reportedByBackend) {
            failure += ' The file or index may have changed. Refresh the repository and inspect both before retrying.';
          }
        }
        if (action !== 'create' && 'move' in action) {
          mayHaveChanged = !(error && typeof error === 'object' && 'kind' in error && error.kind === 'fileMoveRefused');
          if (mayHaveChanged) failure += ' Inspect both paths and the index before retrying.';
        }
        if (mayHaveChanged && ownsRepository()) {
          lifecycle.bump();
          lifecycle.clearInspection();
        }
        throw error;
      }
      if (result.refreshError) refreshError = git.formatError(result.refreshError);
      if (!result.snapshot && !result.refreshError) refreshError = 'The repository returned no refreshed snapshot.';
      if (result.snapshot && (result.snapshot.id !== repositoryId || result.snapshot.path !== repositoryPath)) {
        refreshError = 'The returned snapshot belongs to a different repository.';
      } else if (result.snapshot && ownsRepository()) {
        if (generation === lifecycle.generation()) {
          lifecycle.store(result.snapshot);
        } else {
          try { await lifecycle.refresh(); }
          catch (error: unknown) { refreshError = git.formatError(error); }
        }
      }
      if (refreshError) lifecycle.bump();
      if (ownsRepository()) lifecycle.clearInspection();
      if (action !== 'create' && 'discardToken' in action) lifecycle.recordDiscard();
      report(refreshError ? `${description} completed; refresh needs attention` : `${description} complete`);
    }, repositoryId, null, false);
    if (status !== 'success' && ownsRepository()) {
      try { await lifecycle.refresh(); }
      catch (error: unknown) { refreshError = git.formatError(error); }
    }
    if (ownsRepository()) void git.refreshStatusInBackground(repositoryId, true);
    return { status, error: status === 'success' ? null : failure ?? git.error(), refreshError, mayHaveChanged };
  } finally {
    finishHistoryBarrier();
  }
}
