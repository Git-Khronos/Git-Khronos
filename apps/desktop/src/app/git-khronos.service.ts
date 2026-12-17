import { takeSystemInfo } from './startup-system-info';
import type { IssueBranchReview, PushDestinationReview, StashHunkBatchEntry } from '@git-khronos/contracts';
import { bisectPreviewHistory, sameBisectCandidate } from './bisect-candidate';
import { PREPARED_MERGE_LABEL, repositoryOperationState } from './repository-operation';
import { AsyncStateController } from './async-state';
import { OperationTracker } from './operation-tracker';
import { armStartupStatusTimerProbe, type StartupStatusTimerProbe } from './startup-status-timer-probe';
import type { IncomingLinksController } from './incoming-links-controller';
import type { RepositoryFileActionLifecycle } from './repository-file-actions';
import type { PullStrategy } from './pull-strategy';
import { Injectable, computed, signal, type OnDestroy, type WritableSignal } from '@angular/core';
import { isTauri } from '@tauri-apps/api/core';
import { ipc, type BranchComparison, type RebaseComparison } from '@git-khronos/contracts';
import { invokeCommand, type SnapshotCommand, type StatusCommand, type MutationOptions, type CommandArgs } from '@git-khronos/contracts';
import { open, save } from '@tauri-apps/plugin-dialog';
import type {
  BisectCandidate,
  BisectResult,
  BisectStartReview,
  BranchIntegrationReview,
  CommitAuthorInput,
  CommitComparison,
  CommitDetails,
  CommitFile,
  CommitFileDiff,
  CommitHistoryPage,
  CommitPolicy,
  CommitFixupTarget,
  ConflictDetails,
  DiscardPreview,
  DiscardRecovery,
  FileBlameLine,
  FileHistoryEntry,
  FetchOptions,
  InteractiveRebasePlan,
  InteractiveRebaseTips,
  InteractiveRebaseStep,
  MergeRebasePlan,
  MergeRebaseRequest,
  OperationRecovery,
  PatchRequest,
  ReflogPage,
  ResetMode,
  ResetPreview,
  RepositoryStatus,
  RepositorySnapshot,
  RemoteCheckoutOutcome,
  IncomingRepositoryLinkState,
  OpenedRepositoryLink,
  RepositoryLinkReadPolicy,
  SigningDiagnostic,
  StashOptions,
  StashEntry,
  SystemInfo,
  TagDetails,
  TrackedFileSearch,
  WorkingTreeEntry,
  WorkingTreeFileDiff,
  WorktreeMove,
  WorktreeRepair,
  WorktreeRegistrationReview,
  LfsTrackingRules,
  LfsFileAttributes,
  LfsObjects,
  LfsFetchPreview,
  LfsCheckoutPreview,
  LfsPrunePreview,
  ReferenceRename,
} from '@git-khronos/contracts';
import {
  checkoutHistoryTarget,
  createCheckoutHistoryEntry,
  createHeadHistoryEntry,
  createRenameBranchHistoryEntry,
  headHistoryTarget,
  renameBranchHistoryTarget,
  type OperationHistoryEntry,
} from './operation-history';
import { FAVORITE_REPOSITORIES_KEY, toggleFavoriteRepository } from './repository-favorites';
import { reorderRepositoryTabs } from './repository-tabs';
import { repositoryLocationLabel } from './repository-location';
import { reconcileCommitHistory } from './commit-history';
import {
  predictDiscardPath,
  predictStageAll,
  predictStagePath,
  predictUnstageAll,
  predictUnstagePath,
  preserveUntrackedEntries,
} from './working-tree-status';

const RECENTS_KEY = 'git-khronos.recent-repositories.v1';
const OPEN_TABS_KEY = 'git-khronos.open-repositories.v1';
const ACTIVE_PATH_KEY = 'git-khronos.active-repository.v1';
const REPOSITORY_ALIASES_KEY = 'git-khronos.repository-aliases.v1';
export const WORKSPACES_KEY = 'git-khronos.workspaces.v1';
const ACTIVE_WORKSPACE_KEY = 'git-khronos.active-workspace.v1';
const DEFAULT_WORKSPACE_ID = 'default';
const ARROW_INSPECTION_QUIET_MS = 60;
const REPOSITORY_CHANGE_DEBOUNCE_MS = 450;
const REPOSITORY_CHANGE_MAX_WAIT_MS = 1_500;
const SAFE_DISCARD_FAILURES = new Set([
  'repositoryFileRefused', 'staleWorkingTreeFile', 'staleDiscard', 'emptyDiscard', 'missingRecoveryPatch',
  'discardFileTooLarge',
  'untrackedPartialDiscardUnsupported', 'invalidLineSelection', 'invalidLineAction', 'invalidRecoveryPath',
  'invalidDiffLine', 'partialFinalNewline',
  'discardRecoveryUnavailable', 'discardRecoveryMissing', 'discardRecoveryChanged', 'gitInspectionTimeout',
  'invalidSystemClock', 'gitFailure', 'gitUnavailable', 'internalState', 'operationCancelled',
]);
const KNOWN_RECOVERY_FAILURES = new Set([
  'discardRecoveryRecordFailed', 'discardRecoveryFailedWithRecovery', 'discardRecoveryRefreshFailed',
  'discardRecoveryStateChanged', 'discardToolbarRecoveryUnavailable', 'discardRecoveryMissing',
  'discardRecoveryChanged', 'discardRecoveryUnavailable', 'discardRecoveryCaptureRemoved',
  'invalidRecovery', 'invalidRecoveryPath', 'invalidSystemClock', 'gitFailure', 'gitUnavailable',
  'gitInspectionTimeout', 'internalState', 'operationCancelled',
]);
const SAFE_IGNORE_FAILURES = new Set([
  'invalidWorkingTreePath', 'unknownWorkingTreeFile', 'trackedFileRequiresUntracking',
  'missingFileExtension', 'missingParentDirectory', 'invalidIgnorePattern', 'invalidIgnoreFile',
  'ignoreFileChanged', 'ignoreLockUnavailable', 'unsupportedPlatform', 'unknownRepository', 'internalState',
]);
const REPORTED_IGNORE_FAILURES = new Set([
  'ignoreRuleSyncFailed', 'ignoreRuleVerificationFailed', 'ignoreRuleIneffective',
  'ignoreRuleAddedButUntrackingFailed', 'ignoreRuleRefreshFailed', 'ignoreRulePublicationUncertain',
  'ignoreRuleLockCleanupFailed', 'ignoreLockChanged', 'ignoreLockCleanupFailed',
]);
const FETCH_SCOPE_FAILURES = new Set([
  'fetchUpdatesLocalBranch', 'fetchScopeUnverified', 'legacyFetchRemoteUnverified',
  'fetchAllPolicyUnavailable', 'unsupportedRemoteEncoding',
]);

interface BackgroundFetchFailure {
  readonly message: string;
  readonly requiresFetchAll: boolean;
}

export type ActivityReporter = (message: string, rebaseComparison?: RebaseComparison) => void;
type MutationCompletion = string | { description: string; rebaseComparison: RebaseComparison };

interface WorkingTreeMutationResult {
  succeeded: boolean;
  failureKind: string | null;
  // Recheck after awaiting: later navigation must keep its own inspection.
  inspectionRequest: number;
  // Only present when this mutation's status was applied to its original checkout.
  confirmedStatus?: RepositoryStatus;
}

interface MutationInspection {
  workingTree: number;
  conflict: number;
}

type RepositoryMutationCommand = SnapshotCommand | 'sync_checkout_remote_branch' | 'continue_rebase';

function sameItems<T>(left: readonly T[], right: readonly T[], key: (item: T) => string): boolean {
  return left.length === right.length && left.every((item, index) => key(item) === key(right[index]));
}

function sameBisectResult(left: RepositoryStatus['bisectResult'], right: RepositoryStatus['bisectResult']): boolean {
  if (left === right) return true;
  if (!left || !right || left.term !== right.term) return false;
  if (left.kind === 'found' && right.kind === 'found') return left.oid === right.oid;
  return left.kind === 'ambiguous' && right.kind === 'ambiguous'
    && sameItems(left.possibleOids, right.possibleOids, oid => oid);
}

function sameRepositoryStatus(left: RepositoryStatus, right: RepositoryStatus): boolean {
  const leftOperation = repositoryOperationState(left);
  const rightOperation = repositoryOperationState(right);
  return left.branch === right.branch
    && left.ahead === right.ahead
    && left.behind === right.behind
    && left.staged === right.staged
    && left.unstaged === right.unstaged
    && left.untracked === right.untracked
    && left.conflicted === right.conflicted
    && !!left.filesUnscanned === !!right.filesUnscanned
    && leftOperation.mergeInProgress === rightOperation.mergeInProgress
    && leftOperation.historyOperation === rightOperation.historyOperation
    && leftOperation.historyNoCommit === rightOperation.historyNoCommit
    && leftOperation.rebaseInProgress === rightOperation.rebaseInProgress
    && leftOperation.rebaseEditStopped === rightOperation.rebaseEditStopped
    && leftOperation.rebaseSplit?.preparing === rightOperation.rebaseSplit?.preparing
    && leftOperation.rebaseSplit?.partCount === rightOperation.rebaseSplit?.partCount
    && leftOperation.rebaseSplit?.treeMatches === rightOperation.rebaseSplit?.treeMatches
    && !!leftOperation.mailPatchInProgress === !!rightOperation.mailPatchInProgress
    && leftOperation.bisectInProgress === rightOperation.bisectInProgress
    && sameBisectCandidate(left.bisectCandidate, right.bisectCandidate)
    && sameBisectResult(left.bisectResult, right.bisectResult)
    && left.entryCount === right.entryCount
    && left.entriesTruncated === right.entriesTruncated
    && left.entries.length === right.entries.length
    && left.entries.every((entry, index) => {
      const other = right.entries[index];
      return !!other
        && entry.path === other.path
        && entry.previousPath === other.previousPath
        && entry.indexStatus === other.indexStatus
        && entry.worktreeStatus === other.worktreeStatus
        && entry.conflicted === other.conflicted;
    });
}

function worktreesWithCurrentStatus(
  worktrees: RepositorySnapshot['worktrees'],
  status: RepositoryStatus,
): RepositorySnapshot['worktrees'] {
  const needsUpdate = (worktree: RepositorySnapshot['worktrees'][number]) => worktree.current
    && (worktree.changes !== status.entryCount || worktree.ahead !== status.ahead || worktree.behind !== status.behind);
  if (!worktrees.some(needsUpdate)) return worktrees;
  return worktrees.map((worktree) => needsUpdate(worktree)
    ? { ...worktree, changes: status.entryCount, ahead: status.ahead, behind: status.behind }
    : worktree);
}

function createPreviewConflictStatus(
  status: RepositoryStatus,
  operation: Partial<Pick<RepositoryStatus, 'mergeInProgress' | 'historyOperation'>>,
): RepositoryStatus {
  let conflictInserted = false;
  const entries = status.entries.map((entry) => {
    if (entry.conflicted) {
      conflictInserted = true;
      return entry;
    }
    if (conflictInserted) return entry;
    conflictInserted = true;
    return { ...entry, indexStatus: 'U', worktreeStatus: 'U', conflicted: true };
  });
  const ordinaryEntries = entries.filter((entry) => !entry.conflicted);
  const untracked = ordinaryEntries.filter((entry) => entry.indexStatus === '?').length;
  return {
    ...status,
    ...operation,
    staged: ordinaryEntries.filter((entry) => entry.indexStatus !== ' ' && entry.indexStatus !== '!' && entry.indexStatus !== '?').length,
    unstaged: ordinaryEntries.filter((entry) => entry.indexStatus !== '?' && entry.worktreeStatus !== ' ' && entry.worktreeStatus !== '!').length,
    untracked,
    conflicted: entries.filter((entry) => entry.conflicted).length,
    entries,
  };
}

export interface ActivityLogEntry {
  id: number;
  timestamp: string;
  description: string;
  durationMs: number | null;
  status: 'running' | 'success' | 'error' | 'cancelled';
  repositoryId: string | null;
  detail: string | null;
  operationId: string | null;
  cancelable: boolean;
  rebaseComparison?: RebaseComparison;
}

export interface RepositoryWorkspace {
  id: string;
  name: string;
  repositoryPaths: string[];
  activeRepositoryPath: string | null;
}

type SavedRepositoryRestorePhase = 'opening' | 'failed';
type SavedRepositoryOpenPhase = 'startup-active' | 'workspace-active' | 'deferred-tab';
const EMPTY_RESTORE_PATHS: ReadonlyMap<string, SavedRepositoryRestorePhase> = new Map();

interface RepositoryRestoration {
  workspaceId: string;
  paths: WritableSignal<ReadonlyMap<string, SavedRepositoryRestorePhase>>;
}

interface MutationResult {
  status: 'success' | 'error' | 'cancelled';
  error: string | null;
  failureKind: string | null;
  refreshError?: string | null;
  /** HEAD reported by this command, not by a later reconciliation read. */
  responseHeadOid: string | null;
  /** A successful integration command left a new merge open in its own checkout. */
  preparedMerge: boolean;
}

export type OpenRepositoryResult =
  | { status: 'success'; repositoryId: string; path: string }
  | { status: 'error' | 'cancelled'; error: string | null };

type RepositoryCreationResult =
  | { status: 'opened' }
  | { status: 'saved'; message: string }
  | { status: 'error' | 'cancelled'; error: string | null };

export interface SavedRepositoryReplacement {
  path: string;
  current: () => boolean;
}

interface ReviewedWorktreeOpen {
  readonly scope: string;
  readonly current: () => boolean;
  readonly sourceRegistrationPath: string;
  readonly branch: string;
}

interface ClosedRepository {
  path: string;
  savedIndex: number;
  preview: RepositorySnapshot | null;
}

type StartupStatusPhase = 'timer-scheduled' | 'timer-fired' | 'refresh-begin' | 'ipc-dispatch' | 'ipc-ready' | 'snapshot-published' | 'file-window-start' | 'file-window-ready' | 'file-row-after-render' | 'file-row-next-frame';
type DeferredMetadataPhase = 'loading' | 'failed';

interface StartupStatusTrace {
  repositoryId: string;
  visit: number;
  phases: Set<StartupStatusPhase>;
  scope: string;
  attempted?: boolean;
  earlyGeneration?: number;
}

@Injectable({ providedIn: 'root' })
export class GitKhronosService implements OnDestroy {
  readonly systemInfo = signal<SystemInfo | null>(null);
  readonly browserPreview = computed(() => this.systemInfo()?.appVersion === 'browser preview');
  readonly repositories = signal<RepositorySnapshot[]>([]);
  readonly activeRepositoryId = signal<string | null>(null);
  private readonly contentRevision = signal(0);
  readonly workingTreeContentRevision = this.contentRevision.asReadonly();
  readonly workspaces = signal<RepositoryWorkspace[]>(this.readWorkspaces());
  readonly activeWorkspaceId = signal(this.readActiveWorkspaceId(this.workspaces()));
  readonly activeWorkspace = computed(() => this.workspaces().find(
    (workspace) => workspace.id === this.activeWorkspaceId(),
  ) ?? this.workspaces()[0]);
  readonly repository = computed(
    () => this.repositories().find((repository) => repository.id === this.activeRepositoryId()) ?? null,
  );
  readonly stashSaveUnavailableReason = computed(() => {
    const repository = this.repository();
    if (!repository || repository.bare) return 'Open a working checkout before creating a stash.';
    if (!repository.headOid) return 'Create the first commit before stashing changes.';
    if (repository.status.conflicted) return 'Resolve conflicts before stashing changes.';
    if (!repository.status.entryCount) return 'There are no changes to stash.';
    return null;
  });
  // Set before the first render as well as on explicit initialization, so
  // restoring a saved native checkout does not eagerly instantiate Welcome.
  private readonly startupRestoreWorkspace = signal(this.savedStartupWorkspace());
  readonly restoringStartupRepository = computed(() =>
    this.startupRestoreWorkspace() === this.activeWorkspaceId() && !this.repository());
  private readonly activeReadVisit = signal(0);
  readonly activeRepositoryReadScope = computed(() => JSON.stringify([
    this.activeReadVisit(), this.activeWorkspaceId(), this.activeRepositoryId(), this.repository()?.path ?? null,
  ]));
  readonly activeCheckoutScope = computed(() => JSON.stringify([
    this.activeRepositoryReadScope(), this.repository()?.status.branch ?? null, this.repository()?.headOid ?? null,
  ]));
  private readonly incomingLinksRead = new AsyncStateController<IncomingRepositoryLinkState>({ requests: [], overflowed: false });
  readonly incomingRepositoryLinks = this.incomingLinksRead.value;
  readonly incomingRepositoryLinksPending = signal(false);
  readonly incomingRepositoryLinksReady = signal(false);
  readonly incomingRepositoryLinksLoading = this.incomingLinksRead.loading;
  private readonly incomingLinksSupported = signal(false);
  private readonly incomingLinksListenError = signal('');
  private readonly incomingLinksMutationError = signal('');
  readonly incomingRepositoryLinkDismissalBlocked = computed(() => Boolean(this.incomingLinksMutationError()));
  readonly incomingRepositoryLinksError = computed(() => this.incomingLinksSupported()
    ? [this.incomingLinksRead.error(), this.incomingLinksListenError(), this.incomingLinksMutationError()].filter(Boolean).join(' ') : '');
  private incomingInitializationRequest = 0;
  private incomingControllerRequest = 0;
  private incomingController: IncomingLinksController | null = null;
  private incomingControllerLoad: Promise<IncomingLinksController | null> | null = null;
  private repositoryLinkPolicyRequest = 0;
  readonly repositoryLinkPolicies = signal<Partial<Record<string, RepositoryLinkReadPolicy>>>({});
  readonly recentPaths = signal<string[]>(this.readRecents());
  readonly favoritePaths = signal<string[]>(this.readFavorites());
  readonly unpinnedRecentPaths = computed(() => {
    const favorites = new Set(this.favoritePaths());
    return this.recentPaths().filter((path) => !favorites.has(path));
  });
  readonly repositoryAliases = signal<Record<string, string>>(this.readAliases());
  private readonly closedRepositories = signal<ReadonlyMap<string, readonly ClosedRepository[]>>(new Map());
  private readonly recentlyClosedRepository = computed(() => this.closedRepositories().get(this.activeWorkspaceId())?.[0]);
  readonly recentlyClosedRepositoryPath = computed(() => this.recentlyClosedRepository()?.path ?? null);
  private readonly operations = new OperationTracker();
  private readonly branchMutationPending = signal(false);
  readonly busy = computed(() => this.operations.busy() || this.branchMutationPending());
  readonly backgroundFetchBusy = this.operations.backgroundBusy;
  readonly backgroundFetchRepositoryId = this.operations.backgroundRepositoryId;
  readonly backgroundFetchLastAt = signal<Record<string, number>>({});
  private readonly backgroundFetchFailures = signal<Readonly<Record<string, BackgroundFetchFailure>>>({});
  readonly backgroundFetchErrors = this.backgroundFetchFailures.asReadonly();
  readonly historyLoading = signal(false);
  readonly checkpointVisibilityUpdating = signal(false);
  private historyRequest: { repoId: string } | null = null;
  private readonly changesLoadingRepositories = signal<ReadonlySet<string>>(new Set());
  readonly changesLoading = computed(() => this.changesLoadingRepositories().has(this.activeRepositoryId() ?? ''));
  readonly trackedFileSearch = signal<TrackedFileSearch | null>(null);
  readonly trackedFileSearchBusy = signal(false);
  readonly trackedFileSearchError = signal<string | null>(null);
  readonly reflog = signal<ReflogPage | null>(null);
  readonly reflogBusy = signal(false);
  private readonly signingDiagnosticRequests = signal<ReadonlySet<string>>(new Set());
  readonly signingDiagnosticBusy = computed(() =>
    this.signingDiagnosticRequests().has(this.activeRepositoryReadScope()));
  private readonly signingDiagnostics = signal<Record<string, SigningDiagnostic>>({});
  readonly signingDiagnostic = computed(() => {
    const repositoryId = this.activeRepositoryId();
    return repositoryId ? this.signingDiagnostics()[repositoryId] ?? null : null;
  });
  readonly activity = signal('Ready');
  readonly activityLogs = signal<ActivityLogEntry[]>([]);
  readonly cancellingOperationIds = this.operations.cancellingOperationIds;
  readonly activeActivity = computed(() =>
    [...this.activityLogs()].reverse().find((entry) => entry.status === 'running') ?? null,
  );
  readonly activeOperationCancelling = computed(() => {
    const operationId = this.activeActivity()?.operationId;
    return !!operationId && this.cancellingOperationIds().includes(operationId);
  });
  readonly error = signal<string | null>(null);
  readonly backgroundOperationWarnings = signal<{ operationId: string; message: string }[]>([]);
  readonly commitDetails = signal<CommitDetails | null>(null);
  private readonly commitParent = signal<{ oid: string; scope: string; parent: string } | null>(null);
  readonly commitFileDiff = signal<CommitFileDiff | null>(null);
  readonly selectedCommitFile = signal<string | null>(null);
  readonly inspectedStashReference = signal<string | null>(null);
  readonly commitComparison = signal<(CommitComparison & { inputRevisions?: { base: string; target: string } }) | null>(null);
  readonly choosingComparisonPatchDestination = signal(false);
  readonly comparisonFileDiff = signal<CommitFileDiff | null>(null);
  readonly selectedComparisonFile = signal<string | null>(null);
  readonly detailsBusy = signal(false);
  readonly tagDetails = signal<TagDetails | null>(null);
  readonly tagDetailsBusy = signal(false);
  readonly workingTreeFileDiff = signal<WorkingTreeFileDiff | null>(null);
  readonly selectedWorkingTreeFile = signal<string | null>(null);
  readonly conflictDetails = signal<ConflictDetails | null>(null);
  private conflictRepositoryId: string | null = null;
  private readonly conflictReadScope = signal<string | null>(null);
  private conflictRequest = 0;
  private readonly conflictReviewIsCurrent = signal(false);
  readonly conflictReviewScopeChanged = computed(() => this.conflictReadScope() !== null
    && this.conflictReadScope() !== this.activeRepositoryReadScope());
  readonly conflictReviewCurrent = computed(() => this.conflictReviewIsCurrent() && !this.conflictReviewScopeChanged());
  readonly fileHistory = signal<FileHistoryEntry[] | null>(null);
  readonly fileBlame = signal<FileBlameLine[] | null>(null);
  readonly fileBlameStart = signal(1);
  readonly fileBlameNext = signal<number | null>(null);
  readonly fileBlameError = signal<string | null>(null);
  private fileBlameTarget: { repoId: string; revision: string; path: string } | null = null;
  private fileBlameRequestedLine = 1;
  readonly fileInsightBusy = signal(false);
  private readonly operationHistory = signal<Record<string, OperationHistoryEntry>>({});
  readonly undoLabel = computed(() => {
    const repoId = this.activeRepositoryId();
    const entry = repoId ? this.operationHistory()[repoId] : null;
    return entry && !entry.undone ? `Undo ${entry.label}` : null;
  });
  readonly redoLabel = computed(() => {
    const repoId = this.activeRepositoryId();
    const entry = repoId ? this.operationHistory()[repoId] : null;
    return entry?.undone ? `Redo ${entry.label}` : null;
  });

  private detailsRequest = 0;
  private lastArrowInspection?: { time: number; request: number; scope: string };
  private historyComparisonRequest: number | null = null;
  private readonly workspaceRepositoryCache = new Map<string, RepositorySnapshot[]>();
  private workspaceVisit = 0;
  private startupStatusTrace?: StartupStatusTrace;
  private readonly repositoryRestoration = signal<RepositoryRestoration | null>(null);
  readonly savedRepositoryRestorePaths = computed(() => {
    const restoration = this.repositoryRestoration();
    return restoration?.workspaceId === this.activeWorkspaceId() ? restoration.paths() : EMPTY_RESTORE_PATHS;
  });
  readonly restoringSavedRepository = computed(() => this.restoringStartupRepository()
    || (!this.repository() && [...this.savedRepositoryRestorePaths().values()].includes('opening')));
  readonly startupRepositoryLabel = computed(() => {
    if (!this.restoringSavedRepository()) return null;
    const workspace = this.activeWorkspace();
    if (!workspace) return null;
    const restoration = this.repositoryRestoration();
    const states = restoration?.workspaceId === workspace.id ? restoration.paths() : null;
    const pending = (path: string) => !states || states.get(path) === 'opening';
    const paths = workspace.repositoryPaths;
    const active = workspace.activeRepositoryPath;
    const target = active && paths.includes(active) && pending(active) ? active : paths.find(pending);
    if (!target) return null;
    const label = this.pathLabel(target);
    return paths.length === 1 ? label : repositoryLocationLabel(
      { path: target, label }, paths.map(path => ({ path, label: this.pathLabel(path) })),
    );
  });
  private tagDetailsRequest = 0;
  private readonly previewBisectStarts = new Map<string, { head: string; branch: string | null }>();
  private fileRequest = 0;
  private workingTreeRequest = 0;
  private fileInsightRequest = 0;
  private trackedFileSearchRequest = 0;
  private trackedFileSearchOperation: string | null = null;
  private reflogRequest = 0;
  private nextActivityId = 1;
  private readonly liveRefreshes = new Map<string, number>();
  private readonly repositoryChangeRefreshes = new Map<string, { timer: number | null; deadline: number; capped: boolean }>();
  private readonly statusGenerations = new Map<string, number>();
  private readonly historyGenerations = new Map<string, number>();
  // Full snapshots reset the native cursor, so page reads wait for those operations.
  private readonly historyBarriers = new Set<Promise<void>>();
  // Closing a tab can leave its page pending while another tab starts a page.
  private readonly historyLoadsInFlight = new Map<Promise<void>, string>();
  private readonly pendingWorkingTreeMutations = new Map<string, number>();
  private readonly deferredMetadataStates = signal<ReadonlyMap<string, ReadonlyMap<string, DeferredMetadataPhase>>>(new Map());
  readonly repositoryMetadataState = computed(() => {
    const id = this.activeRepositoryId();
    return (id ? this.deferredMetadataPhase(id) : undefined) ?? 'ready';
  });
  private readonly deferredMetadataTimers = new Map<string, Map<string, number>>();
  private startupStatusTimerProbes?: Map<number, StartupStatusTimerProbe>;

  ngOnDestroy(): void {
    this.cancelRepositoryChangeRefreshes();
  }

  async scaleWindowChrome(percent: number): Promise<void> {
    try {
      await ipc.set_window_chrome_scale({ percent });
    } catch {
      // The native title bar keeps its toolkit size when scaling is unavailable.
    }
  }

  async styleWindowChrome(background: string, foreground: string, border: string, page: string): Promise<void> {
    try {
      await ipc.set_window_chrome_colors({ background, foreground, border, page });
    } catch {
      // The native title bar keeps the toolkit colors when theming is unavailable.
    }
  }

  private preparedSession?: { mounted: () => void; done: Promise<void> };

  // The desktop can establish capability and incoming-link state while
  // Angular loads the workspace. Do not open a repository before its owner
  // mounts, even if all the native prerequisites have already settled.
  prepareSession(): void {
    if (!isTauri() || this.preparedSession || this.incomingInitializationRequest) return;
    let mounted!: () => void;
    const ready = new Promise<void>(resolve => { mounted = resolve; });
    const done = this.initialize(ready);
    void done.catch(() => undefined); // Observed by mountSession after construction.
    this.preparedSession = { mounted, done };
  }

  mountSession(): Promise<void> {
    const prepared = this.preparedSession;
    if (!prepared) return this.initialize();
    this.preparedSession = undefined;
    prepared.mounted();
    return prepared.done;
  }

  async initialize(mounted?: Promise<void>): Promise<void> {
    const initialization = ++this.incomingInitializationRequest;
    this.repositoryRestoration.set(null);
    this.startupRestoreWorkspace.set(this.savedStartupWorkspace());
    try {
      await this.initializeWorkspace(initialization, mounted);
    } finally {
      if (initialization === this.incomingInitializationRequest) this.startupRestoreWorkspace.set(null);
    }
  }

  private savedStartupWorkspace(): string | null {
    const workspace = this.activeWorkspace();
    return isTauri() && !this.repository() && workspace?.repositoryPaths.length ? workspace.id : null;
  }

  private async initializeWorkspace(initialization: number, mounted?: Promise<void>): Promise<void> {
    this.incomingRepositoryLinksReady.set(false);
    // Fetch and evaluate the inert controller module alongside native startup.
    // It must not construct a controller or subscribe until startup succeeds.
    const incomingModule = isTauri() ? import('./incoming-links-controller') : undefined;
    void incomingModule?.catch(() => undefined);
    try {
      const info = await takeSystemInfo();
      if (initialization !== this.incomingInitializationRequest) return;
      this.systemInfo.set(info);
      if (initialization === 1) performance.mark('gk:startup:system-info-ready');
    } catch (error: unknown) {
      if (initialization !== this.incomingInitializationRequest) return;
      if (isTauri()) {
        this.error.set(this.formatError(error));
        this.activity.set('Desktop initialization failed');
        return;
      }
      this.systemInfo.set({
        appVersion: 'browser preview',
        gitVersion: null,
        gitSupported: false,
        minimumGitVersion: '2.39.0',
        windowsSubsystemForLinux: false,
        windowsInteropAvailable: false,
        repositoryFileCreationAvailable: false,
        repositoryFileMoveAvailable: false,
        workingFileEditAvailable: false,
        stashHunkAvailable: false,
        hostedSuggestionLocalAvailable: false,
        experimentalEarlyStatus: false,
      });
      const activeWorkspace = this.activeWorkspace();
      const shouldShowPreview = activeWorkspace?.id === DEFAULT_WORKSPACE_ID
        || Boolean(activeWorkspace?.repositoryPaths.length);
      if (typeof window !== 'undefined'
        && shouldShowPreview
        && !new URLSearchParams(window.location.search).has('welcome-preview')) {
        let preview: RepositorySnapshot;
        try {
          const { createRepositoryPreview } = await import('./repository-preview');
          if (initialization !== this.incomingInitializationRequest
            || this.activeWorkspaceId() !== activeWorkspace?.id || this.repositories().length) return;
          preview = createRepositoryPreview();
        } catch {
          if (initialization === this.incomingInitializationRequest) {
            this.error.set('Browser sample could not load. Reload to retry. Native repository data was not changed.');
          }
          return;
        }
        const previewOptions = new URLSearchParams(window.location.search);
        if (previewOptions.has('lfs-preview')) {
          preview.lfs = {
            enabled: true,
            available: true,
            version: 'git-lfs/3.7.1',
            trackedFiles: 12,
            pointerFiles: 2,
          };
        }
        if (previewOptions.has('sparse-preview')) {
          preview.sparseCheckout = {
            enabled: true,
            coneMode: true,
            sparseIndex: true,
            paths: ['apps/desktop', 'crates/git-core'],
          };
        }
        if (previewOptions.has('signing-preview')) {
          preview.signing = {
            enabled: true,
            format: 'ssh',
            key: '~/.ssh/id_ed25519.pub',
          };
        }
        const hostingPreview = previewOptions.get('hosting-preview');
        if (hostingPreview === 'gitlab') {
          preview.remotes = [{
            name: 'origin',
            fetchUrl: 'git@gitlab.com:example/platform/git-khronos.git',
            pushUrl: 'git@gitlab.com:example/platform/git-khronos.git',
          }];
        } else if (hostingPreview === 'bitbucket') {
          preview.remotes = [{
            name: 'origin',
            fetchUrl: 'git@bitbucket.org:example/git-khronos.git',
            pushUrl: 'git@bitbucket.org:example/git-khronos.git',
          }];
        }
        if (previewOptions.has('clean-preview')) {
          preview.status = {
            ...preview.status,
            staged: 0,
            unstaged: 0,
            untracked: 0,
            entryCount: 0,
            entries: [],
          };
          preview.worktrees = preview.worktrees.map((worktree) => worktree.current
            ? { ...worktree, changes: 0 }
            : worktree);
        }
        if (previewOptions.has('untracked-directory-preview')) {
          preview.status = {
            ...preview.status,
            untracked: preview.status.untracked + 1,
            entryCount: preview.status.entryCount + 1,
            entries: [...preview.status.entries, {
              path: 'generated/',
              indexStatus: '?',
              worktreeStatus: '?',
              conflicted: false,
            }],
          };
        }
        if (previewOptions.has('unmerged-branch-preview')) {
          const unmergedOid = 'd478a94f7c0e2c7708f26c931a17b7a031895b36';
          const baseOid = 'ca5fa80bf46c95b6c8d4296d47f3fd9e1e77d5c2';
          preview.commits.splice(1, 0, {
            oid: unmergedOid,
            parents: [baseOid],
            authorName: 'Nora Singh',
            authorEmail: 'nora@example.test',
            authoredAt: '2026-10-03T09:55:00Z',
            subject: 'Prototype command history',
            description: 'Explore a separate interaction without merging it.',
            decorations: ['experiment/command-history'],
          });
          preview.branches.push({
            fullName: 'refs/heads/experiment/command-history',
            name: 'experiment/command-history',
            oid: unmergedOid,
            current: false,
            remote: false,
            upstream: null,
            upstreamTarget: null,
            tracking: null,
          });
        }
        if (previewOptions.has('merge-preview')) {
          preview.status = createPreviewConflictStatus(preview.status, { mergeInProgress: true });
        }
        const historyPreview = previewOptions.get('history-preview');
        if (historyPreview === 'cherry-pick' || historyPreview === 'revert') {
          preview.status = createPreviewConflictStatus(preview.status, { historyOperation: historyPreview });
        }
        const showWorktreeTabs = previewOptions.has('worktree-tabs');
        const linkedWorktree = preview.worktrees.find((worktree) => !worktree.current);
        const repositories = showWorktreeTabs && linkedWorktree
          ? [preview, {
              ...preview,
              id: `${preview.id}-worktree`,
              name: linkedWorktree.path.split(/[\\/]/).at(-1) ?? preview.name,
              path: linkedWorktree.path,
              status: { ...preview.status, branch: linkedWorktree.branch },
              worktrees: preview.worktrees.map((worktree) => ({
                ...worktree,
                current: worktree.path === linkedWorktree.path,
              })),
            }]
          : [preview];
        this.repositories.set(repositories);
        this.setActiveRepository(preview.id);
        this.activity.set('Repository preview');
      }
      this.incomingRepositoryLinksReady.set(true);
      return;
    }

    const incomingLinks = await this.loadIncomingLinksController(incomingModule);
    if (initialization !== this.incomingInitializationRequest) return;
    await incomingLinks?.connect();
    if (initialization !== this.incomingInitializationRequest) return;
    // The listener is registered before either native read. The inbox and
    // session policies are independent; restoration must wait for both.
    await Promise.all([
      incomingLinks?.refresh({ policies: 'startup' }),
      this.refreshRepositoryLinkPolicies(),
    ]);
    if (initialization !== this.incomingInitializationRequest) return;
    if (initialization === 1) performance.mark('gk:startup:incoming-links-ready');
    if (mounted) await mounted;
    if (initialization !== this.incomingInitializationRequest) return;
    try {
      await this.restoreRepositories(initialization === 1);
    } catch (error: unknown) {
      this.error.set(this.formatError(error));
      this.activity.set('Could not restore saved repositories');
    } finally {
      if (initialization === this.incomingInitializationRequest) this.incomingRepositoryLinksReady.set(true);
    }
  }

  private async loadIncomingLinksController(
    pendingModule?: Promise<typeof import('./incoming-links-controller')>,
  ): Promise<IncomingLinksController | null> {
    if (this.incomingController) return this.incomingController;
    if (this.incomingControllerLoad) return this.incomingControllerLoad;
    const request = ++this.incomingControllerRequest;
    const loading = (pendingModule ?? import('./incoming-links-controller')).then(({ IncomingLinksController }) => {
      if (request !== this.incomingControllerRequest) return null;
      return this.incomingController = new IncomingLinksController({
        read: this.incomingLinksRead, pending: this.incomingRepositoryLinksPending,
        supported: this.incomingLinksSupported, listenError: this.incomingLinksListenError,
        mutationError: this.incomingLinksMutationError,
        refreshPolicies: () => this.refreshRepositoryLinkPolicies(),
      });
    }).catch(() => {
      if (request === this.incomingControllerRequest) {
        this.incomingLinksSupported.set(true); this.incomingRepositoryLinksPending.set(true);
        this.incomingLinksRead.fail(this.incomingLinksRead.begin(false),
          'Incoming link controls could not load. Preserve drafts and retry or restart.');
      }
      return null;
    }).finally(() => { if (request === this.incomingControllerRequest) this.incomingControllerLoad = null; });
    this.incomingControllerLoad = loading;
    return loading;
  }

  async refreshIncomingRepositoryLinks(): Promise<void> { await (await this.loadIncomingLinksController())?.refresh(); }
  async retryIncomingRepositoryLinks(): Promise<void> { await (await this.loadIncomingLinksController())?.retry(); }
  /** False includes an unconfirmed outcome, not proof that the native inbox was unchanged. */
  async acknowledgeIncomingRepositoryLink(id: string): Promise<boolean> { return await (await this.loadIncomingLinksController())?.acknowledge(id) ?? false; }
  async dismissIncomingRepositoryLinkOverflow(): Promise<void> { await (await this.loadIncomingLinksController())?.dismissOverflow(); }

  stopIncomingRepositoryLinks(): void {
    ++this.incomingInitializationRequest; ++this.incomingControllerRequest;
    this.preparedSession?.mounted();
    this.preparedSession = undefined;
    this.incomingController?.stop(); this.incomingController = null;
    this.incomingControllerLoad = null; this.incomingLinksRead.invalidate();
  }

  async refreshRepositoryLinkPolicies(): Promise<void> {
    const request = ++this.repositoryLinkPolicyRequest;
    try {
      const policies = await ipc.repository_link_read_policies();
      if (request === this.repositoryLinkPolicyRequest && policies && typeof policies === 'object') this.repositoryLinkPolicies.set(policies);
    } catch { /* A failed policy query must not resume a paused native session. */ }
  }

  acceptRepositoryLink(opened: OpenedRepositoryLink): void {
    ++this.repositoryLinkPolicyRequest;
    this.repositoryLinkPolicies.update(policies => ({ ...policies,
      [opened.repository.id]: { noLazyReads: true, autoFetchPaused: true },
    }));
    this.acceptOpenedRepository(opened.repository, 'Opened local repository link', message => this.activity.set(message));
  }

  async resumeRepositoryLinkAutoFetch(): Promise<void> {
    const repoId = this.activeRepositoryId();
    if (!repoId) return;
    await this.run('Resuming automatic fetch…', async report => {
      await ipc.resume_repository_link_auto_fetch({ repoId });
      ++this.repositoryLinkPolicyRequest;
      this.repositoryLinkPolicies.update(policies => ({ ...policies,
        [repoId]: { noLazyReads: policies[repoId]?.noLazyReads ?? true, autoFetchPaused: false },
      }));
      report('Automatic fetch schedule resumed');
    }, repoId);
  }

  async chooseDirectory(title: string, current: () => boolean = () => true): Promise<string | null> {
    try {
      const selected = await open({ directory: true, multiple: false, title });
      return current() && typeof selected === 'string' ? selected : null;
    } catch (error: unknown) {
      if (current()) this.error.set(this.formatError(error));
      return null;
    }
  }

  async saveComparisonPatch(): Promise<void> {
    const repoId = this.activeRepositoryId();
    const comparison = this.commitComparison();
    if (!repoId || !comparison || comparison.workingTree || !comparison.files.length
      || this.busy() || this.browserPreview() || this.choosingComparisonPatchDestination()) return;
    const scope = this.activeRepositoryReadScope();
    const current = () => this.activeRepositoryReadScope() === scope && this.commitComparison() === comparison;
    const { baseOid, targetOid } = comparison;
    let destination: string | null;
    this.choosingComparisonPatchDestination.set(true);
    try {
      destination = await save({ title: 'Save committed comparison as patch',
        defaultPath: `comparison-${baseOid.slice(0, 12)}-${targetOid.slice(0, 12)}.patch`,
        filters: [{ name: 'Git patch', extensions: ['patch'] }] });
    } catch (error: unknown) {
      if (current()) this.error.set(this.formatError(error));
      return;
    } finally {
      this.choosingComparisonPatchDestination.set(false);
    }
    if (!destination || !current() || this.busy()) return;
    const outputFile = destination;
    const operationId = crypto.randomUUID();
    await this.run('Exporting committed comparison…', async report => {
      const bytes = await ipc.export_revision_patch({ repoId, baseOid, targetOid, destination: outputFile, operationId });
      report(`Saved comparison patch (${bytes} bytes) to ${outputFile}`);
    }, repoId, operationId, false, false, { announceFailure: current });
  }

  async saveCommitSourceZip(repositoryId: string, oid: string): Promise<void> {
    if (this.busy() || this.browserPreview() || repositoryId !== this.activeRepositoryId()
      || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(oid)) return;
    const scope = this.activeRepositoryReadScope();
    const current = () => this.activeRepositoryReadScope() === scope;
    const short = oid.slice(0, 12);
    const operationId = crypto.randomUUID();
    await this.run('Choosing a source ZIP destination…', async report => {
      if (!current()) return;
      const destination = await save({ title: `Save committed files from ${short} as ZIP`,
        defaultPath: `source-${short}.zip`, filters: [{ name: 'ZIP archive', extensions: ['zip'] }] });
      if (!destination) { report('Source ZIP cancelled; no file written'); return; }
      if (!current()) { report('Repository changed; no source ZIP written'); return; }
      report(`Exporting committed files from ${short}…`);
      const bytes = await ipc.export_commit_source_zip({ repoId: repositoryId, oid, destination, operationId });
      report(`Saved source ZIP for ${short} (${bytes} bytes) to ${destination}`);
    }, repositoryId, operationId, false, false, { announceFailure: current });
  }

  openRepository(path: string, replacement?: SavedRepositoryReplacement, owner?: () => boolean): Promise<OpenRepositoryResult> {
    const scope = this.activeRepositoryReadScope();
    return this.openRepositoryRequest(path, replacement, undefined, undefined,
      owner && (() => owner() && this.activeRepositoryReadScope() === scope));
  }

  openReviewedWorktree(path: string, review: ReviewedWorktreeOpen): Promise<OpenRepositoryResult> {
    return this.openRepositoryRequest(path, undefined, undefined, review);
  }

  private async openRepositoryRequest(
    path: string,
    replacement?: SavedRepositoryReplacement,
    reopening?: ClosedRepository,
    reviewedWorktree?: ReviewedWorktreeOpen,
    owner?: () => boolean,
  ): Promise<OpenRepositoryResult> {
    const workspaceId = this.activeWorkspaceId();
    const visit = this.workspaceVisit;
    const savedPath = replacement?.path ?? path;
    const canReplace = () => !replacement || (replacement.current() && this.workspaceVisit === visit
      && this.activeWorkspace()?.repositoryPaths.includes(savedPath)
      && !this.repositories().some(repository => repository.path === savedPath));
    const canReopen = () => !reopening || (this.workspaceVisit === visit && this.activeWorkspaceId() === workspaceId
      && this.closedRepositories().get(workspaceId)?.includes(reopening));
    const canOpenWorktree = () => !reviewedWorktree || (reviewedWorktree.current()
      && this.activeRepositoryReadScope() === reviewedWorktree.scope);
    const opened: { snapshot?: RepositorySnapshot; failure?: string; retired?: boolean } = {};
    const status = await this.run('Opening repository…', async report => {
      const retired = () => {
        if ((!owner || owner()) && canReplace() && canReopen() && canOpenWorktree()) return false;
        opened.retired = true;
        report(reviewedWorktree ? 'Reviewed checkout was not opened'
          : reopening ? 'Closed tab was not reopened'
          : replacement ? 'Saved path replacement was not applied' : 'Repository was not opened');
        return true;
      };
      if (retired()) return;
      let snapshot: RepositorySnapshot;
      try {
        snapshot = await ipc.open_repository({ path });
        if (retired()) return;
        if (this.activeWorkspaceId() !== workspaceId) throw new Error('The workspace changed before the repository was opened.');
        // Native current flags identify the resolved checkouts. Compare raw Git
        // registration paths to one another, not to OS-canonical paths.
        if (reviewedWorktree && (snapshot.status.branch !== reviewedWorktree.branch
          || !snapshot.worktrees.some(tree => tree.path === path && tree.current && !tree.prunable && tree.branch === reviewedWorktree.branch)
          || !snapshot.worktrees.some(tree => tree.path === reviewedWorktree.sourceRegistrationPath && !tree.current && !tree.prunable))) {
          throw new Error('That checkout no longer matches the branch you reviewed. Select the branch again to see its current checkout.');
        }
        if (replacement && (this.repositories().some(repository => repository.id === snapshot.id || repository.path === snapshot.path)
          || (snapshot.path !== savedPath && this.activeWorkspace()?.repositoryPaths.includes(snapshot.path)))) {
          throw new Error('That repository is already in this workspace. The saved path was not replaced.');
        }
      } catch (error: unknown) {
        if (retired()) return;
        opened.failure = this.formatError(error);
        throw error;
      }
      opened.snapshot = snapshot;
      this.forgetSavedRepositoryRestorePaths([savedPath, snapshot.path]);
      this.storeSnapshot(snapshot, true);
      const savedOrder = reopening ? this.closedTabSavedOrder(reopening, snapshot.path) : undefined;
      this.orderRestoredRepositoryTabs(savedPath, snapshot.path, savedOrder);
      this.setActiveRepository(snapshot.id);
      this.clearInspection();
      const retiredPath = replacement && savedPath !== snapshot.path ? savedPath : undefined;
      this.remember(snapshot.path, retiredPath);
      this.persistOpenTabs({ canonical: { requested: savedPath, resolved: snapshot.path }, savedOrder, preserveSavedOrder: !!savedOrder });
      this.forgetClosedRepository(snapshot.path);
      if (retiredPath || reopening && savedPath !== snapshot.path) this.forgetClosedRepository(savedPath);
      report(`Opened ${snapshot.name}`);
    }, null, null, true, true, { announceFailure: !reviewedWorktree });
    if (opened.retired) return { status: 'cancelled', error: null };
    if (status !== 'success') return { status, error: opened.failure ?? this.error() };
    if (!opened.snapshot) return { status: 'error', error: 'The repository did not return a result.' };
    this.deferMetadataRefresh(opened.snapshot.id);
    return { status: 'success', repositoryId: opened.snapshot.id, path: opened.snapshot.path };
  }

  async cloneRepository(
    remote: string,
    parentPath: string,
    folder: string,
    options: {
      branch?: string;
      depth?: number;
      recurseSubmodules?: boolean;
      sparseDirectories?: string[];
      deferBlobs?: boolean;
      preserveActiveTab?: boolean;
    } = {},
    stillCurrent?: () => boolean,
  ): Promise<RepositoryCreationResult> {
    const operationId = crypto.randomUUID();
    return this.runRepositoryCreation(`Cloning ${folder.trim() || 'repository'}…`, 'Cloned', () => ipc.clone_repository({
      remote: remote.trim(),
      parentPath,
      folder: folder.trim(),
      branch: options.branch?.trim() || null,
      depth: options.depth ?? null,
      recurseSubmodules: options.recurseSubmodules ?? false,
      sparseDirectories: options.sparseDirectories ?? null,
      deferBlobs: options.deferBlobs ?? false,
      operationId,
    }), operationId, stillCurrent, options.preserveActiveTab);
  }

  cloneHostedRepository(contextId: string, token: string, operationId: string, stillCurrent?: () => boolean, preserveActiveTab = false): Promise<RepositoryCreationResult> {
    return this.runRepositoryCreation('Cloning reviewed hosted repository…', 'Cloned',
      () => ipc.execute_hosted_clone({ contextId, token, operationId }), operationId, stillCurrent, preserveActiveTab);
  }

  cloneGitLabRepository(contextId: string, token: string, operationId: string, stillCurrent?: () => boolean, preserveActiveTab = false): Promise<RepositoryCreationResult> {
    return this.runRepositoryCreation('Cloning reviewed GitLab project…', 'Cloned',
      () => ipc.execute_gitlab_clone({ request: { contextId, token, operationId } }), operationId, stillCurrent, preserveActiveTab);
  }

  initializeRepository(
    parentPath: string,
    folder: string,
    initialBranch: string,
    createReadme: boolean,
    stillCurrent?: () => boolean,
  ): Promise<RepositoryCreationResult> {
    return this.runRepositoryCreation('Creating repository…', 'Created', () => ipc.initialize_repository({
      parentPath,
      folder: folder.trim(),
      initialBranch: initialBranch.trim(),
      createReadme,
    }), null, stillCurrent);
  }

  async refresh({ stillCurrent, inlineFailure = false }: {
    stillCurrent?: () => boolean;
    inlineFailure?: boolean;
  } = {}): Promise<{ status: 'success' | 'error' | 'cancelled'; error: string | null }> {
    const repo = this.repository();
    if (!repo) return { status: 'cancelled', error: null };
    const scope = this.activeRepositoryReadScope();
    const generation = this.statusGeneration(repo.id);
    const current = () => scope === this.activeRepositoryReadScope()
      && generation === this.statusGeneration(repo.id) && (stillCurrent?.() ?? true);
    let retired = false;
    let failure: string | null = null;
    const status = await this.run('Refreshing…', async report => {
      const discardIfRetired = () => {
        if (current()) return false;
        retired = true;
        report('Repository refresh no longer applies');
        return true;
      };
      if (discardIfRetired()) return;
      try {
        const snapshot = await ipc.refresh_repository({ repoId: repo.id });
        if (discardIfRetired()) return;
        if (snapshot.id !== repo.id || snapshot.path !== repo.path) {
          throw new Error('The refreshed repository no longer matches the current checkout. Try again.');
        }
        const refreshed = await this.storeRefreshedSnapshot(snapshot, current);
        if (discardIfRetired()) return;
        if (!refreshed) throw new Error('Could not refresh repository status. Try again.');
      } catch (error: unknown) {
        if (discardIfRetired()) return;
        failure = this.formatError(error);
        throw error;
      }
      report('Repository refreshed');
    }, repo.id, null, false, true, { announceFailure: !inlineFailure });
    return retired ? { status: 'cancelled', error: null } : { status, error: failure };
  }

  async refreshWorkspaceOverview(): Promise<Record<string, { at: number | null; error: string | null }>> {
    const results: Record<string, { at: number | null; error: string | null }> = {};
    if (this.busy() || this.browserPreview()) return results;
    const workspaceId = this.activeWorkspaceId();
    const visit = this.workspaceVisit;
    const repositories = [...this.repositories()];
    const currentWorkspace = () => this.workspaceVisit === visit && this.activeWorkspaceId() === workspaceId;
    await this.run('Refreshing workspace overview…', async report => {
      let next = 0;
      const refresh = async () => {
        while (currentWorkspace() && next < repositories.length) {
          const repository = repositories[next++];
          const current = () => currentWorkspace()
            && this.repositories().some(item => item.id === repository.id && item.path === repository.path);
          if (!current()) continue;
          const generation = this.statusGeneration(repository.id);
          const ownsRead = () => current() && generation === this.statusGeneration(repository.id);
          try {
            // Keep metadata and the authoritative file scan ordered within a
            // checkout. Only independent repository jobs can overlap.
            const snapshot = await ipc.refresh_repository({ repoId: repository.id });
            if (!ownsRead()) continue;
            const status = await ipc.refresh_repository_status({ repoId: repository.id });
            if (!ownsRead()) continue;
            if (snapshot.id !== repository.id || snapshot.path !== repository.path || snapshot.status.branch !== status.branch) {
              results[repository.id] = { at: null, error: 'Repository context changed during refresh; retry to read a consistent checkout' };
              continue;
            }
            this.storeSnapshot({ ...snapshot, status });
            this.setDeferredMetadataState(repository.id, undefined);
            results[repository.id] = { at: Date.now(), error: null };
          } catch (error: unknown) {
            if (ownsRead()) results[repository.id] = { at: null, error: this.formatError(error) };
          }
        }
      };
      // Bound contention on disks shared by several checkouts.
      await Promise.all(Array.from({ length: Math.min(repositories.length, 2) }, refresh));
      if (!currentWorkspace()) return;
      const failed = Object.values(results).filter(result => result.error).length;
      report(failed ? `Workspace refreshed with ${failed} unavailable repositories` : 'Workspace overview refreshed');
    });
    return currentWorkspace() ? results : {};
  }

  queueRepositoryChangeRefresh(repositoryId: string): void {
    if (!this.repositories().some(repository => repository.id === repositoryId)) return;
    const previous = this.repositoryChangeRefreshes.get(repositoryId);
    const pending = previous?.timer != null;
    // Once a burst reaches its maximum wait, don't let subsequent events
    // replace that timer, even if the WebView runs it late.
    if (pending && previous.capped) return;
    const now = performance.now();
    const deadline = pending ? previous.deadline : now + REPOSITORY_CHANGE_MAX_WAIT_MS;
    const remaining = deadline - now;
    this.cancelRepositoryChangeRefresh(repositoryId);
    const request = { timer: null as number | null, deadline, capped: remaining <= REPOSITORY_CHANGE_DEBOUNCE_MS };
    this.repositoryChangeRefreshes.set(repositoryId, request);
    const schedule = (delay = REPOSITORY_CHANGE_DEBOUNCE_MS) => {
      if (this.repositoryChangeRefreshes.get(repositoryId) !== request) return;
      request.timer = window.setTimeout(async () => {
        request.timer = null;
        if (this.repositoryChangeRefreshes.get(repositoryId) !== request) return;
        await this.refreshRepositoryInBackground(repositoryId, schedule);
        if (request.timer === null && this.repositoryChangeRefreshes.get(repositoryId) === request) {
          this.repositoryChangeRefreshes.delete(repositoryId);
        }
      }, delay);
    };
    schedule(Math.max(0, Math.min(REPOSITORY_CHANGE_DEBOUNCE_MS, remaining)));
  }

  private cancelRepositoryChangeRefresh(repositoryId: string): void {
    const request = this.repositoryChangeRefreshes.get(repositoryId);
    if (!request) return;
    if (request.timer !== null) window.clearTimeout(request.timer);
    this.repositoryChangeRefreshes.delete(repositoryId);
  }

  private cancelRepositoryChangeRefreshes(): void {
    for (const repoId of this.repositoryChangeRefreshes.keys()) this.cancelRepositoryChangeRefresh(repoId);
  }

  async refreshRepositoryInBackground(repositoryId: string, onDeferred?: () => void): Promise<boolean> {
    const repository = this.repositories().find((candidate) => candidate.id === repositoryId);
    if (!repository || this.browserPreview()) return false;
    if (this.busy()
      || this.backgroundFetchRepositoryId() === repositoryId
      || this.liveRefreshes.has(repositoryId)) {
      onDeferred?.();
      return false;
    }
    const workspaceId = this.activeWorkspaceId();
    const visit = this.workspaceVisit;
    const ownsRepository = () => this.workspaceVisit === visit
      && this.repositories().some(candidate => candidate.id === repositoryId && candidate.path === repository.path);
    this.beginLiveRefresh(repositoryId);
    const finishHistoryBarrier = this.beginHistoryBarrier();
    this.markStartupStatus(repositoryId, 'refresh-begin');
    try {
      if (this.historyLoadsInFlight.size) await Promise.all(this.historyLoadsInFlight.keys());
      if (!ownsRepository()) return false;
      if (this.busy() || this.backgroundFetchRepositoryId() === repositoryId) {
        if (this.deferredMetadataPhase(repositoryId, workspaceId)) this.deferMetadataRefresh(repositoryId, { workspaceId });
        onDeferred?.();
        return false;
      }
      const generation = this.statusGeneration(repositoryId);
      const current = this.repositories().find(candidate => candidate.id === repositoryId);
      let includeInitialFileStatus = Boolean(current?.status.filesUnscanned);
      const early = this.startupStatusTrace;
      const ownedEarlyStatus = () => early?.repositoryId === repositoryId && early.visit === visit
        && early.scope === this.activeCheckoutScope() && early.earlyGeneration === generation;
      let metadataOnly = !!current?.headOid && ownedEarlyStatus();
      const triedMetadataOnly = metadataOnly;
      let snapshot: RepositorySnapshot;
      if (metadataOnly && current?.headOid) {
        try {
          snapshot = await ipc.refresh_repository({
            repoId: repositoryId, startupCheckout: { headOid: current.headOid, branch: current.status.branch },
          });
        } catch {
          if (!ownsRepository() || !ownedEarlyStatus() || generation !== this.statusGeneration(repositoryId)
            || this.busy()) return false;
          metadataOnly = false;
          includeInitialFileStatus = true;
          snapshot = await ipc.refresh_repository({ repoId: repositoryId, includeInitialFileStatus: true });
        }
      } else {
        if (includeInitialFileStatus) this.markStartupStatus(repositoryId, 'ipc-dispatch');
        snapshot = await ipc.refresh_repository(includeInitialFileStatus
          ? { repoId: repositoryId, includeInitialFileStatus } : { repoId: repositoryId });
      }
      if (includeInitialFileStatus && ownsRepository()) this.markStartupStatus(repositoryId, 'ipc-ready');
      if (!ownsRepository() || snapshot.id !== repositoryId || snapshot.path !== repository.path) return false;
      if (triedMetadataOnly && !ownedEarlyStatus()) return false;
      if (generation !== this.statusGeneration(repositoryId)) {
        if (this.deferredMetadataPhase(repositoryId, workspaceId)) this.deferMetadataRefresh(repositoryId, { workspaceId });
        onDeferred?.();
        return true;
      }
      if (metadataOnly) {
        const latest = this.repository();
        if (!ownedEarlyStatus() || !latest || latest.status.filesUnscanned
          || latest.headOid !== snapshot.headOid || latest.status.branch !== snapshot.status.branch
          || !snapshot.status.filesUnscanned || this.pendingWorkingTreeMutations.has(repositoryId)) return false;
        const tracking = [latest.status.ahead ? `ahead ${latest.status.ahead}` : '',
          latest.status.behind ? `behind ${latest.status.behind}` : ''].filter(Boolean).join(', ');
        this.storeSnapshot({ ...snapshot, status: latest.status, branches: tracking ? snapshot.branches.map(branch =>
          branch.current && !branch.remote && !branch.tracking ? { ...branch, tracking: `[${tracking}]` } : branch
        ) : snapshot.branches });
        if (early) early.earlyGeneration = undefined;
        this.setDeferredMetadataState(repositoryId, undefined, workspaceId);
        return true;
      }
      if (includeInitialFileStatus) {
        if (snapshot.status.filesUnscanned || this.pendingWorkingTreeMutations.has(repositoryId)) return false;
        if (triedMetadataOnly && early) early.earlyGeneration = undefined;
        // This native snapshot already includes normal untracked discovery.
        // Publish it atomically with HEAD and history, without another status read.
        this.storeSnapshot(snapshot);
        this.setDeferredMetadataState(repositoryId, undefined, workspaceId);
        this.markStartupStatus(repositoryId, 'snapshot-published');
        return true;
      }
      const refreshed = await this.storeRefreshedSnapshot(snapshot);
      if (ownsRepository() && this.deferredMetadataPhase(repositoryId, workspaceId)
        && generation !== this.statusGeneration(repositoryId)) this.deferMetadataRefresh(repositoryId, { workspaceId });
      return refreshed;
    } catch {
      return false;
    } finally {
      this.endLiveRefresh(repositoryId);
      finishHistoryBarrier();
    }
  }

  async refreshStatusInBackground(
    repositoryId: string | null = this.activeRepositoryId(),
    force = false,
  ): Promise<boolean> {
    return this.refreshStatus(repositoryId, force, true);
  }

  private async refreshStatus(
    repositoryId: string | null,
    force: boolean,
    refreshChangedBranch: boolean,
    current = () => true,
  ): Promise<boolean> {
    const repository = this.repositories().find((candidate) => candidate.id === repositoryId);
    const startup = this.startupStatusTrace;
    const awaitingAnchoredStartup = this.systemInfo()?.experimentalEarlyStatus && repository?.status.filesUnscanned
      && startup?.repositoryId === repository.id && startup.scope === this.activeCheckoutScope()
      && this.deferredMetadataPhase(repository.id) === 'loading';
    if (!repository || !current()
      || this.browserPreview()
      || (!force && (this.busy()
        || awaitingAnchoredStartup
        || this.backgroundFetchRepositoryId() === repository.id
        || this.liveRefreshes.has(repository.id)))) return false;
    const visit = this.workspaceVisit;
    this.beginLiveRefresh(repository.id);
    const generation = this.statusGeneration(repository.id);
    try {
      const status = await ipc.refresh_repository_status({ repoId: repository.id });
      const currentRepository = this.repositories().find((candidate) => candidate.id === repository.id);
      if (!current() || this.workspaceVisit !== visit || !currentRepository || currentRepository.path !== repository.path) return false;
      // Preserve pending predictions and results from newer mutations.
      if (generation !== this.statusGeneration(repository.id)
        || this.pendingWorkingTreeMutations.has(repository.id)) return true;
      if (status.branch !== currentRepository.status.branch) {
        if (!refreshChangedBranch) {
          // A checkout raced the snapshot; retry later instead of recursively refreshing.
          this.deferMetadataRefresh(repository.id);
          return false;
        }
        const finishHistoryBarrier = this.beginHistoryBarrier();
        try {
          if (this.historyLoadsInFlight.size) await Promise.all(this.historyLoadsInFlight.keys());
          if (!current() || this.workspaceVisit !== visit || generation !== this.statusGeneration(repository.id)
            || !this.repositories().some((candidate) => candidate.id === repository.id)) return true;
          const snapshot = await ipc.refresh_repository({ repoId: repository.id });
          // Branch changes need metadata too, but its fast status omits untracked
          // discovery. Reconcile it just like other metadata refreshes.
          if (current() && this.workspaceVisit === visit && generation === this.statusGeneration(repository.id)) {
            return await this.storeRefreshedSnapshot(snapshot, current);
          }
        } finally {
          finishHistoryBarrier();
        }
      } else {
        this.storeStatus(repository.id, status);
        // An external edit can change line counts without changing porcelain.
        // Standalone focus/periodic reads invalidate the recap independently;
        // a follow-up to a full snapshot already has a new status input.
        if (refreshChangedBranch && this.activeRepositoryId() === repository.id
            && (status.staged || status.unstaged || status.untracked)) {
          this.contentRevision.update(revision => revision + 1);
        }
      }
      return true;
    } catch {
      return false;
    } finally {
      this.endLiveRefresh(repository.id);
    }
  }

  async fetchInBackground(repositoryId: string | null = this.activeRepositoryId()): Promise<boolean> {
    const repository = this.repositories().find((candidate) => candidate.id === repositoryId);
    if (!repository || this.incomingRepositoryLinksPending() || this.repositoryLinkPolicies()[repository.id]?.autoFetchPaused || this.browserPreview() || this.busy() || this.backgroundFetchBusy()) return false;
    // A covering manual Fetch can retry a failure; timers must not keep retrying it.
    if (this.backgroundFetchErrors()[repository.id]) return false;
    const request = this.operations.beginBackground(repository.id);
    if (!request) return false;
    const visit = this.workspaceVisit;
    const generation = this.statusGeneration(repository.id);
    const ownsOutcome = () => this.workspaceVisit === visit && generation === this.statusGeneration(repository.id)
      && this.repositories().some(candidate => candidate.id === repository.id && candidate.path === repository.path);
    const finishHistoryBarrier = this.beginHistoryBarrier();
    try {
      if (this.historyLoadsInFlight.size) await Promise.all(this.historyLoadsInFlight.keys());
      if (!ownsOutcome() || this.busy()) return false;
      this.operations.advanceBackground(request, 'fetching');
      const snapshot = await ipc.sync_repository({ repoId: repository.id });
      this.operations.advanceBackground(request, 'reconciling');
      // A successful fetch changed the checkout, not the snapshot of a retired workspace visit.
      if (snapshot?.id === repository.id && snapshot.path === repository.path && ownsOutcome()) {
        await this.storeRefreshedSnapshot(snapshot, ownsOutcome);
      } else if (snapshot && this.workspaceVisit !== visit
        && this.repositories().some(candidate => candidate.id === repository.id && candidate.path === repository.path)) {
        this.deferMetadataRefresh(repository.id);
      }
      if (ownsOutcome()) {
        this.backgroundFetchLastAt.update((timestamps) => ({
          ...timestamps,
          [repository.id]: Date.now(),
        }));
      }
      return true;
    } catch (error: unknown) {
      if (ownsOutcome()) {
        this.backgroundFetchFailures.update(errors => ({
          ...errors,
          [repository.id]: {
            message: this.formatError(error),
            requiresFetchAll: FETCH_SCOPE_FAILURES.has(this.errorKind(error) ?? ''),
          },
        }));
      }
      return false;
    } finally {
      this.operations.completeBackground(request);
      finishHistoryBarrier();
    }
  }

  async openRepositoryInFileManager(repoId = this.activeRepositoryId()): Promise<void> {
    const repository = this.repositories().find((candidate) => candidate.id === repoId);
    if (!repository) return;
    await this.run('Opening repository folder…', async report => {
      await ipc.open_repository_in_file_manager({ repoId: repository.id });
      report('File manager launch requested');
    }, repository.id, null, true, false);
  }

  async openExternalUrl(url: string, successMessage = 'Browser launch requested'): Promise<void> {
    if (!url.startsWith('https://')) {
      this.error.set('Only secure HTTPS links can be opened.');
      return;
    }
    if (this.browserPreview()) {
      window.open(url, '_blank', 'noopener,noreferrer');
      this.activity.set(successMessage);
      return;
    }
    await this.run('Opening link…', async report => {
      await ipc.open_external_url({ url });
      report(successMessage);
    }, this.activeRepositoryId(), null, true, false);
  }

  async toggleFullscreen(): Promise<void> {
    this.error.set(null);
    try {
      await ipc.toggle_fullscreen();
    } catch (error: unknown) {
      this.error.set(this.formatError(error));
    }
  }

  async loadMoreHistory(): Promise<boolean> {
    const requestedRepositoryId = this.activeRepositoryId();
    const visit = this.activeReadVisit();
    if (!requestedRepositoryId || !this.repository()?.historyTruncated || this.historyLoading()) return false;
    // Snapshots reset the native history cursor; never page across that reset.
    while (this.historyBarriers.size) {
      await Promise.all([...this.historyBarriers]);
      if (this.activeRepositoryId() !== requestedRepositoryId || this.activeReadVisit() !== visit || this.historyLoading()) return false;
    }
    const repository = this.repository();
    if (!repository?.historyTruncated || repository.id !== requestedRepositoryId) return false;
    const request = { repoId: repository.id };
    this.historyRequest = request;
    this.historyLoading.set(true);
    this.error.set(null);
    const generation = this.historyGeneration(repository.id);
    let finishLoad!: () => void;
    const finished = new Promise<void>((resolve) => { finishLoad = resolve; });
    this.historyLoadsInFlight.set(finished, repository.id);
    try {
      const page = await ipc.load_more_commits({
        repoId: repository.id,
      });
      if (this.historyRequest !== request) return false;
      const current = this.repositories().find((candidate) => candidate.id === repository.id);
      if (generation !== this.historyGeneration(repository.id)
        || !current || current.showCheckpoints !== repository.showCheckpoints) return false;
      this.repositories.update((repositories) => repositories.map((candidate) => {
        if (candidate.id !== repository.id) return candidate;
        const known = new Set(candidate.commits.map((commit) => commit.oid));
        return {
          ...candidate,
          commits: [...candidate.commits, ...page.commits.filter((commit) => !known.has(commit.oid))],
          historyTruncated: page.historyTruncated,
        };
      }));
      return true;
    } catch (error: unknown) {
      if (this.historyRequest === request && this.activeReadVisit() === visit) this.error.set(this.formatError(error));
      return false;
    } finally {
      if (this.historyRequest === request) {
        this.historyRequest = null;
        this.historyLoading.set(false);
      }
      this.historyLoadsInFlight.delete(finished);
      finishLoad();
    }
  }

  async searchTrackedFiles(query: string, limit = 30): Promise<void> {
    const repository = this.repository();
    const scope = this.activeRepositoryReadScope();
    const normalized = query.trim();
    const request = ++this.trackedFileSearchRequest;
    this.cancelTrackedFileSearchOperation();
    this.trackedFileSearchError.set(null);
    if (!repository || !normalized) {
      this.trackedFileSearch.set(null);
      this.trackedFileSearchBusy.set(false);
      return;
    }
    this.trackedFileSearchBusy.set(true);
    try {
      const preview = this.browserPreview();
      const operationId = preview ? null : crypto.randomUUID();
      this.trackedFileSearchOperation = operationId;
      const result = preview
        ? (() => {
          const paths = [...new Set(repository.status.entries.map((entry) => entry.path))]
            .filter((path) => path.toLocaleLowerCase().includes(normalized.toLocaleLowerCase()))
            .slice(0, limit);
          return { paths, truncated: false };
        })()
        : await ipc.search_tracked_files({
          repoId: repository.id,
          query: normalized,
          limit,
          operationId,
        });
      if (request === this.trackedFileSearchRequest && scope === this.activeRepositoryReadScope()) {
        this.trackedFileSearch.set(result);
      }
    } catch (error: unknown) {
      if (request === this.trackedFileSearchRequest && scope === this.activeRepositoryReadScope()) {
        this.trackedFileSearch.set(null);
        this.trackedFileSearchError.set(this.errorKind(error) === 'trackedFileSearchTimedOut'
          ? 'Git took too long to search tracked files. Change the query to retry.'
          : 'Tracked files could not be searched. Change the query to retry.');
      }
    } finally {
      if (request === this.trackedFileSearchRequest) {
        this.trackedFileSearchOperation = null;
        this.trackedFileSearchBusy.set(false);
      }
    }
  }

  private cancelTrackedFileSearchOperation(): void {
    const operationId = this.trackedFileSearchOperation;
    this.trackedFileSearchOperation = null;
    // Do not wait for cancellation to submit a newer query. Generation and
    // checkout ownership still reject stale results even if the search finished.
    if (operationId) void ipc.cancel_git_operation({ operationId }).catch(() => undefined);
  }

  clearTrackedFileSearch(searchScheduled = false): void {
    this.trackedFileSearchRequest += 1;
    this.cancelTrackedFileSearchOperation();
    this.trackedFileSearch.set(null);
    this.trackedFileSearchBusy.set(searchScheduled);
    this.trackedFileSearchError.set(null);
  }

  async loadReflog(): Promise<string | null> {
    const repository = this.repository();
    if (!repository) return null;
    const request = ++this.reflogRequest;
    this.reflogBusy.set(true);
    const current = () => request === this.reflogRequest && repository.id === this.activeRepositoryId()
      && repository.path === this.repository()?.path;
    try {
      const result: ReflogPage = this.browserPreview()
        ? {
            entries: repository.commits.slice(0, 12).map((commit, index) => ({
              oid: commit.oid,
              selector: `HEAD@{${index}}`,
              subject: `${index === 0 ? 'commit' : index === 1 ? 'merge' : 'commit'}: ${commit.subject}`,
              authorName: commit.authorName,
              authorEmail: commit.authorEmail,
            })),
            truncated: false,
          }
        : await ipc.load_reflog({ repoId: repository.id });
      if (current()) {
        this.reflog.set(result);
      }
      return null;
    } catch (error: unknown) {
      return current() ? this.formatError(error) : null;
    } finally {
      if (request === this.reflogRequest) this.reflogBusy.set(false);
    }
  }

  clearReflog(): void {
    this.reflogRequest += 1;
    this.reflog.set(null);
    this.reflogBusy.set(false);
  }

  async loadMoreChanges(force = false): Promise<void> {
    const repository = this.repository();
    if (!repository || (!force && !repository.status.entriesTruncated) || this.changesLoading()) return;
    const scope = this.activeRepositoryReadScope();
    const generation = this.statusGeneration(repository.id);
    this.changesLoadingRepositories.update(current => new Set(current).add(repository.id));
    this.error.set(null);
    try {
      if (this.browserPreview()) {
        const entries = repository.status.entries.flatMap((entry) =>
          entry.indexStatus === '?' && entry.path.endsWith('/')
            ? [{ ...entry, path: `${entry.path}example.txt` }]
            : [entry]);
        this.storeStatus(repository.id, { ...repository.status, entries, entriesTruncated: false });
        return;
      }
      const status = await ipc.load_more_changes({
        repoId: repository.id,
      });
      if (generation === this.statusGeneration(repository.id)) this.storeStatus(repository.id, status);
    } catch (error: unknown) {
      if (scope === this.activeRepositoryReadScope()) this.error.set(this.formatError(error));
    } finally {
      this.changesLoadingRepositories.update(current => {
        const remaining = new Set(current);
        remaining.delete(repository.id);
        return remaining;
      });
    }
  }

  async stageAll(): Promise<RepositoryStatus | null> {
    if (!this.canChangeWholeIndex()) return null;
    const result = await this.mutateWorkingTree('stage_all', 'Staging all changes…', 'All changes staged', {}, predictStageAll);
    return result.confirmedStatus ?? null;
  }

  async unstageAll(): Promise<void> {
    if (!this.canChangeWholeIndex()) return;
    await this.mutateWorkingTree('unstage_all', 'Unstaging changes…', 'All changes unstaged', {}, predictUnstageAll);
  }

  private canChangeWholeIndex(): boolean {
    if (!this.repository()?.status.conflicted) return true;
    this.error.set('Resolve conflicts before using Stage All or Unstage All. You can still stage or unstage other files individually.');
    return false;
  }

  renameSourceForPath(path: string, staged: boolean): string | null | undefined {
    const entry = this.repository()?.status.entries.find(candidate => candidate.path === path);
    return (staged ? entry?.indexStatus : entry?.worktreeStatus) === 'R'
      ? entry?.previousPath ?? null : undefined;
  }

  async stagePath(path: string, scope?: { repositoryPath?: string; renameSource?: string | null }): Promise<void> {
    if (scope && scope.repositoryPath !== this.repository()?.path) return;
    const currentSource = this.renameSourceForPath(path, false);
    const source = scope ? scope.renameSource : currentSource;
    if (scope && source === undefined && currentSource !== undefined) {
      this.error.set('This path is now part of a rename. Review both paths before staging.');
      return;
    }
    if (source === null) {
      this.error.set('The original path of this rename is unavailable. Refresh or review the paths in Git.');
      return;
    }
    if (source !== undefined) {
      await this.mutateWorkingTree('stage_worktree_rename', `Staging rename to ${path}…`, 'Rename staged',
        { source, destination: path });
      return;
    }
    await this.mutateWorkingTree('stage_path', `Staging ${path}…`, 'File staged', { path },
      (status) => predictStagePath(status, path));
  }

  async unstagePath(path: string, scope?: { repositoryPath?: string; renameSource?: string | null }): Promise<void> {
    if (scope && scope.repositoryPath !== this.repository()?.path) return;
    const currentSource = this.renameSourceForPath(path, true);
    const source = scope ? scope.renameSource : currentSource;
    if (scope && source === undefined && currentSource !== undefined) {
      this.error.set('This path is now part of a rename. Review both paths before unstaging.');
      return;
    }
    if (source === null) {
      this.error.set('The original path of this rename is unavailable. Refresh or review the paths in Git.');
      return;
    }
    if (source !== undefined) {
      await this.mutateWorkingTree('unstage_index_rename', `Unstaging rename to ${path}…`, 'Rename unstaged',
        { source, destination: path });
      return;
    }
    await this.mutateWorkingTree('unstage_path', `Unstaging ${path}…`, 'File unstaged', { path },
      (status) => predictUnstagePath(status, path));
  }

  async discardPath(path: string, untracked: boolean): Promise<void> {
    const repositoryId = this.activeRepositoryId();
    const previous = repositoryId ? this.operationHistory()[repositoryId] : undefined;
    const result = await this.mutateWorkingTree('discard_path', `Discarding changes in ${path}…`, 'Changes discarded', {
      path,
      untracked,
    }, (status) => predictDiscardPath(status, path), 'discard');
    if (repositoryId && result.succeeded) {
      this.recordDiscard(repositoryId, untracked ? 'Discard Untracked File' : 'Discard Changes');
    } else if (repositoryId && this.discardMayHaveChanged(result.failureKind)) {
      this.clearHistoryEntry(repositoryId, previous);
    }
  }

  repositoryFileActionLifecycle(repositoryId: string): RepositoryFileActionLifecycle {
    const inspection = { workingTree: this.workingTreeRequest, conflict: this.conflictRequest };
    const previous = this.operationHistory()[repositoryId];
    return {
      begin: () => this.beginHistoryBarrier(),
      bump: () => this.bumpStatusGeneration(repositoryId),
      generation: () => this.statusGeneration(repositoryId),
      store: snapshot => this.storeMutationSnapshot(snapshot),
      refresh: () => this.refreshMutationSnapshot(repositoryId, inspection),
      clearInspection: () => this.clearMutationInspection(repositoryId, inspection),
      recordDiscard: () => this.recordDiscard(repositoryId, 'Discard Untracked File'),
      recordDiscardFailure: error => {
        const uncertain = this.discardMayHaveChanged(this.errorKind(error));
        if (uncertain) this.clearHistoryEntry(repositoryId, previous);
        return uncertain;
      },
      recordTrackedDeleteFailure: error => {
        const kind = this.errorKind(error);
        const uncertain = kind !== 'repositoryFileRefused' && kind !== 'gitFailure' && kind !== 'gitUnavailable';
        if (uncertain) this.clearHistoryEntry(repositoryId, previous);
        return uncertain;
      },
    };
  }

    async previewDiscard(paths: string[] | null): Promise<DiscardPreview | null> {
      const repository = this.repository();
      if (!repository) return null;
      let preview: DiscardPreview | null = null;
      await this.run('Preparing discard preview…', async () => {
        if (this.browserPreview()) {
          const entries = repository.status.entries.filter(entry =>
            (!paths || paths.includes(entry.path))
            && (entry.conflicted || entry.indexStatus === '?' || entry.worktreeStatus.trim()));
          // Sample data has no filesystem types. Model ordinary tracked edits
          // and deletions in subdirectories, including untracked regular files.
          const supported = (entry: WorkingTreeEntry) => !entry.path.includes('/')
            || entry.indexStatus === '?' || ['M', 'D'].includes(entry.worktreeStatus);
          const eligible = entries.filter(entry => !entry.conflicted && supported(entry));
          preview = {
            token: 'preview',
            deletableUntrackedFile: paths?.length === 1 && eligible.length === 1 && eligible[0].indexStatus === '?'
              ? eligible[0].path : null,
            paths: eligible.map(entry => entry.path),
            skippedPaths: entries.filter(entry => entry.conflicted).map(entry => entry.path),
            blockedPaths: entries.filter(entry => !entry.conflicted && !supported(entry)).map(entry => entry.path),
            oversizedPaths: [],
            untracked: eligible.filter(entry => entry.indexStatus === '?').length,
          };
        } else {
          preview = await ipc.preview_discard({ repoId: repository.id, paths });
        }
      }, repository.id, null, false, false);
      return preview;
    }

    releaseDiscardPreview(repositoryId: string | undefined, token: string | undefined): void {
      if (repositoryId && token && !this.browserPreview()) {
        // Cleanup must not take the busy lock or surface errors over a newer review.
        void ipc.release_discard_preview({ repoId: repositoryId, token }).catch(() => {});
      }
    }

    async discardPrepared(preview: DiscardPreview, repositoryId: string,
      historyLabel = 'Discard Unstaged Changes'): Promise<boolean> {
      if (!this.requireRecoveryRepository(repositoryId)) {
        this.releaseDiscardPreview(repositoryId, preview.token);
        return false;
      }
      const previous = this.operationHistory()[repositoryId];
      const result = await this.changeWorkingTree('Discarding captured unstaged changes…',
        'Unstaged changes discarded; recovery saved', async repoId => {
          const { id, status } = this.browserPreview()
            ? { id: 'preview', status: preview.paths.reduce((current, path) => predictDiscardPath(current, path), this.repository()!.status) }
            : await ipc.discard_changes({ repoId, token: preview.token });
          this.recordDiscard(repoId, historyLabel, id);
          return status;
        }, undefined, 'discard');
      if (!result.succeeded) {
        this.releaseDiscardPreview(repositoryId, preview.token);
        if (this.discardMayHaveChanged(result.failureKind)) this.clearHistoryEntry(repositoryId, previous);
      }
      return result.succeeded;
    }

    async loadDiscardRecoveries(repositoryId: string): Promise<DiscardRecovery[] | null> {
      if (!this.requireRecoveryRepository(repositoryId)) return null;
      let recoveries: DiscardRecovery[] | null = null;
      const result = await this.run('Loading discarded-change recovery…', async () => {
        recoveries = this.browserPreview() ? []
          : await ipc.load_discard_recoveries({ repoId: repositoryId });
      }, repositoryId, null, false, false);
      return result === 'success' ? recoveries : null;
    }

    async applySavedDiscard(id: string, reverse = false, expectedSha256: string | null = null): Promise<boolean> {
      const repository = this.repository();
      if (!repository) return false;
      const entry = this.operationHistory()[repository.id];
      const result = await this.changeWorkingTree(
        reverse ? 'Discarding recovered changes…' : 'Recovering discarded changes…',
        reverse ? 'Recovered changes discarded again' : 'Discarded changes recovered',
        async repoId => {
          try {
            const applied = await ipc.apply_saved_discard({ repoId, id, reverse, expectedSha256 });
            if (this.matchesDiscardHistory(entry, id, applied.affectedToolbar)) {
              this.setHistoryUndone(repoId, entry, !reverse);
            }
            return applied.status;
          } catch (error: unknown) {
            const kind = this.errorKind(error);
            if (this.recoveryMayInvalidateHistory(kind)
              && this.matchesDiscardHistory(entry, id, this.errorAffectedToolbar(error) || this.recoveryOutcomeUnknown(kind))) {
              this.clearHistoryEntry(repoId, entry);
            }
            throw error;
          }
        },
        undefined, 'recovery',
      );
      return result.succeeded;
    }

    async forgetSavedDiscard(id: string, expectedSha256: string | null = null): Promise<void> {
      const repository = this.repository();
      if (!repository) return;
      const entry = this.operationHistory()[repository.id];
      await this.run('Removing saved recovery…', async report => {
        try {
          const affectedToolbar = await ipc.forget_saved_discard({ repoId: repository.id, id, expectedSha256 });
          if (this.matchesDiscardHistory(entry, id, affectedToolbar)) this.clearHistoryEntry(repository.id, entry);
        } catch (error: unknown) {
          const kind = this.errorKind(error);
          if ((kind === 'discardRecoveryCaptureRemoved' || kind === 'discardRecoveryMissing'
            || kind === 'discardRecoveryChanged' || this.recoveryOutcomeUnknown(kind))
            && this.matchesDiscardHistory(entry, id, this.errorAffectedToolbar(error) || this.recoveryOutcomeUnknown(kind))) {
            this.clearHistoryEntry(repository.id, entry);
          }
          throw this.uncertainRecoveryFailure(error, true);
        }
        report('Saved recovery removed');
      }, repository.id);
    }

  async ignorePath(
    path: string,
    patternKind: 'file' | 'extension' | 'directory',
    stopTracking: boolean,
  ): Promise<void> {
    await this.mutate(
      'ignore_path',
      stopTracking ? `Ignoring and untracking ${path}…` : `Ignoring ${path}…`,
      stopTracking ? 'File ignored and no longer tracked' : 'Ignore rule added',
      { path, patternKind, stopTracking },
    );
  }

  async applyWorkingTreeHunk(
    path: string,
    staged: boolean,
    hunkIndex: number,
    action: 'stage' | 'unstage' | 'discard',
    expectedPatch?: string,
  ): Promise<boolean> {
    return this.applyWorkingTreeSelection('apply_working_tree_hunk', 'Hunk', {
      path,
      staged,
      hunkIndex,
      action,
      ...(expectedPatch !== undefined ? { expectedPatch } : {}),
    });
  }

  async applyWorkingTreeLines(
    path: string,
    staged: boolean,
    hunkIndex: number,
    lineIndices: number[],
    action: 'stage' | 'unstage' | 'discard',
    expectedPatch?: string,
  ): Promise<boolean> {
    return this.applyWorkingTreeSelection('apply_working_tree_lines', 'Selected lines', {
      path,
      staged,
      hunkIndex,
      lineIndices,
      action,
      ...(expectedPatch !== undefined ? { expectedPatch } : {}),
    });
  }

  private async applyWorkingTreeSelection<K extends 'apply_working_tree_hunk' | 'apply_working_tree_lines'>(
    command: K,
    subject: 'Hunk' | 'Selected lines',
    extra: Omit<CommandArgs<K>, 'repoId'> & { action: 'stage' | 'unstage' | 'discard' },
  ): Promise<boolean> {
    const repositoryId = this.activeRepositoryId();
    const previous = repositoryId ? this.operationHistory()[repositoryId] : undefined;
    const labels = { stage: ['Staging', 'staged'], unstage: ['Unstaging', 'unstaged'], discard: ['Discarding', 'discarded'] };
    const [pending, done] = labels[extra.action];
    const result = await this.mutateWorkingTree(
      command, `${pending} ${subject.toLowerCase()}…`, `${subject} ${done}`, extra, undefined,
      extra.action === 'discard' ? 'discard' : null,
    );
    if (!result.succeeded) {
      if (extra.action === 'discard' && repositoryId && this.discardMayHaveChanged(result.failureKind)) {
        this.clearHistoryEntry(repositoryId, previous);
      }
      return false;
    }
    if (extra.action === 'discard' && repositoryId) this.recordDiscard(repositoryId, subject === 'Hunk' ? 'Discard Hunk' : 'Discard Selected Lines');
    await this.refreshWorkingTreeSelection(repositoryId, extra.path, extra.staged, result.inspectionRequest);
    return true;
  }

  private async refreshWorkingTreeSelection(
    repoId: string | null,
    path: string,
    staged: boolean,
    inspectionRequest: number,
  ): Promise<void> {
    if (repoId !== this.activeRepositoryId() || inspectionRequest !== this.workingTreeRequest) return;
    const entry = this.repository()?.status.entries.find((candidate) => candidate.path === path);
    const stillVisible = staged
      ? entry && entry.indexStatus !== ' ' && entry.indexStatus !== '?'
      : entry && (entry.worktreeStatus !== ' ' || entry.indexStatus === '?');
    if (stillVisible) await this.inspectWorkingTreeFile(path, staged);
  }

  async commit(
    message: string,
    options: { amend?: boolean; skipHooks?: boolean; sign?: boolean; fixupTarget?: CommitFixupTarget } & Partial<CommitPolicy> = {},
  ): Promise<{ headOid: string | null } | null> {
    if (!message.trim() && !options.fixupTarget) return null;
    const repository = this.repository();
    const beforeOid = repository?.headOid;
    const fixup = !!options.fixupTarget;
    const outcome = await this.mutateWithResult('commit_changes', fixup ? 'Creating fixup commit…' : options.amend ? 'Amending commit…' : 'Creating commit…', fixup ? 'Fixup commit created' : options.amend ? 'Commit amended' : 'Commit created', {
      message: message.trim(),
      amend: options.amend ?? false,
      skipHooks: options.skipHooks ?? false,
      sign: options.sign ?? false,
      fixupTarget: options.fixupTarget ?? null,
      policy: { signOff: options.signOff ?? false, allowEmpty: options.allowEmpty ?? false,
        author: options.author ?? null, committer: options.committer ?? null },
    });
    if (outcome?.status !== 'success') return null;
    this.recordHeadChange(repository?.id, beforeOid, fixup ? 'Fixup Commit' : options.amend ? 'Amend Commit' : 'Commit', outcome.responseHeadOid);
    return { headOid: outcome.responseHeadOid };
  }

  async updateHeadMessage(expectedOid: string, message: string): Promise<boolean> {
    if (!message.trim()) return false;
    const repository = this.repository();
    if (!repository || repository.headOid !== expectedOid) return false;
    const outcome = await this.mutate(
      'update_head_message',
      'Updating commit message…',
      'Commit message updated',
      { checkout: { headOid: expectedOid, branch: repository.status.branch }, message: message.trim(), skipHooks: false },
    );
    if (outcome !== 'success') return false;
    const afterOid = this.repositories().find(candidate => candidate.id === repository.id)?.headOid;
    this.recordHeadChange(repository.id, expectedOid, 'Edit Commit Message');
    return !!afterOid;
  }

  /** Changes the message and author of HEAD or one of its ancestors; later commits keep their content. */
  async editCommit(targetOid: string, message: string, author: CommitAuthorInput): Promise<boolean> {
    if (!message.trim() || !author.name.trim() || !author.email.trim()) return false;
    const repository = this.repository();
    const expectedHead = repository?.headOid;
    if (!repository || !expectedHead) return false;
    const outcome = await this.mutate(
      'edit_commit',
      'Editing commit…',
      'Commit updated',
      { checkout: { headOid: expectedHead, branch: repository.status.branch }, targetOid, message: message.trim(), author: { name: author.name.trim(), email: author.email.trim() }, skipHooks: false },
    );
    if (outcome !== 'success') return false;
    this.recordHeadChange(repository.id, expectedHead, 'Edit Commit');
    return true;
  }

  undo(): Promise<void> {
    return this.replayHistory(true);
  }

  redo(): Promise<void> {
    return this.replayHistory(false);
  }

  private async replayHistory(undone: boolean): Promise<void> {
    if (this.busy()) return;
    const repo = this.repository();
    const entry = repo ? this.operationHistory()[repo.id] : null;
    if (!repo || !entry || entry.undone === undone) return;
    const direction = undone ? 'undo' : 'redo';
    let succeeded: boolean;
    if (entry.kind === 'discard') {
      if (entry.recoveryId) {
        succeeded = await this.applySavedDiscard(entry.recoveryId, !undone);
      } else {
        const result = await this.mutateWithResult(undone ? 'undo_discard' : 'redo_discard',
          `${undone ? 'Undoing' : 'Redoing'} ${entry.label.toLocaleLowerCase()}…`,
          undone ? 'Discarded changes restored' : 'Changes discarded again');
        succeeded = result?.status === 'success';
        if (result?.status === 'error' && this.recoveryMayInvalidateHistory(result.failureKind)) {
          this.clearHistoryEntry(repo.id, entry);
        }
      }
    } else if (entry.kind === 'checkout') {
      const branch = checkoutHistoryTarget(entry, direction)!;
      succeeded = await this.runBranchMutation(() => this.mutate('checkout_branch', `Returning to ${branch}…`, `Checked out ${branch}`, {
        name: branch,
      })) === 'success';
    } else if (entry.kind === 'rename-branch') {
      const rename = renameBranchHistoryTarget(entry, direction)!;
      succeeded = await this.mutate(
        'rename_branch',
        undone ? `Restoring branch name ${rename.newName}…` : `Renaming branch to ${rename.newName} again…`,
        `Renamed ${rename.oldName} to ${rename.newName}`,
        rename,
      ) === 'success';
    } else {
      const targetOid = headHistoryTarget(entry, direction)!;
      succeeded = await this.mutate(
        'move_head',
        `${undone ? 'Undoing' : 'Redoing'} ${entry.label.toLocaleLowerCase()}…`,
        `${entry.label} ${undone ? 'undone' : 'redone'}`,
        { expectedOid: undone ? entry.afterOid : entry.beforeOid, targetOid },
      ) === 'success';
    }
    if (succeeded) this.setHistoryUndone(repo.id, entry, undone);
  }

  async checkout(name: string, review?: BranchIntegrationReview): Promise<MutationResult | null> {
    return this.runBranchMutation(async () => {
      const repository = this.repository();
      const beforeBranch = repository?.status.branch;
      const result = await this.mutateWithResult('checkout_branch', `Checking out ${name}…`, `Checked out ${name}`, { name, ...(review ? { review } : {}) });
      if (result?.status === 'success') this.recordCheckout(repository?.id, beforeBranch);
      return result;
    });
  }

  inspectPreviousLocalBranch(repoId: string): Promise<string | null> {
    return ipc.inspect_previous_local_branch({ repoId });
  }

  async checkoutRemote(name: string): Promise<MutationResult | null> {
    return this.runBranchMutation(async () => {
      const repository = this.repository();
      const beforeBranch = repository?.status.branch;
      const result = await this.mutateWithResult(
        'sync_checkout_remote_branch',
        `Fetching and checking out ${name}…`,
        (_snapshot, outcome) => {
          switch (outcome) {
            case 'created': return `Created and checked out a tracking branch for ${name}`;
            case 'updated': return `Checked out and fast-forwarded the local branch for ${name}`;
            case 'upToDate': return `Checked out the local branch for ${name}; already up to date`;
            case 'ahead': return `Checked out the local branch for ${name}; local commits are ahead`;
            case 'diverged': return `Checked out the local branch for ${name}; histories diverged. Review and choose merge or rebase.`;
            default: throw new Error('Remote checkout returned no outcome. Refresh the repository before retrying.');
          }
        },
        { name },
      );
      if (result?.status === 'success' || (
        result?.status === 'error' && !result.refreshError
        && ['remoteCheckoutUpdateFailed', 'remoteCheckoutInterrupted', 'remoteCheckoutRefreshFailed'].includes(result.failureKind ?? '')
      )) this.recordCheckout(repository?.id, beforeBranch);
      return result;
    });
  }

  async createBranch(name: string): Promise<MutationResult | null> {
    if (!name.trim()) return null;
    return this.runBranchMutation(() => this.mutateWithResult('create_branch', `Creating ${name}…`, `Created ${name}`, { name: name.trim() }));
  }

  async createBranchAt(name: string, oid: string, repositoryId?: string): Promise<MutationResult | null> {
    if (repositoryId && !this.requireRecoveryRepository(repositoryId)) return null;
    if (!name.trim()) return null;
    return this.runBranchMutation(() => this.mutateWithResult('create_branch_at', `Creating ${name}…`, `Created ${name}`, { name: name.trim(), oid }));
  }

  /** Creates a branch at a commit without checking it out. */
  async createBranchReference(name: string, oid: string, repositoryId?: string, review?: IssueBranchReview): Promise<MutationResult | null> {
    if (repositoryId && !this.requireRecoveryRepository(repositoryId)) return null;
    if (!name.trim()) return null;
    return this.runBranchMutation(() => this.mutateWithResult('create_branch_reference', `Creating ${name}…`, `Created ${name}`, { name: name.trim(), oid, ...(review ? { review } : {}) }));
  }

  async createWorktree(
    parentPath: string,
    folder: string,
    branch: string,
    base: string,
  ): Promise<boolean> {
    await this.mutate(
      'create_worktree',
      `Creating worktree for ${branch}…`,
      `Created worktree for ${branch}`,
      { parentPath, folder, branch, base },
    );
    return !this.error();
  }

  async createWorktreeForBranch(
    parentPath: string,
    folder: string,
    branch: string,
  ): Promise<boolean> {
    await this.mutate(
      'create_worktree_for_branch',
      `Creating worktree for ${branch}…`,
      `Created worktree for ${branch}`,
      { parentPath, folder, branch },
    );
    return !this.error();
  }

  async setWorktreeLocked(path: string, locked: boolean, reason: string | null = null): Promise<boolean> {
    await this.mutate(
      'set_worktree_locked',
      locked ? 'Locking worktree…' : 'Unlocking worktree…',
      locked ? 'Worktree locked' : 'Worktree unlocked',
      { path, locked, reason },
    );
    return !this.error();
  }

  async removeWorktree(path: string, deleteBranch: boolean, force: boolean): Promise<void> {
    await this.mutate(
      'remove_worktree',
      deleteBranch ? 'Removing worktree and branch…' : 'Removing worktree…',
      deleteBranch ? 'Worktree and branch removed' : 'Worktree removed',
      { path, deleteBranch, force },
    );
  }

  async moveWorktree(request: WorktreeMove, repositoryId: string): Promise<boolean> {
    if (!this.requireRecoveryRepository(repositoryId)) return false;
    return await this.mutate('move_worktree', 'Moving linked worktree…',
      'Linked worktree moved; branch and files preserved', { request }) === 'success';
  }

  async repairWorktree(request: WorktreeRepair, repositoryId: string): Promise<boolean> {
    if (!this.requireRecoveryRepository(repositoryId)) return false;
    return await this.mutate('repair_worktree', 'Repairing moved worktree links…',
      'Worktree registration repaired; files and branch unchanged', { request }) === 'success';
  }

  private async readRepository<T>(repositoryId: string, pending: string, read: () => Promise<T>): Promise<T | null> {
    if (!this.requireRecoveryRepository(repositoryId)) return null;
    let value: T | null = null;
    const result = await this.run(pending, async () => {
      value = await read();
    }, repositoryId);
    return result === 'success' ? value : null;
  }

  reviewWorktreeRegistrations(repositoryId: string): Promise<WorktreeRegistrationReview | null> {
    return this.readRepository(repositoryId, 'Reviewing worktree registrations…',
      () => ipc.worktree_registration_review({ repoId: repositoryId }));
  }

  loadLfsTrackingRules(repositoryId: string): Promise<LfsTrackingRules | null> {
    return this.readRepository(repositoryId, 'Loading LFS tracking patterns…',
      () => ipc.lfs_tracking_rules({ repoId: repositoryId }));
  }

  inspectLfsAttributes(file: string, repositoryId: string): Promise<LfsFileAttributes | null> {
    return this.readRepository(repositoryId, 'Inspecting effective file attributes…',
      () => ipc.lfs_file_attributes({ repoId: repositoryId, file }));
  }

  inspectLfsObjects(repositoryId: string): Promise<LfsObjects | null> {
    return this.readRepository(repositoryId, 'Inspecting local LFS objects…',
      () => ipc.lfs_objects({ repoId: repositoryId }));
  }

  previewLfsFetch(file: LfsObjects['files'][number], remote: string, repositoryId: string): Promise<LfsFetchPreview | null> {
    return this.readRepository(repositoryId, 'Reviewing selective LFS fetch…',
      () => ipc.lfs_fetch_preview({
        repoId: repositoryId, file: file.name, remote, expectedOid: file.oid, expectedSize: file.size,
      }));
  }

  async fetchLfsObject(preview: LfsFetchPreview, repositoryId: string): Promise<'success' | 'error' | 'cancelled' | undefined> {
    if (!this.requireRecoveryRepository(repositoryId)) return 'error';
    return this.mutate('lfs_fetch_object', `Fetching LFS object for ${preview.file}…`,
      'Reviewed LFS object fetched into local storage; working files were not hydrated', { preview });
  }

  previewLfsCheckout(file: LfsObjects['files'][number], repositoryId: string): Promise<LfsCheckoutPreview | null> {
    return this.readRepository(repositoryId, 'Reviewing local LFS hydration…',
      () => ipc.lfs_checkout_preview({
        repoId: repositoryId, file: file.name, expectedOid: file.oid, expectedSize: file.size,
      }));
  }

  async checkoutLfsObject(preview: LfsCheckoutPreview, repositoryId: string): Promise<'success' | 'error' | 'cancelled' | undefined> {
    if (!this.requireRecoveryRepository(repositoryId)) return 'error';
    return this.mutate('lfs_checkout_object', `Verifying and hydrating ${preview.file}…`,
      'Working pointer replaced with SHA-256-verified local contents; index and references unchanged', { preview });
  }

  previewLfsPrune(repositoryId: string): Promise<LfsPrunePreview | null> {
    return this.readRepository(repositoryId, 'Reviewing unreferenced LFS objects…',
      () => ipc.lfs_prune_preview({ repoId: repositoryId }));
  }

  async pruneLfsObjects(preview: LfsPrunePreview, repositoryId: string): Promise<'success' | 'error' | 'cancelled' | undefined> {
    if (!this.requireRecoveryRepository(repositoryId)) return 'error';
    const count = preview.objects.length;
    return this.mutate('lfs_prune_objects', `Removing ${count} unreferenced LFS ${count === 1 ? 'object' : 'objects'}…`,
      'Reviewed unreferenced LFS objects removed; Git history and working files unchanged', { preview });
  }

  async untrackLfsPattern(pattern: string, expectedState: string, repositoryId: string): Promise<boolean> {
    if (!this.requireRecoveryRepository(repositoryId)) return false;
    return await this.mutate('lfs_untrack_pattern', `Removing LFS rule ${pattern}…`,
      'LFS rule removed; review and commit .gitattributes. Existing history and file contents unchanged',
      { pattern, expectedState }) === 'success';
  }

  async addSubmodule(url: string, path: string): Promise<boolean> {
    await this.mutate(
      'add_submodule',
      `Adding submodule at ${path}…`,
      `Added submodule at ${path}`,
      { url: url.trim(), path: path.trim() },
    );
    return !this.error();
  }

  async initializeSubmodule(path: string): Promise<boolean> {
    return await this.mutate(
      'initialize_submodule',
      `Initializing ${path}…`,
      `Initialized ${path}`,
      { path },
    ) === 'success';
  }

  async initializeAllSubmodules(): Promise<boolean> {
    return await this.mutate(
      'initialize_all_submodules',
      'Initializing missing submodules…',
      'Initialized all missing submodules at their recorded commits',
    ) === 'success';
  }

  async updateSubmodule(path: string): Promise<boolean> {
    return await this.mutate(
      'update_submodule',
      `Updating ${path}…`,
      `Updated ${path}`,
      { path },
    ) === 'success';
  }

  async updateAllSubmodules(): Promise<boolean> {
    return await this.mutate(
      'update_all_submodules',
      'Updating all submodules from remotes…',
      'Updated all submodules from their configured remotes',
    ) === 'success';
  }

  async checkoutCommit(oid: string, expectedHeadOid: string | null, expectedBranch: string | null): Promise<MutationResult | null> {
    return this.runBranchMutation(() => this.mutateWithResult('checkout_commit', 'Checking out commit…', 'Checked out detached HEAD', {
      oid, expectedHeadOid, expectedBranch,
    }));
  }

  async renameBranch(oldName: string, newName: string): Promise<boolean> {
    const normalized = newName.trim();
    if (!normalized) return false;
    const repositoryId = this.activeRepositoryId();
    const outcome = await this.mutate('rename_branch', `Renaming ${oldName}…`, `Renamed ${oldName} to ${normalized}`, {
      oldName,
      newName: normalized,
    });
    const entry = createRenameBranchHistoryEntry(oldName, normalized);
    if (repositoryId && outcome === 'success' && entry) {
      this.operationHistory.update((history) => ({ ...history, [repositoryId]: entry }));
    }
    return outcome === 'success';
  }

  async setBranchUpstream(branch: string, upstream: string | null): Promise<void> {
    await this.mutate(
      'set_branch_upstream',
      upstream ? `Setting ${branch} upstream…` : `Removing ${branch} upstream…`,
      upstream ? `${branch} now tracks ${upstream}` : `${branch} no longer tracks an upstream`,
      { branch, upstream },
    );
  }

  /** Returns 'notMerged' when Git refuses a safe delete, leaving the decision to force it to the caller. */
  async deleteBranch(name: string, force: boolean, expectedOid: string): Promise<'deleted' | 'notMerged' | 'failed'> {
    const result = await this.mutateWithResult('delete_branch', `Deleting ${name}…`, `Deleted ${name}`, { name, force, expectedOid });
    if (result?.status === 'success') return 'deleted';
    if (!force && result?.status === 'error' && result.failureKind === 'branchNotMerged') return 'notMerged';
    return 'failed';
  }

  async setCheckpointVisibility(show: boolean): Promise<void> {
    const repository = this.repository();
    if (!repository || this.busy() || this.historyLoading() || this.checkpointVisibilityUpdating()
      || repository.showCheckpoints === show) return;
    this.checkpointVisibilityUpdating.set(true);
    try {
      if (this.browserPreview()) {
        this.error.set(null);
        this.repositories.update((repositories) => repositories.map((candidate) => candidate.id === repository.id
          ? { ...candidate, showCheckpoints: show }
          : candidate));
        this.activity.set(show ? 'Checkpoint references shown' : 'Checkpoint references hidden');
        return;
      }
      await this.mutate(
        'set_checkpoint_visibility',
        'Updating checkpoint visibility…',
        show ? 'Checkpoint references shown' : 'Checkpoint references hidden',
        { show },
      );
    } finally {
      this.checkpointVisibilityUpdating.set(false);
    }
  }

  async deleteCheckpointReference(reference: string, expectedOid: string): Promise<void> {
    await this.mutate(
      'delete_checkpoint_reference',
      'Deleting checkpoint reference…',
      'Checkpoint reference deleted',
      { reference, expectedOid },
    );
  }

  async deleteOriginalReference(repoId: string, reference: string, expectedOid: string): Promise<void> {
    const repository = this.repository();
    if (!repository || repository.id !== repoId) {
      this.error.set('The active repository changed. Review the original reference again.');
      return;
    }
    const result = await this.mutateRepositoryWithResult(
      repository,
      'delete_original_reference',
      'Deleting original reference…',
      'Original reference deleted',
      { reference, expectedOid },
    );
    if (result.status === 'success' && result.refreshError) {
      this.error.set(`The original reference was deleted, but history could not refresh: ${result.refreshError} Refresh the repository before deciding on further actions. Do not repeat the deletion.`);
      this.activity.set('Original reference deleted; history needs refreshing');
    }
  }

  /** Read-only comparison of two local branches; never changes repository state. */
  compareBranches(repoId: string, target: string, source: string): Promise<BranchComparison> {
    return ipc.compare_branches({ repoId, target, source });
  }

  async advanceBranch(args: Omit<CommandArgs<'fast_forward_local_branch'>, 'repoId'>): Promise<void> {
    await this.mutate('fast_forward_local_branch', `Fast-forwarding ${args.branch}…`,
      `Fast-forwarded ${args.branch} to ${args.currentBranch}`, args);
  }

  async integrateBranch(
    name: string, strategy: 'merge' | 'ff-only' | 'squash' | 'rebase', review?: BranchIntegrationReview,
  ): Promise<void> {
    const verbs = { merge: 'Merging', 'ff-only': 'Fast-forwarding', squash: 'Squashing', rebase: 'Rebasing' };
    await this.mutate('integrate_branch', `${verbs[strategy]} ${name}…`, `${verbs[strategy]} ${name} complete`, {
      name,
      strategy,
      ...(review ? { review } : {}),
    });
  }

  async prepareInteractiveRebase(source: string, target: string, selectionOids?: string[], root = false): Promise<InteractiveRebasePlan | null> {
    const repo = this.repository();
    if (!repo) return null;
    let plan: InteractiveRebasePlan | null = null;
    await this.run('Preparing interactive rebase…', async report => {
      plan = await ipc.prepare_interactive_rebase({
        repoId: repo.id,
        source,
        target,
        ...(selectionOids ? { selectionOids } : {}),
        ...(root ? { root: true } : {}),
      });
      report(root ? `Whole-history rebase ready on ${source}` : selectionOids ? `Selected-range rebase ready on ${source}` : `Interactive rebase ready: ${source} onto ${target}`);
    }, repo.id, null, true, false);
    return plan;
  }

  async executeInteractiveRebase(
    source: string,
    target: string,
    steps: InteractiveRebaseStep[],
    reviewedTips: InteractiveRebaseTips,
    selectionOids?: string[],
    root = false,
    ontoOid?: string,
    previousBase?: string,
  ): Promise<void> {
    await this.mutate(
      'execute_interactive_rebase',
      ontoOid ? `Replaying history on ${source} onto ${ontoOid.slice(0, 8)}…` : root ? `Editing entire history on ${source}…` : selectionOids ? `Editing selected history on ${source}…` : `Rebasing ${source} onto ${target}…`,
      snapshot => {
        const description = this.rebaseActivity(snapshot);
        const currentBase = ontoOid ?? (selectionOids ? previousBase : reviewedTips.targetOid);
        if (root || !previousBase || !currentBase || !snapshot.headOid
          || snapshot.headOid === currentBase || snapshot.headOid === reviewedTips.sourceOid || snapshot.status.branch !== source
          || repositoryOperationState(snapshot.status).rebaseInProgress) return description;
        return { description, rebaseComparison: {
          previousBase, previousTip: reviewedTips.sourceOid, currentBase, currentTip: snapshot.headOid,
        } };
      },
      { source, target, steps, reviewedTips, ...(selectionOids ? { selectionOids } : {}), ...(root ? { root: true } : {}), ...(ontoOid ? { ontoOid } : {}) },
    );
  }

  async continueRebase(): Promise<void> {
    await this.mutate('continue_rebase', 'Continuing rebase…', snapshot => this.rebaseActivity(snapshot));
  }

  async prepareMergeRebase(repositoryId: string, source: string, target: string,
    current: () => boolean,
  ): Promise<MergeRebasePlan | null> {
    if (!this.requireRecoveryRepository(repositoryId)) return null;
    let plan: MergeRebasePlan | null = null;
    await this.run('Reviewing merge-preserving rebase…', async report => {
      plan = await ipc.prepare_merge_rebase({ repoId: repositoryId, source, target });
      if (current()) report('Merge-preserving review ready; no history changed');
    }, repositoryId, null, false, false, { announceFailure: current });
    return plan;
  }

  async executeMergeRebase(repositoryId: string, request: MergeRebaseRequest): Promise<boolean> {
    if (!this.requireRecoveryRepository(repositoryId)) return false;
    return await this.mutate('execute_merge_rebase', 'Rebasing with merge topology…',
      snapshot => this.rebaseActivity(snapshot), { request }) === 'success';
  }

  async importDiffPatch(repositoryId: string, request: PatchRequest, ownsReview: () => boolean): Promise<boolean> {
    // Drain earlier history reads before the last consent check, not between that check and IPC.
    if (this.historyLoadsInFlight.size) {
      const release = this.beginHistoryBarrier();
      try { await Promise.all(this.historyLoadsInFlight.keys()); } finally { release(); }
    }
    if (!ownsReview() || this.busy() || !this.requireRecoveryRepository(repositoryId)) return false;
    return await this.mutate('import_diff_patch', 'Applying reviewed patch…',
      'Patch applied; review changes before committing. No reference moved.', { request }) === 'success';
  }
  async beginRebaseSplit(expectedHead: string): Promise<void> {
    await this.mutate('begin_rebase_split', 'Preparing the stopped commit for splitting…',
      'Split started. Stage selected changes and create at least two separate commits, then Continue.',
      { expectedHead });
  }

  async skipRebase(): Promise<void> {
    await this.mutate('skip_rebase', 'Skipping conflicted commit…', snapshot => this.rebaseActivity(snapshot));
  }

  private rebaseActivity(snapshot: RepositorySnapshot): string {
    if (repositoryOperationState(snapshot.status).rebaseSplit) return 'Rebase paused for splitting. Commit every part explicitly, then Continue; or Abort.';
    if (repositoryOperationState(snapshot.status).rebaseEditStopped && !snapshot.status.conflicted) return 'Rebase paused for Edit. Amend the replayed commit, then Continue; or Continue unchanged.';
    return repositoryOperationState(snapshot.status).rebaseInProgress ? 'Rebase remains in progress. Review the current stop before continuing.' : 'Rebase complete';
  }

  async abortRebase(): Promise<void> {
    await this.mutate('abort_rebase', 'Aborting rebase…', 'Rebase aborted');
  }

  async continueMerge(): Promise<void> {
    const repository = this.repository();
    if (!(repository && repositoryOperationState(repository.status).mergeInProgress) || repository.status.conflicted) return;
    if (this.browserPreview()) {
      this.updatePreviewMergeState(repository.id, false);
      this.activity.set('Merge complete');
      return;
    }
    await this.mutate('continue_merge', 'Completing merge…', 'Merge complete');
  }

  async abortMerge(): Promise<void> {
    const repository = this.repository();
    if (!(repository && repositoryOperationState(repository.status).mergeInProgress)) return;
    if (this.browserPreview()) {
      this.updatePreviewMergeState(repository.id, false);
      this.activity.set('Merge aborted');
      return;
    }
    await this.mutate('abort_merge', 'Aborting merge…', 'Merge aborted');
  }

  private updatePreviewMergeState(repositoryId: string, inProgress: boolean): void {
    this.repositories.update((repositories) => repositories.map((repository) => repository.id === repositoryId
      ? {
          ...repository,
          status: {
            ...repository.status,
            mergeInProgress: inProgress,
            conflicted: inProgress ? repository.status.conflicted : 0,
            entries: inProgress ? repository.status.entries : repository.status.entries.map((entry) => entry.conflicted
              ? { ...entry, indexStatus: ' ', worktreeStatus: 'M', conflicted: false }
              : entry),
          },
        }
      : repository));
  }

  async controlHistoryOperation(action: 'continue' | 'skip' | 'abort' | 'quit'): Promise<void> {
    const repository = this.repository();
    const operation = (repository && repositoryOperationState(repository.status).historyOperation);
    if (!repository || !operation || (action === 'continue' && repository.status.conflicted)) return;
    if (this.browserPreview()) {
      this.repositories.update((repositories) => repositories.map((candidate) => candidate.id === repository.id
        ? {
            ...candidate,
            status: {
              ...candidate.status,
              historyOperation: null,
              historyNoCommit: false,
              conflicted: action === 'quit' ? candidate.status.conflicted : 0,
              entries: action === 'quit' ? candidate.status.entries : candidate.status.entries.map((entry) => entry.conflicted
                ? { ...entry, indexStatus: ' ', worktreeStatus: 'M', conflicted: false }
                : entry),
            },
          }
        : candidate));
      this.activity.set(action === 'quit' ? 'No-commit sequence ended; current files and staged changes retained'
        : `${operation === 'cherry-pick' ? 'Cherry-pick' : 'Revert'} ${action === 'abort' ? 'aborted' : action === 'skip' ? 'skipped' : 'complete'}`);
      return;
    }
    const label = operation === 'cherry-pick' ? 'cherry-pick' : 'revert';
    await this.mutate(
      'control_history_operation',
      `${action === 'continue' ? 'Continuing' : action === 'skip' ? 'Skipping' : action === 'quit' ? 'Finishing manually' : 'Aborting'} ${label}…`,
      snapshot => repositoryOperationState(snapshot.status).historyNoCommit ? 'No-commit replay paused; review and stage conflicts'
        : repositoryOperationState(repository.status).historyNoCommit
          ? action === 'abort' ? 'No-commit replay aborted; original tracked state restored'
            : action === 'quit' ? 'No-commit sequence ended; current files and staged changes retained'
              : snapshot.status.staged ? 'Selected changes staged; no commit created' : 'Selected changes have no effect; HEAD unchanged and no commit created'
          : `${label === 'cherry-pick' ? 'Cherry-pick' : 'Revert'} ${action === 'abort' ? 'aborted' : action === 'skip' ? 'skipped' : 'continued'}`,
      { operation, action },
    );
  }

  async inspectConflict(path: string): Promise<ConflictDetails | null> {
    const repo = this.repository();
    if (!repo) return null;
    if (this.conflictDetails() && this.conflictRepositoryId !== repo.id
      && this.conflictRepositoryId && !this.requireRecoveryRepository(this.conflictRepositoryId)) return null;
    let details: ConflictDetails | null = null;
    const request = ++this.conflictRequest;
    this.conflictReviewIsCurrent.set(false);
    const scope = this.activeRepositoryReadScope();
    if (this.conflictDetails()?.path !== path) this.conflictDetails.set(null);
    await this.run(`Opening merge tool for ${path}…`, async report => {
      details = await ipc.inspect_conflict({ repoId: repo.id, path });
      if (this.activeRepositoryReadScope() !== scope || request !== this.conflictRequest) return;
      this.conflictRepositoryId = repo.id;
      this.conflictReadScope.set(scope);
      this.conflictReviewIsCurrent.set(true);
      this.conflictDetails.set(details);
      report(`Resolving conflict in ${path}`);
    }, repo.id, null, true, false);
    return this.activeRepositoryReadScope() === scope && request === this.conflictRequest ? details : null;
  }

  closeConflict(): void {
    this.conflictRequest++;
    this.conflictReviewIsCurrent.set(false);
    this.conflictRepositoryId = null;
    this.conflictReadScope.set(null);
    this.conflictDetails.set(null);
  }

  async resolveConflict(
    details: ConflictDetails,
    resolution: 'current' | 'incoming' | 'output' | 'draft',
    output?: string,
  ): Promise<boolean> {
    if (this.conflictDetails() !== details || !this.conflictRepositoryId
      || !this.requireRecoveryRepository(this.conflictRepositoryId)) return false;
    if (this.conflictReviewScopeChanged()) {
      this.error.set('The active checkout visit changed. Reopen the Merge Tool to review this conflict again.');
      return false;
    }
    if (!this.conflictReviewCurrent()) {
      this.error.set('This conflict review is no longer current. Reload it before applying a resolution.');
      return false;
    }
    const { path } = details;
    const draftOnly = resolution === 'draft';
    const result = await this.mutate(
      'resolve_conflict',
      draftOnly ? `Saving draft for ${path}…` : `Resolving ${path}…`,
      draftOnly ? `Saved draft for ${path}; conflict remains unresolved` : `Resolved ${path}`,
      { path, resolution, output: output ?? null, expectedState: details.state },
      true,
    );
    if (result === 'success' && this.conflictDetails() === details) this.closeConflict();
    return result === 'success';
  }

  async remote(
    operation: 'fetch_repository' | 'push_repository',
    target: { remote?: string; branch?: string; expectedHeadOid?: string } = {},
  ): Promise<void> {
    const labels = {
      fetch_repository: ['Fetching…', 'Fetch complete'],
      push_repository: ['Pushing…', 'Push complete'],
    } as const;
    await this.mutate(operation, labels[operation][0], labels[operation][1], target);
  }

  async fetchBranches(options: FetchOptions, repositoryId: string): Promise<'success' | 'error' | 'cancelled' | undefined> {
    if (!this.requireRecoveryRepository(repositoryId)) return;
    if (options.branch && options.remote) {
      const tracking = `${options.remote}/${options.branch}`;
      return this.mutate('fetch_branches', `Fetching ${tracking}…`, `Fetched ${tracking}; local tags unchanged`, { options });
    }
    return this.mutate('fetch_branches', `Fetching from ${options.remote ?? 'all remotes'}…`,
      `Fetch complete${options.prune ? '; stale remote-tracking branches pruned' : ''}; local tags unchanged`,
      { options });
  }

  private captureFetchRecovery(repository: RepositorySnapshot, remote: string | null, branchOnly: boolean): (() => void) | null {
    const { id, path } = repository;
    const failure = this.backgroundFetchErrors()[id];
    if (!failure) return null;
    // Scoped Fetch can avoid precisely the configuration automatic Fetch
    // refused. Only ordinary Fetch All checks the same entire configured scope.
    if (failure.requiresFetchAll && (branchOnly || remote !== null)) return null;
    const coversRepository = (snapshot: RepositorySnapshot) =>
      remote === null || (snapshot.remotes.length === 1 && snapshot.remotes[0].name === remote);
    if (!coversRepository(repository)) return null;
    return () => {
      const current = this.repositories().find(candidate => candidate.id === id && candidate.path === path);
      if (!current || !coversRepository(current)) return;
      this.backgroundFetchFailures.update(errors => {
        // Identical text can describe different failures; preserve the newer record.
        if (errors[id] !== failure) return errors;
        const updated = { ...errors };
        delete updated[id];
        return updated;
      });
    };
  }

  reviewPushDestination(remote: string, repositoryId: string): Promise<PushDestinationReview | null> {
    if (this.browserPreview()) return Promise.resolve({ state: 'browser-preview', destinations: ['Browser preview: no push will run'] });
    return this.readRepository(repositoryId, 'Reviewing configured push destinations…',
      () => ipc.review_push_destination({ repoId: repositoryId, remote }));
  }

  async forcePushWithLease(
    remote: string,
    branch: string,
    expectedRemoteOid: string,
    expectedHeadOid: string,
    expectedDestinationState: string,
  ): Promise<void> {
    if (!this.repository()) return;
    if (this.browserPreview()) {
      this.activity.set('Force push with lease complete');
      return;
    }
    await this.mutate(
      'force_push_repository',
      'Force pushing with lease…',
      'Force push with lease complete',
      { remote, branch, expectedRemoteOid, expectedHeadOid, expectedDestinationState },
    );
  }

    async manageReference(
      action: 'delete-tag' | 'signed-tag' | 'verify-tag' | 'set-push-url',
      name: string,
      extra: { expectedOid?: string; message?: string; url?: string | null } = {},
    ): Promise<boolean> {
      return await this.mutate('manage_reference', 'Updating Git reference…',
        action === 'verify-tag' ? 'Tag signature verified by Git' : 'Git reference updated',
        { action, name, ...extra }) === 'success';
    }

    async transportReference(remote: string, name: string, kind: 'tag' | 'branch', deleteReference: boolean, expectedOid?: string): Promise<boolean> {
      return await this.mutate('transport_reference', 'Updating selected remote reference…', 'Remote reference updated',
        { request: { remote, name, kind, delete: deleteReference, expectedOid: expectedOid ?? null } }) === 'success';
    }

    /** Renames a tag (optionally also on a remote) or a branch on a remote. */
    async renameReference(request: ReferenceRename): Promise<boolean> {
      const label = request.kind === 'tag' ? request.name : `${request.remote}/${request.name}`;
      const renamed = request.kind === 'tag' ? request.newName : `${request.remote}/${request.newName}`;
      return await this.mutate('rename_reference', `Renaming ${label}…`, `Renamed ${label} to ${renamed}`, { request }) === 'success';
    }

    async previewRemoteTag(remote: string, name: string): Promise<string | null> {
      const repository = this.repository();
      if (!repository) return null;
      const operationId = crypto.randomUUID();
      let oid: string | null = null;
      await this.run('Checking selected remote tag…', async () => {
        oid = await ipc.preview_remote_tag({ repoId: repository.id, remote, name, operationId });
      }, repository.id, operationId, false, false);
      return oid;
    }

  async performRepositoryMaintenance(): Promise<boolean> {
    const repository = this.repository();
    if (!repository || this.busy()) return false;
    if (this.browserPreview()) {
      this.activity.set('Repository maintenance complete');
      return true;
    }
    const outcome = await this.run('Checking integrity and packing metadata…', async report => {
      await ipc.perform_repository_maintenance({ repoId: repository.id });
      report('Repository maintenance complete');
    }, repository.id);
    return outcome === 'success';
  }

  async diagnoseSigning(): Promise<void> {
    const repository = this.repository();
    if (!repository || this.signingDiagnosticBusy()) return;
    const scope = this.activeRepositoryReadScope();
    const ownsScope = () => this.activeRepositoryReadScope() === scope;
    this.signingDiagnosticRequests.update(requests => new Set([...requests, scope]));
    this.signingDiagnostics.update(diagnostics => {
      const remaining = { ...diagnostics };
      delete remaining[repository.id];
      return remaining;
    });
    this.error.set(null);
    try {
      const diagnostic = this.browserPreview()
        ? {
            available: typeof window === 'undefined' || !new URLSearchParams(window.location.search).has('signer-missing'),
            program: repository.signing.format === 'ssh' ? 'ssh-keygen' : 'gpg',
            format: repository.signing.format,
            keyConfigured: !!repository.signing.key,
            message: typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('signer-missing')
              ? 'The configured signing program was not found in the system PATH.'
              : `${repository.signing.format === 'ssh' ? 'ssh-keygen' : 'gpg'} is available and Git has an explicit signing key configured.`,
          }
        : await ipc.diagnose_signing({ repoId: repository.id });
      if (ownsScope()) {
        this.signingDiagnostics.update((diagnostics) => ({ ...diagnostics, [repository.id]: diagnostic }));
        this.activity.set(diagnostic.available ? 'Commit signer is available' : 'Commit signer needs attention');
      }
    } catch (error: unknown) {
      if (ownsScope()) this.error.set(this.formatError(error));
    } finally {
      this.signingDiagnosticRequests.update(requests => {
        const remaining = new Set(requests);
        remaining.delete(scope);
        return remaining;
      });
    }
  }

  async lfs(operation: 'lfs_pull' | 'lfs_prune'): Promise<void> {
    const labels = {
      lfs_pull: ['Pulling Git LFS objects…', 'Git LFS objects pulled'],
      lfs_prune: ['Pruning old Git LFS objects…', 'Old Git LFS objects pruned'],
    } as const;
    await this.mutate(operation, labels[operation][0], labels[operation][1]);
  }

  async initializeLfs(): Promise<void> {
    await this.mutate(
      'lfs_initialize',
      'Initializing Git LFS for this repository…',
      'Git LFS initialized',
    );
  }

  async trackLfsPattern(pattern: string, lockable: boolean): Promise<void> {
    await this.mutate(
      'lfs_track_pattern',
      `Tracking ${pattern} with Git LFS…`,
      `Git LFS now tracks ${pattern}`,
      { pattern, lockable },
    );
  }

  async setSparseCheckout(paths: string[], sparseIndex: boolean): Promise<void> {
    await this.mutate(
      'sparse_checkout_set',
      'Updating sparse checkout…',
      'Sparse checkout updated',
      { paths, sparseIndex },
    );
  }

  async reapplySparseCheckout(): Promise<void> {
    await this.mutate(
      'sparse_checkout_reapply',
      'Reapplying sparse checkout…',
      'Sparse checkout reapplied',
    );
  }

  async disableSparseCheckout(): Promise<void> {
    await this.mutate(
      'sparse_checkout_disable',
      'Restoring the complete working tree…',
      'Sparse checkout disabled',
    );
  }

  async publishBranch(remote: string, branch: string, expectedBranchOid: string, expectedPushUrl: string): Promise<void> {
    await this.mutate(
      'publish_branch',
      `Publishing ${branch} to ${remote}…`,
      `Published ${branch} to ${remote}`,
      { remote, branch, expectedBranchOid, expectedPushUrl },
    );
  }

  async addRemote(name: string, url: string): Promise<void> {
    await this.mutate('add_remote', `Adding remote ${name}…`, `Remote ${name} added`, { name, url });
  }

  async setRemoteUrl(name: string, url: string): Promise<void> {
    await this.mutate('set_remote_url', `Updating remote ${name}…`, `Remote ${name} updated`, { name, url });
  }

  async setRepositoryIdentity(name: string, email: string): Promise<void> {
    const normalizedName = name.trim();
    const normalizedEmail = email.trim();
    if (this.browserPreview()) {
      const repositoryId = this.activeRepositoryId();
      if (!repositoryId) return;
      this.repositories.update((repositories) => repositories.map((repository) => repository.id === repositoryId
        ? { ...repository, identity: { name: normalizedName, email: normalizedEmail } }
        : repository));
      this.error.set(null);
      this.activity.set('Repository Git identity updated');
      return;
    }
    await this.mutate(
      'set_repository_identity',
      'Updating repository Git identity…',
      'Repository Git identity updated',
      { name: normalizedName, email: normalizedEmail },
    );
  }

  async configureRemote(
    name: string,
    fetchUrl: string,
    pushUrl: string | null,
    changePush: boolean,
    add: boolean,
    previousName: string | null = null,
  ): Promise<void> {
    const renaming = !add && !!previousName && previousName !== name;
    await this.mutate(
      'configure_remote',
      renaming ? `Renaming remote ${previousName} to ${name}…` : `Saving remote ${name}…`,
      renaming ? `Remote ${previousName} renamed to ${name}` : `Remote ${name} saved`,
      { previousName: renaming ? previousName : null, name, fetchUrl, pushUrl, changePush, add },
    );
  }

  async removeRemote(name: string): Promise<void> {
    await this.mutate('remove_remote', `Removing remote ${name}…`, `Remote ${name} removed`, { name });
  }

  async pull(
    strategy: PullStrategy = 'merge',
    remote?: string,
    branch?: string,
  ): Promise<void> {
    const repository = this.repository();
    if (!repository) return;
    await this.mutate('pull_repository', 'Pulling…', 'Pull complete', {
      strategy, remote, branch,
      checkout: { headOid: repository.headOid, branch: repository.status.branch },
    });
  }

  async stash(message = ''): Promise<boolean> {
    const name = message.trim();
    return await this.mutate(
      'stash_changes',
      name ? `Stashing “${name}”…` : 'Stashing changes…',
      name ? `Stash “${name}” created` : 'Changes stashed',
      { message: name || null },
    ) === 'success';
  }

  async stashSelected(options: StashOptions, expectedHeadOid: string): Promise<boolean> {
    return await this.mutate('stash_selected', 'Saving selected changes…', 'Selected changes stashed', { options, expectedHeadOid }) === 'success';
  }

  async stashHunk(path: string, hunkIndex: number, expectedPatch: string, expectedHeadOid: string, expectedBranch: string | null): Promise<boolean> {
    const repositoryId = this.activeRepositoryId();
    const checkout = this.activeCheckoutScope();
    const request = this.workingTreeRequest;
    const result = await this.mutate('stash_hunk', 'Saving hunk…', 'Hunk saved to Stashes', {
      path, hunkIndex, expectedPatch, expectedHeadOid, expectedBranch,
    });
    if (result === 'success' && checkout === this.activeCheckoutScope()) {
      await this.refreshWorkingTreeSelection(repositoryId, path, false, request + 1);
    }
    return result === 'success';
  }

  async stashHunks(selections: StashHunkBatchEntry[], expectedHeadOid: string, expectedBranch: string | null):
    Promise<{ saved: boolean; retireReview: boolean }> {
    const repositoryId = this.activeRepositoryId();
    const checkout = this.activeCheckoutScope();
    const diff = this.workingTreeFileDiff();
    const request = this.workingTreeRequest;
    const result = await this.mutateWithResult('stash_hunks', 'Saving selected hunks…', 'Selected hunks saved in one stash', {
      selections, expectedHeadOid, expectedBranch,
    });
    const saved = result?.status === 'success';
    const uncertain = ['mixedStashPublicationUnconfirmed', 'stashHunkSavedWithWarning', 'stashHunkRefreshFailed']
      .includes(result?.failureKind ?? '');
    // The failed mutation already refreshes the snapshot. Reopening its diff
    // would clear the warning that tells the user to check the saved stash.
    if (saved && checkout === this.activeCheckoutScope() && diff
      && selections.some(selection => selection.path === diff.path)) {
      await this.refreshWorkingTreeSelection(repositoryId, diff.path, diff.staged, request + 1);
    }
    return { saved, retireReview: uncertain || result?.failureKind === 'staleMixedStashHunks' };
  }

  async applyStashOptions(reference: string, expectedOid: string, restoreIndex: boolean): Promise<boolean> {
    return await this.mutate('apply_stash_options', `Restoring ${reference}…`, `${reference} restored; stash kept`,
      { reference, expectedOid, restoreIndex }) === 'success';
  }

  async applyStashedFile(stash: StashEntry, file: CommitFile, repositoryId: string): Promise<boolean> {
    if (!this.requireSelectedStash(stash.reference, stash.oid, repositoryId)) return false;
    return await this.mutate('apply_stashed_file', `Applying saved changes for ${file.path}…`,
      `Saved changes applied to ${file.path}; index and stash kept`, {
        reference: stash.reference, expectedOid: stash.oid, path: file.path, previousPath: file.previousPath,
      }) === 'success';
  }

  async branchFromStash(reference: string, expectedOid: string, name: string): Promise<boolean> {
    return await this.mutate('branch_from_stash', `Restoring ${reference} on ${name}…`,
      `Created ${name}; original stash kept`, { reference, expectedOid, name }) === 'success';
  }

  async stashCheckout(name: string, expectedHead: string, expectedTarget: string, message: string): Promise<boolean> {
    return await this.mutate('stash_checkout', `Saving changes before checkout of ${name}…`,
      `Checked out ${name}; previous changes saved in stash`, { name, expectedHead, expectedTarget, message }) === 'success';
  }

  async popStash(stash: StashEntry | undefined, repositoryId: string): Promise<boolean> {
    if (!stash || !this.requireSelectedStash(stash.reference, stash.oid, repositoryId)) return false;
    return await this.mutate('pop_stash', 'Popping latest stash…', 'Stash popped', { expectedOid: stash.oid }) === 'success';
  }

  async applyStash(reference: string, expectedOid: string, repositoryId: string): Promise<boolean> {
    if (!this.requireSelectedStash(reference, expectedOid, repositoryId)) return false;
    return await this.mutate('apply_stash', `Applying ${reference}…`, `${reference} applied; stash kept`, { reference, expectedOid }) === 'success';
  }

  async popStashEntry(reference: string, expectedOid: string, repositoryId: string): Promise<boolean> {
    if (!this.requireSelectedStash(reference, expectedOid, repositoryId)) return false;
    return await this.mutate('pop_stash_entry', `Popping ${reference}…`, `${reference} popped`, { reference, expectedOid }) === 'success';
  }

  private requireSelectedStash(reference: string, expectedOid: string, repositoryId: string): boolean {
    if (this.busy()) return false;
    if (!this.requireRecoveryRepository(repositoryId)) return false;
    if (this.repository()?.stashes.some(stash => stash.reference === reference && stash.oid === expectedOid)) return true;
    this.error.set('The stash list changed. Refresh and select the intended stash again.');
    return false;
  }

  async dropStash(reference: string, expectedOid: string, repositoryId: string): Promise<boolean> {
    if (!this.requireRecoveryRepository(repositoryId)) return false;
    return await this.mutate('drop_stash', `Deleting ${reference}…`, `${reference} deleted`, { reference, expectedOid }) === 'success';
  }

  async clearStashes(expectedOids: string[], repositoryId: string): Promise<boolean> {
    if (this.busy() || !this.requireRecoveryRepository(repositoryId)) return false;
    return await this.mutate('clear_stashes', `Preserving ${expectedOids.length} stashes…`, 'Stash list cleared; all entries are in Recovery History', { expectedOids }) === 'success';
  }

  async renameStash(reference: string, expectedOid: string, message: string, repositoryId: string): Promise<boolean> {
    if (!this.requireSelectedStash(reference, expectedOid, repositoryId)) return false;
    return await this.mutate(
      'rename_stash',
      `Renaming ${reference}…`,
      'Stash message updated',
      { reference, expectedOid, message },
    ) === 'success';
  }

  async createTag(name: string, oid: string, message: string | null, signed: boolean): Promise<MutationResult | null> {
    name = name.trim();
    message = message?.trim() || null;
    if (!name || (signed && !message)) return null;
    return signed && message
      ? this.mutateWithResult('manage_reference', `Signing tag ${name}…`, `Created signed tag ${name}`,
        { action: 'signed-tag', name, expectedOid: oid, message })
      : this.mutateWithResult('create_tag', `Creating tag ${name}…`, `Created tag ${name}`,
        { name, oid, message });
  }

  async cherryPick(oids: string[], mainline: number | null = null, noCommit = false): Promise<void> {
    const count = oids.length;
    if (!count) return;
    const repository = this.repository();
    const beforeOid = repository?.headOid;
    const outcome = await this.mutate(
      'cherry_pick_commits',
      noCommit ? 'Applying selected changes without committing…' : count === 1 ? 'Cherry-picking commit…' : `Cherry-picking ${count} commits…`,
      snapshot => noCommit
        ? snapshot.status.staged ? 'Selected changes staged; no commit created' : 'Selected changes have no effect; HEAD unchanged and no commit created'
        : count === 1 ? 'Commit cherry-picked' : `${count} commits cherry-picked`,
      { oids, mainline, noCommit },
    );
    if (noCommit || outcome !== 'success') return;
    this.recordHeadChange(
      repository?.id,
      beforeOid,
      count === 1 ? 'Cherry-pick Commit' : `Cherry-pick ${count} Commits`,
    );
  }

  async revertCommit(oid: string, mainline: number | null = null, noCommit = false): Promise<void> {
    const repository = this.repository();
    const beforeOid = repository?.headOid;
    const outcome = await this.mutate('revert_commit', noCommit ? 'Applying inverse changes…' : 'Reverting commit…', noCommit ? 'Inverse changes applied without a commit' : 'Revert commit created', { oid, mainline, ...(noCommit ? { noCommit: true } : {}) });
    if (outcome === 'success') this.recordHeadChange(repository?.id, beforeOid, 'Revert Commit');
  }

  async revertCommits(oids: string[], noCommit = false): Promise<void> {
    const repository = this.repository();
    const beforeOid = repository?.headOid;
    const outcome = await this.mutate('revert_commit', noCommit ? `Applying inverse changes for ${oids.length} commits…` : `Reverting ${oids.length} commits…`,
      noCommit ? 'Inverse changes applied without commits' : `${oids.length} revert commits created`,
      { oid: oids[0], oids, mainline: null, ...(noCommit ? { noCommit: true } : {}) });
    if (outcome === 'success') this.recordHeadChange(repository?.id, beforeOid, `Revert ${oids.length} Commits`);
  }

  async resetToCommit(oid: string, mode: 'soft' | 'mixed' | 'hard'): Promise<void> {
    await this.mutate('reset_to_commit', `Resetting ${mode}…`, `Reset ${mode} complete`, { oid, mode });
  }

  async previewReset(oid: string, mode: ResetMode): Promise<ResetPreview | null> {
    const repository = this.repository();
    if (!repository) return null;
    let preview: ResetPreview | null = null;
    // Preparing a token doesn't reset the history cursor; execution still takes the barrier.
    const result = await this.run('Reviewing reset scope…', async () => {
      preview = await ipc.preview_reset({ repoId: repository.id, oid, mode });
    }, repository.id, null, false, false);
    return result === 'success' ? preview : null;
  }

  async resetPrepared(preview: ResetPreview, repositoryId: string): Promise<void> {
    if (!this.requireRecoveryRepository(repositoryId)) return;
    await this.mutate('execute_prepared_reset', `Resetting ${preview.mode}…`,
      'Reset complete; original history and tracked changes saved in Recovery History',
      { token: preview.token });
  }

  async loadOperationRecoveries(
    repositoryId: string,
  ): Promise<{ records: OperationRecovery[]; error: null } | { records: null; error: string }> {
    try {
      const records = this.browserPreview() ? [] : await ipc.load_operation_recoveries({ repoId: repositoryId });
      return { records, error: null };
    } catch (error: unknown) {
      // The Recovery History request, not the application activity lane, owns
      // this read result and any error. A closed request cannot show a toast later.
      return { records: null, error: this.formatError(error) };
    }
  }

  async restoreOperationRecovery(id: string, branch: string, repositoryId: string): Promise<void> {
    if (!this.requireRecoveryRepository(repositoryId)) return;
    await this.mutate('restore_operation_recovery', 'Restoring on a new branch…',
      'Original history and tracked changes restored; recovery capture retained', { id, branch });
  }

  async forgetOperationRecovery(id: string, repositoryId: string): Promise<void> {
    if (!this.requireRecoveryRepository(repositoryId)) return;
    await this.run('Removing saved capture…', async report => {
      await ipc.forget_operation_recovery({ repoId: repositoryId, id });
      report('Saved capture removed; current branch and files unchanged');
    }, repositoryId);
  }

  requireRecoveryRepository(repositoryId: string): boolean {
    if (repositoryId === this.activeRepositoryId()) return true;
    this.error.set('The active repository changed. Close this dialog and review the intended repository.');
    return false;
  }

  async startBisect(review: BisectStartReview): Promise<void> {
    const repository = this.repository();
    const { badOid, goodOid, branch, noCheckout = false, firstParent = false } = review;
    if (!repository || repository.headOid !== badOid || repository.status.branch !== branch || goodOid === badOid) return;
    if (this.browserPreview()) {
      this.previewBisectStarts.set(repository.id, { head: badOid, branch });
      const history = bisectPreviewHistory(repository.commits, badOid, firstParent);
      const goodIndex = history.findIndex((commit) => commit.oid === goodOid);
      const candidateIndex = Math.max(1, Math.floor(Math.max(1, goodIndex) / 2));
      const candidate = history[candidateIndex] ?? history[1] ?? history[0];
      this.repositories.update((repositories) => repositories.map((item) => item.id === repository.id
        ? { ...item, headOid: noCheckout ? badOid : candidate?.oid ?? badOid,
          status: { ...item.status, branch: noCheckout ? branch : null, bisectInProgress: true,
            bisectCandidate: candidate ? { oid: candidate.oid, noCheckout, firstParent } : undefined } }
        : item));
      this.activity.set('Bisect started');
      return;
    }
    await this.mutate('start_bisect', 'Starting bisect…', 'Bisect started', { review });
  }

  readonly bisectCandidate = computed<BisectCandidate | null>(() => {
    const repository = this.repository();
    if (!repository || !repositoryOperationState(repository.status).bisectInProgress || repository.status.bisectResult) return null;
    return repository.status.bisectCandidate ?? (this.browserPreview() && repository.headOid
      ? { oid: repository.headOid, noCheckout: false } : null);
  });

  readonly bisectResult = computed<BisectResult | null>(() => {
    const status = this.repository()?.status;
    return status?.bisectInProgress ? status.bisectResult ?? null : null;
  });

  async markBisect(verdict: 'good' | 'bad' | 'skip', expected: BisectCandidate): Promise<void> {
    const repository = this.repository();
    const candidate = this.bisectCandidate();
    if (!repository || !candidate || !sameBisectCandidate(candidate, expected)) return;
    if (this.browserPreview()) {
      const start = this.previewBisectStarts.get(repository.id)?.head ?? expected.oid;
      const history = bisectPreviewHistory(repository.commits, start, !!expected.firstParent);
      const currentIndex = history.findIndex((commit) => commit.oid === expected.oid);
      const candidate = history[Math.min(history.length - 1, Math.max(0, currentIndex + 1))];
      this.repositories.update((repositories) => repositories.map((item) => item.id === repository.id
        ? { ...item, headOid: expected.noCheckout ? item.headOid : candidate?.oid ?? item.headOid,
          status: { ...item.status, bisectCandidate: candidate ? { ...expected, oid: candidate.oid } : expected } }
        : item));
      this.activity.set(`Bisect marked ${verdict}`);
      return;
    }
    const label = verdict === 'good' ? expected.terms?.old ?? verdict
      : verdict === 'bad' ? expected.terms?.new ?? verdict : verdict;
    await this.mutate('mark_bisect', `Marking commit ${label}…`, `Commit marked ${label}`, { verdict, candidate: expected });
  }

  async resetBisect(): Promise<void> {
    const repository = this.repository();
    if (!(repository && repositoryOperationState(repository.status).bisectInProgress)) return;
    if (this.browserPreview()) {
      const original = this.previewBisectStarts.get(repository.id);
      this.previewBisectStarts.delete(repository.id);
      this.repositories.update((repositories) => repositories.map((item) => item.id === repository.id
        ? { ...item, headOid: original?.head ?? item.headOid,
          status: { ...item.status, branch: original ? original.branch : item.status.branch, bisectInProgress: false,
            bisectCandidate: undefined, bisectResult: undefined } }
        : item));
      this.activity.set('Bisect reset');
      return;
    }
    await this.mutate('reset_bisect', 'Resetting bisect…', 'Bisect reset');
  }

  async restoreFilesFromCommit(oid: string, paths: string[]): Promise<boolean> {
    return await this.mutate(
      'restore_files_from_commit',
      paths.length === 1 ? 'Restoring file…' : `Restoring ${paths.length} files…`,
      paths.length === 1 ? 'File restored and staged' : `${paths.length} files restored and staged`,
      { oid, paths },
    ) === 'success';
  }

  mergeParentFor(oid: string): string | null {
    const choice = this.commitParent();
    return choice?.oid === oid && choice.scope === this.activeRepositoryReadScope() ? choice.parent : null;
  }

  async inspectCommit(oid: string, parent: string | null = null, arrowTime?: number): Promise<void> {
    const repository = this.repository();
    if (!repository) return;
    const request = ++this.detailsRequest;
    const scope = this.activeCheckoutScope();
    const current = () => request === this.detailsRequest && scope === this.activeCheckoutScope();
    this.fileRequest += 1;
    this.commitParent.set(parent ? { oid, scope: this.activeRepositoryReadScope(), parent } : null);
    this.commitDetails.set(null);
    this.inspectedStashReference.set(null);
    this.commitFileDiff.set(null);
    this.selectedCommitFile.set(null);
    this.commitComparison.set(null);
    this.comparisonFileDiff.set(null);
    this.selectedComparisonFile.set(null);
    this.clearWorkingTreeInspection();
    this.detailsBusy.set(true);
    this.error.set(null);
    try {
      // Input timestamps reflect key cadence even when WebKit queues events.
      // Invalidate stale details immediately, but avoid starting a Git read
      // for every intermediate row of a rapid arrow-key sequence.
      const previous = this.lastArrowInspection;
      this.lastArrowInspection = arrowTime === undefined ? undefined : { time: arrowTime, request, scope };
      if (arrowTime !== undefined && previous?.request === request - 1 && previous.scope === scope
        && arrowTime >= previous.time && arrowTime - previous.time < ARROW_INSPECTION_QUIET_MS) {
        await new Promise<void>(resolve => setTimeout(resolve, ARROW_INSPECTION_QUIET_MS));
        if (!current()) return;
      }
      const details = this.browserPreview()
        ? (await import('./repository-preview')).createPreviewCommitDetails(repository, oid)
        : await ipc.inspect_commit({ repoId: repository.id, oid, ...(parent ? { parentOid: parent } : {}) });
      if (!current() || details.oid !== oid) return;
      this.commitDetails.set(details);
    } catch (error: unknown) {
      if (current()) this.error.set(this.formatError(error));
    } finally {
      if (request === this.detailsRequest) this.detailsBusy.set(false);
    }
  }

  async inspectTag(name: string, oid: string): Promise<void> {
    const repository = this.repository();
    if (!repository) return;
    const request = ++this.tagDetailsRequest;
    const scope = this.activeRepositoryReadScope();
    const current = () => request === this.tagDetailsRequest && scope === this.activeRepositoryReadScope();
    // A new tag object can carry a different annotation at the same target
    // commit. The graph's peeled OID is not a safe annotation cache key.
    this.tagDetails.set(null);
    this.tagDetailsBusy.set(true);
    try {
      const details = this.browserPreview()
        ? {
          name,
          oid,
          annotated: name === 'v0.1.0',
          message: name === 'v0.1.0' ? 'First Git Khronos preview release' : null,
          taggerName: name === 'v0.1.0' ? 'Maya Chen' : null,
          taggerEmail: name === 'v0.1.0' ? 'maya@example.test' : null,
          taggedAt: name === 'v0.1.0' ? '2026-10-03T11:42:00+00:00' : null,
        } satisfies TagDetails
        : await ipc.inspect_tag({ repoId: repository.id, name });
      if (current() && details.name === name && details.oid === oid) this.tagDetails.set(details);
    } catch {
      // A failed read has no tag kind; the tooltip reports it as unavailable.
    } finally {
      if (request === this.tagDetailsRequest) this.tagDetailsBusy.set(false);
    }
  }

  clearTagInspection(): void {
    this.tagDetailsRequest += 1;
    this.tagDetails.set(null);
    this.tagDetailsBusy.set(false);
  }

  async inspectStash(stash: StashEntry): Promise<void> {
    const repository = this.repository();
    if (!repository) return;
    const request = ++this.detailsRequest;
    this.fileRequest += 1;
    this.commitParent.set(null);
    this.commitDetails.set(null);
    this.inspectedStashReference.set(stash.reference);
    this.commitFileDiff.set(null);
    this.selectedCommitFile.set(null);
    this.commitComparison.set(null);
    this.comparisonFileDiff.set(null);
    this.selectedComparisonFile.set(null);
    this.clearWorkingTreeInspection();
    this.detailsBusy.set(true);
    this.error.set(null);
    try {
      const details = this.browserPreview()
        ? (await import('./repository-preview')).createPreviewCommitDetails(repository, stash.oid)
        : await ipc.inspect_stash({ repoId: repository.id, oid: stash.oid });
      if (request !== this.detailsRequest || repository.id !== this.activeRepositoryId()) return;
      this.commitDetails.set(details);
    } catch (error: unknown) {
      if (request === this.detailsRequest) this.error.set(this.formatError(error));
    } finally {
      if (request === this.detailsRequest) this.detailsBusy.set(false);
    }
  }

  async inspectCommitFile(file: CommitFile): Promise<void> {
    const repository = this.repository();
    const details = this.commitDetails();
    if (!repository || !details) return;
    const request = ++this.fileRequest;
    const scope = this.activeCheckoutScope();
    const current = () => request === this.fileRequest && scope === this.activeCheckoutScope() && details === this.commitDetails();
    this.clearFileInsights();
    this.selectedCommitFile.set(file.path);
    this.commitFileDiff.set(null);
    this.detailsBusy.set(true);
    this.error.set(null);
    try {
      const stashReference = this.inspectedStashReference();
      const parent = stashReference ? null : this.mergeParentFor(details.oid);
      const diff = this.browserPreview()
        ? (await import('./repository-preview')).createPreviewCommitFileDiff(details.oid, file)
        : stashReference
          ? await ipc.inspect_stash_file({
          repoId: repository.id,
          oid: details.oid,
          path: file.path,
          previousPath: file.previousPath,
        })
          : await ipc.inspect_commit_file({
            repoId: repository.id,
            oid: details.oid,
            path: file.path,
            previousPath: file.previousPath,
            ...(parent ? { parentOid: parent } : {}),
          });
      if (current() && diff.oid === details.oid && diff.path === file.path) {
        this.commitFileDiff.set(diff);
      }
    } catch (error: unknown) {
      if (current()) this.error.set(this.formatError(error));
    } finally {
      if (request === this.fileRequest) this.detailsBusy.set(false);
    }
  }

  async compareCommits(baseOid: string, targetOid: string, mode?: CommitComparison['comparisonMode']): Promise<boolean> {
    const repository = this.repository();
    if (!repository) return false;
    return this.loadComparison(repository.id, () => mode
      ? ipc.compare_history_revisions({ repoId: repository.id, base: baseOid, target: targetOid, mode })
      : this.browserPreview()
        ? import('./repository-preview').then(preview => preview.createPreviewCommitComparison(baseOid, targetOid))
        : ipc.compare_commits({ repoId: repository.id, baseOid, targetOid }), mode, mode ? { base: baseOid, target: targetOid } : undefined);
  }

  async compareCommitWithWorkingTree(baseOid: string): Promise<void> {
    const repository = this.repository();
    if (!repository) return;
    await this.loadComparison(repository.id, () => this.browserPreview()
      ? import('./repository-preview').then(preview => preview.createPreviewWorkingTreeComparison(baseOid))
      : ipc.compare_commit_with_working_tree({ repoId: repository.id, baseOid }));
  }

  cancelHistoryComparison(): void {
    if (this.historyComparisonRequest === this.detailsRequest) this.clearComparisonInspection();
    this.historyComparisonRequest = null;
  }

  private async loadComparison(
    repositoryId: string,
    load: () => Promise<CommitComparison>,
    mode?: CommitComparison['comparisonMode'],
    inputRevisions?: { base: string; target: string },
  ): Promise<boolean> {
    this.clearComparisonInspection();
    const request = this.detailsRequest;
    const scope = this.activeRepositoryReadScope();
    const current = () => request === this.detailsRequest && repositoryId === this.activeRepositoryId()
      && scope === this.activeRepositoryReadScope();
    const initialFileRequest = this.fileRequest;
    if (mode) this.historyComparisonRequest = request;
    this.clearWorkingTreeInspection();
    this.detailsBusy.set(true);
    this.error.set(null);
    try {
      const comparison = await load();
      if (!current()) return false;
      this.commitComparison.set(mode ? { ...comparison, comparisonMode: mode, inputRevisions } : comparison);
      const firstFile = comparison.files[0];
      if (firstFile) await this.inspectComparisonFile(firstFile);
      return current();
    } catch (error: unknown) {
      if (current()) {
        // History dialogs own their inline errors; graph inspections use the toast.
        if (mode) throw error;
        this.error.set(this.formatError(error));
      }
      return false;
    } finally {
      if (this.historyComparisonRequest === request) this.historyComparisonRequest = null;
      // Any file read started after the list request owns the busy indicator.
      // In particular, the auto-opened first file may finish while a later
      // selection is still pending.
      if (request === this.detailsRequest && initialFileRequest === this.fileRequest) this.detailsBusy.set(false);
    }
  }

  async inspectComparisonFile(file: CommitFile): Promise<void> {
    const repository = this.repository();
    const comparison = this.commitComparison();
    if (!repository || !comparison) return;
    const request = ++this.fileRequest;
    this.clearFileInsights();
    this.selectedComparisonFile.set(file.path);
    this.comparisonFileDiff.set(null);
    this.detailsBusy.set(true);
    this.error.set(null);
    try {
      const diff = this.browserPreview()
        ? (await import('./repository-preview')).createPreviewCommitFileDiff(comparison.targetOid, file)
        : comparison.workingTree
          ? await ipc.compare_commit_file_with_working_tree({
            repoId: repository.id,
            baseOid: comparison.baseOid,
            path: file.path,
            previousPath: file.previousPath,
          })
          : await ipc.compare_commit_file({
            repoId: repository.id,
            baseOid: comparison.baseOid,
            targetOid: comparison.targetOid,
            path: file.path,
            previousPath: file.previousPath,
          });
      if (
        request === this.fileRequest &&
        repository.id === this.activeRepositoryId() &&
        comparison === this.commitComparison()
      ) {
        this.comparisonFileDiff.set(diff);
      }
    } catch (error: unknown) {
      if (request === this.fileRequest) this.error.set(this.formatError(error));
    } finally {
      if (request === this.fileRequest) this.detailsBusy.set(false);
    }
  }

  clearComparisonInspection(): void {
    this.detailsRequest += 1;
    this.fileRequest += 1;
    this.commitParent.set(null);
    this.commitDetails.set(null);
    this.commitFileDiff.set(null);
    this.selectedCommitFile.set(null);
    this.commitComparison.set(null);
    this.comparisonFileDiff.set(null);
    this.selectedComparisonFile.set(null);
    this.detailsBusy.set(false);
  }

  async inspectWorkingTreeFile(path: string, staged: boolean): Promise<void> {
    const repository = this.repository();
    if (!repository) return;
    const previousPath = this.renameSourceForPath(path, staged);
    this.clearCommitInspection();
    const request = ++this.workingTreeRequest;
    this.clearFileInsights();
    this.selectedWorkingTreeFile.set(`${staged ? 'staged' : 'unstaged'}:${path}`);
    this.workingTreeFileDiff.set(null);
    this.detailsBusy.set(true);
    this.error.set(null);
    try {
      if (previousPath === null) {
        this.error.set('The original path of this rename is unavailable. Refresh or review the paths in Git.');
        return;
      }
      const diff = this.browserPreview()
        ? (await import('./repository-preview')).createPreviewWorkingTreeDiff(path, staged)
        : await ipc.inspect_working_tree_file({
          repoId: repository.id,
          path,
          staged,
          ...(previousPath === undefined ? {} : { previousPath }),
        });
      if (request === this.workingTreeRequest && repository.id === this.activeRepositoryId()
        && repository.path === this.repository()?.path) {
        this.workingTreeFileDiff.set(diff);
      }
    } catch (error: unknown) {
      if (request === this.workingTreeRequest) this.error.set(this.formatError(error));
    } finally {
      if (request === this.workingTreeRequest) this.detailsBusy.set(false);
    }
  }

  async inspectFileHistory(path: string, revision: string): Promise<void> {
    const repository = this.repository();
    if (!repository) return;
    const request = ++this.fileInsightRequest;
    this.fileHistory.set(null);
    this.fileBlame.set(null);
    this.fileInsightBusy.set(true);
    this.error.set(null);
    try {
      const history = this.browserPreview()
        ? repository.commits.slice(0, 12).map((commit) => ({
          oid: commit.oid,
          authorName: commit.authorName,
          authorEmail: commit.authorEmail,
          authoredAt: commit.authoredAt,
          subject: commit.subject,
        }))
        : await ipc.inspect_file_history({
          repoId: repository.id,
          revision,
          path,
        });
      if (request === this.fileInsightRequest && repository.id === this.activeRepositoryId()) {
        this.fileHistory.set(history);
      }
    } catch (error: unknown) {
      if (request === this.fileInsightRequest) this.error.set(this.formatError(error));
    } finally {
      if (request === this.fileInsightRequest) this.fileInsightBusy.set(false);
    }
  }

  async inspectFileBlame(path: string, revision: string): Promise<void> {
    const repository = this.repository();
    if (!repository) return;
    this.fileBlameTarget = { repoId: repository.id, path, revision };
    this.fileBlameStart.set(1);
    this.fileBlameNext.set(null);
    this.fileBlame.set(null);
    await this.loadFileBlamePage(1, true);
  }

  async inspectHistoryCommit(oid: string) {
    const repoId = this.activeRepositoryId();
    if (!repoId) throw new Error('Open a repository first.');
    return ipc.inspect_history_commit({ repoId, oid });
  }

  async inspectBlameNavigation(oid: string, path: string) {
    const repoId = this.activeRepositoryId();
    if (!repoId) throw new Error('Open a repository first.');
    return ipc.inspect_blame_navigation({ repoId, oid, path });
  }

  async resumeFileBlame(path: string, revision: string): Promise<void> {
    const target = this.fileBlameTarget;
    if (target?.repoId === this.activeRepositoryId() && target.path === path && target.revision === revision) return;
    await this.inspectFileBlame(path, revision);
  }

  async retryFileBlame(): Promise<void> {
    await this.loadFileBlamePage(this.fileBlameRequestedLine);
  }

  async loadFileBlamePage(firstLine: number, replacePending = false): Promise<void> {
    const target = this.fileBlameTarget;
    const repository = this.repository();
    if (!target || target.repoId !== repository?.id || (this.fileInsightBusy() && !replacePending)) return;
    if (!Number.isInteger(firstLine) || firstLine < 1 || firstLine > 4_294_967_195) {
      this.fileBlameError.set('Choose a positive whole line number within the file.');
      return;
    }
    this.fileBlameRequestedLine = firstLine;
    const request = ++this.fileInsightRequest;
    this.fileHistory.set(null);
    this.fileBlameError.set(null);
    this.fileInsightBusy.set(true);
    try {
      const blame = this.browserPreview()
        ? { lines: repository.commits.slice(0, 3).map((commit, index) => ({
          lineNumber: index + 1,
          oid: commit.oid,
          authorName: commit.authorName,
          authorEmail: commit.authorEmail,
          authoredAt: Math.floor(Date.parse(commit.authoredAt) / 1_000),
          summary: commit.subject,
          text: index === 0 ? `// ${target.path}` : `preview line ${index + 1}`,
          path: target.path,
        })), nextLine: null }
        : await ipc.inspect_file_blame_page({
          repoId: repository.id,
          revision: target.revision,
          path: target.path,
          firstLine,
        });
      if (request === this.fileInsightRequest && repository.id === this.activeRepositoryId() && target === this.fileBlameTarget) {
        this.fileBlame.set(blame.lines);
        this.fileBlameStart.set(firstLine);
        this.fileBlameNext.set(blame.nextLine);
      }
    } catch (error: unknown) {
      if (request === this.fileInsightRequest && target === this.fileBlameTarget && repository.id === this.activeRepositoryId()) this.fileBlameError.set(this.formatError(error));
    } finally {
      if (request === this.fileInsightRequest) this.fileInsightBusy.set(false);
    }
  }

  async createWorkspace(name: string): Promise<RepositoryWorkspace | null> {
    const normalized = name.trim();
    if (!normalized || this.workspaces().some((workspace) => workspace.name.toLocaleLowerCase() === normalized.toLocaleLowerCase())) return null;
    const workspace: RepositoryWorkspace = {
      id: this.createWorkspaceId(),
      name: normalized,
      repositoryPaths: [],
      activeRepositoryPath: null,
    };
    this.persistOpenTabs();
    this.workspaces.update((workspaces) => [...workspaces, workspace]);
    this.persistWorkspaces();
    await this.switchWorkspace(workspace.id);
    return workspace;
  }

  renameWorkspace(workspaceId: string, name: string): void {
    const normalized = name.trim();
    if (!normalized || this.workspaces().some((workspace) =>
      workspace.id !== workspaceId && workspace.name.toLocaleLowerCase() === normalized.toLocaleLowerCase())) return;
    this.workspaces.update((workspaces) => workspaces.map((workspace) =>
      workspace.id === workspaceId ? { ...workspace, name: normalized } : workspace));
    this.persistWorkspaces();
  }

  async deleteWorkspace(workspaceId: string): Promise<boolean> {
    const workspaces = this.workspaces();
    if (workspaces.length <= 1 || !workspaces.some((workspace) => workspace.id === workspaceId)) return false;
    if (workspaceId === this.activeWorkspaceId()) {
      const next = workspaces.find((workspace) => workspace.id !== workspaceId);
      if (!next) return false;
      await this.switchWorkspace(next.id);
    }
    this.workspaceRepositoryCache.delete(workspaceId);
    this.setClosedRepositories(workspaceId, []);
    for (const id of this.deferredMetadataTimers.get(workspaceId)?.keys() ?? []) {
      this.cancelDeferredMetadataTimer(id, workspaceId);
    }
    this.deferredMetadataStates.update(states => {
      if (!states.has(workspaceId)) return states;
      const next = new Map(states);
      next.delete(workspaceId);
      return next;
    });
    this.workspaces.update((items) => items.filter((workspace) => workspace.id !== workspaceId));
    this.persistWorkspaces();
    return true;
  }

  async switchWorkspace(workspaceId: string): Promise<void> {
    if (workspaceId === this.activeWorkspaceId() || this.busy()) return;
    const target = this.workspaces().find((workspace) => workspace.id === workspaceId);
    if (!target) return;

    this.persistOpenTabs();
    this.workspaceRepositoryCache.set(this.activeWorkspaceId(), this.repositories());
    this.repositoryRestoration.set(null);
    this.cancelRepositoryChangeRefreshes();
    this.workspaceVisit++;
    this.activeReadVisit.update(visit => visit + 1);
    this.activeWorkspaceId.set(workspaceId);
    this.persistWorkspaces();
    this.clearInspection();
    this.error.set(null);

    const cached = this.workspaceRepositoryCache.get(workspaceId);
    if (cached) {
      this.repositories.set(cached);
      const active = cached.find((repository) => repository.path === target.activeRepositoryPath) ?? cached[0] ?? null;
      this.setActiveRepository(active?.id ?? null);
      this.activity.set(active ? `Workspace ${target.name}` : 'Ready');
      if (active) {
        if (this.deferredMetadataPhase(active.id)) this.deferMetadataRefresh(active.id);
        else void this.refreshRepositoryInBackground(active.id);
      }
      if (!this.browserPreview()) await this.restoreRepositories();
      return;
    }

    this.repositories.set([]);
    this.setActiveRepository(null);
    if (target.repositoryPaths.length && this.browserPreview()) {
      let preview: RepositorySnapshot;
      try {
        const { createRepositoryPreview } = await import('./repository-preview');
        if (this.activeWorkspaceId() !== workspaceId || this.repositories().length) return;
        preview = createRepositoryPreview();
      } catch {
        if (this.activeWorkspaceId() === workspaceId) this.error.set('Browser sample could not load. Reload to retry.');
        return;
      }
      this.repositories.set([preview]);
      this.setActiveRepository(preview.id);
      this.activity.set(`Workspace ${target.name}`);
      this.workspaceRepositoryCache.set(workspaceId, [preview]);
      return;
    }
    if (target.repositoryPaths.length) await this.restoreRepositories();
    else this.activity.set('Ready');
    if (this.activeWorkspaceId() === workspaceId) {
      this.workspaceRepositoryCache.set(workspaceId, this.repositories());
    }
  }

  private setActiveRepository(repoId: string | null): void {
    if (this.activeRepositoryId() !== repoId) this.activeReadVisit.update(visit => visit + 1);
    this.activeRepositoryId.set(repoId);
  }

  activateRepository(repoId: string): void {
    if (this.repositories().some((repository) => repository.id === repoId)) {
      this.setActiveRepository(repoId);
      this.clearInspection();
      this.error.set(null);
      this.activity.set('Ready');
      this.persistOpenTabs();
      if (this.deferredMetadataPhase(repoId)) this.deferMetadataRefresh(repoId);
    }
  }

  closeRepository(repoId = this.activeRepositoryId()): void {
    if (!repoId) return;
    const repositories = this.repositories();
    const closingIndex = repositories.findIndex((repository) => repository.id === repoId);
    const closingRepository = repositories[closingIndex];
    if (!closingRepository) return;
    this.forgetSavedRepositoryRestorePaths([closingRepository.path]);
    // A reopened path may reuse the same ID, but not the closed session's page.
    if (this.historyRequest?.repoId === repoId) {
      this.historyRequest = null;
      this.historyLoading.set(false);
    }
    this.bumpStatusGeneration(repoId);
    this.cancelRepositoryChangeRefresh(repoId);
    const workspaceId = this.activeWorkspaceId();
    const savedIndex = this.activeWorkspace()?.repositoryPaths.indexOf(closingRepository.path) ?? -1;
    this.setClosedRepositories(workspaceId, [
      {
        path: closingRepository.path,
        savedIndex: savedIndex < 0 ? closingIndex : savedIndex,
        preview: this.browserPreview() ? closingRepository : null,
      },
      ...(this.closedRepositories().get(workspaceId) ?? []).filter(repository => repository.path !== closingRepository.path),
    ].slice(0, 10));
    const remaining = repositories.filter((repository) => repository.id !== repoId);
    this.setDeferredMetadataState(repoId, undefined);
    this.cancelDeferredMetadataTimer(repoId, this.activeWorkspaceId());
    this.repositories.set(remaining);
    if (this.activeRepositoryId() === repoId) {
      const next = remaining[Math.min(Math.max(closingIndex, 0), remaining.length - 1)] ?? null;
      this.setActiveRepository(next?.id ?? null);
      this.clearInspection();
      if (next && this.deferredMetadataPhase(next.id)) this.deferMetadataRefresh(next.id);
    }
    this.error.set(null);
    this.activity.set('Ready');
    this.persistOpenTabs({ removedPaths: new Set([closingRepository.path]) });
  }

  removeUnopenedWorkspaceRepositories(workspaceId: string, paths: readonly string[]): boolean {
    if (this.busy() || workspaceId !== this.activeWorkspaceId() || !paths.length) return false;
    const saved = new Set(this.activeWorkspace()?.repositoryPaths);
    const open = new Set(this.repositories().map(repository => repository.path));
    if (paths.some(path => !saved.has(path) || open.has(path))) return false;
    // A queued or in-flight restore must not reinsert a removed membership.
    const removedPaths = new Set(paths);
    this.forgetSavedRepositoryRestorePaths(removedPaths);
    this.persistOpenTabs({ removedPaths });
    return true;
  }

  async reopenClosedRepository(): Promise<boolean> {
    const closed = this.recentlyClosedRepository();
    if (!closed || this.busy()) return false;
    const openRepository = this.repositories().find((repository) => repository.path === closed.path);
    if (openRepository) {
      this.activateRepository(openRepository.id);
      this.forgetClosedRepository(closed.path);
      return true;
    }
    if (closed.preview && this.browserPreview()) {
      this.storeSnapshot(closed.preview, true);
      const savedOrder = this.closedTabSavedOrder(closed, closed.preview.path);
      this.orderRestoredRepositoryTabs(closed.path, closed.preview.path, savedOrder);
      this.setActiveRepository(closed.preview.id);
      this.clearInspection();
      this.remember(closed.preview.path);
      this.persistOpenTabs({ savedOrder, preserveSavedOrder: !!savedOrder });
      this.forgetClosedRepository(closed.preview.path);
      this.activity.set(`Reopened ${closed.preview.name}`);
      return true;
    }
    return (await this.openRepositoryRequest(closed.path, undefined, closed)).status === 'success';
  }

  reorderRepository(sourceId: string, targetId: string): void {
    const repositories = this.repositories();
    const reordered = reorderRepositoryTabs(repositories, sourceId, targetId);
    if (reordered === repositories) return;
    this.repositories.set([...reordered]);
    this.persistOpenTabs();
  }

  repositoryLabel(repository: Pick<RepositorySnapshot, 'path' | 'name'>): string {
    return this.repositoryAliases()[repository.path] || repository.name;
  }

  workspaceRepositoryCount(workspace: RepositoryWorkspace): number {
    if (workspace.id !== this.activeWorkspaceId()) return workspace.repositoryPaths.length;
    return Math.max(workspace.repositoryPaths.length, this.repositories().length);
  }

  pathLabel(path: string): string {
    return this.repositoryAliases()[path] || path.split(/[\\/]/).filter(Boolean).at(-1) || path;
  }

  isFavoritePath(path: string): boolean {
    return this.favoritePaths().includes(path);
  }

  toggleFavoritePath(path: string): void {
    const favorites = toggleFavoriteRepository(this.favoritePaths(), path);
    this.favoritePaths.set(favorites);
    try {
      localStorage.setItem(FAVORITE_REPOSITORIES_KEY, JSON.stringify(favorites));
    } catch {
      // Favorites remain available for this session when storage is unavailable.
    }
  }

  removeRecentPath(path: string): void {
    const paths = this.recentPaths().filter((recent) => recent !== path);
    if (paths.length === this.recentPaths().length) return;
    this.setRecentPaths(paths);
  }

  setRepositoryAlias(repoId: string, alias: string): void {
    const repository = this.repositories().find((candidate) => candidate.id === repoId);
    if (!repository) return;
    const aliases = { ...this.repositoryAliases() };
    const normalized = alias.trim();
    if (normalized) aliases[repository.path] = normalized;
    else delete aliases[repository.path];
    this.setRepositoryAliases(aliases);
  }

  private setRepositoryAliases(aliases: Record<string, string>): void {
    this.repositoryAliases.set(aliases);
    try {
      localStorage.setItem(REPOSITORY_ALIASES_KEY, JSON.stringify(aliases));
    } catch {
      // Aliases remain available for this session when storage is unavailable.
    }
  }

  dismissError(): void {
    this.error.set(null);
  }

  reportBackgroundOperationWarning(operationId: string, message: string): void {
    this.backgroundOperationWarnings.update(warnings => warnings.some(warning => warning.operationId === operationId)
      ? warnings : [...warnings, { operationId, message }]);
  }

  dismissBackgroundOperationWarning(operationId: string): void {
    this.backgroundOperationWarnings.update(warnings => warnings.filter(warning => warning.operationId !== operationId));
  }

  showWorkingTree(): void {
    this.clearCommitInspection();
  }

  clearActivityLogs(repositoryId: string | null): void {
    this.activityLogs.update((entries) => entries.filter((entry) => entry.repositoryId !== repositoryId));
  }

  async cancelActiveOperation(): Promise<void> {
    const operation = this.activeActivity();
    const operationId = operation?.operationId;
    if (!operationId || !operation.cancelable || this.cancellingOperationIds().includes(operationId)) return;
    const request = this.operations.requestCancellation(operationId);
    if (!request) return;
    try {
      const accepted = await ipc.cancel_git_operation({ operationId });
      this.operations.settleCancellation(request, accepted);
    } catch (error: unknown) {
      this.error.set(this.formatError(error));
      this.operations.settleCancellation(request, false);
    }
  }

  private async runBranchMutation<T>(operation: () => Promise<T>): Promise<T | null> {
    if (this.busy()) return null;
    this.branchMutationPending.set(true);
    try {
      return await operation();
    } finally {
      this.branchMutationPending.set(false);
    }
  }

  private async mutate<K extends RepositoryMutationCommand>(
    command: K,
    pending: string,
    done: string | ((snapshot: RepositorySnapshot, outcome: RemoteCheckoutOutcome | null) => MutationCompletion),
    ...options: MutationOptions<K>
  ): Promise<'success' | 'error' | 'cancelled' | undefined> {
    return (await this.mutateWithResult(command, pending, done, ...options))?.status;
  }

  /** Captures this mutation's failure before refreshes or later actions replace the shared error. */
  private async mutateWithResult<K extends RepositoryMutationCommand>(
    command: K,
    pending: string,
    done: string | ((snapshot: RepositorySnapshot, outcome: RemoteCheckoutOutcome | null) => MutationCompletion),
    ...options: MutationOptions<K>
  ): Promise<MutationResult | null> {
    const repo = this.repository();
    if (!repo) return null;
    return this.mutateRepositoryWithResult(repo, command, pending, done, ...options);
  }

  async mutateRepositoryWithResult<K extends RepositoryMutationCommand>(
    repo: RepositorySnapshot,
    command: K,
    pending: string,
    done: string | ((snapshot: RepositorySnapshot, outcome: RemoteCheckoutOutcome | null) => MutationCompletion),
    ...options: MutationOptions<K>
  ): Promise<MutationResult> {
    const [extra = {}, preserveConflictOnFailure = false] = options;
    const fetchRecovery = command === 'fetch_repository'
      ? this.captureFetchRecovery(repo, 'remote' in extra && typeof extra.remote === 'string' ? extra.remote : null, false)
      : command === 'fetch_branches' && 'options' in extra && (extra.options as FetchOptions).branch == null
        ? this.captureFetchRecovery(repo, (extra.options as FetchOptions).remote, true)
        : null;
    const finishHistoryBarrier = this.beginHistoryBarrier();
    const workspaceId = this.activeWorkspaceId();
    const visit = this.workspaceVisit;
    const ownsRepository = () => this.activeWorkspaceId() === workspaceId
      && this.repositories().some(repository => repository.id === repo.id && repository.path === repo.path);
    let refreshError: string | null = null;
    let recoveryRefreshError: string | null = null;
    let failureKind: string | null = null;
    let ignoreFailure: string | null = null;
    const reported: { failure: string | null } = { failure: null };
    let responseHeadOid: string | null = null;
    let preparedMerge = false;
    let fetchRecoveryGeneration: number | null = null;
    const expectedBranchRefusal = () => command === 'delete_branch' && failureKind === 'branchNotMerged'
      && 'force' in extra && extra.force === false;
    try {
      const inspectionRequest = { workingTree: this.workingTreeRequest, conflict: this.conflictRequest };
      this.bumpStatusGeneration(repo.id);
      const generation = this.statusGeneration(repo.id);
      const operation = repositoryOperationState(repo.status);
      const cancelableCommit = command === 'commit_changes' && this.systemInfo()?.commitCancellationAvailable === true
        && !('amend' in extra && extra.amend) && !('fixupTarget' in extra && extra.fixupTarget)
        && !operation.mergeInProgress && !operation.historyOperation && !operation.historyNoCommit
        && !operation.rebaseInProgress && !operation.rebaseSplit && !operation.mailPatchInProgress && !operation.bisectInProgress;
      const operationId = (cancelableCommit || this.isCancelableCommand(command)) ? crypto.randomUUID() : null;
      const result = await this.run(pending, async report => {
        let snapshot: RepositorySnapshot;
        let checkoutOutcome: RemoteCheckoutOutcome | null = null;
        let rebaseComparison: RebaseComparison | null | undefined;
        try {
          const response = await invokeCommand(command, {
            repoId: repo.id,
            ...extra,
            ...(operationId ? { operationId } : {}),
          } as CommandArgs<K>);
          if ('outcome' in response && 'snapshot' in response) {
            snapshot = response.snapshot;
            checkoutOutcome = response.outcome;
          } else if ('rebaseComparison' in response && 'snapshot' in response) {
            snapshot = response.snapshot;
            rebaseComparison = response.rebaseComparison;
          } else {
            snapshot = response;
          }
        } catch (error: unknown) {
          failureKind = this.errorKind(error);
          if (expectedBranchRefusal()) report('Safe branch deletion refused by Git');
          if (command === 'ignore_path') {
            if ((failureKind === null || !SAFE_IGNORE_FAILURES.has(failureKind)) && ownsRepository()) {
              this.bumpStatusGeneration(repo.id);
              this.clearMutationInspection(repo.id, inspectionRequest, preserveConflictOnFailure);
            }
            const reported = this.uncertainIgnoreFailure(error);
            ignoreFailure = this.formatError(reported);
            throw reported;
          }
          if ((command === 'undo_discard' || command === 'redo_discard') && this.recoveryMayHaveChanged(failureKind)) {
            if (ownsRepository()) {
              this.bumpStatusGeneration(repo.id);
              this.clearMutationInspection(repo.id, inspectionRequest, preserveConflictOnFailure);
            }
            throw this.uncertainRecoveryFailure(error, false);
          }
          throw error;
        }
        const matchingSnapshot = snapshot.id === repo.id && snapshot.path === repo.path;
        if (matchingSnapshot) {
          responseHeadOid = snapshot.headOid;
          preparedMerge = (command === 'pull_repository' || command === 'integrate_branch')
            && snapshot.headOid === repo.headOid && snapshot.status.branch === repo.status.branch
            && !repositoryOperationState(repo.status).mergeInProgress
            && repositoryOperationState(snapshot.status).mergeInProgress;
        }
        if (!ownsRepository()) {
          this.deferMetadataRefresh(repo.id, { workspaceId });
        } else if (!matchingSnapshot) {
          refreshError = 'The returned snapshot belongs to a different repository.';
          this.deferMetadataRefresh(repo.id);
        } else if (generation === this.statusGeneration(repo.id)) {
          this.storeMutationSnapshot(snapshot);
          if (fetchRecovery) fetchRecoveryGeneration = this.statusGeneration(repo.id);
        } else {
          // Reply order need not match Git's mutation order. Read current state
          // instead of replacing a newer result with this action's snapshot.
          try {
            await this.refreshMutationSnapshot(repo.id, inspectionRequest);
          } catch (error: unknown) {
            refreshError = this.formatError(error);
            this.deferMetadataRefresh(repo.id);
          }
        }
        if (ownsRepository()) this.clearMutationInspection(repo.id, inspectionRequest);
        if (command === 'ignore_path' && refreshError) {
          const error = {
            kind: 'ignoreRuleRefreshFailed',
            message: `The ignore operation completed, but the repository view could not be refreshed: ${refreshError}`,
            hint: 'Refresh the repository and inspect .gitignore and the index before retrying.',
          };
          failureKind = error.kind;
          ignoreFailure = this.formatError(error);
          throw error;
        }
        const completion = preparedMerge ? `${PREPARED_MERGE_LABEL} · ${this.pathLabel(repo.path)}`
          : typeof done === 'function' ? done(snapshot, checkoutOutcome) : done;
        if (typeof completion === 'string' && command === 'continue_rebase' && matchingSnapshot
          && rebaseComparison !== undefined && !repositoryOperationState(snapshot.status).rebaseInProgress) {
          if (rebaseComparison?.currentTip === snapshot.headOid) report(completion, rebaseComparison);
          else report(`${completion} · No captured comparison (requires a reviewed linear range of 1–50 commits on each side).`);
        } else if (typeof completion === 'string') report(completion);
        else report(completion.description, matchingSnapshot ? completion.rebaseComparison : undefined);
      }, repo.id, operationId, true, true, {
        announceFailure: () => !expectedBranchRefusal(),
        captureFailure: detail => { reported.failure = detail; },
      });
      let failure = result === 'success' ? null : ignoreFailure ?? reported.failure;
      if (result === 'error' && ownsRepository()) {
        try {
          if (this.historyLoadsInFlight.size) await Promise.all(this.historyLoadsInFlight.keys());
          await this.refreshMutationSnapshot(repo.id, inspectionRequest, preserveConflictOnFailure);
        } catch (error: unknown) {
          recoveryRefreshError = this.formatError(error);
          refreshError = recoveryRefreshError;
        }
      }
      if (command === 'ignore_path' && failure && recoveryRefreshError) {
        const detail = `${failure} Repository refresh also failed: ${recoveryRefreshError}`;
        if (this.error() === failure) this.error.set(detail);
        failure = detail;
      }
      if (result === 'success' && this.workspaceVisit === visit && fetchRecoveryGeneration === this.statusGeneration(repo.id)) {
        fetchRecovery?.();
      }
      // Fast snapshots skip untracked discovery; complete the status right away.
      if (ownsRepository()) {
        void this.refreshStatusInBackground(repo.id, true);
      }
      return { status: result, error: failure, failureKind, refreshError, preparedMerge: result === 'success' && preparedMerge,
        responseHeadOid: result === 'success' ? responseHeadOid : null };
    } finally {
      finishHistoryBarrier();
    }
  }

  /**
   * Runs an index or working-tree change that cannot move references or
   * history. The predicted status is shown immediately, and the backend
   * returns only the refreshed status instead of a full snapshot.
   */
  private async mutateWorkingTree<K extends StatusCommand>(
    command: K,
    pending: string,
    done: string,
    extra: Omit<CommandArgs<K>, 'repoId'>,
    predict?: (status: RepositoryStatus) => RepositoryStatus,
    failureHandling: 'discard' | 'recovery' | null = null,
  ): Promise<WorkingTreeMutationResult> {
    return this.changeWorkingTree(pending, done,
      repoId => invokeCommand(command, { repoId, ...extra } as CommandArgs<K>) as Promise<RepositoryStatus>, predict, failureHandling);
  }

  private async changeWorkingTree(
    pending: string,
    done: string,
    change: (repoId: string) => Promise<RepositoryStatus>,
    predict: (status: RepositoryStatus) => RepositoryStatus = status => status,
    failureHandling: 'discard' | 'recovery' | null = null,
  ): Promise<WorkingTreeMutationResult> {
    const repo = this.repository();
    if (!repo) return { succeeded: false, failureKind: null, inspectionRequest: this.workingTreeRequest };
    const repoId = repo.id;
    let inspectionRequest = this.workingTreeRequest;
    const conflictRequest = this.conflictRequest;
    this.bumpStatusGeneration(repoId);
    const generation = this.statusGeneration(repoId);
    this.storeStatus(repoId, predict(repo.status));
    this.pendingWorkingTreeMutations.set(repoId, (this.pendingWorkingTreeMutations.get(repoId) ?? 0) + 1);
    let status: RepositoryStatus | null = null;
    let failureKind: string | null = null;
    const outcome = await this.run(pending, async report => {
      try {
        status = await change(repoId);
      } catch (error: unknown) {
        failureKind = this.errorKind(error);
        const mayHaveChanged = failureHandling === 'discard' ? this.discardMayHaveChanged(failureKind)
          : failureHandling === 'recovery' && this.recoveryMayHaveChanged(failureKind);
        if (mayHaveChanged) {
          if (repoId === this.activeRepositoryId() && inspectionRequest === this.workingTreeRequest) {
            this.clearWorkingTreeInspection(conflictRequest !== this.conflictRequest);
            inspectionRequest = this.workingTreeRequest;
          }
          throw failureHandling === 'discard' ? this.uncertainDiscardFailure(error) : this.uncertainRecoveryFailure(error, false);
        }
        throw error;
      }
      // Only invalidate the inspection that existed when this change began.
      if (repoId === this.activeRepositoryId() && inspectionRequest === this.workingTreeRequest) {
        this.clearWorkingTreeInspection(conflictRequest !== this.conflictRequest);
        inspectionRequest = this.workingTreeRequest;
      }
      report(done);
    }, repoId, null, true, false);
    const result = { succeeded: outcome === 'success', failureKind, inspectionRequest };
    const statusIsCurrent = generation === this.statusGeneration(repoId);
    // Every completion invalidates older replies, including overlapping work.
    this.bumpStatusGeneration(repoId);
    const remaining = (this.pendingWorkingTreeMutations.get(repoId) ?? 1) - 1;
    if (remaining > 0) {
      // Reply order does not establish the order in which Git applied changes.
      this.pendingWorkingTreeMutations.set(repoId, remaining);
      return result;
    }
    this.pendingWorkingTreeMutations.delete(repoId);
    const current = this.repositories().find(repository => repository.id === repoId);
    const sameCheckout = current?.path === repo.path && current.headOid === repo.headOid
      && current.status.branch === repo.status.branch;
    if (status && statusIsCurrent && sameCheckout) {
      this.storeStatus(repoId, status);
      const applied = this.repositories().find(repository => repository.id === repoId)?.status;
      if (result.succeeded && applied?.branch === repo.status.branch) {
        return { ...result, confirmedStatus: applied };
      }
    } else {
      // Reconcile failures and changed contexts without overwriting newer work.
      await this.refreshStatusInBackground(repoId, true);
    }
    return result;
  }

  private statusGeneration(repoId: string): number {
    return this.statusGenerations.get(repoId) ?? 0;
  }

  private beginLiveRefresh(repoId: string): void {
    this.liveRefreshes.set(repoId, (this.liveRefreshes.get(repoId) ?? 0) + 1);
  }

  private endLiveRefresh(repoId: string): void {
    const remaining = (this.liveRefreshes.get(repoId) ?? 1) - 1;
    if (remaining > 0) this.liveRefreshes.set(repoId, remaining);
    else this.liveRefreshes.delete(repoId);
  }

  private historyGeneration(repoId: string): number {
    return this.historyGenerations.get(repoId) ?? 0;
  }

  private beginHistoryBarrier(): () => void {
    let finish!: () => void;
    const barrier = new Promise<void>((resolve) => { finish = resolve; });
    this.historyBarriers.add(barrier);
    return () => {
      this.historyBarriers.delete(barrier);
      finish();
    };
  }

  private bumpStatusGeneration(repoId: string): void {
    this.statusGenerations.set(repoId, this.statusGeneration(repoId) + 1);
  }

  private storeStatus(repoId: string, status: RepositoryStatus): void {
    this.repositories.update((repositories) => {
      const index = repositories.findIndex((candidate) => candidate.id === repoId);
      if (index < 0) return repositories;
      const candidate = repositories[index];
      const unchanged = sameRepositoryStatus(status, candidate.status);
      const worktrees = worktreesWithCurrentStatus(candidate.worktrees, status);
      if (unchanged && worktrees === candidate.worktrees) return repositories;
      const updated = [...repositories];
      updated[index] = {
        ...candidate,
        status: unchanged ? candidate.status : status,
        worktrees,
      };
      return updated;
    });
  }

  private storeMutationSnapshot(snapshot: RepositorySnapshot): void {
    const previous = this.repositories().find((repository) => repository.id === snapshot.id);
    this.bumpStatusGeneration(snapshot.id);
    this.storeSnapshot(previous
      ? { ...snapshot, status: preserveUntrackedEntries(previous.status, snapshot.status) }
      : snapshot);
  }

  private clearMutationInspection(repoId: string, request: MutationInspection, preserveConflict = false): void {
    // A completion may invalidate its original inspection, never a newer one.
    if (repoId === this.activeRepositoryId() && request.workingTree === this.workingTreeRequest) {
      this.clearWorkingTreeInspection(preserveConflict || request.conflict !== this.conflictRequest);
    }
  }

  private async refreshMutationSnapshot(repoId: string, request: MutationInspection, preserveConflict = false): Promise<void> {
    const generation = this.statusGeneration(repoId);
    const snapshot = await ipc.refresh_repository({ repoId });
    // A newer mutation or close/reopen owns the state once this read is stale.
    if (generation !== this.statusGeneration(repoId)) return;
    this.storeMutationSnapshot(snapshot);
    this.clearMutationInspection(repoId, request, preserveConflict);
  }

  private acceptOpenedRepository(snapshot: RepositorySnapshot, activity: string, report: ActivityReporter, preserveActiveTab = false): void {
    this.storeSnapshot(snapshot, true);
    if (!preserveActiveTab || !this.repository()) {
      this.setActiveRepository(snapshot.id);
      this.clearInspection();
    }
    this.remember(snapshot.path);
    this.persistOpenTabs({ preserveSavedOrder: this.incomingRepositoryLinksPending() });
    report(activity);
    this.deferMetadataRefresh(snapshot.id);
  }

  private async runRepositoryCreation(
    label: string,
    verb: 'Cloned' | 'Created',
    perform: () => Promise<RepositorySnapshot>,
    operationId: string | null,
    stillCurrent = () => true,
    preserveActiveTab = false,
  ): Promise<RepositoryCreationResult> {
    const workspaceId = this.activeWorkspaceId();
    const scope = this.activeRepositoryReadScope();
    const current = () => scope === this.activeRepositoryReadScope() && stillCurrent();
    const result: { settled?: RepositoryCreationResult; failure?: string } = {};
    const status = await this.run(label, async report => {
      if (!current()) {
        report('Repository creation was not started');
        return;
      }
      let snapshot: RepositorySnapshot;
      try { snapshot = await perform(); }
      catch (error: unknown) { result.failure = this.formatError(error); throw error; }
      if (current()) {
        this.acceptOpenedRepository(snapshot, `${verb} ${snapshot.name}`, report, preserveActiveTab);
        result.settled = { status: 'opened' };
        return;
      }
      // Native completed a real filesystem operation. Keep the destination
      // discoverable without opening a tab or touching the new view's draft.
      this.remember(snapshot.path);
      const workspace = this.workspaces().find(item => item.id === workspaceId);
      if (workspace && !workspace.repositoryPaths.includes(snapshot.path)) {
        this.workspaces.update(items => items.map(item => item.id === workspaceId
          ? { ...item, repositoryPaths: [...item.repositoryPaths, snapshot.path] } : item));
        if (this.activeWorkspaceId() === workspaceId) this.persistOpenTabs({ preserveSavedOrder: true });
        else this.persistWorkspaces();
      }
      const message = `${verb} ${snapshot.path}. ${workspace
        ? `Saved in ${workspace.name}; open it from Repository overview.`
        : 'Open it from Recent repositories.'}`;
      report(message);
      result.settled = { status: 'saved', message };
    }, null, operationId, true, true, { announceFailure: current });
    return result.settled ?? { status: status === 'error' ? 'error' : 'cancelled', error: result.failure ?? null };
  }

  // Report completion through the callback; the shared status can belong to
  // another operation by the time this action's promise resolves.
  async run(
    label: string,
    action: (report: ActivityReporter) => Promise<void>,
    repositoryId: string | null = null,
    operationId: string | null = null,
    refreshOnCancel = true,
    changesHistory = true,
    { announceFailure = true, captureFailure }: {
      announceFailure?: boolean | (() => boolean);
      captureFailure?: (detail: string) => void;
    } = {},
  ): Promise<'success' | 'error' | 'cancelled'> {
    const id = this.nextActivityId++;
    const startedAt = Date.now();
    const inspectionRequest = { workingTree: this.workingTreeRequest, conflict: this.conflictRequest };
    let description = label.replace(/…$/, '');
    const entry: ActivityLogEntry = {
      id,
      timestamp: new Date(startedAt).toISOString(),
      description,
      durationMs: null,
      status: 'running',
      repositoryId,
      detail: null,
      operationId,
      cancelable: operationId !== null,
    };
    this.activityLogs.update((entries) => [
      ...entries,
      entry,
    ].slice(-250));
    this.operations.start(id, repositoryId, operationId);
    this.error.set(null);
    this.activity.set(label);
    let rebaseComparison: RebaseComparison | undefined;
    const report: ActivityReporter = (message, comparison) => {
      description = message;
      rebaseComparison = comparison;
      this.activity.set(message);
    };
    const finishHistoryBarrier = changesHistory ? this.beginHistoryBarrier() : null;
    try {
      if (changesHistory && this.historyLoadsInFlight.size) await Promise.all(this.historyLoadsInFlight.keys());
      await action(report);
      this.finishActivity(id, 'success', description, startedAt, null, rebaseComparison);
      return 'success';
    } catch (error: unknown) {
      const shouldAnnounceFailure = typeof announceFailure === 'function' ? announceFailure() : announceFailure;
      const cancelled = this.isOperationCancelled(error);
      let detail = this.formatError(error);
      if (cancelled && repositoryId && refreshOnCancel) {
        const finishRecoveryBarrier = changesHistory ? null : this.beginHistoryBarrier();
        try {
          if (!changesHistory && this.historyLoadsInFlight.size) await Promise.all(this.historyLoadsInFlight.keys());
          await this.refreshMutationSnapshot(repositoryId, inspectionRequest);
          this.activity.set('Operation canceled; repository state refreshed');
        } catch (refreshError: unknown) {
          detail += ` Repository refresh also failed: ${this.formatError(refreshError)}`;
          if (shouldAnnounceFailure) {
            captureFailure?.(detail);
            this.error.set(detail);
          }
          this.activity.set('Operation canceled; repository refresh failed');
        } finally {
          finishRecoveryBarrier?.();
        }
      } else {
        if (shouldAnnounceFailure) {
          captureFailure?.(detail);
          this.error.set(detail);
        }
        this.activity.set(cancelled ? 'Operation canceled' : 'Operation failed');
      }
      const status = cancelled ? 'cancelled' : 'error';
      this.finishActivity(id, status, label.replace(/…$/, ''), startedAt, detail);
      return status;
    } finally {
      this.operations.complete(id);
      finishHistoryBarrier?.();
    }
  }

  private finishActivity(
    id: number,
    status: Exclude<ActivityLogEntry['status'], 'running'>,
    description: string,
    startedAt: number,
    detail: string | null,
    rebaseComparison?: RebaseComparison,
  ): void {
    this.activityLogs.update((entries) => entries.map((entry) => entry.id === id ? {
      ...entry,
      description,
      durationMs: Date.now() - startedAt,
      status,
      detail,
      ...(rebaseComparison ? { rebaseComparison } : {}),
    } : entry));
  }

  private setHistoryUndone(repoId: string, entry: OperationHistoryEntry, undone: boolean): void {
    this.operationHistory.update((history) => {
      // A late replay must not toggle an entry recorded while it was pending.
      return history[repoId] === entry ? { ...history, [repoId]: { ...entry, undone } } : history;
    });
  }

  private clearHistoryEntry(repoId: string, entry: OperationHistoryEntry | undefined): void {
    if (!entry) return;
    this.operationHistory.update(history => {
      if (history[repoId] !== entry) return history;
      const updated = { ...history };
      delete updated[repoId];
      return updated;
    });
  }

  private matchesDiscardHistory(
    entry: OperationHistoryEntry | undefined,
    id: string,
    affectedToolbar: boolean,
  ): entry is Extract<OperationHistoryEntry, { kind: 'discard' }> {
    return entry?.kind === 'discard' && (entry.recoveryId ? entry.recoveryId === id : affectedToolbar);
  }

  private errorAffectedToolbar(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'affectedToolbar' in error && error.affectedToolbar === true;
  }

  private recoveryMayInvalidateHistory(kind: string | null): boolean {
    return kind === 'discardRecoveryRecordFailed' || kind === 'discardRecoveryFailedWithRecovery'
      || kind === 'discardRecoveryRefreshFailed' || kind === 'discardRecoveryStateChanged'
      || kind === 'discardToolbarRecoveryUnavailable' || kind === 'discardRecoveryMissing'
      || kind === 'discardRecoveryChanged' || this.recoveryOutcomeUnknown(kind);
  }

  private discardMayHaveChanged(kind: string | null): boolean {
    return kind === null || !SAFE_DISCARD_FAILURES.has(kind);
  }

  private recoveryOutcomeUnknown(kind: string | null): boolean {
    return kind === null || !KNOWN_RECOVERY_FAILURES.has(kind);
  }

  private recoveryMayHaveChanged(kind: string | null): boolean {
    return kind === 'discardRecoveryRecordFailed' || kind === 'discardRecoveryFailedWithRecovery'
      || kind === 'discardRecoveryRefreshFailed' || this.recoveryOutcomeUnknown(kind);
  }

  private uncertainDiscardFailure(error: unknown): unknown {
    const kind = this.errorKind(error);
    if (kind === 'discardFailedWithRecovery' || kind === 'discardRefreshFailed') return error;
    return {
      kind: kind ?? 'discardOutcomeUncertain',
      message: this.formatError(error),
      hint: 'The working tree may have changed. Refresh it and review discarded-change recovery before retrying.',
    };
  }

  private uncertainRecoveryFailure(error: unknown, removal: boolean): unknown {
    const kind = this.errorKind(error);
    if (!this.recoveryOutcomeUnknown(kind)) return error;
    return {
      kind: kind ?? 'discardRecoveryOutcomeUncertain',
      message: this.formatError(error),
      hint: removal
        ? 'The recovery capture may already have been removed. Refresh Recovery History before retrying.'
        : 'The recovery action may have changed files or recovery state. Refresh the repository and review Recovery History before retrying.',
    };
  }

  private uncertainIgnoreFailure(error: unknown): unknown {
    const kind = this.errorKind(error);
    if (kind && (SAFE_IGNORE_FAILURES.has(kind) || REPORTED_IGNORE_FAILURES.has(kind))) return error;
    return {
      kind: 'ignoreOutcomeUncertain',
      message: 'The ignore operation could not be confirmed.',
      hint: `The .gitignore file or Git index may have changed. Refresh the repository and inspect both before retrying. Details: ${this.formatError(error)}`,
    };
  }

  private recordDiscard(repoId: string, label: string, recoveryId?: string): void {
    this.operationHistory.update((history) => ({
      ...history,
      [repoId]: { kind: 'discard', label, undone: false, recoveryId },
    }));
  }

  // Completion belongs to the originating repository, not the active tab.
  // Callers check the mutation outcome; the shared error toast is independent.
  private recordCheckout(
    repoId: string | undefined,
    beforeBranch: string | null | undefined,
  ): void {
    const afterBranch = this.repositories().find(repository => repository.id === repoId)?.status.branch;
    const entry = createCheckoutHistoryEntry(beforeBranch, afterBranch);
    if (!repoId || !entry) return;
    this.operationHistory.update((history) => ({
      ...history,
      [repoId]: entry,
    }));
  }

  private recordHeadChange(
    repoId: string | undefined,
    beforeOid: string | null | undefined,
    label: string,
    afterOid = this.repositories().find(repository => repository.id === repoId)?.headOid,
  ): void {
    const entry = createHeadHistoryEntry(beforeOid, afterOid, label);
    if (!repoId || !entry) return;
    this.operationHistory.update((history) => ({ ...history, [repoId]: entry }));
  }

  private clearInspection(): void {
    this.clearCommitInspection();
    this.clearWorkingTreeInspection();
    this.clearFileInsights();
  }

  private clearCommitInspection(): void {
    this.detailsRequest += 1;
    this.fileRequest += 1;
    this.commitParent.set(null);
    this.commitDetails.set(null);
    this.inspectedStashReference.set(null);
    this.commitFileDiff.set(null);
    this.selectedCommitFile.set(null);
    this.commitComparison.set(null);
    this.comparisonFileDiff.set(null);
    this.selectedComparisonFile.set(null);
    this.detailsBusy.set(false);
  }

  private clearWorkingTreeInspection(preserveConflict = false): void {
    this.workingTreeRequest += 1;
    this.workingTreeFileDiff.set(null);
    this.selectedWorkingTreeFile.set(null);
    if (!preserveConflict) this.closeConflict();
    this.detailsBusy.set(false);
  }

  private clearFileInsights(): void {
    this.fileInsightRequest += 1;
    this.fileHistory.set(null);
    this.fileBlame.set(null);
    this.fileBlameTarget = null;
    this.fileBlameStart.set(1);
    this.fileBlameNext.set(null);
    this.fileBlameError.set(null);
    this.fileInsightBusy.set(false);
  }

  formatError(error: unknown): string {
    const payload = error as { message?: string; hint?: string | null };
    return [payload?.message ?? String(error), payload?.hint].filter(Boolean).join(' ');
  }

  private errorKind(error: unknown): string | null {
    return typeof error === 'object' && error !== null && 'kind' in error && typeof error.kind === 'string'
      ? error.kind
      : null;
  }

  private isOperationCancelled(error: unknown): boolean {
    return typeof error === 'object'
      && error !== null
      && 'kind' in error
      && error.kind === 'operationCancelled';
  }

  private isCancelableCommand(command: string): boolean {
    return [
      'fetch_repository',
      'sync_checkout_remote_branch',
      'fetch_branches',
      'pull_repository',
      'push_repository',
      'force_push_repository',
      'publish_branch',
      'apply_identity_scope',
      'lfs_pull',
      'lfs_fetch_object',
      'lfs_checkout_object',
      'lfs_prune',
      'lfs_prune_objects',
      'update_submodule',
      'update_all_submodules',
      'transport_reference',
      'rename_reference',
      'add_submodule',
      'initialize_submodule',
      'initialize_all_submodules',
    ].includes(command);
  }

  private remember(path: string, retiredPath?: string): void {
    const existing = this.repositoryAliases();
    if (retiredPath && existing[retiredPath]) {
      const aliases = { ...existing };
      aliases[path] ||= aliases[retiredPath];
      delete aliases[retiredPath];
      this.setRepositoryAliases(aliases);
    }
    this.setRecentPaths([path, ...this.recentPaths().filter(recent => recent !== path && recent !== retiredPath)].slice(0, 8));
  }

  private setRecentPaths(paths: string[]): void {
    this.recentPaths.set(paths);
    try {
      localStorage.setItem(RECENTS_KEY, JSON.stringify(paths));
    } catch {
      // Repository access must keep working when WebView storage is unavailable.
    }
  }

  private forgetClosedRepository(path: string): void {
    const workspaceId = this.activeWorkspaceId();
    const history = this.closedRepositories().get(workspaceId);
    if (history?.some(repository => repository.path === path)) {
      this.setClosedRepositories(workspaceId, history.filter(repository => repository.path !== path));
    }
  }

  private setClosedRepositories(workspaceId: string, history: readonly ClosedRepository[]): void {
    this.closedRepositories.update(previous => {
      if (!history.length && !previous.has(workspaceId)) return previous;
      const next = new Map(previous);
      if (history.length) next.set(workspaceId, history);
      else next.delete(workspaceId);
      return next;
    });
  }

  private closedTabSavedOrder(closed: ClosedRepository, resolved: string): string[] | undefined {
    const saved = this.activeWorkspace()?.repositoryPaths ?? [];
    if (saved.includes(closed.path) || saved.includes(resolved)) return undefined;
    const ordered = [...saved];
    ordered.splice(Math.min(closed.savedIndex, ordered.length), 0, closed.path);
    return ordered;
  }

  private async restoreRepositories(initialStartup = false): Promise<void> {
    const workspace = this.activeWorkspace();
    const loaded = new Set(this.repositories().map(repository => repository.path));
    const paths = workspace?.repositoryPaths.filter(path => !loaded.has(path)) ?? [];
    if (!workspace || !paths.length) return;
    const restoration: RepositoryRestoration = {
      workspaceId: workspace.id,
      paths: signal<ReadonlyMap<string, SavedRepositoryRestorePhase>>(new Map(paths.map(path => [path, 'opening']))),
    };
    this.repositoryRestoration.set(restoration);

    // Serve the current/active tab first. The other saved tabs remain durable
    // intent while their native reads are deferred; a cache hit isn't completion.
    if (!this.repository()) {
      const activePath = workspace.activeRepositoryPath;
      const ordered = activePath && restoration.paths().has(activePath)
        ? [activePath, ...paths.filter(path => path !== activePath)] : paths;
      const activityId = this.nextActivityId++;
      this.operations.start(activityId, null, null);
      this.activity.set('Restoring active repository…');
      const finishHistoryBarrier = this.beginHistoryBarrier();
      try {
        if (initialStartup && this.historyLoadsInFlight.size) await Promise.all(this.historyLoadsInFlight.keys());
        for (const path of ordered) {
          if (!this.ownsRepositoryRestoration(restoration)) return;
          if (await this.restoreSavedRepository(restoration, path, initialStartup ? 'startup-active' : 'workspace-active')) break;
        }
        if (!this.ownsRepositoryRestoration(restoration)) return;
        this.activity.set('Ready');
      } finally {
        this.operations.complete(activityId);
        finishHistoryBarrier();
      }
    }
    if (!this.ownsRepositoryRestoration(restoration)) return;
    if (this.incomingRepositoryLinksPending() || ![...restoration.paths().values()].includes('opening')) {
      await this.restoreRepositoryTabs(restoration);
    } else {
      this.restoreRepositoryTabsWhenIdle(restoration);
    }
  }

  private ownsRepositoryRestoration(restoration: RepositoryRestoration): boolean {
    return this.repositoryRestoration() === restoration && this.activeWorkspaceId() === restoration.workspaceId;
  }

  private forgetSavedRepositoryRestorePaths(paths: Iterable<string>): void {
    const restoration = this.repositoryRestoration();
    if (!restoration || !this.ownsRepositoryRestoration(restoration)) return;
    restoration.paths.update(current => {
      let next: Map<string, SavedRepositoryRestorePhase> | undefined;
      for (const path of paths) {
        if (current.has(path)) (next ??= new Map(current)).delete(path);
      }
      return next ?? current;
    });
  }

  private restoreRepositoryTabsWhenIdle(restoration: RepositoryRestoration): void {
    if (!this.ownsRepositoryRestoration(restoration)) return;
    if (typeof window === 'undefined') {
      void this.restoreRepositoryTabs(restoration);
      return;
    }
    window.setTimeout(() => {
      if (!this.ownsRepositoryRestoration(restoration)) return;
      if (this.busy() || this.liveRefreshes.size || this.backgroundFetchBusy()) {
        this.restoreRepositoryTabsWhenIdle(restoration);
        return;
      }
      void this.restoreRepositoryTabs(restoration);
    }, 3_000);
  }

  private async restoreSavedRepository(
    restoration: RepositoryRestoration, path: string, phase: SavedRepositoryOpenPhase = 'deferred-tab',
  ): Promise<boolean> {
    if (!this.ownsRepositoryRestoration(restoration) || restoration.paths().get(path) !== 'opening') return false;
    if (this.repositories().some(repository => repository.path === path)) {
      this.forgetSavedRepositoryRestorePaths([path]);
      return true;
    }
    const initialStartup = phase === 'startup-active';
    let snapshot: RepositorySnapshot;
    try {
      if (initialStartup) {
        // Only retain the latest attempt, even if several saved paths are missing.
        performance.clearMarks('gk:startup:repository-open-start');
        performance.mark('gk:startup:repository-open-start');
      }
      // The active saved checkout already has an owned metadata refresh,
      // including on a first visit to a saved workspace.
      const options = phase === 'deferred-tab' ? { path } : { path, deferLfsAvailability: true };
      const pendingHistory = phase === 'workspace-active' ? [...new Set(this.historyLoadsInFlight.values())] : [];
      if (pendingHistory.length) {
        try {
          snapshot = await ipc.open_repository({ ...options, deferForHistoryRepoIds: pendingHistory });
        } catch (error: unknown) {
          if (this.errorKind(error) !== 'repositoryOpenHistoryPending') throw error;
          // Native resolves aliases to the same session before allowing a
          // cursor reset. The caller's barrier keeps new pages from starting.
          await Promise.all(this.historyLoadsInFlight.keys());
          if (!this.ownsRepositoryRestoration(restoration) || restoration.paths().get(path) !== 'opening') return false;
          snapshot = await ipc.open_repository(options);
        }
      } else {
        snapshot = await ipc.open_repository(options);
      }
      if (initialStartup) performance.mark('gk:startup:repository-open-ready');
    } catch {
      if (this.ownsRepositoryRestoration(restoration) && restoration.paths().get(path) === 'opening') {
        restoration.paths.update(paths => new Map(paths).set(path, 'failed'));
      }
      return false;
    }
    // A workspace can be visited again while an earlier read is in flight.
    // Explicit tab closure can also revoke this exact pending path.
    if (!this.ownsRepositoryRestoration(restoration) || restoration.paths().get(path) !== 'opening') return false;
    this.forgetSavedRepositoryRestorePaths([path, snapshot.path]);
    if (!this.repositories().some(repository => repository.id === snapshot.id)) {
      this.storeSnapshot(snapshot, true);
      this.orderRestoredRepositoryTabs(path, snapshot.path);
      this.setDeferredMetadataState(snapshot.id, 'loading');
    }
    if (!this.repository()) {
      this.setActiveRepository(snapshot.id);
      if (initialStartup) {
        performance.mark('gk:startup:repository-active');
        if (snapshot.status.filesUnscanned) {
          this.startupStatusTrace = {
            repositoryId: snapshot.id, visit: this.workspaceVisit, scope: this.activeCheckoutScope(), phases: new Set(),
          };
        }
      }
      this.deferMetadataRefresh(snapshot.id);
    }
    this.persistOpenTabs({ canonical: { requested: path, resolved: snapshot.path } });
    return true;
  }

  private orderRestoredRepositoryTabs(requested: string, resolved: string, saved: readonly string[] = this.activeWorkspace()?.repositoryPaths ?? []): void {
    const ranks = new Map(saved.map((path, index) => [path, index]));
    const requestedRank = ranks.get(requested);
    if (requestedRank === undefined) return;
    ranks.set(resolved, Math.min(requestedRank, ranks.get(resolved) ?? saved.length));
    this.repositories.update(repositories => [...repositories].sort((left, right) =>
      (ranks.get(left.path) ?? saved.length) - (ranks.get(right.path) ?? saved.length)));
  }

  private async restoreRepositoryTabs(restoration: RepositoryRestoration): Promise<void> {
    if (!this.ownsRepositoryRestoration(restoration)) return;
    if (![...restoration.paths().values()].includes('opening')) {
      if (!restoration.paths().size) this.repositoryRestoration.set(null);
      return;
    }
    const finishHistoryBarrier = this.beginHistoryBarrier();
    try {
      if (this.historyLoadsInFlight.size) await Promise.all(this.historyLoadsInFlight.keys());
      for (const path of restoration.paths().keys()) {
        if (!this.ownsRepositoryRestoration(restoration)) return;
        await this.restoreSavedRepository(restoration, path);
      }
      // Failed paths remain reviewable for this visit until opened, replaced
      // or removed. No pending read is kept alive to display them.
      if (this.ownsRepositoryRestoration(restoration) && !restoration.paths().size) {
        this.repositoryRestoration.set(null);
      }
    } finally {
      finishHistoryBarrier();
    }
  }

  private persistOpenTabs({ removedPaths, canonical, savedOrder, preserveSavedOrder = false }: {
    removedPaths?: ReadonlySet<string>;
    canonical?: { requested: string; resolved: string };
    savedOrder?: readonly string[];
    preserveSavedOrder?: boolean;
  } = {}): void {
    const loadedPaths = this.repositories().map((repository) => repository.path);
    const savedPaths = [...new Set((savedOrder ?? this.activeWorkspace()?.repositoryPaths ?? [])
      .filter(path => !removedPaths?.has(path))
      .map(path => canonical && path === canonical.requested ? canonical.resolved : path))];
    let repositoryPaths: string[];
    if (preserveSavedOrder) {
      repositoryPaths = [...new Set([...savedPaths, ...loadedPaths])];
    } else {
      // Preserve unloaded intent after restoration settles, while reflecting
      // the live tab order in the slots that already hold open repositories.
      const loaded = new Set(loadedPaths);
      let index = 0;
      repositoryPaths = savedPaths.map(path => loaded.has(path) ? loadedPaths[index++] : path);
      repositoryPaths.push(...loadedPaths.slice(index));
    }
    const activeRepositoryPath = this.repository()?.path ?? null;
    const workspaceId = this.activeWorkspaceId();
    this.workspaceRepositoryCache.set(workspaceId, this.repositories());
    this.workspaces.update((workspaces) => workspaces.map((workspace) => workspace.id === workspaceId
      ? { ...workspace, repositoryPaths, activeRepositoryPath }
      : workspace));
    try {
      this.persistWorkspaces();
      localStorage.setItem(OPEN_TABS_KEY, JSON.stringify(repositoryPaths));
      if (activeRepositoryPath) localStorage.setItem(ACTIVE_PATH_KEY, activeRepositoryPath);
      else localStorage.removeItem(ACTIVE_PATH_KEY);
    } catch {
      // Tabs remain usable when WebView storage is unavailable.
    }
  }

  retryRepositoryMetadata(): void {
    const id = this.activeRepositoryId();
    if (id && this.repositoryMetadataState() === 'failed') this.deferMetadataRefresh(id, { delay: 0 });
  }

  private deferredMetadataPhase(repositoryId: string, workspaceId = this.activeWorkspaceId()): DeferredMetadataPhase | undefined {
    return this.deferredMetadataStates().get(workspaceId)?.get(repositoryId);
  }

  private setDeferredMetadataState(repositoryId: string, phase: DeferredMetadataPhase | undefined, workspaceId = this.activeWorkspaceId()): void {
    this.deferredMetadataStates.update(states => {
      const previous = states.get(workspaceId);
      if (previous?.get(repositoryId) === phase) return states;
      const scoped = new Map(previous);
      if (phase) scoped.set(repositoryId, phase);
      else scoped.delete(repositoryId);
      const next = new Map(states);
      if (scoped.size) next.set(workspaceId, scoped);
      else next.delete(workspaceId);
      return next;
    });
  }

  private cancelDeferredMetadataTimer(repositoryId: string, workspaceId: string): void {
    const timers = this.deferredMetadataTimers.get(workspaceId);
    const timer = timers?.get(repositoryId);
    if (!timers || timer === undefined) return;
    this.startupStatusTimerProbes?.get(timer)?.('cancel');
    this.startupStatusTimerProbes?.delete(timer);
    window.clearTimeout(timer);
    timers.delete(repositoryId);
    if (!timers.size) this.deferredMetadataTimers.delete(workspaceId);
  }

  markStartupWorkingTreeWindow(phase: 'file-window-start' | 'file-window-ready'): void {
    const trace = this.startupStatusTrace;
    if (!trace?.phases.has('snapshot-published') || trace.phases.has(phase)) return;
    const repositoryId = this.activeRepositoryId();
    if (repositoryId) this.markStartupStatus(repositoryId, phase);
  }

  /** Scope delayed renderer observations to the original startup checkout visit. */
  startupFileRowProbe(): ((phase: 'file-row-after-render' | 'file-row-next-frame') => void) | null {
    const trace = this.startupStatusTrace;
    if (!trace?.phases.has('snapshot-published') || trace.phases.has('file-row-after-render')
      || trace.repositoryId !== this.activeRepositoryId() || trace.visit !== this.workspaceVisit) return null;
    return phase => {
      if (this.startupStatusTrace === trace && this.activeRepositoryId() === trace.repositoryId) {
        this.markStartupStatus(trace.repositoryId, phase);
      }
    };
  }

  private markStartupStatus(repositoryId: string, phase: StartupStatusPhase): void {
    const trace = this.startupStatusTrace;
    if (!trace || trace.repositoryId !== repositoryId || trace.visit !== this.workspaceVisit
      || trace.phases.has(phase)) return;
    trace.phases.add(phase);
    performance.mark(`gk:startup:status-${phase}`);
  }

  private deferMetadataRefresh(repositoryId: string, options: { workspaceId?: string; delay?: number } = {}): void {
    const { workspaceId = this.activeWorkspaceId() } = options;
    const active = workspaceId === this.activeWorkspaceId();
    const repositories = active ? this.repositories() : this.workspaceRepositoryCache.get(workspaceId);
    const candidate = repositories?.find(repository => repository.id === repositoryId);
    if (!candidate) return;
    // Let the first graph paint before starting native work, but don't hold
    // back the active checkout's first authoritative file list for a second.
    // Background updates to an already usable checkout retain the longer delay.
    const delay = options.delay ?? (active && this.activeRepositoryId() === repositoryId
      && candidate.status.filesUnscanned ? 150 : 1_200);
    this.setDeferredMetadataState(repositoryId, 'loading', workspaceId);
    if (!active || typeof window === 'undefined') return;
    const timers = this.deferredMetadataTimers.get(workspaceId) ?? new Map<string, number>();
    if (timers.has(repositoryId)) return;
    this.markStartupStatus(repositoryId, 'timer-scheduled');
    const startup = this.startupStatusTrace;
    const probe = startup?.repositoryId === repositoryId && startup.visit === this.workspaceVisit
      ? armStartupStatusTimerProbe(delay) : undefined;
    const timer = window.setTimeout(async () => {
      if (probe) {
        probe('entry');
        // The timer is retiring itself after delivery, not being cancelled.
        this.startupStatusTimerProbes?.delete(timer);
      }
      this.cancelDeferredMetadataTimer(repositoryId, workspaceId);
      const repository = this.repository();
      if (this.activeWorkspaceId() !== workspaceId || repository?.id !== repositoryId
        || this.deferredMetadataPhase(repositoryId, workspaceId) !== 'loading') {
        probe?.('stale');
        return;
      }
      this.markStartupStatus(repositoryId, 'timer-fired');
      const trace = this.startupStatusTrace;
      const early = this.systemInfo()?.experimentalEarlyStatus && trace?.repositoryId === repositoryId
        && trace.visit === this.workspaceVisit && trace.scope === this.activeCheckoutScope()
        && !trace.attempted && repository.status.filesUnscanned && !!repository.headOid;
      const blockedBy = this.liveRefreshes.has(repositoryId) ? 'live-refresh'
        : this.busy() ? 'busy'
        : this.detailsBusy() ? 'details'
        : !early && this.historyLoading() ? 'history'
        : this.changesLoading() ? 'changes'
        : this.backgroundFetchBusy() ? 'fetch' : null;
      if (blockedBy) {
        probe?.('rearm', blockedBy);
        this.deferMetadataRefresh(repositoryId, { workspaceId });
        return;
      }
      if (early && trace && repository.headOid) {
        probe?.('early-status');
        trace.attempted = true;
        const outcome = await this.readEarlyStartupStatus(repository, repository.headOid, trace);
        if (outcome !== 'failed') {
          if (this.activeWorkspaceId() === workspaceId && this.activeRepositoryId() === repositoryId) {
            this.deferMetadataRefresh(repositoryId, { workspaceId });
          }
          return;
        }
      }
      const visit = this.workspaceVisit;
      const generation = this.statusGeneration(repositoryId);
      probe?.('metadata');
      const refreshed = await this.refreshRepositoryInBackground(repositoryId);
      if (!refreshed && this.workspaceVisit === visit && this.activeRepositoryId() === repositoryId
        && this.repository()?.path === repository.path && this.statusGeneration(repositoryId) === generation
        && this.deferredMetadataPhase(repositoryId, workspaceId) === 'loading'
        && !this.deferredMetadataTimers.get(workspaceId)?.has(repositoryId)) {
        this.setDeferredMetadataState(repositoryId, 'failed', workspaceId);
      }
    }, delay);
    if (probe) (this.startupStatusTimerProbes ??= new Map()).set(timer, probe);
    timers.set(repositoryId, timer);
    this.deferredMetadataTimers.set(workspaceId, timers);
  }

  private async readEarlyStartupStatus(repository: RepositorySnapshot, headOid: string, trace: StartupStatusTrace):
    Promise<'published' | 'stale' | 'failed'> {
    const repositoryId = repository.id, generation = this.statusGeneration(repositoryId);
    const current = () => trace.scope === this.activeCheckoutScope() && trace.visit === this.workspaceVisit
      && this.statusGeneration(repositoryId) === generation && this.repository()?.status.filesUnscanned
      && !this.busy() && this.backgroundFetchRepositoryId() !== repositoryId
      && !this.pendingWorkingTreeMutations.has(repositoryId);
    this.beginLiveRefresh(repositoryId);
    this.markStartupStatus(repositoryId, 'refresh-begin');
    this.markStartupStatus(repositoryId, 'ipc-dispatch');
    try {
      const status = await ipc.refresh_repository_status({ repoId: repositoryId,
        startupCheckout: { headOid, branch: repository.status.branch },
      });
      if (!current()) return 'stale';
      if (status.filesUnscanned || status.branch !== repository.status.branch) return 'failed';
      this.markStartupStatus(repositoryId, 'ipc-ready');
      trace.earlyGeneration = generation;
      this.storeStatus(repositoryId, status);
      this.markStartupStatus(repositoryId, 'snapshot-published');
      return 'published';
    } catch {
      return current() ? 'failed' : 'stale';
    } finally {
      this.endLiveRefresh(repositoryId);
    }
  }

  private async storeRefreshedSnapshot(snapshot: RepositorySnapshot, current = () => true): Promise<boolean> {
    const previous = this.repositories().find((repository) => repository.id === snapshot.id);
    if (!current() || !previous || previous.path !== snapshot.path) return false;
    const workspace = this.activeWorkspaceId();
    const visit = this.workspaceVisit;
    const generation = this.statusGeneration(snapshot.id);
    // Metadata snapshots omit untracked discovery. Keep known entries visible
    // until the asynchronous status scan can discover additions and removals.
    this.storeSnapshot({ ...snapshot, status: preserveUntrackedEntries(previous.status, snapshot.status) });
    const refreshed = await this.refreshStatus(snapshot.id, true, false, current);
    if (refreshed && current() && this.workspaceVisit === visit && this.statusGeneration(snapshot.id) === generation
      && this.repositories().some(repository => repository.id === snapshot.id && repository.path === snapshot.path)) {
      this.setDeferredMetadataState(snapshot.id, undefined, workspace);
    }
    return refreshed;
  }

  private storeSnapshot(snapshot: RepositorySnapshot, addIfMissing = false): void {
    const worktrees = worktreesWithCurrentStatus(snapshot.worktrees, snapshot.status);
    if (worktrees !== snapshot.worktrees) snapshot = { ...snapshot, worktrees };
    if (addIfMissing || this.repositories().some((repository) => repository.id === snapshot.id)) {
      this.historyGenerations.set(snapshot.id, this.historyGeneration(snapshot.id) + 1);
    }
    this.repositories.update((repositories) => {
      const index = repositories.findIndex((repository) => repository.id === snapshot.id);
      if (index < 0) return addIfMissing ? [...repositories, snapshot] : repositories;
      const previous = repositories[index];
      // Preserve collection identities when a refresh reports the same graph.
      // Angular can then skip history layout work for status-only updates.
      snapshot = {
        ...snapshot,
        commits: reconcileCommitHistory(previous.commits, snapshot.commits),
        branches: sameItems(
          previous.branches,
          snapshot.branches,
          (branch) => `${branch.fullName}\0${branch.oid}\0${branch.current}\0${branch.upstream ?? ''}\0${branch.tracking ?? ''}`,
        ) ? previous.branches : snapshot.branches,
        remotes: sameItems(
          previous.remotes,
          snapshot.remotes,
          (remote) => `${remote.name}\0${remote.fetchUrl}\0${remote.pushUrl}`,
        ) ? previous.remotes : snapshot.remotes,
        stashes: sameItems(
          previous.stashes,
          snapshot.stashes,
          (stash) => `${stash.reference}\0${stash.oid}\0${stash.message}`,
        ) ? previous.stashes : snapshot.stashes,
      };
      const updated = [...repositories];
      updated[index] = snapshot;
      return updated;
    });
  }

  private readRecents(): string[] {
    return this.readStringArray(RECENTS_KEY);
  }

  private persistWorkspaces(): void {
    try {
      localStorage.setItem(WORKSPACES_KEY, JSON.stringify(this.workspaces()));
      localStorage.setItem(ACTIVE_WORKSPACE_KEY, this.activeWorkspaceId());
    } catch {
      // Workspace changes remain available for this session.
    }
  }

  private readWorkspaces(): RepositoryWorkspace[] {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(WORKSPACES_KEY) ?? 'null');
      if (Array.isArray(value)) {
        const workspaces = value.flatMap((candidate): RepositoryWorkspace[] => {
          if (!candidate || typeof candidate !== 'object') return [];
          const workspace = candidate as Partial<RepositoryWorkspace>;
          if (typeof workspace.id !== 'string' || !workspace.id
            || typeof workspace.name !== 'string' || !workspace.name.trim()
            || !Array.isArray(workspace.repositoryPaths)
            || !workspace.repositoryPaths.every((path) => typeof path === 'string')
            || (workspace.activeRepositoryPath !== null && typeof workspace.activeRepositoryPath !== 'string')) {
            return [];
          }
          const repositoryPaths = [...new Set(workspace.repositoryPaths)];
          return [{
            id: workspace.id,
            name: workspace.name.trim(),
            repositoryPaths,
            activeRepositoryPath: repositoryPaths.includes(workspace.activeRepositoryPath ?? '')
              ? workspace.activeRepositoryPath ?? null
              : repositoryPaths[0] ?? null,
          }];
        });
        if (workspaces.length) return workspaces;
      }
    } catch {
      // Migrate the legacy single-workspace tab state below.
    }
    const repositoryPaths = this.readStringArray(OPEN_TABS_KEY);
    const activeRepositoryPath = this.readStorage(ACTIVE_PATH_KEY);
    return [{
      id: DEFAULT_WORKSPACE_ID,
      name: 'Default',
      repositoryPaths,
      activeRepositoryPath: activeRepositoryPath && repositoryPaths.includes(activeRepositoryPath)
        ? activeRepositoryPath
        : repositoryPaths[0] ?? null,
    }];
  }

  private readActiveWorkspaceId(workspaces: readonly RepositoryWorkspace[]): string {
    const stored = this.readStorage(ACTIVE_WORKSPACE_KEY);
    return workspaces.some((workspace) => workspace.id === stored) ? stored! : workspaces[0].id;
  }

  private createWorkspaceId(): string {
    try {
      return crypto.randomUUID();
    } catch {
      return `workspace-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    }
  }

  private readFavorites(): string[] {
    return this.readStringArray(FAVORITE_REPOSITORIES_KEY);
  }

  private readAliases(): Record<string, string> {
    try {
      const value = JSON.parse(localStorage.getItem(REPOSITORY_ALIASES_KEY) ?? '{}');
      if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
      return Object.fromEntries(
        Object.entries(value).filter(
          (entry): entry is [string, string] => typeof entry[0] === 'string' && typeof entry[1] === 'string',
        ),
      );
    } catch {
      return {};
    }
  }

  private readStringArray(key: string): string[] {
    try {
      const value = JSON.parse(localStorage.getItem(key) ?? '[]');
      return Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : [];
    } catch {
      return [];
    }
  }

  private readStorage(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
}
