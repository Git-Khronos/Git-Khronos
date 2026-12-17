import { BisectStartDialogComponent } from './bisect-start-dialog.component';
import { STARTUP_WORKSPACE_MESSAGES } from './messages/startup-workspace.messages';
import { DIALOG_FALLBACKS, DialogFallbackFocusDirective, type DialogFallbackCopy, type DialogFallbackKind } from './dialog-fallback';
import { RepositorySetupDialogComponent, type RepositoryEditorOwner, type RepositorySetupRequest, type RepositorySetupView, type RemoteDialogMode, type RemoteLocationIcon } from './repository-setup-dialog.component';
import { WorkspaceEditDialogsComponent } from './workspace-edit-dialogs.component';
import { BranchDropMenuComponent, type BranchDropAdvice, type BranchDropStrategy } from './branch-drop-menu.component';
import { ConflictEditorComponent, type ConflictEditorAction } from './conflict-editor.component';
import type { BisectCandidate, ConflictDetails, CommitFixupTarget, HistoryDiffLocation } from '@git-khronos/contracts';
import type { PushDestinationReview, StashHunkBatchEntry } from '@git-khronos/contracts';
import { ToolbarOptionsComponent, type ToolbarOptionsAction, type ToolbarOptionsKind, type ToolbarOptionsView } from './toolbar-options.component';
import { lfsCheckoutSummary } from './lfs-checkout-summary';
import { MainMenuContentComponent } from './main-menu-content.component';
import { CompactRepositoryActionsComponent, type CompactRepositoryAction, type CompactRepositoryActionsView } from './compact-repository-actions.component';
import { GraphActionMenuComponent } from './graph-action-menu.component';
import { SidebarItemActionsComponent, type SidebarItemAction, type SidebarItemActionsView } from './sidebar-item-actions.component';
import { StashActionMenuComponent, type StashMenuAction } from './stash-action-menu.component';
import { RepositoryTabMenuContentComponent, type RepositoryTabMenuAction, type RepositoryTabMenuView } from './repository-tab-menu-content.component';
import { FileActionMenuComponent, type FileMenuAction } from './file-action-menu.component';
import { FileToolsDialogComponent } from './file-tools-dialog.component';
import { SavedDiscardListComponent } from './saved-discard-list.component';
import { FileConfirmationDetailsComponent, type PendingFileAction } from './file-confirmation-details.component';
import { FILE_REVIEW_SHELL_MESSAGES } from './messages/file-review-shell.messages';
import { savedDiscardReviewTitle } from './discard-recovery-display';
import type { FileToolsDialogRequest } from './file-tools-dialog-request';
import { RepositoryLinkDialogComponent, type RepositoryLinkDialogRequest } from './repository-link-dialog.component';
import { FileContentDialogComponent, type FileContentDialogRequest } from './file-content-dialog.component';
import { EditorDraftRecoveryComponent } from './editor-draft-recovery.component';
import { WindowsLauncherComponent } from './windows-launcher.component';
import { ApplicationUpdatesDialogComponent, type ApplicationUpdatesRequest } from './application-updates-dialog.component';
import { ApplicationUpdatesService } from './application-updates.service';
import { applicationUpdateShortcut } from './application-update-shortcut';
import { isTabKey } from './tab-key';
import type { EditorDraftOpenRequest } from './editor-draft-recovery';
import type { FileMediaSelection } from './file-media.component';
import type { HistoricalVersionOpen } from './file-history.component';
import { DiffWorkspaceComponent } from './diff-workspace.component';
import { RevisionInspectorComponent } from './revision-inspector.component';
import { BackgroundOperationWarningsComponent } from './background-operation-warnings.component';
import { BranchWorkflowDialogComponent, type BranchWorkflowDialogRequest, type FeatureRebaseSelection, type WorkflowConflictTarget } from './branch-workflow-dialog.component';
import { WorkspaceCenterComponent, type WorkspaceCenterRequest, type WorkspaceTabsCloseRequest } from './workspace-center.component';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  afterNextRender,
  afterRenderEffect,
  computed,
  effect,
  inject,
  Injector,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DatePipe, NgComponentOutlet, NgTemplateOutlet } from '@angular/common';
import { MergePreviewDialogComponent, type MergePreviewDialogRequest } from './merge-preview-dialog.component';
import { RecoveryHistoryDialogComponent } from './recovery-history-dialog.component';
import { IntegrateBranchDialogComponent } from './integrate-branch-dialog.component';
import type { IntegrateBranchDialogRequest, IntegrationChoice } from './integrate-branch-dialog.component';
import { TextValueDirective } from './text-value.directive';
import { type UnlistenFn } from '@tauri-apps/api/event';
import { events, type BranchComparison } from '@git-khronos/contracts';
import { StashDeleteDialogComponent, type StashDeleteRequest } from './stash-delete-dialog.component';
import { StashClearDialogComponent, type StashClearRequest } from './stash-clear-dialog.component';
import type {
  Branch,
  CommitFile,
  FileComparisonContext,
  CommitPolicy,
  CommitSummary,
  DiscardRecovery,
  InteractiveRebaseStep,
  LfsPrunePreview,
  OperationRecovery,
  ReflogEntry,
  ResetMode,
  ResetPreview,
  Remote,
  RepositorySnapshot,
  StashEntry,
  Submodule,
  Worktree,
  WorkingTreeEntry,
} from '@git-khronos/contracts';
import { sameBisectCandidate } from './bisect-candidate';
import { GitKhronosService, type OpenRepositoryResult, type RepositoryWorkspace, type SavedRepositoryReplacement } from './git-khronos.service';
import { OverlayController } from './overlay-controller';
import { repositoryOperationState } from './repository-operation';
import { branchCheckoutOwner, repositoryLocationLabel } from './repository-location';
import { TagCreationDialogComponent, BranchUpstreamDialogComponent } from './reference-edit-dialogs.component';
import { CheckoutWorktreeDialogComponent, type CheckoutWorktreeRequest } from './checkout-worktree-dialog.component';
import { IconComponent, type IconName } from './icon.component';
import { readTerminalPins } from './terminal-pins';
import { TerminalPanelComponent } from './terminal-panel.component';
import { AuthenticationComponent } from './authentication.component';
import type { GraphViewportComponent } from './graph-viewport.component';
import { GraphSettingsContentComponent, type GraphSettingsContentView } from './graph-settings-content.component';
import { ViewportSizeDirective } from './viewport-size.directive';
import { WorkingTreeViewportComponent, type WorkingTreeFileListSection } from './working-tree-viewport.component';
import { WorkingTreeSummariesDirective, WorkingTreeSummaryComponent } from './working-tree-summary.component';
import { WorktreeGraphRowComponent } from './worktree-graph-row.component';
import { ReferenceActionDialogComponent, type ReferenceActionRequest, type ReferenceRenamed } from './reference-action-dialog.component';
import { StashOptionsDialogComponent, type StashDialogRequest } from './stash-options-dialog.component';
import { HistorySearchComponent, type HistorySearchOpenOptions } from './history-search.component';
import { restoreHistorySearchFocus } from './history-search-focus';
import { captureDestructiveReviewFocus, restoreDestructiveReviewFocus, type DestructiveReviewFocus } from './destructive-review-focus';
import { commitDraftKey, commitDraftWorkspacePrefix, loadCommitDraftText, persistCommitDraftText,
  removeWorkspaceCommitDraftText, type CommitDraftText } from './commit-draft-storage';
import type { HistorySearchService } from './history-search.service';
import { FetchOptionsDialogComponent, type FetchDialogRequest } from './fetch-options-dialog.component';
import { PreferencesDialogComponent } from './preferences-dialog.component';
import { CommandPaletteComponent } from './command-palette.component';
import { COMMAND_QUICK_ACTION_LIMIT, matchesCommandQuery } from './command-query';
import { ActivityLogDrawerComponent, type ActivityLogTab } from './activity-log-drawer.component';
import { WelcomeLauncherComponent } from './welcome-launcher.component';
import { LfsPruneDialogComponent } from './lfs-prune-dialog.component';
import { RepositoryConfirmationsComponent, type ForcePushReview, type WorktreeRemovalReview } from './repository-confirmations.component';
import { ErrorToastComponent } from './error-toast.component';
import { KeyboardShortcutsDialogComponent } from './keyboard-shortcuts-dialog.component';
import { RepositoryDialogComponent, type ManagedRepositoryOpen, type RepositoryDialogMode } from './repository-dialog.component';
import { LfsTrackingDialogComponent, type LfsTrackingRequest } from './lfs-tracking-dialog.component';
import { WorktreeMoveDialogComponent, type WorktreeMoveRequest } from './worktree-move-dialog.component';
import { WorktreeLockDialogComponent, type WorktreeLockRequest } from './worktree-lock-dialog.component';
import { WorktreeRegistrationDialogComponent, type SubmoduleReviewTarget, type WorktreeRegistrationRequest } from './worktree-registration-dialog.component';
import { MergeRebaseDialogComponent, type MergeRebaseDialogState } from './merge-rebase-dialog.component';
import { GitDocumentationDialogComponent } from './git-documentation-dialog.component';
import { GitDocumentationService } from './git-documentation.service';
import { CommitPolicyFieldsComponent } from './commit-policy-fields.component';
import { CoauthorPickerComponent } from './coauthor-picker.component';
import { CommitTemplateBannerComponent } from './commit-template-banner.component';
import type { CommitEditFieldChange, CommitEditFormView } from './commit-edit-form.component';
import { InteractiveRebaseEditorComponent, type InteractiveRebaseState, type RebaseAction, type RebaseStepView } from './interactive-rebase-editor.component';
import { HistoryReviewDialogComponent, type PendingHistoryAction } from './history-review-dialog.component';
import { calculateVirtualWindow, type VirtualWindow } from './virtual-list';
import { customShortcutChord, matchesShortcut, shortcutChords, shortcutForEvent, shortcutPlatform, type ShortcutId } from './shortcut-bindings';
import {
  boundedGraphLaneOffset,
  buildGraphSegmentPath,
  graphColumnLayout,
  graphColumnWidthForLaneCount,
  GRAPH_LANE_COLOR_COUNT,
  graphLaneCapacity,
  graphNodeConnectionStemOffset,
  isAppendOnlyCommitHistory,
  isCompactAuthorColumn,
  isDefaultGraphColumnVisible,
  MAXIMUM_PERSISTED_GRAPH_COLUMN_WIDTH,
  normalizeGraphColumnWidth,
  advanceRequiredGraphLaneCount,
  stackOverlappingGraphEdges,
  type RequiredGraphLaneProgress,
  type GraphNodeConnection,
  type GraphSegmentGeometry,
} from './graph-layout';
import { beginStartupGraphPhase, finishStartupGraphPhase } from './startup-graph-trace';
import { graphScrollMarkerPosition, sampleGraphMarkers } from './graph-scroll-markers';
import { createLoadedCommitSearch } from './graph-search';
import { compareNaturalNames } from './natural-name-order';
import { createIncrementalQuery } from './incremental-query';
import { prepareFileTree } from './file-tree';
import {
  repositoryTabDropEdge,
  repositoryTabOverflowState,
  repositoryTabScrollPosition,
} from './repository-tabs';
import type { DiffLine } from './diff-rendering';
import {
  APP_THEME_OPTIONS,
  appThemeNavigationValue,
  normalizeAppTheme,
  type AppTheme,
  type AppThemeNavigationKey,
} from './app-theme';
import {
  DEFAULT_ZOOM,
  LEGACY_ZOOM_PREFERENCE_KEY,
  ZOOM_LEVELS,
  ZOOM_PREFERENCE_KEY,
  automaticZoom,
  effectiveZoom,
  normalizeZoom,
} from './ui-zoom';
import { SidebarRunsComponent } from './sidebar-runs.component';
import { hostedReviewRequestsForRemotes, remoteBrowserUrl } from './remote-hosting';
import {
  buildCompactReferenceSummary,
  buildReferenceGroups,
  describeReferenceGroups,
  primaryReferenceGroup,
  type CompactReferenceSummary,
  type ReferenceGroup,
} from './reference-summary';
import { createBranchPickerSearch, indexBranchPicker, isQualifiedBranchSearch } from './branch-picker';
import { orderBranchesCurrentFirst } from './branch-order';
import { workingTreeStatusBadge } from './working-tree-status';
import { WORKING_TREE_MESSAGES } from './messages/working-tree.messages';
import { COMMIT_COMPOSER_MESSAGES } from './messages/commit-composer.messages';
import { buildRemoteNameOrder, compareRemoteNames } from './remote-order';
import { PULL_STRATEGY_LABEL, type PullStrategy } from './pull-strategy';
import { ResizePointer } from './resize-pointer';

interface PreviousBranchLookup {
  readonly visit: number;
  readonly checkout: string;
  readonly head: string | null;
  readonly branch: string | null;
  readonly message: string;
  readonly hideActions: boolean;
  readonly error?: boolean;
}

interface ActiveGraphLane {
  oid: string;
  color: number;
}

interface GraphSegment extends GraphSegmentGeometry {
  color: number;
}

export interface GraphRow {
  commit: CommitSummary;
  nodeOffset: number;
  color: number;
  authorColor: string;
  segments: GraphSegment[];
}

interface GraphLayoutCache {
  key: string;
  commitOids: string[];
  rows: GraphRow[];
  active: (ActiveGraphLane | null)[];
  nextColor: number;
}

export interface WorktreeWipRow {
  worktree: Worktree;
  nodeOffset: number;
  color: number;
  segments: WorktreeWipSegment[];
}

export interface WorktreeWipSegment {
  offset: number;
  color: number;
  startY: number;
  endY: number;
}

type GraphScrollMarkerKind = 'working' | 'head' | 'selected' | 'search';

interface GraphScrollMarker {
  id: string;
  kind: GraphScrollMarkerKind;
  position: number;
  label: string;
  oid?: string;
  worktreePath?: string;
}

interface RepositoryTabGroup {
  key: string;
  label: string;
  tabs: RepositorySnapshot[];
  grouped: boolean;
}

interface CoAuthor {
  name: string;
  email: string;
}

type IdentityEditReview = { readonly visit: string };

interface CommitEditReview {
  readonly checkoutScope: string;
  readonly branch: string | null;
  readonly headOid: string;
  readonly targetOid: string;
}

interface FileActionReview extends PendingFileAction {
  readonly checkout: string;
  readonly cancelFocus: DestructiveReviewFocus | null;
}

interface CommitDraft {
  readonly submission: object;
  summary: string;
  description: string;
  coAuthors: CoAuthor[];
  amend: boolean;
  skipHooks: boolean;
  sign: boolean;
  pushAfter: boolean;
  policy: CommitPolicy;
}

type BranchPushPlan =
  | { readonly kind: 'push'; readonly remote: Remote; readonly branch: string }
  | { readonly kind: 'publish'; readonly remote: Remote | null; readonly branch: string };

interface DiffViewportPosition {
  top: number;
  left: number;
  anchor: {
    attribute: 'data-diff-old-line' | 'data-diff-new-line';
    line: string;
    offset: number;
  } | null;
}

interface DiffLineSelection {
  hunkIndex: number;
  lineIndices: number[];
}

interface CommitDateDisplay {
  primary: string;
  secondary: string;
  title: string;
}

interface CommitReadiness {
  ready: boolean;
  icon: IconName;
  message: string;
}

type DiffViewMode = 'hunk' | 'inline' | 'split';
type DiffInsightMode = 'diff' | 'history' | 'blame' | 'content';
export type CommandPaletteScope = 'all' | 'files' | 'branches';
type GraphDateFormat = 'compact' | 'relative' | 'iso';
interface RepositoryReviewScope extends RepositoryEditorOwner {
  readonly returnFocus: HTMLElement | null;
}

interface PendingBranchRename extends CheckoutVisitReview {
  readonly branch: string;
}

interface DeferredGitActionLease {
  readonly reference: ReferenceActionRequest | null;
  readonly fetch: FetchDialogRequest | null;
  readonly worktree: WorktreeMoveRequest | null;
  readonly stash: StashDialogRequest | null;
}

interface CheckoutVisitReview extends RepositoryReviewScope {
  readonly checkoutVisit: string;
}

interface SparseCheckoutReview extends CheckoutVisitReview {
  readonly action: 'set' | 'disable';
  readonly paths: string[];
  readonly sparseIndex: boolean;
}

type PendingWorktreeRemoval = WorktreeRemovalReview & CheckoutVisitReview;
type PendingForcePushReview = ForcePushReview & CheckoutVisitReview;
type OwnedHistoryAction = PendingHistoryAction & CheckoutVisitReview & { readonly cancelFocus: DestructiveReviewFocus | null };
type PendingRemoteRemoval = CheckoutVisitReview & { readonly remote: Remote };

interface RepositoryConfirmationLease {
  remote: PendingRemoteRemoval | null;
  sparse: SparseCheckoutReview | null;
  worktree: PendingWorktreeRemoval | null;
  force: PendingForcePushReview | null;
  publish: PendingPublishBranch | null;
}

interface RemoteBranchGroup extends Remote {
  browserUrl: string | null;
  branches: Branch[];
  branchCount: number;
}

type VirtualReferenceList = 'local' | 'remote' | 'tags' | 'stashes';

type VirtualRemoteBranchRow =
  | { key: string; kind: 'group'; group: RemoteBranchGroup }
  | { key: string; kind: 'branch'; group: RemoteBranchGroup; branch: Branch };

interface RemoteBranchLocationGroup {
  key: string;
  label: string;
  primary: Branch;
  locations: Branch[];
}

interface ReferencePresentation {
  summary: CompactReferenceSummary;
  groups: ReferenceGroup[];
}

export interface FileChangeStats {
  additions: number;
  deletions: number;
  uncountedFiles: number;
  partial: boolean;
  label: string;
}

interface BranchSyncState {
  ahead: number;
  behind: number;
  upstream: string | null;
  gone: boolean;
}

interface ContextMenuState {
  kind: 'commit' | 'branch' | 'remote' | 'tag' | 'checkpoint' | 'original';
  repositoryId?: string | null;
  repositoryPath?: string;
  repositoryVisit?: string;
  x: number;
  y: number;
  oid: string;
  oids: string[];
  label: string;
  integration?: ContextBranchIntegration;
  publish?: BranchPublishSource;
}

interface PreparedCommitFixup {
  readonly repositoryId: string;
  readonly repositoryPath: string;
  readonly target: CommitFixupTarget;
  readonly subject: string;
}

interface ContextBranchIntegration {
  readonly scope: string;
  readonly review: ReviewedBranchPair;
}

interface ContextBranchCreation extends RepositoryEditorOwner {
  readonly menuGeneration: number;
  readonly revision: number;
  readonly menuKind: ContextMenuState['kind'];
  readonly oid: string;
}

interface PendingStoredReferenceDelete {
  readonly kind: 'checkpoint' | 'original';
  readonly repoId: string;
  readonly repositoryPath: string;
  readonly repositoryVisit: string;
  readonly reference: string;
  readonly oid: string;
  readonly returnFocus: HTMLElement | null;
}

interface TagPreviewPopover {
  name: string;
  oid: string;
  scope: string;
  x: number;
  y: number;
}

interface RepositoryTabMenuState {
  x: number;
  y: number;
  repoId: string;
  requestId: number;
  anchor: { x: number; y: number };
  focus: boolean;
}

interface RemoteGroupMenuState {
  remote: string;
  scope: string;
  x: number;
  y: number;
}

export interface CommandAction {
  id: string;
  group: string;
  label: string;
  detail: string;
  shortcut?: string;
  enabled: boolean;
  icon: IconName;
  stashTarget?: { repositoryId: string; stash: StashEntry };
  stashReview?: { scope: string } & ({ action: 'save' } | { action: 'apply' | 'branch'; stash: StashEntry });
  workingTreeScope?: string;
  tagTarget?: { scope: string; ref: string; oid: string };
  bisectTarget?: BisectVoteTarget | null;
  exactFileHistory?: { path: string; scope: string; revision: string };
}

interface BisectVoteTarget {
  checkoutScope: string;
  candidate: BisectCandidate;
}

interface PendingBisectStart {
  checkoutScope: string;
  repositoryId: string;
  repositoryPath: string;
  branch: string | null;
  goodOid: string;
  goodLabel: string;
  badOid: string;
  badLabel: string;
  returnFocus: HTMLElement | null;
}

type BranchAction = { kind: 'rebase'; branch: string; integration: ContextBranchIntegration } | {
  kind: 'delete';
  branch: string;
  expectedOid: string;
  /** Set after Git refused a safe delete; confirming then force-deletes the branch. */
  unmerged?: boolean;
};

type PendingBranchAction = CheckoutVisitReview & BranchAction & { readonly cancelFocus: DestructiveReviewFocus | null };

interface PendingBranchUpstream {
  repositoryId: string;
  repositoryPath: string;
  returnFocus: HTMLElement | null;
  branch: string;
  current: string | null;
}

interface BranchPublishSource {
  readonly branch: string;
  readonly branchOid: string;
  readonly upstream: string | null;
  readonly remotes: readonly Remote[];
}

type PendingPublishBranch = CheckoutVisitReview & BranchPublishSource;

interface FileContextMenuState {
  content: FileMediaSelection | null;
  x: number;
  y: number;
  preferredPosition: { x: number; y: number };
  path: string;
  staged: boolean;
  untracked: boolean;
  conflicted: boolean;
  renameSource?: string | null;
  renameRepositoryPath?: string;
  headInsight: { path: string; revision: string; scope: string } | null;
}

interface WorkingTreeInsightOrigin {
  scope: string;
  section: WorkingTreeFileListSection;
  path: string;
  scrollTop: number;
}

interface WorkingTreeDisplayRow {
  kind: 'directory' | 'file';
  key: string;
  label: string;
  path: string;
  depth: number;
  entry: WorkingTreeEntry | null;
}

interface CommitFileDisplayRow {
  kind: 'directory' | 'file';
  key: string;
  label: string;
  path: string;
  depth: number;
  file: CommitFile | null;
}

type DiffFileNavigationTarget =
  | { source: 'working'; path: string; staged: boolean; status: string }
  | { source: 'commit' | 'comparison'; file: CommitFile };

interface HistoryNavigationIntent {
  generation: number;
  scope: string;
}

interface CommitFileContextMenuState {
  content: FileMediaSelection | null;
  repositoryId: string | null;
  x: number;
  y: number;
  preferredPosition: { x: number; y: number };
  oid: string;
  file: CommitFile;
  paths: string[];
  source: 'commit' | 'comparison';
}

export interface StashContextMenuState {
  x: number;
  y: number;
  stash: StashEntry;
  repositoryId: string;
  readonly checkoutVisit: string;
  preferredPosition: { x: number; y: number };
}

export type FileActionMenu = { kind: 'file'; value: FileContextMenuState }
  | { kind: 'commitFile'; value: CommitFileContextMenuState };

type ActionOverlay = FileActionMenu
  | { kind: 'context'; value: ContextMenuState }
  | { kind: 'stash'; value: StashContextMenuState }
  | { kind: 'repositoryTab'; value: RepositoryTabMenuState }
  | { kind: 'remoteGroup'; value: RemoteGroupMenuState }
  | { kind: 'worktree'; value: string }
  | { kind: 'submodule'; value: string }
  | { kind: 'referencePane'; value: { x: number; y: number } };

interface GhostBranchState {
  branch: Branch;
  commitOid: string;
}

interface ReviewedBranchPair {
  repositoryId: string;
  repositoryPath: string;
  source: string;
  target: string;
  sourceOid: string;
  targetOid: string;
}

interface BranchDropState {
  review: ReviewedBranchPair;
  preferred: { x: number; y: number };
  x: number;
  y: number;
}

export type GraphColumn = 'branch' | 'graph' | 'message' | 'author' | 'date' | 'sha';
type PreferencesSection = 'general' | 'graph' | 'git' | 'editor' | 'terminal';
type AuthorMarkerStyle = 'initials' | 'color';
type ReferenceSection = 'worktrees' | 'local' | 'remote' | 'pullRequests' | 'tags' | 'stashes' | 'submodules';
type ResizableReferenceSection = ReferenceSection | 'ci';
type ReferencePane = Exclude<ReferenceSection, 'local'>;
type ResizablePanel = 'sidebar' | 'details';
type TerminalCursorStyle = 'block' | 'underline' | 'bar';
type WorkingTreeViewMode = 'path' | 'tree';
type AutoFetchIntervalMinutes = 0 | 1 | 5 | 15 | 30;

const DEFAULT_GRAPH_COLUMNS: GraphColumn[] = ['branch', 'graph', 'message', 'author', 'date', 'sha'];
const GRAPH_COLUMN_TITLES: Record<GraphColumn, string> = {
  branch: 'BRANCH / TAG',
  graph: 'GRAPH',
  message: 'COMMIT MESSAGE',
  author: 'AUTHOR',
  date: 'DATE / TIME',
  sha: 'SHA',
};
const GRAPH_COLUMN_LABELS: Record<GraphColumn, string> = {
  branch: 'Branch / Tag',
  graph: 'Graph',
  message: 'Commit Message',
  author: 'Author',
  date: 'Date / Time',
  sha: 'SHA',
};
const GRAPH_COLUMN_ICONS: Record<GraphColumn, IconName> = {
  branch: 'branch',
  graph: 'merge',
  message: 'git-commit',
  author: 'user',
  date: 'clock',
  sha: 'git-commit',
};
const GRAPH_COLUMN_DEFAULT_WIDTHS: Record<GraphColumn, number> = {
  branch: 180,
  graph: graphColumnLayout(false).defaultWidth,
  message: 260,
  author: 105,
  date: 100,
  sha: 68,
};
const GRAPH_SETTINGS_PANEL_WIDTH = 252;
const GRAPH_SETTINGS_VIEWPORT_GUTTER = 8;
const REMOTE_LOCATION_ICONS: ReadonlyArray<{ value: RemoteLocationIcon; label: string }> = [
  { value: 'remote', label: 'Cloud' },
  { value: 'server', label: 'Server' },
  { value: 'globe', label: 'Globe' },
  { value: 'link', label: 'Link' },
];
const AUTO_FETCH_INTERVALS: readonly AutoFetchIntervalMinutes[] = [0, 1, 5, 15, 30];
const LIVE_STATUS_REFRESH_MS = 30_000;
const AUTHOR_PALETTE = [
  '#a95576', '#23798a', '#a8612b', '#7061bd', '#347e56', '#a85151',
  '#3e76ad', '#8c7332', '#a45c9a', '#357f7a', '#9a5f45', '#59699e',
] as const;
const COMMIT_ROW_HEIGHT = 40;
const WORKTREE_ROW_HEIGHT = 44;
const GRAPH_ACTION_MENU_WIDTH = 276;
const VIEWPORT_MENU_GUTTER = 8;
const GRAPH_OVERSCAN_ROWS = 12;

// Bind only the listed methods, once per presenter. Signals stay outside this
// helper so their identity and reactive metadata reach the view unchanged.
function bindViewActions<T extends Record<string, (...args: never[]) => unknown>>(owner: object, actions: T): T {
  for (const key of Object.keys(actions) as (keyof T)[]) {
    actions[key] = actions[key].bind(owner) as T[typeof key];
  }
  return actions;
}

/**
 * Returns how many leading items `next` shares (by identity) with `previous` when `previous` is a
 * prefix of it, or 0 otherwise. History grows page by page, so derived data only processes the tail.
 */
function appendedFrom<T>(previous: readonly T[] | null, next: readonly T[]): number {
  if (!previous || previous.length > next.length) return 0;
  for (let index = previous.length - 1; index >= 0; index -= 1) if (previous[index] !== next[index]) return 0;
  return previous.length;
}

function sameVirtualWindow<T>(a: VirtualWindow<T>, b: VirtualWindow<T>): boolean {
  if (a.start !== b.start || a.capacity !== b.capacity || a.topPadding !== b.topPadding
    || a.bottomPadding !== b.bottomPadding || a.items.length !== b.items.length) return false;
  for (let index = 0; index < a.items.length; index += 1) if (a.items[index] !== b.items[index]) return false;
  return true;
}
const HISTORY_PREFETCH_ROWS = 120;
const RESPONSIVE_SIDEBAR_BREAKPOINT = 1050;
const FULL_WIDTH_INSPECTOR_BREAKPOINT = 760;
const WIDE_GRAPH_METADATA_BREAKPOINT = 1320;
// Enough room for the default Branch, Graph, Message, Author and Date tracks plus row chrome.
const GRAPH_METADATA_MIN_VIEWPORT_WIDTH = 780;
const GRAPH_DATE_COLUMN_FLOOR = 32;
const GRAPH_MESSAGE_COLUMN_MAX = 2400;
const GRAPH_HORIZONTAL_SCROLL_KEY = 'git-khronos.graph.horizontal-scroll';
const GRAPH_COLUMN_RESIZE_LABELS: Record<GraphColumn, string> = {
  branch: 'Resize Branch and Tag column',
  graph: 'Resize Graph column',
  message: 'Resize Commit Message column',
  author: 'Resize Author column',
  date: 'Resize Date and Time column',
  sha: 'Resize SHA column',
};
const PANEL_WIDTH_LIMITS: Record<ResizablePanel, { minimum: number; maximum: number; default: number }> = {
  sidebar: { minimum: 170, maximum: 420, default: 250 },
  details: { minimum: 280, maximum: 560, default: 355 },
};
const REFERENCE_SECTION_MIN_HEIGHT = 70;
const REFERENCE_SECTION_MAX_HEIGHT = 420;
const REFERENCE_SECTION_FALLBACK_HEIGHT = 120;
const REFERENCE_LIST_ROW_HEIGHT = 30;
const REFERENCE_LIST_OVERSCAN_ROWS = 5;
const WORKING_TREE_FILE_LIST_MIN_HEIGHT = 80;
const WORKING_TREE_FILE_LIST_MAX_HEIGHT = 420;
const WORKING_TREE_FILE_LIST_DEFAULT_HEIGHT = 165;
const WORKING_TREE_FILE_ROW_HEIGHT = 31;
const WORKING_TREE_FILE_OVERSCAN_ROWS = 6;
// Ghost branch hints are optional decoration. Keep their graph walk bounded so
// selecting a commit cannot monopolize the WebView on enormous histories.
const GHOST_BRANCH_VISIT_LIMIT = 4_096;
const RELATED_COMMIT_VISIT_LIMIT = 8_192;
const COMMIT_FILE_ROW_HEIGHT = 36;
const COMMIT_FILE_OVERSCAN_ROWS = 4;
const EMPTY_COMMITS: CommitSummary[] = [];


function stableAuthorColor(identity: string): string {
  let hash = 2_166_136_261;
  for (const character of identity) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16_777_619);
  }
  return AUTHOR_PALETTE[(hash >>> 0) % AUTHOR_PALETTE.length];
}


@Component({
  selector: 'gk-app',
  imports: [SidebarRunsComponent, BisectStartDialogComponent, ToolbarOptionsComponent, GraphSettingsContentComponent, DialogFallbackFocusDirective, WorkspaceEditDialogsComponent, RepositorySetupDialogComponent, BranchDropMenuComponent, ConflictEditorComponent, ApplicationUpdatesDialogComponent, MainMenuContentComponent, CompactRepositoryActionsComponent, FileToolsDialogComponent, SavedDiscardListComponent, FileConfirmationDetailsComponent, EditorDraftRecoveryComponent, WindowsLauncherComponent, RepositoryLinkDialogComponent, FileContentDialogComponent, DiffWorkspaceComponent, RevisionInspectorComponent, BackgroundOperationWarningsComponent, BranchWorkflowDialogComponent, WorkspaceCenterComponent, MergePreviewDialogComponent, RecoveryHistoryDialogComponent, IntegrateBranchDialogComponent, StashDeleteDialogComponent, StashClearDialogComponent,
    GraphActionMenuComponent, SidebarItemActionsComponent, StashActionMenuComponent, RepositoryTabMenuContentComponent, FileActionMenuComponent, TagCreationDialogComponent, BranchUpstreamDialogComponent, CheckoutWorktreeDialogComponent, DatePipe, TextValueDirective, NgTemplateOutlet, NgComponentOutlet, IconComponent, TerminalPanelComponent, ViewportSizeDirective, WorkingTreeViewportComponent, WorkingTreeSummaryComponent, WorkingTreeSummariesDirective, WorktreeGraphRowComponent, AuthenticationComponent, HistorySearchComponent, ReferenceActionDialogComponent, StashOptionsDialogComponent, FetchOptionsDialogComponent, WorktreeMoveDialogComponent, WorktreeLockDialogComponent, LfsTrackingDialogComponent, KeyboardShortcutsDialogComponent, RepositoryDialogComponent, WorktreeRegistrationDialogComponent, GitDocumentationDialogComponent, CommitPolicyFieldsComponent, CoauthorPickerComponent, CommitTemplateBannerComponent, InteractiveRebaseEditorComponent, HistoryReviewDialogComponent, MergeRebaseDialogComponent, PreferencesDialogComponent, CommandPaletteComponent, ActivityLogDrawerComponent, WelcomeLauncherComponent, LfsPruneDialogComponent, RepositoryConfirmationsComponent, ErrorToastComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent implements OnInit, OnDestroy {
  protected readonly dialogFallbackCopy = (kind: DialogFallbackKind): DialogFallbackCopy => DIALOG_FALLBACKS[kind];
  protected readonly authenticationLoadErrorDismissed = signal(false);
  private readonly appMenuToggle = viewChild<ElementRef<HTMLButtonElement>>('appMenuToggle');
  private readonly workspaceToggle = viewChild<ElementRef<HTMLButtonElement>>('workspaceToggle');
  private readonly workspaceEditorLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('workspaceEditorLoaderClose');
  private readonly workspaceEditorLoaderFocus = afterRenderEffect(() => this.workspaceEditorLoaderClose()?.nativeElement.focus());
  private readonly terminalFallbackClose = viewChild<ElementRef<HTMLButtonElement>>('terminalFallbackClose');
  private readonly terminalFallbackFocus = afterRenderEffect(() => {
    const close = this.terminalFallbackClose()?.nativeElement;
    const active = document.activeElement;
    if (close && !this.automaticTerminal() && (active === document.body || active === this.terminalOpener || active === this.terminalToggle()?.nativeElement)) {
      close.focus({ preventScroll: true });
    }
  });
  private readonly commandPaletteLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('commandPaletteLoaderClose');
  private readonly commandPaletteLoaderFocus = afterRenderEffect(() => this.commandPaletteLoaderClose()?.nativeElement.focus());
  private readonly commitSearch = viewChild<ElementRef<HTMLInputElement>>('commitSearch');
  private readonly commitSearchToggle = viewChild<ElementRef<HTMLButtonElement>>('commitSearchToggle');
  private readonly historySearchToggle = viewChild<ElementRef<HTMLButtonElement>>('historySearchToggle');
  private readonly revisionInspector = viewChild<RevisionInspectorComponent>('revisionInspector');
  private readonly commitReferenceStrip = () => this.revisionInspector()?.referenceStrip();
  private readonly preferencesToggle = viewChild<ElementRef<HTMLButtonElement>>('preferencesToggle');
  private readonly lfsLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('lfsLoaderClose');
  private readonly documentationLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('documentationLoaderClose');
  private readonly worktreeReviewLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('worktreeReviewLoaderClose');
  private readonly actionLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('actionLoaderClose');
  private readonly stashDeleteLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('stashDeleteLoaderClose');
  private readonly stashDeleteLoaderFocus = afterRenderEffect(() => this.stashDeleteLoaderClose()?.nativeElement.focus());
  private readonly stashDeleteDialog = viewChild<StashDeleteDialogComponent>('stashDeleteDialog');
  private readonly confirmationLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('confirmationLoaderClose');
  private readonly confirmationLoaderFocus = afterRenderEffect(() => this.confirmationLoaderClose()?.nativeElement.focus());
  private readonly historyLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('historyLoaderClose');
  private readonly rebaseLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('rebaseLoaderClose');
  private readonly historyReviewLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('historyReviewLoaderClose');
  private readonly branchSearch = viewChild<ElementRef<HTMLInputElement>>('branchSearch');
  private readonly toolbarBranchToggle = viewChild<ElementRef<HTMLButtonElement>>('toolbarBranchToggle');
  private readonly toolbarBranchSearch = viewChild<ElementRef<HTMLInputElement>>('toolbarBranchSearch');
  private readonly toolbarRemoteToggle = viewChild<ElementRef<HTMLButtonElement>>('toolbarRemoteToggle');
  private readonly responsiveSidebarToggle = viewChild<ElementRef<HTMLButtonElement>>('responsiveSidebarToggle');
  private readonly commitPanelToggle = viewChild<ElementRef<HTMLButtonElement>>('commitPanelToggle');
  private readonly commitPanel = viewChild<ElementRef<HTMLElement>>('commitPanel');
  private readonly conflictedSectionHeading = viewChild<ElementRef<HTMLButtonElement>>('conflictedSectionHeading');
  private readonly moreChangedFiles = viewChild<ElementRef<HTMLButtonElement>>('moreChangedFiles');
  private readonly workingTreeFilterInput = viewChild<ElementRef<HTMLInputElement>>('workingTreeFilterInput');
  private readonly commitPanelClose = viewChild<ElementRef<HTMLButtonElement>>('commitPanelClose');
  private readonly authorFilterSearch = viewChild<ElementRef<HTMLInputElement>>('authorFilterSearch');
  private readonly commitSummary = viewChild<ElementRef<HTMLInputElement>>('commitSummary');
  private readonly commitEditForm = () => this.revisionInspector()?.editForm();
  private readonly commitEditFallback = () => this.revisionInspector()?.editFallback();
  private readonly commitEditTrigger = () => this.revisionInspector()?.editTrigger();
  private commitEditFocusOrigin: HTMLElement | null = null;
  private commitEditGeneration = 0;
  private readonly commitEditRenderFocus = afterRenderEffect(() => {
    const review = this.commitEditReview();
    const form = this.commitEditForm();
    const fallback = this.commitEditFallback()?.nativeElement;
    const active = document.activeElement;
    if (!review || !untracked(() => this.ownsCommitEdit(review, true))
      || (active !== document.body && active !== this.commitEditFocusOrigin)) return;
    if (form) form.focusSummary();
    else fallback?.focus({ preventScroll: true });
  });
  private readonly diffWorkspace = viewChild<unknown, ElementRef<HTMLElement>>('diffWorkspace', { read: ElementRef });
  private readonly diffWorkspacePanel = viewChild<DiffWorkspaceComponent>('diffWorkspace');
  private readonly pendingHistoryHunk = signal<{ index: number; current: () => boolean } | null>(null);
  private readonly historyHunkRender = afterRenderEffect(onCleanup => {
    const jump = this.pendingHistoryHunk();
    if (!jump) return;
    if (!jump.current()) {
      this.pendingHistoryHunk.set(null);
      return;
    }
    if (!this.diffWorkspacePanel()) return;
    const frame = requestAnimationFrame(() => {
      if (this.pendingHistoryHunk() !== jump) return;
      this.pendingHistoryHunk.set(null);
      if (jump.current()) this.scrollToDiffHunk(jump.index);
    });
    onCleanup(() => cancelAnimationFrame(frame));
  });
  private readonly diffWorkspaceLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('diffWorkspaceLoaderClose');
  private diffWorkspaceLoaderFocused = false;
  private readonly diffWorkspaceRenderFocus = afterRenderEffect(() => {
    const fallback = this.diffWorkspaceLoaderClose()?.nativeElement;
    const workspace = this.diffWorkspace()?.nativeElement;
    const active = document.activeElement;
    if (fallback && (active === this.diffViewerOpener || active === document.body)) {
      fallback.focus({ preventScroll: true });
      this.diffWorkspaceLoaderFocused = true;
    } else if (workspace && this.diffWorkspaceLoaderFocused) {
      this.diffWorkspaceLoaderFocused = false;
      if (active === document.body) workspace.querySelector<HTMLElement>('.diff-workspace')?.focus({ preventScroll: true });
    }
  });
  private readonly graphSettingsToggle = viewChild<ElementRef<HTMLButtonElement>>('graphSettingsToggle');
  private readonly graphSettingsPanel = viewChild<ElementRef<HTMLElement>>('graphSettingsPanel');
  private readonly graphColumns = viewChild<ElementRef<HTMLElement>>('graphColumns');
  private readonly actionMenuElement = viewChild<ElementRef<HTMLElement>>('actionMenuElement');
  private readonly stashMenuLoader = viewChild<ElementRef<HTMLElement>>('stashMenuLoader');
  private readonly stashMenuLoaderFit = afterRenderEffect(() => {
    if (this.stashMenuLoader()) untracked(() => {
      const request = this.stashContextMenu();
      if (request) this.stashActionMenuReady(request);
    });
  });
  private readonly graphMenuLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('graphMenuLoaderClose');
  private readonly graphMenuLoaderFocus = afterRenderEffect(() => {
    const escape = this.graphMenuLoaderClose()?.nativeElement;
    if (escape && this.contextMenuReturnFocus && document.activeElement === document.body) escape.focus();
  });
  private readonly fileActionMenuElement = viewChild<ElementRef<HTMLElement>>('fileActionMenuElement');
  private readonly sidebarActionMenuElement = viewChild<ElementRef<HTMLElement>>('sidebarActionMenuElement');
  private readonly sidebarItemMenuFallback = viewChild<ElementRef<HTMLButtonElement>>('sidebarItemMenuFallback');
  private readonly sidebarItemMenuFallbackFocus = afterRenderEffect(() => {
    const fallback = this.sidebarItemMenuFallback()?.nativeElement;
    const menu = this.sidebarActionMenuElement()?.nativeElement;
    if (fallback && menu?.contains(fallback)) {
      this.fitSidebarItemMenu(menu, document.activeElement === this.sidebarActionMenuReturnFocus
        || this.canRestoreFocusFrom(menu));
    }
  });
  private readonly sidebarContextMenuElement = viewChild<ElementRef<HTMLElement>>('sidebarContextMenuElement');
  private readonly branchDropMenuElement = viewChild<unknown, ElementRef<HTMLElement>>('branchDropMenuElement', { read: ElementRef });
  private readonly branchDropLoadErrorClose = viewChild<ElementRef<HTMLButtonElement>>('branchDropLoadErrorClose');
  private readonly repositoryTabMenuElement = viewChild<ElementRef<HTMLElement>>('repositoryTabMenuElement');
  private readonly repositoryTabMenuContent = viewChild<unknown, ElementRef<HTMLElement>>('repositoryTabMenuContent', { read: ElementRef });
  private readonly repositoryTabMenuLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('repositoryTabMenuLoaderClose');
  private repositoryTabMenuSequence = 0;
  private settledRepositoryTabMenu: { requestId: number; layout: HTMLElement; editing: boolean } | null = null;
  private readonly newRepositoryTab = viewChild<ElementRef<HTMLButtonElement>>('newRepositoryTab');
  private readonly repositoryTabsMenu = viewChild<ElementRef<HTMLElement>>('repositoryTabsMenu');
  private readonly repositoryTabsToggle = viewChild<ElementRef<HTMLButtonElement>>('repositoryTabsToggle');
  private readonly repositoryTabs = viewChild<ElementRef<HTMLElement>>('repositoryTabs');
  private readonly historyConfirmationDialog = viewChild<unknown, ElementRef<HTMLElement>>('historyConfirmationDialog', { read: ElementRef });
  private readonly branchConfirmationDialog = viewChild<ElementRef<HTMLElement>>('branchConfirmationDialog');
  private readonly storedReferenceConfirmationDialog = viewChild<ElementRef<HTMLElement>>('storedReferenceConfirmationDialog');
  private readonly fileConfirmationDialog = viewChild<ElementRef<HTMLElement>>('fileConfirmationDialog');
  private readonly workingTreeOptionsMenu = viewChild<ElementRef<HTMLElement>>('workingTreeOptionsMenu');
  private readonly workingTreeOptionsToggle = viewChild<ElementRef<HTMLButtonElement>>('workingTreeOptionsToggle');
  private readonly unstagedFilesList = viewChild<ElementRef<HTMLElement>>('unstagedFilesList');
  private readonly unstagedSectionHeading = viewChild<ElementRef<HTMLButtonElement>>('unstagedSectionHeading');
  private readonly stagedSectionHeading = viewChild<ElementRef<HTMLButtonElement>>('stagedSectionHeading');
  private readonly stagedFilesList = viewChild<ElementRef<HTMLElement>>('stagedFilesList');
  private readonly unstagedFilesViewport = viewChild<WorkingTreeViewportComponent>('unstagedFilesViewport');
  private readonly stagedFilesViewport = viewChild<WorkingTreeViewportComponent>('stagedFilesViewport');
  private readonly terminalToggle = viewChild<ElementRef<HTMLButtonElement>>('terminalToggle');
  private readonly commitList = viewChild<ElementRef<HTMLElement>>('commitList');
  private readonly commitListAttachEffect = effect(() => {
    const value = this.commitList();
    untracked(() => this.attachCommitList(value));
  });
  private attachCommitList(value: ElementRef<HTMLElement> | undefined): void {
    if ((value?.nativeElement ?? null) === this.commitListElement && this.commitListElement) return;
    this.commitListResizeObserver?.disconnect();
    this.detachGraphInput();
    this.commitListElement = value?.nativeElement ?? null;
    if (!this.commitListElement) return;
    const element = this.commitListElement;
    element.addEventListener('pointerdown', this.beginGraphScrollbarDrag);
    element.addEventListener('wheel', this.handleGraphWheel, { passive: false });
    queueMicrotask(() => {
      if (this.commitListElement === element) {
        this.updateGraphViewport(element, true);
        this.prefetchOlderHistory(element);
      }
    });
    if (typeof ResizeObserver !== 'undefined') {
      this.commitListResizeObserver = new ResizeObserver(() => {
        if (this.commitListElement) {
          this.updateGraphViewport(this.commitListElement, true);
          this.prefetchOlderHistory(this.commitListElement);
        }
      });
      this.commitListResizeObserver.observe(this.commitListElement);
    }
  }

  protected readonly git = inject(GitKhronosService);
  private readonly applicationUpdates = inject(ApplicationUpdatesService);
  protected readonly applicationUpdateShortcut = computed(() => applicationUpdateShortcut(
    this.applicationUpdates.state(), this.applicationUpdates.native(), !!this.applicationUpdates.statusError(),
  ));
  private focusedUpdateShortcut: HTMLElement | null = null;
  private readonly restoreRemovedUpdateShortcutFocus = afterRenderEffect(() => {
    if (this.applicationUpdateShortcut()) return;
    const previous = this.focusedUpdateShortcut;
    this.focusedUpdateShortcut = null;
    if (!previous || previous.isConnected || this.applicationUpdatesRequest() || document.activeElement !== document.body) return;
    const fallback = this.appMenuToggle()?.nativeElement;
    if (fallback && !fallback.closest('[inert]')) fallback.focus({ preventScroll: true });
  });

  protected rememberUpdateShortcutFocus(button: HTMLElement): void {
    this.focusedUpdateShortcut = button;
  }

  protected forgetUpdateShortcutFocus(button: HTMLElement): void {
    if (this.focusedUpdateShortcut === button && this.applicationUpdateShortcut()) this.focusedUpdateShortcut = null;
  }

  private readonly applicationUpdatesDialog = viewChild<ApplicationUpdatesDialogComponent>('applicationUpdatesDialog');
  protected readonly applicationUpdatesRequest = signal<ApplicationUpdatesRequest | null>(null);
  protected readonly ownsApplicationUpdates = (request: ApplicationUpdatesRequest): boolean => this.applicationUpdatesRequest() === request;
  private applicationUpdatesSequence = 0;
  private readonly applicationUpdatesLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('applicationUpdatesLoaderClose');

  protected readonly repositoryOperation = computed(() => repositoryOperationState(this.git.repository()?.status));
  private readonly loadedHistorySearch = signal<HistorySearchService | null>(null);
  private fileHistoryOpenRequest = 0;
  private readonly externalHistoryCommit = signal<CommitSummary | null>(null);
  private historyNavigationGeneration = 0;
  protected readonly repositoryHistorySearch = viewChild<HistorySearchComponent>('repositoryHistorySearch');
  protected readonly historySearchRequested = signal<HistorySearchOpenOptions | null>(null);
  private readonly graphViewportOutlet = viewChild<NgComponentOutlet<GraphViewportComponent>>('graphViewport');
  private graphViewport(): GraphViewportComponent | null {
    return this.graphViewportOutlet()?.componentInstance ?? null;
  }
  protected readonly graphViewportType = signal<typeof GraphViewportComponent | null>(null);
  protected readonly graphViewportLoadFailed = signal(false);
  protected readonly graphViewportInputs = computed(() => ({
    slotsSource: this.graphRowSlots,
    presenter: this.graphRowView(),
  }));
  private graphViewportLoadStarted = false;
  private readonly injector = inject(Injector);
  // Keep history-dependent computations insulated from status-only repository
  // updates. Angular otherwise invalidates every graph computation whenever the
  // repository object is replaced, even when the commits array is unchanged.
  private readonly graphCommits = computed(
    () => this.git.repository()?.commits ?? EMPTY_COMMITS,
    { equal: Object.is },
  );
  private readonly graphBranches = computed(
    () => this.git.repository()?.branches ?? [],
    { equal: Object.is },
  );
  private readonly graphRemotes = computed(
    () => this.git.repository()?.remotes ?? [],
    { equal: Object.is },
  );
  private readonly graphStashes = computed(
    () => this.git.repository()?.stashes ?? [],
    { equal: Object.is },
  );
  protected readonly hostedReviewRequests = computed(() =>
    hostedReviewRequestsForRemotes(this.graphRemotes()),
  );
  private readonly graphCommitByOid = computed(() => {
    const commitsByOid = new Map<string, CommitSummary>();
    for (const commit of this.graphCommits()) commitsByOid.set(commit.oid, commit);
    return commitsByOid;
  });
  private readonly branchByDecoration = computed(() => {
    const index = new Map<string, Branch>();
    for (const branch of this.graphBranches()) {
      index.set(branch.fullName, branch);
      const namespace = branch.remote ? 'remotes' : 'heads';
      for (const key of [branch.name, `${namespace}/${branch.name}`]) {
        if (!index.has(key)) index.set(key, branch);
      }
    }
    return index;
  });
  private referencePresentationBranches: readonly Branch[] | null = null;
  private readonly referencePresentationCache = new Map<string, ReferencePresentation>();
  private contextMenuReturnFocus: HTMLElement | null = null;
  private fileContextMenuReturnFocus: HTMLElement | null = null;
  private filePathCopyGeneration = 0;
  private sidebarCopyGeneration = 0;
  private diffPathCopyGeneration = 0;
  private diffPatchCopyGeneration = 0;
  private commitOidCopyGeneration = 0;
  private sidebarActionMenuReturnFocus: HTMLElement | null = null;
  protected readonly sidebarActionMenuPosition = signal({ x: 8, y: 8 });
  private sidebarItemMenuAnchor = { x: 8, y: 8 };
  private readonly sidebarItemMenuScope = signal<string | null>(null);
  private sidebarContextMenuReturnFocus: HTMLElement | null = null;
  private branchDropMenuReturnFocus: HTMLElement | null = null;
  private focusedBranchDrop: ReviewedBranchPair | null = null;
  private repositoryTabMenuReturnFocus: HTMLElement | null = null;
  private terminalOpener: HTMLElement | null = null;
  private fileActionReturnFocus: HTMLElement | null = null;
  private destructiveReviewFocusGeneration = 0;
  private readonly graphCommitChildrenByOid = computed(() => {
    const children = new Map<string, CommitSummary[]>();
    for (const commit of this.graphCommits()) {
      for (const parent of commit.parents) {
        const entries = children.get(parent) ?? [];
        entries.push(commit);
        children.set(parent, entries);
      }
    }
    return children;
  });
  protected readonly shortcutPlatform = shortcutPlatform(
    typeof navigator === 'undefined' ? '' : navigator.platform,
  );
  protected readonly hint = (id: ShortcutId, separator = ' ') => {
    const chords = shortcutChords(id, this.shortcutPlatform);
    return (id === 'redo' && this.shortcutPlatform === 'apple' ? chords[1] ?? chords[0] : chords[0]).keys.join(separator);
  };
  protected readonly ariaShortcut = (id: ShortcutId) => {
    const custom = customShortcutChord(id, this.shortcutPlatform);
    if (custom) return custom.keys.join('+').replace('Ctrl', 'Control').replace('⌘', 'Meta');
    const keys = this.hint(id, '+').split('+').slice(1).join('+');
    return 'Control+' + keys + ' Meta+' + keys;
  };
  protected readonly primaryShortcutKey = this.shortcutPlatform === 'apple' ? '⌘' : 'Ctrl';
  protected readonly alternateShortcutKey = this.shortcutPlatform === 'apple' ? 'Option' : 'Alt';
  protected readonly favoriteShortcut = this.shortcutPlatform === 'apple' ? '⌘ Control' : 'Ctrl Alt';
  protected readonly fullscreenShortcut = this.hint('fullscreen');
  protected get undoShortcut(): string { return this.hint('undo'); }
  protected get redoShortcut(): string { return this.hint('redo'); }
  protected readonly firstCommitShortcut = this.shortcutPlatform === 'apple' ? '⌘ ↑' : 'Ctrl Home';
  protected readonly lastCommitShortcut = this.shortcutPlatform === 'apple' ? '⌘ ↓' : 'Ctrl End';
  protected readonly commitMessage = signal('');
  protected readonly commitDescription = signal('');
  protected readonly stashMessage = signal('');
  private stashMessageRevision = 0;
  protected readonly stashDialog = signal<StashDialogRequest | null>(null);
  protected readonly ownsStashDialog = (request: StashDialogRequest): boolean =>
    this.stashDialog() === request && this.ownsCheckoutVisitReview(request);

  protected closeStashDialog(request: StashDialogRequest, restoreFocus = true): void {
    if (this.stashDialog() !== request) return;
    this.stashDialog.set(null);
    const focusLease = this.deferredGitActionLease();
    if (restoreFocus) queueMicrotask(() => {
      const opener = request.returnFocus;
      if (this.ownsCheckoutVisitReview(request) && this.canRestoreDeferredFocus(focusLease, request)
        && opener?.isConnected && !opener.closest('[inert]')) opener.focus();
    });
  }
  protected readonly coAuthors = signal<CoAuthor[]>([]);
  protected readonly coAuthorPickerOpen = signal(false);
  protected readonly coAuthorName = signal('');
  protected readonly coAuthorEmail = signal('');
  protected readonly branchCreatorOpen = signal(false);
  protected readonly branchName = signal('');
  protected readonly branchCreationError = signal<string | null>(null);
  private branchCreatorReturnFocus: HTMLElement | null = null;
  private branchCreatorPreviousLocalHeight: number | null = null;
  protected readonly amendPrevious = signal(false);
  protected readonly commitFixup = signal<PreparedCommitFixup | null>(null);
  protected readonly skipGitHooks = signal(false);
  protected readonly commitPolicy = signal<CommitPolicy>({ signOff: false, allowEmpty: false, author: null, committer: null });
  protected readonly commitPolicyOpen = signal(false);
  protected readonly signCommit = signal(false);
  protected readonly pushAfterCommit = signal(false);
  private readonly commitTabLease = computed(() => ({
    workspaceId: this.git.activeWorkspaceId(),
    repositoryId: this.git.activeRepositoryId(),
  }));
  private readonly commitSubmission = computed(() => {
    const fixup = this.commitFixup();
    const trailers = this.coAuthors()
      .map((author) => `Co-authored-by: ${author.name} <${author.email}>`)
      .join('\n');
    return {
      message: [this.commitMessage().trim(), this.commitDescription().trim(), trailers].filter(Boolean).join('\n\n'),
      pushAfter: fixup ? false : this.pushAfterCommit(),
      options: {
        amend: fixup ? false : this.amendPrevious(),
        skipHooks: this.skipGitHooks(),
        sign: this.signCommit(),
        ...(fixup ? { signOff: false, allowEmpty: false, author: null, committer: null, fixupTarget: fixup.target } : this.commitPolicy()),
      },
    };
  });
  protected readonly commitEditReview = signal<CommitEditReview | null>(null);
  private readonly commitEditSubmitting = signal<CommitEditReview | null>(null);
  protected readonly commitMessageEditing = computed(() => this.commitEditReview() !== null);
  protected readonly editedCommitOid = computed(() => this.commitEditReview()?.targetOid ?? null);
  protected readonly editedCommitAuthorName = signal('');
  protected readonly editedCommitAuthorEmail = signal('');
  protected readonly editedCommitSummary = signal('');
  protected readonly editedCommitDescription = signal('');
  protected readonly editedCommitCoAuthors = signal<CoAuthor[]>([]);
  protected readonly commitEditFormView: CommitEditFormView = {
    authorName: this.editedCommitAuthorName,
    authorEmail: this.editedCommitAuthorEmail,
    summary: this.editedCommitSummary,
    description: this.editedCommitDescription,
    coAuthors: this.editedCommitCoAuthors,
    authorValid: () => this.editedCommitAuthorValid(),
    published: () => this.editedCommitIsPublished(),
    rewriteCount: () => this.editedCommitRewriteCount(),
    busy: () => this.git.busy(),
    authorColor: (name, email) => this.authorColor(name, email),
    initials: (name) => this.initials(name),
  };
  protected readonly mergePreviewRequest = signal<MergePreviewDialogRequest | null>(null);
  protected readonly integrationRequest = signal<IntegrateBranchDialogRequest | null>(null);
  /** Relationship between the dragged and target branches, shown in the drop menu. */
  private readonly branchDropComparison = signal<BranchComparison | null>(null);
  protected readonly actionOverlays = new OverlayController<ActionOverlay>();
  protected readonly contextMenu = computed(() => {
    const active = this.actionOverlays.activeOverlay();
    if (active?.kind !== 'context') return null;
    return active.value.repositoryVisit === undefined
      || active.value.repositoryVisit === this.git.activeRepositoryReadScope() ? active.value : null;
  });
  private readonly graphMenuVisit = effect(() => {
    const kind = this.actionOverlays.activeOverlay()?.kind;
    if ((kind === 'context' && !this.contextMenu()) || (kind === 'stash' && !this.stashContextMenu())) {
      untracked(() => this.dismissGraphActionMenu(false));
    }
  });
  protected readonly fileToolsDialog = signal<FileToolsDialogRequest | null>(null);
  protected openFileTools(action: FileToolsDialogRequest['action'] = null, returnFocus: HTMLElement | null = null): void {
    const repoId = this.git.activeRepositoryId();
    if (!repoId || this.git.busy() || this.fileContentDialog()) return;
    this.appMenuOpen.set(false);
    this.fileToolsDialog.set({ id: crypto.randomUUID(), repoId, action,
      returnFocus: returnFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null) });
  }
  protected closeFileTools(): void {
    const opener = this.fileToolsDialog()?.returnFocus; this.fileToolsDialog.set(null);
    queueMicrotask(() => { if (!this.fileToolsDialog() && opener?.isConnected && !opener.closest('[inert]')) opener.focus(); });
  }
 protected fileToolsChanged(repoId: string): void { this.scheduleRepositoryRefresh(repoId); }
  protected readonly fileContentDialog = signal<FileContentDialogRequest | null>(null);
  protected readonly editorDraftRecoveryOpen = signal(false);
  private editorDraftRecoveryReturnFocus: HTMLElement | null = null;
  protected readonly windowsLauncherOpen = signal(false);
  protected readonly windowsLauncherAvailable = computed(() => this.git.systemInfo()?.windowsSubsystemForLinux === true && this.git.systemInfo()?.windowsInteropAvailable === true && !this.git.browserPreview());
  private windowsLauncherReturnFocus: HTMLElement | null = null;
  protected readonly repositoryLinkDialog = signal<RepositoryLinkDialogRequest | null>(null);
  protected readonly fileActionMenu = computed(() => {
    const active = this.actionOverlays.activeOverlay();
    return active?.kind === 'file' || active?.kind === 'commitFile' ? active : null;
  });
  protected readonly fileContextMenu = computed(() => {
    const active = this.fileActionMenu();
    return active?.kind === 'file' ? active.value : null;
  });
  protected readonly commitFileContextMenu = computed(() => {
    const active = this.fileActionMenu();
    return active?.kind === 'commitFile' ? active.value : null;
  });
  protected readonly stashContextMenu = computed(() => {
    const active = this.actionOverlays.activeOverlay();
    return active?.kind === 'stash' && active.value.checkoutVisit === this.git.activeRepositoryReadScope()
      ? active.value : null;
  });
  // Refitting the loading or loaded menu must not retire its rendered keyboard/action request.
  protected readonly graphActionMenuPosition = linkedSignal(() => {
    const menu = this.contextMenu() ?? this.stashContextMenu();
    return { x: menu?.x ?? 0, y: menu?.y ?? 0 };
  });
  protected readonly selectedPanelFiles = signal<string[]>([]);
  protected readonly panelFileSelectionSource = signal<'commit' | 'comparison' | null>(null);
  protected readonly panelFileSelectionAnchor = signal<string | null>(null);
  protected readonly appMenuOpen = signal(false);
  protected readonly zoomControlsWidth = signal(208);
  protected readonly workspaceMenuOpen = signal(false);
  protected readonly branchWorkflowRequest = signal<BranchWorkflowDialogRequest | null>(null);
  protected readonly workspaceCenterRequest = signal<WorkspaceCenterRequest | null>(null);
  protected readonly startupMessages = STARTUP_WORKSPACE_MESSAGES;
  protected readonly changeCopy = WORKING_TREE_MESSAGES;
  protected readonly fileReviewCopy = FILE_REVIEW_SHELL_MESSAGES;
  protected readonly commitCopy = COMMIT_COMPOSER_MESSAGES;
  protected readonly savedRepositoryRestoreWarning = computed(() => {
    let failed = 0;
    for (const phase of this.git.savedRepositoryRestorePaths().values()) {
      if (phase === 'failed') failed++;
    }
    return failed ? this.startupMessages.failedSavedRepositories(failed) : '';
  });
  protected readonly workspaceDialogMode = signal<'create' | 'rename' | null>(null);
  protected readonly workspaceName = signal('');
  protected readonly pendingWorkspaceDelete = signal<RepositoryWorkspace | null>(null);
  protected readonly workspaceNameConflict = computed(() => {
    const name = this.workspaceName().trim().toLocaleLowerCase();
    const mode = this.workspaceDialogMode();
    if (!name || !mode) return false;
    const activeId = this.git.activeWorkspaceId();
    return this.git.workspaces().some((workspace) =>
      workspace.name.toLocaleLowerCase() === name
      && (mode === 'create' || workspace.id !== activeId));
  });
  protected readonly workspaceMenuItems = computed(() => {
    const activeWorkspaceId = this.git.activeWorkspaceId();
    const workspaces = this.git.workspaces();
    const active = workspaces.find((workspace) => workspace.id === activeWorkspaceId);
    const ordered = active
      ? [active, ...workspaces.filter((workspace) => workspace.id !== activeWorkspaceId)]
      : workspaces;
    const activeRepositoryPaths = this.git.repositories().map((repository) => repository.path);
    return ordered.map((workspace) => {
      const paths = workspace.id === activeWorkspaceId && activeRepositoryPaths.length
        ? activeRepositoryPaths
        : workspace.repositoryPaths;
      const repositoryLabels = [...new Set(paths)].map((path) => this.git.pathLabel(path));
      const shortcutIndex = workspaces.indexOf(workspace) + 1;
      return {
        workspace,
        current: workspace.id === activeWorkspaceId,
        shortcutIndex: shortcutIndex <= 9 ? shortcutIndex : null,
        repositoryCount: this.git.workspaceRepositoryCount(workspace),
        repositoryLabels,
        repositorySummary: !repositoryLabels.length
          ? 'No repositories yet'
          : repositoryLabels.length === 1
            ? repositoryLabels[0]
            : `${repositoryLabels[0]} + ${repositoryLabels.length - 1} more`,
      };
    });
  });
  protected readonly repositoryTabsOpen = signal(false);
  protected readonly repositoryTabOverflow = signal(repositoryTabOverflowState({
    scrollPosition: 0,
    viewportWidth: 0,
    contentWidth: 0,
  }));
  protected readonly toolbarRemoteMenuOpen = signal(false);
  protected readonly selectedRemoteName = signal('');
  private readonly toolbarCheckoutRequest = signal<{ readonly scope: string } | null>(null);
  protected readonly toolbarCheckoutMenuOpen = computed(() =>
    this.toolbarCheckoutRequest()?.scope === this.git.activeRepositoryReadScope());
  private readonly retireToolbarCheckoutPicker = effect(() => {
    const request = this.toolbarCheckoutRequest();
    if (request && request.scope !== this.git.activeRepositoryReadScope()) this.closeToolbarCheckoutMenu();
  });
  protected readonly toolbarBranchQuery = signal('');
  protected readonly repositoryTabMenu = computed(() => {
    const active = this.actionOverlays.activeOverlay();
    return active?.kind === 'repositoryTab' ? active.value : null;
  });
  protected readonly repositoryTabMenuRepository = computed(() => {
    const menu = this.repositoryTabMenu();
    return menu ? this.git.repositories().find((repository) => repository.id === menu.repoId) ?? null : null;
  });
  protected readonly repositoryTabsToRightCount = computed(() => {
    const target = this.repositoryTabMenuRepository();
    if (!target) return 0;
    const index = this.git.repositories().findIndex((repository) => repository.id === target.id);
    return index < 0 ? 0 : this.git.repositories().length - index - 1;
  });
  protected readonly remoteGroupMenu = computed(() => {
    const active = this.actionOverlays.activeOverlay();
    return active?.kind === 'remoteGroup' ? active.value : null;
  });
  protected readonly repositoryAlias = signal('');
  protected readonly repositoryAliasEditing = signal(false);
  protected readonly preferencesOpen = signal(false);
  protected readonly preferencesFocusSparseEditor = signal(false);
  protected readonly preferencesSection = signal<PreferencesSection>('general');
  protected readonly resetUiConfirmation = signal(false);
  protected readonly identityPopover = linkedSignal<string, null | 'summary' | IdentityEditReview>({
    source: this.git.activeRepositoryReadScope, computation: () => null,
  });
  protected readonly identityEditReview = computed(() => {
    const state = this.identityPopover();
    return state === 'summary' ? null : state;
  });
  protected readonly identityName = signal('');
  protected readonly identityEmail = signal('');
  protected readonly repositoryDialog = signal<RepositoryDialogMode | null>(null);
  protected readonly repositoryDialogFocusRequest = signal(0);
  private repositoryChooserRequest = 0;
  protected readonly ownsRepositoryDialog = (request: number): boolean =>
    this.repositoryDialog() !== null && this.repositoryDialogFocusRequest() === request;
  private readonly repositoryManager = viewChild<unknown, ElementRef<HTMLElement>>('repositoryManager', { read: ElementRef });
  private readonly repositoryManagerLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('repositoryManagerLoaderClose');
  private readonly repositoryManagerLoaderFocus = effect(() => {
    const button = this.repositoryManagerLoaderClose()?.nativeElement;
    if (button) afterNextRender(() => {
      if (this.repositoryDialog() && this.repositoryManagerLoaderClose()?.nativeElement === button && button.isConnected) button.focus();
    }, { injector: this.injector });
  });
  protected readonly worktreeDialogOpen = signal(false);
  protected readonly worktreeEditorOwner = signal<RepositoryEditorOwner | null>(null);
  protected readonly worktreeBranch = signal('');
  protected readonly worktreeBase = signal('');
  protected readonly worktreeParent = signal('');
  protected readonly worktreeFolder = signal('');
  protected readonly worktreeHandoff = signal<'none' | 'terminal'>('none');
  protected readonly worktreeCreationSource = signal<string | null>(null);
  private readonly sidebarItemOverlay = computed(() => {
    const active = this.actionOverlays.activeOverlay();
    return (active?.kind === 'worktree' || active?.kind === 'submodule')
      && this.sidebarItemMenuScope() === this.git.activeRepositoryReadScope() ? active : null;
  });
  protected readonly worktreeMenuPath = computed(() => {
    const active = this.sidebarItemOverlay();
    return active?.kind === 'worktree' ? active.value : null;
  });
  protected readonly worktreeMoveRequest = signal<WorktreeMoveRequest | null>(null);
  protected readonly ownsWorktreeMove = (request: WorktreeMoveRequest): boolean =>
    this.worktreeMoveRequest() === request && this.ownsRepositoryScope(request);

  protected readonly worktreeLockRequest = signal<WorktreeLockRequest | null>(null);
  protected readonly ownsWorktreeLock = (request: WorktreeLockRequest): boolean =>
    this.worktreeLockRequest() === request && this.git.activeRepositoryReadScope() === request.scope;

  private readonly worktreeLockLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('worktreeLockLoaderClose');
  private readonly worktreeLockLoaderFocus = afterRenderEffect(() => {
    this.worktreeLockLoaderClose()?.nativeElement.focus();
  });

  protected handleWorktreeLockLoaderKey(event: KeyboardEvent, request: WorktreeLockRequest): void {
    if (!this.ownsWorktreeLock(request)) return;
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); this.closeWorktreeLock(request); }
    else this.cycleDialogFocus(event.currentTarget as HTMLElement, event);
  }

  protected closeWorktreeLock(request: WorktreeLockRequest, restoreFocus = true): void {
    if (this.worktreeLockRequest() !== request) return;
    this.worktreeLockRequest.set(null);
    if (!restoreFocus) return;
    afterNextRender(() => {
      if (this.worktreeLockRequest() || this.git.activeRepositoryReadScope() !== request.scope) return;
      const opener = request.returnFocus;
      if (opener?.isConnected && opener.getClientRects().length && !opener.closest('[inert]')) {
        opener.focus();
        return;
      }
      const replacement = [...document.querySelectorAll<HTMLButtonElement>('button[data-worktree-path]')]
        .find(button => button.dataset['worktreePath'] === request.worktree.path);
      if (replacement?.getClientRects().length) replacement.focus();
      else document.querySelector<HTMLButtonElement>('button[aria-label="Open left panel"]')?.focus();
    }, { injector: this.injector });
  }

  protected closeWorktreeMove(request: WorktreeMoveRequest, movedPath?: string, restoreFocus = true): void {
    if (this.worktreeMoveRequest() !== request) return;
    this.worktreeMoveRequest.set(null);
    const focusLease = this.deferredGitActionLease();
    if (restoreFocus) afterNextRender(() => {
      if (!this.canRestoreDeferredFocus(focusLease, request)) return;
      const opener = request.returnFocus;
      const replacement = movedPath ? [...document.querySelectorAll<HTMLButtonElement>('button[data-worktree-path]')]
        .find(button => button.dataset['worktreePath'] === movedPath) : null;
      if (opener?.isConnected && opener.getClientRects().length && !opener.closest('[inert]')) opener.focus();
      else if (replacement?.getClientRects().length) replacement.focus();
      else document.querySelector<HTMLButtonElement>('button[aria-label="Open left panel"]')?.focus();
    }, { injector: this.injector });
  }
  protected readonly worktreeRegistrationRequest = signal<WorktreeRegistrationRequest | null>(null);
  protected readonly documentation = inject(GitDocumentationService);
  protected readonly lfsTrackingRequest = signal<LfsTrackingRequest | null>(null);
  protected readonly submoduleMenuPath = computed(() => {
    const active = this.sidebarItemOverlay();
    return active?.kind === 'submodule' ? active.value : null;
  });
  protected readonly sidebarItemActionsView = computed<SidebarItemActionsView | null>(() => {
    const menu = this.sidebarItemOverlay();
    if (!menu) return null;
    const repo = this.git.repository();
    const busy = this.git.busy();
    if (menu.kind === 'worktree') {
      const item = repo?.worktrees.find(worktree => worktree.path === menu.value);
      return item ? { kind: 'worktree', item, busy, menuOwner: menu, open: this.isWorktreeOpen(item.path) } : null;
    }
    const item = repo?.submodules.find(submodule => submodule.path === menu.value);
    return item ? { kind: 'submodule', item, busy, menuOwner: menu } : null;
  });
  protected readonly referencePaneMenu = computed(() => {
    const active = this.actionOverlays.activeOverlay();
    return active?.kind === 'referencePane' ? active.value : null;
  });
  protected readonly submoduleDialogOpen = signal(false);
  protected readonly submoduleEditorOwner = signal<RepositoryEditorOwner | null>(null);
  protected readonly submoduleUrl = signal('');
  protected readonly submodulePath = signal('');
  protected readonly remoteDialog = signal<RemoteDialogMode | null>(null);
  protected readonly remoteEditorOwner = signal<RepositoryEditorOwner | null>(null);
  protected readonly remoteName = signal('');
  /** Name of the remote being edited; differs from `remoteName` while a rename is pending. */
  protected readonly remoteDialogOriginalName = signal('');
  protected readonly remoteNameTaken = computed(() => {
    const name = this.remoteName().trim();
    const original = this.remoteDialog() === 'edit' ? this.remoteDialogOriginalName() : null;
    return !!name && name !== original
      && !!this.git.repository()?.remotes.some((remote) => remote.name === name);
  });
  protected readonly remoteUrl = signal('');
  protected readonly remotePushUrl = signal('');
  private initialRemotePushUrl = '';
  protected readonly remoteDialogIcon = signal<RemoteLocationIcon>('remote');
  protected readonly remoteRemovalOwner = signal<PendingRemoteRemoval | null>(null);
  protected readonly pendingRemoteRemoval = computed(() => this.remoteRemovalOwner()?.remote ?? null);
  protected readonly lfsPruneReview = signal<CheckoutVisitReview | null>(null);
  protected readonly pendingLfsPrune = computed(() => this.lfsPruneReview() !== null);
  protected readonly lfsPrunePreview = signal<LfsPrunePreview | null>(null);
  protected readonly lfsPruneReviewing = signal(false);
  protected readonly pendingSparseCheckoutReview = signal<SparseCheckoutReview | null>(null);
  protected readonly pendingSparseCheckoutAction = computed(() => this.pendingSparseCheckoutReview()?.action ?? null);
  protected readonly pendingWorktreeAction = signal<PendingWorktreeRemoval | null>(null);
  protected readonly forceWorktreeRemoval = signal(false);
  protected readonly activityLogOpen = signal(false);
  private readonly activityLogLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('activityLogLoaderClose');
  protected readonly activityLogMayTakeFocus = (): boolean => {
    const active = document.activeElement;
    return this.activityLogOpen() && (active === document.body || active === this.activityLogOpener
      || active === this.activityLogLoaderClose()?.nativeElement);
  };
  private readonly activityLogLoaderFocus = afterRenderEffect(() => {
    const button = this.activityLogLoaderClose()?.nativeElement;
    if (button && this.activityLogMayTakeFocus()) button.focus({ preventScroll: true });
  });
  private readonly recoveryHistoryOwner = signal<RepositoryReviewScope | null>(null);
  protected readonly recoveryHistoryOpen = computed(() => !!this.recoveryHistoryOwner());
  private readonly recoveryHistoryLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('recoveryHistoryLoaderClose');
  private readonly recoveryHistoryLoaderFocus = afterRenderEffect(() => {
    if (this.recoveryHistoryOpen()) this.recoveryHistoryLoaderClose()?.nativeElement.focus();
  });
  protected readonly recoveryReadError = signal<string | null>(null);
  protected readonly recoveryQuery = signal('');
  protected readonly recoveryBranchEntry = signal<ReflogEntry | null>(null);
  protected readonly recoveryBranchName = signal('');
  protected readonly recoveryBranchError = signal<string | null>(null);
  protected readonly terminalOpen = signal(false);
  protected readonly terminalRepositoryId = signal<string | null>(null);
  protected readonly terminalRepositoryIds = signal<string[]>([]);
  protected readonly automaticTerminal = signal(false);
  private readonly pinCheckout = computed(() => {
    const repo = this.git.repository();
    return repo && !repo.status.filesUnscanned && !this.git.browserPreview() ? repo.id : null;
  });
  private readonly restoreTerminalPins = effect((cleanup) => {
    const id = this.pinCheckout();
    if (!id) return;
    // Leave first-status rendering alone. Never visit an inactive checkout's storage.
    const frame = requestAnimationFrame(() => {
      const repo = this.git.repository();
      if (repo?.id !== id || this.terminalOpen() || !readTerminalPins(repo.path)?.visible) return;
      this.showTerminalForRepository(id, true);
    });
    cleanup(() => cancelAnimationFrame(frame));
  });
  protected readonly activityLogTab = signal<ActivityLogTab>('repository');
  protected readonly contextBranchName = signal('');
  protected readonly contextBranchCreator = signal<ContextBranchCreation | null>(null);
  protected readonly contextBranchCreatorReviews = computed(() => {
    const request = this.contextBranchCreator(); return request ? [request] : [];
  });
  private contextBranchCreatorRevision = 0;
  protected readonly contextBranchError = signal<string | null>(null);
  private contextMenuGeneration = 0;
  protected readonly contextTagName = signal('');
  private readonly tagCreationError = signal<string | null>(null);
  protected readonly pendingTagTarget = signal<{
    oid: string; label: string; repositoryId: string; repositoryPath: string; returnFocus: HTMLElement | null;
  } | null>(null);
  protected readonly tagCreationKind = signal<'lightweight' | 'annotated'>('lightweight');
  protected readonly tagCreationMessage = signal('');
  protected readonly contextRenameName = signal('');
  protected readonly pendingHistoryAction = signal<OwnedHistoryAction | null>(null);
  protected readonly historyMainline = signal<number | null>(null);
  protected readonly historyNoCommit = signal(false);
  protected readonly historyMergeParents = computed(() => {
    const action = this.pendingHistoryAction();
    if (!action || action.kind === 'reset' || action.kind === 'split' || action.kind === 'checkout-commit') return [];
    return action.oids.flatMap(oid => {
      const commit = this.graphCommitByOid().get(oid)
        ?? (this.externalHistoryCommit()?.oid === oid ? this.externalHistoryCommit() : null);
      return commit && commit.parents.length > 1 ? commit.parents : [];
    });
  });
  protected readonly historyCheckoutReady = computed(() => {
    const review = this.pendingHistoryAction();
    if (review?.kind !== 'checkout-commit') return true;
    const repo = this.git.repository();
    return !!repo && review.checkout.scope === this.git.activeRepositoryReadScope()
      && repo.path === review.checkout.path && repo.headOid === review.checkout.headOid
      && repo.status.branch === review.checkout.branch;
  });
  protected readonly pendingBisectStart = signal<PendingBisectStart | null>(null);
  protected readonly bisectKeepCheckout = signal(false);
  protected readonly bisectFirstParent = signal(false);
  protected readonly bisectCheckoutNeedsCleanFiles = computed(() => {
    const status = this.git.repository()?.status;
    return !!(status?.entryCount || status?.filesUnscanned || status?.entriesTruncated);
  });
  protected readonly bisectVoteTarget = computed<BisectVoteTarget | null>(() => {
    const candidate = this.git.bisectCandidate();
    return candidate ? { checkoutScope: this.git.activeRepositoryReadScope(), candidate } : null;
  });
  protected readonly pendingBranchRename = signal<PendingBranchRename | null>(null);
  private readonly branchRenameInput = viewChild<ElementRef<HTMLInputElement>>('branchRenameInput');
  protected readonly pendingBranchAction = signal<PendingBranchAction | null>(null);
  protected readonly pendingStoredReferenceDelete = signal<PendingStoredReferenceDelete | null>(null);
  protected readonly pendingBranchUpstream = signal<PendingBranchUpstream | null>(null);
  protected readonly branchUpstreamChoice = signal('');
  protected readonly tagCreationView = computed(() => ({
    target: this.pendingTagTarget()!, name: this.contextTagName, kind: this.tagCreationKind,
    message: this.tagCreationMessage, signed: this.signNewTag, busy: this.git.busy, error: this.tagCreationError,
    shortOid: this.shortOid.bind(this), submit: this.submitTagCreation.bind(this),
    close: () => this.closeReferenceEditor('tag'),
    key: (event: KeyboardEvent) => this.handleReferenceEditorKey(event, 'tag'),
  }));
  protected readonly branchUpstreamView = computed(() => ({
    target: this.pendingBranchUpstream()!, choice: this.branchUpstreamChoice,
    branches: this.remoteUpstreamBranches, busy: this.git.busy,
    confirm: this.confirmBranchUpstream.bind(this), close: () => this.closeReferenceEditor('upstream'),
    key: (event: KeyboardEvent) => this.handleReferenceEditorKey(event, 'upstream'),
  }));
  private readonly referenceEditorLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('referenceEditorLoaderClose');
  private readonly referenceEditorLoaderFocus = afterRenderEffect(() => this.referenceEditorLoaderClose()?.nativeElement.focus());
  private readonly referenceEditorScope = effect(() => {
    const tag = this.pendingTagTarget();
    const upstream = this.pendingBranchUpstream();
    if (tag && !this.ownsRepositoryScope(tag)) untracked(() => this.pendingTagTarget.set(null));
    if (upstream && !this.ownsRepositoryScope(upstream)) untracked(() => this.pendingBranchUpstream.set(null));
  });

  private readonly repositorySetupScope = effect(() => {
    const worktree = this.worktreeEditorOwner();
    const submodule = this.submoduleEditorOwner();
    const remote = this.remoteEditorOwner();
    const removal = this.remoteRemovalOwner();
    const sparseReview = this.pendingSparseCheckoutReview();
    const worktreeRemoval = this.pendingWorktreeAction();
    const branchReview = this.pendingBranchAction();
    const rename = this.pendingBranchRename();
    const contextCreation = this.contextBranchCreator();
    const reference = this.referenceAction();
    const stash = this.stashDialog();
    const stashDelete = this.pendingStashDelete();
    const stashClear = this.pendingStashClear();
    const fetch = this.fetchRequest();
    const move = this.worktreeMoveRequest();
    const lock = this.worktreeLockRequest();
    const publish = this.pendingPublishBranch();
    const force = this.pendingForcePush();
    const lfs = this.lfsPruneReview();
    if (worktree && !this.ownsRepositoryScope(worktree)) untracked(() => this.closeWorktreeDialog(false));
    if (submodule && !this.ownsRepositoryScope(submodule)) untracked(() => this.closeSubmoduleDialog(false));
    if (remote && !this.ownsRepositoryScope(remote)) untracked(() => this.closeRemoteDialog(false));
    if (removal && !this.ownsCheckoutVisitReview(removal)) untracked(() => this.closeRemoteRemoval(false, removal));
    if (sparseReview && !this.ownsCheckoutVisitReview(sparseReview)) untracked(() => this.closeSparseCheckoutConfirmation(false, sparseReview));
    if (worktreeRemoval && !this.ownsCheckoutVisitReview(worktreeRemoval)) untracked(() => this.closeWorktreeRemoval(false, worktreeRemoval));
    if (fetch && !this.ownsFetchOptions(fetch)) untracked(() => this.closeFetchOptions(fetch, false));
    if (move && !this.ownsRepositoryScope(move)) untracked(() => this.closeWorktreeMove(move, undefined, false));
    if (lock && !this.ownsWorktreeLock(lock)) untracked(() => this.closeWorktreeLock(lock, false));
    if (stash && !this.ownsCheckoutVisitReview(stash)) untracked(() => this.closeStashDialog(stash, false));
    if (stashDelete && !this.ownsStashDeleteReview(stashDelete)) untracked(() => this.pendingStashDelete.set(null));
    if (stashClear && !this.ownsStashClearReview(stashClear)) untracked(() => this.pendingStashClear.set(null));
    if (reference && !this.ownsCheckoutVisitReview(reference)) untracked(() => this.closeReferenceAction(reference, false));
    if (contextCreation && !this.ownsRepositoryScope(contextCreation)) untracked(() => this.dismissGraphActionMenu(false));
    if (rename && !this.ownsCheckoutVisitReview(rename)) untracked(() => this.closeBranchRename(false, rename));
    if (branchReview && !this.ownsCheckoutVisitReview(branchReview)) untracked(() => this.dismissBranchConfirmation(false, branchReview));
    if (publish && !this.ownsCheckoutVisitReview(publish)) untracked(() => this.closePublishBranch(false, publish));
    if (force && !this.ownsCheckoutVisitReview(force)) untracked(() => this.closeForcePush(false, force));
    if (lfs && !this.ownsCheckoutVisitReview(lfs)) untracked(() => this.closeLfsPrune(false, lfs));
  });

  private captureRepositoryEditorOwner(): RepositoryEditorOwner | null {
    const repository = this.git.repository();
    return repository ? { repositoryId: repository.id, repositoryPath: repository.path } : null;
  }

  private ownsRepositoryScope(target: { repositoryId: string; repositoryPath: string }): boolean {
    const repository = this.git.repository();
    return repository?.id === target.repositoryId && repository.path === target.repositoryPath;
  }

  protected closeReferenceEditor(kind: 'tag' | 'upstream'): void {
    const target = kind === 'tag' ? this.pendingTagTarget() : this.pendingBranchUpstream();
    if (kind === 'tag') this.pendingTagTarget.set(null);
    else this.pendingBranchUpstream.set(null);
    if (target && this.ownsRepositoryScope(target)) this.restoreDialogFocus(target.returnFocus);
  }

  protected handleReferenceEditorKey(event: KeyboardEvent, kind: 'tag' | 'upstream'): void {
    // Closing retires the request before Angular removes its DOM. An obsolete
    // form must not swallow the next global shortcut in that render interval.
    if (kind === 'tag' ? !this.pendingTagTarget() : !this.pendingBranchUpstream()) return;
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); this.closeReferenceEditor(kind); }
    else this.cycleDialogFocus(event.currentTarget as HTMLElement, event);
  }
  protected readonly pendingPublishBranch = signal<PendingPublishBranch | null>(null);
  protected readonly publishRemote = signal('');
  protected readonly pendingFileAction = signal<FileActionReview | null>(null);
  private fileActionGeneration = 0;
  protected readonly fileConfirmationDetailsReady = signal<PendingFileAction | null>(null);
  private blockedDiscardBackFocus: PendingFileAction | null = null;
  protected readonly blockedDiscardChoicePaths = signal<string[] | null>(null);
  protected readonly blockedDiscardChoiceSelectedPaths = signal<string[]>([]);
  protected readonly blockedDiscardChoiceLoading = signal(false);
  protected readonly blockedDiscardChoiceError = signal<string | null>(null);
  private blockedDiscardChoiceRequest = 0;
  protected readonly selectedDiscardPaths = signal<string[]>([]);
  protected readonly selectedDiscardPathSet = computed(() => new Set(this.selectedDiscardPaths()));
  protected readonly discardSelectionMode = signal(false);
  protected readonly savedDiscards = signal<DiscardRecovery[] | null>(null);
  protected readonly savedDiscardsRepositoryId = signal<string | null>(null);
  protected readonly savedDiscardsLoading = signal(false);
  protected readonly savedDiscardConfirmation = computed(() => {
    const kind = this.pendingFileAction()?.kind;
    return kind === 'recover-discard' || kind === 'forget-discard';
  });
  private savedDiscardsReturnFocus: HTMLElement | null = null;
  protected readonly referenceAction = signal<ReferenceActionRequest | null>(null);
  protected readonly ownsReferenceAction = (request: ReferenceActionRequest): boolean =>
    this.referenceAction() === request && this.ownsCheckoutVisitReview(request);

  protected closeReferenceAction(request: ReferenceActionRequest, restoreFocus = true): void {
    if (this.referenceAction() !== request) return;
    this.referenceAction.set(null);
    const focusLease = this.deferredGitActionLease();
    if (restoreFocus) queueMicrotask(() => {
      const opener = request.returnFocus;
      if (this.ownsCheckoutVisitReview(request) && this.canRestoreDeferredFocus(focusLease, request)
        && opener?.isConnected && !opener.closest('[inert]')) opener.focus();
    });
  }

  private ownsDeferredGitActionLease(lease: DeferredGitActionLease): boolean {
    return this.deferredGitActionLease() === lease
      && (!lease.reference || this.ownsReferenceAction(lease.reference))
      && (!lease.fetch || this.ownsFetchOptions(lease.fetch))
      && (!lease.worktree || this.ownsWorktreeMove(lease.worktree))
      && (!lease.stash || this.ownsStashDialog(lease.stash));
  }

  private canRestoreDeferredFocus(lease: DeferredGitActionLease, owner: RepositoryEditorOwner): boolean {
    // A newer review retires this focus intent even if it closes before render.
    return this.deferredGitActionLease() === lease
      && !(lease.reference || lease.fetch || lease.worktree || lease.stash)
      && this.ownsRepositoryScope(owner);
  }

  protected handleDeferredGitActionLoaderKey(event: KeyboardEvent, lease: DeferredGitActionLease): void {
    if (!this.ownsDeferredGitActionLease(lease)) return;
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); this.closeDeferredGitAction(lease); }
    else if (event.key === 'Tab') {
      event.preventDefault();
      (event.currentTarget as HTMLElement).querySelector<HTMLButtonElement>('button')?.focus();
    }
  }
  protected readonly signNewTag = signal(false);
  protected readonly pendingStashDelete = signal<StashDeleteRequest | null>(null);
  protected readonly pendingStashClear = signal<StashClearRequest | null>(null);
  protected readonly ownsStashDeleteReview = (request: StashDeleteRequest): boolean =>
    this.pendingStashDelete() === request && request.checkoutVisit === this.git.activeRepositoryReadScope();
  protected readonly ownsStashClearReview = (request: StashClearRequest): boolean =>
    this.pendingStashClear() === request && request.checkoutVisit === this.git.activeRepositoryReadScope();
  protected readonly stashRenameTarget = signal<StashEntry | null>(null);
  private stashRenameRepositoryId: string | null = null;
  protected readonly stashRenameMessage = signal('');
  protected readonly conflictOutput = signal('');
  protected readonly fetchRequest = signal<FetchDialogRequest | null>(null);
  protected readonly ownsFetchOptions = (request: FetchDialogRequest): boolean =>
    this.fetchRequest() === request && request.repositoryVisit === this.git.activeRepositoryReadScope();
  protected readonly deferredGitActionLease = computed<DeferredGitActionLease>(() => ({
    reference: this.referenceAction(), fetch: this.fetchRequest(), worktree: this.worktreeMoveRequest(), stash: this.stashDialog(),
  }));

  protected closeFetchOptions(request: FetchDialogRequest, restoreFocus = true): void {
    if (this.fetchRequest() !== request) return;
    this.fetchRequest.set(null);
    const focusLease = this.deferredGitActionLease();
    if (restoreFocus) queueMicrotask(() => {
      const opener = request.returnFocus;
      if (request.repositoryVisit === this.git.activeRepositoryReadScope() && this.canRestoreDeferredFocus(focusLease, request)
        && opener?.isConnected && !opener.closest('[inert]')) opener.focus();
    });
  }
  private conflictReturnFocus: HTMLElement | null = null;
  private conflictActionRequest = 0;
  protected readonly forceBranchDelete = signal(false);
  protected readonly resetMode = signal<'soft' | 'mixed' | 'hard'>('mixed');
  protected readonly resetPreview = signal<ResetPreview | null>(null);
  protected readonly resetPreviewBusy = signal(false);
  private resetPreviewRequest = 0;
  protected readonly operationRecoveries = signal<OperationRecovery[] | null>(null);
  protected readonly recoveryCaptureBusy = signal(false);
  protected readonly recoveryCaptureAction = signal<{ record: OperationRecovery; kind: 'restore' | 'remove' } | null>(null);
  protected readonly recoveryCaptureBranch = signal('');
  protected readonly filteredOperationRecoveries = computed(() => {
    const query = this.recoveryQuery().trim().toLowerCase();
    return (this.operationRecoveries() ?? []).filter((entry) =>
      !query || `${entry.label} ${entry.headOid} ${entry.id}`.toLowerCase().includes(query));
  });
  protected readonly commandPaletteOpen = signal(false);
  protected readonly keyboardShortcutsOpen = signal(false);
  protected readonly diffViewerOpen = signal(false);
  protected readonly diffFileMenuOpen = signal(false);
  protected readonly diffViewMode = signal<DiffViewMode>(this.readDiffViewMode());
  protected readonly diffWordWrap = signal(this.readDiffBoolean('word-wrap', false));
  protected readonly diffFontSize = signal(this.readDiffNumber('font-size', 13, [11, 12, 13, 14, 16]));
  protected readonly diffTabSize = signal(this.readDiffNumber('tab-size', 4, [2, 4, 8]));
  protected readonly activeDiffHunk = signal(0);
  protected readonly selectedDiffLineGroups = signal<string[]>([]);
  private readonly selectedDiffLineGroupSet = computed(() => new Set(this.selectedDiffLineGroups()));
  private readonly untrackedPaths = computed(() => new Set(
    (this.git.repository()?.status.entries ?? [])
      .filter((entry) => entry.indexStatus === '?')
      .map((entry) => entry.path),
  ));
  protected readonly diffInsightMode = signal<DiffInsightMode>('diff');
  protected readonly commandQuery = signal('');
  protected readonly commandPaletteScope = signal<CommandPaletteScope>('all');
  protected readonly commandPaletteVisit = signal(0);
  private readonly previousBranchLookup = signal<PreviousBranchLookup | null>(null);
  protected readonly commandPaletteNotice = computed(() => {
    const lookup = this.previousBranchLookup();
    return lookup && this.ownsPreviousBranchLookup(lookup) ? lookup : null;
  });
  private readonly retirePreviousBranchLookup = effect(() => {
    const lookup = this.previousBranchLookup();
    if (lookup && !this.ownsPreviousBranchLookup(lookup)) {
      if (this.commandPaletteOpen() && this.commandPaletteVisit() === lookup.visit) this.closeCommandPalette(false);
      else this.previousBranchLookup.set(null);
    }
  });
  protected readonly recentCommandIds = signal(this.readRecentCommandIds());
  /** User multiplier; 100% is always the automatic default for the current screen. */
  protected readonly zoomPercent = signal(this.readStoredZoom() ?? DEFAULT_ZOOM);
  /** Automatic scale derived from the screen size, recomputed when the display changes. */
  protected readonly autoZoom = signal(this.measureAutoZoom());
  protected readonly effectiveZoom = computed(() => effectiveZoom(this.autoZoom(), this.zoomPercent()));
  protected readonly defaultZoom = DEFAULT_ZOOM;
  protected readonly appTheme = signal<AppTheme>(this.readAppTheme());
  protected readonly startupLauncherRequested = signal(false);
  protected readonly appThemeOptions = APP_THEME_OPTIONS;
  protected readonly workingTreeViewMode = signal<WorkingTreeViewMode>(this.readWorkingTreeViewMode());
  protected readonly fileFilter = signal('');
  protected readonly commitOidCopyFeedback = signal<{ oid: string; scope: string; status: 'copied' | 'failed' } | null>(null);
  // The list owns the exact pixel offset; virtualization only needs the row.
  private readonly commitFilesFirstRow = signal(0);
  private readonly commitFilesViewportHeight = signal(0);
  private readonly workingTreeFilesScrollTop = { unstaged: signal(0), staged: signal(0) };
  private readonly referenceListScrollTop = {
    local: signal(0),
    remote: signal(0),
    tags: signal(0),
    stashes: signal(0),
  };
  private readonly referenceListViewportHeight = {
    local: signal(REFERENCE_SECTION_MAX_HEIGHT),
    remote: signal(REFERENCE_SECTION_MAX_HEIGHT),
    tags: signal(REFERENCE_SECTION_MAX_HEIGHT),
    stashes: signal(REFERENCE_SECTION_MAX_HEIGHT),
  };
  protected readonly fileFilterQuery = computed(() => this.fileFilter().trim().toLocaleLowerCase());
  protected readonly workingTreeSortAscending = signal(this.readUiPreference('working-tree-sort-ascending', true));
  protected readonly collapsedWorkingTreeDirectories = signal<string[]>([]);
  protected readonly collapsedCommitDirectories = signal<string[]>([]);
  protected readonly graphSettingsOpen = signal(false);
  protected readonly graphSettingsPosition = signal<{ x: number; y: number } | null>(null);
  private graphSettingsAnchor: { x: number; y: number } | null = null;
  protected readonly graphSettingsContent: GraphSettingsContentView = {
    graphColumnLabels: GRAPH_COLUMN_LABELS,
    graphColumnOrder: () => this.graphColumnOrder(),
    graphColumnVisible: column => this.isGraphColumnVisible(column),
    graphRequiredLaneCount: () => this.graphRequiredLaneCount(),
    graphMaximumWidth: () => this.graphMaximumWidth(),
    compactGraphColumn: () => this.compactGraphColumn(),
    showGraphScrollMarkers: () => this.showGraphScrollMarkers(),
    graphHorizontalScroll: () => this.graphHorizontalScroll(),
    smartBranchVisibility: () => this.smartBranchVisibility(),
    showCheckpoints: () => !!this.git.repository()?.showCheckpoints,
    checkpointVisibilityDisabled: () => this.git.busy() || this.git.historyLoading() || this.git.checkpointVisibilityUpdating(),
    fitGraphColumnToBranches: event => this.fitGraphColumnToBranches(event),
    setCompactGraphColumn: value => this.setCompactGraphColumn(value),
    setGraphScrollMarkers: value => this.setGraphScrollMarkers(value),
    setGraphHorizontalScroll: value => this.setGraphHorizontalScroll(value),
    setSmartBranchVisibility: value => this.setSmartBranchVisibility(value),
    setCheckpointVisibility: (value, element) => this.setCheckpointVisibility(value, element),
    setGraphColumn: (column, value) => this.setGraphColumn(column, value),
    moveGraphColumn: (column, direction) => this.moveGraphColumn(column, direction),
    restoreGraphDefaults: () => this.restoreGraphDefaults(),
  };
  protected readonly authorFilterOpen = signal(false);
  /** Author filter menu offset inside the graph header, aligned under its toggle. */
  protected readonly authorFilterPosition = signal({ x: 0, y: 25 });
  protected readonly authorFilter = signal<string | null>(null);
  protected readonly authorFilterQuery = signal('');
  protected readonly graphColumnOrder = signal<GraphColumn[]>([...DEFAULT_GRAPH_COLUMNS]);
  protected readonly graphDateFormat = signal<GraphDateFormat>(this.readGraphDateFormat());
  protected readonly authorMarkerStyle = signal<AuthorMarkerStyle>(this.readAuthorMarkerStyle());
  protected readonly draggedGraphColumn = signal<GraphColumn | null>(null);
  protected readonly toolbarOverlays = new OverlayController<
    { kind: ToolbarOptionsKind; scope: string } | { kind: 'moreActions' }
  >();
  protected readonly fetchMenuOpen = this.toolbarOverlays.isOpen('fetch');
  protected readonly pullMenuOpen = this.toolbarOverlays.isOpen('pull');
  protected readonly pushMenuOpen = this.toolbarOverlays.isOpen('push');
  protected readonly branchMenuOpen = this.toolbarOverlays.isOpen('branch');
  protected readonly stashMenuOpen = this.toolbarOverlays.isOpen('stash');
  protected readonly lfsMenuOpen = this.toolbarOverlays.isOpen('lfs');
  protected readonly lfsCheckoutSummary = lfsCheckoutSummary;
  protected readonly sparseCheckoutMenuOpen = this.toolbarOverlays.isOpen('sparseCheckout');
  protected readonly moreActionsMenuOpen = this.toolbarOverlays.isOpen('moreActions');
  private readonly retireToolbarOptionsOnCheckoutChange = effect(() => {
    const overlay = this.toolbarOverlays.activeOverlay();
    if (overlay && overlay.kind !== 'moreActions' && overlay.scope !== this.git.activeRepositoryReadScope()) {
      this.toolbarOverlays.closeAll();
    }
  });
  protected readonly toolbarOptionsView = computed<ToolbarOptionsView | null>(() => {
    const overlay = this.toolbarOverlays.activeOverlay();
    if (!overlay || overlay.kind === 'moreActions' || overlay.scope !== this.git.activeRepositoryReadScope()) return null;
    const repo = this.git.repository();
    if (!repo) return null;
    const kind = overlay.kind;
    const busy = this.git.busy();
    const identity = (name: string, label: string, className = name) =>
      ({ visit: overlay, id: name + '-options-menu', className: className + '-menu', label: label + ' options', busy });
    const target = () => {
      const remote = this.currentRemote();
      return {
        remote: remote?.name ?? null, branch: this.currentRemoteBranch(),
        icon: remote ? this.remoteIcon(remote.name) : 'remote' as const, upstream: this.currentRemoteIsUpstream(),
      };
    };
    switch (kind) {
      case 'fetch': {
        const remoteCount = this.toolbarRemotes().length;
        return { ...identity(kind, 'Fetch'), kind, remoteCount, detail: this.fetchMenuDetail(),
          disabled: this.fetchAllUnavailableReason() !== null };
      }
      case 'pull': return { ...identity(kind, 'Pull'), kind, destination: target(), behind: this.currentBranchSync().behind,
        strategy: this.pullStrategy(), hasSubmodules: !!repo.submodules.length };
      case 'push': return { ...identity(kind, 'Push'), kind, destination: target(), ahead: this.currentBranchSync().ahead,
        hasUpstream: !!this.currentBranch()?.upstream, summary: this.pushToolbarLabel() };
      case 'branch': return { ...identity(kind, 'Branch'), kind, branchName: this.currentBranch()?.name ?? null,
        head: this.checkoutDisplayName(), headState: this.currentBranchStateLabel(), branches: this.visibleBranches(),
        previousAvailable: !!repo.headOid && !repo.bare && !this.git.browserPreview() };
      case 'stash': return { ...identity(kind, 'Stash'), kind, head: this.checkoutDisplayName(), changeCount: repo.status.entryCount, stashSaveUnavailable: this.git.stashSaveUnavailableReason() };
      case 'lfs': return repo.lfs.enabled ? {
        ...identity(kind, 'Git LFS'), kind, lfs: repo.lfs,
        summary: lfsCheckoutSummary(repo.lfs, repo.lfs.availabilityUnchecked === true && this.git.repositoryMetadataState() === 'loading'),
      } : null;
      case 'sparseCheckout': return repo.sparseCheckout.enabled
        ? { ...identity('sparse-checkout', 'Sparse checkout', 'sparse'), kind, sparse: repo.sparseCheckout } : null;
    }
  });
  protected readonly compactRepositoryActionsView = computed<CompactRepositoryActionsView | null>(() => {
    const repo = this.git.repository();
    if (!repo) return null;
    const remote = this.currentRemote();
    const branch = this.currentRemoteBranch();
    const remotes = this.toolbarRemotes();
    const busy = this.git.busy();
    return {
      repositoryId: repo.id, repositoryPath: repo.path, repositoryName: repo.name,
      branchName: this.checkoutDisplayName(),
      selectedRemote: remote?.name ?? null,
      remoteTarget: remote && branch ? remote.name + '/' + branch : null,
      remotes: remotes.map(({ name }) => ({ name, icon: this.remoteIcon(name) })),
      busy, fetchDisabled: this.fetchAllUnavailableReason() !== null,
      terminalShown: this.terminalOpen() && this.terminalRepositoryId() === repo.id,
      undoLabel: this.git.undoLabel(), redoLabel: this.git.redoLabel(),
      undoShortcut: this.undoShortcut, redoShortcut: this.redoShortcut,
      primaryShortcut: this.primaryShortcutKey, alternateShortcut: this.alternateShortcutKey,
      stashSaveUnavailable: this.git.stashSaveUnavailableReason(), hasStashes: !!repo.stashes.length,
      lfsEnabled: repo.lfs.enabled, lfsAvailable: repo.lfs.available,
      lfsUncheckedDescription: repo.lfs.availabilityUnchecked
        ? lfsCheckoutSummary(repo.lfs, this.git.repositoryMetadataState() === 'loading') : null,
      sparseEnabled: repo.sparseCheckout.enabled,
    };
  });
  protected readonly workingTreeOptionsOpen = signal(false);
  protected readonly pullStrategy = signal<PullStrategy>(this.readPullStrategy());
  protected readonly showToolbarLabels = signal(this.readUiPreference('toolbar-labels', true));
  protected readonly showWorktreeTabGroups = signal(this.readUiPreference('worktree-tab-groups', true));
  protected readonly highlightRelatedCommits = signal(this.readUiPreference('highlight-related-commits', true));
  protected readonly autoFetchIntervalMinutes = signal(this.readAutoFetchInterval());
  protected readonly lfsPattern = signal('');
  protected readonly lfsPatternLockable = signal(false);
  protected readonly sparseCheckoutPaths = signal('');
  protected readonly sparseCheckoutIndex = signal(true);
  protected readonly pendingForcePush = signal<PendingForcePushReview | null>(null);
  protected readonly forcePushDestination = signal<PushDestinationReview | null>(null);
  protected readonly terminalFontFamily = signal(this.readTerminalFontFamily());
  protected readonly terminalFontSize = signal(this.readTerminalNumber('font-size', 13, [10, 11, 12, 13, 14, 16, 18]));
  protected readonly terminalLineHeight = signal(this.readTerminalNumber('line-height', 1.25, [1, 1.15, 1.25, 1.4, 1.5]));
  protected readonly terminalCursorStyle = signal<TerminalCursorStyle>(this.readTerminalCursorStyle());
  private readonly graphViewportWidth = signal(0);
  protected readonly showBranchColumn = signal(this.defaultGraphColumnVisible('branch'));
  protected readonly showGraphColumn = signal(this.defaultGraphColumnVisible('graph'));
  protected readonly showMessageColumn = signal(this.defaultGraphColumnVisible('message'));
  protected readonly showAuthorColumn = signal(this.defaultGraphColumnVisible('author'));
  protected readonly showDateColumn = signal(this.defaultGraphColumnVisible('date'));
  protected readonly showShaColumn = signal(this.defaultGraphColumnVisible('sha'));
  protected readonly compactGraphColumn = signal(false);
  protected readonly showGraphScrollMarkers = signal(true);
  protected readonly branchColumnWidth = signal(GRAPH_COLUMN_DEFAULT_WIDTHS.branch);
  protected readonly graphColumnWidth = signal(GRAPH_COLUMN_DEFAULT_WIDTHS.graph);
  protected readonly messageColumnWidth = signal(GRAPH_COLUMN_DEFAULT_WIDTHS.message);
  protected readonly messageColumnManuallyResized = signal(false);
  protected readonly authorColumnWidth = signal(GRAPH_COLUMN_DEFAULT_WIDTHS.author);
  protected readonly dateColumnWidth = signal(GRAPH_COLUMN_DEFAULT_WIDTHS.date);
  protected readonly shaColumnWidth = signal(GRAPH_COLUMN_DEFAULT_WIDTHS.sha);
  protected readonly selectedCommit = signal<string | null>(null);
  protected readonly selectedCommits = signal<string[]>([]);
  private readonly selectedCommitOids = computed(() => new Set(this.selectedCommits()));
  protected readonly selectedWorktreePath = signal<string | null>(null);
  private readonly commitSelectionAnchor = signal<string | null>(null);
  protected readonly changesOpen = signal(true);
  protected readonly conflictedFilesOpen = signal(true);
  protected readonly unstagedFilesOpen = signal(this.readUiPreference('section-unstaged-files-open', true));
  protected readonly stagedFilesOpen = signal(this.readUiPreference('section-staged-files-open', true));
  protected readonly unstagedFillsWorkingTree = computed(() => this.unstagedFilesOpen() && !this.stagedFilesOpen());
  protected readonly stagedFillsWorkingTree = computed(() => this.stagedFilesOpen() && !this.unstagedFilesOpen());
  private readonly expandedWorkingTreeViewport = signal<{ section: WorkingTreeFileListSection; height: number } | null>(null);
  private readonly measureExpandedWorkingTreeViewport = afterRenderEffect((onCleanup) => {
    const section = this.unstagedFillsWorkingTree() ? 'unstaged' : this.stagedFillsWorkingTree() ? 'staged' : null;
    const list = (section === 'unstaged' ? this.unstagedFilesList() : section === 'staged' ? this.stagedFilesList() : null)?.nativeElement;
    if (!section || !list) {
      this.expandedWorkingTreeViewport.set(null);
      return;
    }
    const measure = () => {
      const height = list.clientHeight;
      this.expandedWorkingTreeViewport.update(previous =>
        previous?.section === section && previous.height === height ? previous : { section, height });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    onCleanup(() => observer.disconnect());
  });
  protected readonly workingTreeFileListHeights = {
    unstaged: signal(this.readWorkingTreeFileListHeight('unstaged')),
    staged: signal(this.readWorkingTreeFileListHeight('staged')),
  };
  // A sized list keeps its chosen height even when it holds fewer rows than fit.
  protected readonly workingTreeFileListSized = {
    unstaged: signal(this.hasStoredWorkingTreeFileListHeight('unstaged')),
    staged: signal(this.hasStoredWorkingTreeFileListHeight('staged')),
  };
  protected readonly changedFilesOpen = signal(true);
  protected readonly branchFilter = signal('');
  protected readonly commitFilter = signal('');
  protected readonly commitSearchExpanded = signal(false);
  protected readonly commitSearchIndex = signal(0);
  private readonly graphScrollTop = signal(0);
  protected readonly graphCanScrollLeft = signal(false);
  protected readonly graphCanScrollRight = signal(false);
  // Width of the commit list's vertical scrollbar, mirrored on the header so columns stay aligned.
  protected readonly graphScrollbarGutter = signal(0);
  protected readonly showBackToHead = computed(() => {
    const oid = this.git.repository()?.headOid;
    if (!oid) return false;
    const index = this.visibleGraphRowIndexByOid().get(oid);
    if (index === undefined) return this.graphCommitByOid().has(oid)
      || (this.selectedCommit() !== oid && this.graphScrollTop() > WORKTREE_ROW_HEIGHT + COMMIT_ROW_HEIGHT * 2);
    const top = this.graphWorktreeHeight() + index * COMMIT_ROW_HEIGHT;
    return top + COMMIT_ROW_HEIGHT <= this.graphScrollTop() || top >= this.graphScrollTop() + this.graphViewportHeight();
  });
  private readonly graphViewportHeight = signal(640);
  private responsiveSidebarMode = typeof window !== 'undefined'
    && window.innerWidth <= RESPONSIVE_SIDEBAR_BREAKPOINT;
  private wideViewportSidebarVisible = this.readUiPreference('left-panel', true);
  protected readonly sidebarVisible = signal(
    this.responsiveSidebarMode ? false : this.wideViewportSidebarVisible,
  );
  protected readonly detailsVisible = signal(this.readUiPreference('commit-panel', true));
  protected readonly fullWidthInspectorMode = signal(
    typeof window !== 'undefined' && window.innerWidth <= FULL_WIDTH_INSPECTOR_BREAKPOINT,
  );
  protected readonly historyInert = computed(() =>
    this.fullWidthInspectorMode() && this.detailsVisible(),
  );
  protected readonly stashesOpen = signal(this.readUiPreference('section-stashes-open', false));
  protected readonly submodulesOpen = signal(this.readUiPreference('section-submodules-open', true));
  protected readonly referencePaneVisibility = signal<Record<ReferencePane, boolean>>({
    worktrees: this.readUiPreference('pane-worktrees', true),
    remote: this.readUiPreference('pane-remote', true),
    pullRequests: this.readUiPreference('pane-pull-requests', true),
    tags: this.readUiPreference('pane-tags', true),
    stashes: this.readUiPreference('pane-stashes', true),
    submodules: this.readUiPreference('pane-submodules', true),
  });
  protected readonly tagsOpen = signal(this.readUiPreference('section-tags-open', false));
  protected readonly pullRequestsOpen = signal(this.readUiPreference('section-pull-requests-open', false));
  protected readonly worktreesOpen = signal(this.readUiPreference('section-worktrees-open', true));
  protected readonly localBranchesOpen = signal(this.readUiPreference('section-local-open', true));
  protected readonly remoteBranchesOpen = signal(this.readUiPreference('section-remote-open', true));
  protected readonly remoteLocationIcons = signal<Record<string, RemoteLocationIcon>>({});
  protected readonly collapsedRemoteLocations = signal<string[]>([]);
  protected readonly remoteIconOptions = REMOTE_LOCATION_ICONS;
  protected readonly repositorySetupRequest = computed<RepositorySetupRequest | null>(() => {
    const worktree = this.worktreeEditorOwner();
    if (this.worktreeDialogOpen() && worktree) return { kind: 'worktree', owner: worktree };
    const submodule = this.submoduleEditorOwner();
    if (this.submoduleDialogOpen() && submodule) return { kind: 'submodule', owner: submodule };
    const remote = this.remoteEditorOwner();
    const mode = this.remoteDialog();
    return remote && mode ? { kind: 'remote', owner: remote, mode } : null;
  });
  private readonly repositorySetupLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('repositorySetupLoaderClose');
  private readonly repositorySetupLoaderFocus = afterRenderEffect(() => {
    const button = this.repositorySetupLoaderClose()?.nativeElement;
    const request = this.repositorySetupRequest();
    if (button && request && untracked(() => this.ownsRepositorySetup(request))) button.focus();
  });
  private ownsRepositorySetup(request: RepositorySetupRequest): boolean {
    return this.repositorySetupRequest() === request && this.ownsRepositoryScope(request.owner);
  }
  protected closeRepositorySetup(request: RepositorySetupRequest): void {
    if (!this.ownsRepositorySetup(request)) return;
    if (request.kind === 'worktree') this.closeWorktreeDialog(true, request.owner);
    else if (request.kind === 'submodule') this.closeSubmoduleDialog(true, request.owner);
    else this.closeRemoteDialog(true, request.owner);
  }
  protected handleRepositorySetupLoaderKey(event: KeyboardEvent, request: RepositorySetupRequest): void {
    if (!this.ownsRepositorySetup(request)) return;
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closeRepositorySetup(request);
    } else if (event.key === 'Tab') {
      event.preventDefault();
      this.repositorySetupLoaderClose()?.nativeElement.focus();
    }
  }
  protected readonly repositorySetupView: RepositorySetupView = {
    worktreeBranch: this.worktreeBranch, worktreeBase: this.worktreeBase, worktreeFolder: this.worktreeFolder,
    worktreeHandoff: this.worktreeHandoff, worktreeParent: this.worktreeParent, worktreeCreationSource: this.worktreeCreationSource,
    submoduleUrl: this.submoduleUrl, submodulePath: this.submodulePath, remoteName: this.remoteName,
    remoteNameTaken: this.remoteNameTaken, remoteDialogOriginalName: this.remoteDialogOriginalName,
    remoteDialogIcon: this.remoteDialogIcon, remoteUrl: this.remoteUrl, remotePushUrl: this.remotePushUrl,
    remoteIconOptions: this.remoteIconOptions, editedRemotePushUrl: () => this.editedRemotePushUrl(),
    owns: request => this.ownsRepositorySetup(request),
    close: request => this.closeRepositorySetup(request),
    submit: request => {
      if (!this.ownsRepositorySetup(request)) return;
      if (request.kind === 'worktree') void this.submitWorktree(request.owner);
      else if (request.kind === 'submodule') void this.submitSubmodule(request.owner);
      else void this.submitRemote(request.owner);
    },
    browseWorktree: request => {
      if (request.kind === 'worktree' && this.ownsRepositorySetup(request)) void this.chooseWorktreeParent(request.owner);
    },
    removeRemote: request => {
      if (request.kind === 'remote' && this.ownsRepositorySetup(request)) this.requestRemoteRemoval(request.owner);
    },
    trapTab: event => this.handleModalFocusKey(event),
  };

  protected readonly maximizedReferenceSection = signal<ReferenceSection | null>(null);
  private readonly sidebarRuns = viewChild<SidebarRunsComponent>('runs');
  protected readonly referenceSectionHeights = signal<Record<ResizableReferenceSection, number | null>>({
    ci: this.readReferenceSectionHeight('ci'),
    worktrees: this.readReferenceSectionHeight('worktrees'),
    local: this.readReferenceSectionHeight('local'),
    remote: this.readReferenceSectionHeight('remote'),
    pullRequests: this.readReferenceSectionHeight('pullRequests'),
    tags: this.readReferenceSectionHeight('tags'),
    stashes: this.readReferenceSectionHeight('stashes'),
    submodules: this.readReferenceSectionHeight('submodules'),
  });
  private readonly referenceSectionMeasuredHeights = signal<Record<ResizableReferenceSection, number>>({
    ci: REFERENCE_SECTION_FALLBACK_HEIGHT,
    worktrees: REFERENCE_SECTION_FALLBACK_HEIGHT,
    local: REFERENCE_SECTION_FALLBACK_HEIGHT,
    remote: REFERENCE_SECTION_FALLBACK_HEIGHT,
    pullRequests: REFERENCE_SECTION_FALLBACK_HEIGHT,
    tags: REFERENCE_SECTION_FALLBACK_HEIGHT,
    stashes: REFERENCE_SECTION_FALLBACK_HEIGHT,
    submodules: REFERENCE_SECTION_FALLBACK_HEIGHT,
  });
  protected readonly hoveredReferenceOid = signal<string | null>(null);
  private readonly tagPreviewRequest = signal<TagPreviewPopover | null>(null);
  protected readonly tagPreview = computed(() => {
    const preview = this.tagPreviewRequest();
    return preview?.scope === this.git.activeRepositoryReadScope() ? preview : null;
  });
  protected readonly collapsedReferenceStackOid = signal<string | null>(null);
  protected readonly expandedReferenceStackOid = signal<string | null>(null);
  private readonly pinnedReferenceStackOid = signal<string | null>(null);
  protected readonly upwardReferenceStackOid = signal<string | null>(null);
  protected readonly detailReferenceStackOpen = signal(false);
  protected readonly detailReferenceStackCollapsed = signal(false);
  protected readonly hoveredCommitOid = signal<string | null>(null);
  protected readonly hiddenBranches = signal<string[]>([]);
  protected readonly soloBranches = signal<string[]>([]);
  private readonly hiddenBranchSet = computed(() => new Set(this.hiddenBranches()));
  private readonly soloBranchSet = computed(() => new Set(this.soloBranches()));
  private readonly remoteBranchRefsByLocation = computed(() => {
    const groups = new Map<string, string[]>();
    for (const branch of this.git.repository()?.branches ?? []) {
      if (!branch.remote) continue;
      const location = this.remoteLocationName(branch.name);
      const names = groups.get(location);
      if (names) names.push(branch.fullName);
      else groups.set(location, [branch.fullName]);
    }
    return groups;
  });
  protected readonly smartBranchVisibility = signal(false);
  protected readonly hiddenStashOids = signal<string[]>([]);
  protected readonly pinnedBranch = signal<string | null>(null);
  protected readonly draggedTabId = signal<string | null>(null);
  protected readonly tabDropTarget = signal<{ repoId: string; edge: 'before' | 'after' } | null>(null);
  protected readonly tabOrderAnnouncement = signal('');
  protected readonly draggedBranch = signal<string | null>(null);
  protected readonly draggedCommit = signal<{ oid: string; label: string } | null>(null);
  protected readonly branchDropTarget = signal<string | null>(null);
  protected readonly branchDropMenu = signal<BranchDropState | null>(null);
  protected readonly interactiveRebase = signal<InteractiveRebaseState | null>(null);
  protected readonly mergeRebaseReview = signal<MergeRebaseDialogState | null>(null);
  protected readonly pendingMergeRebaseReview = signal<Pick<MergeRebaseDialogState, 'checkoutScope' | 'returnFocus'> & {
    source: string; target: string;
  } | null>(null);
  protected readonly selectedRebaseOid = signal<string | null>(null);
  protected readonly draggedRebaseOid = signal<string | null>(null);
  protected readonly sidebarWidth = signal(this.readWidth('sidebar'));
  protected readonly detailsWidth = signal(this.readWidth('details'));
  private readonly manuallySizedPanels = signal({
    sidebar: this.hasStoredPanelWidth('sidebar'),
    details: this.hasStoredPanelWidth('details'),
  });
  private readonly viewportWidth = signal(window.innerWidth);
  private readonly renderedPanelWidths = computed(() => {
    const budget = Math.max(0, this.viewportWidth() - 420);
    const compact = this.viewportWidth() <= 1100;
    const requestedSidebar = compact && !this.manuallySizedPanels().sidebar ? 205 : this.sidebarWidth();
    const requestedDetails = compact && !this.manuallySizedPanels().details ? 310 : this.detailsWidth();
    const details = this.detailsVisible()
      ? Math.min(requestedDetails, Math.max(PANEL_WIDTH_LIMITS.details.minimum,
        budget - (this.sidebarVisible() ? PANEL_WIDTH_LIMITS.sidebar.minimum : 0)))
      : 0;
    const sidebar = this.sidebarVisible()
      ? Math.min(requestedSidebar, Math.max(PANEL_WIDTH_LIMITS.sidebar.minimum, budget - details))
      : 0;
    return { sidebar, details };
  });
  protected readonly gridColumns = computed(() => {
    const center = 'minmax(420px, 1fr)';
    if (this.sidebarVisible() && this.detailsVisible()) {
      return `${this.panelWidth('sidebar')}px ${center} ${this.panelWidth('details')}px`;
    }
    if (this.sidebarVisible()) return `${this.panelWidth('sidebar')}px ${center}`;
    if (this.detailsVisible()) return `${center} ${this.panelWidth('details')}px`;
    return center;
  });
  protected readonly graphGridColumns = computed(() => {
    const columns = this.graphColumnOrder()
      .filter((column) => this.isGraphColumnVisible(column))
      .map((column) => {
        if (column === 'message' && !this.messageColumnManuallyResized()) {
          return `minmax(${this.messageColumnWidth()}px, 1fr)`;
        }
        return `${this.columnWidthSignal(column)()}px`;
      });
    return columns.join(' ');
  });
  // A pinned trailing column spans the trailing actions lane, so it reaches the panel's right edge
  // with the column settings button (header) and row actions (rows) inside its right end.
  protected readonly graphHeaderGridColumns = computed(() => this.trailingGraphColumn()
    ? `${this.graphGridColumns()} 26px`
    : this.graphGridColumns());
  protected readonly commitRowGridColumns = computed(() => `${this.graphGridColumns()} 26px`);
  // Rows span every column track (plus 6px left and 24px right padding and the 26px actions track) so
  // hover and selection backgrounds cover columns scrolled past the viewport edge.
  protected readonly commitRowWidth = computed(() => 30 + 26 + this.graphColumnOrder()
    .filter((column) => this.isGraphColumnVisible(column))
    .reduce((total, column) => total + this.columnWidthSignal(column)(), 0));
  // Whichever column is last spans the actions lane, so it reaches the panel's right edge with the
  // settings button (header) and row actions (rows) inside its right end.
  protected readonly trailingGraphColumn = computed<GraphColumn | null>(() =>
    this.graphColumnOrder().filter((column) => this.isGraphColumnVisible(column)).at(-1) ?? null);
  private readonly graphMetadataVisibilityEffect = effect(() => {
    const viewportWidth = this.graphViewportWidth();
    const repositoryId = this.git.activeRepositoryId();
    if (!repositoryId || viewportWidth <= 0) return;
    untracked(() => this.syncDefaultGraphMetadataColumns());
  });
  private readonly visibleGraphColumns = computed(() =>
    this.graphColumnOrder().filter((column) => this.isGraphColumnVisible(column)));
  protected readonly hiddenGraphColumnCount = computed(() =>
    DEFAULT_GRAPH_COLUMNS.length - this.visibleGraphColumns().length);
  /** Width the column tracks can use without scrolling: the list minus side padding (6px + 24px) and the 26px actions lane. */
  private readonly graphColumnsAvailableWidth = computed(() =>
    this.graphViewportWidth() ? this.graphViewportWidth() - 30 - 26 : 0);
  /** App-wide: when off, the columns always fit the history panel and never scroll horizontally. */
  protected readonly graphHorizontalScroll = signal(readStoredBoolean(GRAPH_HORIZONTAL_SCROLL_KEY, true));
  private readonly graphColumnFitEffect = effect(() => {
    if (this.graphHorizontalScroll()) return;
    const available = this.graphColumnsAvailableWidth();
    if (available <= 0) return;
    const visible = this.visibleGraphColumns();
    const widths = Object.fromEntries(visible.map((column) => [column, this.columnWidthSignal(column)()])) as Record<GraphColumn, number>;
    let excess = visible.reduce((total, column) => total + widths[column], 0) - available;
    if (excess <= 0.5) return;
    untracked(() => {
      // Commit Message gives way first, then every other column in proportion to its spare width.
      const order: GraphColumn[][] = [visible.filter((column) => column === 'message'), visible.filter((column) => column !== 'message')];
      for (const group of order) {
        const spare = group.reduce((total, column) => total + Math.max(0, widths[column] - this.graphColumnWidthLimits(column)[0]), 0);
        if (spare <= 0 || excess <= 0.5) continue;
        const ratio = Math.min(1, excess / spare);
        for (const column of group) {
          const cut = Math.max(0, widths[column] - this.graphColumnWidthLimits(column)[0]) * ratio;
          if (cut <= 0) continue;
          this.columnWidthSignal(column).set(Math.floor((widths[column] - cut) * 100) / 100);
        }
        excess -= Math.min(excess, spare);
      }
      if (visible.includes('message') && !this.messageColumnManuallyResized()) this.messageColumnManuallyResized.set(true);
    });
  });
  protected readonly compactAuthorColumn = computed(() => isCompactAuthorColumn(this.renderedGraphColumnWidth('author')));
  protected readonly graphColumnIcons = GRAPH_COLUMN_ICONS;
  protected readonly graphColumnLabels = GRAPH_COLUMN_LABELS;
  private readonly graphHeadingTitleWidths = signal<Partial<Record<GraphColumn, number>>>({});
  private readonly graphCellFontFamily = signal<string | null>(null);
  // Date / Time may never be narrower than its widest visible date or time line (plus 7px side padding).
  private dateLabelWidths = new Map<string, number>();
  private dateLabelWidthFont = '';
  private dateMeasureContext: CanvasRenderingContext2D | null = null;
  protected readonly dateColumnContentWidth = computed(() => {
    const family = this.graphCellFontFamily();
    const context = family
      ? this.dateMeasureContext ??= document.createElement('canvas').getContext('2d')
      : null;
    if (!context) return GRAPH_DATE_COLUMN_FLOOR;
    context.font = `400 12px ${family}`;
    // Each distinct label is measured once; later history pages only measure labels not seen before.
    if (this.dateLabelWidthFont !== context.font) {
      this.dateLabelWidths = new Map();
      this.dateLabelWidthFont = context.font;
    }
    const widths = this.dateLabelWidths;
    const measure = (label: string) => {
      let width = widths.get(label);
      if (width === undefined) {
        width = context.measureText(label).width;
        widths.set(label, width);
      }
      return width;
    };
    const dates = this.graphCommitDates();
    const commits = this.graphCommits();
    const progress = this.dateWidthProgress;
    const reusable = progress.dates === dates && progress.font === context.font;
    const start = reusable ? appendedFrom(progress.commits, commits) : 0;
    let widest = start ? progress.widest : measure('Now');
    for (let index = start; index < commits.length; index += 1) {
      const date = dates.get(commits[index].oid);
      if (date) widest = Math.max(widest, measure(date.primary), measure(date.secondary));
    }
    this.dateWidthProgress = { dates, font: context.font, commits, widest };
    return Math.max(GRAPH_DATE_COLUMN_FLOOR, Math.ceil(widest) + 16);
  });
  private dateWidthProgress: {
    dates: ReadonlyMap<string, CommitDateDisplay> | null;
    font: string;
    commits: readonly CommitSummary[] | null;
    widest: number;
  } = { dates: null, font: '', commits: null, widest: 0 };
  private readonly dateColumnFitEffect = effect(() => {
    if (!this.showDateColumn()) return;
    const minimum = this.dateColumnContentWidth();
    if (this.dateColumnWidth() < minimum) this.dateColumnWidth.set(minimum);
  });
  protected readonly repositoryTabGroups = computed<RepositoryTabGroup[]>(() => {
    const repositories = this.git.repositories();
    if (!this.showWorktreeTabGroups()) {
      return repositories.map((repository) => ({
        key: repository.id,
        label: this.git.repositoryLabel(repository),
        tabs: [repository],
        grouped: false,
      }));
    }
    const groups: RepositorySnapshot[][] = [];
    for (const repository of repositories) {
      const paths = new Set(repository.worktrees.map((worktree) => worktree.path));
      const group = groups.find((candidates) => candidates.some((candidate) =>
        candidate.worktrees.some((worktree) => paths.has(worktree.path)),
      ));
      if (group) group.push(repository);
      else groups.push([repository]);
    }
    return groups.map((tabs) => ({
      key: tabs.map((tab) => tab.id).sort().join(':'),
      label: this.git.pathLabel(tabs[0].worktrees[0]?.path ?? tabs[0].path),
      tabs,
      grouped: tabs.length > 1,
    }));
  });

  protected repositoryTabCompactLabel(repository: RepositorySnapshot): string {
    if (repository.status.branch) return repository.status.branch;
    return repository.headOid ? `Detached ${shortLabel(repository.headOid)}` : this.git.repositoryLabel(repository);
  }

  protected repositoryTabLabel(repository: RepositorySnapshot): string {
    return repositoryLocationLabel({ path: repository.path, label: this.git.repositoryLabel(repository) },
      this.git.repositories().map(tab => ({ path: tab.path, label: this.git.repositoryLabel(tab) })));
  }

  protected readonly checkoutWorktreeRequest = signal<CheckoutWorktreeRequest | null>(null);
  private readonly checkoutWorktreeLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('checkoutWorktreeLoaderClose');
  private readonly checkoutWorktreeLoaderFocus = afterRenderEffect(() => {
    this.checkoutWorktreeLoaderClose()?.nativeElement.focus();
  });

  protected handleCheckoutLoaderKey(event: KeyboardEvent): void {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); this.closeCheckoutWorktree(); }
    else this.cycleDialogFocus(event.currentTarget as HTMLElement, event);
  }

  protected async checkoutBranch(name: string, returnFocus?: HTMLElement | null) {
    const repository = this.git.repository();
    if (!repository || this.git.busy() || this.checkoutWorktreeRequest()) return null;
    if (repository.status.branch === name) return null;
    const scope = this.git.activeRepositoryReadScope();
    const opener = returnFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    let owner = branchCheckoutOwner(repository, name);
    if (!owner) {
      const result = await this.git.checkout(name);
      const current = this.git.repository();
      if (result?.status !== 'error' || !current || scope !== this.git.activeRepositoryReadScope()
        || this.checkoutWorktreeRequest()) return result;
      // A different checkout may have taken the branch since the last read.
      // A native refusal plus a refreshed owner can offer navigation, not a retry.
      if (result.failureKind === 'branchInAnotherWorktree' && !result.refreshError) {
        owner = branchCheckoutOwner(current, name);
      }
      if (!owner) {
        if (result.error && this.git.error() === result.error) {
          this.git.error.set(`Checkout ${name} in ${repository.path}: ${result.error}`);
        }
        return result;
      }
      if (this.git.error() === result.error) this.git.error.set(null);
    }
    const sourceRegistrationPath = this.git.repository()?.worktrees.find(tree => tree.current)?.path ?? repository.path;
    this.checkoutWorktreeRequest.set({ scope, repositoryPath: repository.path, sourceRegistrationPath,
      branch: name, worktreePath: owner.path, prunable: owner.prunable,
      returnFocus: opener });
    return null;
  }

  protected closeCheckoutWorktree(): void {
    const request = this.checkoutWorktreeRequest();
    this.checkoutWorktreeRequest.set(null);
    if (!request || request.scope !== this.git.activeRepositoryReadScope()) return;
    const target = request.returnFocus;
    this.restoreDialogFocus(target?.isConnected ? target : this.toolbarBranchToggle()?.nativeElement ?? null);
  }

  protected readonly copyCheckoutWorktreePath = (path: string): Promise<boolean> => this.copyText(path);

  protected reviewUnavailableCheckout(request: CheckoutWorktreeRequest): void {
    if (this.checkoutWorktreeRequest() !== request || this.git.busy()
      || request.scope !== this.git.activeRepositoryReadScope()) return;
    const repository = this.git.repository();
    const owner = repository && branchCheckoutOwner(repository, request.branch);
    if (!owner?.prunable || owner.path !== request.worktreePath) return;
    const opener = request.returnFocus?.isConnected ? request.returnFocus : this.toolbarBranchToggle()?.nativeElement;
    this.checkoutWorktreeRequest.set(null);
    this.openWorktreeRegistrationReview(false, opener);
  }

  protected readonly openCheckoutWorktree = async (request: CheckoutWorktreeRequest): Promise<OpenRepositoryResult> => {
    const current = () => this.checkoutWorktreeRequest() === request
      && request.scope === this.git.activeRepositoryReadScope();
    if (!current()) return { status: 'cancelled', error: null };
    const opened = await this.openRepositoryWithDraft(() =>
      this.git.openReviewedWorktree(request.worktreePath, { ...request, current }));
    if (opened.status === 'success') {
      if (this.checkoutWorktreeRequest() === request) this.checkoutWorktreeRequest.set(null);
      const destinationScope = this.git.activeRepositoryReadScope();
      afterNextRender(() => {
        if (this.git.activeRepositoryId() !== opened.repositoryId
          || this.git.activeRepositoryReadScope() !== destinationScope) return;
        if (this.canRestoreFocusFrom(null)) this.focusRepositoryTab(opened.repositoryId);
        else this.revealRepositoryTab(opened.repositoryId);
      }, { injector: this.injector });
    }
    return opened;
  };

  private resizeTarget: 'sidebar' | 'details' | null = null;
  private resizePanelChanged = false;
  private readonly resizePointer = new ResizePointer();
  private resizeStartX = 0;
  private resizeStartWidth = 0;
  private columnResizeTarget: GraphColumn | null = null;
  private columnResizeMoved = false;
  private suppressColumnResizeClick = false;
  private columnResizeClickSuppressionUntil = 0;
  // Column widths when a resize began; with horizontal scrolling off, widening a column takes space
  // from these snapshots so dragging back returns it to the columns it came from.
  private columnResizeStartWidths: Partial<Record<GraphColumn, number>> = {};
  private referenceResizeTarget: ResizableReferenceSection | null = null;
  private referenceResizeChanged = false;
  private referenceResizeStartY = 0;
  private referenceResizeStartHeight = 0;
  private workingTreeFileListResizeTarget: WorkingTreeFileListSection | null = null;
  private workingTreeFileListResizeStartY = 0;
  private workingTreeFileListResizeStartHeight = 0;
  private referenceOpenSnapshot: Record<ReferenceSection, boolean> | null = null;
  private readonly commitDrafts = new Map<string, CommitDraft>();
  private readonly commitCoAuthorInputs = new Map<string, { name: string; email: string }>();
  private readonly visibleCommitDraftKey = signal<string | null>(null);
  private readonly visibleCommitDraftText = computed<CommitDraftText>(() => ({
    summary: this.commitMessage(), description: this.commitDescription(), coAuthors: this.coAuthors(),
  }));
  private lastCommitDraftText: CommitDraftText | null = null;
  private readonly commitDraftPersistence = effect(() => this.flushCommitDraftText());
  private commitListElement: HTMLElement | null = null;
  private commitListResizeObserver: ResizeObserver | null = null;
  private readonly graphHeaderSyncEffect = effect(() => {
    this.graphGridColumns();
    queueMicrotask(() => this.syncGraphHeader());
  });
  private graphScrollFrame: number | null = null;
  private graphHeaderScrollLeft = -1;
  private observedGraphScrollTop = 0;
  private pendingGraphScrollElement: HTMLElement | null = null;
  private graphWheelFrame: number | null = null;
  private pendingGraphWheelTop: number | null = null;
  private pendingGraphWheelLeft = 0;
  private graphHoverResumeTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly handleGraphWheel = (event: WheelEvent): void => {
    const list = this.commitListElement;
    if (!list || !event.cancelable || event.defaultPrevented || event.ctrlKey || event.shiftKey || !event.deltaY) return;
    if (event.target instanceof Element && event.target.closest('.reference-stack-popover')) return;
    const scale = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? COMMIT_ROW_HEIGHT
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? list.clientHeight : 1;
    const top = Math.max(0, Math.min(
      (this.pendingGraphWheelTop ?? list.scrollTop) + event.deltaY * scale,
      list.scrollHeight - list.clientHeight,
    ));
    if (this.pendingGraphWheelTop === null && top === list.scrollTop) return;
    // Native asynchronous scrolling can outrun the virtual window. Keep the old painted rows
    // visible until the destination rows and scroll offset can be committed in the same frame.
    event.preventDefault();
    this.dismissGraphReferenceStack();
    this.deferGraphHover();
    this.pendingGraphWheelTop = top;
    this.pendingGraphWheelLeft += event.deltaX * scale;
    if (this.graphWheelFrame !== null) return;
    this.graphWheelFrame = requestAnimationFrame(() => {
      this.graphWheelFrame = null;
      const target = this.pendingGraphWheelTop;
      const left = this.pendingGraphWheelLeft;
      this.pendingGraphWheelTop = null;
      this.pendingGraphWheelLeft = 0;
      if (target === null || this.commitListElement !== list) return;
      // Fine-grained wheel movements often stay inside the same row.
      // Flush synchronously only when the destination needs new slots.
      const previousSlots = this.graphRowSlots();
      this.graphScrollTop.set(target);
      if (this.graphRowSlots() !== previousSlots) this.graphViewport()?.render();
      list.scrollTop = target;
      if (left) list.scrollLeft += left;
      this.updateGraphViewport(list);
      this.prefetchOlderHistory(list);
    });
  };

  private graphScrollbarDrag: AbortController | null = null;

  // Appending a history page changes the native thumb's range under the
  // pointer. Leave dragging to the browser and page at the final position.
  private readonly beginGraphScrollbarDrag = (event: PointerEvent): void => {
    const list = this.commitListElement;
    if (!list || event.target !== list || event.button !== 0 || !event.isPrimary) return;
    const rect = list.getBoundingClientRect();
    if (event.clientX < rect.left + list.clientLeft + list.clientWidth
      || event.clientY >= rect.top + list.clientTop + list.clientHeight) return;

    this.graphScrollbarDrag?.abort();
    const drag = new AbortController();
    this.graphScrollbarDrag = drag;
    const finish = (end: Event) => {
      if (end instanceof PointerEvent && end.pointerId !== event.pointerId) return;
      drag.abort();
      this.graphScrollbarDrag = null;
      this.prefetchOlderHistory(list);
    };
    const options = { capture: true, signal: drag.signal };
    window.addEventListener('pointerup', finish, options);
    window.addEventListener('pointercancel', finish, options);
    window.addEventListener('blur', finish, { signal: drag.signal });
  };

  private detachGraphInput(): void {
    this.graphScrollbarDrag?.abort();
    this.graphScrollbarDrag = null;
    this.commitListElement?.removeEventListener('pointerdown', this.beginGraphScrollbarDrag);
    this.commitListElement?.removeEventListener('wheel', this.handleGraphWheel);
    if (this.graphWheelFrame !== null) cancelAnimationFrame(this.graphWheelFrame);
    this.graphWheelFrame = null;
    this.pendingGraphWheelTop = null;
    this.pendingGraphWheelLeft = 0;
    if (this.graphHoverResumeTimer !== null) clearTimeout(this.graphHoverResumeTimer);
    this.graphHoverResumeTimer = null;
  }

  private deferGraphHover(): void {
    if (this.graphHoverResumeTimer !== null) clearTimeout(this.graphHoverResumeTimer);
    this.graphHoverResumeTimer = setTimeout(() => {
      this.graphHoverResumeTimer = null;
      if (this.graphWheelFrame !== null || this.graphScrollFrame !== null) {
        this.deferGraphHover();
        return;
      }
      const row = this.commitListElement?.querySelector<HTMLElement>('.commit-row[data-commit-oid]:hover');
      const oid = row?.dataset['commitOid'] ?? null;
      this.hoveredCommitOid.set(oid);
      const stack = row?.querySelector<HTMLElement>('.commit-ref-stack.multi-ref:hover');
      const pinnedOid = this.pinnedReferenceStackOid();
      if (stack && oid && (!pinnedOid || pinnedOid === oid) && this.collapsedReferenceStackOid() !== oid) {
        this.cancelReferenceStackClose();
        this.expandedReferenceStackOid.set(oid);
        this.positionReferenceStack(oid, stack);
      }
    }, 120);
  }
  private activityLogOpener: HTMLElement | null = null;
  private commandPaletteOpener: HTMLElement | null = null;
  private keyboardShortcutsOpener: HTMLElement | null = null;
  private preferencesOpener: HTMLElement | null = null;
  private readonly workingInsightOrigin = signal<WorkingTreeInsightOrigin | null>(null);
  protected readonly returnsToWorkingFiles = computed(() => this.workingInsightOrigin()?.scope === this.fileActionCheckout());
  private diffViewerOpener: HTMLElement | null = null;
  private diffViewerGeneration = 0;
  private diffScrollRequest = 0;
  private stopDiffViewportTracking: (() => void) | null = null;
  private repositoryDialogOpener: HTMLElement | null = null;
  private workspaceDialogOpener: HTMLElement | null = null;
  private worktreeDialogOpener: HTMLElement | null = null;
  private submoduleDialogOpener: HTMLElement | null = null;
  private remoteDialogOpener: HTMLElement | null = null;
  private secondaryConfirmationOpener: HTMLElement | null = null;
  protected readonly preferencesDialogView = computed(() => ({
    preferencesSection: this.preferencesSection,
    appTheme: this.appTheme,
    showToolbarLabels: this.showToolbarLabels,
    showWorktreeTabGroups: this.showWorktreeTabGroups,
    sidebarVisible: this.sidebarVisible,
    detailsVisible: this.detailsVisible,
    graphDateFormat: this.graphDateFormat,
    authorMarkerStyle: this.authorMarkerStyle,
    highlightRelatedCommits: this.highlightRelatedCommits,
    showGraphScrollMarkers: this.showGraphScrollMarkers,
    smartBranchVisibility: this.smartBranchVisibility,
    showBranchColumn: this.showBranchColumn,
    showGraphColumn: this.showGraphColumn,
    showMessageColumn: this.showMessageColumn,
    showAuthorColumn: this.showAuthorColumn,
    showDateColumn: this.showDateColumn,
    showShaColumn: this.showShaColumn,
    workingTreeViewMode: this.workingTreeViewMode,
    autoFetchIntervalMinutes: this.autoFetchIntervalMinutes,
    sparseCheckoutPaths: this.sparseCheckoutPaths,
    sparseCheckoutIndex: this.sparseCheckoutIndex,
    lfsPattern: this.lfsPattern,
    lfsPatternLockable: this.lfsPatternLockable,
    diffFontSize: this.diffFontSize,
    diffTabSize: this.diffTabSize,
    diffWordWrap: this.diffWordWrap,
    terminalFontFamily: this.terminalFontFamily,
    terminalFontSize: this.terminalFontSize,
    terminalLineHeight: this.terminalLineHeight,
    terminalCursorStyle: this.terminalCursorStyle,
    resetUiConfirmation: this.resetUiConfirmation,
    ...bindViewActions(this, {
      setAppTheme: this.setAppTheme,
      handleAppThemeKeydown: this.handleAppThemeKeydown,
      setUiPreference: this.setUiPreference,
      setPanelVisibility: this.setPanelVisibility,
      setGraphDateFormat: this.setGraphDateFormat,
      setAuthorMarkerStyle: this.setAuthorMarkerStyle,
      setGraphScrollMarkers: this.setGraphScrollMarkers,
      setSmartBranchVisibility: this.setSmartBranchVisibility,
      setGraphColumn: this.setGraphColumn,
      setWorkingTreeViewMode: this.setWorkingTreeViewMode,
      setAutoFetchInterval: this.setAutoFetchInterval,
      requestSparseCheckoutUpdate: this.requestSparseCheckoutUpdate,
      reapplySparseCheckout: this.reapplySparseCheckout,
      requestSparseCheckoutDisable: this.requestSparseCheckoutDisable,
      initializeLfs: this.initializeLfs,
      addLfsPattern: this.addLfsPattern,
      openLfsTracking: this.openLfsTracking,
      setDiffPreference: this.setDiffPreference,
      setTerminalPreference: this.setTerminalPreference,
      restoreInterfaceDefaults: this.restoreInterfaceDefaults,
      handlePreferencesTabKeydown: this.handlePreferencesTabKeydown,
      handleModalFocusKey: this.handleModalFocusKey,
    }),
  }));
  private autoFetchTimer: ReturnType<typeof setTimeout> | null = null;
  private liveStatusTimer: ReturnType<typeof setTimeout> | null = null;
  private trackedFileSearchTimer: ReturnType<typeof setTimeout> | null = null;
  private referenceHighlightTimer: ReturnType<typeof setTimeout> | null = null;
  private referenceStackCloseTimer: ReturnType<typeof setTimeout> | null = null;
  private detailReferenceStackCloseTimer: ReturnType<typeof setTimeout> | null = null;
  private tagPreviewTimer: ReturnType<typeof setTimeout> | null = null;
  private get toolbarMenuReturnFocus(): HTMLElement | null {
    return this.toolbarOverlays.activeOverlay()?.returnFocus ?? null;
  }
  private repositoryChangeUnlisten: UnlistenFn | null = null;
  private rebaseRequest = 0;
  private nativeWindowTitle = '';
  private zoomApplication = 0;

  constructor() {
    effect(() => {
      if (this.git.repository()) {
        this.startupLauncherRequested.set(false);
        this.loadGraphViewport(false);
      }
    });
    afterRenderEffect(() => {
      const operation = this.branchDropMenu();
      const element = this.branchDropMenuElement()?.nativeElement;
      const busy = this.git.busy();
      this.branchDropAdvice(); // Refit after delayed comparison text is rendered.
      if (!operation || !element) return;
      untracked(() => {
        if (!this.reviewedBranchPairMatches(operation.review)) return;
        const errorClose = this.branchDropLoadErrorClose()?.nativeElement;
        if (!errorClose) {
          const { x, y } = this.fittedMenuPosition(element, operation.preferred);
          if (operation.x !== x || operation.y !== y) this.branchDropMenu.set({ ...operation, x, y });
        }
        if (!busy && this.focusedBranchDrop !== operation.review) {
          this.focusedBranchDrop = operation.review;
          (errorClose ?? element.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])'))?.focus();
        }
      });
    });
    effect(() => {
      const review = this.branchDropMenu()?.review;
      if (review && !this.reviewedBranchPairMatches(review)) {
        untracked(() => this.dismissBranchDropMenu(true));
      }
    });
    effect(() => {
      const request = this.fileContentDialog();
      if (request && !request.editing() && (request.selection.repoId !== this.git.activeRepositoryId()
        || (request.historyScope !== undefined && (request.historyScope !== this.git.activeRepositoryReadScope()
          || !this.diffViewerOpen() || this.diffInsightMode() !== 'history')))) {
        untracked(() => this.fileContentDialog.set(null));
      }
    });
    // A newly mounted list starts at the top. Reset on removal instead
    // of forcing layout by reading scrollTop while the first rows mount.
    effect(() => {
      if (!this.unstagedFilesList()) this.workingTreeFilesScrollTop.unstaged.set(0);
      if (!this.stagedFilesList()) this.workingTreeFilesScrollTop.staged.set(0);
    });
    effect(() => {
      this.git.activeRepositoryId();
      this.activeDiff();
      this.diffViewerOpen();
      this.diffInsightMode();
      this.diffWordWrap();
      this.stopDiffViewportTracking?.();
    });
    effect((onCleanup) => {
      if (!this.git.systemInfo()?.windowsSubsystemForLinux || this.git.browserPreview()) return;
      let disposed = false;
      let frame = 0;
      let unlisten: (() => void) | undefined;
      const refresh = () => {
        if (disposed || frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          this.refreshAutoZoom();
        });
      };
      void import('@tauri-apps/api/event')
        .then(({ listen }) => listen('wsl-display-changed', refresh, { target: 'main' }))
        .then(stop => {
          if (disposed) return stop();
          unlisten = stop;
          refresh(); // Read after subscribing in case GTK already published the change.
        })
        .catch(error => console.warn('Could not subscribe to display changes', error));
      onCleanup(() => {
        disposed = true;
        cancelAnimationFrame(frame);
        unlisten?.();
      });
    });
    effect(() => {
      const zoom = this.effectiveZoom();
      const scaleWindowChrome = this.git.systemInfo()?.windowsSubsystemForLinux === true && !this.git.browserPreview();
      untracked(() => {
        void this.applyZoom(zoom);
        if (scaleWindowChrome) void this.git.scaleWindowChrome(zoom);
      });
    });
    effect(() => {
      const theme = this.appTheme();
      const native = this.git.systemInfo()?.windowsSubsystemForLinux === true && !this.git.browserPreview();
      if (!native) return;
      untracked(() => {
        this.applyAppTheme(theme);
        const style = getComputedStyle(document.documentElement);
        void this.git.styleWindowChrome(
          style.getPropertyValue('--tabbar'),
          style.getPropertyValue('--text'),
          style.getPropertyValue('--border'),
          style.getPropertyValue('--bg'),
        );
      });
    });
    effect(() => {
      const title = this.repositoryWindowTitle(this.git.repository());
      const systemInfo = this.git.systemInfo();
      const browserPreview = this.git.browserPreview();
      if (document.title !== title) document.title = title;
      if (!systemInfo || browserPreview || this.nativeWindowTitle === title) return;
      this.nativeWindowTitle = title;
      void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => {
        if (this.nativeWindowTitle === title) return getCurrentWindow().setTitle(title);
        return undefined;
      }).catch(() => {
        if (this.nativeWindowTitle === title) this.nativeWindowTitle = '';
      });
    });
    effect(() => {
      this.git.activeRepositoryId();
      untracked(() => {
        this.blockedDiscardChoiceRequest++;
        this.selectedDiscardPaths.set([]);
        this.discardSelectionMode.set(false);
        this.blockedDiscardChoicePaths.set(null);
        this.blockedDiscardChoiceSelectedPaths.set([]);
        this.blockedDiscardChoiceLoading.set(false);
        this.blockedDiscardChoiceError.set(null);
        this.savedDiscards.set(null);
        this.savedDiscardsRepositoryId.set(null);
        this.savedDiscardsReturnFocus = null;
        this.mergePreviewRequest.set(null);
      });
    });
    effect(() => {
      const scope = this.git.activeRepositoryReadScope();
      untracked(() => {
        const history = this.pendingHistoryAction();
        if (history && history.checkoutVisit !== scope) this.dismissHistoryConfirmation(false, history);
        const request = this.checkoutWorktreeRequest();
        if (request && request.scope !== scope) this.checkoutWorktreeRequest.set(null);
        const workflow = this.branchWorkflowRequest();
        if (workflow && workflow.scope !== scope) this.branchWorkflowRequest.set(null);
        const rebase = this.interactiveRebase();
        if (rebase && rebase.checkoutScope !== scope) this.closeInteractiveRebase();
        const mergeRebase = this.mergeRebaseReview();
        if (mergeRebase && mergeRebase.checkoutScope !== scope) this.mergeRebaseReview.set(null);
        const pendingMergeRebase = this.pendingMergeRebaseReview();
        if (pendingMergeRebase && pendingMergeRebase.checkoutScope !== scope) this.pendingMergeRebaseReview.set(null);
      });
    });
    effect(() => {
      const review = this.commitEditReview();
      // The captured HEAD may change as a result of this very submission.
      // Its completion still belongs to this editor only on the same checkout.
      if (review && !this.ownsCommitEdit(review, this.commitEditSubmitting() !== review)) {
        untracked(() => this.cancelCommitMessageEdit());
      }
    });
    this.applyAppTheme(this.appTheme());
    afterNextRender(() => {
      this.measureGraphHeadingTitles();
      this.updateRepositoryTabOverflow();
      void document.fonts?.ready.then(() => this.measureGraphHeadingTitles());
    });
    effect(() => {
      this.repositoryTabGroups();
      queueMicrotask(() => requestAnimationFrame(() => this.updateRepositoryTabOverflow()));
    });
    effect(() => {
      const repositoryId = this.git.activeRepositoryId();
      const interval = this.autoFetchIntervalMinutes();
      const browserPreview = this.git.browserPreview();
      this.cancelAutoFetchTimer();
      const paused = repositoryId ? this.git.repositoryLinkPolicies()[repositoryId]?.autoFetchPaused : false;
      if (!repositoryId || interval === 0 || browserPreview || paused || this.git.incomingRepositoryLinksPending()) return;
      queueMicrotask(() => this.scheduleAutoFetch(interval * 60_000));
    });
    effect(() => {
      const repositoryId = this.git.activeRepositoryId();
      const browserPreview = this.git.browserPreview();
      this.cancelLiveStatusRefresh();
      if (!repositoryId || browserPreview) return;
      queueMicrotask(() => this.scheduleLiveStatusRefresh(1_000));
    });
    effect(() => {
      this.git.activeRepositoryId();
      untracked(() => {
        this.finishResize();
        this.restoreBranchCreatorSectionHeight();
        this.branchCreatorOpen.set(false);
        this.branchName.set('');
        this.branchCreationError.set(null);
        this.branchCreatorReturnFocus = null;
        this.closeToolbarCheckoutMenu();
        this.dismissGraphActionMenu();
      });
    });
    effect(() => {
      this.git.activeRepositoryId();
      this.selectedCommit();
      this.cancelDetailReferenceStackClose();
      this.detailReferenceStackOpen.set(false);
      this.detailReferenceStackCollapsed.set(false);
    });
    effect(() => {
      const open = this.commandPaletteOpen();
      const visit = this.commandPaletteVisit();
      const repositoryId = this.git.activeRepositoryId();
      const checkout = this.git.activeRepositoryReadScope();
      const scope = this.commandPaletteScope();
      const query = this.commandQuery().trim();
      if (this.trackedFileSearchTimer) clearTimeout(this.trackedFileSearchTimer);
      this.trackedFileSearchTimer = null;
      const searchScheduled = open && !!repositoryId && scope !== 'branches' && query.length >= 2;
      this.git.clearTrackedFileSearch(searchScheduled);
      if (!searchScheduled) return;
      this.trackedFileSearchTimer = setTimeout(() => {
        this.trackedFileSearchTimer = null;
        if (!this.commandPaletteOpen() || this.commandPaletteVisit() !== visit
          || this.git.activeRepositoryReadScope() !== checkout || this.commandQuery().trim() !== query
          || this.commandPaletteScope() !== scope) return;
        void this.git.searchTrackedFiles(query);
      }, 180);
    });
  }

  private repositoryWindowTitle(repository: RepositorySnapshot | null): string {
    if (!repository) return 'Git Khronos';
    const repositoryLabel = this.git.repositoryLabel(repository);
    const location = repository.status.branch
      ?? (repository.headOid ? `Detached ${shortLabel(repository.headOid)}` : 'No commits');
    const changes = repository.status.entryCount
      ? ` • ${repository.status.entryCount} ${repository.status.entryCount === 1 ? 'change' : 'changes'}`
      : '';
    return `${repositoryLabel} — ${location}${changes} — Git Khronos`;
  }

  protected readonly selectedCommitData = computed(() => {
    const selected = this.selectedCommit();
    if (!selected) return this.graphCommits()[0] ?? null;
    return this.graphCommitByOid().get(selected)
      ?? (this.externalHistoryCommit()?.oid === selected ? this.externalHistoryCommit() : null);
  });
  protected readonly selectedCommitCopyStatus = computed<'idle' | 'copied' | 'failed'>(() => {
    const feedback = this.commitOidCopyFeedback();
    return feedback && feedback.scope === this.git.activeRepositoryReadScope()
      && feedback.oid === this.selectedCommitData()?.oid ? feedback.status : 'idle';
  });
  protected readonly selectedStash = computed(() => {
    const oid = this.selectedCommit();
    return this.git.repository()?.stashes.find((stash) => stash.oid === oid) ?? null;
  });
  protected readonly selectedStashFile = computed(() => {
    const stash = this.selectedStash();
    const details = this.git.commitDetails();
    const selected = this.selectedPanelFiles();
    if (!stash || details?.oid !== stash.oid || !this.git.inspectedStashReference()
      || this.git.commitComparison() || this.panelFileSelectionSource() !== 'commit' || selected.length !== 1) return null;
    return details.files.find(file => file.path === selected[0]) ?? null;
  });
  protected readonly selectedCommitChildren = computed(() => {
    const repository = this.git.repository();
    const selected = this.selectedCommitData();
    if (!repository || !selected) return [];
    const stashOids = new Set(repository.stashes.map((stash) => stash.oid));
    return (this.graphCommitChildrenByOid().get(selected.oid) ?? [])
      .filter((commit) => !stashOids.has(commit.oid));
  });

  protected relatedCommitSubject(oid: string): string {
    return this.graphCommitByOid().get(oid)?.subject
      ?? (this.externalHistoryCommit()?.oid === oid ? this.externalHistoryCommit()?.subject : '')
      ?? '';
  }

  protected readonly selectedCommitNavigation = computed(() => {
    const selected = this.selectedCommit();
    const rows = this.visibleGraphRows();
    const index = selected ? this.visibleGraphRowIndexByOid().get(selected) ?? -1 : -1;
    return {
      newer: index > 0 ? rows[index - 1].commit : null,
      older: index >= 0 && index < rows.length - 1 ? rows[index + 1].commit : null,
      position: index >= 0 ? index + 1 : null,
      total: rows.length,
    };
  });
  protected readonly visibleListWorktrees = computed(() => {
    const filter = this.branchFilter().trim().toLowerCase();
    return (this.git.repository()?.worktrees ?? []).filter((worktree) =>
      !filter
      || worktree.branch?.toLowerCase().includes(filter)
      || worktree.path.toLowerCase().includes(filter),
    );
  });
  protected readonly visibleSubmodules = computed(() => {
    const filter = this.branchFilter().trim().toLowerCase();
    return (this.git.repository()?.submodules ?? []).filter((submodule) =>
      !filter
      || submodule.name.toLowerCase().includes(filter)
      || submodule.path.toLowerCase().includes(filter)
      || submodule.url.toLowerCase().includes(filter),
    );
  });

  protected readonly selectedCommitRows = computed(() => {
    const rows = this.visibleGraphRowByOid();
    return this.selectedCommits()
      .map((oid) => rows.get(oid))
      .filter((row): row is GraphRow => !!row);
  });

  protected readonly selectionIsContiguous = computed(() => {
    const selected = this.selectedCommits();
    if (selected.length <= 2) return true;
    const rowIndices = this.visibleGraphRowIndexByOid();
    let first = Number.POSITIVE_INFINITY;
    let last = -1;
    for (const oid of selected) {
      const index = rowIndices.get(oid);
      if (index === undefined) return false;
      if (index < first) first = index;
      if (index > last) last = index;
    }
    return last - first + 1 === selected.length;
  });

  protected readonly selectedCommitBody = computed(() => {
    const message = this.git.commitDetails()?.message;
    const body = message
      ? commitMessageBody(message)
      : this.selectedCommitData()?.description ?? '';
    return parseCoAuthors(body).body;
  });
  protected readonly selectedCommitCoAuthors = computed(() => {
    const message = this.git.commitDetails()?.message;
    const body = message
      ? commitMessageBody(message)
      : this.selectedCommitData()?.description ?? '';
    return parseCoAuthors(body).authors;
  });

  protected readonly activeDiff = computed(() => this.changesOpen()
    ? this.git.workingTreeFileDiff()
    : this.git.comparisonFileDiff() ?? this.git.commitFileDiff());

  private readonly fileActionCheckout = this.git.activeCheckoutScope;

  private readonly fileActionView = computed(() => [
    this.fileActionCheckout(), this.git.commitDetails(), this.git.commitComparison(),
    // Two different commit-file requests can both have a null diff while loading.
    this.git.selectedCommitFile(), this.activeDiff(), this.diffViewerOpen(), this.changesOpen(),
  ]);
  private readonly diffPathCopyFeedback = signal<readonly unknown[] | null>(null);
  private readonly diffPathCopied = computed(() => this.diffPathCopyFeedback() === this.fileActionView());

  private readonly diffPatchCopyFeedback = signal<readonly unknown[] | null>(null);
  private readonly diffPatchCopied = computed(() => this.diffPatchCopyFeedback() === this.fileActionView());

  private workingMediaSelection(path: string, staged: boolean, previousPath = this.git.renameSourceForPath(path, staged)): FileMediaSelection | null {
    const repoId = this.git.activeRepositoryId();
    return repoId ? { repoId, request: { context: { kind: 'workingTree', staged }, path, previousPath: previousPath ?? null } } : null;
  }

  private commitMediaSelection(file: Pick<CommitFile, 'path' | 'previousPath'>, oid: string, source: 'commit' | 'comparison'): FileMediaSelection | null {
    const repoId = this.git.activeRepositoryId();
    if (!repoId) return null;
    const comparison = source === 'comparison' ? this.git.commitComparison() : null;
    if (source === 'comparison' && !comparison || source === 'commit' && !oid) return null;
    const parent = source === 'commit' ? this.git.mergeParentFor(oid) : null;
    const context: FileComparisonContext = comparison
      ? comparison.workingTree ? { kind: 'revisionWorktree', baseOid: comparison.baseOid }
        : { kind: 'revisions', baseOid: comparison.baseOid, targetOid: comparison.targetOid }
      : this.git.inspectedStashReference() && this.git.commitDetails()?.oid === oid
        ? { kind: 'stash', oid, layer: 'combined' }
        : parent ? { kind: 'revisions', baseOid: parent, targetOid: oid } : { kind: 'commit', oid };
    return { repoId, request: { context, path: file.path, previousPath: file.previousPath } };
  }

  protected readonly activeMediaSelection = computed<FileMediaSelection | null>(() => {
    const diff = this.activeDiff();
    if (!diff) return null;
    if (this.changesOpen()) {
      const working = this.git.workingTreeFileDiff();
      return working ? this.workingMediaSelection(working.path, working.staged, working.previousPath ?? null) : null;
    }
    const comparison = this.git.commitComparison();
    const details = this.git.commitDetails();
    if (!comparison && !details) return null;
    const file = (comparison?.files ?? details?.files)?.find(file => file.path === diff.path);
    return this.commitMediaSelection({ path: diff.path, previousPath: file?.previousPath ?? null },
      comparison ? comparison.targetOid : details!.oid, comparison ? 'comparison' : 'commit');
  });

  protected readonly activeWorkingTreeDiff = computed(() => this.changesOpen()
    ? this.git.workingTreeFileDiff()
    : null);
  protected readonly selectableWorkingTreeDiff = computed(() => {
    const diff = this.activeWorkingTreeDiff();
    return diff?.previousPath ? null : diff;
  });

  private readonly stashHunkQueue = signal<{ checkout: string; selections: StashHunkBatchEntry[] } | null>(null);
  protected readonly reviewedStashHunks = computed(() => {
    const queue = this.stashHunkQueue();
    return queue && queue.checkout === this.fileActionCheckout() ? queue.selections : [];
  });
  protected readonly queuedStashHunkCount = computed(() =>
    this.reviewedStashHunks().reduce((total, entry) => total + entry.hunkIndices.length, 0));
  private readonly queuedStashDiffHunkSet = computed(() => {
    const diff = this.selectableWorkingTreeDiff();
    const entry = this.reviewedStashHunks().find(selection =>
      selection.path === diff?.path && !!selection.staged === diff.staged && selection.expectedPatch === diff.patch);
    return new Set(entry?.hunkIndices);
  });

  // Undefined keeps the established working-only mutation. An explicit side
  // asks native to prove independence from the other side of the same file.
  private readonly stashHunkSide = computed(() => {
    const diff = this.selectableWorkingTreeDiff();
    const repository = this.git.repository();
    if (!this.git.systemInfo()?.stashHunkAvailable || !repository?.headOid || !diff || diff.truncated) return null;
    const entry = (diff.staged ? this.stagedEntries() : this.unstagedEntries()).find(entry => entry.path === diff.path);
    if (!entry || entry.conflicted) return null;
    if (diff.staged) {
      return entry.indexStatus === 'M' && (entry.worktreeStatus === ' ' || entry.worktreeStatus === 'M') ? true : null;
    }
    if (entry.worktreeStatus !== 'M') return null;
    return entry.indexStatus === 'M' ? false : entry.indexStatus === ' ' ? undefined : null;
  });
  protected readonly stashHunkAvailable = computed(() => this.stashHunkSide() !== null);

  protected readonly activeDiffLabel = computed(() => {
    const workingTree = this.git.workingTreeFileDiff();
    if (this.changesOpen() && workingTree) return workingTree.staged ? 'Staged Changes' : 'Unstaged Changes';
    const comparison = this.git.commitComparison();
    if (comparison) return `${shortLabel(comparison.baseOid)} → ${comparison.workingTree ? 'WIP' : shortLabel(comparison.targetOid)}`;
    const details = this.git.commitDetails();
    return details ? shortLabel(details.oid) : 'File Diff';
  });

  protected readonly activeDiffCommitContext = computed(() => {
    if (this.changesOpen() || this.git.commitComparison()) return null;
    const details = this.git.commitDetails();
    const selected = this.selectedCommitData();
    if (!details || details.oid !== selected?.oid) return null;
    return selected.subject || '(no commit message)';
  });

  protected readonly activeDiffRevision = computed(() => {
    const diff = this.activeDiff();
    return diff && 'oid' in diff ? diff.oid : this.git.repository()?.headOid ?? null;
  });

  protected readonly canInspectActiveFile = computed(() => {
    const diff = this.activeDiff();
    return !!diff && !!this.activeDiffRevision() && !(this.changesOpen() && this.isUntrackedPath(diff.path));
  });

  protected readonly selectedDiffLines = computed<DiffLineSelection | null>(() => {
    if (!this.selectableWorkingTreeDiff()) return null;
    const groups = this.selectedDiffLineGroups();
    if (!groups.length) return null;
    const hunkIndex = Number(groups[0].split(':', 1)[0]);
    const lineIndices = [...new Set(groups.flatMap((group) => {
      const [hunk, indices = ''] = group.split(':');
      return Number(hunk) === hunkIndex
        ? indices.split(',').filter(Boolean).map(Number)
        : [];
    }))].sort((left, right) => left - right);
    return Number.isInteger(hunkIndex) && lineIndices.every(Number.isInteger)
      ? { hunkIndex, lineIndices }
      : null;
  });

  private readonly remoteBranchesByLocalName = computed(() => {
    const branches = this.graphBranches();
    const locals = new Map(branches.filter((branch) => !branch.remote).map((branch) => [branch.name, branch]));
    const aligned = new Map<string, Branch[]>();
    for (const branch of branches) {
      if (!branch.remote) continue;
      const local = locals.get(this.remoteBranchLabel(branch.name));
      if (!local) continue;
      const locations = aligned.get(local.name) ?? [];
      locations.push(branch);
      aligned.set(local.name, locations);
    }
    for (const [localName, locations] of aligned) {
      const order = this.remoteNameOrder(locals.get(localName)?.upstream ?? null);
      locations.sort((left, right) => this.compareRemoteBranches(left, right, order));
    }
    return aligned;
  });

  private readonly groupedRemoteBranchFullNames = computed(() => new Set(
    [...this.remoteBranchesByLocalName().values()].flat().map((branch) => branch.fullName),
  ));

  private readonly remoteOnlyBranchGroups = computed<RemoteBranchLocationGroup[]>(() => {
    const branches = this.graphBranches();
    const remoteOrder = this.remoteNameOrder(branches.find(branch => branch.current)?.upstream ?? null);
    const groups = new Map<string, Branch[]>();
    for (const branch of branches) {
      if (!branch.remote || this.groupedRemoteBranchFullNames().has(branch.fullName)) continue;
      const label = this.remoteBranchLabel(branch.name);
      const key = label;
      const locations = groups.get(key) ?? [];
      locations.push(branch);
      groups.set(key, locations);
    }
    return [...groups.entries()].flatMap(([key, locations]) => {
      if (locations.length < 2) return [];
      locations.sort((left, right) => this.compareRemoteBranches(left, right, remoteOrder));
      return [{ key, label: this.remoteBranchLabel(locations[0].name), primary: locations[0], locations }];
    });
  });

  private readonly remoteOnlyBranchGroupByPrimary = computed(() => new Map(
    this.remoteOnlyBranchGroups().map((group) => [group.primary.fullName, group]),
  ));

  private readonly remoteOnlyBranchPeerFullNames = computed(() => new Set(
    this.remoteOnlyBranchGroups().flatMap((group) => group.locations.slice(1).map((branch) => branch.fullName)),
  ));

  private readonly localSidebarBranches = computed(() =>
    orderBranchesCurrentFirst(this.graphBranches().filter(branch => !branch.remote)),
  );

  protected readonly visibleBranches = computed(() => {
    const query = this.branchFilter().trim().toLocaleLowerCase();
    const branches = this.localSidebarBranches();
    return query ? branches.filter(branch =>
      branch.name.toLocaleLowerCase().includes(query)
        || this.remoteLocationsForLocalBranch(branch).some(remote => remote.name.toLocaleLowerCase().includes(query)),
    ) : branches;
  });
  protected readonly virtualBranches = computed(() => this.virtualReferenceWindow('local', this.visibleBranches()));

  protected remoteLocationsForLocalBranch(branch: Branch): Branch[] {
    return this.remoteBranchesByLocalName().get(branch.name) ?? [];
  }

  protected remoteOnlyBranchLocations(branch: Branch): Branch[] {
    return this.remoteOnlyBranchGroupByPrimary().get(branch.fullName)?.locations ?? [];
  }

  protected readonly checkoutDisplayName = computed(() => {
    const repository = this.git.repository();
    return repository?.status.branch ?? (repository?.headOid ? 'Detached HEAD' : 'No commits yet');
  });

  protected readonly currentBranch = computed(() => {
    const repository = this.git.repository();
    if (!repository?.status.branch || !repository.headOid) return null;
    // Branch rows supply optional tracking metadata, not checkout identity.
    return repository.branches.find(candidate => !candidate.remote && candidate.current
      && candidate.name === repository.status.branch && candidate.oid === repository.headOid) ?? null;
  });

  protected readonly fetchAllUnavailableReason = computed(() => {
    const repository = this.git.repository();
    if (!repository) return 'Open a repository before fetching';
    if (!repository.remotes.length) return 'Add a remote before fetching';
    if (this.git.backgroundFetchBusy()) return 'Wait for automatic fetch to finish';
    if (this.git.busy()) return 'Wait for the current Git operation to finish';
    return null;
  });

  protected readonly toolbarRemotes = computed(() => {
    const repository = this.git.repository();
    const trackedRemote = this.configuredUpstreamTarget()?.remote;
    const order = buildRemoteNameOrder(repository?.remotes.map((remote) => remote.name) ?? [], null);
    return [...(repository?.remotes ?? [])].sort((left, right) =>
      Number(right.name === trackedRemote) - Number(left.name === trackedRemote)
      || compareRemoteNames(left.name, right.name, order),
    );
  });

  protected readonly configuredUpstreamTarget = computed(() => {
    const target = this.currentBranch()?.upstreamTarget;
    return target && this.git.repository()?.remotes.some(remote => remote.name === target.remote)
      ? target : null;
  });

  protected readonly currentRemote = computed<Remote | null>(() => {
    const remotes = this.toolbarRemotes();
    const selected = this.selectedRemoteName();
    return remotes.find((remote) => remote.name === selected)
      ?? remotes.find((remote) => remote.name === this.configuredUpstreamTarget()?.remote)
      ?? remotes.find((remote) => remote.name === 'origin')
      ?? remotes[0]
      ?? null;
  });

  protected readonly currentRemoteBranch = computed(() => {
    const branch = this.currentBranch();
    const remote = this.currentRemote();
    if (!branch || !remote) return null;
    const target = this.configuredUpstreamTarget();
    return target?.remote === remote.name ? target.branch : branch.name;
  });

  private readonly branchPushPlan = computed<BranchPushPlan | null>(() => {
    const repository = this.git.repository();
    const current = this.currentBranch();
    // Before the first commit the branch has a name but no ref row yet.
    const name = current?.name ?? (repository?.headOid ? null : repository?.status.branch);
    if (!name) return null;
    const remote = this.currentRemote();
    if (!current?.upstream) return { kind: 'publish', remote, branch: name };
    const target = this.currentRemoteBranch();
    return remote && target ? { kind: 'push', remote, branch: target } : null;
  });

  protected readonly currentRemoteIsUpstream = computed(() => {
    const target = this.configuredUpstreamTarget();
    const remote = this.currentRemote();
    return !!target && target.remote === remote?.name;
  });

  protected readonly currentRemoteRoleLabel = computed(() => {
    if (!this.currentRemote()) return 'Configure remote';
    return 'Pull & push';
  });

  protected readonly currentBranchSync = computed<BranchSyncState>(() => {
    const branch = this.currentBranch();
    const tracking = branch?.tracking ?? '';
    return {
      ahead: Number(tracking.match(/ahead (\d+)/)?.[1] ?? 0),
      behind: Number(tracking.match(/behind (\d+)/)?.[1] ?? 0),
      upstream: branch?.upstream ?? null,
      gone: tracking === 'gone',
    };
  });

  protected readonly currentBranchStateLabel = computed(() => {
    const repository = this.git.repository();
    const branch = this.currentBranch();
    if (!repository?.headOid) return 'No commits yet';
    if (!repository.status.branch) return 'Detached HEAD';
    if (!branch) return this.git.repositoryMetadataState() === 'loading' ? 'Branch details loading…' : 'Branch details unavailable';

    const sync = this.currentBranchSync();
    const parts: string[] = [];
    if (sync.gone) {
      parts.push('Upstream missing');
    } else {
      if (sync.ahead) parts.push(`${sync.ahead} ahead`);
      if (sync.behind) parts.push(`${sync.behind} behind`);
      if (!sync.ahead && !sync.behind) parts.push(branch.upstream ? 'Up to date' : 'No upstream');
    }
    if (repository.status.entryCount) {
      parts.push(`${repository.status.entryCount} ${repository.status.entryCount === 1 ? 'change' : 'changes'}`);
    }
    return parts.join(' · ');
  });

  private readonly searchBranchIndex = createBranchPickerSearch();
  private readonly searchPaletteBranchIndex = createBranchPickerSearch();
  protected readonly toolbarBranchMatches = computed(() =>
    this.searchBranchIndex(this.branchPickerIndex(), this.toolbarBranchQuery()));

  private readonly branchPickerIndex = computed(() => {
    const branches = this.graphBranches();
    const remoteOrder = this.remoteNameOrder(branches.find(branch => branch.current && !branch.remote)?.upstream ?? null);
    return indexBranchPicker(branches, name => this.remoteBranchLabel(name),
      (left, right) => this.compareRemoteBranches(left, right, remoteOrder));
  });

  protected readonly toolbarBranchCreationName = computed(() => {
    const name = this.toolbarBranchQuery().trim();
    // A fully qualified ref asks for an existing ref, not a new branch name.
    return !name || isQualifiedBranchSearch(name) || this.toolbarBranchMatches().exact ? '' : name;
  });

  protected branchPickerDescription(branch: Branch): string {
    const context = branch.current ? 'Current branch' : 'Local branch';
    const upstream = branch.upstream ? ` · ${branch.upstream}` : '';
    const tracking = branch.tracking ? ` · ${branch.tracking}` : '';
    return `${context}${upstream}${tracking}`;
  }

  protected readonly visibleTags = computed(() => {
    const query = this.branchFilter().trim().toLocaleLowerCase();
    return (this.git.repository()?.tags ?? []).filter((tag) =>
      !query || tag.name.toLocaleLowerCase().includes(query),
    );
  });

  protected readonly visibleStashes = computed(() => {
    const query = this.branchFilter().trim().toLocaleLowerCase();
    return (this.git.repository()?.stashes ?? []).filter((stash) =>
      !query
      || stash.reference.toLocaleLowerCase().includes(query)
      || stash.message.toLocaleLowerCase().includes(query),
    );
  });
  protected readonly virtualTags = computed(() => this.virtualReferenceWindow('tags', this.visibleTags()));
  protected readonly virtualStashes = computed(() => this.virtualReferenceWindow('stashes', this.visibleStashes()));

  private readonly remoteSidebarGroups = computed<RemoteBranchGroup[]>(() => {
    const remotes = this.graphRemotes();
    const branches = this.graphBranches();
    const remoteOrder = this.remoteNameOrder(branches.find(branch => branch.current)?.upstream ?? null);
    const groups = new Map(remotes.map(remote => [remote.name, [] as Branch[]]));
    const remotesByName = new Map(remotes.map(remote => [remote.name, remote]));
    const branchCounts = new Map<string, number>();
    const attached = this.groupedRemoteBranchFullNames();
    const peers = this.remoteOnlyBranchPeerFullNames();
    for (const branch of branches) {
      if (!branch.remote) continue;
      const remote = this.remoteLocationName(branch.name);
      branchCounts.set(remote, (branchCounts.get(remote) ?? 0) + 1);
      if (attached.has(branch.fullName) || peers.has(branch.fullName)) continue;
      const group = groups.get(remote);
      if (group) group.push(branch);
      else groups.set(remote, [branch]);
    }
    return [...groups]
      .sort(([left], [right]) =>
        (remoteOrder.get(left) ?? Number.MAX_SAFE_INTEGER)
          - (remoteOrder.get(right) ?? Number.MAX_SAFE_INTEGER)
          || left.localeCompare(right),
      )
      .map(([name, branches]) => {
        const remote = remotesByName.get(name);
        const labels = new Map(branches.map(branch => [branch, this.remoteBranchLabel(branch.name)]));
        return {
          name,
          fetchUrl: remote?.fetchUrl ?? '',
          pushUrl: remote?.pushUrl ?? '',
          browserUrl: remote ? remoteBrowserUrl(remote) : null,
          branches: branches.sort((left, right) => compareNaturalNames(labels.get(left)!, labels.get(right)!)),
          branchCount: branchCounts.get(name) ?? 0,
        };
      });
  });
  protected readonly remoteBranchGroups = computed(() => {
    const groups = this.remoteSidebarGroups();
    const query = this.branchFilter().trim().toLocaleLowerCase();
    if (!query) return groups;
    const matches: RemoteBranchGroup[] = [];
    for (const group of groups) {
      const branches = group.branches.filter(branch =>
        branch.name.toLocaleLowerCase().includes(query)
          || this.remoteOnlyBranchLocations(branch).some(location => location.name.toLocaleLowerCase().includes(query)),
      );
      if (branches.length) matches.push({ ...group, branches });
    }
    return matches;
  });
  protected readonly remoteSidebarRows = computed(() => {
    const rows: VirtualRemoteBranchRow[] = [];
    for (const group of this.remoteBranchGroups()) {
      rows.push({ key: `remote:${group.name}`, kind: 'group', group });
      if (this.isRemoteCollapsed(group.name)) continue;
      for (const branch of group.branches) {
        rows.push({ key: `branch:${branch.fullName}`, kind: 'branch', group, branch });
      }
    }
    return rows;
  });
  protected readonly virtualRemoteRows = computed(() =>
    this.virtualReferenceWindow('remote', this.remoteSidebarRows()),
  );
  protected readonly virtualRemoteSections = computed(() => {
    const window = this.virtualRemoteRows();
    const sections: Array<{
      group: RemoteBranchGroup;
      rows: Array<{ row: VirtualRemoteBranchRow; index: number }>;
    }> = [];
    window.items.forEach((row, index) => {
      let section = sections[sections.length - 1];
      if (!section || section.group.name !== row.group.name) {
        section = { group: row.group, rows: [] };
        sections.push(section);
      }
      section.rows.push({ row, index: window.start + index });
    });
    return sections;
  });

  protected readonly graphVisibleCommits = computed(() => {
    const commits = this.graphCommits();
    if (!commits.length) return [];
    const hidden = this.hiddenBranchSet();
    const solo = this.soloBranchSet();
    const hiddenStashes = new Set(this.hiddenStashOids());
    const candidates = hiddenStashes.size ? commits.filter((commit) => !hiddenStashes.has(commit.oid)) : commits;
    if (!hidden.size && !solo.size && !this.smartBranchVisibility()) return candidates;

    const visibleTips = this.graphBranches()
      .filter((branch) => this.isBranchGraphVisible(branch.fullName))
      .map((branch) => branch.oid)
      .concat(this.graphStashes().filter((stash) => !hiddenStashes.has(stash.oid)).map((stash) => stash.oid))
      .concat(this.git.repository()?.showCheckpoints
        ? candidates.filter((commit) => commit.decorations.some((decoration) =>
          decoration.startsWith('refs/copilot/checkpoints/'))).map((commit) => commit.oid)
        : []);
    const commitsByOid = this.graphCommitByOid();
    const reachable = new Set<string>();
    const pending = [...visibleTips];
    while (pending.length) {
      const oid = pending.pop()!;
      if (reachable.has(oid)) continue;
      reachable.add(oid);
      for (const parent of commitsByOid.get(oid)?.parents ?? []) pending.push(parent);
    }
    return candidates.filter((commit) => reachable.has(commit.oid));
  });

  private readonly smartVisibleBranchRefs = computed(() => {
    const repository = this.git.repository();
    const current = repository?.branches.find((branch) => branch.current && !branch.remote);
    if (!repository || !current) return [];
    const local = repository.branches.filter((branch) => !branch.remote && !branch.current);
    const pinned = local.find((branch) => branch.name === this.pinnedBranch());
    const conventional = local.find((branch) => ['main', 'master', 'trunk', 'develop'].includes(branch.name));
    const refs: string[] = [];
    for (const branch of [current, pinned ?? conventional]) {
      if (!branch) continue;
      refs.push(branch.fullName);
      // A repository-local upstream has no remote tracking target.
      if (branch.upstream) refs.push(branch.upstreamTarget?.trackingRef ?? graphFilterRef(branch.upstream));
    }
    return repository.branches.filter(branch => refs.includes(branch.fullName)).map(branch => branch.fullName);
  });

  protected readonly pinnedGraphBranch = computed(() => {
    const name = this.pinnedBranch();
    if (!name || !this.isBranchGraphVisible(graphFilterRef(name))) return null;
    return this.git.repository()?.branches.find((branch) => !branch.remote && branch.name === name) ?? null;
  });

  private readonly graphWorktrees = computed(() => {
    const repository = this.git.repository();
    if (!repository || repository.bare) return [];
    return repository.worktrees
      .filter((worktree) => (worktree.current || worktree.changes > 0)
        && (!worktree.branch || this.isBranchGraphVisible(graphFilterRef(worktree.branch))))
      .sort((left, right) => Number(right.current) - Number(left.current) || left.path.localeCompare(right.path));
  });

  // Commit topology depends on the ordered unique worktree tips, not changing
  // file counts or worktree labels. Keep WIP row rendering independently live.
  private readonly graphWorktreeTips = computed(
    () => [...new Set(this.graphWorktrees().map((worktree) => worktree.oid))],
    { equal: (left, right) => left.length === right.length && left.every((oid, index) => oid === right[index]) },
  );

  private requiredLaneProgress: RequiredGraphLaneProgress | null = null;
  protected readonly graphRequiredLaneCount = computed(() => {
    this.requiredLaneProgress = advanceRequiredGraphLaneCount(
      this.requiredLaneProgress,
      this.graphVisibleCommits(),
      this.graphWorktreeTips(),
    );
    return this.requiredLaneProgress.maximum;
  });
  protected readonly graphMaximumWidth = computed(() => graphColumnWidthForLaneCount(
    this.graphRequiredLaneCount(),
    this.compactGraphColumn(),
  ));

  protected readonly selectedLinkedWorktree = computed(() => {
    const path = this.selectedWorktreePath();
    return path ? this.git.repository()?.worktrees.find((worktree) => worktree.path === path) ?? null : null;
  });

  protected readonly worktreeWipRows = computed<WorktreeWipRow[]>(() => {
    const lanes = new Map<string, { offset: number; color: number }>();
    const compact = this.compactGraphColumn();
    const width = this.graphColumnWidth();
    const rows = this.graphWorktrees().map((worktree) => {
      let lane = lanes.get(worktree.oid);
      if (!lane) {
        const index = lanes.size;
        lane = { offset: boundedGraphLaneOffset(index, width, compact), color: index % GRAPH_LANE_COLOR_COUNT };
        lanes.set(worktree.oid, lane);
      }
      return { worktree, nodeOffset: lane.offset, color: lane.color };
    });

    const firstRowByOffset = new Map<number, number>();
    rows.forEach((row, index) => {
      if (!firstRowByOffset.has(row.nodeOffset)) firstRowByOffset.set(row.nodeOffset, index);
    });

    const visibleLanes = [...firstRowByOffset].map(([offset, firstRow]) => ({
      offset,
      firstRow,
      color: rows[firstRow].color,
    }));

    return rows.map((row, rowIndex) => ({
      ...row,
      segments: visibleLanes
        .filter((lane) => lane.firstRow <= rowIndex)
        .map((lane) => ({
          offset: lane.offset,
          color: lane.color,
          startY: lane.firstRow === rowIndex ? WORKTREE_ROW_HEIGHT / 2 : -2,
          endY: WORKTREE_ROW_HEIGHT + 2,
        })),
    }));
  });

  protected readonly authorColors = computed(() => {
    const commits = this.graphCommits();
    const start = appendedFrom(this.authorColorSource, commits);
    const colors = start ? this.authorColorMap : new Map<string, string>();
    for (let index = start; index < commits.length; index += 1) {
      const commit = commits[index];
      const identity = this.authorIdentity(commit.authorName, commit.authorEmail);
      if (!colors.has(identity)) colors.set(identity, stableAuthorColor(identity));
    }
    this.authorColorMap = colors;
    this.authorColorSource = commits;
    return colors;
  }, { equal: () => false });
  private authorColorMap = new Map<string, string>();
  private authorColorSource: readonly CommitSummary[] | null = null;

  private graphLayoutCache: GraphLayoutCache | null = null;

  // Keep one display per authored timestamp as history pages arrive.
  // Multiple commits can share it, and only mounted rows need its tooltip.
  private commitDateCache = new Map<string, CommitDateDisplay>();
  private commitDateCacheFormat: GraphDateFormat | null = null;
  private commitDateCacheTime = 0;
  protected readonly graphCommitDates = computed(() => {
    const format = this.graphDateFormat();
    const now = Date.now();
    // Relative labels age, so they are reformatted at most a minute after they were cached.
    if (format !== this.commitDateCacheFormat || (format === 'relative' && now - this.commitDateCacheTime > 60_000)) {
      this.commitDateCache = new Map();
      this.commitDateCacheFormat = format;
      this.commitDateCacheTime = now;
    }
    const cache = this.commitDateCache;
    const commits = this.graphCommits();
    const start = this.commitDatesFor === cache ? appendedFrom(this.commitDatesSource, commits) : 0;
    const dates = start ? this.commitDates : new Map<string, CommitDateDisplay>();
    for (let index = start; index < commits.length; index += 1) {
      const commit = commits[index];
      let date = cache.get(commit.authoredAt);
      if (!date) {
        date = formatCommitDate(commit.authoredAt, format, now);
        cache.set(commit.authoredAt, date);
      }
      dates.set(commit.oid, date);
    }
    this.commitDates = dates;
    this.commitDatesSource = commits;
    this.commitDatesFor = cache;
    return dates;
  }, { equal: () => false });
  private commitDates = new Map<string, CommitDateDisplay>();
  private commitDatesSource: readonly CommitSummary[] | null = null;
  private commitDatesFor: Map<string, CommitDateDisplay> | null = null;

  protected readonly graphRows = computed<GraphRow[]>(() => {
    const traceStart = beginStartupGraphPhase('model');
    const commits = this.graphVisibleCommits();
    const seeded = this.graphWorktreeTips().map((oid, index): ActiveGraphLane => ({
      oid, color: index % GRAPH_LANE_COLOR_COUNT,
    }));
    const compact = this.compactGraphColumn();
    const graphWidth = this.graphColumnWidth();
    const laneCapacity = graphLaneCapacity(graphWidth, compact);
    // Lanes beyond the column's capacity keep their topology and are drawn on
    // its last visible lane, so their edges never lose a source or a parent.
    const laneOffset = (index: number) => boundedGraphLaneOffset(index, graphWidth, compact);
    const authorColors = this.authorColors();
    const pinned = this.graphBranches().find(
      (branch) => !branch.remote && branch.name === this.pinnedBranch() && this.isBranchGraphVisible(branch.fullName),
    );
    const pinnedHistory = new Set<string>();
    if (pinned) {
      const commitsByOid = this.graphCommitByOid();
      let pinnedOid: string | undefined = pinned.oid;
      while (pinnedOid && !pinnedHistory.has(pinnedOid)) {
        pinnedHistory.add(pinnedOid);
        pinnedOid = commitsByOid.get(pinnedOid)?.parents[0];
      }
    }
    const key = `${compact}\0${laneCapacity}\0${pinned?.oid ?? ''}\0${seeded
      .map((lane) => `${lane.oid}:${lane.color}`)
      .join('|')}`;
    const cache = this.graphLayoutCache;
    const canExtend = cache?.key === key && isAppendOnlyCommitHistory(cache.commitOids, commits);
    let active: (ActiveGraphLane | null)[] = canExtend
      ? cache.active.map((lane) => lane ? { ...lane } : null)
      : [...seeded];
    let nextColor = canExtend ? cache.nextColor : active.length;
    // A push or fetch can move decorations without changing topology. Keep the geometry,
    // but rebind changed commit metadata so recycled rows do not display stale references.
    const rows = canExtend ? cache.rows.map((row, index) =>
      row.commit === commits[index] ? row : { ...row, commit: commits[index] }) : [];
    const pendingParentConnections = new Map<string, {
      fromOffset: number; color: number; nodeConnection?: GraphNodeConnection;
    }[]>();
    // Parents whose lane opened only for an adjacent side link have no lane above them.
    const sideLinkedParents = new Set<string>();

    for (let commitIndex = rows.length; commitIndex < commits.length; commitIndex += 1) {
      const commit = commits[commitIndex];
      let lane = active.findIndex((candidate) => candidate?.oid === commit.oid);
      const hasIncomingConnection = lane >= 0 && !sideLinkedParents.delete(commit.oid);
      if (lane < 0) {
        lane = active.indexOf(null);
        if (lane < 0) lane = active.length;
        active[lane] = { oid: commit.oid, color: nextColor++ % GRAPH_LANE_COLOR_COUNT };
      }
      const before = active.map((candidate) => candidate ? { ...candidate } : null);
      const current = before[lane]!;
      // Reuse vacant slots without shifting unrelated, continuing lanes.
      const after = [...before];
      after[lane] = null;
      const nodeLane = pinnedHistory.has(commit.oid) ? 0 : lane;
      const afterIndexByOid = new Map(after.flatMap((candidate, index) => candidate ? [[candidate.oid, index] as const] : []));

      commit.parents.forEach((parent, parentIndex) => {
        if (afterIndexByOid.has(parent)) return;
        let insertion = parentIndex === 0 && !after[nodeLane] ? nodeLane : after.indexOf(null);
        if (insertion < 0) insertion = after.length;
        after[insertion] = {
          oid: parent,
          color: parentIndex === 0 ? current.color : nextColor++ % GRAPH_LANE_COLOR_COUNT,
        };
        afterIndexByOid.set(parent, insertion);
      });
      if (pinnedHistory.has(commit.oid) && commit.parents[0]) {
        const firstParentLane = afterIndexByOid.get(commit.parents[0]) ?? -1;
        if (firstParentLane > 0) {
          [after[0], after[firstParentLane]] = [after[firstParentLane], after[0]];
          after.forEach((candidate, index) => {
            if (candidate) afterIndexByOid.set(candidate.oid, index);
          });
        }
      }
      while (after.length && !after[after.length - 1]) after.pop();

      const firstParentLane = commit.parents[0]
        ? afterIndexByOid.get(commit.parents[0]) ?? -1
        : -1;
      const continuesStraight = lane === nodeLane && firstParentLane === nodeLane;
      const segments: GraphSegment[] = hasIncomingConnection ? [{
          x1: laneOffset(lane),
          y1: 0,
          x2: laneOffset(nodeLane),
          y2: continuesStraight ? 40 : 20,
          color: current.color,
          // Pinning can relocate an incoming lane; join the circle's side too.
          parentNodeRadius: lane !== nodeLane ? (compact ? 10 : 12) : undefined,
        }] : [];
      const parentConnections = pendingParentConnections.get(commit.oid) ?? [];
      pendingParentConnections.delete(commit.oid);
      parentConnections.forEach((connection) => {
        segments.push({
          x1: connection.fromOffset,
          y1: 0,
          x2: laneOffset(nodeLane),
          y2: 20,
          color: connection.color,
          parentNodeRadius: compact ? 10 : 12,
          nodeConnection: connection.nodeConnection,
        });
      });
      before.forEach((candidate, beforeIndex) => {
        if (!candidate || beforeIndex === lane) return;
        const afterIndex = afterIndexByOid.get(candidate.oid);
        if (afterIndex !== undefined) {
          segments.push({
            x1: laneOffset(beforeIndex),
            y1: 0,
            x2: laneOffset(afterIndex),
            y2: 40,
            color: candidate.color,
            bypassNode: { offset: laneOffset(nodeLane), radius: compact ? 10 : 12 },
          });
        }
      });
      commit.parents.forEach((parent, parentIndex) => {
        if (parentIndex === 0 && continuesStraight && hasIncomingConnection) return;
        const target = afterIndexByOid.get(parent);
        if (target === undefined) return;
        const color = parentIndex === 0 ? current.color : after[target]!.color;
        if (parentIndex === 0 && target !== nodeLane && commits[commitIndex + 1]?.oid === parent) {
          const fromOffset = laneOffset(nodeLane);
          const parentOffset = laneOffset(pinnedHistory.has(parent) ? 0 : target);
          const connection = fromOffset !== parentOffset ? {
            sourceOffset: fromOffset, parentOffset, nodeRadius: compact ? 10 : 12,
            sharedColumn: Boolean(after[nodeLane]),
          } : undefined;
          const boundaryOffset = connection ? graphNodeConnectionStemOffset(connection) : fromOffset;
          segments.push({
            x1: fromOffset,
            y1: 20,
            x2: boundaryOffset,
            y2: 40,
            color,
            nodeConnection: connection ? { ...connection, part: 'source' } : undefined,
          });
          if (connection && !before.some((candidate) => candidate?.oid === parent)) sideLinkedParents.add(parent);
          const connections = pendingParentConnections.get(parent) ?? [];
          connections.push({ fromOffset: boundaryOffset, color,
            nodeConnection: connection ? { ...connection, part: 'parent' } : undefined });
          pendingParentConnections.set(parent, connections);
          return;
        }
        segments.push({
          x1: laneOffset(nodeLane),
          y1: 20,
          x2: laneOffset(target),
          y2: 40,
          color,
          sourceNodeRadius: compact ? 10 : 12,
          mergeTarget: parentIndex > 0,
        });
      });
      active = after;
      rows.push({
        commit,
        nodeOffset: laneOffset(nodeLane),
        color: current.color,
        authorColor: authorColors.get(this.authorIdentity(commit.authorName, commit.authorEmail)) ?? AUTHOR_PALETTE[0],
        segments: stackOverlappingGraphEdges(segments),
      });
    }
    this.graphLayoutCache = {
      key,
      commitOids: commits.map((commit) => commit.oid),
      rows,
      active: active.map((lane) => lane ? { ...lane } : null),
      nextColor,
    };
    if (rows.length) finishStartupGraphPhase('model', traceStart);
    return rows;
  });

  protected readonly highlightedCommitOids = computed<Set<string> | null>(() => {
    if (!this.highlightRelatedCommits() || this.contextMenu() || this.stashContextMenu()) return null;
    const tip = this.hoveredReferenceOid() ?? this.hoveredCommitOid();
    if (!tip) return null;
    const commitsByOid = this.graphCommitByOid();
    if (!commitsByOid.has(tip)) return null;
    const reachable = new Set<string>();
    const pending = [tip];
    while (pending.length) {
      const oid = pending.pop()!;
      if (reachable.has(oid)) continue;
      if (reachable.size >= RELATED_COMMIT_VISIT_LIMIT) return null;
      reachable.add(oid);
      for (const parent of commitsByOid.get(oid)?.parents ?? []) pending.push(parent);
    }
    return reachable;
  });

  private readonly graphChildrenByOid = computed(() => {
    const children = new Map<string, string[]>();
    for (const commit of this.graphCommits()) {
      for (const parent of commit.parents) {
        const existing = children.get(parent);
        if (existing) existing.push(commit.oid);
        else children.set(parent, [commit.oid]);
      }
    }
    return children;
  });

  private readonly visibleLocalBranchesByOid = computed(() => {
    const branches = new Map<string, Branch[]>();
    const localBranches = this.graphBranches().filter(
      (branch) => !branch.remote && this.isBranchGraphVisible(branch.fullName),
    ).sort((left, right) => Number(right.current) - Number(left.current) || left.name.localeCompare(right.name));
    for (const branch of localBranches) {
      const existing = branches.get(branch.oid);
      if (existing) existing.push(branch);
      else branches.set(branch.oid, [branch]);
    }
    return branches;
  });

  protected readonly ghostBranch = computed<GhostBranchState | null>(() => {
    if (this.contextMenu() || this.stashContextMenu()) return null;
    const repository = this.git.repository();
    const commitOid = this.hoveredCommitOid() ?? (this.changesOpen() ? null : this.selectedCommit());
    if (!repository || !commitOid) return null;
    const branchesByOid = this.visibleLocalBranchesByOid();
    if (branchesByOid.has(commitOid)) return null;

    const childrenByOid = this.graphChildrenByOid();
    const visited = new Set([commitOid]);
    const pending = [commitOid];
    let cursor = 0;
    while (cursor < pending.length && visited.size <= GHOST_BRANCH_VISIT_LIMIT) {
      for (const child of childrenByOid.get(pending[cursor++]) ?? []) {
        if (visited.has(child)) continue;
        visited.add(child);
        const branch = branchesByOid.get(child)?.[0];
        if (branch) return { branch, commitOid };
        pending.push(child);
      }
    }
    return null;
  });

  // Build adjacency lazily on the first connection shortcut, then reuse it
  // until the graph itself changes. Selection and author filters do not rebuild it.
  private readonly graphKeyboardRowsByOid = computed(() => new Map(
    this.graphRows().map((row) => [row.commit.oid, row] as const),
  ));
  private readonly graphKeyboardChildren = computed(() => {
    const children = new Map<string, GraphRow[]>();
    for (const row of this.graphRows()) {
      for (const parent of row.commit.parents) {
        const adjacent = children.get(parent);
        if (!adjacent) children.set(parent, [row]);
        else if (adjacent.at(-1) !== row) adjacent.push(row);
      }
    }
    return children;
  });

  protected readonly visibleGraphRows = computed(() => {
    const author = this.authorFilter();
    const rows = this.graphRows();
    return author ? rows.filter(({ commit }) => commit.authorEmail === author) : rows;
  });

  private visibleGraphRowLookupSource: readonly GraphRow[] | null = null;
  private visibleGraphRowLookup = { byOid: new Map<string, GraphRow>(), indexByOid: new Map<string, number>() };
  private readonly visibleGraphRowLookups = computed(() => {
    const rows = this.visibleGraphRows();
    const start = appendedFrom(this.visibleGraphRowLookupSource, rows);
    const lookup = start ? this.visibleGraphRowLookup : { byOid: new Map<string, GraphRow>(), indexByOid: new Map<string, number>() };
    for (let index = start; index < rows.length; index += 1) {
      lookup.byOid.set(rows[index].commit.oid, rows[index]);
      lookup.indexByOid.set(rows[index].commit.oid, index);
    }
    this.visibleGraphRowLookup = lookup;
    this.visibleGraphRowLookupSource = rows;
    return lookup;
  }, { equal: () => false });

  private readonly visibleGraphRowByOid = computed(() => this.visibleGraphRowLookups().byOid, { equal: () => false });

  private readonly visibleGraphRowIndexByOid = computed(() => this.visibleGraphRowLookups().indexByOid, { equal: () => false });

  protected readonly graphWorktreeHeight = computed(() => this.worktreeWipRows().length * WORKTREE_ROW_HEIGHT);
  protected readonly graphHistoryHeight = computed(() => this.visibleGraphRows().length * COMMIT_ROW_HEIGHT);

  // Keep exact pixels for navigation, but only slice history when the first
  // visible commit changes. WIP rows have a different height from commits.
  private readonly graphHistoryFirstRow = computed(() =>
    Math.floor(Math.max(0, this.graphScrollTop() - this.graphWorktreeHeight()) / COMMIT_ROW_HEIGHT));

  protected readonly virtualGraphWindow = computed(() => calculateVirtualWindow(
    this.visibleGraphRows(),
    this.graphHistoryFirstRow() * COMMIT_ROW_HEIGHT,
    this.graphViewportHeight(),
    COMMIT_ROW_HEIGHT,
    0,
    // Wheel navigation commits destination rows before moving the list.
    // Keep half a viewport of spare rows on each side, with a 12-row
    // floor for native scrolling, rather than mounting two spare screens.
    Math.max(GRAPH_OVERSCAN_ROWS, Math.ceil(this.graphViewportHeight() / (2 * COMMIT_ROW_HEIGHT))),
  ), { equal: sameVirtualWindow });

  /**
   * Rows are recycled by slot (absolute index modulo the window capacity): while scrolling, only the
   * rows leaving the window are rebound to the rows entering it, so no row views are created or
   * destroyed and rows that stay visible are not repainted. The capacity only grows so slots stay
   * unique for every row in the window.
   */
  private graphRowSlotCapacityPeak = 1;
  private readonly graphRowSlotCapacity = computed(() => {
    this.graphRowSlotCapacityPeak = Math.max(this.graphRowSlotCapacityPeak, this.virtualGraphWindow().capacity);
    return this.graphRowSlotCapacityPeak;
  });

  /**
   * Rendered rows in slot order. Each slot keeps its DOM position for the life of the list and is
   * absolutely positioned at its row's offset, so scrolling only rebinds the rows that changed: no row
   * is ever moved in the DOM, which would force the engine to restyle and repaint it.
   */
  protected readonly graphRowSlots = computed(() => {
    const traceStart = beginStartupGraphPhase('slots');
    const window = this.virtualGraphWindow();
    const capacity = this.graphRowSlotCapacity();
    const slots: ({ row: GraphRow; top: number } | null)[] = new Array(capacity).fill(null);
    for (let offset = 0; offset < window.items.length; offset += 1) {
      const index = window.start + offset;
      slots[index % capacity] = { row: window.items[offset], top: index * COMMIT_ROW_HEIGHT };
    }
    if (window.items.length) finishStartupGraphPhase('slots', traceStart);
    return slots;
  });

  protected readonly mainMenuView = computed(() => ({
    repository: this.git.repository()!,
    git: this.git,
    appMenuOpen: this.appMenuOpen,
    fileContentDialog: this.fileContentDialog,
    hint: this.hint,
    primaryShortcutKey: this.primaryShortcutKey,
    alternateShortcutKey: this.alternateShortcutKey,
    undoShortcut: this.undoShortcut,
    redoShortcut: this.redoShortcut,
    windowsLauncherAvailable: this.windowsLauncherAvailable,
    ...bindViewActions(this, {
      openRepositoryManager: this.openRepositoryManager,
      chooseRepository: this.chooseRepository,
      reopenClosedRepository: this.reopenClosedRepository,
      toggleTerminal: this.toggleTerminal,
      openFileTools: this.openFileTools,
      openEditorDraftRecovery: this.openEditorDraftRecovery,
      openRecoveryHistory: this.openRecoveryHistory,
      openCommandPalette: this.openCommandPalette,
      openKeyboardShortcuts: this.openKeyboardShortcuts,
      openPreferences: this.openPreferences,
      openWindowsLauncher: this.openWindowsLauncher,
      openApplicationUpdates: this.openApplicationUpdates,
    }),
  }));

  protected readonly graphActionMenuView = computed(() => ({
    git: this.git,
    contextBranchCreatorReviews: this.contextBranchCreatorReviews,
    contextBranchError: this.contextBranchError,
    contextBranchName: this.contextBranchName,
    contextRenameName: this.contextRenameName,
    remoteUpstreamBranches: this.remoteUpstreamBranches,
    ...bindViewActions(this, {
      contextBranchAvailable: this.contextBranchAvailable,
      canEditContextCommitMessage: this.canEditContextCommitMessage,
      prepareContextCommitFixup: this.prepareContextCommitFixup,
      canStartBisectAt: this.canStartBisectAt,
      checkoutContextTarget: this.checkoutContextTarget,
      pushContextBranch: this.pushContextBranch,
      advanceContextBranch: this.advanceContextBranch,
      closeContextBranchCreator: this.closeContextBranchCreator,
      compareContextCommitWithWorkingTree: this.compareContextCommitWithWorkingTree,
      compareContextReferenceWithWorkingTree: this.compareContextReferenceWithWorkingTree,
      changeContextBranchName: this.changeContextBranchName,
      contextBranchUpstream: this.contextBranchUpstream,
      copyContextReference: this.copyContextReference,
      copyContextValue: this.copyContextValue,
      createContextBranch: this.createContextBranch,
      editContextCommitMessage: this.editContextCommitMessage,
      handleContextBranchCreatorKeydown: this.handleContextBranchCreatorKeydown,
      toggleContextBranchFilter: this.toggleContextBranchFilter,
      contextBranchFilterRef: this.contextBranchFilterRef,
      integrateContextBranch: this.integrateContextBranch,
      isBranchHidden: this.isBranchHidden,
      isBranchPinned: this.isBranchPinned,
      isBranchSoloed: this.isBranchSoloed,
      openContextBranchCreator: this.openContextBranchCreator,
      openContextIntegration: this.openContextIntegration,
      fixedFetchTarget: this.fixedFetchTarget,
      openContextFetchBranch: this.openContextFetchBranch,
      contextShallowBoundary: this.contextShallowBoundary,
      reviewContextHistoryDepth: this.reviewContextHistoryDepth,
      compareFromContextCommit: this.compareFromContextCommit,
      openContextTagCreator: this.openContextTagCreator,
      openContextWorktreeDialog: this.openContextWorktreeDialog,
      openInteractiveRebaseFromContext: this.openInteractiveRebaseFromContext,
      openMergeRebase: this.openMergeRebase,
      openRootRebase: this.openRootRebase,
      openSelectedRebase: this.openSelectedRebase,
      openStashOptions: this.openStashOptions,
      previewContextMerge: this.previewContextMerge,
      renameContextBranch: this.renameContextBranch,
      setContextBranchRenameName: this.setContextBranchRenameName,
      requestBisectFromContext: this.requestBisectFromContext,
      requestContextBranchDelete: this.requestContextBranchDelete,
      requestContextRebase: this.requestContextRebase,
      requestBranchUpstream: this.requestBranchUpstream,
      requestHistoryAction: this.requestHistoryAction,
      requestReferenceAction: this.requestReferenceAction,
      requestStoredReferenceDelete: this.requestStoredReferenceDelete,
      saveContextCommitSourceZip: this.saveContextCommitSourceZip,
      shareRepositoryContext: this.shareRepositoryContext,
      shortOid: this.shortOid,
      toggleContextBranchPin: this.toggleContextBranchPin,
      unsetContextBranchUpstream: this.unsetContextBranchUpstream,
      verifyContextTag: this.verifyContextTag,
    }),
  }));

  // Stable callbacks keep row inputs unchanged during scrolling. Signals read through these
  // callbacks still notify each row when selection, columns, references, or preferences change.
  protected readonly graphRowView = computed(() => ({
    git: this.git,
    primaryShortcutKey: this.primaryShortcutKey,
    isCommitSelected: (oid: string) => {
      const selection = this.selectedCommits();
      return selection.length <= 2 ? selection.includes(oid) : this.selectedCommitOids().has(oid);
    },
    stashMessage: this.stashMessage,
    ...bindViewActions(this, {
      checkoutBranch: this.checkoutBranch,
      activeCommitSearchOid: this.activeCommitSearchOid,
      allowBranchDrop: this.allowBranchDrop,
      authorMarkerStyle: this.authorMarkerStyle,
      beginColumnResize: this.beginColumnResize,
      authorColor: this.authorColor,
      handleGraphRowResizerClick: this.handleGraphRowResizerClick,
      branchDropTarget: this.branchDropTarget,
      branchForDecoration: this.branchForDecoration,
      localBranchCheckoutHint: this.localBranchCheckoutHint,
      branchForReferenceGroup: this.branchForReferenceGroup,
      checkoutPrimaryReference: this.checkoutPrimaryReference,
      checkoutReferenceGroup: this.checkoutReferenceGroup,
      referenceCheckoutHint: this.referenceCheckoutHint,
      referenceGroupNeedsRemoteChoice: this.referenceGroupNeedsRemoteChoice,
      referenceStackTooltip: this.referenceStackTooltip,
      branchTrackingLabel: this.branchTrackingLabel,
      changesOpen: this.changesOpen,
      checkoutGhostBranch: this.checkoutGhostBranch,
      checkoutRemoteBranch: this.checkoutRemoteBranch,
      closeTagPreview: this.closeTagPreview,
      collapseReferenceStack: this.collapseReferenceStack,
      collapsedReferenceStackOid: this.collapsedReferenceStackOid,
      commitFilter: this.commitFilter,
      commitRowGridColumns: this.commitRowGridColumns,
      commitRowWidth: this.commitRowWidth,
      commitSearchMatchOids: this.commitSearchMatchOids,
      compactAuthorColumn: this.compactAuthorColumn,
      compactReferenceSummary: this.compactReferenceSummary,
      contextMenu: this.contextMenu,
      currentBranch: this.currentBranch,
      decorationKind: this.decorationKind,
      decorationLabel: this.decorationLabel,
      draggedBranch: this.draggedBranch,
      draggedCommit: this.draggedCommit,
      dropBranch: this.dropBranch,
      expandedReferenceStackOid: this.expandedReferenceStackOid,
      finishBranchDrag: this.finishBranchDrag,
      fitGraphColumnToBranches: this.fitGraphColumnToBranches,
      ghostBranchFor: this.ghostBranchFor,
      graphColumnPosition: this.graphColumnPosition,
      graphColumnWidth: this.graphColumnWidth,
      graphCommitDates: this.graphCommitDates,
      graphSegmentPath: this.graphSegmentPath,
      handleCommitRowKeydown: this.handleCommitRowKeydown,
      handleWorktreeGraphRowKeydown: this.handleWorktreeGraphRowKeydown,
      handleWipRowResizerClick: this.handleWipRowResizerClick,
      handleReferenceActionKeydown: this.handleReferenceActionKeydown,
      handleReferenceStackMenuKeydown: this.handleReferenceStackMenuKeydown,
      handleReferenceStackTriggerKeydown: this.handleReferenceStackTriggerKeydown,
      highlightReference: this.highlightReference,
      initials: this.initials,
      isBranchPinned: this.isBranchPinned,
      isCommitDimmed: this.isCommitDimmed,
      isCommitHighlighted: this.isCommitHighlighted,
      jumpToReference: this.jumpToReference,
      openBranchMenu: this.openBranchMenu,
      openCheckpointMenu: this.openCheckpointMenu,
      openOriginalReferenceMenu: this.openOriginalReferenceMenu,
      openPrimaryReferenceMenu: this.openPrimaryReferenceMenu,
      openCommitMenu: this.openCommitMenu,
      openReferenceStack: this.openReferenceStack,
      openReferenceStackFromTrigger: this.openReferenceStackFromTrigger,
      openRemoteMenu: this.openRemoteMenu,
      openTagMenu: this.openTagMenu,
      openWorktree: this.openWorktree,
      previewCommit: this.previewCommit,
      referenceGroupHeading: this.referenceGroupHeading,
      referenceGroups: this.referenceGroups,
      releaseReferenceStack: this.releaseReferenceStack,
      remoteIconForDecoration: this.remoteIconForDecoration,
      scheduleReferenceStackClose: this.scheduleReferenceStackClose,
      scheduleTagPreview: this.scheduleTagPreview,
      selectCommitWithModifiers: this.selectCommitWithModifiers,
      selectedCommit: this.selectedCommit,
      selectedCommits: this.selectedCommits,
      selectedWorktreePath: this.selectedWorktreePath,
      selectWorktreeGraphRow: this.selectWorktreeGraphRow,
      shortOid: this.shortOid,
      handleInlineStashKeydown: this.handleInlineStashKeydown,
      updateStashMessage: this.updateStashMessage,
      showAuthorColumn: this.showAuthorColumn,
      showBranchColumn: this.showBranchColumn,
      showDateColumn: this.showDateColumn,
      showGraphColumn: this.showGraphColumn,
      showMessageColumn: this.showMessageColumn,
      showShaColumn: this.showShaColumn,
      startBranchDrag: this.startBranchDrag,
      startCommitDrag: this.startCommitDrag,
      stashForOid: this.stashForOid,
      tagPreview: this.tagPreview,
      trailingGraphColumn: this.trailingGraphColumn,
      upwardReferenceStackOid: this.upwardReferenceStackOid,
      visibleDecorations: this.visibleDecorations,
    }),
  }));

  private focusedGraphRowOid: string | null = null;

  protected rememberFocusedGraphRow(event: FocusEvent): void {
    const row = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-graph-row]');
    this.focusedGraphRowOid = row?.dataset['commitOid'] ?? null;
  }

  /** A recycled row must not carry keyboard focus over to the commit it now shows. */
  private readonly recycledGraphFocusGuard = afterRenderEffect(() => {
    this.virtualGraphWindow();
    const active = document.activeElement as HTMLElement | null;
    const row = active?.closest<HTMLElement>('[data-graph-row]');
    if (row && this.focusedGraphRowOid && row.dataset['commitOid'] !== this.focusedGraphRowOid) {
      active!.blur();
      this.focusedGraphRowOid = null;
    }
  });

  private readonly lfsLoaderFocus = afterRenderEffect(() => {
    this.lfsLoaderClose()?.nativeElement.focus();
  });
  private readonly referenceLoaderFocus = afterRenderEffect(() => {
    this.documentationLoaderClose()?.nativeElement.focus();
    this.worktreeReviewLoaderClose()?.nativeElement.focus();
    this.actionLoaderClose()?.nativeElement.focus();
    this.historyLoaderClose()?.nativeElement.focus();
    this.rebaseLoaderClose()?.nativeElement.focus();
    this.historyReviewLoaderClose()?.nativeElement.focus();
  });
  private readonly deferredHistoryFocus = afterRenderEffect(() => {
    const panel = this.repositoryHistorySearch();
    const request = this.historySearchRequested();
    if (!request) return;
    if (request.scope !== this.git.activeRepositoryReadScope()) {
      this.historySearchRequested.set(null);
    } else if (panel) untracked(() => {
      this.historySearchRequested.set(null);
      panel.open(request);
    });
  });

  private readonly loadedCommitSearch = createLoadedCommitSearch<GraphRow>();
  protected readonly commitSearchMatches = computed(() => {
    const query = this.commitFilter().trim().toLocaleLowerCase();
    return this.loadedCommitSearch(query ? this.visibleGraphRows() : [], query);
  });

  protected readonly commitSearchMatchOids = computed(() =>
    new Set(this.commitSearchMatches().map(({ commit }) => commit.oid)),
  );

  protected readonly commitSearchPosition = computed(() => {
    const count = this.commitSearchMatches().length;
    return count ? Math.min(this.commitSearchIndex(), count - 1) + 1 : 0;
  });

  protected readonly activeCommitSearchOid = computed(() => {
    const matches = this.commitSearchMatches();
    if (!matches.length) return null;
    return matches[Math.min(this.commitSearchIndex(), matches.length - 1)].commit.oid;
  });

  protected readonly graphScrollMarkers = computed<GraphScrollMarker[]>(() => {
    if (!this.showGraphScrollMarkers()) return [];
    const worktrees = this.worktreeWipRows();
    const rows = this.visibleGraphRows();
    const rowIndexByOid = this.visibleGraphRowIndexByOid();
    const rowByOid = this.visibleGraphRowByOid();
    const totalHeight = worktrees.length * WORKTREE_ROW_HEIGHT + rows.length * COMMIT_ROW_HEIGHT;
    if (!totalHeight) return [];
    const markers: GraphScrollMarker[] = worktrees.map((row, index) => ({
      id: `working:${row.worktree.path}`,
      kind: 'working',
      position: graphScrollMarkerPosition(index * WORKTREE_ROW_HEIGHT, WORKTREE_ROW_HEIGHT, totalHeight),
      label: `Working changes · ${row.worktree.branch ?? this.git.pathLabel(row.worktree.path)}`,
      worktreePath: row.worktree.path,
    }));
    const appendCommitMarker = (
      oid: string,
      label: string,
      kind: Exclude<GraphScrollMarkerKind, 'working'>,
    ) => {
      const index = rowIndexByOid.get(oid);
      if (index === undefined) return;
      markers.push({
        id: `${kind}:${oid}`,
        kind,
        position: graphScrollMarkerPosition(
          worktrees.length * WORKTREE_ROW_HEIGHT + index * COMMIT_ROW_HEIGHT,
          COMMIT_ROW_HEIGHT,
          totalHeight,
        ),
        label,
        oid,
      });
    };
    const headOid = this.currentBranch()?.oid ?? this.git.repository()?.headOid;
    if (headOid) appendCommitMarker(headOid, 'HEAD · current branch tip', 'head');
    // Sample the OIDs or rows first: formatting captions for every match or
    // selected commit scales with history size even when only 80 are visible.
    for (const oid of sampleGraphMarkers(this.selectedCommits(), 80)) {
      appendCommitMarker(oid, `Selected · ${rowByOid.get(oid)?.commit.subject ?? this.shortOid(oid)}`, 'selected');
    }
    for (const { commit } of sampleGraphMarkers(this.commitSearchMatches(), 80)) {
      appendCommitMarker(commit.oid, `Search · ${commit.subject}`, 'search');
    }
    return markers.sort((left, right) => left.position - right.position || left.kind.localeCompare(right.kind));
  });

  protected readonly graphAuthors = computed(() => {
    const authors = new Map<string, { name: string; email: string; commits: number }>();
    for (const row of this.graphRows()) {
      const existing = authors.get(row.commit.authorEmail);
      if (existing) existing.commits += 1;
      else authors.set(row.commit.authorEmail, {
        name: row.commit.authorName,
        email: row.commit.authorEmail,
        commits: 1,
      });
    }
    return [...authors.values()].sort((left, right) => right.commits - left.commits || left.name.localeCompare(right.name));
  });

  protected readonly authorFilterMatches = computed(() => {
    const query = this.authorFilterQuery();
    return this.graphAuthors().filter((author) => matchesCommandQuery(query, author.name, author.email));
  });

  protected readonly filteredGraphAuthors = computed(() => this.authorFilterMatches().slice(0, 80));

  protected readonly remoteUpstreamBranches = computed(() => (this.git.repository()?.branches ?? [])
    .filter((branch) => branch.remote && !branch.name.endsWith('/HEAD'))
    .sort((left, right) => left.name.localeCompare(right.name)));

  protected readonly filteredRecoveryEntries = computed(() => {
    const entries = this.git.reflog()?.entries ?? [];
    const query = this.recoveryQuery();
    if (!query.trim()) return entries;
    return entries.filter((entry) => matchesCommandQuery(
      query,
      entry.selector,
      entry.subject,
      entry.authorName,
      entry.authorEmail,
      entry.oid,
    ));
  });

  protected readonly activityAttentionCount = computed(() => {
    const repositoryId = this.git.activeRepositoryId();
    return this.git.activityLogs().filter((entry) =>
      entry.status === 'error' && (entry.repositoryId === null || entry.repositoryId === repositoryId),
    ).length;
  });

  protected readonly stagedEntries = computed(() =>
    (this.git.repository()?.status.entries ?? []).filter(
      (entry) => !entry.conflicted && entry.indexStatus !== ' ' && entry.indexStatus !== '?',
    ),
  );

  protected readonly unstagedEntries = computed(() =>
    (this.git.repository()?.status.entries ?? []).filter(
      (entry) => !entry.conflicted && (entry.worktreeStatus !== ' ' || entry.indexStatus === '?'),
    ),
  );

  protected readonly conflictedEntries = computed(() =>
    (this.git.repository()?.status.entries ?? []).filter((entry) => entry.conflicted && this.matchesFileFilter(entry.path)),
  );

  private readonly filterUnstagedPaths = createWorkingTreePathQuery(false);
  protected readonly filteredUnstagedEntries = computed(() =>
    this.filterUnstagedPaths(this.unstagedEntries(), this.fileFilterQuery()),
  );

  protected readonly selectedEligibleDiscardPaths = computed(() => {
    const selected = this.selectedDiscardPaths();
    if (!selected.length) return selected;
    const eligible = new Set(this.unstagedEntries().map(entry => entry.path));
    return selected.filter(path => eligible.has(path));
  });

  protected readonly filteredOutDiscardCount = computed(() => {
    if (!this.fileFilterQuery()) return 0;
    const visible = new Set(this.filteredUnstagedEntries().map(entry => entry.path));
    return this.selectedEligibleDiscardPaths().filter(path => !visible.has(path)).length;
  });

  private readonly filterStagedPaths = createWorkingTreePathQuery(true);
  protected readonly filteredStagedEntries = computed(() =>
    this.filterStagedPaths(this.stagedEntries(), this.fileFilterQuery()),
  );

  private readonly unstagedEntriesInPathOrder = computed(() =>
    sortWorkingTreeEntries(this.unstagedEntries(), this.workingTreeSortAscending()),
  );
  private readonly filterUnstagedInPathOrder = createWorkingTreePathQuery(false);
  protected readonly sortedUnstagedEntries = computed(() =>
    this.filterUnstagedInPathOrder(this.unstagedEntriesInPathOrder(), this.fileFilterQuery()),
  );

  private readonly stagedEntriesInPathOrder = computed(() =>
    sortWorkingTreeEntries(this.stagedEntries(), this.workingTreeSortAscending()),
  );
  private readonly filterStagedInPathOrder = createWorkingTreePathQuery(true);
  protected readonly sortedStagedEntries = computed(() =>
    this.filterStagedInPathOrder(this.stagedEntriesInPathOrder(), this.fileFilterQuery()),
  );

  private readonly unstagedFileTree = computed(() => prepareWorkingTree(
    this.filteredUnstagedEntries(), this.workingTreeSortAscending(),
  ));
  protected readonly unstagedTreeRows = computed(() =>
    this.unstagedFileTree()(new Set(this.collapsedWorkingTreeDirectories())),
  );

  private readonly stagedFileTree = computed(() => prepareWorkingTree(
    this.filteredStagedEntries(), this.workingTreeSortAscending(),
  ));
  protected readonly stagedTreeRows = computed(() =>
    this.stagedFileTree()(new Set(this.collapsedWorkingTreeDirectories())),
  );

  protected readonly workingTreeFileWindows = {
    unstaged: this.workingTreeWindow('unstaged', this.sortedUnstagedEntries, this.unstagedTreeRows),
    staged: this.workingTreeWindow('staged', this.sortedStagedEntries, this.stagedTreeRows),
  };

  private workingTreeWindow(
    section: WorkingTreeFileListSection,
    entries: () => WorkingTreeEntry[],
    tree: () => WorkingTreeDisplayRow[],
  ) {
    const windowFor = <T>(rows: () => T[]) => computed(() => {
      untracked(() => this.git.markStartupWorkingTreeWindow('file-window-start'));
      const expanded = this.expandedWorkingTreeViewport();
      const window = calculateVirtualWindow(
        rows(), this.workingTreeFilesScrollTop[section](),
        (expanded?.section === section && expanded.height) || this.workingTreeFileListHeight(section),
        WORKING_TREE_FILE_ROW_HEIGHT, 0, WORKING_TREE_FILE_OVERSCAN_ROWS,
      );
      untracked(() => {
        this.git.markStartupWorkingTreeWindow('file-window-ready');
        if (window.items.length) this.observeStartupFileRow(section);
      });
      return window;
    }, { equal: sameVirtualWindow });
    const pathWindow = windowFor(entries);
    const treeWindow = windowFor(tree);
    return computed<VirtualWindow<WorkingTreeDisplayRow>>(() => {
      if (this.workingTreeViewMode() === 'tree') return treeWindow();
      const window = pathWindow();
      // Keep sorting and windowing on native entries; adapt only the visible rows.
      return { ...window, items: window.items.map(entry => ({
        kind: 'file', key: `file:${entry.path}`, label: '', path: entry.path, depth: 0, entry,
      })) };
    });
  }

  private observeStartupFileRow(section: WorkingTreeFileListSection): void {
    const mark = this.git.startupFileRowProbe();
    if (!mark) return;
    afterNextRender({
      read: () => {
        const list = (section === 'unstaged' ? this.unstagedFilesList : this.stagedFilesList)()?.nativeElement;
        const row = list?.querySelector('.file-row');
        if (!row || this.git.repository()?.status.filesUnscanned) return;
        mark('file-row-after-render');
        requestAnimationFrame(() => {
          if (row.isConnected) mark('file-row-next-frame');
        });
      },
    }, { injector: this.injector });
  }

  protected readonly visibleWorkingTreeFileCount = computed(() => this.conflictedEntries().length + (
    this.workingTreeViewMode() === 'tree'
      ? this.filteredUnstagedEntries().length + this.filteredStagedEntries().length
      : this.sortedUnstagedEntries().length + this.sortedStagedEntries().length
  ));

  private revisionFileViews(files: () => CommitFile[]) {
    const search = () => createIncrementalQuery<CommitFile>((file, query) =>
      filePathMatches(query, file.path, file.previousPath));
    const pathSearch = search();
    const treeSearch = search();
    const pathOrder = computed(() => sortCommitFiles(files(), this.workingTreeSortAscending()));
    const tree = computed(() => prepareCommitFileTree(
      treeSearch(files(), this.fileFilterQuery()), this.workingTreeSortAscending(),
    ));
    return {
      path: computed(() => pathSearch(pathOrder(), this.fileFilterQuery())),
      tree: computed(() => tree()(new Set(this.collapsedCommitDirectories()))),
    };
  }

  private readonly commitFileViews = this.revisionFileViews(() => this.git.commitDetails()?.files ?? []);
  protected readonly sortedCommitFiles = this.commitFileViews.path;
  protected readonly commitFileTreeRows = this.commitFileViews.tree;

  protected readonly displayedCommitFiles = computed(() => this.workingTreeViewMode() === 'path'
    ? this.sortedCommitFiles()
    : this.commitFileTreeRows().flatMap((row) => row.file ? [row.file] : []));

  private readonly comparisonFileViews = this.revisionFileViews(() => this.git.commitComparison()?.files ?? []);
  protected readonly sortedComparisonFiles = this.comparisonFileViews.path;
  protected readonly comparisonFileTreeRows = this.comparisonFileViews.tree;

  protected readonly displayedComparisonFiles = computed(() => this.workingTreeViewMode() === 'path'
    ? this.sortedComparisonFiles()
    : this.comparisonFileTreeRows().flatMap((row) => row.file ? [row.file] : []));
  protected readonly activeDiffFileTargets = computed<DiffFileNavigationTarget[]>(() => {
    if (this.changesOpen()) {
      return [
        ...this.sortedUnstagedEntries().map((entry) => ({
          source: 'working' as const, path: entry.path, staged: false, status: entry.worktreeStatus,
        })),
        ...this.sortedStagedEntries().map((entry) => ({
          source: 'working' as const, path: entry.path, staged: true, status: entry.indexStatus,
        })),
      ];
    }
    const source = this.git.commitComparison() ? 'comparison' as const : 'commit' as const;
    const files = source === 'comparison' ? this.displayedComparisonFiles() : this.displayedCommitFiles();
    return files.map((file) => ({ source, file }));
  });
  protected readonly activeDiffFileIndex = computed(() => {
    const diff = this.activeDiff();
    if (!diff) return -1;
    const workingTreeDiff = this.activeWorkingTreeDiff();
    return this.activeDiffFileTargets().findIndex((target) => target.source === 'working'
      ? !!workingTreeDiff && target.path === workingTreeDiff.path && target.staged === workingTreeDiff.staged
      : target.source === (this.git.commitComparison() ? 'comparison' : 'commit') && target.file.path === diff.path);
  });
  protected readonly activeDiffFileStatus = computed(() => {
    const target = this.activeDiffFileTargets()[this.activeDiffFileIndex()];
    return target ? this.diffFileTargetStatus(target) : '?';
  });
  protected readonly activeDiffFileChangeStats = computed(() => {
    const target = this.activeDiffFileTargets()[this.activeDiffFileIndex()];
    if (!target || target.source === 'working') return null;
    const { additions, deletions } = target.file;
    if (additions === null && deletions === null) return null;
    return { additions: additions ?? 0, deletions: deletions ?? 0 };
  });
  protected readonly revisionFileWindows = {
    commit: computed(() => this.virtualRevisionFileRows(this.sortedCommitFiles, this.commitFileTreeRows)),
    comparison: computed(() => this.virtualRevisionFileRows(this.sortedComparisonFiles, this.comparisonFileTreeRows)),
  };

  private virtualRevisionFileRows(
    sortedFiles: () => CommitFile[],
    treeRows: () => CommitFileDisplayRow[],
  ): VirtualWindow<CommitFileDisplayRow> {
    const windowFor = <T>(rows: T[]) => calculateVirtualWindow(
      rows, this.commitFilesFirstRow() * COMMIT_FILE_ROW_HEIGHT, this.commitFilesViewportHeight(),
      COMMIT_FILE_ROW_HEIGHT, 0, COMMIT_FILE_OVERSCAN_ROWS,
    );
    if (this.workingTreeViewMode() === 'tree') return windowFor(treeRows());
    const window = windowFor(sortedFiles());
    // Only adapt the visible path rows; retain the native file object and order.
    return { ...window, items: window.items.map(file => ({
      kind: 'file', key: `file:${file.path}`, label: '', path: file.path, depth: 0, file,
    })) };
  }

  // The root owns repository state and dispatch. The deferred palette only
  // sees a read-only facade for selecting and ranking its command options.
  protected readonly commandPaletteActionSources = {
    git: this.git,
    bisectVoteTarget: () => this.bisectVoteTarget(),
    primaryShortcutKey: this.primaryShortcutKey,
    alternateShortcutKey: this.alternateShortcutKey,
    hint: this.hint,
    fullscreenShortcut: this.fullscreenShortcut,
    activeDiff: () => this.activeDiff(),
    appTheme: () => this.appTheme(),
    autoZoom: () => this.autoZoom(),
    branchPickerDescription: this.branchPickerDescription.bind(this),
    branchPickerMatches: (query: string) => this.searchPaletteBranchIndex(this.branchPickerIndex(), query),
    changesOpen: () => this.changesOpen(),
    currentBranch: () => this.currentBranch(),
    fetchAllUnavailableReason: () => this.fetchAllUnavailableReason(),
    fileContentDialog: () => this.fileContentDialog(),
    remoteIcon: this.remoteIcon.bind(this),
    remoteLocationName: this.remoteLocationName.bind(this),
    repositoryOperation: () => this.repositoryOperation(),
    selectedCommit: () => this.selectedCommit(),
    selectedCommitData: () => this.selectedCommitData(),
    zoomPercent: () => this.zoomPercent(),
    shortLabel,
  } as const;

  protected readonly canExecuteInteractiveRebase = computed(() => {
    const state = this.interactiveRebase();
    const first = state?.steps.find((step) => step.action !== 'drop');
    return !!state?.steps.length
      && state.checkoutScope === this.git.activeRepositoryReadScope()
      && (!state.root || !!first)
      && first?.action !== 'squash' && first?.action !== 'fixup' && first?.action !== 'fixup-reword'
      && state.steps.every((step) => step.action !== 'reword' || !!step.message.trim());
  });

  protected readonly isRebaseRootStop = computed(() => {
    const repository = this.git.repository();
    return !!(repository && this.repositoryOperation().rebaseEditStopped)
      && repository.commits.find(commit => commit.oid === repository.headOid)?.parents.length === 0;
  });

  private loadGraphViewport(traceStartup: boolean): void {
    if (this.graphViewportLoadStarted) return;
    this.graphViewportLoadStarted = true;
    if (traceStartup) performance.mark('gk:startup:graph-module-start');
    void import('./graph-viewport.component').then(module => module.GraphViewportComponent).then(
      component => {
        if (traceStartup) performance.mark('gk:startup:graph-module-ready');
        this.graphViewportType.set(component);
      },
      () => {
        if (traceStartup) performance.mark('gk:startup:graph-module-failed');
        this.graphViewportLoadFailed.set(true);
      },
    );
  }

  async ngOnInit(): Promise<void> {
    document.addEventListener('pointerdown', this.dismissWorkspace, true);
    document.addEventListener('pointerdown', this.dismissOutsideActionMenus, true);
    document.addEventListener('click', this.dismissOutsideActionMenus, true);
    const initialization = this.git.initialize();
    if (this.git.restoringStartupRepository()) this.loadGraphViewport(true);
    await initialization;
    this.restoreCommitDraft();
    // Apply saved filters and columns before the first graph render. Waiting
    // for the change listener can paint defaults and then rebuild the rows.
    this.loadGraphPreferences();
    if (!this.git.browserPreview()) {
      try {
        this.repositoryChangeUnlisten = await events.repositoryChanged.listen(({ payload }) => {
          this.scheduleRepositoryRefresh(payload.repositoryId);
        });
      } catch {
        // Periodic status refresh and focus refresh remain available as fallbacks.
      }
    }
    if (!GIT_KHRONOS_BROWSER_PREVIEW_FIXTURES) {
      return;
    }
    // Repository-change effects clear old dialogs. Apply preview fixtures only
    // after that initial render so they cannot erase a newly opened fixture view.
    await new Promise<void>(resolve => afterNextRender(() => resolve(), { injector: this.injector }));
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('skip-hooks-preview')) {
      this.skipGitHooks.set(true);
    }
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('unpublished-branch')) {
      this.git.repositories.update((repositories) => repositories.map((repository) => {
        if (repository.id !== this.git.activeRepositoryId()) return repository;
        const branch = repository.branches.find((candidate) => candidate.name === 'feature/partial-staging');
        if (!branch) return repository;
        return {
          ...repository,
          headOid: branch.oid,
          status: { ...repository.status, branch: branch.name, ahead: 0, behind: 0 },
          branches: repository.branches.map((candidate) => ({
            ...candidate,
            current: candidate.fullName === branch.fullName,
          })),
        };
      }));
    }
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('no-remotes')) {
      this.git.repositories.update((repositories) => repositories.map((repository) => repository.id === this.git.activeRepositoryId()
        ? { ...repository, remotes: [], branches: repository.branches.filter((branch) => !branch.remote) }
        : repository));
    }
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('highlight-branch')) {
      this.hoveredReferenceOid.set(
        this.git.repository()?.branches.find((branch) => !branch.current && !branch.remote)?.oid ?? null,
      );
    }
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('commit-search')) {
      const query = new URLSearchParams(window.location.search).get('commit-search') || 'graph';
      this.updateCommitSearch(query);
    }
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('stash-message')) {
      this.stashMessage.set(new URLSearchParams(window.location.search).get('stash-message') || 'Park graph polish');
    }
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('ghost-branch')) {
      const repository = this.git.repository();
      const commit = repository?.commits.find((candidate) => candidate.subject === 'Persist graph column preferences');
      if (commit) {
        this.hiddenBranches.set(['refs/heads/release']);
        this.selectedCommit.set(commit.oid);
        this.changesOpen.set(false);
      }
    }
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('solo-branch')) {
      const branch = this.git.repository()?.branches.find((candidate) => !candidate.remote && !candidate.current);
      if (branch) {
        this.hiddenBranches.set([]);
        this.soloBranches.set([branch.fullName]);
      }
    }
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('smart-branches')) {
      this.smartBranchVisibility.set(true);
    }
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('branch-drop')) {
      const branches = this.git.repository()?.branches.filter((candidate) => !candidate.remote) ?? [];
      if (branches.length > 1) {
        const review = this.captureBranchPair(
          branches.find((branch) => !branch.current)?.name ?? branches[0].name,
          branches.find((branch) => branch.current)?.name ?? branches[1].name,
        );
        if (review) this.branchDropMenu.set({ review, preferred: { x: 255, y: 255 }, x: 255, y: 255 });
      }
    }
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('pin-branch')) {
      this.pinnedBranch.set(
        this.git.repository()?.branches.find((branch) => !branch.remote && !branch.current)?.name ?? null,
      );
    }
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('interactive-rebase')) {
      const repository = this.git.repository();
      const source = repository?.branches.find((branch) => !branch.remote && !branch.current);
      const target = repository?.branches.find((branch) => branch.current);
      const commits = repository?.commits.slice(-4, -1).reverse() ?? [];
      if (repository && source && target && commits.length) {
        const steps = commits.map((commit, index): RebaseStepView => ({
          oid: commit.oid,
          authorName: commit.authorName,
          authorEmail: commit.authorEmail,
          subject: commit.subject,
          message: commit.subject,
          action: index === 1 ? 'reword' : index === 2 ? 'squash' : 'pick',
        }));
        if (steps[1]) steps[1].message = 'Clarify graph column preferences\n\nKeep widths and order per repository.';
        this.interactiveRebase.set({
          repositoryId: repository.id,
          checkoutScope: this.git.activeRepositoryReadScope(),
          source: source.name,
          target: target.name,
          base: commits[0].parents[0] ?? '',
          tips: { sourceOid: source.oid, targetOid: target.oid },
          original: steps.map((step) => ({ ...step, action: 'pick' })),
          steps,
        });
        this.selectedRebaseOid.set(steps[1]?.oid ?? steps[0].oid);
      }
    }
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('merge-tool')) {
      const current = 'export function laneColor(index: number) {\n  return palette[index % palette.length];\n}\n';
      const incoming = 'export function laneColor(index: number) {\n  return graphColors.at(index % graphColors.length)!;\n}\n';
      this.git.conflictDetails.set({
        path: 'apps/desktop/src/app/graph-colors.ts',
        ancestor: 'export function laneColor(index: number) {\n  return colors[index];\n}\n',
        current,
        incoming,
        output: current,
        binary: false,
        truncated: false,
        editable: true,
        state: 'browser-conflict-preview',
        currentExists: true,
        incomingExists: true,
        submodule: false,
      });
      this.conflictOutput.set(current);
    }
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('keyboard-shortcuts')) {
      this.openKeyboardShortcuts(null);
    }
    if (typeof window !== 'undefined') {
      const parameters = new URLSearchParams(window.location.search);
      if (parameters.has('linked-wip')) {
        const worktree = this.git.repository()?.worktrees.find((candidate) => !candidate.current && candidate.changes);
        if (worktree) this.selectWorktreeGraphRow(worktree);
      }
      if (parameters.has('worktree-dialog')) this.openWorktreeDialog();
      if (parameters.has('branch-worktree')) {
        const branch = this.git.repository()?.branches.find((candidate) => !candidate.remote && !candidate.current);
        if (branch) {
          this.actionOverlays.open({ kind: 'context', value: {
            kind: 'branch',
            repositoryId: this.git.activeRepositoryId(),
            repositoryPath: this.git.repository()?.path,
            oid: branch.oid,
            oids: [branch.oid],
            label: branch.name,
            x: 250,
            y: 220,
          } }, this.contextMenuReturnFocus);
          this.openContextWorktreeDialog();
        }
      }
      if (parameters.has('worktree-menu')) {
        this.setSidebarActionMenu('worktree', this.git.repository()?.worktrees.find((worktree) => !worktree.current)?.path ?? null);
      }
      if (parameters.has('list-worktree-menu')) {
        this.setSidebarActionMenu('worktree', this.git.repository()?.worktrees.find((worktree) => !worktree.current)?.path ?? null);
      }
      if (parameters.has('submodules') || parameters.has('submodule-menu')) {
        this.referencePaneVisibility.update((panes) => ({ ...panes, submodules: true }));
        this.submodulesOpen.set(true);
      }
      if (parameters.has('submodule-menu')) {
        this.setSidebarActionMenu('submodule', this.git.repository()?.submodules[0]?.path ?? null);
      }
      if (parameters.has('add-submodule')) this.openSubmoduleDialog();
      if (parameters.has('pane-menu')) this.actionOverlays.open({ kind: 'referencePane', value: { x: 185, y: 255 } }, this.sidebarContextMenuReturnFocus);
      if (parameters.has('coauthors')) {
        this.selectWip();
        this.commitMessage.set('Pair on commit panel polish');
        this.coAuthors.set([{ name: 'Leo Martin', email: 'leo@example.test' }]);
        this.coAuthorPickerOpen.set(true);
      }
      if (parameters.has('commit-template')) {
        const activeId = this.git.activeRepositoryId();
        this.git.repositories.update((repositories) => repositories.map((repository) => repository.id === activeId
          ? { ...repository, commitTemplate: 'feat: concise summary\n\nExplain the motivation and user impact.\n' }
          : repository));
        this.resetCommitForm();
        this.applyCommitTemplate();
      }
      const section = parameters.get('maximize-reference');
      if (section === 'worktrees' || section === 'local' || section === 'remote' || section === 'tags' || section === 'stashes' || section === 'submodules') {
        this.maximizeReferenceSection(section);
      }
      if (parameters.has('compare-commits')) {
        const commits = this.git.repository()?.commits.slice(0, 3) ?? [];
        if (commits.length === 3) {
          this.selectedCommits.set(commits.map((commit) => commit.oid));
          this.commitSelectionAnchor.set(commits[0].oid);
          this.selectedCommit.set(commits[0].oid);
          this.changesOpen.set(false);
          this.git.commitComparison.set({
            baseOid: commits[2].oid,
            targetOid: commits[0].oid,
            workingTree: false,
            lineTotalsPartial: false,
            files: [
              { status: 'M', path: 'apps/desktop/src/app/app.component.ts', previousPath: null, additions: 19, deletions: 7 },
              { status: 'A', path: 'apps/desktop/src/app/compare-panel.scss', previousPath: null, additions: 34, deletions: 0 },
            ],
          });
          this.git.selectedComparisonFile.set('apps/desktop/src/app/app.component.ts');
          this.git.comparisonFileDiff.set({
            oid: commits[0].oid,
            path: 'apps/desktop/src/app/app.component.ts',
            patch: 'diff --git a/apps/desktop/src/app/app.component.ts b/apps/desktop/src/app/app.component.ts\n--- a/apps/desktop/src/app/app.component.ts\n+++ b/apps/desktop/src/app/app.component.ts\n@@ -1,3 +1,4 @@\n export class AppComponent {\n+  readonly selectedCommits = signal<string[]>([]);\n }\n@@ -20,3 +21,4 @@\n   protected selectCommit(oid: string): void {\n-    this.selectedCommit.set(oid);\n+    this.selectedCommits.set([oid]);\n+    this.selectedCommit.set(oid);\n   }\n@@ -42,3 +44,4 @@\n   protected clearSelection(): void {\n     this.selectedCommit.set(null);\n+    this.selectedCommits.set([]);\n   }',
            truncated: false,
          });
          if (parameters.has('multi-commit-menu')) {
            this.actionOverlays.open({ kind: 'context', value: {
              kind: 'commit',
              oid: commits[0].oid,
              oids: [...commits].reverse().map((commit) => commit.oid),
              label: commits[0].subject || shortLabel(commits[0].oid),
              x: Math.max(20, window.innerWidth - 650),
              y: 230,
            } }, this.contextMenuReturnFocus);
          }
        }
      }
      const diffMode = parameters.get('diff-viewer');
      if (diffMode === 'hunk' || diffMode === 'inline' || diffMode === 'split') {
        this.diffViewMode.set(diffMode);
        this.diffViewerOpen.set(!!this.activeDiff());
      }
      const fileInsight = parameters.get('file-insight');
      if (fileInsight === 'history') {
        this.diffInsightMode.set('history');
        this.git.fileHistory.set([
          { oid: 'f19b263a8af31408d5f665caf7a5508e108c0fd1', authorName: 'Maya Chen', authorEmail: 'maya@example.test', authoredAt: '2026-10-03T09:42:00Z', subject: 'Polish repository activity drawer' },
          { oid: '160acd10ef9e0c202cd3985aa41ee45d971bbb11', authorName: 'Leo Martin', authorEmail: 'leo@example.test', authoredAt: '2026-10-02T12:11:00Z', subject: 'Add hunk-level staging actions' },
          { oid: 'ca5fa80bf46c95b6c8d4296d47f3fd9e1e77d5c2', authorName: 'Alex Kim', authorEmail: 'alex@example.test', authoredAt: '2026-10-01T17:45:00Z', subject: 'Persist graph column preferences' },
        ]);
      } else if (fileInsight === 'blame') {
        this.diffInsightMode.set('blame');
        this.git.fileBlame.set([
          { path: null, lineNumber: 1, oid: '14adfbb0c1685f62cba66f031306e1e77d5c2', authorName: 'Maya Chen', authorEmail: 'maya@example.test', authoredAt: 1791016920, summary: 'Initialize Git Khronos desktop', text: 'export class AppComponent {' },
          { path: null, lineNumber: 2, oid: 'f19b263a8af31408d5f665caf7a5508e108c0fd1', authorName: 'Leo Martin', authorEmail: 'leo@example.test', authoredAt: 1791019200, summary: 'Support commit comparison', text: '  readonly selectedCommits = signal<string[]>([]);' },
          { path: null, lineNumber: 3, oid: '14adfbb0c1685f62cba66f031306e1e77d5c2', authorName: 'Maya Chen', authorEmail: 'maya@example.test', authoredAt: 1791016920, summary: 'Initialize Git Khronos desktop', text: '}' },
        ]);
      }
      if (parameters.has('commit-file-menu')) {
        const comparison = this.git.commitComparison();
        const file = comparison?.files[0];
        if (comparison && file) {
          const paths = comparison.files.map((candidate) => candidate.path);
          this.selectedPanelFiles.set(paths);
          this.panelFileSelectionSource.set('comparison');
          this.panelFileSelectionAnchor.set(file.path);
          const position = { x: Math.max(20, window.innerWidth - 620), y: 345 };
          this.actionOverlays.open({ kind: 'commitFile', value: {
            content: this.commitMediaSelection(file, comparison.targetOid, 'comparison'),
            repositoryId: this.git.activeRepositoryId(),
            ...position,
            preferredPosition: position,
            oid: comparison.targetOid,
            file,
            paths,
            source: 'comparison',
          } }, this.fileContextMenuReturnFocus);
        }
      }
    }
  }

  ngOnDestroy(): void {
    this.dismissFileConfirmation(false);
    this.stopDiffViewportTracking?.();
    document.removeEventListener('pointerdown', this.dismissWorkspace, true);
    document.removeEventListener('pointerdown', this.dismissOutsideActionMenus, true);
    document.removeEventListener('click', this.dismissOutsideActionMenus, true);
    this.finishResize();
    this.commitListResizeObserver?.disconnect();
    this.detachGraphInput();
    if (this.graphScrollFrame !== null) cancelAnimationFrame(this.graphScrollFrame);
    this.cancelAutoFetchTimer();
    this.cancelLiveStatusRefresh();
    if (this.trackedFileSearchTimer) clearTimeout(this.trackedFileSearchTimer);
    if (this.referenceHighlightTimer) clearTimeout(this.referenceHighlightTimer);
    if (this.referenceStackCloseTimer) clearTimeout(this.referenceStackCloseTimer);
    if (this.detailReferenceStackCloseTimer) clearTimeout(this.detailReferenceStackCloseTimer);
    if (this.tagPreviewTimer) clearTimeout(this.tagPreviewTimer);
    this.git.clearTrackedFileSearch();
    this.repositoryChangeUnlisten?.();
    this.git.stopIncomingRepositoryLinks();
  }

  @HostListener('document:visibilitychange')
  protected handleVisibilityChange(): void {
    if (document.hidden) {
      this.cancelAutoFetchTimer();
      this.cancelLiveStatusRefresh();
    } else {
      void this.runAutoFetchCycle(false);
      this.scheduleLiveStatusRefresh(250);
    }
  }

  @HostListener('window:online')
  protected handleOnline(): void {
    void this.runAutoFetchCycle(false);
  }

  @HostListener('window:focus')
  protected handleWindowFocus(): void {
    const repositoryId = this.git.activeRepositoryId();
    if (repositoryId) void this.git.refreshStatusInBackground(repositoryId);
    void this.runAutoFetchCycle(false);
  }

  protected handleDialogFallbackKey(event: KeyboardEvent, kind: DialogFallbackKind, owner: object | null): void {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      this.dismissDialogFallback(kind, owner);
    } else if (event.key === 'Tab') {
      event.preventDefault();
      (event.currentTarget as HTMLElement).querySelector('button')?.focus();
    } else if (event.key === 'Enter' && (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat || event.isComposing)) {
      event.preventDefault();
    }
  }

  protected dismissDialogFallback(kind: DialogFallbackKind, owner: object | null): void {
    switch (kind) {
      case 'bisectStart': {
        const review = this.pendingBisectStart();
        if (review && review === owner) this.dismissBisectStart(review);
        break;
      }
      case 'repositoryLink': if (owner && this.repositoryLinkDialog() === owner) this.closeRepositoryLink(); break;
      case 'fileTools': if (owner && this.fileToolsDialog() === owner) this.closeFileTools(); break;
      case 'fileContent': if (owner && this.fileContentDialog() === owner) this.closeFileContentDialog(); break;
      case 'editorDrafts': if (this.editorDraftRecoveryOpen()) this.closeEditorDraftRecovery(); break;
      case 'windowsLauncher': if (this.windowsLauncherOpen()) this.closeWindowsLauncher(); break;
      default: {
        const requestSignal = kind === 'integration' ? this.integrationRequest : kind === 'mergePreview' ? this.mergePreviewRequest
          : kind === 'workspaceCenter' ? this.workspaceCenterRequest : this.branchWorkflowRequest;
        const request = requestSignal();
        if (!request || request !== owner) return;
        requestSignal.set(null);
        setTimeout(() => {
          if (requestSignal() || document.activeElement !== document.body) return;
          const opener = request.returnFocus;
          if (opener?.isConnected && opener.getClientRects().length && !opener.closest('[inert]')) opener.focus();
          else if (kind === 'mergePreview') document.querySelector<HTMLButtonElement>('button[aria-label="Open left panel"]')?.focus();
          else this.workspaceToggle()?.nativeElement.focus();
        });
      }
    }
  }

  protected openMergePreview(returnFocus: HTMLElement | null = null, source?: string, target?: string): void {
    const repository = this.git.repository();
    if (!repository?.headOid || this.git.busy()) return;
    this.actionOverlays.close('context');
    this.mergePreviewRequest.set({ repositoryId: repository.id, source, target, returnFocus });
  }

  protected openIntegrationDialog(source?: string, returnFocus: HTMLElement | null = null, target?: string): void {
    const repository = this.git.repository();
    const receiving = target ?? repository?.status.branch;
    if (!repository || !receiving || this.git.busy()) return;
    this.actionOverlays.close('context');
    this.integrationRequest.set({ repositoryId: repository.id, repositoryPath: repository.path, target: receiving, source, returnFocus });
  }

  protected openContextIntegration(): void {
    const menu = this.contextMenu();
    if (!menu || menu.kind !== 'branch') return;
    const returnFocus = this.contextMenuReturnFocus;
    const current = this.git.repository()?.status.branch;
    this.dismissGraphActionMenu();
    this.openIntegrationDialog(menu.label === current ? undefined : menu.label, returnFocus);
  }

  protected openIntegrationFromToolbarMenu(): void {
    const returnFocus = this.toolbarMenuReturnFocus;
    this.closeToolbarMenus();
    this.openIntegrationDialog(undefined, returnFocus);
  }

  protected async handleIntegrationChoice(choice: IntegrationChoice): Promise<void> {
    const request = this.integrationRequest();
    if (!request || this.git.busy()) return;
    this.integrationRequest.set(null);
    const review = this.captureBranchPair(choice.source, choice.target);
    if (!review || review.repositoryId !== request.repositoryId || review.repositoryPath !== request.repositoryPath
      || (choice.comparedTips && (choice.comparedTips.sourceOid !== review.sourceOid || choice.comparedTips.targetOid !== review.targetOid))
      || (request.workflowRebase && (
        this.git.activeRepositoryReadScope() !== request.workflowRebase.scope || this.git.repository()?.status.branch !== request.target
        || choice.source !== request.source || choice.target !== request.target
        || !choice.comparedTips || !['rebase', 'ff-only'].includes(choice.strategy)
        || review.sourceOid !== request.workflowRebase.sourceOid || review.targetOid !== request.workflowRebase.targetOid))) {
      this.git.error.set('The repository or reviewed branches changed. Refresh and open the integration review again.');
      return;
    }
    if (choice.strategy === 'interactive') {
      await this.openInteractiveRebase(choice.target, choice.source);
      return;
    }
    await this.checkoutThenIntegrate(choice.target, choice.source, choice.strategy, review);
  }

  protected openIntegrationFromDrop(): void {
    const review = this.branchDropMenu()?.review;
    if (!review || this.git.busy() || !this.reviewedBranchPairMatches(review)) return;
    const returnFocus = this.branchDropMenuReturnFocus;
    this.dismissBranchDropMenu();
    this.openIntegrationDialog(review.source, returnFocus, review.target);
  }

  /** Switches to `checkout` when needed, then integrates `integrate` into it. */
  private async checkoutThenIntegrate(
    checkout: string, integrate: string, strategy: BranchDropStrategy, review: ReviewedBranchPair,
  ): Promise<void> {
    if (!this.reviewedBranchPairMatches(review)) return;
    const receiveIntoTarget = checkout === review.target;
    const nativeReview = {
      receivingBranch: checkout,
      receivingOid: receiveIntoTarget ? review.targetOid : review.sourceOid,
      sourceBranch: integrate,
      sourceOid: receiveIntoTarget ? review.sourceOid : review.targetOid,
    };
    const repositoryId = review.repositoryId;
    if (this.git.repository()?.status.branch !== checkout) {
      const result = await this.git.checkout(checkout, nativeReview);
      if (result?.status !== 'success'
        || this.git.activeRepositoryId() !== repositoryId
        || this.git.repository()?.status.branch !== checkout) return;
    }
    if (!this.reviewedBranchPairMatches(review)) {
      if (this.git.repository()?.path === review.repositoryPath && this.git.activeRepositoryId() === review.repositoryId) {
        this.git.error.set(`Checked out ${checkout}, but a branch changed. No integration was started. Review the branches and try again.`);
      }
      return;
    }
    await this.git.integrateBranch(integrate, strategy, nativeReview);
  }

  protected previewContextMerge(): void {
    const menu = this.contextMenu();
    const branch = this.git.repository()?.branches.find(branch => branch.name === menu?.label);
    if (branch) this.openMergePreview(this.contextMenuReturnFocus, branch.fullName, this.git.repository()?.branches.find(candidate => candidate.current)?.fullName ?? 'HEAD');
  }

  @HostListener('document:keydown', ['$event'])
  protected handleShortcut(event: KeyboardEvent): void {
    // AltGr can arrive as Ctrl+Alt, and even Enter or Escape can belong to an IME.
    if (event.isComposing || event.getModifierState('AltGraph')) return;
    if (isTabKey(event) && !event.defaultPrevented) {
      const menu = this.toolbarOptionsView();
      const opener = this.toolbarOverlays.activeOverlay()?.returnFocus;
      // A deferred menu can swap its focused item between keyboard events.
      // If the browser dropped focus, still resume Tab from the menu opener.
      if (menu && opener && (event.target === document.body || event.target === opener)) {
        this.exitToolbarOptionsByTab(document.getElementById(menu.id));
        return;
      }
    }
    const updates = this.applicationUpdatesRequest();
    if (updates) {
      if (event.key === 'Escape') { event.preventDefault(); this.closeApplicationUpdates(updates); }
      else if (isTabKey(event)) {
        event.preventDefault();
        // Focus may have fallen back to the document when the active button was disabled.
        const dialog = this.applicationUpdatesDialog();
        if (dialog) dialog.focusKeyboardEdge(event.shiftKey);
        else this.applicationUpdatesLoaderClose()?.nativeElement.focus();
      } else if (event.key === 'Enter' || event.key === ' ') event.preventDefault();
      return;
    }

    if (this.pendingTagTarget() || this.pendingBranchUpstream()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.closeReferenceEditor(this.pendingBranchUpstream() ? 'upstream' : 'tag');
      } else if (event.key === 'Tab') {
        event.preventDefault();
        this.referenceEditorLoaderClose()?.nativeElement.focus();
      }
      return;
    }
    // A key can arrive between the activation click and the deferred dialog's
    // first render. Keep its escape route available during that focus gap.
    if (this.checkoutWorktreeRequest()) {
      if (event.key === 'Escape' && !this.git.busy()) {
        event.preventDefault();
        this.closeCheckoutWorktree();
      } else if (event.key === 'Tab') {
        event.preventDefault();
        (this.checkoutWorktreeLoaderClose()?.nativeElement
          ?? document.querySelector<HTMLElement>('gk-checkout-worktree-dialog button:not(:disabled), gk-checkout-worktree-dialog [role=dialog]'))?.focus();
      }
      return;
    }
    if (event.key === 'Escape' && this.pendingStoredReferenceDelete()) {
      event.preventDefault();
      this.dismissStoredReferenceConfirmation(true);
      return;
    }
    if (this.savedDiscards()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.dismissSavedDiscards();
      } else if (event.key === 'Tab') {
        event.preventDefault();
        document.querySelector<HTMLButtonElement>('[data-saved-discards-close]')?.focus();
      }
      return;
    }
    if (this.fileToolsDialog() || this.fileContentDialog()) return;
    if (this.repositoryLinkDialog()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        const close = document.querySelector<HTMLButtonElement>('gk-repository-link-dialog [role=dialog] button[aria-label^="Close"]');
        if (close) close.click(); else this.closeRepositoryLink();
      }
      else if (event.key === 'Tab' && !(event.target instanceof Element && event.target.closest('gk-repository-link-dialog'))) {
        event.preventDefault();
        (document.querySelector<HTMLElement>('gk-repository-link-dialog [role=dialog] button:not(:disabled)') ?? document.querySelector<HTMLElement>('[data-dialog-fallback="repositoryLink"] button'))?.focus();
      }
      return;
    }
    if (this.documentation.request() || this.worktreeRegistrationRequest() || this.mergeRebaseReview()
      || this.pendingMergeRebaseReview() || this.mergePreviewRequest() || this.integrationRequest()
      || this.workspaceCenterRequest() || this.branchWorkflowRequest()) return;
    if (isTabKey(event) && !event.defaultPrevented && this.appMenuOpen()) {
      const opener = this.appMenuToggle()?.nativeElement;
      // The loading item may have been removed just before this key arrived.
      if (opener && (event.target === document.body || event.target === opener)) {
        this.exitAppMenuByTab(document.querySelector<HTMLElement>('.app-menu-popover'));
        return;
      }
    }
    // Disabling a focused item can move focus out of the menu. Its local
    // keydown handler may then never receive Tab, but dismissal must still work.
    if (isTabKey(event) && !event.defaultPrevented && this.workspaceMenuOpen()) {
      this.dismissWorkspaceMenuForTab();
      return;
    }
    if (event.key === 'Escape' && this.pendingFileAction()) {
      event.preventDefault();
      this.dismissFileConfirmation(true);
      return;
    }
    if (this.recoveryHistoryOpen() && !this.pendingFileAction()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.closeRecoveryHistory();
      } else if ((event.ctrlKey || event.metaKey) && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
      } else {
        const dialog = document.querySelector<HTMLElement>('.recovery-dialog, .recovery-history-fallback [role="dialog"]');
        if (!(event.target instanceof Node) || !dialog?.contains(event.target)) {
          if (['Tab', 'Enter', ' '].includes(event.key)) {
            event.preventDefault();
            (this.recoveryHistoryLoaderClose()?.nativeElement
              ?? dialog?.querySelector<HTMLElement>('input:not(:disabled), button:not(:disabled)'))?.focus();
          }
        } else if (event.key === 'Tab' && this.recoveryHistoryLoaderClose()) {
          event.preventDefault();
          this.recoveryHistoryLoaderClose()?.nativeElement.focus();
        }
      }
      return;
    }
    if (event.key === 'Escape' && this.diffFileMenuOpen()) {
      event.preventDefault();
      event.stopPropagation();
      this.closeDiffFileMenu(true);
      return;
    }
    if (event.key === 'Escape' && this.diffViewerOpen()) {
      event.preventDefault();
      this.closeDiffViewer();
      return;
    }
    const stashDelete = this.pendingStashDelete();
    if (stashDelete) {
      const dialog = this.stashDeleteDialog();
      if (event.key === 'Escape') {
        event.preventDefault();
        if (dialog) dialog.close(false);
        else this.closeStashDelete({ request: stashDelete, deleted: false });
      } else if (event.key === 'Tab' && !(event.target instanceof Element && event.target.closest('gk-stash-delete-dialog'))) {
        if (dialog) dialog.handleKey(event);
        else {
          event.preventDefault();
          this.stashDeleteLoaderClose()?.nativeElement.focus();
        }
      }
      return;
    }
    if (event.key === 'Escape' && this.stashRenameTarget()) {
      event.preventDefault();
      this.stashRenameTarget.set(null);
      return;
    }
    if (event.key === 'Escape' && this.git.conflictDetails()) {
      event.preventDefault();
      this.closeConflictTool();
      return;
    }
    if (event.key === 'Escape' && this.interactiveRebase()) {
      event.preventDefault();
      this.closeInteractiveRebase();
      return;
    }
    if (event.key === 'Escape' && this.branchDropMenu()) {
      event.preventDefault();
      this.dismissBranchDropMenu(true);
      return;
    }
    if (event.key === 'Escape' && this.pendingHistoryAction()) {
      event.preventDefault();
      this.dismissHistoryConfirmation(true);
      return;
    }
    if (event.key === 'Escape' && this.pendingBisectStart()) {
      event.preventDefault();
      this.dismissBisectStart(this.pendingBisectStart()!);
      return;
    }
    if (event.key === 'Escape' && this.pendingForcePush()) {
      event.preventDefault();
      this.closeForcePush();
      return;
    }
    if (event.key === 'Escape' && this.pendingWorkspaceDelete()) {
      event.preventDefault();
      this.closeWorkspaceDelete();
      return;
    }
    if (event.key === 'Escape' && this.pendingLfsPrune()) {
      event.preventDefault();
      this.closeLfsPrune();
      return;
    }
    if (event.key === 'Escape' && this.pendingSparseCheckoutAction()) {
      event.preventDefault();
      this.closeSparseCheckoutConfirmation();
      return;
    }
    if (event.key === 'Escape' && this.workspaceDialogMode()) {
      event.preventDefault();
      this.closeWorkspaceDialog();
      return;
    }
    if (this.repositoryDialog()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.closeRepositoryManager();
      } else if (event.key === 'Tab') {
        event.preventDefault();
        (this.repositoryManagerLoaderClose()?.nativeElement
          ?? this.repositoryManager()?.nativeElement.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus();
      } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
      }
      return;
    }
    if (event.key === 'Escape' && this.worktreeDialogOpen()) {
      event.preventDefault();
      this.closeWorktreeDialog();
      return;
    }
    if (event.key === 'Escape' && this.pendingWorktreeAction()) {
      event.preventDefault();
      this.closeWorktreeRemoval();
      return;
    }
    if (event.key === 'Escape' && this.worktreeMenuPath()) {
      event.preventDefault();
      this.dismissSidebarActionMenu(true);
      return;
    }
    if (event.key === 'Escape' && this.submoduleDialogOpen()) {
      event.preventDefault();
      this.closeSubmoduleDialog();
      return;
    }
    if (event.key === 'Escape' && this.remoteDialog()) {
      event.preventDefault();
      this.closeRemoteDialog();
      return;
    }
    if (event.key === 'Escape' && this.pendingRemoteRemoval()) {
      event.preventDefault();
      this.closeRemoteRemoval();
      return;
    }
    if (event.key === 'Escape' && this.submoduleMenuPath()) {
      event.preventDefault();
      this.dismissSidebarActionMenu(true);
      return;
    }
    if (event.key === 'Escape' && this.referencePaneMenu()) {
      event.preventDefault();
      this.dismissSidebarContextMenu(true);
      return;
    }
    if (event.key === 'Escape' && this.remoteGroupMenu()) {
      event.preventDefault();
      this.dismissSidebarContextMenu(true);
      return;
    }
    if (event.key === 'Escape' && this.coAuthorPickerOpen()) {
      event.preventDefault();
      this.coAuthorPickerOpen.set(false);
      return;
    }
    const commitEdit = this.commitEditReview();
    if (event.key === 'Escape' && commitEdit) {
      event.preventDefault();
      this.cancelReviewedCommitEdit(commitEdit);
      return;
    }
    if (event.key === 'Escape' && this.activityLogOpen()) {
      event.preventDefault();
      this.closeActivityLogs();
      return;
    }
    if (event.key === 'Escape' && this.pendingBranchAction()) {
      event.preventDefault();
      this.dismissBranchConfirmation(true);
      return;
    }
    if (event.key === 'Escape' && this.pendingBranchRename()) {
      event.preventDefault();
      this.closeBranchRename();
      return;
    }
    if (event.key === 'Escape' && this.pendingPublishBranch()) {
      event.preventDefault();
      this.closePublishBranch();
      return;
    }
    if (this.commandPaletteOpen()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.closeCommandPalette();
      } else if (event.key === 'Tab' && this.commandPaletteLoaderClose()) {
        event.preventDefault();
        this.commandPaletteLoaderClose()?.nativeElement.focus();
      }
      return;
    }
    if (this.keyboardShortcutsOpen()) {
      if (event.key === 'Escape' || matchesShortcut('reference', event)) {
        event.preventDefault();
        this.closeKeyboardShortcuts();
      }
      return;
    }
    if (event.key === 'Escape' && this.appMenuOpen()) {
      event.preventDefault();
      this.closeAppMenu(true);
      return;
    }
    if (event.key === 'Escape' && this.workspaceMenuOpen()) {
      event.preventDefault();
      this.closeWorkspaceMenu(true);
      return;
    }
    if (event.key === 'Escape' && (this.contextMenu() || this.stashContextMenu())) {
      event.preventDefault();
      this.dismissGraphActionMenu(true);
      return;
    }
    if (event.key === 'Escape' && this.fileContextMenu()) {
      event.preventDefault();
      this.dismissFileActionMenu(true);
      return;
    }
    if (event.key === 'Escape' && this.commitFileContextMenu()) {
      event.preventDefault();
      this.dismissFileActionMenu(true);
      return;
    }
    if (event.key === 'Escape' && this.repositoryTabMenu()) {
      event.preventDefault();
      this.dismissRepositoryTabMenu(true);
      return;
    }
    if (event.key === 'Escape' && (this.repositoryTabsOpen() || this.toolbarRemoteMenuOpen() || this.toolbarCheckoutMenuOpen())) {
      event.preventDefault();
      this.repositoryTabsOpen.set(false);
      this.toolbarRemoteMenuOpen.set(false);
      this.closeToolbarCheckoutMenu();
      return;
    }
    if (event.key === 'Escape' && this.preferencesOpen()) {
      event.preventDefault();
      this.closePreferences();
      return;
    }
    if (event.key === 'Escape' && this.identityPopover()) {
      event.preventDefault();
      this.identityPopover.set(null);
      return;
    }
    if (event.key === 'Escape' && this.authorFilterOpen()) {
      event.preventDefault();
      this.authorFilterOpen.set(false);
      return;
    }
    if (event.key === 'Escape' && this.graphSettingsOpen()) {
      event.preventDefault();
      event.stopPropagation();
      this.closeGraphSettings(true);
      return;
    }
    if (event.key === 'Escape' && this.toolbarOverlays.activeOverlay()) {
      event.preventDefault();
      this.closeToolbarMenus(true);
      return;
    }
    if (event.key === 'Escape' && this.workingTreeOptionsOpen()) {
      event.preventDefault();
      this.workingTreeOptionsOpen.set(false);
      return;
    }
    // Independent review requests own keyboard intent before their first render/focus.
    // Keep native text editing, plain Enter and the local Tab trap intact, but
    // never let a review dispatch ambient Git or navigation commands.
    const setupReview = this.worktreeLockRequest() || this.worktreeDialogOpen() || this.submoduleDialogOpen() || this.remoteDialog() || this.pendingRemoteRemoval();
    const confirmationReview = this.pendingForcePush() || this.pendingWorktreeAction() || this.pendingSparseCheckoutAction()
      || this.pendingPublishBranch() || this.pendingWorkspaceDelete() || this.pendingLfsPrune()
      || this.pendingFileAction() || this.pendingBranchAction() || this.pendingStoredReferenceDelete()
      || this.pendingBisectStart() || this.pendingHistoryAction();
    if (setupReview || confirmationReview) {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') event.preventDefault();
      return;
    }
    const command = event.ctrlKey || event.metaKey;
    const target = event.target as HTMLElement | null;
    const editing = !!target?.closest('input, textarea, select, [role="textbox"]') || !!target?.isContentEditable;
    const terminalEditing = !!target?.closest('gk-terminal-panel');
    const shortcut = shortcutForEvent(event, this.shortcutPlatform,
      editing || terminalEditing ? 'editing' : this.diffViewerOpen() ? 'diff' : this.changesOpen() ? 'changes' : 'workspace');
    const matches = (id: ShortcutId) => shortcut === id;
    if (matches('closePanel') && target?.closest('.detail-panel') && this.detailsVisible()) {
      event.preventDefault();
      this.setPanelVisibility('commit-panel', false);
      return;
    }
    if (matches('closePanel') && target?.closest('.sidebar') && this.sidebarVisible()) {
      event.preventDefault();
      if (this.responsiveSidebarMode) {
        this.closeResponsiveSidebar();
      } else {
        this.setPanelVisibility('left-panel', false);
      }
      return;
    }
    const inFileWorkspace = !!target?.closest('.diff-workspace, .diff-workspace-loading');
    const terminalShortcut = matches('toggleTerminal');
    if (matches('nextRegion') || matches('previousRegion')) {
      if (target?.closest('[aria-modal="true"], [role="menu"], [role="dialog"]')) return;
      event.preventDefault();
      this.focusWorkspaceRegion(event.shiftKey ? -1 : 1);
      return;
    }
    if (terminalEditing && !terminalShortcut) return;
    if (terminalShortcut && this.git.repository()) {
      event.preventDefault();
      this.toggleTerminal();
      return;
    }
    if (matches('fullscreen')) {
      event.preventDefault();
      void this.git.toggleFullscreen();
      return;
    }
    if (matches('openFolder') && this.git.repository()) {
      event.preventDefault();
      void this.git.openRepositoryInFileManager();
      return;
    }
    if (!editing && this.diffViewerOpen() && (matches('previousFile') || matches('nextFile'))) {
      event.preventDefault();
      if (this.diffWorkspace()) void this.navigateDiffFile(matches('previousFile') ? -1 : 1);
      return;
    }
    if (!editing && this.diffViewerOpen() && (matches('previousHunk') || matches('nextHunk'))) {
      event.preventDefault();
      if (this.diffWorkspace()) this.navigateDiffHunk(matches('previousHunk') ? -1 : 1);
      return;
    }
    if (!command) {
      if (event.altKey) return;
      if (!editing && this.interactiveRebase() && ['p', 's', 'r', 'e', 'f', 'd'].includes(event.key.toLocaleLowerCase())) {
        event.preventDefault();
        const action = ({ p: 'pick', s: 'squash', r: 'reword', e: 'edit', f: 'fixup', d: 'drop' } as const)[event.key.toLocaleLowerCase() as 'p' | 's' | 'r' | 'e' | 'f' | 'd'];
        this.setSelectedRebaseAction(action);
        return;
      }
      if (!editing && this.changesOpen() && (matches('stageFile') || matches('unstageFile'))) {
        if (this.git.busy()) {
          event.preventDefault();
          return;
        }
        const selection = this.git.selectedWorkingTreeFile();
        if (!selection) return;
        const [area, ...pathParts] = selection.split(':');
        const path = pathParts.join(':');
        if (matches('stageFile') && area === 'unstaged') {
          event.preventDefault();
          void this.git.stagePath(path);
        } else if (matches('unstageFile') && area === 'staged') {
          event.preventDefault();
          void this.git.unstagePath(path);
        }
      }
      if (!editing && !inFileWorkspace && !this.interactiveRebase()) {
        const older = matches('olderCommit');
        const parent = matches('branchParent');
        const child = matches('branchChild');
        if (older || parent || child || matches('newerCommit')) {
          event.preventDefault();
          const direction = older || parent ? 1 : -1;
          const row = target?.matches('.commit-row[data-commit-oid]') ? target : null;
          if (parent || child) this.selectRelativeCommitInBranch(direction);
          else this.selectRelativeCommit(direction, row?.dataset['commitOid']);
          const oid = this.selectedCommit();
          if (row && oid) this.focusGraphRowAfterNavigation(oid, row);
          return;
        }
        if (matches('connectedLeft') || matches('connectedRight')) {
          event.preventDefault();
          this.selectConnectedCommit(matches('connectedLeft') ? -1 : 1);
        }
      }
      return;
    }

    if (matches('reference')) {
      event.preventDefault();
      this.openKeyboardShortcuts();
      return;
    }
    if (matches('nextRepo') || matches('previousRepo')) {
      event.preventDefault();
      this.activateRelativeRepository(event.shiftKey ? -1 : 1);
      return;
    }
    if (matches('openRepo')) {
      event.preventDefault();
      void this.chooseRepository();
      return;
    }
    if (matches('filterRefs')) {
      event.preventDefault();
      this.setPanelVisibility('left-panel', true);
      queueMicrotask(() => this.branchSearch()?.nativeElement.focus());
      return;
    }
    if (matches('commitMessage')) {
      event.preventDefault();
      this.setPanelVisibility('commit-panel', true);
      this.selectWip();
      queueMicrotask(() => this.commitSummary()?.nativeElement.focus());
      return;
    }
    if (matches('fileHistory') && this.git.repository()) {
      event.preventDefault();
      this.openCommandPalette('', 'files');
      return;
    }
    if (matches('diff')) {
      if (!this.activeDiff()) return;
      event.preventDefault();
      this.openDiffViewer();
      return;
    }
    if (matches('palette')) {
      event.preventDefault();
      this.openCommandPalette();
      return;
    }
    if (!editing && !event.altKey && event.ctrlKey !== event.metaKey) {
      const undo = matches('undo') && this.git.undoLabel();
      const redo = matches('redo') && this.git.redoLabel();
      if (undo || redo) {
        event.preventDefault();
        // Require a distinct key press for each repository mutation.
        if (!event.repeat) {
          if (undo) void this.git.undo();
          else void this.git.redo();
        }
        return;
      }
    }
    if (matches('reopenRepo')) {
      event.preventDefault();
      void this.reopenClosedRepository(target?.closest('.repo-tab-main, .repo-tab-close') ?? undefined);
      return;
    }
    if (matches('workspace')) {
      const workspace = this.git.workspaces()[Number(event.code.slice(-1)) - 1];
      if (workspace && workspace.id !== this.git.activeWorkspaceId()) {
        event.preventDefault();
        void this.selectWorkspace(workspace.id).then(() => {
          setTimeout(() => this.workspaceToggle()?.nativeElement.focus());
        });
      }
      return;
    }
    if (matches('newRepo')) {
      event.preventDefault();
      this.openRepositoryManager();
      return;
    }
    if (matches('createBranch')) {
      event.preventDefault();
      this.openBranchCreator();
      return;
    }
    if (matches('fetchAll')) {
      event.preventDefault();
      void this.runAutoFetchNow();
      return;
    }
    if (matches('closeRepo') && this.git.activeRepositoryId()) {
      const origin = target?.closest('.repo-tab-main, .repo-tab-close');
      event.preventDefault();
      this.closeRepository(this.git.activeRepositoryId()!);
      if (origin) this.focusTabAfterShortcut(origin);
      return;
    }
    if (matches('favorite')) {
      const path = this.git.favoritePaths()[Number(event.key) - 1];
      if (path) {
        event.preventDefault();
        this.openFavoriteRepository(path);
      }
      return;
    }
    if (matches('repoByNumber')) {
      const repository = this.git.repositories()[Number(event.key) - 1];
      if (repository) {
        event.preventDefault();
        this.activateRepository(repository.id);
      }
      return;
    }

    if (matches('stageAll') && this.changesOpen()) {
      event.preventDefault();
      if (!this.git.busy()) void this.git.stageAll();
      return;
    }
    if (matches('unstageAll') && this.changesOpen()) {
      event.preventDefault();
      if (!this.git.busy()) void this.git.unstageAll();
      return;
    }
    if (!editing && !inFileWorkspace && matches('firstCommit')) {
      event.preventDefault();
      this.selectGraphBoundary(false);
      return;
    }
    if (!editing && !inFileWorkspace && matches('lastCommit')) {
      event.preventDefault();
      this.selectGraphBoundary(true);
      return;
    }
    if (matches('zoomIn')) {
      event.preventDefault();
      void this.stepZoom(1);
      return;
    }
    if (matches('zoomOut')) {
      event.preventDefault();
      void this.stepZoom(-1);
      return;
    }
    if (matches('zoomReset')) {
      event.preventDefault();
      void this.resetZoom();
      return;
    }

    if (matches('filterCommits') || matches('searchHistory')) {
      if (!this.commitSearch()) return;
      event.preventDefault();
      if (matches('searchHistory')) this.openHistorySearch();
      else this.focusCommitSearch();
    } else if (matches('toggleLeft')) {
      event.preventDefault();
      this.setPanelVisibility('left-panel', !this.sidebarVisible());
    } else if (matches('toggleCommit')) {
      event.preventDefault();
      this.setPanelVisibility('commit-panel', !this.detailsVisible());
    } else if ((matches('commit') || matches('stageAndCommit')) && this.changesOpen()) {
      event.preventDefault();
      if (matches('stageAndCommit')) void this.stageAllAndCommit();
      else void this.commit();
    }
  }

  private focusWorkspaceRegion(direction: -1 | 1): void {
    if (!this.git.repository()) return;
    const selector = this.diffViewerOpen()
      ? this.diffInsightMode() === 'history' ? 'gk-file-history .history-list'
        : this.diffInsightMode() === 'blame' ? 'gk-file-blame .blame-lines' : '.split-diff-body, .focus-diff-view'
      : '.history-panel.workspace-focus-region';
    const central = document.querySelector<HTMLElement>(this.diffViewerOpen() ? '.diff-workspace' : selector);
    const terminal = document.querySelector<HTMLElement>('gk-terminal-panel .terminal-panel:not(.inactive), .terminal-placeholder');
    const regions = [
      { element: document.querySelector<HTMLElement>('.toolbar.workspace-focus-region') },
      { element: document.querySelector<HTMLElement>('#repository-reference-panel:not(.panel-hidden)') },
      { element: central, focus: () => (central?.querySelector<HTMLElement>(selector) ?? central)?.focus({ preventScroll: true }) },
      { element: document.querySelector<HTMLElement>('#repository-commit-panel:not(.panel-hidden)') },
      { element: terminal, focus: () => (terminal?.querySelector<HTMLElement>('.terminal-host.active textarea')
        ?? this.terminalFallbackClose()?.nativeElement ?? terminal)?.focus({ preventScroll: true }) },
    ].filter((region): region is { element: HTMLElement; focus?: () => void } => !!region.element
      && !region.element.hasAttribute('inert')
      && region.element.getClientRects().length > 0);
    if (!regions.length) return;

    const active = document.activeElement;
    const current = regions.findIndex(({ element }) => element === active || element.contains(active));
    const next = current < 0
      ? (direction > 0 ? 0 : regions.length - 1)
      : (current + direction + regions.length) % regions.length;
    if (regions[next].focus) regions[next].focus();
    else regions[next].element.focus({ preventScroll: true });
  }

  @HostListener('document:click')
  protected closeContextMenu(): void {
    this.actionOverlays.closeAll();
    this.contextMenuReturnFocus = null;
    this.appMenuOpen.set(false);
    this.workspaceMenuOpen.set(false);
    this.repositoryTabsOpen.set(false);
    this.toolbarRemoteMenuOpen.set(false);
    this.closeToolbarCheckoutMenu();
    this.repositoryTabMenuReturnFocus = null;
    this.preferencesOpen.set(false);
    this.identityPopover.set(null);
    this.authorFilterOpen.set(false);
    this.graphSettingsOpen.set(false);
    this.graphSettingsPosition.set(null);
    this.dismissBranchDropMenu();
    this.coAuthorPickerOpen.set(false);
    this.workingTreeOptionsOpen.set(false);
    this.diffFileMenuOpen.set(false);
    this.closeToolbarMenus();
  }

  private readonly dismissWorkspace = (event: PointerEvent): void => {
    // Capture outside presses before controls can stop event propagation.
    if (!(event.target instanceof Element && event.target.closest('.workspace-control'))) {
      this.workspaceMenuOpen.set(false);
    }
  };

  @HostListener('window:blur')
  protected closeContextMenuOnBlur(): void {
    this.finishResize();
    this.closeContextMenu();
    this.commandPaletteOpen.set(false);
    this.commandPaletteOpener = null;
  }

  @HostListener('document:pointermove', ['$event'])
  protected resizePanel(event: PointerEvent): void {
    if (!this.resizePointer.matches(event)) return;
    if (this.workingTreeFileListResizeTarget) {
      const section = this.workingTreeFileListResizeTarget;
      const delta = event.clientY - this.workingTreeFileListResizeStartY;
      if (!this.workingTreeFileListSized[section]() && delta === 0) return;
      this.workingTreeFileListSized[section].set(true);
      this.workingTreeFileListHeightSignal(section).set(Math.max(
        WORKING_TREE_FILE_LIST_MIN_HEIGHT,
        Math.min(WORKING_TREE_FILE_LIST_MAX_HEIGHT, this.workingTreeFileListResizeStartHeight + delta),
      ));
      return;
    }
    if (this.referenceResizeTarget) {
      const section = this.referenceResizeTarget;
      const height = Math.max(REFERENCE_SECTION_MIN_HEIGHT, Math.min(REFERENCE_SECTION_MAX_HEIGHT, this.referenceResizeStartHeight + event.clientY - this.referenceResizeStartY));
      const current = this.referenceSectionHeights()[section] ?? this.referenceResizeStartHeight;
      if (height === current) return;
      if (section === 'local') this.branchCreatorPreviousLocalHeight = null;
      this.referenceResizeChanged = true;
      this.referenceSectionHeights.update((heights) => ({ ...heights, [section]: height }));
      return;
    }
    if (this.columnResizeTarget) {
      const delta = event.clientX - this.resizeStartX;
      if (Math.abs(delta) >= 3) this.columnResizeMoved = true;
      this.setGraphColumnWidth(this.columnResizeTarget, this.resizeStartWidth + delta);
      this.revealResizedGraphColumn(this.columnResizeTarget);
      return;
    }
    if (!this.resizeTarget) return;
    const target = this.resizeTarget;
    const delta = event.clientX - this.resizeStartX;
    const next = this.resizeStartWidth + (target === 'sidebar' ? delta : -delta);
    const width = Math.min(this.panelMaximumWidth(target), this.clampPanelWidth(target, next));
    if (width === this.panelWidth(target)) return;
    if (target === 'sidebar') this.sidebarWidth.set(width);
    else this.detailsWidth.set(width);
    this.manuallySizedPanels.update((panels) => ({ ...panels, [target]: true }));
    this.resizePanelChanged = true;
  }

  @HostListener('document:pointerup', ['$event'])
  @HostListener('document:pointercancel', ['$event'])
  @HostListener('document:lostpointercapture', ['$event'])
  protected finishResize(event?: PointerEvent): void {
    if (!this.resizePointer.finish(event)) return;
    if (this.workingTreeFileListResizeTarget) {
      const section = this.workingTreeFileListResizeTarget;
      if (this.workingTreeFileListSized[section]()) {
        this.storeWorkingTreeFileListHeight(section, this.workingTreeFileListHeightSignal(section)());
      }
      this.workingTreeFileListResizeTarget = null;
      return;
    }
    if (this.referenceResizeTarget) {
      const section = this.referenceResizeTarget;
      const height = this.referenceSectionHeights()[section];
      if (this.referenceResizeChanged && height !== null) this.storeReferenceSectionHeight(section, height);
      this.referenceResizeTarget = null;
      this.referenceResizeChanged = false;
      return;
    }
    if (this.columnResizeTarget) {
      this.storeResizedGraphColumnWidths(this.columnResizeTarget);
      this.columnResizeTarget = null;
      this.suppressColumnResizeClick = this.columnResizeMoved;
      this.columnResizeClickSuppressionUntil = this.columnResizeMoved ? performance.now() + 250 : 0;
      return;
    }
    if (!this.resizeTarget) return;
    if (this.resizePanelChanged) {
      this.storeWidth(this.resizeTarget, this.panelWidth(this.resizeTarget));
    }
    this.resizeTarget = null;
    this.resizePanelChanged = false;
  }

  protected beginResize(target: ResizablePanel, event: PointerEvent): void {
    if (!this.resizePointer.begin(event, 'col-resize')) return;
    this.resizeTarget = target;
    this.resizePanelChanged = false;
    this.resizeStartX = event.clientX;
    this.resizeStartWidth = this.panelWidth(target);
  }

  protected handlePanelResizeKeydown(target: ResizablePanel, event: KeyboardEvent): void {
    const limits = PANEL_WIDTH_LIMITS[target];
    const current = this.panelWidth(target);
    const step = event.shiftKey ? 32 : 10;
    let next: number;
    switch (event.key) {
      case 'ArrowLeft':
        next = current + (target === 'sidebar' ? -step : step);
        break;
      case 'ArrowRight':
        next = current + (target === 'sidebar' ? step : -step);
        break;
      case 'Home':
        next = limits.minimum;
        break;
      case 'End':
        next = limits.maximum;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    const width = Math.min(this.panelMaximumWidth(target), this.clampPanelWidth(target, next));
    if (width === current) return;
    if (target === 'sidebar') this.sidebarWidth.set(width);
    else this.detailsWidth.set(width);
    this.manuallySizedPanels.update((panels) => ({ ...panels, [target]: true }));
    this.storeWidth(target, width);
  }

  protected resetPanelWidth(target: ResizablePanel, event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const width = PANEL_WIDTH_LIMITS[target].default;
    if (target === 'sidebar') this.sidebarWidth.set(width);
    else this.detailsWidth.set(width);
    this.manuallySizedPanels.update((panels) => ({ ...panels, [target]: false }));
    try {
      localStorage.removeItem(`git-khronos.panel.${target}.width`);
    } catch {
      // The automatic panel width remains active for this session.
    }
  }

  protected beginColumnResize(target: GraphColumn, event: PointerEvent): void {
    if (!this.resizePointer.begin(event, 'col-resize')) return;
    this.columnResizeMoved = false;
    this.suppressColumnResizeClick = false;
    this.columnResizeClickSuppressionUntil = 0;
    this.freezeAutoFilledMessageColumn(target);
    this.columnResizeTarget = target;
    this.resizeStartX = event.clientX;
    this.resizeStartWidth = this.columnWidthSignal(target)();
    this.snapshotGraphColumnWidths();
  }

  protected handleGraphRowResizerClick(event: MouseEvent, oid: string): void {
    event.stopPropagation();
    if (this.consumeColumnResizeClickSuppression()) return;
    this.selectCommitWithModifiers(event, oid);
  }

  protected handleWipRowResizerClick(event: MouseEvent, worktree: Worktree): void {
    event.stopPropagation();
    if (this.consumeColumnResizeClickSuppression()) return;
    this.selectWorktreeGraphRow(worktree, event);
  }

  @HostListener('document:click')
  protected clearColumnResizeClickSuppression(): void {
    this.suppressColumnResizeClick = false;
    this.columnResizeClickSuppressionUntil = 0;
  }

  private consumeColumnResizeClickSuppression(): boolean {
    const suppress = this.suppressColumnResizeClick
      && performance.now() <= this.columnResizeClickSuppressionUntil;
    this.suppressColumnResizeClick = false;
    this.columnResizeClickSuppressionUntil = 0;
    return suppress;
  }

  protected handleColumnResizeKeydown(target: GraphColumn, event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    this.freezeAutoFilledMessageColumn(target);
    this.snapshotGraphColumnWidths();
    const current = this.columnWidthSignal(target)();
    const step = event.shiftKey ? 32 : 8;
    let width: number;
    switch (event.key) {
      case 'ArrowLeft': width = current - step; break;
      case 'ArrowRight': width = current + step; break;
      case 'Home': width = -Infinity; break;
      case 'End': width = Infinity; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.setGraphColumnWidth(target, width);
    this.storeResizedGraphColumnWidths(target);
    this.revealResizedGraphColumn(target);
  }

  protected resetGraphColumnWidth(target: GraphColumn, event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.freezeAutoFilledMessageColumn(target);
    const width = target === 'graph'
      ? this.graphMaximumWidth()
      : GRAPH_COLUMN_DEFAULT_WIDTHS[target];
    this.snapshotGraphColumnWidths();
    this.setGraphColumnWidth(target, width);
    this.storeResizedGraphColumnWidths(target);
    if (target === 'message') {
      this.messageColumnManuallyResized.set(false);
      try {
        localStorage.removeItem(this.graphPreferenceKey('column.message.width'));
      } catch {
        // The automatic width remains active for this session.
      }
    }
    this.revealResizedGraphColumn(target);
  }

  /** True when a heading is too narrow for its title, so it shows an icon with a tooltip instead. */
  protected graphColumnHeadingIconic(column: GraphColumn): boolean {
    if (column === 'author' && this.compactAuthorColumn()) return true;
    // The message minimum always fits its title, and its flexible width is not a signal.
    if (column === 'message') return false;
    const title = this.graphHeadingTitleWidths()[column];
    if (title === undefined) return false;
    return this.renderedGraphColumnWidth(column) < title + this.graphHeadingReservedWidth(column);
  }

  private graphHeadingReservedWidth(column: GraphColumn): number {
    // Left padding plus the part of the resize handle that overlaps the heading.
    const base = column === 'date' ? 10 : 14;
    if (column === 'author') return base + 27;
    if (column === 'graph' && this.pinnedGraphBranch()) return base + 20;
    return base;
  }

  private measureGraphHeadingTitles(): void {
    const context = document.createElement('canvas').getContext('2d');
    if (!context) return;
    const style = getComputedStyle(this.graphColumns()?.nativeElement ?? document.body);
    context.font = `800 12px ${style.fontFamily}`;
    this.graphCellFontFamily.set(style.fontFamily);
    const widths: Partial<Record<GraphColumn, number>> = {};
    for (const column of DEFAULT_GRAPH_COLUMNS) {
      widths[column] = Math.ceil(context.measureText(GRAPH_COLUMN_TITLES[column]).width);
    }
    this.graphHeadingTitleWidths.set(widths);
  }

  protected graphColumnMinimumWidth(target: GraphColumn): number {
    return this.graphColumnWidthLimits(target)[0];
  }

  protected graphColumnMaximumWidth(target: GraphColumn): number {
    const maximum = this.graphColumnWidthLimits(target)[1];
    if (this.graphHorizontalScroll()) return maximum;
    const available = this.graphColumnsAvailableWidth();
    if (available <= 0) return maximum;
    const visible = this.visibleGraphColumns();
    const index = visible.indexOf(target);
    const others = visible.reduce((total, column, position) => total + (column === target ? 0
      : position < index ? this.renderedGraphColumnWidth(column) : this.graphColumnWidthLimits(column)[0]), 0);
    return Math.max(this.graphColumnWidthLimits(target)[0], Math.min(maximum, Math.floor(available - others)));
  }

  private snapshotGraphColumnWidths(): void {
    this.columnResizeStartWidths = Object.fromEntries(
      this.visibleGraphColumns().map((column) => [column, this.columnWidthSignal(column)()]),
    );
  }

  private storeResizedGraphColumnWidths(target: GraphColumn): void {
    for (const column of this.visibleGraphColumns()) {
      const start = this.columnResizeStartWidths[column];
      const width = this.columnWidthSignal(column)();
      if (column === target || (start !== undefined && Math.abs(start - width) >= 0.5)) {
        this.storeColumnWidth(column, width);
      }
    }
  }

  /**
   * Sets a column's width within its limits. With horizontal scrolling off, the columns must still
   * fit the panel: growth uses free space, then narrows only columns to its right, nearest first.
   * Columns on the left never change, and exhausted right-hand capacity clamps the dragged edge.
   */
  private setGraphColumnWidth(target: GraphColumn, requested: number): void {
    const available = this.graphColumnsAvailableWidth();
    const [minimum, maximum] = this.graphColumnWidthLimits(target);
    let width = Math.max(minimum, Math.min(maximum, requested));
    if (this.graphHorizontalScroll() || available <= 0) {
      this.columnWidthSignal(target).set(width);
      return;
    }
    const visible = this.visibleGraphColumns();
    const start = (column: GraphColumn) => this.columnResizeStartWidths[column] ?? this.columnWidthSignal(column)();
    const index = visible.indexOf(target);
    const donors = visible.slice(index + 1);
    const others = visible.filter((column) => column !== target)
      .reduce((total, column) => total + start(column), 0);
    width = Math.min(width, this.graphColumnMaximumWidth(target));
    let needed = width + others - available;
    const widths = new Map(donors.map((column) => [column, start(column)]));
    for (const column of donors) {
      if (needed <= 0) break;
      const cut = Math.min(needed, Math.max(0, start(column) - this.graphColumnWidthLimits(column)[0]));
      widths.set(column, start(column) - cut);
      needed -= cut;
    }
    if (needed > 0) width = Math.max(minimum, width - needed);
    for (const [column, value] of widths) this.columnWidthSignal(column).set(value);
    this.columnWidthSignal(target).set(width);
  }

  protected setGraphHorizontalScroll(enabled: boolean): void {
    this.graphHorizontalScroll.set(enabled);
    try {
      localStorage.setItem(GRAPH_HORIZONTAL_SCROLL_KEY, String(enabled));
    } catch {
      // The preference remains active for this session.
    }
    if (!enabled) {
      const list = this.commitListElement;
      if (list) {
        list.scrollLeft = 0;
        this.syncGraphHeader(list);
      }
    }
  }

  protected messageColumnAriaWidth(): number {
    return Math.round(this.renderedGraphColumnWidth('message'));
  }

  protected graphColumnResizeTitle(target: GraphColumn): string {
    return target === 'graph'
      ? 'Drag or use arrow keys to resize · Shift for larger steps · Double-click to fit all branch paths'
      : 'Drag or use arrow keys to resize · Shift for larger steps · Double-click to reset';
  }

  /**
   * Keeps the edge being resized in view, scrolling the history horizontally when the columns overflow.
   * Only the dragged edge is followed, so a widening column grows under the pointer.
   */
  private revealResizedGraphColumn(target: GraphColumn): void {
    // Measure after Angular renders the new widths.
    afterNextRender(() => {
      const list = this.commitListElement;
      const header = this.graphColumns()?.nativeElement;
      if (!list || !header || list.scrollWidth <= list.clientWidth + 1) return;
      const headings = [...header.querySelectorAll<HTMLElement>(':scope > .draggable-column')]
        .sort((a, b) => Number(a.style.order || 0) - Number(b.style.order || 0));
      const index = headings.findIndex((heading) => heading.querySelector(`[aria-label="${GRAPH_COLUMN_RESIZE_LABELS[target]}"]`));
      if (index < 0) return;
      const column = headings[index];
      const origin = header.getBoundingClientRect().left - header.scrollLeft;
      const edge = column.getBoundingClientRect().right - origin
        - (column.classList.contains('trailing-column') ? 26 : 0);
      const visibleRight = list.clientWidth - 48;
      let scrollLeft = list.scrollLeft;
      scrollLeft = Math.max(scrollLeft, edge - visibleRight);
      scrollLeft = Math.min(scrollLeft, edge - 24);
      scrollLeft = Math.max(0, Math.min(list.scrollWidth - list.clientWidth, Math.round(scrollLeft)));
      if (Math.abs(scrollLeft - list.scrollLeft) < 1) return;
      list.scrollLeft = scrollLeft;
      this.syncGraphHeader(list);
    }, { injector: this.injector });
  }

  protected graphColumnAriaWidth(column: GraphColumn): number {
    return Math.round(this.renderedGraphColumnWidth(column));
  }

  private renderedGraphColumnWidth(column: GraphColumn): number {
    const width = this.columnWidthSignal(column)();
    if (column !== 'message' || this.messageColumnManuallyResized()) return width;
    // The automatic message track takes whatever the other columns leave of the panel.
    const available = this.graphColumnsAvailableWidth();
    const others = this.visibleGraphColumns().filter((candidate) => candidate !== 'message')
      .reduce((total, candidate) => total + this.columnWidthSignal(candidate)(), 0);
    return Math.max(width, available > 0 ? available - others : 0);
  }

  private freezeAutoFilledMessageColumn(target: GraphColumn): void {
    if (this.messageColumnManuallyResized()) return;
    if (!this.showMessageColumn()) return;
    // Freeze the auto-filled track so resizing one column cannot resize another. Its track width is
    // computed rather than measured: a trailing heading's box also spans the actions lane.
    this.messageColumnWidth.set(this.renderedGraphColumnWidth('message'));
    this.messageColumnManuallyResized.set(true);
    if (target !== 'message') this.storeColumnWidth('message', this.messageColumnWidth());
  }

  protected beginReferenceSectionResize(section: ResizableReferenceSection, event: PointerEvent): void {
    if (this.maximizedReferenceSection() || !this.referenceSectionOpen(section)) return;
    if (!this.resizePointer.begin(event, 'row-resize')) return;
    const container = (event.currentTarget as HTMLElement | null)?.closest<HTMLElement>('.reference-section');
    this.referenceResizeTarget = section;
    this.referenceResizeChanged = false;
    this.referenceResizeStartY = event.clientY;
    this.referenceResizeStartHeight = container?.getBoundingClientRect().height
      ?? this.referenceSectionHeights()[section]
      ?? REFERENCE_SECTION_FALLBACK_HEIGHT;
  }

  protected workingTreeFileListHeight(section: WorkingTreeFileListSection): number {
    return this.workingTreeFileListHeightSignal(section)();
  }

  protected toggleWorkingTreeSection(section: WorkingTreeFileListSection): void {
    const open = section === 'staged' ? this.stagedFilesOpen : this.unstagedFilesOpen;
    const next = !open();
    open.set(next);
    try {
      localStorage.setItem(`git-khronos.ui.section-${section}-files-open`, String(next));
    } catch {
      // Disclosure state remains active for this session.
    }
  }

  protected beginWorkingTreeFileListResize(section: WorkingTreeFileListSection, event: PointerEvent): void {
    if (!this.resizePointer.begin(event, 'row-resize')) return;
    this.workingTreeFileListResizeTarget = section;
    this.workingTreeFileListResizeStartY = event.clientY;
    this.workingTreeFileListResizeStartHeight = this.renderedWorkingTreeFileListHeight(section);
  }

  protected handleWorkingTreeFileListResizeKeydown(section: WorkingTreeFileListSection, event: KeyboardEvent): void {
    const step = event.shiftKey ? 32 : 10;
    const heightSignal = this.workingTreeFileListHeightSignal(section);
    const current = this.renderedWorkingTreeFileListHeight(section);
    let height: number;
    switch (event.key) {
      case 'ArrowUp': height = current - step; break;
      case 'ArrowDown': height = current + step; break;
      case 'Home': height = WORKING_TREE_FILE_LIST_MIN_HEIGHT; break;
      case 'End': height = WORKING_TREE_FILE_LIST_MAX_HEIGHT; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    height = Math.max(WORKING_TREE_FILE_LIST_MIN_HEIGHT, Math.min(WORKING_TREE_FILE_LIST_MAX_HEIGHT, height));
    this.workingTreeFileListSized[section].set(true);
    heightSignal.set(height);
    this.storeWorkingTreeFileListHeight(section, height);
  }

  private renderedWorkingTreeFileListHeight(section: WorkingTreeFileListSection): number {
    if (this.workingTreeFileListSized[section]()) return this.workingTreeFileListHeightSignal(section)();
    const list = document.getElementById(`${section}-files-list`);
    const rendered = list ? Math.round(list.getBoundingClientRect().height) : 0;
    return rendered > 0 ? rendered : this.workingTreeFileListHeightSignal(section)();
  }

  protected resetWorkingTreeFileListHeight(section: WorkingTreeFileListSection, event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.workingTreeFileListSized[section].set(false);
    this.workingTreeFileListHeightSignal(section).set(WORKING_TREE_FILE_LIST_DEFAULT_HEIGHT);
    try {
      localStorage.removeItem(`git-khronos.working-tree.${section}-file-list-height`);
    } catch {
      // The default remains active for this session when storage is unavailable.
    }
  }

  protected prepareReferenceSectionResize(section: ResizableReferenceSection, event: FocusEvent): void {
    if (this.maximizedReferenceSection() || !this.referenceSectionOpen(section)) return;
    const height = this.measureReferenceSectionHeight(event.currentTarget, section);
    this.referenceSectionMeasuredHeights.update((heights) => ({ ...heights, [section]: height }));
  }

  protected handleReferenceSectionResizeKeydown(
    section: ResizableReferenceSection,
    event: KeyboardEvent,
  ): void {
    if (this.maximizedReferenceSection() || !this.referenceSectionOpen(section)) return;
    const current = this.referenceSectionHeights()[section]
      ?? this.measureReferenceSectionHeight(event.currentTarget, section);
    const step = event.shiftKey ? 32 : 10;
    let height: number;
    switch (event.key) {
      case 'ArrowUp': height = current - step; break;
      case 'ArrowDown': height = current + step; break;
      case 'Home': height = REFERENCE_SECTION_MIN_HEIGHT; break;
      case 'End': height = REFERENCE_SECTION_MAX_HEIGHT; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    height = Math.max(REFERENCE_SECTION_MIN_HEIGHT, Math.min(REFERENCE_SECTION_MAX_HEIGHT, height));
    if (height === current) return;
    if (section === 'local') this.branchCreatorPreviousLocalHeight = null;
    this.referenceSectionHeights.update((heights) => ({ ...heights, [section]: height }));
    this.referenceSectionMeasuredHeights.update((heights) => ({ ...heights, [section]: height }));
    this.storeReferenceSectionHeight(section, height);
  }

  protected resetReferenceSectionHeight(section: ResizableReferenceSection, event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (section === 'local') this.branchCreatorPreviousLocalHeight = null;
    const target = event.currentTarget;
    this.referenceSectionHeights.update((heights) => ({ ...heights, [section]: null }));
    try {
      localStorage.removeItem(`git-khronos.sidebar.section.${section}.height`);
    } catch {
      // Automatic sizing remains restored for this session.
    }
    queueMicrotask(() => {
      const height = this.measureReferenceSectionHeight(target, section);
      this.referenceSectionMeasuredHeights.update((heights) => ({ ...heights, [section]: height }));
    });
  }

  protected referenceSectionAriaHeight(section: ResizableReferenceSection): number {
    return Math.round(this.referenceSectionHeights()[section]
      ?? this.referenceSectionMeasuredHeights()[section]);
  }

  protected referenceSectionHeight(section: ResizableReferenceSection): number | null {
    return this.maximizedReferenceSection() || !this.referenceSectionOpen(section)
      ? null
      : this.referenceSectionHeights()[section];
  }

  private measureReferenceSectionHeight(target: EventTarget | null, section: ResizableReferenceSection): number {
    const measured = (target as HTMLElement | null)
      ?.closest<HTMLElement>('.reference-section')
      ?.getBoundingClientRect().height;
    const fallback = this.referenceSectionHeights()[section]
      ?? this.referenceSectionMeasuredHeights()[section]
      ?? REFERENCE_SECTION_FALLBACK_HEIGHT;
    return Math.round(Math.max(
      REFERENCE_SECTION_MIN_HEIGHT,
      Math.min(REFERENCE_SECTION_MAX_HEIGHT, measured || fallback),
    ));
  }

  protected startGraphColumnDrag(event: DragEvent, column: GraphColumn): void {
    this.draggedGraphColumn.set(column);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', column);
    }
  }

  protected dropGraphColumn(event: DragEvent, target: GraphColumn): void {
    event.preventDefault();
    const source = (this.draggedGraphColumn() ?? event.dataTransfer?.getData('text/plain')) as GraphColumn | null;
    if (!source || source === target || !DEFAULT_GRAPH_COLUMNS.includes(source)) return;
    // The dragged column takes the target's place: moving right lands after it, moving left before it.
    this.graphColumnOrder.update((columns) => {
      const movingRight = columns.indexOf(source) < columns.indexOf(target);
      const reordered = columns.filter((column) => column !== source);
      reordered.splice(reordered.indexOf(target) + (movingRight ? 1 : 0), 0, source);
      return reordered;
    });
    this.draggedGraphColumn.set(null);
    this.storeGraphColumnOrder();
  }

  protected moveGraphColumn(column: GraphColumn, direction: -1 | 1): void {
    const index = this.graphColumnOrder().indexOf(column);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= this.graphColumnOrder().length) return;
    this.graphColumnOrder.update((columns) => {
      const reordered = [...columns];
      [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
      return reordered;
    });
    this.storeGraphColumnOrder();
  }

  private readonly graphColumnPositions = computed(() => {
    const positions = new Map<GraphColumn, number>();
    this.graphColumnOrder()
      .filter((candidate) => this.isGraphColumnVisible(candidate))
      .forEach((column, index) => positions.set(column, index));
    return positions;
  });

  protected graphColumnPosition(column: GraphColumn): number {
    return this.graphColumnPositions().get(column) ?? -1;
  }

  protected toggleGraphSettings(event: MouseEvent): void {
    event.stopPropagation();
    this.graphSettingsAnchor = null;
    this.graphSettingsPosition.set(null);
    const open = !this.graphSettingsOpen();
    this.graphSettingsOpen.set(open);
    if (open) window.setTimeout(() => this.graphSettingsPanel()?.nativeElement.focus(), 0);
  }

  protected closeGraphSettings(returnFocus = false): void {
    this.graphSettingsOpen.set(false);
    this.graphSettingsPosition.set(null);
    this.graphSettingsAnchor = null;
    if (returnFocus) queueMicrotask(() => this.graphSettingsToggle()?.nativeElement.focus());
  }

  protected openGraphSettingsContext(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.prepareActionMenu('settings');
    const anchor = this.graphSettingsAnchor = { x: event.clientX, y: event.clientY };
    this.graphSettingsPosition.set({
      x: Math.max(
        GRAPH_SETTINGS_VIEWPORT_GUTTER,
        Math.min(event.clientX, window.innerWidth - GRAPH_SETTINGS_PANEL_WIDTH - GRAPH_SETTINGS_VIEWPORT_GUTTER),
      ),
      y: Math.max(GRAPH_SETTINGS_VIEWPORT_GUTTER, Math.min(event.clientY, window.innerHeight - 230)),
    });
    this.graphSettingsOpen.set(true);
    queueMicrotask(() => requestAnimationFrame(() => {
      const element = this.graphSettingsPanel()?.nativeElement;
      if (!element || !this.graphSettingsOpen() || this.graphSettingsAnchor !== anchor || !this.graphSettingsPosition()) return;
      this.graphSettingsPosition.set(this.fittedMenuPosition(element, anchor));
      element.focus();
    }));
  }

  protected graphSettingsContentReady(content: HTMLElement): void {
    const panel = this.graphSettingsPanel()?.nativeElement;
    if (this.graphSettingsOpen() && this.graphSettingsPosition() && this.graphSettingsAnchor
      && content.isConnected && panel?.contains(content)) {
      this.graphSettingsPosition.set(this.fittedMenuPosition(panel, this.graphSettingsAnchor));
    }
  }

  protected toggleAuthorFilter(event: MouseEvent): void {
    event.stopPropagation();
    this.graphSettingsOpen.set(false);
    this.graphSettingsPosition.set(null);
    const open = !this.authorFilterOpen();
    if (open) this.authorFilterPosition.set(this.authorFilterMenuPosition(event.currentTarget as HTMLElement | null));
    this.authorFilterOpen.set(open);
    if (open) {
      this.authorFilterQuery.set('');
      window.setTimeout(() => this.authorFilterSearch()?.nativeElement.focus({ preventScroll: true }), 0);
    }
  }

  /** Right-aligns the menu with its toggle, kept inside the graph header's width. */
  private authorFilterMenuPosition(toggle: HTMLElement | null): { x: number; y: number } {
    const header = toggle?.closest<HTMLElement>('.graph-header');
    if (!toggle || !header) return { x: 0, y: 25 };
    const headerBox = header.getBoundingClientRect();
    const toggleBox = toggle.getBoundingClientRect();
    const menuWidth = 260;
    const x = Math.max(0, Math.min(headerBox.width - menuWidth, toggleBox.right - headerBox.left - menuWidth));
    return { x: Math.round(x), y: Math.round(toggleBox.bottom - headerBox.top + 2) };
  }

  protected selectAuthorFilter(email: string | null): void {
    this.authorFilter.set(email);
    this.authorFilterQuery.set('');
    this.authorFilterOpen.set(false);
  }

  protected handleAuthorFilterKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.authorFilterQuery.set('');
      this.authorFilterOpen.set(false);
      return;
    }
    if (event.key !== 'Enter') return;
    const firstMatch = this.authorFilterMatches()[0];
    if (!firstMatch) return;
    event.preventDefault();
    this.selectAuthorFilter(firstMatch.email);
  }

  protected togglePreferences(event: MouseEvent): void {
    event.stopPropagation();
    const open = !this.preferencesOpen();
    if (open) this.openPreferences('general', this.preferencesToggle()?.nativeElement ?? null);
    else this.closePreferences();
  }

  protected openPreferences(section: PreferencesSection = 'general', returnFocus?: HTMLElement | null, focusSparseEditor = false): void {
    let opener = returnFocus === undefined && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : returnFocus ?? null;
    if (opener?.closest('.app-menu-popover')) opener = this.appMenuToggle()?.nativeElement ?? opener;
    this.preferencesOpener = opener;
    this.identityPopover.set(null);
    this.resetUiConfirmation.set(false);
    this.preferencesSection.set(section);
    this.preferencesFocusSparseEditor.set(focusSparseEditor);
    this.loadSparseCheckoutDraft();
    this.preferencesOpen.set(true);
  }

  protected closePreferences(restoreFocus = true): void {
    const opener = this.preferencesOpener;
    this.preferencesOpen.set(false);
    this.preferencesOpener = null;
    if (restoreFocus) this.restoreDialogFocus(opener);
  }

  protected async restoreInterfaceDefaults(): Promise<void> {
    this.resetUiConfirmation.set(false);
    this.setAppTheme('khronos');
    await this.resetZoom();
    this.showToolbarLabels.set(true);
    this.showWorktreeTabGroups.set(true);
    this.highlightRelatedCommits.set(true);
    this.sidebarVisible.set(true);
    this.detailsVisible.set(true);
    this.workingTreeViewMode.set('path');
    this.workingTreeSortAscending.set(true);
    this.sidebarWidth.set(PANEL_WIDTH_LIMITS.sidebar.default);
    this.detailsWidth.set(PANEL_WIDTH_LIMITS.details.default);
    this.manuallySizedPanels.set({ sidebar: false, details: false });
    this.referencePaneVisibility.set({
      worktrees: true,
      remote: true,
      pullRequests: true,
      tags: true,
      stashes: true,
      submodules: true,
    });
    this.worktreesOpen.set(true);
    this.localBranchesOpen.set(true);
    this.remoteBranchesOpen.set(true);
    this.pullRequestsOpen.set(false);
    this.tagsOpen.set(false);
    this.stashesOpen.set(false);
    this.submodulesOpen.set(true);
    this.stagedFilesOpen.set(true);
    this.unstagedFilesOpen.set(true);
    this.referenceSectionHeights.set({
      ci: null,
      worktrees: null,
      local: null,
      remote: null,
      pullRequests: null,
      tags: null,
      stashes: null,
      submodules: null,
    });
    this.graphColumnOrder.set([...DEFAULT_GRAPH_COLUMNS]);
    for (const column of DEFAULT_GRAPH_COLUMNS) {
      this.columnVisibilitySignal(column).set(this.defaultGraphColumnVisible(column));
    }
    this.graphDateFormat.set('compact');
    this.authorMarkerStyle.set('initials');
    this.smartBranchVisibility.set(false);
    this.compactGraphColumn.set(false);
    this.showGraphScrollMarkers.set(true);
    this.branchColumnWidth.set(GRAPH_COLUMN_DEFAULT_WIDTHS.branch);
    this.graphColumnWidth.set(graphColumnLayout(false).defaultWidth);
    this.messageColumnWidth.set(GRAPH_COLUMN_DEFAULT_WIDTHS.message);
    this.authorColumnWidth.set(GRAPH_COLUMN_DEFAULT_WIDTHS.author);
    this.dateColumnWidth.set(GRAPH_COLUMN_DEFAULT_WIDTHS.date);
    this.shaColumnWidth.set(GRAPH_COLUMN_DEFAULT_WIDTHS.sha);
    this.hiddenBranches.set([]);
    this.soloBranches.set([]);
    this.pinnedBranch.set(null);
    this.remoteLocationIcons.set({});
    this.collapsedRemoteLocations.set([]);
    this.selectedRemoteName.set('');
    this.diffViewMode.set('hunk');
    this.diffWordWrap.set(false);
    this.diffFontSize.set(13);
    this.diffTabSize.set(4);
    this.terminalFontFamily.set('"SFMono-Regular", Consolas, "Liberation Mono", monospace');
    this.terminalFontSize.set(13);
    this.terminalLineHeight.set(1.25);
    this.terminalCursorStyle.set('block');
    try {
      const exactKeys = [
        'git-khronos.ui.theme',
        'git-khronos.ui.zoom',
        'git-khronos.ui.zoom-multiplier',
        'git-khronos.ui.toolbar-labels',
        'git-khronos.ui.worktree-tab-groups',
        'git-khronos.ui.highlight-related-commits',
        'git-khronos.ui.left-panel',
        'git-khronos.ui.commit-panel',
        'git-khronos.ui.working-tree-view',
        'git-khronos.ui.working-tree-sort-ascending',
        'git-khronos.ui.graph-date-format',
        'git-khronos.ui.author-marker-style',
        'git-khronos.ui.pane-worktrees',
        'git-khronos.ui.pane-remote',
        'git-khronos.ui.pane-pull-requests',
        'git-khronos.ui.pane-tags',
        'git-khronos.ui.pane-stashes',
        'git-khronos.ui.pane-submodules',
        'git-khronos.ui.section-worktrees-open',
        'git-khronos.ui.section-local-open',
        'git-khronos.ui.section-remote-open',
        'git-khronos.ui.section-pull-requests-open',
        'git-khronos.ui.section-tags-open',
        'git-khronos.ui.section-stashes-open',
        'git-khronos.ui.section-submodules-open',
        'git-khronos.ui.section-staged-files-open',
        'git-khronos.ui.section-unstaged-files-open',
        'git-khronos.panel.sidebar.width',
        'git-khronos.panel.details.width',
        'git-khronos.diff.view-mode',
        'git-khronos.diff.word-wrap',
        'git-khronos.diff.font-size',
        'git-khronos.diff.tab-size',
        'git-khronos.terminal.font-family',
        'git-khronos.terminal.font-size',
        'git-khronos.terminal.line-height',
        'git-khronos.terminal.cursor-style',
      ];
      for (const key of exactKeys) localStorage.removeItem(key);
      for (const section of ['worktrees', 'local', 'remote', 'pullRequests', 'tags', 'stashes', 'ci', 'submodules']) {
        localStorage.removeItem(`git-khronos.sidebar.section.${section}.height`);
      }
      const graphPrefix = this.graphPreferenceKey('');
      const graphKeys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
        .filter((key): key is string => !!key && key.startsWith(graphPrefix));
      for (const key of graphKeys) localStorage.removeItem(key);
    } catch {
      // Restored defaults remain active for this session when storage is unavailable.
    }
  }

  protected toggleToolbarRemoteMenu(event: MouseEvent): void {
    event.stopPropagation();
    this.closeToolbarCheckoutMenu();
    const open = !this.toolbarRemoteMenuOpen();
    this.toolbarRemoteMenuOpen.set(open);
    if (open) window.setTimeout(() => document.querySelector<HTMLButtonElement>(
      '.remote-nav-menu [aria-checked="true"], .remote-nav-menu [role="menuitem"]',
    )?.focus(), 0);
  }

  protected toggleWorkingTreeOptions(event: MouseEvent): void {
    event.stopPropagation();
    const open = !this.workingTreeOptionsOpen();
    this.workingTreeOptionsOpen.set(open);
    if (open) {
      window.setTimeout(() => this.workingTreeOptionsMenu()?.nativeElement
        .querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')
        ?.focus(), 0);
    }
  }

  protected handleWorkingTreeOptionsKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeWorkingTreeOptions(true);
      return;
    }
    if (event.key === 'Tab') {
      this.workingTreeOptionsOpen.set(false);
      return;
    }
    this.navigateToolbarMenu(event);
  }

  private closeWorkingTreeOptions(restoreFocus = false): void {
    this.workingTreeOptionsOpen.set(false);
    if (restoreFocus) queueMicrotask(() => this.workingTreeOptionsToggle()?.nativeElement.focus());
  }

  protected selectToolbarRemote(remote: string): void {
    if (!this.git.repository()?.remotes.some((candidate) => candidate.name === remote)) return;
    this.selectedRemoteName.set(remote);
    this.toolbarRemoteMenuOpen.set(false);
    try {
      localStorage.setItem(this.graphPreferenceKey('selected-remote'), remote);
    } catch {
      // The selected remote remains active for this session.
    }
  }

  protected handleToolbarRemoteMenuKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeToolbarRemoteMenu(true);
      return;
    }
    this.navigateToolbarMenu(event);
  }

  private closeToolbarRemoteMenu(restoreFocus = false): void {
    this.toolbarRemoteMenuOpen.set(false);
    if (restoreFocus) queueMicrotask(() => this.toolbarRemoteToggle()?.nativeElement.focus());
  }

  protected toggleToolbarCheckoutMenu(event: MouseEvent): void {
    event.stopPropagation();
    if (this.git.busy()) return;
    this.toolbarRemoteMenuOpen.set(false);
    if (this.toolbarCheckoutMenuOpen()) { this.closeToolbarCheckoutMenu(); return; }
    const request = { scope: this.git.activeRepositoryReadScope() };
    const focusAtOpen = document.activeElement;
    this.toolbarBranchQuery.set('');
    this.toolbarCheckoutRequest.set(request);
    window.setTimeout(() => {
      const opener = this.toolbarBranchToggle()?.nativeElement;
      if (this.toolbarCheckoutRequest() === request && this.toolbarCheckoutMenuOpen()
        && (document.activeElement === focusAtOpen || document.activeElement === opener || document.activeElement === document.body)) {
        this.toolbarBranchSearch()?.nativeElement.focus();
      }
    }, 0);
  }

  protected handleToolbarBranchSearchKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeToolbarCheckoutMenu(true);
      return;
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation();
    const matches = this.toolbarBranchMatches();
    if (event.repeat || matches.total > 1) return; // Never switch to a guessed match.
    const branch = matches.local[0] ?? matches.remote[0]?.primary;
    if (branch) void this.checkoutFromBranchPicker(branch);
    else if (this.toolbarBranchCreationName()) this.createBranchFromPicker();
  }

  protected handleToolbarBranchMenuKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeToolbarCheckoutMenu(true);
      return;
    }
    this.navigateToolbarMenu(event);
  }

  private navigateToolbarMenu(event: KeyboardEvent): void {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    if (event.target instanceof HTMLInputElement && !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    const menu = event.currentTarget as HTMLElement;
    const items = Array.from(menu.children).filter((child): child is HTMLButtonElement =>
      child instanceof HTMLButtonElement && !child.disabled && !child.hidden);
    if (!items.length) return;
    const focused = (event.target as HTMLElement | null)?.closest('button');
    const current = items.indexOf(focused as HTMLButtonElement);
    let next = current;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length;
    else next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
    event.preventDefault();
    event.stopPropagation();
    items[next].focus();
  }

  private closeToolbarCheckoutMenu(restoreFocus = false): void {
    const request = this.toolbarCheckoutRequest();
    this.toolbarCheckoutRequest.set(null);
    this.toolbarBranchQuery.set('');
    if (restoreFocus && request) queueMicrotask(() => {
      if (!this.toolbarCheckoutRequest() && request.scope === this.git.activeRepositoryReadScope()) {
        this.toolbarBranchToggle()?.nativeElement.focus();
      }
    });
  }

  protected clearToolbarBranchSearch(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.toolbarBranchQuery.set('');
    queueMicrotask(() => this.toolbarBranchSearch()?.nativeElement.focus());
  }

  protected createBranchFromPicker(): void {
    if (!this.toolbarCheckoutMenuOpen() || this.git.busy()) return;
    const suggestedName = this.toolbarBranchCreationName();
    this.closeToolbarCheckoutMenu();
    this.openBranchCreator(suggestedName || undefined, this.toolbarBranchToggle()?.nativeElement ?? null);
  }

  protected async checkoutFromBranchPicker(branch: Branch): Promise<void> {
    if (!this.toolbarCheckoutMenuOpen() || this.git.busy()) return;
    const picker = document.getElementById('branch-picker');
    const scope = this.git.activeRepositoryReadScope();
    const restoreFocus = () => queueMicrotask(() => {
      if (!this.toolbarCheckoutRequest() && scope === this.git.activeRepositoryReadScope() && this.canRestoreFocusFrom(picker)) {
        this.toolbarBranchToggle()?.nativeElement.focus({ preventScroll: true });
      }
    });
    this.closeToolbarCheckoutMenu();
    if (branch.current) {
      restoreFocus();
      return;
    }
    if (branch.remote) await this.git.checkoutRemote(branch.name);
    else await this.checkoutBranch(branch.name, this.toolbarBranchToggle()?.nativeElement);
    restoreFocus();
  }

  protected toggleIdentityPopover(event: MouseEvent): void {
    event.stopPropagation();
    this.preferencesOpen.set(false);
    this.identityPopover.set(this.identityPopover() ? null : 'summary');
  }

  protected editRepositoryIdentity(): void {
    if (this.identityPopover() !== 'summary') return;
    this.resetIdentityDraft();
    this.identityPopover.set({ visit: this.git.activeRepositoryReadScope() });
  }

  protected cancelRepositoryIdentityEdit(review: IdentityEditReview): void {
    if (this.identityEditReview() === review) this.identityPopover.set('summary');
  }

  protected async saveRepositoryIdentity(review: IdentityEditReview): Promise<void> {
    const name = this.identityName().trim();
    const email = this.identityEmail().trim();
    if (this.identityEditReview() !== review || !name || !email || this.git.busy()) return;
    await this.git.setRepositoryIdentity(name, email);
    if (!this.git.error() && this.identityEditReview() === review
      && this.identityName().trim() === name && this.identityEmail().trim() === email) {
      this.identityPopover.set('summary');
    }
  }

  private resetIdentityDraft(): void {
    const identity = this.git.repository()?.identity;
    this.identityName.set(identity?.name ?? '');
    this.identityEmail.set(identity?.email ?? '');
  }

  protected toggleActivityNotifications(event?: MouseEvent): void {
    if (this.activityLogOpen()) {
      this.closeActivityLogs();
      return;
    }
    const repositoryId = this.git.activeRepositoryId();
    const latestError = [...this.git.activityLogs()].reverse().find((entry) =>
      entry.status === 'error' && (entry.repositoryId === null || entry.repositoryId === repositoryId),
    );
    this.showActivityLogs(
      latestError?.repositoryId ? 'repository' : 'application',
      event?.currentTarget instanceof HTMLElement ? event.currentTarget : null,
    );
  }

  private showActivityLogs(tab: ActivityLogTab, opener: HTMLElement | null = null): void {
    this.activityLogOpener = opener;
    this.activityLogTab.set(tab);
    this.activityLogOpen.set(true);
  }

  protected closeActivityLogs(): void {
    const opener = this.activityLogOpener;
    const focused = document.activeElement;
    const restoreFocus = this.activityLogMayTakeFocus()
      || !!focused?.closest('gk-activity-log-drawer');
    this.activityLogOpen.set(false);
    this.activityLogOpener = null;
    queueMicrotask(() => {
      if (restoreFocus && !this.activityLogOpen() && opener?.isConnected
        && (document.activeElement === focused || document.activeElement === document.body)
        && !opener.closest('[inert]')) opener.focus({ preventScroll: true });
    });
  }

  protected setUiPreference(
    preference: 'toolbar-labels' | 'worktree-tab-groups' | 'highlight-related-commits',
    value: boolean,
  ): void {
    if (preference === 'toolbar-labels') this.showToolbarLabels.set(value);
    else if (preference === 'worktree-tab-groups') this.showWorktreeTabGroups.set(value);
    else this.highlightRelatedCommits.set(value);
    try {
      localStorage.setItem(`git-khronos.ui.${preference}`, String(value));
    } catch {
      // UI preferences remain active for this session.
    }
  }

  protected setGraphDateFormat(value: string): void {
    const format: GraphDateFormat = value === 'relative' || value === 'iso' ? value : 'compact';
    this.graphDateFormat.set(format);
    try {
      localStorage.setItem('git-khronos.ui.graph-date-format', format);
    } catch {
      // Date formatting remains active for this session.
    }
  }

  protected setAuthorMarkerStyle(value: string): void {
    const style: AuthorMarkerStyle = value === 'color' ? 'color' : 'initials';
    this.authorMarkerStyle.set(style);
    try {
      localStorage.setItem('git-khronos.ui.author-marker-style', style);
    } catch {
      // Author marker choice remains active for this session.
    }
  }

  protected setAutoFetchInterval(value: number | string): void {
    const candidate = Number(value) as AutoFetchIntervalMinutes;
    const interval = AUTO_FETCH_INTERVALS.includes(candidate) ? candidate : 5;
    this.autoFetchIntervalMinutes.set(interval);
    try {
      localStorage.setItem('git-khronos.remote.auto-fetch-minutes', String(interval));
    } catch {
      // Auto-fetch scheduling remains active for this session.
    }
  }

  protected async initializeLfs(): Promise<void> {
    await this.git.initializeLfs();
  }

  protected async addLfsPattern(): Promise<void> {
    const pattern = this.lfsPattern().trim();
    if (!pattern) return;
    await this.git.trackLfsPattern(pattern, this.lfsPatternLockable());
    if (!this.git.error()) this.lfsPattern.set('');
  }

  protected configureLfsForContextFile(): void {
    const menu = this.fileContextMenu();
    if (!menu) return;
    const fileName = menu.path.split('/').at(-1) ?? menu.path;
    const extension = fileName.includes('.') ? fileName.split('.').at(-1) : null;
    this.lfsPattern.set(extension ? `*.${extension}` : menu.path);
    this.actionOverlays.close('file');
    this.openPreferences('git');
  }

  protected openSparseCheckoutPreferences(): void {
    this.toolbarOverlays.close('sparseCheckout');
    this.openPreferences('git');
  }

  protected requestSparseCheckoutUpdate(returnFocus?: HTMLElement | null): void {
    const owner = this.captureRepositoryEditorOwner();
    if (!owner) return;
    const opener = this.captureSecondaryConfirmationOpener(returnFocus);
    const paths = this.sparseCheckoutPaths().split(/\r?\n/).map(value => value.trim()).filter(Boolean);
    const sparseIndex = this.sparseCheckoutIndex();
    this.closePreferences(false);
    this.pendingSparseCheckoutReview.set({ ...owner, checkoutVisit: this.git.activeRepositoryReadScope(),
      returnFocus: opener, action: 'set', paths, sparseIndex });
  }

  protected requestSparseCheckoutDisable(returnFocus?: HTMLElement | null): void {
    const owner = this.captureRepositoryEditorOwner();
    if (!owner) return;
    const opener = this.captureSecondaryConfirmationOpener(returnFocus);
    this.toolbarOverlays.close('sparseCheckout');
    this.closePreferences(false);
    this.pendingSparseCheckoutReview.set({ ...owner, checkoutVisit: this.git.activeRepositoryReadScope(),
      returnFocus: opener, action: 'disable', paths: [], sparseIndex: false });
  }

  private ownsCheckoutVisitReview(review: CheckoutVisitReview): boolean {
    return this.git.activeRepositoryReadScope() === review.checkoutVisit;
  }

  protected closeSparseCheckoutConfirmation(restoreFocus = true, expected = this.pendingSparseCheckoutReview()): void {
    if (this.pendingSparseCheckoutReview() !== expected) return;
    this.pendingSparseCheckoutReview.set(null);
    if (restoreFocus && expected && this.ownsCheckoutVisitReview(expected)) this.restoreRepositoryReviewFocus(expected);
  }

  protected editReviewedSparseCheckout(expected: SparseCheckoutReview | null): void {
    if (!expected || expected.action !== 'set' || this.pendingSparseCheckoutReview() !== expected
      || !this.ownsCheckoutVisitReview(expected) || this.git.busy()) return;
    this.closeSparseCheckoutConfirmation(false, expected);
    this.openPreferences('git', expected.returnFocus, true);
    this.sparseCheckoutPaths.set(expected.paths.join('\n'));
    this.sparseCheckoutIndex.set(expected.sparseIndex);
  }

  protected async confirmSparseCheckoutAction(expected = this.pendingSparseCheckoutReview()): Promise<void> {
    const review = this.pendingSparseCheckoutReview();
    if (!review || review !== expected || !this.ownsCheckoutVisitReview(review) || this.git.busy()) return;
    if (review.action === 'disable') await this.git.disableSparseCheckout();
    else await this.git.setSparseCheckout([...review.paths], review.sparseIndex);
    if (this.pendingSparseCheckoutReview() !== review || !this.ownsCheckoutVisitReview(review)) return;
    this.closeSparseCheckoutConfirmation(true, review);
    if (review.action === 'set' && !this.git.error()) this.loadSparseCheckoutDraft();
  }

  protected async reapplySparseCheckout(): Promise<void> {
    this.toolbarOverlays.close('sparseCheckout');
    await this.git.reapplySparseCheckout();
  }

  private loadSparseCheckoutDraft(): void {
    const sparse = this.git.repository()?.sparseCheckout;
    this.sparseCheckoutPaths.set(sparse?.paths.join('\n') ?? '');
    this.sparseCheckoutIndex.set(sparse?.enabled ? sparse.sparseIndex : true);
  }

  protected handleAutoFetchStatus(): void {
    if (this.git.incomingRepositoryLinksPending()) { this.openIncomingLinks(); return; }
    const repoId = this.git.activeRepositoryId();
    if (repoId && this.git.repositoryLinkPolicies()[repoId]?.autoFetchPaused) void this.git.resumeRepositoryLinkAutoFetch();
    else void this.runAutoFetchNow();
  }

  protected openIncomingLinks(returnFocus: HTMLElement | null = null): void {
    if (this.git.busy() || !this.git.incomingRepositoryLinksReady() || [...document.querySelectorAll<HTMLElement>('[aria-modal="true"], [role="alertdialog"]')].some(element => element.getClientRects().length > 0 && !(element.closest('gk-command-palette') && !this.commandPaletteOpen()))) return;
    const opener = returnFocus ?? this.captureDialogOpener();
    this.closeContextMenu();
    this.repositoryLinkDialog.set({ mode: 'inbox', returnFocus: opener });
    void this.git.refreshIncomingRepositoryLinks();
  }

  protected openRepositoryLink(returnFocus: HTMLElement | null = null): void {
    this.repositoryLinkDialog.set({ mode: 'open', returnFocus: returnFocus ?? this.captureDialogOpener() });
  }

  protected shareRepositoryFromTab(): void {
    const menu = this.repositoryTabMenu();
    if (!menu) return;
    const returnFocus = this.repositoryTabMenuReturnFocus;
    this.dismissRepositoryTabMenu();
    this.repositoryLinkDialog.set({ mode: 'share', repoId: menu.repoId, target: { kind: 'repository' }, returnFocus });
  }

  protected shareRepositoryContext(): void {
    const menu = this.contextMenu();
    const repoId = this.git.activeRepositoryId();
    if (!menu || !repoId || (menu.kind === 'commit' && menu.oids.length !== 1)) return;
    const returnFocus = this.contextMenuReturnFocus;
    this.actionOverlays.close('context');
    const target = menu.kind === 'commit' ? { kind: 'commit' as const, oid: menu.oid }
      : { kind: 'reference' as const, reference: `refs/${menu.kind === 'tag' ? 'tags' : menu.kind === 'remote' ? 'remotes' : 'heads'}/${menu.label}` };
    this.repositoryLinkDialog.set({ mode: 'share', repoId, target, returnFocus });
  }

  protected closeRepositoryLink(): void {
    const request = this.repositoryLinkDialog();
    this.repositoryLinkDialog.set(null);
    setTimeout(() => { if (!this.repositoryLinkDialog()) (request?.returnFocus?.isConnected ? request.returnFocus : document.querySelector<HTMLElement>('.workspace-toggle'))?.focus({ preventScroll: true }); });
  }

  protected finishRepositoryLink(oid: string | null): void {
    this.finishRepositoryCreation();
    if (oid) this.selectCommit(oid);
  }

  protected async runAutoFetchNow(): Promise<void> {
    if (!this.fetchAllUnavailableReason()) await this.git.remote('fetch_repository');
  }

  protected openFetchOptions(returnFocus: HTMLElement | null = null): void {
    const owner = this.captureRepositoryEditorOwner();
    if (!owner || this.git.busy()) return;
    const opener = returnFocus ?? document.querySelector<HTMLButtonElement>('button[aria-label="Pull options"]');
    this.toolbarOverlays.close('pull');
    this.fetchRequest.set({ ...owner, repositoryVisit: this.git.activeRepositoryReadScope(), returnFocus: opener });
  }

  protected fixedFetchTarget(menu: ContextMenuState): FetchDialogRequest['fixedBranch'] {
    if (menu.kind !== 'remote' || this.contextMenu() !== menu || this.git.busy()
      || menu.repositoryVisit !== this.git.activeRepositoryReadScope()) return undefined;
    const remotes = this.git.repository()?.remotes ?? [];
    const remote = remotes.find(candidate => candidate.name === this.remoteLocationName(menu.label));
    const branch = this.remoteBranchLabel(menu.label);
    return remote && menu.label === `${remote.name}/${branch}` && branch && branch !== 'HEAD' && !branch.startsWith('refs/')
      ? { remote: remote.name, branch, fetchUrl: remote.fetchUrl } : undefined;
  }

  protected openContextFetchBranch(menu: ContextMenuState): void {
    const fixedBranch = this.fixedFetchTarget(menu);
    const owner = this.captureRepositoryEditorOwner();
    if (!fixedBranch || !owner) return;
    const returnFocus = this.captureSecondaryConfirmationOpener(this.contextMenuReturnFocus);
    this.dismissGraphActionMenu();
    this.git.dismissError();
    this.fetchRequest.set({ ...owner, repositoryVisit: this.git.activeRepositoryReadScope(), returnFocus, fixedBranch });
  }

  protected contextShallowBoundary(menu: ContextMenuState): boolean {
    return menu.kind === 'commit' && menu.oids.length === 1 && this.contextMenu() === menu
      && menu.repositoryVisit === this.git.activeRepositoryReadScope()
      && this.graphCommitByOid().get(menu.oid)?.shallowBoundary === true;
  }

  protected reviewContextHistoryDepth(menu: ContextMenuState): void {
    if (!this.contextShallowBoundary(menu) || this.git.busy() || !this.git.repository()?.remotes.length) return;
    const returnFocus = this.captureSecondaryConfirmationOpener(this.contextMenuReturnFocus);
    this.dismissGraphActionMenu();
    this.git.dismissError();
    this.openFetchOptions(returnFocus);
  }

  protected openFetchOptionsFromToolbar(): void {
    const returnFocus = this.toolbarMenuReturnFocus;
    this.closeToolbarMenus();
    this.openFetchOptions(returnFocus);
  }

  protected autoFetchStatusLabel(): string {
    const repositoryId = this.git.activeRepositoryId();
    if (!repositoryId) return 'Auto-fetch';
    if (this.git.incomingRepositoryLinksPending()) return 'Incoming links pending';
    if (this.git.repositoryLinkPolicies()[repositoryId]?.autoFetchPaused) return 'Auto-fetch paused';
    if (this.git.backgroundFetchRepositoryId() === repositoryId) return 'Fetching…';
    const failure = this.git.backgroundFetchErrors()[repositoryId];
    if (failure) return failure.requiresFetchAll ? 'Fetch paused' : 'Fetch failed';
    const timestamp = this.git.backgroundFetchLastAt()[repositoryId];
    if (timestamp) {
      return `Fetched ${new Intl.DateTimeFormat(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      }).format(timestamp)}`;
    }
    return `Auto-fetch ${this.autoFetchIntervalMinutes()}m`;
  }

  protected autoFetchStatusTitle(): string {
    if (this.git.incomingRepositoryLinksPending()) return 'Automatic fetch waits until incoming links are reviewed or dismissed. Click to open the incoming links.';
    const repositoryId = this.git.activeRepositoryId();
    if (repositoryId && this.git.repositoryLinkPolicies()[repositoryId]?.autoFetchPaused) return 'Automatic fetch is paused for this link session. Click to resume your configured schedule.';
    const error = repositoryId ? this.git.backgroundFetchErrors()[repositoryId] : null;
    if (error) return `${error.requiresFetchAll ? 'Automatic fetch is paused' : 'Automatic fetch failed'}: ${error.message} Click to retry Fetch All.`;
    const timestamp = repositoryId ? this.git.backgroundFetchLastAt()[repositoryId] : null;
    if (timestamp) {
      return `Remote references last fetched at ${new Date(timestamp).toLocaleTimeString()}. Click to fetch now.`;
    }
    return `Fetch remote references every ${this.autoFetchIntervalMinutes()} minutes. Click to fetch now.`;
  }

  protected fetchMenuDetail(): string {
    const repositoryId = this.git.activeRepositoryId();
    if (!repositoryId) return 'Download remote references';
    if (this.git.backgroundFetchRepositoryId() === repositoryId) return 'Updating remote references';
    const failure = this.git.backgroundFetchErrors()[repositoryId];
    if (failure) return failure.requiresFetchAll ? 'Automatic fetch paused · retry Fetch All' : 'Last fetch failed · click to retry';
    const timestamp = this.git.backgroundFetchLastAt()[repositoryId];
    if (!timestamp) return 'Remote references not fetched this session';
    return `Last fetched at ${new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    }).format(timestamp)}`;
  }

  protected setTerminalPreference(
    preference: 'font-family' | 'font-size' | 'line-height' | 'cursor-style',
    value: string | number,
  ): void {
    if (preference === 'font-family') this.terminalFontFamily.set(String(value));
    else if (preference === 'font-size') this.terminalFontSize.set(Number(value));
    else if (preference === 'line-height') this.terminalLineHeight.set(Number(value));
    else this.terminalCursorStyle.set(value as TerminalCursorStyle);
    try {
      localStorage.setItem(`git-khronos.terminal.${preference}`, String(value));
    } catch {
      // Terminal preferences remain active for this session.
    }
  }

  protected setDiffPreference(
    preference: 'font-size' | 'tab-size' | 'word-wrap',
    value: number | boolean,
  ): void {
    if (preference === 'font-size') {
      const size = Number(value);
      if (![11, 12, 13, 14, 16].includes(size)) return;
      this.diffFontSize.set(size);
    } else if (preference === 'tab-size') {
      const size = Number(value);
      if (![2, 4, 8].includes(size)) return;
      this.diffTabSize.set(size);
    } else {
      this.diffWordWrap.set(Boolean(value));
    }
    try {
      localStorage.setItem(`git-khronos.diff.${preference}`, String(value));
    } catch {
      // Diff preferences remain active for this session.
    }
  }

  protected openReferencePaneMenu(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.prepareActionMenu('sidebar-context');
    this.actionOverlays.close('context');
    this.actionOverlays.close('stash');
    this.actionOverlays.close('file');
    this.actionOverlays.close('commitFile');
    this.actionOverlays.close('worktree');
    this.actionOverlays.close('submodule');
    this.actionOverlays.close('remoteGroup');
    this.sidebarContextMenuReturnFocus = this.sidebarMenuReturnTarget(event, '.heading-toggle');
    const preferredPosition = { x: event.clientX, y: event.clientY };
    this.actionOverlays.open({ kind: 'referencePane', value: {
      x: Math.max(VIEWPORT_MENU_GUTTER, Math.min(preferredPosition.x, window.innerWidth - 230)),
      y: Math.max(VIEWPORT_MENU_GUTTER, Math.min(preferredPosition.y, window.innerHeight - 285)),
    } }, this.sidebarContextMenuReturnFocus);
    this.settleSidebarContextMenuPosition('reference', 'reference', preferredPosition);
  }

  protected referencePaneVisible(pane: ReferencePane): boolean {
    return this.referencePaneVisibility()[pane];
  }

  protected toggleReferencePane(pane: ReferencePane): void {
    const visible = !this.referencePaneVisibility()[pane];
    if (!visible && this.maximizedReferenceSection() === pane) {
      this.maximizeReferenceSection(pane);
    }
    this.referencePaneVisibility.update((panes) => ({ ...panes, [pane]: visible }));
    if (visible && pane === 'submodules') this.submodulesOpen.set(true);
    try {
      const storageName = pane === 'pullRequests' ? 'pull-requests' : pane;
      localStorage.setItem(`git-khronos.ui.pane-${storageName}`, String(visible));
    } catch {
      // Pane visibility remains active for this session.
    }
  }

  protected async openWorktree(path: string): Promise<void> {
    await this.openRepositoryPath(path);
  }

  protected readonly openWorkspaceRepository = (path: string, replacement?: SavedRepositoryReplacement) =>
    this.openRepositoryPath(path, replacement);
  protected readonly closeWorkspaceRepositories = (request: WorkspaceTabsCloseRequest): boolean => {
    if (this.git.busy() || !request.tabs.length || request.workspaceId !== this.git.activeWorkspaceId()
      || request.scope !== this.git.activeRepositoryReadScope()) return false;
    const openPaths = new Map(this.git.repositories().map(repository => [repository.id, repository.path]));
    const selected = new Set(request.tabs.map(tab => tab.id));
    if (selected.size !== request.tabs.length || request.tabs.some(tab => openPaths.get(tab.id) !== tab.path)) return false;
    const active = this.git.activeRepositoryId();
    // Do not activate another tab that is about to be closed.
    for (const id of selected) if (id !== active) this.closeRepository(id);
    if (active && selected.has(active)) this.closeRepository(active);
    return true;
  };

  protected async openRepositoryPath(path: string, replacement?: SavedRepositoryReplacement, owner?: () => boolean): Promise<OpenRepositoryResult> {
    if (owner && !owner()) return { status: 'cancelled', error: null };
    const current = this.git.repository();
    if (!replacement && path === current?.path) return { status: 'success', repositoryId: current.id, path };
    return this.openRepositoryWithDraft(() => this.git.openRepository(path, replacement, owner));
  }

  private async openRepositoryWithDraft(open: () => Promise<OpenRepositoryResult>): Promise<OpenRepositoryResult> {
    const workspaceId = this.git.activeWorkspaceId();
    this.saveCommitDraft();
    const opened = await open();
    const active = this.git.repository();
    // A background read can report its own error while this open succeeds.
    if (opened.status === 'success' && workspaceId === this.git.activeWorkspaceId()
      && active?.id === opened.repositoryId && active.path === opened.path) {
      this.syncOpenTerminalToActiveRepository();
      this.restoreCommitDraft();
      this.selectWip();
      this.loadGraphPreferences();
    }
    return opened;
  }

  protected async selectWorktreeWip(worktree: Worktree): Promise<void> {
    if (worktree.current) {
      this.openWorkingDirectory();
      return;
    }
    await this.openWorktree(worktree.path);
  }

  protected selectWorktreeGraphRow(worktree: Worktree, event?: MouseEvent): void {
    if (worktree.current) {
      if ((event?.ctrlKey || event?.metaKey) && this.selectedCommits().length === 1) {
        this.startWorkingTreeComparison(this.selectedCommits()[0]);
        return;
      }
      this.openWorkingDirectory();
      return;
    }
    if (this.commitMessageEditing()) this.cancelCommitMessageEdit();
    this.clearPanelFileSelection();
    this.selectedWorktreePath.set(worktree.path);
    this.selectedCommit.set(null);
    this.selectedCommits.set([]);
    this.commitSelectionAnchor.set(null);
    this.changesOpen.set(false);
    this.closeDiffViewer();
    this.setPanelVisibility('commit-panel', true);
  }

  protected handleWorktreeGraphRowKeydown(event: KeyboardEvent, worktree: Worktree): void {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.selectWorktreeGraphRow(worktree);
      return;
    }

    if (!['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) {
      return;
    }

    const worktrees = this.worktreeWipRows();
    const commits = this.visibleGraphRows();
    const currentIndex = worktrees.findIndex((row) => row.worktree.path === worktree.path);
    const rowCount = worktrees.length + commits.length;
    if (currentIndex < 0 || !rowCount) return;

    const arrow = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    const range = matchesShortcut('selectCommitRange', event);
    const boundary = matchesShortcut('firstCommit', event, this.shortcutPlatform)
      || matchesShortcut('lastCommit', event, this.shortcutPlatform);
    if (arrow && !range && !boundary && (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)) return;
    const pageSize = Math.max(1, Math.floor(this.graphViewportHeight() / COMMIT_ROW_HEIGHT) - 1);
    let nextIndex = currentIndex;
    if (event.key === 'ArrowDown') nextIndex = Math.min(rowCount - 1, currentIndex + 1);
    else if (event.key === 'ArrowUp') nextIndex = Math.max(0, currentIndex - 1);
    else if (event.key === 'PageDown') nextIndex = Math.min(rowCount - 1, currentIndex + pageSize);
    else if (event.key === 'PageUp') nextIndex = Math.max(0, currentIndex - pageSize);
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = rowCount - 1;
    if (nextIndex === currentIndex) return;

    event.preventDefault();
    event.stopPropagation();
    if (nextIndex < worktrees.length) {
      const nextWorktree = worktrees[nextIndex].worktree;
      this.selectWorktreeGraphRow(nextWorktree);
      queueMicrotask(() => {
        const nextRow = Array.from(
          this.commitListElement?.querySelectorAll<HTMLElement>('.wip-row[data-graph-row]') ?? [],
        )[nextIndex];
        nextRow?.scrollIntoView({ block: 'nearest' });
        nextRow?.focus({ preventScroll: true });
      });
      return;
    }

    const nextCommit = commits[nextIndex - worktrees.length];
    if (!nextCommit) return;
    this.selectCommit(nextCommit.commit.oid);
    this.scrollGraphCommitIntoView(nextCommit.commit.oid, 'nearest');
    queueMicrotask(() => requestAnimationFrame(() => {
      this.commitListElement
        ?.querySelector<HTMLElement>(`[data-commit-oid="${nextCommit.commit.oid}"]`)
        ?.focus({ preventScroll: true });
    }));
  }

  protected openWorktreeDialog(returnFocus?: HTMLElement | null): void {
    const owner = this.captureRepositoryEditorOwner();
    if (!owner) return;
    this.worktreeEditorOwner.set(owner);
    const repository = this.git.repository();
    if (!repository) return;
    this.worktreeDialogOpener = this.captureDialogOpener(returnFocus);
    const existing = new Set(repository.branches.filter((branch) => !branch.remote).map((branch) => branch.name));
    let index = repository.worktrees.length + 1;
    let branch = `worktree/branch-${index}`;
    while (existing.has(branch)) branch = `worktree/branch-${++index}`;
    const parent = repository.path.replace(/[\\/][^\\/]+$/, '') || repository.path;
    this.worktreeCreationSource.set(null);
    this.worktreeBranch.set(branch);
    this.worktreeBase.set(repository.status.branch ?? repository.headOid ?? 'HEAD');
    this.worktreeParent.set(parent);
    this.worktreeFolder.set(`${repository.name}-${branch.replace(/[^a-zA-Z0-9._-]+/g, '-')}`);
    this.worktreeHandoff.set('none');
    this.worktreeDialogOpen.set(true);
  }

  protected contextBranchAvailable(): boolean {
    const menu = this.contextMenu();
    const repository = this.git.repository();
    if (!menu || menu.kind !== 'branch' || !repository || menu.repositoryId !== repository.id) return false;
    const branch = repository.branches.find((candidate) => !candidate.remote && candidate.name === menu.label);
    return !!branch
      && !branch.current
      && !repository.worktrees.some((worktree) => worktree.branch === branch.name);
  }

  protected openContextWorktreeDialog(): void {
    const menu = this.contextMenu();
    const repository = this.git.repository();
    if (!menu || menu.kind !== 'branch' || !repository || !this.contextBranchAvailable()) return;
    const owner: RepositoryEditorOwner = { repositoryId: repository.id, repositoryPath: repository.path };
    this.worktreeEditorOwner.set(owner);
    this.worktreeDialogOpener = this.contextMenuReturnFocus ?? this.captureDialogOpener();
    const parent = repository.path.replace(/[\\/][^\\/]+$/, '') || repository.path;
    this.actionOverlays.close('context');
    this.worktreeCreationSource.set(menu.label);
    this.worktreeBranch.set(menu.label);
    this.worktreeBase.set(menu.label);
    this.worktreeParent.set(parent);
    this.worktreeFolder.set(`${repository.name}-${menu.label.replace(/[^a-zA-Z0-9._-]+/g, '-')}`);
    this.worktreeHandoff.set('none');
    this.worktreeDialogOpen.set(true);
  }

  protected closeWorktreeDialog(restoreFocus = true, expectedOwner = this.worktreeEditorOwner()): void {
    if (this.worktreeEditorOwner() !== expectedOwner) return;
    this.worktreeEditorOwner.set(null);
    const opener = this.worktreeDialogOpener;
    this.worktreeDialogOpen.set(false);
    this.worktreeDialogOpener = null;
    if (restoreFocus && opener) {
      const visit = this.git.activeRepositoryReadScope();
      const previousFocus = document.activeElement;
      afterNextRender(() => {
        if (this.git.activeRepositoryReadScope() !== visit || this.repositorySetupRequest()
          || this.hasVisibleModal() || !this.focusStillUnclaimed(previousFocus)) return;
        const target = opener.closest('#repository-reference-panel') && !this.sidebarVisible()
          ? this.responsiveSidebarToggle()?.nativeElement : opener;
        if (target?.isConnected && target.getClientRects().length && !target.closest('[inert]')) {
          target.focus({ preventScroll: true });
        }
      }, { injector: this.injector });
    }
  }

  protected async chooseWorktreeParent(expectedOwner = this.worktreeEditorOwner()): Promise<void> {
    const owner = this.worktreeEditorOwner();
    if (owner !== expectedOwner || !owner || !this.ownsRepositoryScope(owner) || this.git.busy()) return;
    const selected = await this.git.chooseDirectory('Choose a parent folder for the worktree');
    if (selected && this.worktreeEditorOwner() === owner && this.ownsRepositoryScope(owner) && !this.git.busy()) {
      this.worktreeParent.set(selected);
    }
  }

  protected async submitWorktree(expectedOwner = this.worktreeEditorOwner()): Promise<void> {
    const owner = this.worktreeEditorOwner();
    if (owner !== expectedOwner || !owner || !this.ownsRepositoryScope(owner) || !this.worktreeDialogOpen() || this.git.busy()) return;
    const branch = this.worktreeBranch().trim();
    const source = this.worktreeCreationSource();
    if (!branch || (!source && !this.worktreeBase()) || !this.worktreeParent() || !this.worktreeFolder().trim()) return;
    const openTerminal = !source && this.worktreeHandoff() === 'terminal';
    const created = source
      ? await this.git.createWorktreeForBranch(
        this.worktreeParent(),
        this.worktreeFolder().trim(),
        source,
      )
      : await this.git.createWorktree(
        this.worktreeParent(),
        this.worktreeFolder().trim(),
        branch,
        this.worktreeBase(),
      );
    if (!created || this.worktreeEditorOwner() !== owner || !this.ownsRepositoryScope(owner)) return;
    const worktree = this.git.repository()?.worktrees.find((candidate) => candidate.branch === (source ?? branch));
    this.closeWorktreeDialog(false);
    if (worktree) {
      await this.openWorktree(worktree.path);
      const repositoryId = this.git.activeRepositoryId();
      if (openTerminal && repositoryId && this.git.repository()?.path === worktree.path && !this.git.error()) {
        this.showTerminalForRepository(repositoryId);
      }
    }
  }

  protected toggleWorktreeMenu(event: MouseEvent, path: string): void {
    event.stopPropagation();
    const opening = this.worktreeMenuPath() !== path;
    this.prepareActionMenu('sidebar');
    this.sidebarActionMenuReturnFocus = opening && event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : null;
    this.actionOverlays.close('submodule');
    this.setSidebarActionMenu('worktree', opening ? path : null);
    if (opening) this.focusSidebarActionMenu(event);
  }

  protected openWorktreeMenu(event: MouseEvent, path: string): void {
    event.preventDefault();
    event.stopPropagation();
    this.prepareActionMenu('sidebar');
    this.sidebarActionMenuReturnFocus = this.sidebarMenuReturnTarget(event, '.worktree-list-main');
    this.actionOverlays.close('submodule');
    this.setSidebarActionMenu('worktree', path);
    this.focusSidebarActionMenu(event);
  }

  protected openWorktreeMove(worktree: Worktree): void {
    const owner = this.captureRepositoryEditorOwner();
    if (!owner || this.git.busy() || worktree.current || worktree.locked || worktree.prunable || this.isWorktreeOpen(worktree.path)) return;
    const returnFocus = this.sidebarActionMenuReturnFocus;
    this.actionOverlays.close('worktree');
    this.worktreeMoveRequest.set({ ...owner, worktree, returnFocus });
  }

  protected openWorktreeLock(worktree: Worktree): void {
    const owner = this.captureRepositoryEditorOwner();
    if (!owner || this.git.busy() || worktree.current || worktree.locked || worktree.prunable
      || !this.git.repository()?.worktrees.some(candidate => candidate.path === worktree.path)) return;
    const returnFocus = this.sidebarActionMenuReturnFocus;
    this.actionOverlays.close('worktree');
    this.worktreeLockRequest.set({ ...owner, scope: this.git.activeRepositoryReadScope(), worktree, returnFocus });
  }

  protected openWorktreeRepair(worktree: Worktree): void {
    const owner = this.captureRepositoryEditorOwner();
    if (!owner || this.git.busy() || worktree.current || worktree.locked || this.isWorktreeOpen(worktree.path)) return;
    const returnFocus = this.sidebarActionMenuReturnFocus;
    this.actionOverlays.close('worktree');
    this.worktreeMoveRequest.set({ ...owner, worktree, returnFocus, repair: true });
  }

  protected openWorktreeRegistrationReview(submodules?: boolean, returnFocus?: HTMLElement | null, submoduleTarget?: SubmoduleReviewTarget): void {
    const repositoryId = this.git.activeRepositoryId();
    if (!repositoryId || this.git.busy()) return;
    const opener = returnFocus
      ?? this.sidebarActionMenuReturnFocus
      ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    this.actionOverlays.close('worktree');
    this.actionOverlays.close('submodule');
    this.worktreeRegistrationRequest.set({
      repositoryId, scope: this.git.activeRepositoryReadScope(), returnFocus: opener, submodules, submoduleTarget,
    });
  }

  protected openLfsTracking(): void {
    const repositoryId = this.git.activeRepositoryId();
    if (!repositoryId || this.git.busy()) return;
    this.lfsTrackingRequest.set({
      repositoryId, scope: this.git.activeRepositoryReadScope(), returnFocus: this.captureDialogOpener(),
    });
  }

  protected closeLfsTrackingLoader(request = this.lfsTrackingRequest()): void {
    if (!request || this.lfsTrackingRequest() !== request) return;
    const outgoing = document.activeElement?.closest('gk-lfs-tracking-dialog, .confirmation-dialog') ?? null;
    this.lfsTrackingRequest.set(null);
    this.restoreScopedReviewFocus(request, outgoing, () => !!this.lfsTrackingRequest());
  }

  protected closeWorktreeRegistrationLoader(request = this.worktreeRegistrationRequest()): void {
    if (!request || this.worktreeRegistrationRequest() !== request) return;
    const outgoing = document.activeElement?.closest('gk-worktree-registration-dialog, .confirmation-dialog') ?? null;
    this.worktreeRegistrationRequest.set(null);
    this.restoreScopedReviewFocus(request, outgoing, () => !!this.worktreeRegistrationRequest());
  }

  protected closeDeferredGitAction(lease = this.deferredGitActionLease()): void {
    if (!this.ownsDeferredGitActionLease(lease)) return;
    if (lease.reference) this.closeReferenceAction(lease.reference);
    else if (lease.fetch) this.closeFetchOptions(lease.fetch);
    else if (lease.worktree) this.closeWorktreeMove(lease.worktree);
    else if (lease.stash) this.closeStashDialog(lease.stash);
  }

  protected handleReferenceLoaderKey(event: KeyboardEvent, kind: 'documentation' | 'worktree' | 'action' | 'history'): void {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      if (kind === 'documentation') this.documentation.close();
      else if (kind === 'action') this.closeDeferredGitAction();
      else if (kind === 'history') this.closeHistorySearchLoader();
      else this.closeWorktreeRegistrationLoader();
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      (event.currentTarget as HTMLElement).querySelector<HTMLButtonElement>('button')?.focus();
    }
  }

  private repositoryConfirmationLease(): RepositoryConfirmationLease {
    return { remote: this.remoteRemovalOwner(), sparse: this.pendingSparseCheckoutReview(),
      worktree: this.pendingWorktreeAction(), force: this.pendingForcePush(), publish: this.pendingPublishBranch() };
  }

  protected closeRepositoryConfirmation(lease = this.repositoryConfirmationLease()): void {
    if (this.pendingRemoteRemoval()) this.closeRemoteRemoval(true, lease.remote);
    else if (this.pendingSparseCheckoutAction()) this.closeSparseCheckoutConfirmation(true, lease.sparse);
    else if (this.pendingWorktreeAction()) this.closeWorktreeRemoval(true, lease.worktree);
    else if (this.pendingForcePush()) this.closeForcePush(true, lease.force);
    else this.closePublishBranch(true, lease.publish);
  }

  protected handleConfirmationLoaderKey(event: KeyboardEvent, lease = this.repositoryConfirmationLease()): void {
    if (!this.pendingRemoteRemoval() && !this.pendingSparseCheckoutAction() && !this.pendingWorktreeAction()
      && !this.pendingForcePush() && !this.pendingPublishBranch()) return;
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); this.closeRepositoryConfirmation(lease); }
    if (event.key === 'Tab') { event.preventDefault(); this.confirmationLoaderClose()?.nativeElement.focus(); }
  }

  protected handleLfsLoaderKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') { event.preventDefault(); this.closeLfsTrackingLoader(); }
    if (event.key === 'Tab') {
      event.preventDefault();
      (event.currentTarget as HTMLElement).querySelector<HTMLButtonElement>('button')?.focus();
    }
  }

  protected openSubmoduleDialog(returnFocus?: HTMLElement | null): void {
    const owner = this.captureRepositoryEditorOwner();
    if (!owner) return;
    this.submoduleEditorOwner.set(owner);
    this.submoduleDialogOpener = this.captureDialogOpener(returnFocus);
    this.submoduleUrl.set('');
    this.submodulePath.set('');
    this.submoduleDialogOpen.set(true);
  }

  protected closeSubmoduleDialog(restoreFocus = true, expectedOwner = this.submoduleEditorOwner()): void {
    if (this.submoduleEditorOwner() !== expectedOwner) return;
    this.submoduleEditorOwner.set(null);
    const opener = this.submoduleDialogOpener;
    this.submoduleDialogOpen.set(false);
    this.submoduleDialogOpener = null;
    if (restoreFocus) this.restoreDialogFocus(opener);
  }

  protected openAddRemoteDialog(returnFocus?: HTMLElement | null): void {
    const owner = this.captureRepositoryEditorOwner();
    if (!owner) return;
    this.remoteEditorOwner.set(owner);
    this.remoteDialogOpener = this.captureRemoteDialogOpener(returnFocus);
    const hasOrigin = this.git.repository()?.remotes.some((remote) => remote.name === 'origin');
    this.remoteName.set(hasOrigin ? '' : 'origin');
    this.remoteDialogOriginalName.set('');
    this.remoteUrl.set('');
    this.remotePushUrl.set('');
    this.initialRemotePushUrl = '';
    this.remoteDialogIcon.set('remote');
    this.remoteDialog.set('add');
  }

  protected openEditRemoteDialog(remote: Remote, returnFocus?: HTMLElement | null): void {
    const owner = this.captureRepositoryEditorOwner();
    if (!owner) return;
    this.remoteEditorOwner.set(owner);
    this.remoteDialogOpener = this.captureRemoteDialogOpener(returnFocus);
    this.remoteName.set(remote.name);
    this.remoteDialogOriginalName.set(remote.name);
    this.remoteUrl.set(remote.fetchUrl);
    this.remotePushUrl.set(remote.pushUrl === remote.fetchUrl ? '' : remote.pushUrl);
    this.initialRemotePushUrl = this.remotePushUrl();
    this.remoteDialogIcon.set(this.remoteIcon(remote.name));
    this.remoteDialog.set('edit');
  }

  protected closeRemoteDialog(restoreFocus = true, expectedOwner = this.remoteEditorOwner()): void {
    if (this.remoteEditorOwner() !== expectedOwner) return;
    this.remoteEditorOwner.set(null);
    const opener = this.remoteDialogOpener;
    this.remoteDialog.set(null);
    this.remoteDialogOpener = null;
    if (restoreFocus) this.restoreDialogFocus(opener);
  }

  protected editedRemotePushUrl(): string {
    return this.git.repository()?.remotes.find((remote) => remote.name === this.remoteDialogOriginalName())?.pushUrl
      || 'the fetch URL';
  }

  protected async submitRemote(expectedOwner = this.remoteEditorOwner()): Promise<void> {
    const owner = this.remoteEditorOwner();
    if (owner !== expectedOwner || !owner || !this.ownsRepositoryScope(owner)) return;
    const mode = this.remoteDialog();
    const name = this.remoteName().trim();
    const url = this.remoteUrl().trim();
    if (!mode || !name || !url || this.remoteNameTaken() || this.git.busy()) return;
    const previousName = mode === 'edit' ? this.remoteDialogOriginalName() : null;
    const renaming = !!previousName && previousName !== name;
    const icon = this.remoteDialogIcon();
    const previousRemoteBranches = renaming
      ? this.git.repository()?.branches
        .filter((branch) => branch.remote && this.remoteLocationName(branch.name) === previousName)
        .map((branch) => branch.fullName) ?? []
      : [];
    if (!renaming) this.setRemoteIcon(name, icon);
    const repositoryId = this.git.activeRepositoryId();
    const pushUrl = this.remotePushUrl().trim();
    if (renaming || pushUrl !== this.initialRemotePushUrl) {
      await this.git.configureRemote(name, url, pushUrl || null, pushUrl !== this.initialRemotePushUrl,
        mode === 'add', previousName);
    } else if (mode === 'add') await this.git.addRemote(name, url);
    else await this.git.setRemoteUrl(name, url);
    if (repositoryId !== this.git.activeRepositoryId() || !this.ownsRepositoryScope(owner)) return;
    const sameReview = this.remoteEditorOwner() === owner && !!this.remoteDialog();
    if (renaming) {
      // A rename may succeed even when a later URL update fails, so follow the
      // refreshed snapshot rather than the reported outcome.
      const remotes = this.git.repository()?.remotes ?? [];
      const renamed = remotes.some((remote) => remote.name === name)
        && !remotes.some((remote) => remote.name === previousName);
      if (renamed) {
        this.renameRemoteUiState(previousName, name, previousRemoteBranches);
        if (sameReview) this.remoteDialogOriginalName.set(name);
      }
      this.setRemoteIcon(renamed ? name : previousName, icon);
    }
    if (!sameReview) return;
    if (mode === 'add' && this.git.repository()?.remotes.some(remote => remote.name === name)) {
      this.remoteDialogOriginalName.set(name);
      this.remoteDialog.set('edit');
    }
    if (!this.git.error()) {
      this.closeRemoteDialog();
      this.remoteBranchesOpen.set(true);
    }
  }

  /** Moves per-remote preferences stored under a remote's name to its new name. */
  private renameRemoteUiState(previousName: string, name: string, previousRemoteBranches: string[]): void {
    const icons = { ...this.remoteLocationIcons() };
    if (previousName in icons) {
      icons[name] = icons[previousName];
      delete icons[previousName];
      this.remoteLocationIcons.set(icons);
      try {
        localStorage.setItem(this.graphPreferenceKey('remote-icons'), JSON.stringify(icons));
      } catch {
        // Remote icon choices remain available for this session.
      }
    }
    if (this.collapsedRemoteLocations().includes(previousName)) {
      this.collapsedRemoteLocations.update((collapsed) => [...new Set(collapsed
        .map((remote) => remote === previousName ? name : remote))]);
      this.storeCollapsedRemoteLocations();
    }
    if (this.selectedRemoteName() === previousName) this.selectToolbarRemote(name);
    const branches = new Set(previousRemoteBranches);
    const prefix = graphFilterRef(previousName + '/', true);
    this.remapReferenceFilters(ref => branches.has(ref)
      ? graphFilterRef(name + '/' + ref.slice(prefix.length), true) : ref);
  }

  protected requestRemoteRemoval(expectedOwner = this.remoteEditorOwner()): void {
    const owner = this.remoteEditorOwner();
    if (owner !== expectedOwner || !owner || !this.ownsRepositoryScope(owner) || !this.remoteDialog() || this.git.busy()) return;
    const name = this.remoteDialogOriginalName();
    const remote = this.git.repository()?.remotes.find((candidate) => candidate.name === name);
    if (!remote) return;
    const opener = this.remoteDialogOpener;
    this.closeRemoteDialog(false);
    this.remoteRemovalOwner.set({ ...owner, remote, returnFocus: opener, checkoutVisit: this.git.activeRepositoryReadScope() });
  }

  protected closeRemoteRemoval(restoreFocus = true, expectedOwner = this.remoteRemovalOwner()): void {
    if (this.remoteRemovalOwner() !== expectedOwner) return;
    this.remoteRemovalOwner.set(null);
    if (restoreFocus && expectedOwner && this.ownsCheckoutVisitReview(expectedOwner)) {
      this.restoreRepositoryReviewFocus(expectedOwner);
    }
  }

  protected async confirmRemoteRemoval(expectedOwner = this.remoteRemovalOwner()): Promise<void> {
    const owner = this.remoteRemovalOwner();
    if (!owner || owner !== expectedOwner || !this.ownsCheckoutVisitReview(owner) || this.git.busy()) return;
    this.closeRemoteRemoval(true, owner);
    await this.git.removeRemote(owner.remote.name);
  }

  protected async submitSubmodule(expectedOwner = this.submoduleEditorOwner()): Promise<void> {
    const owner = this.submoduleEditorOwner();
    if (owner !== expectedOwner || !owner || !this.ownsRepositoryScope(owner) || !this.submoduleDialogOpen() || this.git.busy()) return;
    const url = this.submoduleUrl().trim();
    const path = this.submodulePath().trim();
    if (!url || !path || this.git.busy()) return;
    if (await this.git.addSubmodule(url, path)
      && this.submoduleEditorOwner() === owner && this.ownsRepositoryScope(owner)) {
      this.closeSubmoduleDialog();
      this.showSubmodulePane();
    }
  }

  private showSubmodulePane(): void {
    this.referencePaneVisibility.update((panes) => ({ ...panes, submodules: true }));
    this.submodulesOpen.set(true);
    try {
      localStorage.setItem('git-khronos.ui.pane-submodules', 'true');
      localStorage.setItem('git-khronos.ui.section-submodules-open', 'true');
    } catch {
      // Submodule controls remain visible for this session.
    }
  }

  private captureDialogOpener(returnFocus?: HTMLElement | null): HTMLElement | null {
    return returnFocus === undefined && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : returnFocus ?? null;
  }

  private captureRemoteDialogOpener(returnFocus?: HTMLElement | null): HTMLElement | null {
    let opener = this.captureDialogOpener(returnFocus);
    if (opener?.closest('.toolbar-nav-menu')) opener = this.toolbarRemoteToggle()?.nativeElement ?? opener;
    if (opener?.closest('.confirmation-dialog')) {
      opener = document.querySelector<HTMLElement>('.toolbar-actions button[aria-label^="Publish"]') ?? opener;
    }
    return opener;
  }

  private captureSecondaryConfirmationOpener(returnFocus?: HTMLElement | null): HTMLElement | null {
    let opener = this.captureDialogOpener(returnFocus);
    if (opener?.closest('.workspace-menu')) opener = this.workspaceToggle()?.nativeElement ?? opener;
    if (opener?.closest('.toolbar-menu')) opener = this.toolbarMenuReturnFocus ?? opener;
    if (opener?.closest('.worktree-card-menu')) opener = this.sidebarActionMenuReturnFocus ?? opener;
    if (opener?.closest('.preferences-popover')) {
      opener = this.preferencesOpener ?? this.preferencesToggle()?.nativeElement ?? opener;
    }
    return opener;
  }

  private finishSecondaryConfirmation(restoreFocus = true): void {
    const opener = this.secondaryConfirmationOpener;
    this.secondaryConfirmationOpener = null;
    if (restoreFocus) this.restoreDialogFocus(opener);
  }

  private restoreDialogFocus(opener: HTMLElement | null): void {
    queueMicrotask(() => {
      if (opener?.isConnected) opener.focus();
    });
  }

  private hasVisibleModal(): boolean {
    return [...document.querySelectorAll<HTMLElement>('[aria-modal="true"], [role="alertdialog"]')]
      .some(dialog => dialog.getClientRects().length > 0 && getComputedStyle(dialog).visibility === 'visible');
  }

  private focusStillUnclaimed(previous: Element | null): boolean {
    return document.activeElement === previous || document.activeElement === document.body;
  }

  protected toggleSubmoduleMenu(event: MouseEvent, path: string): void {
    event.stopPropagation();
    const opening = this.submoduleMenuPath() !== path;
    this.prepareActionMenu('sidebar');
    this.sidebarActionMenuReturnFocus = opening && event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : null;
    this.actionOverlays.close('worktree');
    this.setSidebarActionMenu('submodule', opening ? path : null);
    if (opening) this.focusSidebarActionMenu(event);
  }

  protected openSubmoduleMenu(event: MouseEvent, path: string): void {
    event.preventDefault();
    event.stopPropagation();
    this.prepareActionMenu('sidebar');
    this.sidebarActionMenuReturnFocus = this.sidebarMenuReturnTarget(event, '.submodule-main');
    this.actionOverlays.close('worktree');
    this.setSidebarActionMenu('submodule', path);
    this.focusSidebarActionMenu(event);
  }

  protected runSidebarItemAction(view: SidebarItemActionsView, action: SidebarItemAction): void {
    const current = this.sidebarItemActionsView();
    if (!current) return;
    if (view !== current) {
      // A repository refresh can replace the snapshot before the menu renders it.
      // Carry only review openings across that gap, never an immediate unlock.
      if (current.menuOwner !== view.menuOwner || current.busy || view.busy
        || current.kind !== 'worktree' || view.kind !== 'worktree'
        || (action !== 'registrations' && (action !== 'toggle-lock' || view.item.locked || current.item.locked))) return;
      const before = view.item;
      const after = current.item;
      if (before.path !== after.path || before.oid !== after.oid || before.branch !== after.branch
        || before.current !== after.current || before.prunable !== after.prunable || before.locked !== after.locked) return;
    }
    view = current;
    if (action === 'copy-path' || (action === 'copy-url' && view.kind === 'submodule')) {
      const value = action === 'copy-url' && view.kind === 'submodule' ? view.item.url : view.item.path;
      this.dismissSidebarActionMenu(true);
      const generation = ++this.sidebarCopyGeneration;
      const scope = this.git.activeRepositoryReadScope();
      void this.copyText(value).then(copied => {
        if (generation !== this.sidebarCopyGeneration || scope !== this.git.activeRepositoryReadScope()) return;
        if (!copied) {
          this.git.error.set('Could not copy the sidebar item. Clipboard access is unavailable.');
        } else if (!this.git.busy()) {
          // A URL may contain credentials and paths may be private. Announce
          // what was copied, not the clipboard value.
          this.git.activity.set(action === 'copy-url' ? 'Copied submodule URL'
            : view.kind === 'worktree' ? 'Copied worktree path' : 'Copied submodule path');
        }
      });
      return;
    }
    if (view.kind === 'worktree') {
      const item = view.item;
      switch (action) {
        case 'open': this.dismissSidebarActionMenu(); void this.openWorktree(item.path); break;
        case 'move': this.openWorktreeMove(item); break;
        case 'repair': this.openWorktreeRepair(item); break;
        case 'registrations': this.openWorktreeRegistrationReview(); break;
        case 'toggle-lock':
          if (item.locked) void this.setWorktreeLocked(item);
          else this.openWorktreeLock(item);
          break;
        case 'remove': this.requestWorktreeRemoval(item, false); break;
        case 'remove-and-delete': this.requestWorktreeRemoval(item, true); break;
      }
      return;
    }
    switch (action) {
      case 'open': void this.openSubmodule(view.item); break;
      case 'initialize': this.reviewSubmoduleInitialization(view.item); break;
      case 'update': this.reviewSubmoduleUpdate(view.item); break;
      case 'registrations': this.openWorktreeRegistrationReview(true); break;
    }
  }

  protected async openSubmodule(submodule: Submodule, returnFocus?: HTMLElement): Promise<void> {
    this.actionOverlays.close('submodule');
    if (!submodule.initialized) {
      this.reviewSubmoduleInitialization(submodule, returnFocus);
      return;
    }
    await this.openRepositoryPath(submodule.absolutePath);
  }

  protected reviewSubmoduleInitialization(submodule: Submodule, returnFocus?: HTMLElement): void {
    this.openWorktreeRegistrationReview(true, returnFocus, { path: submodule.path, action: 'initialize' });
  }

  protected reviewSubmoduleUpdate(submodule: Submodule): void {
    this.openWorktreeRegistrationReview(true, undefined, { path: submodule.path, action: 'update' });
  }

  protected isWorktreeOpen(path: string): boolean {
    return this.git.repositories().some((repository) => repository.path === path);
  }

  protected async setWorktreeLocked(worktree: Worktree): Promise<void> {
    this.dismissSidebarActionMenu(true);
    await this.git.setWorktreeLocked(worktree.path, false);
  }

  protected requestWorktreeRemoval(worktree: Worktree, deleteBranch: boolean): void {
    const owner = this.captureRepositoryEditorOwner();
    if (!owner || !this.git.repository()?.worktrees.some(candidate => candidate.path === worktree.path)) return;
    const returnFocus = this.captureSecondaryConfirmationOpener(this.sidebarActionMenuReturnFocus);
    this.actionOverlays.close('worktree');
    this.sidebarActionMenuReturnFocus = null;
    this.forceWorktreeRemoval.set(false);
    this.pendingWorktreeAction.set({
      ...owner, returnFocus, checkoutVisit: this.git.activeRepositoryReadScope(),
      path: worktree.path,
      branch: worktree.branch,
      deleteBranch,
      changes: worktree.changes,
    });
  }

  protected closeWorktreeRemoval(restoreFocus = true, expected = this.pendingWorktreeAction()): void {
    if (this.pendingWorktreeAction() !== expected) return;
    this.pendingWorktreeAction.set(null);
    this.forceWorktreeRemoval.set(false);
    if (restoreFocus && expected && this.ownsCheckoutVisitReview(expected)) this.restoreRepositoryReviewFocus(expected);
  }

  protected setWorktreeRemovalForce(value: boolean, expected = this.pendingWorktreeAction()): void {
    if (!expected || this.pendingWorktreeAction() !== expected || !this.ownsCheckoutVisitReview(expected) || this.git.busy()) return;
    this.forceWorktreeRemoval.set(value);
  }

  protected async confirmWorktreeRemoval(expected = this.pendingWorktreeAction()): Promise<void> {
    const action = this.pendingWorktreeAction();
    if (!action || action !== expected || !this.ownsCheckoutVisitReview(action) || this.git.busy()) return;
    const force = action.changes > 0 && this.forceWorktreeRemoval();
    this.closeWorktreeRemoval(true, action);
    await this.git.removeWorktree(
      action.path,
      action.deleteBranch,
      force,
    );
  }

  protected setPanelVisibility(panel: 'left-panel' | 'commit-panel', visible: boolean, focusOpeningPanel = true): void {
    const focusResponsiveSidebar = panel === 'left-panel'
      && visible
      && !this.sidebarVisible()
      && this.responsiveSidebarMode;
    const focusFullWidthInspector = panel === 'commit-panel'
      && visible
      && focusOpeningPanel
      && !this.detailsVisible()
      && this.fullWidthInspectorMode();
    const restoreCommitPanelToggle = panel === 'commit-panel'
      && !visible
      && this.detailsVisible()
      && !!(document.activeElement as HTMLElement | null)?.closest('.detail-panel');
    const focusBeforeCommitPanelClose = restoreCommitPanelToggle ? document.activeElement : null;
    if (panel === 'left-panel') {
      this.sidebarVisible.set(visible);
      if (!this.responsiveSidebarMode) this.wideViewportSidebarVisible = visible;
    } else {
      this.detailsVisible.set(visible);
    }
    try {
      if (panel !== 'left-panel' || !this.responsiveSidebarMode) {
        localStorage.setItem(`git-khronos.ui.${panel}`, String(visible));
      }
    } catch {
      // Panel visibility remains active for this session.
    }
    if (focusResponsiveSidebar) {
      setTimeout(() => this.branchSearch()?.nativeElement.focus({ preventScroll: true }));
    } else if (focusFullWidthInspector) {
      setTimeout(() => this.commitPanelClose()?.nativeElement.focus({ preventScroll: true }));
    } else if (restoreCommitPanelToggle) {
      setTimeout(() => {
        if (document.activeElement !== focusBeforeCommitPanelClose && document.activeElement !== document.body) return;
        this.commitPanelToggle()?.nativeElement.focus({ preventScroll: true });
      });
    }
  }

  @HostListener('window:resize')
  protected handleResponsiveLayout(): void {
    this.finishResize();
    this.refreshAutoZoom();
    this.viewportWidth.set(window.innerWidth);
    this.syncDefaultGraphMetadataColumns();
    const fullWidthInspector = window.innerWidth <= FULL_WIDTH_INSPECTOR_BREAKPOINT;
    const enteringFullWidthInspector = fullWidthInspector
      && !this.fullWidthInspectorMode()
      && this.detailsVisible();
    this.fullWidthInspectorMode.set(fullWidthInspector);
    const canFocusInspector = () => !this.repositorySetupRequest()
      && !this.pendingHistoryAction() && !this.pendingStoredReferenceDelete() && !this.hasVisibleModal();
    if (enteringFullWidthInspector && canFocusInspector()) {
      const previousFocus = document.activeElement;
      const visit = this.git.activeRepositoryReadScope();
      afterNextRender(() => {
        // Resizing does not supersede an open dialog, a newer layout or user focus.
        if (window.innerWidth <= FULL_WIDTH_INSPECTOR_BREAKPOINT && this.historyInert()
          && this.git.activeRepositoryReadScope() === visit && this.focusStillUnclaimed(previousFocus)
          && canFocusInspector()) this.commitPanelClose()?.nativeElement.focus({ preventScroll: true });
      }, { injector: this.injector });
    }
    const activeRepositoryId = this.git.activeRepositoryId();
    if (activeRepositoryId) this.revealRepositoryTab(activeRepositoryId);
    requestAnimationFrame(() => this.updateRepositoryTabOverflow());
    const responsive = window.innerWidth <= RESPONSIVE_SIDEBAR_BREAKPOINT;
    if (responsive === this.responsiveSidebarMode) return;
    this.responsiveSidebarMode = responsive;
    this.sidebarVisible.set(responsive ? false : this.wideViewportSidebarVisible);
  }

  /** Focuses an element from a deferred view, waiting a few frames for its chunk to render. */
  private runWhenElementRendered<T extends HTMLElement>(
    resolve: () => T | undefined,
    onRendered: (element: T) => void,
    frames = 30,
    shouldContinue: () => boolean = () => true,
  ): void {
    if (!shouldContinue()) return;
    const element = resolve();
    if (element) onRendered(element);
    else if (frames > 0) {
      requestAnimationFrame(() => this.runWhenElementRendered(resolve, onRendered, frames - 1, shouldContinue));
    }
  }

  protected closeResponsiveSidebar(): void {
    this.setPanelVisibility('left-panel', false);
    setTimeout(() => this.responsiveSidebarToggle()?.nativeElement.focus({ preventScroll: true }));
  }

  protected setWorkingTreeViewMode(mode: WorkingTreeViewMode): void {
    this.workingTreeViewMode.set(mode);
    try {
      localStorage.setItem('git-khronos.ui.working-tree-view', mode);
    } catch {
      // The selected view remains active for this session.
    }
  }

  protected handleFileViewModeKeydown(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    const buttons = Array.from(
      (event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[data-file-view-mode]'),
    );
    if (!buttons.length) return;
    const current = Math.max(0, buttons.indexOf(document.activeElement as HTMLButtonElement));
    let next = current;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = buttons.length - 1;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (current - 1 + buttons.length) % buttons.length;
    else next = (current + 1) % buttons.length;
    const mode = buttons[next].dataset['fileViewMode'];
    if (mode !== 'path' && mode !== 'tree') return;
    event.preventDefault();
    event.stopPropagation();
    this.setWorkingTreeViewMode(mode);
    buttons[next].focus();
  }

  protected toggleWorkingTreeSort(): void {
    const ascending = !this.workingTreeSortAscending();
    this.workingTreeSortAscending.set(ascending);
    try {
      localStorage.setItem('git-khronos.ui.working-tree-sort-ascending', String(ascending));
    } catch {
      // The selected sort direction remains active for this session.
    }
  }

  protected toggleWorkingTreeDirectory(path: string): void {
    this.collapsedWorkingTreeDirectories.update((directories) => directories.includes(path)
      ? directories.filter((directory) => directory !== path)
      : [...directories, path]);
  }

  protected isWorkingTreeDirectoryCollapsed(path: string): boolean {
    return this.collapsedWorkingTreeDirectories().includes(path);
  }

  protected toggleCommitDirectory(path: string): void {
    this.collapsedCommitDirectories.update((directories) => directories.includes(path)
      ? directories.filter((directory) => directory !== path)
      : [...directories, path]);
  }

  protected isCommitDirectoryCollapsed(path: string): boolean {
    return this.collapsedCommitDirectories().includes(path);
  }

  protected setGraphColumn(column: GraphColumn, visible: boolean): void {
    this.columnVisibilitySignal(column).set(visible);
    try {
      localStorage.setItem(this.graphPreferenceKey(`column.${column}.visible`), String(visible));
    } catch {
      // Column selection remains available when WebView storage is unavailable.
    }
  }

  protected setCompactGraphColumn(compact: boolean): void {
    const previousMode = this.compactGraphColumn();
    const previousWidth = this.graphColumnWidth();
    let nextWidth = graphColumnLayout(compact).defaultWidth;
    try {
      localStorage.setItem(this.graphColumnWidthPreferenceKey(previousMode), String(previousWidth));
      localStorage.setItem(this.graphPreferenceKey('column.graph.compact'), String(compact));
      const storedWidth = Number(localStorage.getItem(this.graphColumnWidthPreferenceKey(compact)));
      if (Number.isFinite(storedWidth) && storedWidth > 0) {
        nextWidth = normalizeGraphColumnWidth(
          storedWidth,
          compact,
          Math.max(
            MAXIMUM_PERSISTED_GRAPH_COLUMN_WIDTH,
            graphColumnWidthForLaneCount(this.graphRequiredLaneCount(), compact),
          ),
        );
      }
    } catch {
      // Graph density remains available for this session.
    }
    this.compactGraphColumn.set(compact);
    this.graphColumnWidth.set(nextWidth);
  }

  protected fitGraphColumnToBranches(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.freezeAutoFilledMessageColumn('graph');
    this.snapshotGraphColumnWidths();
    this.setGraphColumnWidth('graph', this.graphMaximumWidth());
    this.storeResizedGraphColumnWidths('graph');
    this.revealResizedGraphColumn('graph');
  }

  protected setGraphScrollMarkers(visible: boolean): void {
    this.showGraphScrollMarkers.set(visible);
    try {
      localStorage.setItem(this.graphPreferenceKey('scroll-markers'), String(visible));
    } catch {
      // Marker visibility remains available for this session.
    }
  }

  protected async setCheckpointVisibility(visible: boolean, input: HTMLInputElement): Promise<void> {
    const repositoryId = this.git.activeRepositoryId();
    await this.git.setCheckpointVisibility(visible);
    if (input.isConnected) input.checked = !!this.git.repository()?.showCheckpoints;
    this.reconcileCheckpointSelection(repositoryId);
  }

  private reconcileCheckpointSelection(repositoryId: string | null): void {
    if (!repositoryId || this.git.activeRepositoryId() !== repositoryId) return;
    const selected = this.selectedCommits();
    const visible = new Set(this.git.repository()?.commits.map((commit) => commit.oid) ?? []);
    if (selected.some((oid) => !visible.has(oid))) this.selectWip();
  }

  protected setSmartBranchVisibility(visible: boolean): void {
    if (visible) {
      this.hiddenBranches.set([]);
      this.soloBranches.set([]);
      this.storeReferenceFilters();
    }
    this.smartBranchVisibility.set(visible);
    try {
      localStorage.setItem(this.graphPreferenceKey('smart-branch-visibility'), String(visible));
    } catch {
      // Smart branch visibility remains active for this session.
    }
  }

  protected restoreGraphDefaults(): void {
    this.graphColumnOrder.set([...DEFAULT_GRAPH_COLUMNS]);
    for (const column of DEFAULT_GRAPH_COLUMNS) {
      this.columnVisibilitySignal(column).set(this.defaultGraphColumnVisible(column));
      this.columnWidthSignal(column).set(
        column === 'graph' ? graphColumnLayout(false).defaultWidth : GRAPH_COLUMN_DEFAULT_WIDTHS[column],
      );
    }
    this.compactGraphColumn.set(false);
    this.messageColumnManuallyResized.set(false);
    this.showGraphScrollMarkers.set(true);
    this.smartBranchVisibility.set(false);
    this.graphHorizontalScroll.set(true);
    try {
      localStorage.removeItem(GRAPH_HORIZONTAL_SCROLL_KEY);
      const keys = [
        'column.order',
        'column.graph.compact',
        'column.graph.width',
        'column.graph.compact.width',
        'column.graph.expanded.width',
        'scroll-markers',
        'smart-branch-visibility',
        ...DEFAULT_GRAPH_COLUMNS.flatMap((column) => [
          `column.${column}.visible`,
          `column.${column}.width`,
        ]),
      ];
      for (const key of keys) localStorage.removeItem(this.graphPreferenceKey(key));
    } catch {
      // Graph defaults remain restored for this session.
    }
  }

  protected commitActionReadiness(repository: RepositorySnapshot): CommitReadiness {
    const copy = this.commitCopy;
    const fixup = this.commitFixup();
    if (fixup && (fixup.repositoryId !== repository.id || fixup.repositoryPath !== repository.path)) {
      return { ready: false, icon: 'warning', message: copy.wrongFixupCheckout };
    }
    if (this.git.busy()) {
      return { ready: false, icon: 'warning', message: copy.busy };
    }
    if (this.repositoryOperation().historyNoCommit) {
      return { ready: false, icon: 'warning', message: copy.finishReplay };
    }
    const split = this.repositoryOperation().rebaseSplit;
    if (split?.preparing) {
      return { ready: false, icon: 'warning', message: copy.abortSplitPreparation };
    }
    if (split && split.partCount >= 500) {
      return { ready: false, icon: 'warning', message: copy.splitLimit };
    }
    if (split && this.commitPolicy().allowEmpty) {
      return { ready: false, icon: 'warning', message: copy.emptySplit };
    }
    if (split && !repository.status.staged) {
      return { ready: false, icon: 'warning', message: copy.stageSplit };
    }
    if (fixup) {
      if (repository.headOid !== fixup.target.expectedHeadOid || repository.status.branch !== fixup.target.expectedBranch) {
        return { ready: false, icon: 'warning', message: copy.staleFixup };
      }
      if (!repository.status.staged) return { ready: false, icon: 'warning', message: copy.stageFixup };
      return { ready: true, icon: 'check', message: copy.fixupReady(fixup.subject) };
    }
    if (!repository.status.staged && !this.amendPrevious() && !this.commitPolicy().allowEmpty) {
      return { ready: false, icon: 'warning', message: copy.stageBeforeCommit };
    }
    if (!this.commitMessage().trim()) {
      return { ready: false, icon: 'edit', message: copy.summaryRequired };
    }

    let action: string;
    if (!split && this.amendPrevious()) {
      action = copy.amendAction;
    } else if (!repository.status.staged && this.commitPolicy().allowEmpty) {
      action = copy.emptyAction;
    } else {
      action = copy.stagedAction(repository.status.staged);
    }
    let message = copy.ready(action);
    if (this.pushAfterCommit()) {
      const plan = this.branchPushPlan();
      if (plan?.kind === 'push') message = copy.pushReady(action, plan.remote.name, plan.branch);
      else if (plan?.kind === 'publish') {
        message = copy.publishReady(action, plan.branch, plan.remote?.name);
      } else {
        message = copy.localReady(action, !!repository.headOid && !repository.status.branch);
      }
    }
    return { ready: true, icon: 'check', message };
  }

  protected readonly commitPushButtonSuffix = computed(() => {
    const kind = this.pushAfterCommit() ? this.branchPushPlan()?.kind : null;
    return kind === 'push' ? this.commitCopy.pushSuffix : kind === 'publish' ? this.commitCopy.publishSuffix : '';
  });

  protected async commit(): Promise<void> {
    const repository = this.git.repository();
    if (!repository || !this.commitActionReadiness(repository).ready) return;
    const submission = this.commitSubmission();
    const isFixup = this.commitFixup() !== null;
    const tab = this.commitTabLease();
    const key = this.visibleCommitDraftKey();
    const savedAtSubmit = key ? this.commitDrafts.get(key) : undefined;
    const { message, pushAfter, options } = submission;
    const pushTarget = pushAfter && this.branchPushPlan() ? this.commitPushTarget() : null;
    const committed = await this.git.commit(isFixup ? '' : message, {
      ...options,
      amend: !this.repositoryOperation().rebaseSplit && options.amend,
    });
    if (!committed) return;
    if (isFixup) this.commitFixup.set(null);

    // A successful commit only consumes its own draft, even if the user
    // already saved a new draft by switching to another checkout.
    const current = this.git.repository();
    const ownsTab = current?.id === repository.id && current.path === repository.path && this.commitTabLease() === tab;
    const ownsSubmission = ownsTab && this.commitSubmission() === submission;
    const saved = key ? this.commitDrafts.get(key) : undefined;
    if (!isFixup && key && (saved === savedAtSubmit || saved?.submission === submission)
      && (this.visibleCommitDraftKey() !== key || ownsSubmission)) {
      this.commitDrafts.delete(key);
      persistCommitDraftText(key, null);
    }
    if (ownsSubmission) {
      // The manual fields aren't trailers until Add is used. Keep that
      // separate draft without retaining a message that was already committed.
      this.resetCommitForm(true);
      this.applyCommitTemplate();
      this.lastCommitDraftText = this.visibleCommitDraftText();
    }
    if (pushTarget !== null) {
      if (!ownsTab || current.status.branch !== repository.status.branch) {
        this.git.error.set('The commit completed in the original checkout. Push was not started because the active checkout or branch changed. Review the original branch and push explicitly.');
      } else if (pushTarget !== this.commitPushTarget()) {
        this.git.error.set('The commit completed. Push was not started because the selected push destination changed. Review the destination and push explicitly.');
      } else if (!committed.headOid || committed.headOid !== current.headOid) {
        this.git.error.set(committed.headOid
          ? 'The commit completed. Push was not started because the local commit changed. Review the outgoing commits and push explicitly.'
          : 'The commit completed, but its revision could not be confirmed. Review the outgoing commits and push explicitly.');
      } else {
        this.pushCurrentBranch();
      }
    }
  }

  private commitPushTarget(): string {
    const plan = this.branchPushPlan();
    return JSON.stringify([plan?.kind, plan?.remote?.name, plan?.remote?.pushUrl || plan?.remote?.fetchUrl,
      plan?.branch, this.currentBranch()?.upstream]);
  }

  protected updateStashMessage(message: string, repositoryId: string, repositoryPath: string): void {
    if (!this.ownsRepositoryScope({ repositoryId, repositoryPath })) return;
    this.stashMessageRevision++;
    this.stashMessage.set(message);
  }

  protected handleInlineStashKeydown(event: KeyboardEvent, repositoryId: string, repositoryPath: string): void {
    event.stopPropagation();
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    if (!event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
      void this.stashCurrentChanges({ repositoryId, repositoryPath });
    }
  }

  protected async stashCurrentChanges(expectedOwner?: RepositoryEditorOwner): Promise<void> {
    const repository = this.git.repository();
    if (!repository || this.git.stashSaveUnavailableReason() || this.git.busy()
      || (expectedOwner && !this.ownsRepositoryScope(expectedOwner))) return;
    const owner = { repositoryId: repository.id, repositoryPath: repository.path };
    const message = this.stashMessage();
    const revision = this.stashMessageRevision;
    const stashed = await this.git.stash(message);
    // A confirmed write consumes only its own draft. Editing away and back to
    // the same text is still a newer intent; global errors are not its receipt.
    if (stashed && this.ownsRepositoryScope(owner) && revision === this.stashMessageRevision && this.stashMessage() === message) {
      this.updateStashMessage('', owner.repositoryId, owner.repositoryPath);
    }
  }

  protected readonly coAuthorSuggestions = computed(() => {
    const selected = new Set(this.coAuthors().map((author) => author.email.toLowerCase()));
    const authors = new Map<string, CoAuthor>();
    for (const commit of this.git.repository()?.commits ?? []) {
      const email = commit.authorEmail.trim();
      if (!email || selected.has(email.toLowerCase())) continue;
      authors.set(email.toLowerCase(), { name: commit.authorName.trim(), email });
    }
    return [...authors.values()].slice(0, 6).map(author => ({
      ...author, initials: this.initials(author.name), color: this.authorColor(author.name, author.email),
    }));
  });

  protected toggleCoAuthorPicker(event: MouseEvent): void {
    event.stopPropagation();
    this.coAuthorPickerOpen.update((open) => !open);
  }

  protected addSuggestedCoAuthor(author: CoAuthor): void {
    this.addCoAuthor(author.name, author.email);
  }

  protected canAddManualCoAuthor(): boolean {
    return !!this.validCoAuthor(this.coAuthorName(), this.coAuthorEmail());
  }

  protected addManualCoAuthor(): void {
    if (!this.addCoAuthor(this.coAuthorName(), this.coAuthorEmail())) return;
    this.coAuthorName.set('');
    this.coAuthorEmail.set('');
  }

  protected removeCoAuthor(email: string): void {
    this.coAuthors.update((authors) => authors.filter((author) => author.email !== email));
  }

  protected reloadCommitTemplate(): void {
    if (this.git.busy()) return;
    this.commitMessage.set('');
    this.commitDescription.set('');
    this.coAuthors.set([]);
    this.applyCommitTemplate();
  }

  private addCoAuthor(name: string, email: string): boolean {
    const author = this.validCoAuthor(name, email);
    if (!author) return false;
    this.coAuthors.update((authors) => authors.some(
      (candidate) => candidate.email.toLowerCase() === author.email.toLowerCase(),
    ) ? authors : [...authors, author]);
    return true;
  }

  private validCoAuthor(name: string, email: string): CoAuthor | null {
    const normalizedName = name.trim();
    const normalizedEmail = email.trim();
    if (!normalizedName || /[\r\n<>]/.test(normalizedName)) return null;
    if (!/^[^\s<>@]+@[^\s<>@]+$/.test(normalizedEmail)) return null;
    return { name: normalizedName, email: normalizedEmail };
  }

  private async stageAllAndCommit(): Promise<void> {
    const repository = this.git.repository();
    if (!repository || this.git.busy()) return;
    if (repository.status.conflicted) {
      this.git.error.set('Resolve conflicted files individually before staging and committing all changes.');
      return;
    }
    if (!this.commitMessage().trim()) {
      this.git.error.set('Write a commit summary before staging and committing all changes.');
      return;
    }
    const tab = this.commitTabLease();
    const submission = this.commitSubmission();
    const pushTarget = submission.pushAfter ? this.commitPushTarget() : null;
    const staged = await this.git.stageAll();
    const current = this.git.repository();
    if (current?.id !== repository.id || current.path !== repository.path || this.commitTabLease() !== tab) return;
    if (!staged?.staged || current.status !== staged || current.status.conflicted) return;
    if (current.headOid !== repository.headOid || current.status.branch !== repository.status.branch
      || !this.changesOpen() || this.commitSubmission() !== submission
      || (submission.pushAfter && pushTarget !== this.commitPushTarget())) {
      this.git.error.set('Changes were staged, but the commit context changed. Review the index and commit explicitly.');
      return;
    }
    await this.commit();
  }

  @HostListener('window:pagehide')
  protected flushCommitDraftText(): void {
    const key = this.visibleCommitDraftKey();
    if (!key) return;
    const text = this.visibleCommitDraftText();
    if (text === this.lastCommitDraftText) return;
    this.lastCommitDraftText = text;
    persistCommitDraftText(key, text);
  }

  protected saveCommitDraft(): void {
    const key = this.visibleCommitDraftKey();
    if (!key) return;
    this.flushCommitDraftText();
    const name = this.coAuthorName();
    const email = this.coAuthorEmail();
    if (name || email) this.commitCoAuthorInputs.set(key, { name, email });
    else this.commitCoAuthorInputs.delete(key);
    this.commitDrafts.set(key, {
      submission: this.commitSubmission(),
      summary: this.commitMessage(),
      description: this.commitDescription(),
      coAuthors: this.coAuthors().map((author) => ({ ...author })),
      amend: this.amendPrevious(),
      skipHooks: this.skipGitHooks(),
      sign: this.signCommit(),
      pushAfter: this.pushAfterCommit(),
      policy: this.commitPolicy(),
    });
  }

  private restoreCommitDraft(discardedKey?: string): void {
    const workspaceId = this.git.activeWorkspaceId();
    const repository = this.git.repository();
    const key = workspaceId && repository ? commitDraftKey(workspaceId, repository.path) : null;
    const previous = this.visibleCommitDraftKey();
    if (previous && previous !== discardedKey) {
      if (previous === key) return;
      // Opening a checkout can leave the outgoing form editable while native
      // work is pending. Save the live fields at handoff, not just at dispatch.
      this.saveCommitDraft();
    }
    this.visibleCommitDraftKey.set(key);
    this.resetCommitForm();
    if (!key) return;
    const coAuthorInput = this.commitCoAuthorInputs.get(key);
    if (coAuthorInput) {
      this.coAuthorName.set(coAuthorInput.name);
      this.coAuthorEmail.set(coAuthorInput.email);
    }
    const draft = this.commitDrafts.get(key);
    const text = draft ?? loadCommitDraftText(key);
    if (text) {
      this.commitMessage.set(text.summary);
      this.commitDescription.set(text.description);
      this.coAuthors.set(text.coAuthors.map((author) => ({ ...author })));
    } else {
      this.applyCommitTemplate();
    }
    if (draft) {
      this.amendPrevious.set(draft.amend);
      this.skipGitHooks.set(draft.skipHooks);
      this.signCommit.set(draft.sign);
      this.pushAfterCommit.set(draft.pushAfter);
      this.commitPolicy.set(draft.policy);
    }
    // Hydration or an automatic template is not an edit to device storage.
    this.lastCommitDraftText = this.visibleCommitDraftText();
  }

  private resetCommitForm(keepManualCoAuthor = false): void {
    this.commitMessage.set('');
    this.commitDescription.set('');
    this.coAuthors.set([]);
    if (!keepManualCoAuthor || (!this.coAuthorName() && !this.coAuthorEmail())) {
      this.coAuthorName.set('');
      this.coAuthorEmail.set('');
      this.coAuthorPickerOpen.set(false);
    }
    this.amendPrevious.set(false);
    this.skipGitHooks.set(false);
    this.commitPolicy.set({ signOff: false, allowEmpty: false, author: null, committer: null });
    this.signCommit.set(this.git.repository()?.signing.enabled ?? false);
    this.pushAfterCommit.set(false);
  }

  private applyCommitTemplate(): void {
    if (this.commitMessage() || this.commitDescription()) return;
    const template = this.git.repository()?.commitTemplate;
    if (!template) return;
    const [summary, ...description] = template.trim().split('\n');
    const body = parseCoAuthors(description.join('\n').trim());
    this.commitMessage.set(summary);
    this.commitDescription.set(body.body);
    this.coAuthors.set(body.authors);
  }

  protected openBranchCreatorFromToolbarMenu(): void {
    const returnFocus = this.toolbarMenuReturnFocus;
    this.closeToolbarMenus();
    this.openBranchCreator(undefined, returnFocus);
  }

  protected openBranchCreator(suggestedName?: string, returnFocus: HTMLElement | null = null): void {
    if (this.git.busy()) return;
    const suggestion = suggestedName?.trim();
    if (!this.branchCreatorOpen()) {
      this.branchCreatorReturnFocus = returnFocus
        ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    }
    if (!this.branchCreatorOpen() || suggestion) {
      this.branchName.set(suggestion || 'new-branch');
      this.branchCreationError.set(null);
    }
    this.setPanelVisibility('left-panel', true);
    this.maximizedReferenceSection.set(null);
    this.localBranchesOpen.set(true);
    this.branchCreatorOpen.set(true);
    const height = this.referenceSectionHeights().local;
    if (height !== null && height < 150) {
      this.branchCreatorPreviousLocalHeight = height;
      this.referenceSectionHeights.update((heights) => ({ ...heights, local: 150 }));
    }
    const repositoryId = this.git.repository()?.id;
    window.setTimeout(() => {
      if (!this.branchCreatorOpen() || this.git.repository()?.id !== repositoryId) return;
      const input = document.querySelector<HTMLInputElement>('.branch-create-form input[name="branch"]');
      input?.scrollIntoView({ block: 'nearest' });
      input?.focus();
      input?.select();
    }, 0);
  }

  protected closeBranchCreator(): void {
    if (this.git.busy()) return;
    const form = document.querySelector<HTMLElement>('.branch-create-form');
    this.restoreBranchCreatorSectionHeight();
    this.branchCreatorOpen.set(false);
    this.branchName.set('');
    this.branchCreationError.set(null);
    const target = this.branchCreatorReturnFocus;
    this.branchCreatorReturnFocus = null;
    queueMicrotask(() => {
      if (this.branchCreatorOpen() || !this.canRestoreFocusFrom(form)) return;
      if (target && target !== document.body && target !== document.documentElement
          && target.isConnected && target.getClientRects().length) {
        target.focus({ preventScroll: true });
        if (document.activeElement === target) return;
      }
      document.querySelector<HTMLButtonElement>('[aria-label="Create branch"]')?.focus({ preventScroll: true });
    });
  }

  private canRestoreFocusFrom(container: Element | null): boolean {
    if (this.checkoutWorktreeRequest()) return false;
    const active = document.activeElement;
    return !active || active === document.body || active === document.documentElement
      || !active.isConnected || !!container?.contains(active);
  }

  private restoreBranchCreatorSectionHeight(): void {
    const height = this.branchCreatorPreviousLocalHeight;
    this.branchCreatorPreviousLocalHeight = null;
    if (height !== null && this.referenceSectionHeights().local === 150) {
      this.referenceSectionHeights.update((heights) => ({ ...heights, local: height }));
    }
  }

  protected handleBranchCreatorKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    this.closeBranchCreator();
  }

  private selectRelativeCommit(offset: number, selected = this.selectedCommit()): void {
    const rows = this.visibleGraphRows();
    if (!rows.length) return;
    const current = selected ? this.visibleGraphRowIndexByOid().get(selected) ?? -1 : -1;
    const next = current < 0
      ? (offset > 0 ? 0 : rows.length - 1)
      : Math.max(0, Math.min(rows.length - 1, current + offset));
    this.selectGraphCommit(rows[next].commit.oid);
  }

  protected navigateSelectedCommit(direction: -1 | 1): void {
    const navigation = this.selectedCommitNavigation();
    const target = direction < 0 ? navigation.newer : navigation.older;
    if (target) this.selectGraphCommit(target.oid);
  }

  private selectRelativeCommitInBranch(direction: -1 | 1): void {
    const visibleRows = this.visibleGraphRows();
    if (!visibleRows.length) return;
    const selected = this.selectedCommit();
    if (!selected) {
      this.selectRelativeCommit(direction);
      return;
    }

    const rowsByOid = this.graphKeyboardRowsByOid();
    const visible = this.visibleGraphRowByOid();
    let nextOid: string | undefined;
    if (direction > 0) {
      let candidate = rowsByOid.get(selected)?.commit.parents[0];
      while (candidate && !visible.has(candidate)) candidate = rowsByOid.get(candidate)?.commit.parents[0];
      nextOid = candidate;
    } else {
      const children = this.graphKeyboardChildren();
      const pending: Array<{ row: GraphRow; distance: number }> = [];
      const visitChildren = (parent: string, distance: number) => {
        for (const row of children.get(parent) ?? []) {
          if (row.commit.parents[0] === parent) pending.push({ row, distance });
        }
      };
      visitChildren(selected, 1);
      const visited = new Set<string>();
      const candidates: Array<{ oid: string; distance: number; laneDistance: number }> = [];
      const selectedLane = rowsByOid.get(selected)?.nodeOffset ?? 0;
      for (let index = 0; index < pending.length; index += 1) {
        const { row, distance } = pending[index];
        const oid = row.commit.oid;
        if (visited.has(oid)) continue;
        if (candidates.length && distance > candidates[0].distance) break;
        visited.add(oid);
        if (visible.has(oid)) {
          candidates.push({ oid, distance, laneDistance: Math.abs(row.nodeOffset - selectedLane) });
          continue;
        }
        visitChildren(oid, distance + 1);
      }
      nextOid = candidates.sort((left, right) => left.laneDistance - right.laneDistance)[0]?.oid;
    }
    if (nextOid) this.selectGraphCommit(nextOid);
  }

  private selectConnectedCommit(direction: -1 | 1): void {
    const selected = this.selectedCommit();
    const visibleRows = this.visibleGraphRows();
    if (!selected || !visibleRows.length) {
      this.selectRelativeCommit(direction);
      return;
    }
    const indices = this.visibleGraphRowIndexByOid();
    const currentIndex = indices.get(selected);
    if (currentIndex === undefined) return;
    const current = visibleRows[currentIndex];
    const visible = this.visibleGraphRowByOid();
    const children = (this.graphKeyboardChildren().get(selected) ?? [])
      .filter((row) => visible.has(row.commit.oid));
    const parents = current.commit.parents
      .map((oid) => visible.get(oid))
      .filter((row): row is GraphRow => !!row);
    const candidate = [...parents, ...children]
      .filter((row) => direction < 0 ? row.nodeOffset < current.nodeOffset : row.nodeOffset > current.nodeOffset)
      .sort((left, right) => {
        const horizontal = Math.abs(left.nodeOffset - current.nodeOffset) - Math.abs(right.nodeOffset - current.nodeOffset);
        if (horizontal) return horizontal;
        const leftIndex = indices.get(left.commit.oid)!;
        const rightIndex = indices.get(right.commit.oid)!;
        return Math.abs(leftIndex - currentIndex) - Math.abs(rightIndex - currentIndex);
      })[0];
    if (candidate) this.selectGraphCommit(candidate.commit.oid);
  }

  private selectGraphCommit(oid: string): void {
    this.selectCommit(oid);
    this.scrollGraphCommitIntoView(oid, 'nearest');
  }

  private selectGraphBoundary(last: boolean): void {
    const rows = this.visibleGraphRows();
    const row = last ? rows.at(-1) : rows[0];
    if (!row) return;
    this.selectCommit(row.commit.oid);
    this.scrollGraphCommitIntoView(row.commit.oid, last ? 'end' : 'start');
  }

  private activateRelativeRepository(offset: number): void {
    const repositories = this.git.repositories();
    if (repositories.length < 2) return;
    const current = repositories.findIndex((repository) => repository.id === this.git.activeRepositoryId());
    const next = (current + offset + repositories.length) % repositories.length;
    this.activateRepository(repositories[next].id);
  }

  protected openFavoriteRepository(path: string): void {
    const repository = this.git.repositories().find((candidate) => candidate.path === path);
    if (repository) this.activateRepository(repository.id);
    else void this.openRepositoryPath(path);
  }

  protected async createBranch(): Promise<void> {
    if (this.git.busy()) return;
    const name = this.branchName().trim();
    if (!name) {
      this.branchCreationError.set('Enter a branch name.');
      return;
    }
    const repositoryId = this.git.repository()?.id;
    this.branchCreationError.set(null);
    const result = await this.git.createBranch(name);
    if (this.git.repository()?.id !== repositoryId || !this.branchCreatorOpen() || !result) return;
    if (result.status === 'success') this.closeBranchCreator();
    else {
      this.branchCreationError.set(result.error ?? 'Branch creation was interrupted. Try again.');
      queueMicrotask(() => requestAnimationFrame(() => {
        const form = document.querySelector<HTMLElement>('.branch-create-form');
        if (this.git.repository()?.id === repositoryId && this.branchCreatorOpen() && this.canRestoreFocusFrom(form)) {
          form?.querySelector<HTMLInputElement>('input[name="branch"]')?.focus();
        }
      }));
    }
  }

  protected initials(name: string): string {
    return name
      .split(/\s+/)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
  }

  protected authorColor(name: string, email: string): string {
    const identity = this.authorIdentity(name, email);
    return this.authorColors().get(identity) ?? stableAuthorColor(identity);
  }

  private authorIdentity(name: string, email: string): string {
    return (email || name).trim().toLowerCase();
  }

  protected shortOid(oid: string): string {
    return oid.slice(0, 8);
  }

  protected fileName(path: string): string {
    const normalized = path.replace(/\/+$/, '');
    return normalized.slice(normalized.lastIndexOf('/') + 1);
  }

  protected fileDirectory(path: string): string {
    const normalized = path.replace(/\/+$/, '');
    const separator = normalized.lastIndexOf('/');
    return separator < 0 ? '' : normalized.slice(0, separator + 1);
  }

  private matchesFileFilter(path: string, previousPath?: string | null): boolean {
    const query = this.fileFilterQuery();
    return !query || filePathMatches(query, path, previousPath);
  }

  protected readonly workingTreeStatusBadge = workingTreeStatusBadge;

  protected async toggleWorkingTreeEntryStaged(entry: WorkingTreeEntry, staged: boolean, repositoryPath: string, opener: HTMLButtonElement): Promise<void> {
    const status = staged ? entry.indexStatus : entry.worktreeStatus;
    const scope = { repositoryPath, renameSource: status === 'R' ? entry.previousPath ?? null : undefined };
    const checkout = this.git.activeCheckoutScope();
    const focus = document.activeElement === opener ? new AbortController() : null;
    if (focus) document.addEventListener('focusin', () => focus.abort(), { signal: focus.signal, once: true });
    try {
      if (staged) await this.git.unstagePath(entry.path, scope);
      else await this.git.stagePath(entry.path, scope);
    } catch (error) {
      focus?.abort();
      throw error;
    }
    if (!focus || focus.signal.aborted) return;
    afterNextRender(() => {
      const restore = !focus.signal.aborted && !opener.isConnected && document.activeElement === document.body
        && checkout === this.git.activeCheckoutScope();
      focus.abort();
      if (!restore) return;
      const source = staged ? 'staged' : 'unstaged';
      const destination = staged ? 'unstaged' : 'staged';
      const find = (section: string): HTMLButtonElement | null => {
        const list = document.getElementById(`${section}-files-list`);
        if (!list) return null;
        const target = list.querySelector<HTMLButtonElement>(`.stage-box[data-stage-path="${CSS.escape(entry.path)}"]`);
        if (!target || target.disabled || target.closest('[inert]') || !target.getClientRects().length) return null;
        const bounds = list.getBoundingClientRect();
        const row = target.getBoundingClientRect();
        return row.top >= bounds.top && row.bottom <= bounds.bottom ? target : null;
      };
      const heading = (staged ? this.unstagedSectionHeading() : this.stagedSectionHeading())?.nativeElement;
      const fallback = heading?.getClientRects().length && !heading.closest('[inert]') ? heading : null;
      // Prefer the original action if a refused optimistic update restored it.
      (find(source) ?? find(destination) ?? fallback)?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  protected isUntrackedDirectory(entry: WorkingTreeEntry): boolean {
    return entry.indexStatus === '?' && entry.path.endsWith('/');
  }

  protected async expandUntrackedDirectory(path: string): Promise<void> {
    const scope = this.git.activeRepositoryReadScope();
    await this.git.loadMoreChanges(true);
    if (scope !== this.git.activeRepositoryReadScope()) return;
    const directory = path.replace(/\/+$/, '');
    this.collapsedWorkingTreeDirectories.update((directories) =>
      directories.filter((candidate) => candidate !== directory));
  }

  protected decorationLabel(decoration: string): string {
    if (decoration.startsWith('original: refs/original/')) return decoration.slice('original: '.length);
    const label = decoration.replace(/^HEAD ->\s*/, '').replace(/^tag:\s*/, '');
    const branch = this.branchForRawDecoration(label);
    if (branch) return branch.name;
    return label
      .replace(/^refs\/heads\//, '')
      .replace(/^heads\//, '')
      .replace(/^refs\/remotes\//, '')
      .replace(/^remotes\//, '');
  }

  protected decorationKind(decoration: string): 'head' | 'tag' | 'remote' | 'local' | 'checkpoint' | 'original' {
    if (decoration.startsWith('original: refs/original/')) return 'original';
    if (decoration.startsWith('HEAD ->')) return 'head';
    if (decoration.startsWith('tag:')) return 'tag';
    if (decoration.startsWith('refs/copilot/checkpoints/')) return 'checkpoint';
    const branch = this.branchForRawDecoration(decoration);
    if (branch) return branch.remote ? 'remote' : 'local';
    if (/^(?:refs\/)?remotes\//.test(decoration)) return 'remote';
    return 'local';
  }

  private branchForRawDecoration(decoration: string): Branch | null {
    if (decoration.startsWith('original: ')) return null;
    if (decoration.startsWith('refs/copilot/checkpoints/')) return null;
    const fullName = decoration.startsWith('refs/')
      ? decoration
      : decoration.startsWith('heads/') || decoration.startsWith('remotes/')
        ? `refs/${decoration}`
        : null;
    const normalized = decoration
      .replace(/^refs\/heads\//, '')
      .replace(/^heads\//, '')
      .replace(/^refs\/remotes\//, '')
      .replace(/^remotes\//, '');
    const index = this.branchByDecoration();
    return index.get(decoration)
      ?? (fullName ? index.get(fullName) : null)
      ?? index.get(normalized)
      ?? null;
  }

  /** Configured remote names, longest first, so `team/origin/main` resolves to `team/origin`. */
  private readonly remoteNamesBySpecificity = computed(() => this.graphRemotes()
    .map((remote) => remote.name)
    .sort((left, right) => right.length - left.length));

  private remoteNamePrefixLength(branchName: string): number {
    const configured = this.remoteNamesBySpecificity()
      .find((remote) => branchName.startsWith(`${remote}/`));
    return configured ? configured.length : branchName.indexOf('/');
  }

  protected remoteLocationName(branchName: string): string {
    const separator = this.remoteNamePrefixLength(branchName);
    return separator > 0 ? branchName.slice(0, separator) : branchName;
  }

  protected remoteBranchLabel(branchName: string): string {
    const separator = this.remoteNamePrefixLength(branchName);
    return separator > 0 ? branchName.slice(separator + 1) : branchName;
  }

  private remoteNameOrder(upstream: string | null): Map<string, number> {
    const configured = this.graphRemotes().map((remote) => remote.name);
    return new Map(buildRemoteNameOrder(configured, upstream));
  }

  private compareRemoteBranches(left: Branch, right: Branch, order: ReadonlyMap<string, number>): number {
    return compareRemoteNames(
      this.remoteLocationName(left.name),
      this.remoteLocationName(right.name),
      order,
    ) || compareNaturalNames(left.name, right.name);
  }

  private remoteGroupBranchRefs(remote: string): string[] {
    return this.remoteBranchRefsByLocation().get(remote) ?? [];
  }

  protected isRemoteHidden(remote: string): boolean {
    const names = this.remoteGroupBranchRefs(remote);
    const hidden = this.hiddenBranchSet();
    return !!names.length && names.every((name) => hidden.has(name));
  }

  protected isRemoteCollapsed(remote: string): boolean {
    return this.collapsedRemoteLocations().includes(remote);
  }

  protected toggleRemoteCollapsed(event: Event, remote: string): void {
    event.preventDefault();
    event.stopPropagation();
    this.collapsedRemoteLocations.update((collapsed) => collapsed.includes(remote)
      ? collapsed.filter((name) => name !== remote)
      : [...collapsed, remote]);
    this.storeCollapsedRemoteLocations();
  }

  protected isRemoteSoloed(remote: string): boolean {
    const names = this.remoteGroupBranchRefs(remote);
    const solo = this.soloBranchSet();
    return !!names.length && names.every((name) => solo.has(name));
  }

  protected toggleRemoteVisibility(event: Event, remote: string): void {
    event.preventDefault();
    event.stopPropagation();
    const refs = this.remoteGroupBranchRefs(remote);
    if (!refs.length) return;
    this.toggleReferenceFilters(refs, !!this.soloBranches().length);
    this.dismissSidebarContextMenu(true);
  }

  protected openRemoteGroupMenu(event: MouseEvent, remote: string): void {
    event.preventDefault();
    event.stopPropagation();
    this.prepareActionMenu('sidebar-context');
    this.actionOverlays.close('context');
    this.actionOverlays.close('stash');
    this.actionOverlays.close('file');
    this.actionOverlays.close('commitFile');
    this.actionOverlays.close('worktree');
    this.actionOverlays.close('submodule');
    this.actionOverlays.close('referencePane');
    this.sidebarContextMenuReturnFocus = this.sidebarMenuReturnTarget(event, '.remote-collapse');
    const preferredPosition = { x: event.clientX, y: event.clientY };
    this.actionOverlays.open({ kind: 'remoteGroup', value: {
      remote, scope: this.git.activeRepositoryReadScope(),
      x: Math.max(VIEWPORT_MENU_GUTTER, Math.min(preferredPosition.x, window.innerWidth - 242)),
      y: Math.max(VIEWPORT_MENU_GUTTER, Math.min(preferredPosition.y, window.innerHeight - 190)),
    } }, this.sidebarContextMenuReturnFocus);
    this.settleSidebarContextMenuPosition('remote', remote, preferredPosition);
  }

  protected toggleRemoteGroupFilter(menu: RemoteGroupMenuState, solo: boolean): void {
    if (this.remoteGroupMenu() !== menu || menu.scope !== this.git.activeRepositoryReadScope()) return;
    this.toggleReferenceFilters(this.remoteGroupBranchRefs(menu.remote), solo);
    this.dismissSidebarContextMenu(true);
  }

  protected branchTrackingLabel(tracking: string): string {
    if (tracking === 'gone') return 'gone';
    const ahead = tracking.match(/ahead (\d+)/)?.[1];
    const behind = tracking.match(/behind (\d+)/)?.[1];
    return [ahead ? `↑${ahead}` : '', behind ? `↓${behind}` : ''].filter(Boolean).join(' ') || tracking;
  }

  protected checkoutRemoteBranch(event: Event, branchName: string): void {
    event.preventDefault();
    event.stopPropagation();
    void this.git.checkoutRemote(branchName);
  }

  protected remoteIcon(remote: string): RemoteLocationIcon {
    const selected = this.remoteLocationIcons()[remote];
    if (selected) return selected;
    const configured = this.git.repository()?.remotes.map((candidate) => candidate.name) ?? [];
    const stableOrder = buildRemoteNameOrder(configured, null);
    const index = stableOrder.get(remote) ?? 0;
    return REMOTE_LOCATION_ICONS[index % REMOTE_LOCATION_ICONS.length].value;
  }

  protected remoteIconForDecoration(decoration: string): RemoteLocationIcon {
    return this.remoteIcon(this.remoteLocationName(this.decorationLabel(decoration)));
  }

  protected setRemoteIcon(remote: string, value: string): void {
    if (!isRemoteLocationIcon(value)) return;
    this.remoteLocationIcons.update((icons) => ({ ...icons, [remote]: value }));
    try {
      localStorage.setItem(this.graphPreferenceKey('remote-icons'), JSON.stringify(this.remoteLocationIcons()));
    } catch {
      // Remote icon choices remain available for this session.
    }
  }

  protected visibleDecorations(commit: CommitSummary): string[] {
    if (!this.git.repository()) return commit.decorations;
    return commit.decorations.filter((decoration) => {
      const branch = this.branchForRawDecoration(decoration.replace(/^HEAD ->\s*/, ''));
      return !branch || this.isBranchGraphVisible(branch.fullName);
    });
  }

  protected compactReferenceSummary(decorations: readonly string[]): CompactReferenceSummary {
    return this.referencePresentation(decorations).summary;
  }

  protected referenceGroups(decorations: readonly string[]): ReferenceGroup[] {
    return this.referencePresentation(decorations).groups;
  }

  private referencePresentation(decorations: readonly string[]): ReferencePresentation {
    const branches = this.graphBranches();
    if (this.referencePresentationBranches !== branches) {
      this.referencePresentationBranches = branches;
      this.referencePresentationCache.clear();
    }
    const key = decorations.join('\x1f');
    const cached = this.referencePresentationCache.get(key);
    if (cached) return cached;
    const identities = decorations.map((decoration) => ({
      decoration,
      label: this.decorationLabel(decoration),
      kind: this.decorationKind(decoration),
    }));
    const presentation = {
      summary: buildCompactReferenceSummary(identities),
      groups: buildReferenceGroups(identities),
    };
    this.referencePresentationCache.set(key, presentation);
    return presentation;
  }

  protected referenceGroupHeading(groups: readonly ReferenceGroup[]): string {
    return describeReferenceGroups(groups);
  }

  protected branchForReferenceGroup(group: ReferenceGroup): Branch | null {
    for (const location of group.locations) {
      const branch = this.branchForDecoration(location.decoration);
      if (branch) return branch;
    }
    return null;
  }

  protected referenceGroupNeedsRemoteChoice(group: ReferenceGroup): boolean {
    return !this.branchForReferenceGroup(group)
      && group.locations.filter((location) => location.kind === 'remote').length > 1;
  }

  protected referenceCheckoutHint(group: ReferenceGroup | null): string {
    if (!group) return '';
    const branch = this.branchForReferenceGroup(group);
    if (branch) {
      if (branch.current) return 'Current branch.';
      const repository = this.git.repository();
      if (repository && branchCheckoutOwner(repository, branch.name)) {
        return `Double-click to review the existing checkout of ${branch.name}.`;
      }
      return `Double-click to check out ${branch.name}.`;
    }
    const remotes = group.locations.filter((location) => location.kind === 'remote');
    if (remotes.length > 1) return 'Double-click a remote location to fetch and check out its local branch.';
    if (remotes.length === 1) return `Double-click to fetch and check out the local branch for ${remotes[0].label}.`;
    return '';
  }

  protected localBranchCheckoutHint(branch: Branch): string {
    if (branch.current) return 'Current branch';
    const repository = this.git.repository();
    return repository && branchCheckoutOwner(repository, branch.name)
      ? 'Double-click or press Shift+Enter to review the existing checkout'
      : 'Double-click or press Shift+Enter to check out';
  }

  protected referenceStackTooltip(decorations: readonly string[]): string {
    const presentation = this.referencePresentation(decorations);
    const hint = this.referenceCheckoutHint(primaryReferenceGroup(presentation.groups));
    return hint ? `${presentation.summary.ariaLabel} ${hint}` : presentation.summary.ariaLabel;
  }

  protected checkoutPrimaryReference(event: Event, decorations: readonly string[], oid: string): void {
    this.checkoutReferenceGroup(event, primaryReferenceGroup(this.referenceGroups(decorations)), oid);
  }

  protected checkoutReferenceGroup(event: Event, group: ReferenceGroup | null, oid: string): void {
    event.preventDefault();
    event.stopPropagation();
    if (!group) return;
    const branch = this.branchForReferenceGroup(group);
    if (this.referenceGroupNeedsRemoteChoice(group)) {
      this.openReferenceStackFromTrigger(event, oid, true);
      return;
    }
    const remote = branch ? null : group.locations.find((location) => location.kind === 'remote');
    if (!branch && !remote) return;
    this.expandedReferenceStackOid.set(null);
    this.pinnedReferenceStackOid.set(null);
    this.upwardReferenceStackOid.set(null);
    if (branch) {
      if (!branch.current) void this.checkoutBranch(branch.name);
    } else if (remote) {
      void this.git.checkoutRemote(remote.label);
    }
  }

  protected branchForDecoration(decoration: string): Branch | null {
    const branch = this.branchForRawDecoration(decoration.replace(/^HEAD ->\s*/, ''));
    return branch && !branch.remote ? branch : null;
  }

  protected isBranchHidden(ref: string): boolean {
    return this.hiddenBranchSet().has(ref);
  }

  protected isBranchSoloed(ref: string): boolean {
    return this.soloBranchSet().has(ref);
  }

  protected readonly graphFilterLabels = computed(() => {
    const refs = this.smartBranchVisibility() ? this.smartVisibleBranchRefs()
      : this.soloBranches().length ? this.soloBranches() : this.hiddenBranches();
    return refs.map(ref => ref.replace(/^refs\/(?:heads|remotes)\//, '')).join(', ');
  });

  private isBranchGraphVisible(ref: string): boolean {
    if (this.smartBranchVisibility()) {
      const smart = this.smartVisibleBranchRefs();
      if (smart.length && !smart.includes(ref)) return false;
    }
    const solo = this.soloBranchSet();
    return solo.size ? solo.has(ref) : !this.hiddenBranchSet().has(ref);
  }

  protected toggleBranchVisibility(event: MouseEvent, ref: string): void {
    event.preventDefault();
    event.stopPropagation();
    this.toggleReferenceFilters([ref], !!this.soloBranches().length);
  }

  protected contextBranchFilterRef(menu: ContextMenuState): string {
    return graphFilterRef(menu.label, menu.kind === 'remote');
  }

  protected toggleContextBranchFilter(menu: ContextMenuState, solo: boolean): void {
    if (this.contextMenu() !== menu || menu.repositoryVisit !== this.git.activeRepositoryReadScope()
      || (menu.kind !== 'branch' && menu.kind !== 'remote')) return;
    const ref = this.contextBranchFilterRef(menu);
    if (this.branchByDecoration().get(ref)?.oid !== menu.oid) return;
    this.toggleReferenceFilters([ref], solo);
    this.actionOverlays.close('context');
  }

  protected clearReferenceFilter(event: Event): void {
    if (!this.branchFilter()) return;
    event.preventDefault();
    event.stopPropagation();
    this.branchFilter.set('');
    queueMicrotask(() => this.branchSearch()?.nativeElement.focus());
  }

  protected clearReferenceFilters(): void {
    this.hiddenBranches.set([]);
    this.soloBranches.set([]);
    this.setSmartBranchVisibility(false);
    this.storeReferenceFilters();
  }

  protected isBranchPinned(name: string): boolean {
    return this.pinnedBranch() === name;
  }

  protected updateCommitSearch(query: string): void {
    this.commitFilter.set(query);
    this.commitSearchIndex.set(0);
    queueMicrotask(() => this.scrollToActiveCommitSearch());
  }

  protected loadMoreHistoryOnScroll(event: Event): void {
    const list = event.currentTarget as HTMLElement;
    if (list.scrollTop !== this.graphScrollTop()) {
      this.dismissGraphReferenceStack();
      this.deferGraphHover();
    }
    this.pendingGraphScrollElement = list;
    if (this.graphScrollFrame !== null) return;
    this.graphScrollFrame = requestAnimationFrame(() => {
      this.graphScrollFrame = null;
      const pending = this.pendingGraphScrollElement;
      this.pendingGraphScrollElement = null;
      if (!pending || pending !== this.commitListElement) return;
      const verticalChanged = pending.scrollTop !== this.observedGraphScrollTop;
      this.updateGraphViewport(pending);
      // Horizontal movement doesn't approach the end of history. A wheel
      // frame may also have already updated this vertical position.
      if (verticalChanged) this.prefetchOlderHistory(pending);
    });
  }

  protected updateCommitFilesViewport(event: Event): void {
    const top = (event.currentTarget as HTMLElement).scrollTop;
    this.commitFilesFirstRow.set(Math.floor(Math.max(0, top) / COMMIT_FILE_ROW_HEIGHT));
  }

  protected updateWorkingTreeFilesViewport(section: WorkingTreeFileListSection, event: Event): void {
    const list = event.currentTarget as HTMLElement;
    const scrollTop = list.scrollTop;
    if (scrollTop === this.workingTreeFilesScrollTop[section]()) return;
    this.workingTreeFilesScrollTop[section].set(scrollTop);
    const viewport = section === 'unstaged' ? this.unstagedFilesViewport() : this.stagedFilesViewport();
    // Refresh only this viewport before the browser paints the new scroll position.
    viewport?.render();
    // WebKit can clamp the offset while the old row window is being replaced.
    // Restore the requested position against the now-complete window.
    if (list.scrollTop !== scrollTop) list.scrollTop = scrollTop;
  }

  private virtualReferenceWindow<T>(list: VirtualReferenceList, items: readonly T[]): VirtualWindow<T> {
    return calculateVirtualWindow(
      items,
      this.referenceListScrollTop[list](),
      this.referenceListViewportHeight[list](),
      REFERENCE_LIST_ROW_HEIGHT,
      0,
      REFERENCE_LIST_OVERSCAN_ROWS,
    );
  }

  protected updateReferenceListHeight(list: VirtualReferenceList, height: number): void {
    this.referenceListViewportHeight[list].set(Math.max(REFERENCE_LIST_ROW_HEIGHT, height));
  }

  protected updateReferenceListViewport(list: VirtualReferenceList, event: Event): void {
    const element = event.currentTarget as HTMLElement;
    if (element.scrollTop !== this.referenceListScrollTop[list]()) {
      this.referenceListScrollTop[list].set(element.scrollTop);
    }
    const viewportHeight = Math.max(REFERENCE_LIST_ROW_HEIGHT, element.clientHeight);
    if (viewportHeight !== this.referenceListViewportHeight[list]()) {
      this.referenceListViewportHeight[list].set(viewportHeight);
    }
  }

  protected handleReferenceListKeydown(list: VirtualReferenceList, event: KeyboardEvent): void {
    if (event.key !== 'Tab' || !(event.target instanceof HTMLElement)) return;
    const row = event.target.closest<HTMLElement>('[data-reference-index]');
    if (!row) return;
    const rowIndex = Number(row.dataset['referenceIndex']);
    if (!Number.isInteger(rowIndex)) return;

    const controls = [...row.querySelectorAll<HTMLElement>(
      'button:not(:disabled), a[href], input:not(:disabled), [tabindex]:not([tabindex="-1"])',
    )];
    const focusedControl = controls.findIndex((control) => control === document.activeElement);
    if (focusedControl < 0) return;

    const nextIndex = event.shiftKey
      ? focusedControl === 0 ? rowIndex - 1 : -1
      : focusedControl === controls.length - 1 ? rowIndex + 1 : -1;
    if (nextIndex < 0 || nextIndex >= this.referenceListLength(list)) return;

    event.preventDefault();
    const viewport = event.currentTarget as HTMLElement;
    const top = nextIndex * REFERENCE_LIST_ROW_HEIGHT;
    viewport.scrollTop = top;
    this.referenceListScrollTop[list].set(top);
    this.referenceListViewportHeight[list].set(
      Math.max(REFERENCE_LIST_ROW_HEIGHT, viewport.clientHeight),
    );
    requestAnimationFrame(() => {
      const nextRow = viewport.querySelector<HTMLElement>(
        `[data-reference-index="${nextIndex}"]`,
      );
      const nextControls = nextRow?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], input:not(:disabled), [tabindex]:not([tabindex="-1"])',
      );
      nextControls?.item(event.shiftKey ? nextControls.length - 1 : 0)?.focus();
    });
  }

  private referenceListLength(list: VirtualReferenceList): number {
    switch (list) {
      case 'local': return this.visibleBranches().length;
      case 'remote': return this.remoteSidebarRows().length;
      case 'tags': return this.visibleTags().length;
      case 'stashes': return this.visibleStashes().length;
    }
  }

  protected handleWorkingTreeFileListNavigation(section: WorkingTreeFileListSection, event: KeyboardEvent): void {
    if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'Home' && event.key !== 'End') return;
    const list = event.currentTarget as HTMLElement;
    event.preventDefault();
    event.stopPropagation();
    const top = event.key === 'Home' ? 0 : Math.max(0, list.scrollHeight - list.clientHeight);
    const viewport = section === 'unstaged' ? this.unstagedFilesViewport() : this.stagedFilesViewport();
    // Render the destination before scrolling. Replacing virtual rows after the
    // jump lets WebKit adjust the scroll offset away from the requested edge.
    if (this.workingTreeFilesScrollTop[section]() !== top) {
      this.workingTreeFilesScrollTop[section].set(top);
      viewport?.render();
    }
    list.scrollTop = event.key === 'Home' ? 0 : list.scrollHeight;
    this.updateWorkingTreeFilesViewport(section, event);
  }

  private prefetchOlderHistory(list: HTMLElement): void {
    if (this.graphScrollbarDrag) return;
    const repository = this.git.repository();
    if (!repository?.historyTruncated || this.git.historyLoading()) return;
    const height = list.clientHeight;
    if (height <= 0) return;
    const scrollableHeight = list.scrollHeight - height;
    // At the top, fetch only to fill an underfull viewport. A tall window
    // can be within one viewport of the bottom before the user has scrolled.
    if (list.scrollTop <= 0 && scrollableHeight > 0) return;
    const remaining = scrollableHeight - list.scrollTop;
    const lookahead = Math.max(COMMIT_ROW_HEIGHT * HISTORY_PREFETCH_ROWS, height * 6);
    // The initial page is deliberately smaller than the usual lookahead.
    // Don't fetch the second page at the top just because the graph mounted.
    // Still fill a short viewport and prefetch well before the user hits the end.
    const threshold = Math.min(lookahead, Math.max(height, scrollableHeight / 2));
    if (remaining > threshold) return;
    void this.git.loadMoreHistory().then((loaded) => {
      if (!loaded || this.commitListElement !== list) return;
      // A microtask can still see the previous page's scrollHeight.
      afterNextRender({
        read: () => {
          if (this.commitListElement === list) this.prefetchOlderHistory(list);
        },
      }, { injector: this.injector });
    });
  }

  protected navigateCommitSearch(direction: -1 | 1): void {
    const count = this.commitSearchMatches().length;
    if (!count) return;
    this.commitSearchIndex.update((index) => (index + direction + count) % count);
    queueMicrotask(() => this.scrollToActiveCommitSearch());
  }

  protected handleCommitSearchKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      this.navigateCommitSearch(event.shiftKey ? -1 : 1);
    } else if (event.key === 'Escape' && this.commitFilter()) {
      event.preventDefault();
      event.stopPropagation();
      this.updateCommitSearch('');
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.commitSearchExpanded.set(false);
      queueMicrotask(() => this.commitSearchToggle()?.nativeElement.focus());
    }
  }

  protected clearCommitSearch(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.updateCommitSearch('');
    queueMicrotask(() => this.commitSearch()?.nativeElement.focus());
  }

  protected focusCommitSearch(): void {
    this.commitSearchExpanded.set(true);
    window.setTimeout(() => {
      const input = this.commitSearch()?.nativeElement;
      input?.focus();
      input?.select();
    });
  }

  protected openHistorySearch(
    mode: HistorySearchOpenOptions['mode'] = 'search',
    returnFocus: HTMLElement | null = document.activeElement instanceof HTMLElement ? document.activeElement : null,
    base?: string,
  ): void {
    if (!this.git.repository()) return;
    const request: HistorySearchOpenOptions = { mode, returnFocus, scope: this.git.activeRepositoryReadScope(), base };
    const panel = this.repositoryHistorySearch();
    if (panel) {
      this.historySearchRequested.set(null);
      panel.open(request);
    } else this.historySearchRequested.set(request);
  }

  protected closeHistorySearchLoader(): void {
    const request = this.historySearchRequested();
    const surface = this.historyLoaderClose()?.nativeElement.closest<HTMLElement>('[role="dialog"]');
    this.historySearchRequested.set(null);
    if (!request || request.scope !== this.git.activeRepositoryReadScope()) return;
    setTimeout(() => {
      if (request.scope === this.git.activeRepositoryReadScope()
        && !this.historySearchRequested() && !this.repositoryHistorySearch()?.opened()) {
        restoreHistorySearchFocus(surface, request.returnFocus,
          this.historySearchToggle()?.nativeElement, this.commitSearchToggle()?.nativeElement);
      }
    });
  }

  protected handleCommitSearchFocusOut(event: FocusEvent): void {
    const container = event.currentTarget as HTMLElement;
    window.setTimeout(() => {
      if (!this.commitFilter().trim() && !container.contains(document.activeElement)) {
        this.commitSearchExpanded.set(false);
      }
    }, 0);
  }

  private scrollToActiveCommitSearch(): void {
    const oid = this.activeCommitSearchOid();
    if (!oid) return;
    this.scrollGraphCommitIntoView(oid, 'center', 'smooth');
  }

  protected jumpToReference(event: Event, oid: string): void {
    event.preventDefault();
    event.stopPropagation();
    void this.jumpToCommit(oid);
  }

  protected returnToHead(): void {
    const oid = this.git.repository()?.headOid;
    if (!oid) return;
    this.updateCommitSearch('');
    this.authorFilter.set(null);
    this.authorFilterOpen.set(false);
    this.clearReferenceFilters();
    this.selectCommit(oid);
    this.scrollGraphCommitIntoView(oid, 'center', 'smooth');
  }

  protected activateGraphScrollMarker(marker: GraphScrollMarker): void {
    if (marker.oid) {
      this.selectGraphCommit(marker.oid);
      return;
    }
    const index = this.worktreeWipRows().findIndex((row) => row.worktree.path === marker.worktreePath);
    const row = index >= 0 ? this.worktreeWipRows()[index] : null;
    if (!row) return;
    this.selectWorktreeGraphRow(row.worktree);
    const target = index * WORKTREE_ROW_HEIGHT;
    this.graphScrollTop.set(target);
    queueMicrotask(() => this.commitListElement?.scrollTo({ top: target, behavior: 'smooth' }));
  }

  protected viewBisectCommit(oid: string): void {
    const result = this.git.bisectResult();
    const candidate = this.git.bisectCandidate();
    const canView = result ? (result.kind === 'found' ? result.oid === oid : result.possibleOids.includes(oid))
      : candidate?.noCheckout && candidate.oid === oid;
    if (!canView) return;
    // A bisect revision may be outside the loaded graph or on an unlisted
    // ref. The details panel can inspect the exact commit without paging.
    this.selectCommit(oid);
    if (this.graphCommitByOid().has(oid)) {
      queueMicrotask(() => this.scrollGraphCommitIntoView(oid, 'center', 'smooth'));
    }
  }

  protected async jumpToCommit(oid: string): Promise<void> {
    const repository = this.git.repository();
    if (!repository) return;
    const intent = this.beginHistoryNavigation();
    const selection = this.selectedCommit();
    const workingTree = this.changesOpen();
    const worktree = this.selectedWorktreePath();
    const current = () => this.ownsHistoryNavigation(intent) && this.selectedCommit() === selection
      && this.changesOpen() === workingTree && this.selectedWorktreePath() === worktree;
    let summary: CommitSummary | undefined;
    if (!this.graphCommitByOid().has(oid) && !repository.stashes.some(stash => stash.oid === oid)) {
      // A ref can point beyond the graph cursor (or outside its current refs).
      // Resolve the exact object instead of advancing an arbitrary history page.
      try {
        summary = await this.git.inspectHistoryCommit(oid);
      } catch (error) {
        if (current()) this.git.error.set(String((error as { message?: unknown })?.message ?? error));
        return;
      }
      if (!current()) return;
      oid = summary.oid;
    }
    const inGraph = this.graphCommitByOid().has(oid);
    if (inGraph) {
      this.updateCommitSearch('');
      this.authorFilter.set(null);
      this.authorFilterOpen.set(false);
      if (!this.visibleGraphRows().some((row) => row.commit.oid === oid)) this.clearReferenceFilters();
    }
    this.selectCommit(oid, summary);
    if (inGraph) {
      queueMicrotask(() => this.scrollGraphCommitIntoView(oid, 'center', 'smooth'));
    }
  }

  /**
   * Vertical scrolling only moves the virtualized rows. Sideways scrolling mirrors
   * the offset without remeasuring scrollbar chrome; resize/column paths do that.
   */
  private updateGraphViewport(list: HTMLElement, resized = false): void {
    // Programmatic navigation can set the render signal before the DOM scrolls.
    // Track the DOM position independently to recognize the later first move.
    this.observedGraphScrollTop = list.scrollTop;
    this.graphScrollTop.set(this.observedGraphScrollTop);
    if (resized) this.graphViewportHeight.set(Math.max(COMMIT_ROW_HEIGHT, list.clientHeight));
    if (resized || list.scrollLeft !== this.graphHeaderScrollLeft) this.syncGraphHeader(list, resized);
  }

  /** The header strip mirrors the history's horizontal scroll and never scrolls vertically. */
  protected restoreGraphHeaderScroll(header: HTMLElement): void {
    if (header.scrollTop !== 0) header.scrollTop = 0;
    const list = this.commitListElement;
    if (!list || Math.abs(header.scrollLeft - list.scrollLeft) < 1) return;
    // A queued header scroll can arrive after the history has already moved again.
    if (Math.abs(list.scrollLeft - this.graphHeaderScrollLeft) >= 1) {
      this.syncGraphHeader(list, false);
      return;
    }
    // Focus moved horizontally into a heading outside the view (for example a resize handle reached
    // with Tab), so scroll the history with it; the list then keeps both aligned within its range.
    if (document.activeElement && header.contains(document.activeElement)) {
      list.scrollLeft = header.scrollLeft;
      this.syncGraphHeader(list, false);
    }
    if (Math.abs(header.scrollLeft - list.scrollLeft) >= 1) header.scrollLeft = list.scrollLeft;
  }

  private syncGraphHeader(list = this.commitListElement, measure = true): void {
    if (!list) {
      this.graphCanScrollLeft.set(false);
      this.graphCanScrollRight.set(false);
      return;
    }
    const width = list.clientWidth;
    if (measure) {
      const style = getComputedStyle(list);
      const borders = (parseFloat(style.borderLeftWidth) || 0) + (parseFloat(style.borderRightWidth) || 0);
      this.graphScrollbarGutter.set(Math.max(0, list.offsetWidth - width - borders));
      this.graphViewportWidth.set(width);
    }
    const left = list.scrollLeft;
    this.graphHeaderScrollLeft = left;
    const header = this.graphColumns()?.nativeElement;
    if (header && header.scrollLeft !== left) header.scrollLeft = left;
    this.graphCanScrollLeft.set(left > 1);
    this.graphCanScrollRight.set(left + width < list.scrollWidth - 1);
  }

  private scrollGraphCommitIntoView(
    oid: string,
    block: 'start' | 'center' | 'end' | 'nearest',
    behavior: ScrollBehavior = 'auto',
  ): void {
    const list = this.commitListElement;
    if (!list) return;
    const index = this.visibleGraphRowIndexByOid().get(oid);
    if (index === undefined) return;

    const rowTop = this.graphWorktreeHeight() + index * COMMIT_ROW_HEIGHT;
    const rowBottom = rowTop + COMMIT_ROW_HEIGHT;
    const viewportTop = list.scrollTop;
    const viewportBottom = viewportTop + list.clientHeight;
    let target = viewportTop;
    if (block === 'start') target = rowTop;
    else if (block === 'center') target = rowTop - (list.clientHeight - COMMIT_ROW_HEIGHT) / 2;
    else if (block === 'end') target = rowBottom - list.clientHeight;
    else if (rowTop < viewportTop) target = rowTop;
    else if (rowBottom > viewportBottom) target = rowBottom - list.clientHeight;

    target = Math.max(0, target);
    this.graphScrollTop.set(target);
    this.graphViewportHeight.set(Math.max(COMMIT_ROW_HEIGHT, list.clientHeight));
    // A long animation scrolls through unrelated virtual windows. If interrupted,
    // the selected commit can be unmounted before it ever comes into view.
    const motion = behavior === 'smooth' && Math.abs(target - viewportTop) > list.clientHeight
      ? 'instant' : behavior;
    queueMicrotask(() => list.scrollTo({ top: target, behavior: motion }));
  }

  protected toggleContextBranchPin(): void {
    const menu = this.contextMenu();
    if (!menu || menu.kind !== 'branch') return;
    this.pinnedBranch.set(this.pinnedBranch() === menu.label ? null : menu.label);
    this.actionOverlays.close('context');
    this.storePinnedBranch();
  }

  protected startBranchDrag(event: DragEvent, name: string): void {
    if (this.git.busy()) {
      event.preventDefault();
      return;
    }
    this.draggedCommit.set(null);
    this.draggedBranch.set(name);
    this.dismissBranchDropMenu();
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('application/x-git-khronos-branch', name);
      event.dataTransfer.setData('text/plain', name);
    }
  }

  protected allowBranchDrop(event: DragEvent, target: string): void {
    if (this.git.busy()) return;
    const commitOid = this.draggedCommit()?.oid
      ?? event.dataTransfer?.getData('application/x-git-khronos-commit');
    const source = this.draggedBranch()
      ?? event.dataTransfer?.getData('application/x-git-khronos-branch');
    const targetBranch = this.git.repository()?.branches.find(
      (branch) => !branch.remote && branch.name === target,
    );
    if ((!source && !commitOid) || source === target || commitOid === targetBranch?.oid) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = commitOid ? 'copy' : 'move';
    this.branchDropTarget.set(target);
  }

  protected dropBranch(event: DragEvent, target: string): void {
    if (this.git.busy()) {
      this.finishBranchDrag();
      return;
    }
    const commitOid = this.draggedCommit()?.oid
      ?? event.dataTransfer?.getData('application/x-git-khronos-commit');
    const source = this.draggedBranch()
      ?? event.dataTransfer?.getData('application/x-git-khronos-branch')
      ?? (commitOid ? null : event.dataTransfer?.getData('text/plain'));
    const draggedCommit = commitOid
      ? this.graphCommitByOid().get(commitOid) ?? null
      : null;
    this.finishBranchDrag();
    if (draggedCommit) {
      const returnFocus = event.currentTarget instanceof HTMLElement
        ? event.currentTarget
        : null;
      const targetBranch = this.git.repository()?.branches.find(
        (branch) => !branch.remote && branch.name === target,
      );
      if (!targetBranch || targetBranch.oid === draggedCommit.oid) return;
      event.preventDefault();
      event.stopPropagation();
      this.openHistoryConfirmation({
        kind: 'cherry-pick',
        oid: draggedCommit.oid,
        oids: [draggedCommit.oid],
        label: draggedCommit.subject || shortLabel(draggedCommit.oid),
        targetBranch: target,
      }, returnFocus);
      return;
    }
    const review = source ? this.captureBranchPair(source, target) : null;
    if (!review) return;
    event.preventDefault();
    event.stopPropagation();
    this.branchDropMenuReturnFocus = event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : null;
    const preferredPosition = { x: event.clientX, y: event.clientY };
    this.branchDropComparison.set(null);
    this.branchDropMenu.set({
      review, preferred: preferredPosition,
      x: Math.max(VIEWPORT_MENU_GUTTER, preferredPosition.x),
      y: Math.max(VIEWPORT_MENU_GUTTER, preferredPosition.y),
    });
    void this.loadBranchDropComparison(review);
  }

  private captureBranchPair(source: string, target: string): ReviewedBranchPair | null {
    const repository = this.git.repository();
    if (!repository || source === target) return null;
    const sourceBranch = repository.branches.find(branch => !branch.remote && branch.name === source);
    const targetBranch = repository.branches.find(branch => !branch.remote && branch.name === target);
    if (!sourceBranch?.oid || !targetBranch?.oid) return null;
    return {
      repositoryId: repository.id, repositoryPath: repository.path, source, target,
      sourceOid: sourceBranch.oid, targetOid: targetBranch.oid,
    };
  }

  private reviewedBranchPairMatches(review: ReviewedBranchPair): boolean {
    const current = this.captureBranchPair(review.source, review.target);
    return current?.repositoryId === review.repositoryId && current.repositoryPath === review.repositoryPath
      && current.sourceOid === review.sourceOid && current.targetOid === review.targetOid;
  }

  private async loadBranchDropComparison(review: ReviewedBranchPair): Promise<void> {
    try {
      const comparison = await this.git.compareBranches(review.repositoryId, review.target, review.source);
      if (this.branchDropMenu()?.review !== review || !this.reviewedBranchPairMatches(review)) return;
      if (comparison.source !== review.source || comparison.target !== review.target) return;
      if (comparison.sourceOid !== review.sourceOid || comparison.targetOid !== review.targetOid) {
        this.dismissBranchDropMenu(true);
        this.git.error.set('A branch changed after you dropped it. Refresh the repository and try again.');
        return;
      }
      this.branchDropComparison.set(comparison);
    } catch {
      // The menu still offers every action; Git validates each one when it runs.
    }
  }

  /** Plain-language relationship and the suggested drop action, when known. */
  protected readonly branchDropAdvice = computed<BranchDropAdvice | null>(() => {
    const operation = this.branchDropMenu()?.review;
    const comparison = this.branchDropComparison();
    if (!operation || !comparison) return null;
    const commits = (count: number) => `${count} ${count === 1 ? 'commit' : 'commits'}`;
    if (!comparison.incomingCount) return { text: `${operation.target} already has every commit from ${operation.source}.`, recommended: null, fastForwardBlocked: false };
    if (!comparison.outgoingCount) return { text: `${operation.target} is ${commits(comparison.incomingCount)} behind and can move forward.`, recommended: 'ff-only' as const, fastForwardBlocked: false };
    return { text: `Both changed: ${commits(comparison.incomingCount)} to bring in, ${commits(comparison.outgoingCount)} only on ${operation.target}.`, recommended: 'merge' as const, fastForwardBlocked: true };
  });

  protected finishBranchDrag(): void {
    this.draggedBranch.set(null);
    this.draggedCommit.set(null);
    this.branchDropTarget.set(null);
  }

  protected startCommitDrag(event: DragEvent, commit: CommitSummary): void {
    if (this.stashForOid(commit.oid)) {
      event.preventDefault();
      return;
    }
    this.draggedBranch.set(null);
    this.draggedCommit.set({
      oid: commit.oid,
      label: commit.subject || shortLabel(commit.oid),
    });
    this.dismissBranchDropMenu();
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'copy';
      event.dataTransfer.setData('application/x-git-khronos-commit', commit.oid);
      event.dataTransfer.setData('text/plain', commit.oid);
    }
  }

  protected async runBranchDrop(strategy: BranchDropStrategy): Promise<void> {
    const review = this.branchDropMenu()?.review;
    if (!review || this.git.busy() || !this.reviewedBranchPairMatches(review)) return;
    this.dismissBranchDropMenu();
    const checkout = strategy === 'rebase' ? review.source : review.target;
    const integrate = strategy === 'rebase' ? review.target : review.source;
    await this.checkoutThenIntegrate(checkout, integrate, strategy, review);
  }

  protected async openInteractiveRebaseFromDrop(): Promise<void> {
    const review = this.branchDropMenu()?.review;
    if (!review || this.git.busy() || !this.reviewedBranchPairMatches(review)) return;
    this.dismissBranchDropMenu();
    await this.openInteractiveRebase(review.source, review.target);
  }

  protected async openInteractiveRebaseFromContext(): Promise<void> {
    const menu = this.contextMenu();
    const source = this.git.repository()?.status.branch;
    if (!menu || menu.kind !== 'branch' || !source || source === menu.label) return;
    this.actionOverlays.close('context');
    await this.openInteractiveRebase(source, menu.label);
  }

  protected async openMergeRebase(): Promise<void> {
    const menu = this.contextMenu();
    const source = this.git.repository()?.status.branch;
    const repositoryId = this.git.activeRepositoryId();
    if (!menu || menu.kind !== 'branch' || !source || !repositoryId || source === menu.label || this.git.busy()) return;
    const returnFocus = this.contextMenuReturnFocus;
    const checkoutScope = this.git.activeRepositoryReadScope();
    this.actionOverlays.close('context');
    const request = ++this.rebaseRequest;
    const pending = { checkoutScope, returnFocus, source, target: menu.label };
    this.pendingMergeRebaseReview.set(pending);
    const current = () => request === this.rebaseRequest && checkoutScope === this.git.activeRepositoryReadScope()
      && this.pendingMergeRebaseReview() === pending;
    const plan = await this.git.prepareMergeRebase(repositoryId, source, pending.target, current);
    if (!current()) return;
    this.pendingMergeRebaseReview.set(null);
    if (plan) this.mergeRebaseReview.set({ repositoryId, checkoutScope, plan, returnFocus });
    else this.restoreDialogFocus(returnFocus);
  }

  protected closePendingMergeRebaseReview(): void {
    const pending = this.pendingMergeRebaseReview();
    if (!pending) return;
    this.pendingMergeRebaseReview.set(null);
    if (pending.checkoutScope === this.git.activeRepositoryReadScope()) this.restoreDialogFocus(pending.returnFocus);
  }

  protected handlePendingMergeRebaseKey(event: KeyboardEvent): void {
    event.stopPropagation();
    if (event.key !== 'Tab' && event.key !== 'Escape') return;
    event.preventDefault();
    if (event.key === 'Escape') this.closePendingMergeRebaseReview();
    else this.rebaseLoaderClose()?.nativeElement.focus();
  }

  protected async openSelectedRebase(): Promise<void> {
    const menu = this.contextMenu();
    const source = this.git.repository()?.status.branch;
    if (!menu || menu.kind !== 'commit' || !source || this.git.busy()) return;
    this.actionOverlays.close('context');
    await this.openInteractiveRebase(source, source, [...menu.oids]);
  }

  protected async openRootRebase(): Promise<void> {
    const menu = this.contextMenu();
    const source = this.git.repository()?.status.branch;
    if (!menu || menu.kind !== 'branch' || menu.label !== source || !source || this.git.busy()) return;
    this.actionOverlays.close('context');
    await this.openInteractiveRebase(source, source, undefined, true);
  }

  protected selectRebaseStep(oid: string): void {
    this.selectedRebaseOid.set(oid);
  }
  protected handleRebaseLoaderKey(event: KeyboardEvent): void {
    if (event.key !== 'Tab' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') this.closeRebaseReviewLoader();
    else this.rebaseLoaderClose()?.nativeElement.focus();
  }
  protected closeRebaseReviewLoader(): void {
    this.rebaseRequest++;
    this.closeInteractiveRebase();
    this.mergeRebaseReview.set(null);
  }
  protected closeInteractiveRebase(): void {
    this.interactiveRebase.set(null);
    this.selectedRebaseOid.set(null);
    this.draggedRebaseOid.set(null);
  }
  protected readonly rebaseAuthorColor = (name: string, email: string): string => this.authorColor(name, email);
  protected moveRebaseStep(oid: string, direction: -1 | 1): void {
    const state = this.interactiveRebase();
    if (!state || state.repositoryId !== this.git.activeRepositoryId() || this.git.busy()) return;
    const index = state.steps.findIndex(step => step.oid === oid);
    const destination = index + direction;
    if (index < 0 || destination < 0 || destination >= state.steps.length) return;
    const steps = [...state.steps];
    [steps[index], steps[destination]] = [steps[destination], steps[index]];
    this.interactiveRebase.set({ ...state, steps });
    this.selectedRebaseOid.set(oid);
  }

  protected updateRebasePlan(steps: RebaseStepView[]): void {
    const state = this.interactiveRebase();
    if (state) this.interactiveRebase.set({ ...state, steps });
  }

  protected setRebaseAction(oid: string, action: RebaseAction): void {
    const state = this.interactiveRebase();
    if (!state) return;
    const index = state.steps.findIndex((step) => step.oid === oid);
    if ((action === 'squash' || action === 'fixup') && !this.canCombineRebaseStep(index)) return;
    this.interactiveRebase.set({
      ...state,
      steps: state.steps.map((step) => step.oid === oid ? { ...step, action } : step),
    });
    this.selectedRebaseOid.set(oid);
  }

  protected canCombineRebaseStep(index: number): boolean {
    return this.interactiveRebase()?.steps.slice(0, index).some((step) => step.action !== 'drop') ?? false;
  }

  protected updateRebaseMessage(oid: string, message: string): void {
    const state = this.interactiveRebase();
    if (!state) return;
    this.interactiveRebase.set({
      ...state,
      steps: state.steps.map((step) => step.oid === oid ? { ...step, message } : step),
    });
  }

  protected setRebaseDestination(oid: string): void {
    const state = this.interactiveRebase();
    if (!state?.destinations || (oid && !state.destinations.some(destination => destination.oid === oid))) return;
    this.interactiveRebase.set({ ...state, ontoOid: oid || undefined });
  }

  protected resetInteractiveRebase(): void {
    const state = this.interactiveRebase();
    if (!state) return;
    const steps = state.original.map((step) => ({ ...step }));
    this.interactiveRebase.set({ ...state, steps });
    this.selectedRebaseOid.set(steps[0]?.oid ?? null);
  }

  protected startRebaseStepDrag(event: DragEvent, oid: string): void {
    this.draggedRebaseOid.set(oid);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', oid);
    }
  }

  protected dropRebaseStep(event: DragEvent, targetOid: string): void {
    event.preventDefault();
    const sourceOid = this.draggedRebaseOid() ?? event.dataTransfer?.getData('text/plain');
    const state = this.interactiveRebase();
    if (!state || !sourceOid || sourceOid === targetOid) return;
    const reordered = state.steps.filter((step) => step.oid !== sourceOid);
    const source = state.steps.find((step) => step.oid === sourceOid);
    const targetIndex = reordered.findIndex((step) => step.oid === targetOid);
    if (!source || targetIndex < 0) return;
    reordered.splice(targetIndex, 0, source);
    this.interactiveRebase.set({ ...state, steps: reordered });
    this.draggedRebaseOid.set(null);
  }

  protected async executeInteractiveRebase(): Promise<void> {
    const state = this.interactiveRebase();
    if (!state || !this.git.requireRecoveryRepository(state.repositoryId)) return;
    if (state.checkoutScope !== this.git.activeRepositoryReadScope()) {
      this.closeInteractiveRebase();
      return;
    }
    if (this.git.busy() || !this.canExecuteInteractiveRebase()) return;
    const steps: InteractiveRebaseStep[] = state.steps.map((step) => ({
      oid: step.oid,
      action: step.action,
      message: step.action === 'reword' ? step.message.trim() : null,
    }));
    this.closeInteractiveRebase();
    await this.git.executeInteractiveRebase(state.source, state.target, steps, state.tips, state.selectionOids, state.root, state.ontoOid, state.base);
    if (state.checkoutScope === this.git.activeRepositoryReadScope() && this.repositoryOperation().rebaseInProgress) this.selectWip();
  }

  protected async controlRebase(action: 'continue' | 'skip' | 'abort'): Promise<void> {
    if (action === 'continue') await this.git.continueRebase();
    else if (action === 'skip') await this.git.skipRebase();
    else await this.git.abortRebase();
    if (this.repositoryOperation().rebaseInProgress) this.selectWip();
  }

  protected async controlMerge(action: 'continue' | 'abort'): Promise<void> {
    if (action === 'continue') await this.git.continueMerge();
    else await this.git.abortMerge();
    if (this.repositoryOperation().mergeInProgress) this.selectWip();
  }

  protected async controlHistoryOperation(action: 'continue' | 'skip' | 'abort' | 'quit'): Promise<void> {
    await this.git.controlHistoryOperation(action);
    if (this.repositoryOperation().historyOperation) this.selectWip();
  }

  protected readonly ownsConflictDetails = (conflict: ConflictDetails): boolean => this.git.conflictDetails() === conflict;
  private readonly conflictLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('conflictLoaderClose');
  private readonly conflictLoaderFocus = afterRenderEffect(() => this.conflictLoaderClose()?.nativeElement.focus());

  protected dispatchConflictEditor(conflict: ConflictDetails, action: ConflictEditorAction): void {
    if (!this.ownsConflictDetails(conflict) || this.fileToolsDialog()) return;
    switch (action.kind) {
      case 'close': this.closeConflictTool(); break;
      case 'reload': void this.openConflictTool(conflict.path); break;
      case 'external':
        if (this.git.conflictReviewCurrent()) this.openFileTools({ kind: 'merge', path: conflict.path });
        break;
      case 'copy': this.useConflictSide(action.side); break;
      case 'edit': this.conflictOutput.set(action.value); break;
      case 'resolve': void this.resolveOpenConflict(action.side); break;
      case 'dismissWarning': this.dismissBackgroundOperationWarningFallback(action.id, action.event); break;
    }
  }

  protected async openConflictTool(path: string): Promise<void> {
    if (this.git.busy()) return;
    const request = ++this.conflictActionRequest;
    if (!this.git.conflictDetails()) {
      this.conflictReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    const details = await this.git.inspectConflict(path);
    if (details) {
      this.conflictOutput.set(details.output ?? details.current ?? details.incoming ?? '');
      afterNextRender(() => {
        if (request !== this.conflictActionRequest || this.git.conflictDetails() !== details) return;
        document.querySelector<HTMLElement>('[aria-label="Close conflict editor"]')?.focus();
      }, { injector: this.injector });
    }
  }

  protected useConflictSide(side: 'current' | 'incoming'): void {
    const details = this.git.conflictDetails();
    if (!details) return;
    this.conflictOutput.set(details[side] ?? '');
  }

  protected async resolveOpenConflict(resolution: 'current' | 'incoming' | 'output' | 'draft'): Promise<void> {
    const details = this.git.conflictDetails();
    if (!details || this.git.busy()) return;
    const request = ++this.conflictActionRequest;
    const checkoutScope = this.git.activeRepositoryReadScope();
    const succeeded = await this.git.resolveConflict(
      details,
      resolution,
      resolution === 'output' || resolution === 'draft' ? this.conflictOutput() : undefined,
    );
    if (request !== this.conflictActionRequest || checkoutScope !== this.git.activeRepositoryReadScope()
      || (this.git.conflictDetails() && this.git.conflictDetails() !== details)) return;
    if (succeeded) this.closeConflictTool(resolution !== 'draft');
    else if (this.git.conflictDetails() === details) afterNextRender(() => {
      if (request !== this.conflictActionRequest || this.git.conflictDetails() !== details) return;
      document.querySelector<HTMLElement>('.merge-tool [role="alert"]')?.focus();
    }, { injector: this.injector });
  }

  protected closeConflictTool(resolved = false): void {
    const request = ++this.conflictActionRequest;
    const checkoutScope = this.git.activeRepositoryReadScope();
    this.git.closeConflict();
    const opener = this.conflictReturnFocus;
    this.conflictReturnFocus = null;
    afterNextRender(() => {
      if (request !== this.conflictActionRequest || checkoutScope !== this.git.activeRepositoryReadScope()) return;
      if (!resolved) {
        if (opener?.isConnected) opener.focus();
        return;
      }
      // The resolved row is gone. Do not steal focus if the user already moved
      // elsewhere, or put focus on an operation's Continue/Abort controls.
      if (document.activeElement !== document.body) return;
      // If a status refresh did not remove the original row, keep its exact
      // keyboard anchor rather than assuming the displayed list changed.
      if (opener?.isConnected && opener.closest('.conflict-section') && opener.getClientRects().length) {
        opener.focus();
        return;
      }
      const panel = this.commitPanel()?.nativeElement;
      if (!panel?.getClientRects().length || panel.classList.contains('panel-hidden')) {
        if (opener?.isConnected && opener.getClientRects().length) opener.focus();
        return;
      }
      const candidates = this.git.repository()?.status.conflicted
        ? [panel.querySelector<HTMLElement>('.conflict-section .open-merge-tool:not(:disabled)'),
           this.conflictedSectionHeading()?.nativeElement, this.moreChangedFiles()?.nativeElement, panel]
        : [panel.querySelector<HTMLElement>('.staged-section .file-section-toggle'), panel];
      candidates.find(candidate => candidate?.getClientRects().length)?.focus();
    }, { injector: this.injector });
  }

  protected handleConflictEditorKey(conflict: ConflictDetails, event: KeyboardEvent): void {
    if (!this.ownsConflictDetails(conflict) || this.fileToolsDialog()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeConflictTool();
      return;
    }
    this.cycleDialogFocus(event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined, event);
  }

  private setSelectedRebaseAction(action: RebaseAction): void {
    const oid = this.selectedRebaseOid();
    if (oid) this.setRebaseAction(oid, action);
  }

  private async openInteractiveRebase(source: string, target: string, selectionOids?: string[], root = false): Promise<void> {
    const repositoryId = this.git.activeRepositoryId();
    if (!repositoryId || this.git.busy()) return;
    const checkoutScope = this.git.activeRepositoryReadScope();
    const request = ++this.rebaseRequest;
    const plan = await this.git.prepareInteractiveRebase(source, target, selectionOids, root);
    if (!plan || request !== this.rebaseRequest || checkoutScope !== this.git.activeRepositoryReadScope()) return;
    const steps = plan.commits.map((commit): RebaseStepView => ({
      ...commit,
      action: 'pick',
    }));
    this.interactiveRebase.set({
      repositoryId,
      checkoutScope,
      source: plan.source,
      target: plan.target,
      base: plan.base,
      tips: plan.tips,
      selectionOids,
      root,
      destinations: selectionOids || root ? this.git.repository()?.branches
        .filter(branch => !plan.commits.some(commit => commit.oid === branch.oid))
        .map(branch => ({ oid: branch.oid, label: branch.name })) : undefined,
      remoteReachableOids: plan.remoteReachableOids ?? [],
      original: steps.map((step) => ({ ...step })),
      steps,
    });
    this.selectedRebaseOid.set(steps[0]?.oid ?? null);
  }

  protected highlightReference(oid: string | null): void {
    if (this.referenceHighlightTimer) {
      clearTimeout(this.referenceHighlightTimer);
      this.referenceHighlightTimer = null;
    }
    this.hoveredReferenceOid.set(oid);
  }

  protected previewReference(oid: string | null): void {
    if (this.referenceHighlightTimer) clearTimeout(this.referenceHighlightTimer);
    this.referenceHighlightTimer = null;
    if (!oid) {
      this.hoveredReferenceOid.set(null);
      return;
    }
    this.referenceHighlightTimer = setTimeout(() => {
      this.referenceHighlightTimer = null;
      this.hoveredReferenceOid.set(oid);
    }, 140);
  }

  protected scheduleTagPreview(event: Event, name: string, oid: string, immediate = false): void {
    if (this.tagPreviewTimer) clearTimeout(this.tagPreviewTimer);
    this.tagPreviewTimer = null;
    const target = event.currentTarget as HTMLElement | null;
    if (!target) return;
    const scope = this.git.activeRepositoryReadScope();
    const open = () => {
      this.tagPreviewTimer = null;
      if (!target.isConnected || scope !== this.git.activeRepositoryReadScope()) return;
      const bounds = target.getBoundingClientRect();
      this.tagPreviewRequest.set({
        name,
        oid,
        scope,
        x: Math.max(8, Math.min(bounds.right + 8, window.innerWidth - 300)),
        y: Math.max(8, Math.min(bounds.top, window.innerHeight - 170)),
      });
      void this.git.inspectTag(name, oid);
    };
    if (immediate) open();
    else this.tagPreviewTimer = setTimeout(open, 240);
  }

  protected closeTagPreview(): void {
    if (this.tagPreviewTimer) clearTimeout(this.tagPreviewTimer);
    this.tagPreviewTimer = null;
    this.tagPreviewRequest.set(null);
    this.git.clearTagInspection();
  }

  protected collapseReferenceStack(event: Event, oid: string): void {
    event.preventDefault();
    event.stopPropagation();
    this.actionOverlays.close('context');
    this.cancelReferenceStackClose();
    this.expandedReferenceStackOid.set(null);
    this.pinnedReferenceStackOid.set(null);
    this.upwardReferenceStackOid.set(null);
    const stack = event.currentTarget as HTMLElement | null;
    this.collapsedReferenceStackOid.set(stack?.matches(':hover') ? oid : null);
    (event.target as HTMLElement | null)?.blur();
    this.highlightReference(null);
  }

  protected releaseReferenceStack(oid: string): void {
    if (this.collapsedReferenceStackOid() === oid) this.collapsedReferenceStackOid.set(null);
  }

  protected openReferenceStack(oid: string, event?: Event): void {
    if (event?.type === 'pointerenter' && (this.graphHoverResumeTimer !== null || this.contextMenu())) return;
    const pinnedOid = this.pinnedReferenceStackOid();
    if (pinnedOid && pinnedOid !== oid) return;
    this.cancelReferenceStackClose();
    if (this.collapsedReferenceStackOid() !== oid) {
      this.expandedReferenceStackOid.set(oid);
      this.positionReferenceStack(oid, event?.currentTarget as HTMLElement | null);
    }
  }

  protected openReferenceStackFromTrigger(event: Event, oid: string, focusFirst = false): void {
    event.preventDefault();
    event.stopPropagation();
    this.prepareActionMenu('stack');
    this.cancelReferenceStackClose();
    const stack = (event.currentTarget as HTMLElement).closest<HTMLElement>('.commit-ref-stack');
    if (!focusFirst && this.pinnedReferenceStackOid() === oid) {
      this.expandedReferenceStackOid.set(null);
      this.pinnedReferenceStackOid.set(null);
      this.upwardReferenceStackOid.set(null);
      this.collapsedReferenceStackOid.set(stack?.matches(':hover') ? oid : null);
      return;
    }
    this.collapsedReferenceStackOid.set(null);
    this.pinnedReferenceStackOid.set(oid);
    this.expandedReferenceStackOid.set(oid);
    this.positionReferenceStack(oid, stack);
    if (focusFirst) this.focusReferenceStackItem(stack);
  }

  protected handleReferenceStackTriggerKeydown(event: KeyboardEvent, oid: string): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.stopPropagation();
      return;
    }
    const contextRequest = event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10');
    if (contextRequest) {
      event.preventDefault();
      event.stopPropagation();
      const trigger = event.currentTarget as HTMLElement;
      const bounds = trigger.getBoundingClientRect();
      trigger.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: bounds.left + Math.min(bounds.width / 2, 24),
        clientY: bounds.bottom,
      }));
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    this.prepareActionMenu('stack');
    this.cancelReferenceStackClose();
    this.collapsedReferenceStackOid.set(null);
    this.pinnedReferenceStackOid.set(oid);
    this.expandedReferenceStackOid.set(oid);
    const stack = (event.currentTarget as HTMLElement).closest<HTMLElement>('.commit-ref-stack');
    this.positionReferenceStack(oid, stack);
    this.focusReferenceStackItem(stack, event.key === 'ArrowUp' || event.key === 'End');
  }

  protected openPrimaryReferenceMenu(event: MouseEvent, decorations: readonly string[], oid: string): void {
    event.preventDefault();
    event.stopPropagation();
    const group = primaryReferenceGroup(this.referenceGroups(decorations));
    if (!group) return;
    // The compact trigger's context action replaces the disclosure, even
    // when the pointer entered the stack immediately before right-clicking.
    const stack = (event.currentTarget as HTMLElement).closest('.commit-ref-stack');
    this.dismissGraphReferenceStack();
    this.collapsedReferenceStackOid.set(stack?.matches(':hover') ? oid : null);
    const branch = this.branchForReferenceGroup(group);
    if (branch) {
      this.openBranchMenu(event, branch.name, oid);
      return;
    }
    const location = group.locations[0];
    if (!location) return;
    switch (location.kind) {
      case 'head':
      case 'local': this.openBranchMenu(event, group.label, oid); break;
      case 'tag': this.openTagMenu(event, location.label, oid); break;
      case 'remote': this.openRemoteMenu(event, location.label, oid); break;
      case 'checkpoint': this.openCheckpointMenu(event, location.decoration, oid); break;
      case 'original': this.openOriginalReferenceMenu(event, location.decoration, oid); break;
    }
  }

  protected handleReferenceStackMenuKeydown(event: KeyboardEvent, oid: string): void {
    const menu = event.currentTarget as HTMLElement;
    const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.cancelReferenceStackClose();
      this.expandedReferenceStackOid.set(null);
      this.pinnedReferenceStackOid.set(null);
      this.upwardReferenceStackOid.set(null);
      const stack = menu.closest<HTMLElement>('.commit-ref-stack');
      this.collapsedReferenceStackOid.set(stack?.matches(':hover') ? oid : null);
      queueMicrotask(() => menu.parentElement
        ?.querySelector<HTMLElement>('.reference-stack-trigger')
        ?.focus({ preventScroll: true }));
      return;
    }
    if (event.key === 'Tab') {
      this.scheduleReferenceStackClose(oid);
      return;
    }
    if (!items.length || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const current = items.indexOf(document.activeElement as HTMLElement);
    let next = current;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length;
    else next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
    items[next].focus({ preventScroll: true });
  }

  protected openDetailReferenceStack(): void {
    this.cancelDetailReferenceStackClose();
    if (this.detailReferenceStackCollapsed()) return;
    this.detailReferenceStackOpen.set(true);
  }

  protected openDetailReferenceStackFromTrigger(event: Event, focusFirst = false): void {
    event.preventDefault();
    event.stopPropagation();
    this.prepareActionMenu('stack');
    this.detailReferenceStackCollapsed.set(false);
    this.openDetailReferenceStack();
    if (focusFirst) {
      this.focusReferenceStackItem(
        (event.currentTarget as HTMLElement).closest<HTMLElement>('.commit-detail-ref-stack'),
      );
    }
  }

  protected handleDetailReferenceStackTriggerKeydown(event: KeyboardEvent): void {
    const contextRequest = event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10');
    if (!contextRequest && !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    this.prepareActionMenu('stack');
    this.detailReferenceStackCollapsed.set(false);
    this.openDetailReferenceStack();
    const stack = (event.currentTarget as HTMLElement).closest<HTMLElement>('.commit-detail-ref-stack');
    this.focusReferenceStackItem(stack, event.key === 'ArrowUp' || event.key === 'End');
  }

  protected handleDetailReferenceStackMenuKeydown(event: KeyboardEvent): void {
    const menu = event.currentTarget as HTMLElement;
    const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.cancelDetailReferenceStackClose();
      this.detailReferenceStackOpen.set(false);
      this.detailReferenceStackCollapsed.set(true);
      queueMicrotask(() => menu.parentElement
        ?.querySelector<HTMLElement>('.detail-reference-stack-trigger')
        ?.focus({ preventScroll: true }));
      return;
    }
    if (event.key === 'Tab') {
      this.scheduleDetailReferenceStackClose();
      return;
    }
    if (!items.length || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const current = items.indexOf(document.activeElement as HTMLElement);
    let next = current;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length;
    else next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
    items[next].focus({ preventScroll: true });
  }

  protected collapseDetailReferenceStack(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.cancelDetailReferenceStackClose();
    this.detailReferenceStackOpen.set(false);
    this.detailReferenceStackCollapsed.set(true);
    const stack = event.currentTarget as HTMLElement;
    queueMicrotask(() => stack.querySelector<HTMLElement>('.detail-reference-stack-trigger')
      ?.focus({ preventScroll: true }));
  }

  protected releaseDetailReferenceStack(): void {
    this.detailReferenceStackCollapsed.set(false);
  }

  protected handleDetailReferenceStackFocusOut(event: FocusEvent): void {
    this.scheduleDetailReferenceStackClose();
    const stack = event.currentTarget as HTMLElement;
    if (!(event.relatedTarget instanceof Node) || !stack.contains(event.relatedTarget)) {
      this.releaseDetailReferenceStack();
    }
  }

  protected scheduleDetailReferenceStackClose(): void {
    this.cancelDetailReferenceStackClose();
    this.detailReferenceStackCloseTimer = setTimeout(() => {
      this.detailReferenceStackCloseTimer = null;
      if (this.commitReferenceStrip()?.stackElement()?.nativeElement.matches(':hover, :focus-within')) return;
      this.detailReferenceStackOpen.set(false);
    }, 160);
  }

  private cancelDetailReferenceStackClose(): void {
    if (!this.detailReferenceStackCloseTimer) return;
    clearTimeout(this.detailReferenceStackCloseTimer);
    this.detailReferenceStackCloseTimer = null;
  }

  private focusReferenceStackItem(stack: HTMLElement | null, last = false): void {
    queueMicrotask(() => requestAnimationFrame(() => {
      const items = Array.from(stack?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
      if (!items.length) return;
      items[last ? items.length - 1 : 0].focus({ preventScroll: true });
    }));
  }

  protected scheduleReferenceStackClose(oid: string, event?: Event): void {
    const stack = event?.currentTarget as HTMLElement | null;
    this.cancelReferenceStackClose();
    this.referenceStackCloseTimer = setTimeout(() => {
      this.referenceStackCloseTimer = null;
      if (stack?.matches(':hover, :focus-within')) return;
      if (this.expandedReferenceStackOid() === oid) {
        this.expandedReferenceStackOid.set(null);
        if (this.pinnedReferenceStackOid() === oid) this.pinnedReferenceStackOid.set(null);
        this.upwardReferenceStackOid.set(null);
      }
    }, 160);
  }

  private positionReferenceStack(oid: string, target: HTMLElement | null): void {
    const stack = target?.classList.contains('commit-ref-stack')
      ? target
      : target?.closest<HTMLElement>('.commit-ref-stack');
    this.upwardReferenceStackOid.set(null);
    if (!stack) return;
    queueMicrotask(() => requestAnimationFrame(() => {
      if (this.expandedReferenceStackOid() !== oid) return;
      const popover = stack.querySelector<HTMLElement>('.reference-stack-popover');
      const history = stack.closest<HTMLElement>('.commit-list');
      if (!popover || !history) return;
      const popoverBox = popover.getBoundingClientRect();
      const stackBox = stack.getBoundingClientRect();
      const historyBox = history.getBoundingClientRect();
      const lowerBoundary = Math.min(window.innerHeight, historyBox.bottom) - 4;
      const upperBoundary = Math.max(0, historyBox.top) + 4;
      const fitsAbove = stackBox.bottom - popoverBox.height >= upperBoundary;
      if (popoverBox.bottom > lowerBoundary && fitsAbove) this.upwardReferenceStackOid.set(oid);
    }));
  }

  private cancelReferenceStackClose(): void {
    if (!this.referenceStackCloseTimer) return;
    clearTimeout(this.referenceStackCloseTimer);
    this.referenceStackCloseTimer = null;
  }

  private dismissGraphReferenceStack(): void {
    this.cancelReferenceStackClose();
    this.expandedReferenceStackOid.set(null);
    this.pinnedReferenceStackOid.set(null);
    this.upwardReferenceStackOid.set(null);
    this.collapsedReferenceStackOid.set(null);
  }

  protected isCommitHighlighted(oid: string): boolean {
    return this.highlightedCommitOids()?.has(oid) ?? false;
  }

  protected isCommitDimmed(oid: string): boolean {
    const highlighted = this.highlightedCommitOids();
    return highlighted !== null && !highlighted.has(oid);
  }

  protected graphSegmentPath(segment: GraphSegment): string {
    return buildGraphSegmentPath(segment);
  }

  protected graphLaneColor(oid: string): number {
    return this.visibleGraphRowByOid().get(oid)?.color ?? 0;
  }

  protected previewCommit(oid: string | null): void {
    if (this.graphHoverResumeTimer !== null) return;
    this.hoveredCommitOid.set(oid);
  }

  protected ghostBranchFor(oid: string): Branch | null {
    const ghost = this.ghostBranch();
    return ghost?.commitOid === oid ? ghost.branch : null;
  }

  protected async checkoutGhostBranch(event: Event, branch: Branch): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    this.hoveredCommitOid.set(null);
    await this.checkoutBranch(branch.name);
  }

  protected selectCommit(oid: string, summary?: CommitSummary, arrowTime?: number): Promise<void> {
    const intent = this.beginHistoryNavigation();
    if (this.commitMessageEditing()) this.cancelCommitMessageEdit();
    this.clearPanelFileSelection();
    this.selectedWorktreePath.set(null);
    this.selectedCommits.set([oid]);
    this.commitSelectionAnchor.set(oid);
    this.selectedCommit.set(oid);
    if (summary?.oid === oid) {
      this.externalHistoryCommit.set(summary);
    } else if (!this.graphCommitByOid().has(oid)) {
      this.externalHistoryCommit.set(null);
      const current = () => this.ownsHistoryNavigation(intent) && this.selectedCommit() === oid;
      void this.git.inspectHistoryCommit(oid).then(summary => {
        if (current()) this.externalHistoryCommit.set(summary);
      }).catch(error => {
        if (current()) this.git.error.set(String(error?.message ?? error));
      });
    }
    this.commitFilesFirstRow.set(0);
    this.changesOpen.set(false);
    // Holding an arrow key shouldn't persist the same preference on every row.
    if (arrowTime === undefined || !this.detailsVisible()) {
      this.setPanelVisibility('commit-panel', true);
    }
    const stash = this.stashForOid(oid);
    return stash ? this.git.inspectStash(stash) : this.git.inspectCommit(oid, null, arrowTime);
  }

  protected handleCommitRowKeydown(event: KeyboardEvent, oid: string): void {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      const commit = this.graphCommitByOid().get(oid);
      if (!commit) return;
      event.preventDefault();
      event.stopPropagation();
      const target = event.currentTarget as HTMLElement;
      const bounds = target.getBoundingClientRect();
      this.contextMenuReturnFocus = target;
      this.openCommitMenu(new MouseEvent('contextmenu', {
        clientX: Math.min(bounds.right - 16, bounds.left + 320),
        clientY: bounds.bottom,
      }), commit, true);
      return;
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.selectCommit(oid);
      return;
    }

    const rows = this.visibleGraphRows();
    const currentIndex = this.visibleGraphRowIndexByOid().get(oid);
    if (currentIndex === undefined) return;

    if (event.key === 'ArrowUp' && currentIndex === 0 && !event.shiftKey
      && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const worktreeRows = Array.from(
        this.commitListElement?.querySelectorAll<HTMLElement>('.wip-row[data-graph-row]') ?? [],
      );
      const previousRow = worktreeRows.at(-1);
      if (!previousRow) return;
      event.preventDefault();
      event.stopPropagation();
      previousRow.click();
      queueMicrotask(() => {
        previousRow.scrollIntoView({ block: 'nearest' });
        previousRow.focus({ preventScroll: true });
      });
      return;
    }

    const arrow = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    const range = matchesShortcut('selectCommitRange', event);
    const boundary = matchesShortcut('firstCommit', event, this.shortcutPlatform)
      || matchesShortcut('lastCommit', event, this.shortcutPlatform);
    if (arrow && !range && !boundary && (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)) return;
    const pageSize = Math.max(1, Math.floor(this.graphViewportHeight() / COMMIT_ROW_HEIGHT) - 1);
    const appleBoundaryShortcut = this.shortcutPlatform === 'apple';
    let nextIndex: number | null = null;
    if (appleBoundaryShortcut && event.key === 'ArrowDown' && matchesShortcut('lastCommit', event, this.shortcutPlatform)) nextIndex = rows.length - 1;
    else if (appleBoundaryShortcut && event.key === 'ArrowUp' && matchesShortcut('firstCommit', event, this.shortcutPlatform)) nextIndex = 0;
    else if (event.key === 'ArrowDown') nextIndex = Math.min(rows.length - 1, currentIndex + 1);
    else if (event.key === 'ArrowUp') nextIndex = Math.max(0, currentIndex - 1);
    else if (event.key === 'PageDown') nextIndex = Math.min(rows.length - 1, currentIndex + pageSize);
    else if (event.key === 'PageUp') nextIndex = Math.max(0, currentIndex - pageSize);
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = rows.length - 1;
    if (nextIndex === null) return;

    event.preventDefault();
    event.stopPropagation();
    const nextOid = rows[nextIndex].commit.oid;
    if (!event.shiftKey && nextIndex === currentIndex && this.selectedCommits().length === 1
      && this.selectedCommit() === nextOid && !this.changesOpen()) return;
    if (range || (!arrow && event.shiftKey)) this.extendCommitSelection(oid, nextOid);
    else this.selectCommit(nextOid, undefined, arrow && !boundary ? event.timeStamp : undefined);
    const previousTop = this.graphScrollTop();
    this.scrollGraphCommitIntoView(nextOid, 'nearest');
    // Programmatic scroll events arrive after the render offset has changed,
    // so the normal scroll handler cannot detect rows moving under the pointer.
    if (arrow && previousTop !== this.graphScrollTop()) this.deferGraphHover();
    // Make the new selection available in the first frame without waiting
    // for the inspector and the rest of the workspace to render.
    const viewport = arrow && !range ? this.graphViewport() : null;
    viewport?.render();
    this.focusGraphRowAfterNavigation(nextOid, event.currentTarget as HTMLElement, !!viewport);
  }

  private focusGraphRowAfterNavigation(oid: string, origin: HTMLElement, rendered = false): void {
    const focus = () => {
      if (this.selectedCommit() !== oid || (document.activeElement !== origin && document.activeElement !== document.body)) return;
      this.commitListElement
        ?.querySelector<HTMLElement>(`[data-commit-oid="${oid}"]`)
        ?.focus({ preventScroll: true });
    };
    // A repeat may arrive before the next frame. Route it to the row we just rendered.
    queueMicrotask(() => {
      if (rendered) focus();
      else requestAnimationFrame(focus);
    });
  }

  protected selectCommitWithModifiers(event: MouseEvent, oid: string): void {
    if (this.consumeColumnResizeClickSuppression()) {
      event.stopPropagation();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && this.changesOpen()) {
      this.startWorkingTreeComparison(oid);
      return;
    }
    this.clearPanelFileSelection();
    this.selectedWorktreePath.set(null);
    const rows = this.visibleGraphRows();
    const indices = this.visibleGraphRowIndexByOid();
    const clickedIndex = indices.get(oid);
    if (clickedIndex === undefined) return;
    const current = this.selectedCommits();
    let selection: string[];
    if (event.shiftKey && current.length) {
      const anchorOid = this.commitSelectionAnchor();
      const anchor = anchorOid ? indices.get(anchorOid) ?? clickedIndex : clickedIndex;
      const start = Math.min(anchor, clickedIndex);
      const end = Math.max(anchor, clickedIndex);
      selection = rows.slice(start, end + 1).map((row) => row.commit.oid);
    } else if (event.ctrlKey || event.metaKey) {
      const selected = new Set(current);
      if (selected.has(oid)) selected.delete(oid);
      else selected.add(oid);
      // Sort only selected rows, not the entire visible graph. Drop
      // stale selections a filter or history update no longer displays.
      selection = [...selected].filter(candidate => indices.has(candidate))
        .sort((left, right) => indices.get(left)! - indices.get(right)!);
      this.commitSelectionAnchor.set(selected.has(oid) ? oid : selection.at(-1) ?? null);
    } else {
      this.selectCommit(oid);
      return;
    }

    if (!selection.length) {
      this.selectWip();
      return;
    }
    const primaryOid = selection.includes(oid) ? oid : selection.at(-1)!;
    this.applyCommitSelection(selection, primaryOid);
  }

  private extendCommitSelection(focusedOid: string, targetOid: string): void {
    const rows = this.visibleGraphRows();
    const indices = this.visibleGraphRowIndexByOid();
    const targetIndex = indices.get(targetOid);
    if (targetIndex === undefined) return;

    const anchorOid = this.commitSelectionAnchor() ?? focusedOid;
    const anchorIndex = indices.get(anchorOid);
    const start = Math.min(anchorIndex ?? targetIndex, targetIndex);
    const end = Math.max(anchorIndex ?? targetIndex, targetIndex);
    const selection = rows.slice(start, end + 1).map((row) => row.commit.oid);
    this.commitSelectionAnchor.set(anchorIndex === undefined ? targetOid : anchorOid);
    this.clearPanelFileSelection();
    this.selectedWorktreePath.set(null);
    this.applyCommitSelection(selection, targetOid);
  }

  /** Both callers provide unique OIDs in visible graph order. */
  private applyCommitSelection(selection: string[], primaryOid: string): void {
    const review = this.commitEditReview();
    if (review && (selection.length !== 1 || selection[0] !== review.targetOid)) this.cancelCommitMessageEdit();
    this.selectedCommits.set(selection);
    this.selectedCommit.set(primaryOid);
    this.changesOpen.set(false);
    this.setPanelVisibility('commit-panel', true);
    if (selection.length === 1) {
      const stash = this.stashForOid(primaryOid);
      if (stash) void this.git.inspectStash(stash);
      else void this.git.inspectCommit(primaryOid);
      return;
    }
    const newest = selection[0];
    const oldest = selection.at(-1)!;
    const indices = this.visibleGraphRowIndexByOid();
    const first = indices.get(newest);
    const last = indices.get(oldest);
    if (first === undefined || last === undefined || (selection.length > 2 && last - first + 1 !== selection.length)) {
      this.git.clearComparisonInspection();
      return;
    }
    void this.git.compareCommits(oldest, newest);
  }

  protected openWorkingDirectory(focusInspector = true): void {
    this.selectWip();
    this.setPanelVisibility('commit-panel', true, focusInspector);
  }

  protected returnFromRevisionInspectorFailure(): void {
    this.openWorkingDirectory(false);
    afterNextRender(() => {
      if (this.changesOpen() && this.canRestoreFocusFrom(null)) {
        this.commitPanelClose()?.nativeElement.focus({ preventScroll: true });
      }
    }, { injector: this.injector });
  }

  protected selectWip(): void {
    this.clearStashHunkQueue();
    this.beginHistoryNavigation();
    if (this.commitMessageEditing()) this.cancelCommitMessageEdit();
    this.clearPanelFileSelection();
    this.selectedWorktreePath.set(null);
    this.selectedCommit.set(null);
    this.selectedCommits.set([]);
    this.commitSelectionAnchor.set(null);
    this.changesOpen.set(true);
    this.diffViewerOpen.set(false);
    this.diffViewerOpener = null;
    this.workingInsightOrigin.set(null);
    this.selectedDiffLineGroups.set([]);
    this.git.showWorkingTree();
  }

  protected async inspectWorkingTreeFile(path: string, staged: boolean): Promise<void> {
    this.selectedDiffLineGroups.set([]);
    await this.git.inspectWorkingTreeFile(path, staged);
    if (this.git.workingTreeFileDiff()) this.openDiffViewer();
  }

  protected async inspectCommitFile(file: CommitFile): Promise<void> {
    const details = this.git.commitDetails();
    this.selectedDiffLineGroups.set([]);
    await this.git.inspectCommitFile(file);
    if (details === this.git.commitDetails() && this.git.commitFileDiff()?.path === file.path) this.openDiffViewer();
  }

  protected async inspectMergeParent(commit: CommitSummary, choice: string): Promise<void> {
    const { oid, parents } = commit;
    if (this.selectedCommit() !== oid || this.selectedStash() || this.changesOpen()
      || this.git.commitComparison() || parents.length < 2 || !parents.includes(choice)) return;
    const parent = choice === parents[0] ? null : choice;
    if (parent === this.git.mergeParentFor(oid) && this.git.commitDetails()?.oid === oid) return;
    const intent = this.beginHistoryNavigation();
    const checkout = this.git.activeCheckoutScope();
    const path = this.diffViewerOpen() ? this.git.selectedCommitFile() : null;
    if (this.diffViewerOpen()) this.closeDiffViewer(false);
    this.actionOverlays.close('file');
    this.clearPanelFileSelection();
    this.commitFilesFirstRow.set(0);
    await this.git.inspectCommit(oid, parent);
    if (!path || !this.ownsHistoryNavigation(intent) || checkout !== this.git.activeCheckoutScope()) return;
    const file = this.git.commitDetails()?.files.find(file => file.path === path);
    if (file && !this.git.selectedCommitFile()) await this.inspectCommitFile(file);
  }

  protected async inspectComparisonFile(file: CommitFile): Promise<void> {
    this.selectedDiffLineGroups.set([]);
    await this.git.inspectComparisonFile(file);
    if (this.git.comparisonFileDiff()) this.openDiffViewer();
  }

  protected selectPanelFile(
    event: MouseEvent,
    file: CommitFile,
    source: 'commit' | 'comparison',
    files: CommitFile[],
  ): void {
    const sameSource = this.panelFileSelectionSource() === source;
    const current = sameSource ? this.selectedPanelFiles() : [];
    let selected: string[];
    if (event.shiftKey && sameSource && this.panelFileSelectionAnchor()) {
      const anchorIndex = files.findIndex((candidate) => candidate.path === this.panelFileSelectionAnchor());
      const clickedIndex = files.findIndex((candidate) => candidate.path === file.path);
      const start = Math.min(anchorIndex < 0 ? clickedIndex : anchorIndex, clickedIndex);
      const end = Math.max(anchorIndex < 0 ? clickedIndex : anchorIndex, clickedIndex);
      selected = files.slice(start, end + 1).map((candidate) => candidate.path);
    } else if (event.ctrlKey || event.metaKey) {
      const paths = new Set(current);
      if (paths.has(file.path)) paths.delete(file.path);
      else paths.add(file.path);
      selected = files.map((candidate) => candidate.path).filter((path) => paths.has(path));
      this.panelFileSelectionAnchor.set(paths.has(file.path) ? file.path : selected.at(-1) ?? null);
    } else {
      selected = [file.path];
      this.panelFileSelectionAnchor.set(file.path);
    }
    this.panelFileSelectionSource.set(selected.length ? source : null);
    this.selectedPanelFiles.set(selected);
    if (event.shiftKey || event.ctrlKey || event.metaKey) return;
    if (source === 'comparison') void this.inspectComparisonFile(file);
    else void this.inspectCommitFile(file);
  }

  protected isPanelFileSelected(path: string, source: 'commit' | 'comparison'): boolean {
    if (this.panelFileSelectionSource() === source && this.selectedPanelFiles().length) {
      return this.selectedPanelFiles().includes(path);
    }
    return source === 'comparison'
      ? this.git.selectedComparisonFile() === path
      : this.git.selectedCommitFile() === path;
  }

  protected setDiffViewMode(mode: DiffViewMode): void {
    try {
      localStorage.setItem('git-khronos.diff.view-mode', mode);
    } catch {
      // The selected diff layout remains active for this session.
    }
    if (this.diffInsightMode() === 'diff' && this.diffViewMode() === mode) return;
    const position = this.captureDiffViewport();
    this.diffInsightMode.set('diff');
    this.diffViewMode.set(mode);
    this.afterDiffRender(() => {
      if (position) this.restoreDiffViewport(position);
      else this.scrollToDiffHunk(this.activeDiffHunk(), 'auto');
    });
  }

  private afterDiffRender(callback: () => void): void {
    this.stopDiffViewportTracking?.();
    const diff = this.activeDiff();
    const repoId = this.git.activeRepositoryId();
    const generation = this.diffViewerGeneration;
    const mode = this.diffViewMode();
    const request = ++this.diffScrollRequest;
    afterNextRender(() => {
      if (request !== this.diffScrollRequest || generation !== this.diffViewerGeneration || this.git.activeRepositoryId() !== repoId || this.activeDiff() !== diff || !this.diffViewerOpen() || this.diffInsightMode() !== 'diff' || this.diffViewMode() !== mode) return;
      callback();
    }, { injector: this.injector });
  }

  private captureDiffViewport(): DiffViewportPosition | null {
    const primary = this.diffWorkspace()?.nativeElement.querySelector<HTMLElement>('.diff-primary-view');
    const scroller = primary?.querySelector<HTMLElement>('.split-diff-body') ?? primary;
    if (!scroller?.getClientRects().length) return null;
    const bounds = scroller.getBoundingClientRect();
    const top = bounds.top + scroller.clientTop;
    let anchor: DiffViewportPosition['anchor'] = null;
    // Hit-test only the visible viewport. Measuring every line forces skipped
    // content-visibility rows to lay out and can move the very anchor we save.
    for (let y = 1; y < scroller.clientHeight && !anchor; y += 4) {
      for (const fraction of [0.75, 0.25]) {
        const x = bounds.left + scroller.clientLeft + scroller.clientWidth * fraction;
        const line = document.elementFromPoint(x, top + y)?.closest<HTMLElement>('[data-diff-old-line], [data-diff-new-line]');
        if (!line || !scroller.contains(line)) continue;
        const attribute = line.hasAttribute('data-diff-new-line') ? 'data-diff-new-line' : 'data-diff-old-line';
        anchor = { attribute, line: line.getAttribute(attribute)!, offset: line.getBoundingClientRect().top - top };
        break;
      }
    }
    return { top: scroller.scrollTop, left: scroller.scrollLeft, anchor };
  }

  private restoreDiffViewport(position: DiffViewportPosition): void {
    if (this.diffWorkspacePanel()?.restoreWindowPosition(position)) return;
    const primary = this.diffWorkspace()?.nativeElement.querySelector<HTMLElement>('.diff-primary-view');
    const scroller = primary?.querySelector<HTMLElement>('.split-diff-body') ?? primary;
    if (!scroller) return;
    let top = position.top;
    const anchor = position.anchor;
    const line = anchor ? scroller.querySelector<HTMLElement>(`[${anchor.attribute}="${anchor.line}"]`) : null;
    if (line && anchor) {
      // Reveal the anchor before measuring it, so content-visibility has laid
      // out the target instead of returning an offscreen estimated position.
      line.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'auto' });
      const rect = line.getBoundingClientRect();
      // A wrapped source line may become shorter in the new layout. Keep at
      // least its last pixel visible rather than scrolling past that line.
      const offset = Math.max(anchor.offset, 1 - rect.height);
      top = scroller.scrollTop + rect.top - scroller.getBoundingClientRect().top - scroller.clientTop - offset;
    }
    // Layout continuity is immediate; explicit change navigation can animate.
    scroller.scrollTo({ top, left: position.left, behavior: 'auto' });
    if (line && anchor && this.diffWordWrap()) this.trackDiffViewport(scroller, line, anchor.offset, position.left);
  }

  private trackDiffViewport(scroller: HTMLElement, line: HTMLElement, offset: number, left: number): void {
    this.stopDiffViewportTracking?.();
    const content = scroller.querySelector('.diff-lines');
    if (!content || typeof ResizeObserver === 'undefined') return;
    const request = this.diffScrollRequest;
    const generation = this.diffViewerGeneration;
    const diff = this.activeDiff();
    const repoId = this.git.activeRepositoryId();
    let frame: number | null = null;
    let expectedTop = scroller.scrollTop;
    const current = () => request === this.diffScrollRequest && generation === this.diffViewerGeneration && this.git.activeRepositoryId() === repoId && this.activeDiff() === diff && this.diffViewerOpen() && this.diffInsightMode() === 'diff' && scroller.isConnected && line.isConnected;
    const stop = () => {
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
      for (const type of ['wheel', 'pointerdown', 'touchstart', 'keydown']) scroller.removeEventListener(type, stop);
      scroller.removeEventListener('scroll', manualScroll);
      if (this.stopDiffViewportTracking === stop) this.stopDiffViewportTracking = null;
    };
    const manualScroll = () => {
      if (Math.abs(scroller.scrollTop - expectedTop) > 1) stop();
    };
    const observer = new ResizeObserver(() => {
      if (!current()) { stop(); return; }
      const rect = line.getBoundingClientRect();
      const desired = Math.max(offset, 1 - rect.height);
      const delta = rect.top - scroller.getBoundingClientRect().top - scroller.clientTop - desired;
      if (Math.abs(delta) < 1) return;
      const top = Math.max(0, Math.min(scroller.scrollTop + delta, scroller.scrollHeight - scroller.clientHeight));
      // At the beginning/end of a file, centering can be impossible. Do not
      // schedule resize corrections forever against a clamped scroll boundary.
      if (Math.abs(top - scroller.scrollTop) < 1) return;
      // Wrapped rows are measured as content-visibility reveals them. Realign
      // only the owned anchor; disconnect during writes to avoid resize loops.
      observer.disconnect();
      scroller.scrollTo({ top, left, behavior: 'auto' });
      expectedTop = scroller.scrollTop;
      frame = requestAnimationFrame(() => {
        frame = null;
        if (current()) observer.observe(content);
        else stop();
      });
    });
    this.stopDiffViewportTracking = stop;
    for (const type of ['wheel', 'pointerdown', 'touchstart', 'keydown']) scroller.addEventListener(type, stop, { passive: true });
    scroller.addEventListener('scroll', manualScroll, { passive: true });
    observer.observe(content);
  }

  protected handleDiffModeKeydown(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    const buttons = Array.from(
      (event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[data-diff-mode]'),
    );
    if (!buttons.length) return;
    const current = Math.max(0, buttons.indexOf(document.activeElement as HTMLButtonElement));
    let next = current;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = buttons.length - 1;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (current - 1 + buttons.length) % buttons.length;
    else next = (current + 1) % buttons.length;
    const mode = buttons[next].dataset['diffMode'];
    if (mode !== 'hunk' && mode !== 'inline' && mode !== 'split') return;
    event.preventDefault();
    event.stopPropagation();
    this.setDiffViewMode(mode);
    buttons[next].focus();
  }

  protected navigateDiffHunk(direction: -1 | 1): void {
    const count = this.diffWorkspacePanel()?.diffHunks().length ?? 0;
    if (!count) return;
    const index = Math.max(0, Math.min(this.activeDiffHunk() + direction, count - 1));
    if (this.diffInsightMode() === 'diff') {
      this.jumpToDiffHunk(index);
      return;
    }
    const previousFocus = document.activeElement;
    this.activeDiffHunk.set(index);
    this.showFileDiff();
    this.afterDiffRender(() => {
      this.scrollToDiffHunk(this.activeDiffHunk());
      if (document.activeElement === previousFocus || document.activeElement === document.body) {
        const primary = this.diffWorkspace()?.nativeElement.querySelector<HTMLElement>('.diff-primary-view');
        (primary?.querySelector<HTMLElement>('.split-diff-body') ?? primary)?.focus({ preventScroll: true });
      }
    });
  }

  protected async navigateDiffFile(direction: -1 | 1): Promise<void> {
    if (this.git.detailsBusy()) return;
    const currentIndex = this.activeDiffFileIndex();
    await this.selectDiffFile(currentIndex + direction, false);
  }

  protected toggleDiffFileMenu(event: MouseEvent): void {
    event.stopPropagation();
    this.diffFileMenuOpen.update(open => !open);
  }

  protected closeDiffFileMenu(restoreFocus = false): void {
    this.diffFileMenuOpen.set(false);
    if (restoreFocus) setTimeout(() => this.diffWorkspace()?.nativeElement.querySelector<HTMLButtonElement>('.diff-file-position')?.focus({ preventScroll: true }));
  }

  protected diffFileTargetPath(target: DiffFileNavigationTarget): string {
    return target.source === 'working' ? target.path : target.file.path;
  }

  protected diffFileTargetStatus(target: DiffFileNavigationTarget): string {
    // The target already owns the relevant side of the status entry. Looking
    // it up again for every row makes opening a large file menu quadratic.
    return (target.source === 'working' ? target.status : target.file.status.charAt(0)) || '?';
  }

  protected diffFileStatusLabel(status: string): string {
    const labels: Record<string, string> = {
      M: 'Modified', A: 'Added', D: 'Deleted', R: 'Renamed', C: 'Copied',
      T: 'Type changed', U: 'Unmerged', '?': 'Untracked',
    };
    return `Change status: ${labels[status] ?? status}`;
  }

  protected diffFileTargetContext(target: DiffFileNavigationTarget): string {
    if (target.source === 'working') return target.staged ? 'Staged' : 'Unstaged';
    return target.source === 'comparison' ? 'Comparison' : 'Commit';
  }

  protected diffFileTargetKey(target: DiffFileNavigationTarget): string {
    return target.source === 'working'
      ? `working:${target.staged ? 'staged' : 'unstaged'}:${target.path}`
      : `${target.source}:${target.file.path}`;
  }

  protected async selectDiffFile(index: number, restoreFocus = true): Promise<void> {
    if (this.git.detailsBusy()) return;
    const target = this.activeDiffFileTargets()[index];
    if (!target) return;
    this.diffFileMenuOpen.set(false);
    if (target.source === 'working') {
      await this.inspectWorkingTreeFile(target.path, target.staged);
    } else {
      this.panelFileSelectionSource.set(target.source);
      this.panelFileSelectionAnchor.set(target.file.path);
      this.selectedPanelFiles.set([target.file.path]);
      if (target.source === 'comparison') await this.inspectComparisonFile(target.file);
      else await this.inspectCommitFile(target.file);
    }
    if (restoreFocus) setTimeout(() => this.diffWorkspace()?.nativeElement.querySelector<HTMLButtonElement>('.diff-file-position')?.focus({ preventScroll: true }));
  }

  protected jumpToDiffHunk(index: number): void {
    this.activeDiffHunk.set(index);
    this.afterDiffRender(() => this.scrollToDiffHunk(index));
  }

  /** Commit reference actions remain owned by the active workspace. */
  readonly commitReferenceStripView = {
    detailReferenceStackCollapsed: () => this.detailReferenceStackCollapsed(),
    detailReferenceStackOpen: () => this.detailReferenceStackOpen(),
    tagPreview: () => this.tagPreview(),
    ...bindViewActions(this, {
      branchForDecoration: this.branchForDecoration,
      branchForReferenceGroup: this.branchForReferenceGroup,
      branchTrackingLabel: this.branchTrackingLabel,
      checkoutBranch: this.checkoutBranch,
      checkoutRemoteBranch: this.checkoutRemoteBranch,
      closeTagPreview: this.closeTagPreview,
      collapseDetailReferenceStack: this.collapseDetailReferenceStack,
      compactReferenceSummary: this.compactReferenceSummary,
      decorationKind: this.decorationKind,
      decorationLabel: this.decorationLabel,
      graphLaneColor: this.graphLaneColor,
      handleDetailReferenceStackFocusOut: this.handleDetailReferenceStackFocusOut,
      handleDetailReferenceStackMenuKeydown: this.handleDetailReferenceStackMenuKeydown,
      handleDetailReferenceStackTriggerKeydown: this.handleDetailReferenceStackTriggerKeydown,
      handleReferenceActionKeydown: this.handleReferenceActionKeydown,
      jumpToReference: this.jumpToReference,
      openBranchMenu: this.openBranchMenu,
      openCheckpointMenu: this.openCheckpointMenu,
      openDetailReferenceStack: this.openDetailReferenceStack,
      openDetailReferenceStackFromTrigger: this.openDetailReferenceStackFromTrigger,
      openOriginalReferenceMenu: this.openOriginalReferenceMenu,
      openRemoteMenu: this.openRemoteMenu,
      openTagMenu: this.openTagMenu,
      referenceGroupHeading: this.referenceGroupHeading,
      referenceGroups: this.referenceGroups,
      releaseDetailReferenceStack: this.releaseDetailReferenceStack,
      remoteIconForDecoration: this.remoteIconForDecoration,
      scheduleDetailReferenceStackClose: this.scheduleDetailReferenceStackClose,
      scheduleTagPreview: this.scheduleTagPreview,
    }),
  };

  /** Revision presentation can load separately; the shell still owns selection and reviews. */
  readonly revisionInspectorView = {
    changedFilesOpen: this.changedFilesOpen,
    commitEditFormView: this.commitEditFormView,
    commitEditReview: this.commitEditReview,
    commitMessageEditing: this.commitMessageEditing,
    commitReferenceStripView: this.commitReferenceStripView,
    contextMenu: this.contextMenu,
    displayedCommitFiles: this.displayedCommitFiles,
    displayedComparisonFiles: this.displayedComparisonFiles,
    fileFilter: this.fileFilter,
    fileFilterQuery: this.fileFilterQuery,
    git: { busy: this.git.busy, browserPreview: this.git.browserPreview, commitComparison: this.git.commitComparison,
      commitDetails: this.git.commitDetails, choosingComparisonPatchDestination: this.git.choosingComparisonPatchDestination,
      detailsBusy: this.git.detailsBusy, inspectedStashReference: this.git.inspectedStashReference,
      mergeParentFor: this.git.mergeParentFor.bind(this.git),
      saveComparisonPatch: this.git.saveComparisonPatch.bind(this.git) },
    revisionFileWindows: this.revisionFileWindows,
    selectedCommitBody: this.selectedCommitBody,
    selectedCommitChildren: this.selectedCommitChildren,
    selectedCommitCoAuthors: this.selectedCommitCoAuthors,
    selectedCommitData: this.selectedCommitData,
    selectedCommitRows: this.selectedCommitRows,
    selectedStash: this.selectedStash,
    selectedStashFile: this.selectedStashFile,
    selectionIsContiguous: this.selectionIsContiguous,
    setFileFilter: (value: string) => this.fileFilter.set(value),
    toggleChangedFiles: () => this.changedFilesOpen.update(open => !open),
    updateCommitFilesHeight: (height: number) => this.commitFilesViewportHeight.set(height),
    workingTreeSortAscending: this.workingTreeSortAscending,
    workingTreeViewMode: this.workingTreeViewMode,
    ...bindViewActions(this, {
      applyStashFromMenu: this.applyStashFromMenu,
      authorColor: this.authorColor,
      beginCommitMessageEdit: this.beginCommitMessageEdit,
      canEditSelectedCommitMessage: this.canEditSelectedCommitMessage,
      cancelReviewedCommitEdit: this.cancelReviewedCommitEdit,
      compareSelectedCommitWithWorkingTree: this.compareSelectedCommitWithWorkingTree,
      fileDirectory: this.fileDirectory,
      fileName: this.fileName,
      handleCommitFileActionKeydown: this.handleCommitFileActionKeydown,
      inspectMergeParent: this.inspectMergeParent,
      handleFileViewModeKeydown: this.handleFileViewModeKeydown,
      initials: this.initials,
      isCommitDirectoryCollapsed: this.isCommitDirectoryCollapsed,
      isPanelFileSelected: this.isPanelFileSelected,
      jumpToCommit: this.jumpToCommit,
      openCommitFileMenu: this.openCommitFileMenu,
      openCommitMenu: this.openCommitMenu,
      relatedCommitSubject: this.relatedCommitSubject,
      removeReviewedCommitCoAuthor: this.removeReviewedCommitCoAuthor,
      removeSelectedCommitCoAuthor: this.removeSelectedCommitCoAuthor,
      requestApplySelectedStashFile: this.requestApplySelectedStashFile,
      requestSelectedCommitCherryPick: this.requestSelectedCommitCherryPick,
      selectPanelFile: this.selectPanelFile,
      setWorkingTreeViewMode: this.setWorkingTreeViewMode,
      shortOid: this.shortOid,
      submitCommitMessageEdit: this.submitCommitMessageEdit,
      toggleCommitDirectory: this.toggleCommitDirectory,
      toggleWorkingTreeSort: this.toggleWorkingTreeSort,
      updateCommitEditField: this.updateCommitEditField,
      updateCommitFilesViewport: this.updateCommitFilesViewport,
    }),
  };

  /** Renderer model for the on-demand diff. Repository and viewport state stay in the shell. */
  readonly diffWorkspaceView = {
    activeDiff: () => this.activeDiff(),
    activeDiffCommitContext: () => this.activeDiffCommitContext(),
    activeDiffFileChangeStats: () => this.activeDiffFileChangeStats(),
    activeDiffFileIndex: () => this.activeDiffFileIndex(),
    activeDiffFileStatus: () => this.activeDiffFileStatus(),
    activeDiffFileTargets: () => this.activeDiffFileTargets(),
    activeDiffHunk: () => this.activeDiffHunk(),
    activeDiffLabel: () => this.activeDiffLabel(),
    activeDiffRevision: () => this.activeDiffRevision(),
    activeMediaSelection: () => this.activeMediaSelection(),
    activeWorkingTreeDiff: () => this.activeWorkingTreeDiff(),
    diffFileMenuOpen: () => this.diffFileMenuOpen(),
    diffFontSize: () => this.diffFontSize(),
    diffInsightMode: () => this.diffInsightMode(),
    diffTabSize: () => this.diffTabSize(),
    diffViewMode: () => this.diffViewMode(),
    diffWordWrap: () => this.diffWordWrap(),
    selectableWorkingTreeDiff: () => this.selectableWorkingTreeDiff(),
    selectedDiffLines: () => this.selectedDiffLines(),
    sidebarVisible: () => this.sidebarVisible(),
    busy: () => this.git.busy(),
    detailsBusy: () => this.git.detailsBusy(),
    blameCount: () => this.git.fileBlame()?.length ?? 0,
    historyFileCount: () => this.loadedHistorySearch()?.files().length ?? 0,
    historyFileComplete: () => this.loadedHistorySearch()?.fileComplete() ?? false,
    hint: this.hint,
    primaryShortcutKey: this.primaryShortcutKey,
    clearSelectedLines: () => this.selectedDiffLineGroups.set([]),
    showContent: () => this.diffInsightMode.set('content'),
    authorColor: (name: string, email: string) => this.rebaseAuthorColor(name, email),
    returnsToWorkingFiles: this.returnsToWorkingFiles,
    diffPathCopied: this.diffPathCopied,
    diffPatchCopied: this.diffPatchCopied,
    stashHunkAvailable: this.stashHunkAvailable,
    queuedStashHunkCount: this.queuedStashHunkCount,
    isStashHunkQueued: (index: number) => this.queuedStashDiffHunkSet().has(index),
    ...bindViewActions(this, {
      initials: this.initials,
      applyHunk: this.applyHunk,
      applySelectedDiffLines: this.applySelectedDiffLines,
      canInspectActiveFile: this.canInspectActiveFile,
      closeDiffViewer: this.closeDiffViewer,
      copyDiffPath: this.copyDiffPath,
      copyDiffPatch: this.copyDiffPatch,
      diffFileStatusLabel: this.diffFileStatusLabel,
      diffFileTargetContext: this.diffFileTargetContext,
      diffFileTargetKey: this.diffFileTargetKey,
      diffFileTargetPath: this.diffFileTargetPath,
      diffFileTargetStatus: this.diffFileTargetStatus,
      fileDirectory: this.fileDirectory,
      fileName: this.fileName,
      closeDiffFileMenu: this.closeDiffFileMenu,
      handleDiffModeKeydown: this.handleDiffModeKeydown,
      isDiffLineSelected: this.isDiffLineSelected,
      isUntrackedPath: this.isUntrackedPath,
      jumpToDiffHunk: this.jumpToDiffHunk,
      navigateBlame: this.navigateBlame,
      navigateDiffFile: this.navigateDiffFile,
      navigateDiffHunk: this.navigateDiffHunk,
      openHistoricalFile: this.openHistoricalFile,
      openHistoricalVersion: this.openHistoricalVersion,
      panelWidth: this.panelWidth,
      reloadWorkingTreeDiff: this.reloadWorkingTreeDiff,
      requestDiscardHunk: this.requestDiscardHunk,
      toggleStashHunk: this.toggleStashHunk,
      clearStashHunkQueue: this.clearStashHunkQueue,
      requestStashHunkBatch: this.requestStashHunkBatch,
      requestStashHunk: this.requestStashHunk,
      requestDiscardSelectedDiffLines: this.requestDiscardSelectedDiffLines,
      selectDiffFile: this.selectDiffFile,
      setDiffPreference: this.setDiffPreference,
      setDiffViewMode: this.setDiffViewMode,
      showFileBlame: this.showFileBlame,
      showFileDiff: this.showFileDiff,
      showFileHistory: this.showFileHistory,
      toggleDiffFileMenu: this.toggleDiffFileMenu,
      toggleDiffLineSelection: this.toggleDiffLineSelection,
    }),
  };

  private openDiffViewer(): void {
    this.workingInsightOrigin.set(null);
    const generation = ++this.diffViewerGeneration;
    const repoId = this.git.activeRepositoryId();
    const diff = this.activeDiff();
    const revealCommitContext = !!(this.git.commitFileDiff() || this.git.comparisonFileDiff());
    if (!this.diffViewerOpen()) {
      this.diffViewerOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    this.activeDiffHunk.set(0);
    this.diffFileMenuOpen.set(false);
    this.diffInsightMode.set('diff');
    this.diffViewerOpen.set(true);
    if (revealCommitContext) {
      requestAnimationFrame(() => {
        if (generation === this.diffViewerGeneration && this.diffViewerOpen() && this.git.activeRepositoryId() === repoId && this.activeDiff() === diff) {
          this.commitPanel()?.nativeElement.scrollTo({ top: 0, behavior: 'auto' });
        }
      });
    }
  }

  protected closeDiffViewer(restoreFocus = true): void {
    this.clearStashHunkQueue();
    const generation = ++this.diffViewerGeneration;
    const repoId = this.git.activeRepositoryId();
    const previousFocus = document.activeElement;
    const returnFocus = document.querySelector<HTMLElement>(
      '.commit-panel .commit-file.selected, .commit-panel .file-row.selected .file-name-button',
    ) ?? this.diffViewerOpener;
    const workingOrigin = this.returnsToWorkingFiles() ? this.workingInsightOrigin() : null;
    this.workingInsightOrigin.set(null);
    if (workingOrigin) {
      this.selectWip();
      this.diffWorkspaceLoaderFocused = false;
      this.diffFileMenuOpen.set(false);
      afterNextRender(() => {
        if (generation !== this.diffViewerGeneration || this.diffViewerOpen()
          || workingOrigin.scope !== this.fileActionCheckout()) return;
        if (document.activeElement !== previousFocus && document.activeElement !== document.body) return;
        this.restoreWorkingFileInsightOrigin(workingOrigin);
      }, { injector: this.injector });
      return;
    }
    this.diffViewerOpen.set(false);
    this.diffWorkspaceLoaderFocused = false;
    this.diffFileMenuOpen.set(false);
    this.diffViewerOpener = null;
    this.selectedDiffLineGroups.set([]);
    if (!restoreFocus) return;
    setTimeout(() => {
      if (generation !== this.diffViewerGeneration || this.diffViewerOpen() || this.git.activeRepositoryId() !== repoId) return;
      if (document.activeElement !== previousFocus && document.activeElement !== document.body) return;
      if (returnFocus?.isConnected && returnFocus.getClientRects().length) returnFocus.focus();
    });
  }

  private restoreWorkingFileInsightOrigin(origin: WorkingTreeInsightOrigin): void {
    const staged = origin.section === 'staged';
    const list = (staged ? this.stagedFilesList() : this.unstagedFilesList())?.nativeElement;
    if (list) {
      const top = Math.min(origin.scrollTop, Math.max(0, list.scrollHeight - list.clientHeight));
      this.workingTreeFilesScrollTop[origin.section].set(top);
      (staged ? this.stagedFilesViewport() : this.unstagedFilesViewport())?.render();
      list.scrollTop = top;
      const label = (staged ? 'View staged changes in ' : 'View changes in ') + origin.path;
      const row = Array.from(list.querySelectorAll<HTMLElement>('.file-name-button'))
        .find(button => button.getAttribute('aria-label') === label);
      (row ?? list).focus({ preventScroll: true });
      return;
    }
    document.querySelector<HTMLElement>(`.${origin.section}-section .file-section-toggle`)?.focus({ preventScroll: true });
  }

  protected showFileDiff(): void {
    this.diffInsightMode.set('diff');
  }

  protected async showFileHistory(): Promise<void> {
    if (this.diffInsightMode() === 'history') return;
    const diff = this.activeDiff();
    const revision = this.activeDiffRevision();
    if (!diff || !revision || !this.canInspectActiveFile()) return;
    this.diffInsightMode.set('history');
    await this.requestActiveFileHistory(revision, diff.path, true);
  }

  protected async loadHistorySearch(): Promise<HistorySearchService> {
    const loaded = this.loadedHistorySearch();
    if (loaded) return loaded;
    const { HistorySearchService } = await import('./history-search.service');
    const history = this.injector.get(HistorySearchService);
    this.loadedHistorySearch.set(history);
    return history;
  }

  private async requestActiveFileHistory(revision: string, path: string, resume: boolean): Promise<void> {
    const request = ++this.fileHistoryOpenRequest;
    const scope = this.git.activeRepositoryReadScope();
    const viewer = this.diffViewerGeneration;
    const current = () => request === this.fileHistoryOpenRequest && scope === this.git.activeRepositoryReadScope()
      && viewer === this.diffViewerGeneration && this.diffViewerOpen() && this.diffInsightMode() === 'history'
      && revision === this.activeDiffRevision() && path === this.activeDiff()?.path;
    try {
      const history = await this.loadHistorySearch();
      if (!current()) return;
      if (resume) await history.resumeFile(revision, path);
      else await history.openFile(revision, path);
    } catch {
      if (current()) this.git.error.set('File history could not load. Return to the diff and restart Git Khronos to retry.');
    }
  }

  protected async showFileBlame(): Promise<void> {
    if (this.diffInsightMode() === 'blame') return;
    const diff = this.activeDiff();
    const revision = this.activeDiffRevision();
    if (!diff || !revision || !this.canInspectActiveFile()) return;
    this.diffInsightMode.set('blame');
    await this.git.resumeFileBlame(diff.path, revision);
  }

  private async openTrackedFileInsight(path: string, mode: 'history' | 'blame', origin?: WorkingTreeInsightOrigin): Promise<void> {
    const revision = this.git.repository()?.headOid;
    if (!revision) return;
    this.clearPanelFileSelection();
    this.selectedCommit.set(revision);
    this.selectedCommits.set([revision]);
    this.commitSelectionAnchor.set(revision);
    this.changesOpen.set(false);
    this.setPanelVisibility('commit-panel', true);
    this.git.commitDetails.set(null);
    this.git.commitComparison.set(null);
    this.git.comparisonFileDiff.set(null);
    this.git.selectedComparisonFile.set(null);
    this.git.workingTreeFileDiff.set(null);
    this.git.selectedWorkingTreeFile.set(null);
    this.git.commitFileDiff.set({ oid: revision, path, patch: '', truncated: false });
    this.git.selectedCommitFile.set(path);
    this.openDiffViewer();
    if (origin) this.workingInsightOrigin.set(origin);
    this.diffInsightMode.set(mode);
    if (mode === 'history') await this.requestActiveFileHistory(revision, path, false);
    else await this.git.inspectFileBlame(path, revision);
  }

  private scrollToDiffHunk(index: number, behavior?: ScrollBehavior): void {
    if (this.diffWorkspacePanel()?.scrollToWindowHunk(index)) return;
    const primary = this.diffWorkspace()?.nativeElement.querySelector<HTMLElement>('.diff-primary-view');
    const line = primary?.querySelector<HTMLElement>(`[data-diff-hunk="${index}"]`);
    if (!primary || !line) return;
    const wrapped = this.diffWordWrap();
    line.scrollIntoView({ behavior: wrapped ? 'auto' : behavior ?? (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'), block: 'center' });
    if (wrapped) {
      const scroller = primary.querySelector<HTMLElement>('.split-diff-body') ?? primary;
      this.trackDiffViewport(scroller, line, Math.max(0, (scroller.clientHeight - line.getBoundingClientRect().height) / 2), scroller.scrollLeft);
    }
  }

  protected readonly captureHistorySelection = () => {
    const intent: HistoryNavigationIntent = { generation: this.historyNavigationGeneration, scope: this.git.activeRepositoryReadScope() };
    const checkout = this.git.activeCheckoutScope();
    const commit = this.selectedCommit();
    const commits = this.selectedCommits();
    const files = this.selectedPanelFiles();
    const comparison = this.git.commitComparison();
    const viewer = this.diffViewerGeneration;
    return () => this.ownsHistoryNavigation(intent) && this.git.activeCheckoutScope() === checkout
      && this.selectedCommit() === commit && this.selectedCommits() === commits
      && this.selectedPanelFiles() === files && this.git.commitComparison() === comparison
      && this.diffViewerGeneration === viewer;
  };

  protected async openHistoryChangedLine(target: { oid: string; location: HistoryDiffLocation; diffText: string }): Promise<void> {
    const { oid, location, diffText } = target;
    const inspected = this.selectCommit(oid);
    const ownsSelection = this.captureHistorySelection();
    const current = () => ownsSelection() && this.selectedCommit() === oid;
    const fallback = (reason: string) => {
      if (current()) this.git.error.set(`Opened commit ${oid.slice(0, 8)}, but ${reason} Look for "${diffText}" in its diff.`);
    };
    await inspected;
    if (!current() || this.git.selectedCommitFile() !== null) return;
    const details = this.git.commitDetails();
    if (details?.oid !== oid) return;
    const file = details.files.find(candidate => candidate.path === location.path
      && (candidate.previousPath ?? null) === (location.previousPath ?? null));
    if (!file) return fallback(details.filesTruncated
      ? 'its file list was truncated before the matching file could be shown.'
      : 'its file list does not include the matching file.');
    this.selectedDiffLineGroups.set([]);
    await this.git.inspectCommitFile(file);
    const diff = this.git.commitFileDiff();
    if (!current() || this.git.selectedCommitFile() !== file.path || diff?.oid !== oid || diff.path !== file.path) return;
    const ownsDiff = () => current() && this.git.selectedCommitFile() === file.path && this.git.commitFileDiff() === diff;
    // History navigation is explicit. Do not ship the patch parser in the
    // eager workspace just to locate a hit after the user opens a diff.
    const renderer = await import('./diff-rendering').catch(() => null);
    if (!ownsDiff()) return;
    if (!renderer) return fallback('the changed-line viewer could not load.');
    const index = location.newLine != null
      ? renderer.hunkIndexForChangedLine(diff.patch, 'new', location.newLine, diffText, diff.truncated)
      : location.oldLine != null ? renderer.hunkIndexForChangedLine(diff.patch, 'old', location.oldLine, diffText, diff.truncated) : null;
    if (index === null) fallback(diff.truncated
      ? 'the truncated diff does not show the matching changed line.'
      : 'the displayed diff does not contain the matching changed line.');
    this.openDiffViewer();
    if (index !== null) {
      const ownsViewer = this.captureHistorySelection();
      const request = ++this.diffScrollRequest;
      this.activeDiffHunk.set(index);
      this.pendingHistoryHunk.set({
        index,
        current: () => ownsViewer() && request === this.diffScrollRequest && this.activeDiff() === diff
          && this.diffViewerOpen() && this.diffInsightMode() === 'diff',
      });
    }
  }

  protected showHistoryComparison(): void {
    this.changesOpen.set(false);
    this.selectedCommits.set([]);
    this.setPanelVisibility('commit-panel', true);
  }

  protected clearHistoryComparison(): void {
    this.git.commitComparison.set(null);
    this.git.comparisonFileDiff.set(null);
    const oid = this.git.repository()?.headOid;
    if (oid) this.selectCommit(oid);
    else this.changesOpen.set(true);
  }

  private beginHistoryNavigation(): HistoryNavigationIntent {
    return { generation: ++this.historyNavigationGeneration, scope: this.git.activeRepositoryReadScope() };
  }

  private ownsHistoryNavigation(intent: HistoryNavigationIntent): boolean {
    return this.historyNavigationGeneration === intent.generation && this.git.activeRepositoryReadScope() === intent.scope;
  }

  protected async openHistoricalFile(oid: string, path: string, previousPath: string | null = null, change?: string | null): Promise<void> {
    const mode = this.diffInsightMode();
    if (!this.diffViewerOpen() || (mode !== 'history' && mode !== 'blame')) return;
    const intent = this.beginHistoryNavigation();
    const viewer = this.diffViewerGeneration;
    const current = () => this.ownsHistoryNavigation(intent) && this.diffViewerGeneration === viewer
      && this.diffViewerOpen() && this.diffInsightMode() === mode && this.selectedCommit() === oid;
    this.selectedCommit.set(oid);
    this.selectedCommits.set([oid]);
    this.changesOpen.set(false);
    this.setPanelVisibility('commit-panel', true);
    try {
      const summary = await this.git.inspectHistoryCommit(oid);
      if (!current()) return;
      this.externalHistoryCommit.set(summary);
    } catch (error) {
      if (current()) this.git.error.set(String((error as { message?: unknown })?.message ?? error));
      return;
    }
    await this.git.inspectCommit(oid);
    if (!current()) return;
    await this.git.inspectCommitFile({ path, previousPath, status: change ?? (previousPath ? 'R' : 'M'), additions: null, deletions: null });
    if (current()) this.diffInsightMode.set('diff');
  }

  private openHistoricalVersion({ request, viewerRevision, viewerPath }: HistoricalVersionOpen): void {
    if (!this.diffViewerOpen() || this.diffInsightMode() !== 'history' || this.fileContentDialog()
      || request.historyScope !== this.git.activeRepositoryReadScope()
      || viewerRevision !== this.activeDiffRevision() || viewerPath !== this.activeDiff()?.path) return;
    this.beginHistoryNavigation();
    this.fileContentDialog.set(request);
  }

  protected async navigateBlame(oid: string, path: string, parent: boolean): Promise<void> {
    const source = this.activeDiff();
    if (!source || !this.diffViewerOpen() || this.diffInsightMode() !== 'blame') return;
    const intent = this.beginHistoryNavigation();
    const viewer = this.diffViewerGeneration;
    const current = () => this.ownsHistoryNavigation(intent) && this.diffViewerGeneration === viewer
      && this.diffViewerOpen() && this.diffInsightMode() === 'blame' && this.activeDiff() === source;
    try {
      const navigation = await this.git.inspectBlameNavigation(oid, path);
      if (!current()) return;
      if (parent) {
        if (!navigation.parents.length) {
          this.git.error.set('This is a root commit; it has no parent.');
          return;
        }
        if (navigation.parentPath === null) {
          this.git.error.set('This file did not exist in the first parent of the blamed commit.');
          return;
        }
        await this.openHistoricalFile(navigation.parents[0], navigation.parentPath);
      } else {
        await this.openHistoricalFile(navigation.oid, navigation.path, navigation.parentPath === navigation.path ? null : navigation.parentPath);
      }
    } catch (error) {
      if (current()) {
        this.git.error.set(typeof error === 'object' && error && 'message' in error ? String(error.message) : String(error));
      }
    }
  }

  protected canEditSelectedCommitMessage(): boolean {
    const commit = this.selectedCommitData();
    return !!commit && this.canEditCommit(commit.oid);
  }

  protected canEditContextCommitMessage(): boolean {
    const menu = this.contextMenu();
    return menu?.kind === 'commit' && menu.oids.length === 1 && this.canEditCommit(menu.oid);
  }

  /** HEAD and its loaded ancestors can be edited when no other Git operation is in progress. */
  private canEditCommit(oid: string): boolean {
    const operation = this.repositoryOperation();
    if (operation.rebaseSplit || operation.mergeInProgress || operation.historyOperation || operation.rebaseInProgress
      || operation.mailPatchInProgress || operation.bisectInProgress) return false;
    return this.headAncestors().has(oid);
  }

  private readonly headAncestors = computed(() => this.loadedAncestors([this.git.repository()?.headOid ?? '']));

  private loadedAncestors(tips: string[]): Set<string> {
    const commits = this.graphCommitByOid();
    const reachable = new Set<string>();
    const pending = tips.filter(Boolean);
    while (pending.length) {
      const oid = pending.pop()!;
      const commit = commits.get(oid);
      if (reachable.has(oid) || !commit) continue;
      reachable.add(oid);
      pending.push(...commit.parents);
    }
    return reachable;
  }

  /** Later commits on the current history that are recreated when the edited commit changes. */
  protected readonly editedCommitRewriteCount = computed(() => {
    const target = this.editedCommitOid();
    const ancestors = this.headAncestors();
    if (!target || !ancestors.has(target)) return 0;
    const commits = this.graphCommitByOid();
    const children = new Map<string, string[]>();
    for (const oid of ancestors) {
      for (const parent of commits.get(oid)?.parents ?? []) {
        if (ancestors.has(parent)) children.set(parent, [...(children.get(parent) ?? []), oid]);
      }
    }
    const descendants = new Set<string>();
    const pending = [...(children.get(target) ?? [])];
    while (pending.length) {
      const oid = pending.pop()!;
      if (descendants.has(oid)) continue;
      descendants.add(oid);
      pending.push(...(children.get(oid) ?? []));
    }
    return descendants.size;
  });

  protected readonly editedCommitIsPublished = computed(() => {
    const oid = this.editedCommitOid();
    const repository = this.git.repository();
    if (!oid || !repository) return false;
    if (oid === repository.headOid && this.selectedHeadIsPublished()) return true;
    return this.loadedAncestors(repository.branches.filter((branch) => branch.remote).map((branch) => branch.oid)).has(oid);
  });

  protected selectedHeadIsPublished(): boolean {
    const repository = this.git.repository();
    const currentBranch = repository?.branches.find((branch) => branch.current && !branch.remote);
    return !!currentBranch?.upstream && repository?.status.ahead === 0;
  }

  protected beginCommitMessageEdit(): void {
    if (!this.canEditSelectedCommitMessage()) return;
    const commit = this.selectedCommitData();
    const repository = this.git.repository();
    if (!commit || !repository?.headOid) return;
    const review: CommitEditReview = {
      checkoutScope: this.git.activeRepositoryReadScope(),
      branch: repository.status.branch,
      headOid: repository.headOid,
      targetOid: commit.oid,
    };
    const details = this.git.commitDetails();
    const body = details?.oid === commit.oid
      ? commitMessageBody(details.message)
      : commit.description;
    const parsed = parseCoAuthors(body);
    this.editedCommitAuthorName.set(commit.authorName);
    this.editedCommitAuthorEmail.set(commit.authorEmail);
    this.editedCommitSummary.set(commit.subject);
    this.editedCommitDescription.set(parsed.body);
    this.editedCommitCoAuthors.set(parsed.authors);
    this.commitEditGeneration++;
    this.commitEditFocusOrigin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.commitEditReview.set(review);
  }

  /** Opens the editor with one co-author already removed, so the change is reviewed before it is saved. */
  protected removeSelectedCommitCoAuthor(email: string): void {
    if (!this.commitMessageEditing()) this.beginCommitMessageEdit();
    if (this.commitMessageEditing()) this.removeEditedCommitCoAuthor(email);
  }

  protected editContextCommitMessage(): void {
    if (!this.canEditContextCommitMessage()) return;
    const oid = this.contextMenu()!.oid;
    this.actionOverlays.close('context');
    this.selectCommit(oid);
    this.beginCommitMessageEdit();
  }

  protected cancelCommitMessageEdit(): void {
    this.commitEditGeneration++;
    this.commitEditFocusOrigin = null;
    this.commitEditReview.set(null);
    this.editedCommitAuthorName.set('');
    this.editedCommitAuthorEmail.set('');
    this.editedCommitSummary.set('');
    this.editedCommitDescription.set('');
    this.editedCommitCoAuthors.set([]);
  }

  protected cancelReviewedCommitEdit(review: CommitEditReview): void {
    if (this.commitEditReview() !== review) return;
    const active = document.activeElement;
    const restore = active === document.body || active === this.commitEditFallback()?.nativeElement
      || Boolean(active?.closest('.commit-message-editor'));
    const opener = this.commitEditFocusOrigin;
    this.cancelCommitMessageEdit();
    const generation = this.commitEditGeneration;
    if (restore) afterNextRender(() => {
      if (this.commitEditGeneration !== generation || this.git.activeRepositoryReadScope() !== review.checkoutScope
        || document.activeElement !== document.body) return;
      (opener?.isConnected ? opener : this.commitEditTrigger()?.nativeElement)?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  protected updateCommitEditField(review: CommitEditReview, update: CommitEditFieldChange): void {
    if (!this.ownsCommitEdit(review, true)) return;
    const { field, value } = update;
    if (field === 'authorName') this.editedCommitAuthorName.set(value);
    if (field === 'authorEmail') this.editedCommitAuthorEmail.set(value);
    if (field === 'summary') this.editedCommitSummary.set(value);
    if (field === 'description') this.editedCommitDescription.set(value);
  }

  protected removeReviewedCommitCoAuthor(review: CommitEditReview, email: string): void {
    if (this.ownsCommitEdit(review, true)) this.removeEditedCommitCoAuthor(email);
  }

  protected removeEditedCommitCoAuthor(email: string): void {
    this.editedCommitCoAuthors.update((authors) => authors.filter((author) => author.email !== email));
  }

  protected editedCommitAuthorValid(): boolean {
    const valid = (value: string) => !!value.trim() && !/[<>\r\n]/.test(value);
    return valid(this.editedCommitAuthorName()) && valid(this.editedCommitAuthorEmail());
  }

  private ownsCommitEdit(review: CommitEditReview, requireReviewedHead: boolean): boolean {
    const repository = this.git.repository();
    const selection = this.selectedCommits();
    return this.commitEditReview() === review
      && selection.length === 1 && selection[0] === review.targetOid
      && this.selectedCommit() === review.targetOid
      && this.git.activeRepositoryReadScope() === review.checkoutScope
      && repository?.status.branch === review.branch
      && (!requireReviewedHead || repository.headOid === review.headOid);
  }

  protected async submitCommitMessageEdit(review: CommitEditReview): Promise<void> {
    if (this.commitEditReview() !== review || this.commitEditSubmitting()) return;
    if (!this.ownsCommitEdit(review, true) || !this.canEditCommit(review.targetOid)) {
      this.cancelCommitMessageEdit();
      return;
    }
    const { headOid, targetOid } = review;
    const commit = this.graphCommitByOid().get(targetOid);
    const summary = this.editedCommitSummary().trim();
    if (!commit || !summary || !this.editedCommitAuthorValid() || this.git.busy()) return;
    const trailers = this.editedCommitCoAuthors()
      .map((author) => `Co-authored-by: ${author.name} <${author.email}>`)
      .join('\n');
    const message = [summary, this.editedCommitDescription().trim(), trailers]
      .filter(Boolean)
      .join('\n\n');
    const author = { name: this.editedCommitAuthorName().trim(), email: this.editedCommitAuthorEmail().trim() };
    const authorUnchanged = author.name === commit.authorName && author.email === commit.authorEmail;
    // Capture the reviewed graph before a successful rewrite replaces it.
    const distance = this.firstParentDistance(headOid, targetOid);
    this.commitEditSubmitting.set(review);
    try {
      const updated = targetOid === headOid && authorUnchanged
        ? await this.git.updateHeadMessage(headOid, message)
        : await this.git.editCommit(targetOid, message, author);
      if (!updated || !this.ownsCommitEdit(review, false)) return;
      this.cancelCommitMessageEdit();
      const updatedHead = this.git.repository()?.headOid;
      const replacement = updatedHead && distance !== null ? this.firstParentAncestor(updatedHead, distance) : updatedHead;
      if (replacement) this.selectCommit(replacement);
    } finally {
      this.commitEditSubmitting.set(null);
    }
  }

  private firstParentDistance(from: string, target: string): number | null {
    const commits = this.graphCommitByOid();
    let oid: string | undefined = from;
    for (let distance = 0; oid; distance += 1) {
      if (oid === target) return distance;
      oid = commits.get(oid)?.parents[0];
    }
    return null;
  }

  private firstParentAncestor(from: string, distance: number): string | null {
    const commits = this.graphCommitByOid();
    let oid: string | undefined = from;
    for (let step = 0; oid && step < distance; step += 1) oid = commits.get(oid)?.parents[0];
    return oid ?? null;
  }

  protected toggleAmend(enabled: boolean): void {
    this.amendPrevious.set(enabled);
    if (!enabled || this.commitMessage().trim()) return;
    const repository = this.git.repository();
    const head = repository?.commits.find((commit) => commit.oid === repository.headOid);
    if (!head) return;
    const parsed = parseCoAuthors(head.description);
    this.commitMessage.set(head.subject);
    this.commitDescription.set(parsed.body);
    this.coAuthors.set(parsed.authors);
  }

  protected async chooseRepository(returnFocus?: HTMLElement | null): Promise<void> {
    if (this.git.browserPreview()) {
      this.openRepositoryManager('manager', returnFocus);
      return;
    }
    const request = ++this.repositoryChooserRequest;
    const current = this.repositoryNavigationOwner(() => this.repositoryChooserRequest === request);
    const path = await this.git.chooseDirectory('Open a Git repository', current);
    if (path && current()) await this.openRepositoryPath(path, undefined, current);
  }

  private repositoryNavigationOwner(owner: () => boolean): () => boolean {
    const scope = this.git.activeRepositoryReadScope();
    return () => owner() && this.git.activeRepositoryReadScope() === scope;
  }

  protected openRepositoryManager(mode: RepositoryDialogMode = 'manager', returnFocus?: HTMLElement | null): void {
    this.repositoryChooserRequest++;
    let opener = returnFocus === undefined && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : returnFocus ?? null;
    if (opener?.closest('.app-menu-popover')) opener = this.appMenuToggle()?.nativeElement ?? opener;
    this.repositoryDialogOpener = opener;
    this.repositoryDialog.set(mode);
    this.repositoryDialogFocusRequest.update((request) => request + 1);
  }

  protected closeRepositoryManager(): void {
    const opener = this.repositoryDialogOpener;
    const request = this.repositoryDialogFocusRequest();
    this.repositoryDialog.set(null);
    this.repositoryDialogOpener = null;
    queueMicrotask(() => {
      if (!this.repositoryDialog() && !this.commandPaletteOpen() && this.repositoryDialogFocusRequest() === request
        && opener?.isConnected && !opener.closest('[inert]')) opener.focus();
    });
  }

  protected handlePreferencesTabKeydown(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    const sections: PreferencesSection[] = ['general', 'graph', 'git', 'editor', 'terminal'];
    const tabs = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const current = Math.max(0, sections.indexOf(this.preferencesSection()));
    let next = current;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = sections.length - 1;
    else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (current + 1) % sections.length;
    else next = (current - 1 + sections.length) % sections.length;
    event.preventDefault();
    this.preferencesSection.set(sections[next]);
    queueMicrotask(() => tabs[next]?.focus());
  }

  protected async openManagedRepository(request: ManagedRepositoryOpen): Promise<void> {
    const current = this.repositoryNavigationOwner(request.current);
    if (!current()) return;
    const path = request.kind === 'picker' ? await this.git.chooseDirectory('Open a Git repository', current) : request.path;
    if (!path || !current()) return;
    const favorite = request.kind === 'favorite' && this.git.repositories().find(repository => repository.path === path);
    if (favorite) this.activateRepository(favorite.id);
    else if ((await this.openRepositoryPath(path, undefined, current)).status !== 'success') return;
    if (request.current()) this.repositoryDialog.set(null);
  }

  protected finishRepositoryCreation(): void {
    this.syncOpenTerminalToActiveRepository();
    this.restoreCommitDraft();
    this.repositoryDialog.set(null);
    this.selectWip();
    this.loadGraphPreferences();
    const repositoryId = this.git.activeRepositoryId();
    if (repositoryId) this.revealRepositoryTab(repositoryId);
  }

  protected activateRepository(repoId: string): void {
    if (repoId === this.git.activeRepositoryId()) {
      this.revealRepositoryTab(repoId);
      return;
    }
    this.saveCommitDraft();
    this.git.activateRepository(repoId);
    this.syncOpenTerminalToActiveRepository();
    this.restoreCommitDraft();
    this.selectWip();
    this.loadGraphPreferences();
    this.revealRepositoryTab(repoId);
  }

  protected closeRepository(repoId: string): void {
    const wasActive = repoId === this.git.activeRepositoryId();
    const terminalWasOpen = this.terminalOpen();
    const workspaceId = this.git.activeWorkspaceId();
    const repository = this.git.repositories().find(item => item.id === repoId);
    const key = workspaceId && repository ? commitDraftKey(workspaceId, repository.path) : undefined;
    if (key) {
      this.commitDrafts.delete(key);
      this.commitCoAuthorInputs.delete(key);
      persistCommitDraftText(key, null);
    }
    this.terminalRepositoryIds.update((ids) => ids.filter((id) => id !== repoId));
    this.git.closeRepository(repoId);
    if (terminalWasOpen) {
      const nextRepositoryId = this.git.activeRepositoryId();
      if (nextRepositoryId) this.syncOpenTerminalToActiveRepository();
      else {
        this.terminalOpen.set(false);
        this.terminalRepositoryId.set(null);
      }
    } else if (this.terminalRepositoryId() === repoId) {
      this.terminalRepositoryId.set(null);
    }
    if (wasActive) {
      this.restoreCommitDraft(key);
      this.selectWip();
      this.loadGraphPreferences();
    }
    const activeRepositoryId = this.git.activeRepositoryId();
    if (activeRepositoryId) this.revealRepositoryTab(activeRepositoryId);
  }

  protected closeRepositoryFromTabButton(event: MouseEvent, repoId: string): void {
    event.preventDefault();
    event.stopPropagation();
    this.closeRepository(repoId);
    queueMicrotask(() => requestAnimationFrame(() => {
      this.focusRepositoryTab(this.git.activeRepositoryId());
    }));
  }

  protected async reopenClosedRepository(tabOrigin?: Element): Promise<void> {
    this.saveCommitDraft();
    if (!await this.git.reopenClosedRepository()) return;
    this.syncOpenTerminalToActiveRepository();
    this.restoreCommitDraft();
    this.selectWip();
    this.loadGraphPreferences();
    const repositoryId = this.git.activeRepositoryId();
    if (repositoryId) this.revealRepositoryTab(repositoryId);
    if (tabOrigin) this.focusTabAfterShortcut(tabOrigin);
  }

  private focusTabAfterShortcut(origin: Element): void {
    const visit = this.git.activeRepositoryReadScope();
    const repositoryId = this.git.activeRepositoryId();
    afterNextRender(() => {
      // The action owns tab focus, not a later workspace visit or focus the
      // user moved elsewhere while the native reopen was pending.
      if (visit !== this.git.activeRepositoryReadScope() || !this.canRestoreFocusFrom(origin)) return;
      if (repositoryId) this.focusRepositoryTab(repositoryId);
      else this.workspaceToggle()?.nativeElement.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  protected closeTabOnMiddleClick(event: MouseEvent, repoId: string): void {
    if (event.button !== 1) return;
    event.preventDefault();
    this.closeRepository(repoId);
  }

  protected startTabDrag(event: DragEvent, repoId: string): void {
    this.draggedTabId.set(repoId);
    this.tabDropTarget.set(null);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', repoId);
    }
  }

  protected allowTabDrop(event: DragEvent, targetId: string): void {
    event.preventDefault();
    const sourceId = this.draggedTabId() ?? event.dataTransfer?.getData('text/plain');
    if (!sourceId) return;
    const edge = repositoryTabDropEdge(
      this.git.repositories().map((repository) => repository.id),
      sourceId,
      targetId,
    );
    this.tabDropTarget.set(edge ? { repoId: targetId, edge } : null);
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  }

  protected finishTabDrag(): void {
    this.draggedTabId.set(null);
    this.tabDropTarget.set(null);
  }

  protected dropTab(event: DragEvent, targetId: string): void {
    event.preventDefault();
    const sourceId = this.draggedTabId() ?? event.dataTransfer?.getData('text/plain');
    if (sourceId) this.git.reorderRepository(sourceId, targetId);
    this.finishTabDrag();
  }

  protected toggleRepositoryTabs(event: MouseEvent): void {
    event.stopPropagation();
    this.actionOverlays.close('repositoryTab');
    const open = !this.repositoryTabsOpen();
    this.repositoryTabsOpen.set(open);
    if (open) {
      window.setTimeout(() => this.repositoryTabsMenu()?.nativeElement
        .querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"], [role="menuitemradio"]')
        ?.focus(), 0);
    }
  }

  protected handleRepositoryTabsMenuKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeRepositoryTabsMenu(true);
      return;
    }
    if (event.key === 'Tab') {
      this.repositoryTabsOpen.set(false);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="menuitemradio"]'));
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    let next = current;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length;
    else next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
    event.preventDefault();
    items[next].focus();
  }

  private closeRepositoryTabsMenu(restoreFocus = false): void {
    this.repositoryTabsOpen.set(false);
    if (restoreFocus) queueMicrotask(() => this.repositoryTabsToggle()?.nativeElement.focus());
  }

  protected toggleAppMenu(event: MouseEvent): void {
    event.stopPropagation();
    this.workspaceMenuOpen.set(false);
    this.repositoryTabsOpen.set(false);
    this.actionOverlays.close('repositoryTab');
    this.toolbarRemoteMenuOpen.set(false);
    this.closeToolbarCheckoutMenu();
    this.preferencesOpen.set(false);
    this.identityPopover.set(null);
    const open = !this.appMenuOpen();
    this.appMenuOpen.set(open);
    if (open) setTimeout(() => this.mainMenuContentReady());
  }

  private readonly mainMenuLoaderClose = viewChild<ElementRef<HTMLButtonElement>>('mainMenuLoaderClose');
  private readonly mainMenuLoaderFocus = afterRenderEffect(() => {
    const close = this.mainMenuLoaderClose()?.nativeElement;
    if (close && this.appMenuOpen() && (document.activeElement === this.appMenuToggle()?.nativeElement
      || document.activeElement === document.body)) close.focus();
  });

  protected mainMenuContentReady(): void {
    if (!this.appMenuOpen()) return;
    const menu = document.querySelector<HTMLElement>('.app-menu-popover');
    const active = document.activeElement;
    if (active === document.body || active === this.appMenuToggle()?.nativeElement || menu?.contains(active)) {
      menu?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
    }
  }

  protected handleAppMenuKeydown(event: KeyboardEvent): void {
    if (!this.appMenuOpen()) return;
    const menu = event.currentTarget as HTMLElement;
    const items = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .filter((item) => !item.hasAttribute('disabled'));
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length;
    else if (event.key === 'ArrowUp') next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeAppMenu(true);
      return;
    } else if (isTabKey(event)) {
      this.exitAppMenuByTab(menu);
      return;
    }
    if (next === null) return;
    event.preventDefault();
    items[next].focus();
  }

  private exitAppMenuByTab(menu: HTMLElement | null): void {
    // Angular removes the menu after this event; exclude its items now so
    // native Tab navigation can continue from the opener without losing focus.
    if (menu) menu.inert = true;
    this.appMenuToggle()?.nativeElement.focus({ preventScroll: true });
    this.appMenuOpen.set(false);
  }

  private closeAppMenu(restoreFocus = false): void {
    this.appMenuOpen.set(false);
    if (restoreFocus) queueMicrotask(() => this.appMenuToggle()?.nativeElement.focus());
  }

  protected toggleWorkspaceMenu(event: MouseEvent): void {
    event.stopPropagation();
    this.appMenuOpen.set(false);
    this.repositoryTabsOpen.set(false);
    this.toolbarRemoteMenuOpen.set(false);
    this.closeToolbarCheckoutMenu();
    const open = !this.workspaceMenuOpen();
    this.workspaceMenuOpen.set(open);
    if (open) {
      setTimeout(() => document.querySelector<HTMLElement>('.workspace-menu [role="menuitemradio"]')?.focus());
    }
  }

  protected handleWorkspaceMenuKeydown(event: KeyboardEvent): void {
    const menu = event.currentTarget as HTMLElement;
    const items = [...menu.querySelectorAll<HTMLElement>('[role="menuitemradio"], [role="menuitem"]')]
      .filter((item) => !item.hasAttribute('disabled'));
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length;
    else if (event.key === 'ArrowUp') next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeWorkspaceMenu(true);
      return;
    } else if (isTabKey(event)) {
      this.dismissWorkspaceMenuForTab();
      return;
    }
    if (next === null) return;
    event.preventDefault();
    items[next].focus();
  }

  private closeWorkspaceMenu(restoreFocus = false): void {
    this.workspaceMenuOpen.set(false);
    if (restoreFocus) queueMicrotask(() => this.workspaceToggle()?.nativeElement.focus());
  }

  private dismissWorkspaceMenuForTab(): void {
    const menu = document.querySelector<HTMLElement>('.workspace-menu');
    const opener = this.workspaceToggle()?.nativeElement;
    const active = document.activeElement;
    if (menu) menu.inert = true;
    // Do not pull focus back from a separate outside control. When disabling
    // items left focus on the document, resume native Tab order from the opener.
    if (active === document.body || active === opener || (active && menu?.contains(active))) {
      opener?.focus({ preventScroll: true });
    }
    this.workspaceMenuOpen.set(false);
  }

  protected openBranchWorkflows(returnFocus: HTMLElement | null = null): void {
    const repository = this.git.repository();
    if (!repository || repository.bare || this.git.busy()) return;
    const opener = returnFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    this.workspaceMenuOpen.set(false);
    this.actionOverlays.close('context');
    this.branchWorkflowRequest.set({ repositoryId: repository.id, path: repository.path, scope: this.git.activeRepositoryReadScope(),
      returnFocus: opener?.getAttribute('role') === 'menuitem' ? this.workspaceToggle()?.nativeElement ?? null : opener });
  }

  private ownsBranchWorkflow(request: BranchWorkflowDialogRequest): boolean {
    return this.branchWorkflowRequest() === request && this.git.activeRepositoryReadScope() === request.scope;
  }

  protected closeBranchWorkflows(request: BranchWorkflowDialogRequest): void {
    if (!this.ownsBranchWorkflow(request)) return;
    const outgoing = document.activeElement?.closest('gk-branch-workflow-dialog') ?? null;
    this.branchWorkflowRequest.set(null);
    this.restoreScopedReviewFocus(request, outgoing, () => !!this.branchWorkflowRequest());
  }

  private restoreScopedReviewFocus(
    request: { scope: string; returnFocus: HTMLElement | null },
    outgoing: Element | null,
    replacementOpen: () => boolean,
  ): void {
    afterNextRender(() => {
      if (replacementOpen() || this.git.activeRepositoryReadScope() !== request.scope
        || !this.canRestoreFocusFrom(outgoing)) return;
      const usable = (element: HTMLElement | null) => element?.isConnected && element.getClientRects().length
        && !element.matches(':disabled, [aria-disabled="true"]') && !element.closest('[inert]');
      const target = [request.returnFocus, document.querySelector<HTMLButtonElement>('button[aria-label="Open left panel"]')]
        .find(element => usable(element));
      target?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  protected showWorkflowConflicts(request: BranchWorkflowDialogRequest, target: WorkflowConflictTarget): void {
    const repo = this.git.repository();
    if (!this.ownsBranchWorkflow(request) || this.git.busy() || !repo?.status.mergeInProgress
      || !repo.status.conflicted || repo.status.branch !== target.branch || repo.headOid !== target.oid) return;
    this.branchWorkflowRequest.set(null);
    this.showRepositoryConflicts(request.scope);
  }

  protected showRepositoryConflicts(scope: string): void {
    const repo = this.git.repository();
    if (this.git.activeRepositoryReadScope() !== scope || !repo || repo.bare || !repo.status.conflicted) return;
    const active = document.activeElement;
    this.fileFilter.set('');
    this.conflictedFilesOpen.set(true);
    // This action owns a more specific target than the panel's close button.
    this.openWorkingDirectory(false);
    afterNextRender(() => {
      if (this.git.activeRepositoryReadScope() !== scope || this.branchWorkflowRequest() || !this.changesOpen() || !this.detailsVisible()
        || (document.activeElement !== document.body && document.activeElement !== active)) return;
      (this.conflictedSectionHeading()?.nativeElement ?? this.moreChangedFiles()?.nativeElement ?? this.commitPanel()?.nativeElement)?.focus();
    }, { injector: this.injector });
  }

  private readonly changedPageFocus = signal<{
    scope: string; button: HTMLButtonElement; lookingForConflicts: boolean;
  } | null>(null);

  // The page can render before the load promise resumes its caller. Observe
  // the render that removes the pager, without waiting for another frame.
  private readonly restoreChangedPageFocus = afterRenderEffect(() => {
    const request = this.changedPageFocus();
    if (!request) return;
    const current = this.git.activeRepositoryReadScope() === request.scope;
    if (current && this.git.changesLoading()) return;
    this.changedPageFocus.set(null);
    if (!current || request.button.isConnected || this.git.repository()?.status.entriesTruncated
      || document.activeElement !== document.body) return;
    const conflicts = request.lookingForConflicts ? this.conflictedSectionHeading()?.nativeElement : null;
    if (conflicts) conflicts.focus();
    else this.workingTreeFilterInput()?.nativeElement.focus({ preventScroll: true });
  });

  protected loadMoreWorkingTreeFiles(button: HTMLButtonElement): void {
    if (this.git.changesLoading()) return;
    this.changedPageFocus.set(document.activeElement === button ? {
      scope: this.git.activeRepositoryReadScope(), button,
      lookingForConflicts: !this.fileFilterQuery()
        && !!this.git.repository()?.status.conflicted && !this.conflictedEntries().length,
    } : null);
    void this.git.loadMoreChanges();
  }

  protected openWorkflowFeatureRebase(request: BranchWorkflowDialogRequest, selection: FeatureRebaseSelection): void {
    if (!this.ownsBranchWorkflow(request) || this.git.busy()) return;
    const review = this.captureBranchPair(selection.development, selection.feature);
    if (!review || review.repositoryId !== request.repositoryId || review.repositoryPath !== request.path
      || this.git.repository()?.status.branch !== selection.feature
      || review.sourceOid !== selection.developmentOid || review.targetOid !== selection.featureOid) {
      return;
    }
    this.branchWorkflowRequest.set(null);
    this.integrationRequest.set({
      repositoryId: review.repositoryId, repositoryPath: review.repositoryPath,
      source: review.source, target: review.target, returnFocus: request.returnFocus,
      workflowRebase: { sourceOid: review.sourceOid, targetOid: review.targetOid, scope: request.scope },
    });
  }

  protected dismissBackgroundOperationWarningFallback(operationId: string, event: MouseEvent): void {
    const button = event.currentTarget;
    if (button instanceof HTMLButtonElement && document.activeElement === button) {
      const region = button.closest('[aria-label="Background operation warnings"]');
      const next = [...(region?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
        .find(candidate => candidate !== button);
      const fallback = [this.commitSearchToggle()?.nativeElement, this.workspaceToggle()?.nativeElement]
        .find(candidate => candidate?.isConnected && candidate.getClientRects().length);
      (next ?? fallback)?.focus();
    }
    this.git.dismissBackgroundOperationWarning(operationId);
  }

  protected openWorkspaceCenter(target: WorkspaceCenterRequest['panel'] | NonNullable<WorkspaceCenterRequest['focusTool']>, returnFocus: HTMLElement | null = null, ciLaunch?: true, ciSelection?: WorkspaceCenterRequest['ciSelection']): void {
    if (this.git.busy()) return;
    const opener = returnFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    this.workspaceMenuOpen.set(false);
    this.identityPopover.set(null);
    const panel = target === 'content-search' ? 'files' : target === 'contributors' ? 'overview' : target;
    const focusTool = target === 'content-search' || target === 'contributors' ? target : undefined;
    this.workspaceCenterRequest.set({ workspaceId: this.git.activeWorkspaceId(), panel, focusTool, returnFocus: opener?.getAttribute('role') === 'menuitem' ? this.workspaceToggle()?.nativeElement ?? null : opener, ...(ciLaunch ? { ciLaunch } : {}), ...(ciSelection ? { ciSelection } : {}) });
  }

  protected readonly hasGithubRemote = computed(() => (this.git.repository()?.remotes ?? []).some(remote => /^(https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)/.test(remote.fetchUrl)));

  protected openWorkspaceFile(file: { path: string; readOnly: boolean; match?: { line: number; query: string } }): void {
    const repository = this.git.repository();
    if (!repository || repository.bare || this.git.busy() || this.fileContentDialog()) return;
    const selection = this.workingMediaSelection(file.path, false);
    if (!selection) return;
    this.fileContentDialog.set({
      selection,
      returnFocus: document.activeElement instanceof HTMLElement ? document.activeElement : null,
      editing: signal(false),
      readOnly: file.readOnly,
      match: file.match,
      showWorkingText: true,
    });
  }

  protected async selectWorkspace(workspaceId: string): Promise<void> {
    if (workspaceId === this.git.activeWorkspaceId()) {
      this.closeWorkspaceMenu(true);
      return;
    }
    this.saveCommitDraft();
    this.workspaceMenuOpen.set(false);
    await this.git.switchWorkspace(workspaceId);
    this.restoreCommitDraft();
    if (this.git.repository()) {
      this.syncOpenTerminalToActiveRepository();
      this.selectWip();
      this.loadGraphPreferences();
      const repositoryId = this.git.activeRepositoryId();
      if (repositoryId) this.revealRepositoryTab(repositoryId);
    } else {
      this.terminalOpen.set(false);
      this.terminalRepositoryId.set(null);
    }
  }

  protected openWorkspaceDialog(mode: 'create' | 'rename', returnFocus?: HTMLElement | null): void {
    let opener = returnFocus === undefined && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : returnFocus ?? null;
    if (opener?.closest('.workspace-menu')) opener = this.workspaceToggle()?.nativeElement ?? opener;
    this.workspaceDialogOpener = opener;
    this.workspaceMenuOpen.set(false);
    this.workspaceName.set(mode === 'rename' ? this.git.activeWorkspace()?.name ?? '' : '');
    this.workspaceDialogMode.set(mode);
  }

  protected closeWorkspaceEditorLoader(): void {
    if (this.workspaceDialogMode()) this.closeWorkspaceDialog();
    else if (this.pendingWorkspaceDelete()) this.closeWorkspaceDelete();
  }

  protected closeWorkspaceDialog(): void {
    const opener = this.workspaceDialogOpener;
    this.workspaceDialogMode.set(null);
    this.workspaceName.set('');
    this.workspaceDialogOpener = null;
    queueMicrotask(() => {
      if (opener?.isConnected) opener.focus();
    });
  }

  protected async submitWorkspace(): Promise<void> {
    const mode = this.workspaceDialogMode();
    const name = this.workspaceName().trim();
    if (!mode || !name) return;
    if (mode === 'create') {
      this.saveCommitDraft();
      const workspace = await this.git.createWorkspace(name);
      if (!workspace) return;
      this.restoreCommitDraft();
      this.terminalOpen.set(false);
      this.terminalRepositoryId.set(null);
    } else {
      this.git.renameWorkspace(this.git.activeWorkspaceId(), name);
    }
    this.closeWorkspaceDialog();
  }

  protected requestWorkspaceDelete(returnFocus?: HTMLElement | null): void {
    const workspace = this.git.activeWorkspace();
    if (!workspace || this.git.workspaces().length <= 1) return;
    this.secondaryConfirmationOpener = this.captureSecondaryConfirmationOpener(returnFocus);
    this.workspaceMenuOpen.set(false);
    this.pendingWorkspaceDelete.set(workspace);
  }

  protected closeWorkspaceDelete(): void {
    this.pendingWorkspaceDelete.set(null);
    this.finishSecondaryConfirmation();
  }

  protected async confirmWorkspaceDelete(): Promise<void> {
    const workspace = this.pendingWorkspaceDelete();
    if (!workspace) return;
    this.saveCommitDraft();
    if (!await this.git.deleteWorkspace(workspace.id)) return;
    const prefix = commitDraftWorkspacePrefix(workspace.id);
    const outgoing = this.visibleCommitDraftKey();
    for (const key of this.commitDrafts.keys()) if (key.startsWith(prefix)) this.commitDrafts.delete(key);
    for (const key of this.commitCoAuthorInputs.keys()) if (key.startsWith(prefix)) this.commitCoAuthorInputs.delete(key);
    removeWorkspaceCommitDraftText(workspace.id);
    this.closeWorkspaceDelete();
    this.restoreCommitDraft(outgoing?.startsWith(prefix) ? outgoing : undefined);
    if (this.git.repository()) {
      this.syncOpenTerminalToActiveRepository();
      this.selectWip();
      this.loadGraphPreferences();
    } else {
      this.terminalOpen.set(false);
      this.terminalRepositoryId.set(null);
    }
  }

  protected selectRepositoryTab(repoId: string): void {
    this.repositoryTabsOpen.set(false);
    this.activateRepository(repoId);
  }

  protected handleRepositoryTabKeydown(event: KeyboardEvent, repoId: string): void {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      event.stopPropagation();
      const target = event.currentTarget as HTMLElement;
      const bounds = target.getBoundingClientRect();
      this.repositoryTabMenuReturnFocus = target;
      this.openRepositoryTabMenu(new MouseEvent('contextmenu', {
        clientX: Math.min(bounds.right - 12, bounds.left + 220),
        clientY: bounds.bottom,
      }), repoId, true);
      return;
    }

    const tabs = Array.from(
      (event.currentTarget as HTMLElement)
        .closest('[role="tablist"]')
        ?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [],
    );
    const current = tabs.findIndex((tab) => tab.dataset['repositoryTabId'] === repoId);
    if (current < 0 || !tabs.length) return;

    const reorderDirection = matchesShortcut('moveTabLeft', event) ? -1
      : matchesShortcut('moveTabRight', event) ? 1 : 0;
    if (reorderDirection) {
      event.preventDefault();
      event.stopPropagation();
      this.moveRepositoryTab(repoId, reorderDirection, true);
      return;
    }

    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    let next = current;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
    else next = (current - 1 + tabs.length) % tabs.length;
    const nextId = tabs[next].dataset['repositoryTabId'];
    if (!nextId) return;
    event.preventDefault();
    event.stopPropagation();
    this.activateRepository(nextId);
    queueMicrotask(() => tabs[next].focus({ preventScroll: true }));
  }

  private focusRepositoryTab(repoId: string | null): void {
    const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-repository-tab-id]'));
    const target = tabs.find((tab) => tab.dataset['repositoryTabId'] === repoId);
    if (repoId) this.revealRepositoryTab(repoId);
    (target ?? this.newRepositoryTab()?.nativeElement)?.focus({ preventScroll: true });
  }

  private revealRepositoryTab(repoId: string): void {
    queueMicrotask(() => requestAnimationFrame(() => {
      const container = this.repositoryTabs()?.nativeElement;
      const tabButton = container?.querySelector<HTMLElement>(`[data-repository-tab-id="${CSS.escape(repoId)}"]`);
      const tab = tabButton?.closest<HTMLElement>('.repo-tab') ?? tabButton;
      if (!container || !tab) return;
      const containerBounds = container.getBoundingClientRect();
      const tabBounds = tab.getBoundingClientRect();
      const target = repositoryTabScrollPosition({
        containerStart: containerBounds.left,
        containerEnd: containerBounds.right,
        tabStart: tabBounds.left,
        tabEnd: tabBounds.right,
        scrollPosition: container.scrollLeft,
        maximumScrollPosition: container.scrollWidth - container.clientWidth,
      });
      if (target !== null) container.scrollTo({ left: target });
      this.updateRepositoryTabOverflow();
    }));
  }

  protected updateRepositoryTabOverflow(): void {
    const container = this.repositoryTabs()?.nativeElement;
    if (!container) return;
    this.repositoryTabOverflow.set(repositoryTabOverflowState({
      scrollPosition: container.scrollLeft,
      viewportWidth: container.clientWidth,
      contentWidth: container.scrollWidth,
    }));
  }

  protected scrollRepositoryTabs(direction: -1 | 1): void {
    const container = this.repositoryTabs()?.nativeElement;
    if (!container) return;
    const distance = Math.max(120, Math.round(container.clientWidth * .65));
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    container.scrollBy({ left: direction * distance, behavior: reducedMotion ? 'auto' : 'smooth' });
  }

  protected canMoveRepositoryTab(repoId: string, direction: -1 | 1): boolean {
    const repositories = this.git.repositories();
    const current = repositories.findIndex((repository) => repository.id === repoId);
    const next = current + direction;
    return current >= 0 && next >= 0 && next < repositories.length;
  }

  private moveRepositoryTab(repoId: string, direction: -1 | 1, restoreFocus: boolean): void {
    const repositories = this.git.repositories();
    const current = repositories.findIndex((repository) => repository.id === repoId);
    const next = current + direction;
    if (current < 0 || next < 0 || next >= repositories.length) return;
    this.git.reorderRepository(repoId, repositories[next].id);
    this.tabOrderAnnouncement.set(
      `${this.git.repositoryLabel(repositories[current])} moved to position ${next + 1} of ${repositories.length}.`,
    );
    if (restoreFocus) setTimeout(() => this.focusRepositoryTab(repoId));
  }

  protected moveRepositoryTabFromMenu(direction: -1 | 1): void {
    const menu = this.repositoryTabMenu();
    if (!menu) return;
    const restoreFocus = !!this.repositoryTabMenuReturnFocus;
    this.dismissRepositoryTabMenu();
    this.moveRepositoryTab(menu.repoId, direction, restoreFocus);
  }

  protected openRepositoryTabMenu(event: MouseEvent, repoId: string, focusMenu = true): void {
    event.preventDefault();
    event.stopPropagation();
    const repository = this.git.repositories().find((candidate) => candidate.id === repoId);
    if (!repository) return;
    this.prepareActionMenu('repository');
    if (focusMenu && event.currentTarget instanceof HTMLElement) {
      this.repositoryTabMenuReturnFocus = this.sidebarMenuReturnTarget(event, '.repo-tab-main');
    }
    if (!focusMenu) this.repositoryTabMenuReturnFocus = null;
    this.repositoryTabsOpen.set(false);
    this.repositoryAlias.set(this.git.repositoryAliases()[repository.path] ?? '');
    this.repositoryAliasEditing.set(false);
    const anchor = { x: event.clientX, y: event.clientY };
    this.actionOverlays.open({ kind: 'repositoryTab', value: {
      repoId, requestId: ++this.repositoryTabMenuSequence, anchor, focus: focusMenu,
      x: Math.max(8, Math.min(anchor.x, window.innerWidth - 280)),
      y: Math.max(8, Math.min(anchor.y, window.innerHeight - 390)),
    } }, this.repositoryTabMenuReturnFocus);
  }

  private readonly settleRepositoryTabMenu = afterRenderEffect(() => {
    const menu = this.repositoryTabMenu();
    const element = this.repositoryTabMenuElement()?.nativeElement;
    const content = this.repositoryTabMenuContent()?.nativeElement;
    const fallback = this.repositoryTabMenuLoaderClose()?.nativeElement;
    const layout = content ?? fallback;
    const editing = this.repositoryAliasEditing();
    if (!menu || !element || !layout) { this.settledRepositoryTabMenu = null; return; }
    const previous = this.settledRepositoryTabMenu;
    if (previous?.requestId === menu.requestId && previous.layout === layout && previous.editing === editing) return;
    this.settledRepositoryTabMenu = { requestId: menu.requestId, layout, editing };
    untracked(() => {
      const position = this.fittedMenuPosition(element, menu.anchor);
      if (position.x !== menu.x || position.y !== menu.y) {
        this.actionOverlays.open({ kind: 'repositoryTab', value: { ...menu, ...position } }, this.repositoryTabMenuReturnFocus);
      }
      const active = document.activeElement;
      if (!menu.focus || (previous?.requestId === menu.requestId && active && active !== document.body
        && active !== this.repositoryTabMenuReturnFocus && !element.contains(active))) return;
      if (editing) {
        const input = content?.querySelector<HTMLInputElement>('#repository-alias');
        input?.focus({ preventScroll: true });
        input?.select();
      } else {
        const target = fallback ?? (previous?.editing ? content?.querySelector<HTMLElement>('[data-repository-alias-action]') : null)
          ?? content?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled]), [role="menuitemcheckbox"]:not([disabled])');
        target?.focus({ preventScroll: true });
      }
    });
  });

  protected repositoryTabMenuView(menu: RepositoryTabMenuState, repository: RepositorySnapshot): RepositoryTabMenuView {
    return {
      requestId: menu.requestId, label: this.git.repositoryLabel(repository), path: repository.path,
      editing: this.repositoryAliasEditing(), alias: this.repositoryAlias(), canShare: !this.git.busy() && !this.git.browserPreview(),
      favorite: this.git.isFavoritePath(repository.path), canMoveLeft: this.canMoveRepositoryTab(menu.repoId, -1),
      canMoveRight: this.canMoveRepositoryTab(menu.repoId, 1), shortcutKey: this.primaryShortcutKey,
      rightCount: this.repositoryTabsToRightCount(), otherCount: this.git.repositories().length - 1,
    };
  }

  protected closeRepositoryTabMenuRequest(requestId: number): void {
    if (this.repositoryTabMenu()?.requestId === requestId) this.dismissRepositoryTabMenu(true);
  }

  protected handleRepositoryTabMenuAction(action: RepositoryTabMenuAction): void {
    if (this.repositoryTabMenu()?.requestId !== action.requestId || !this.repositoryTabMenuRepository()) return;
    const editing = this.repositoryAliasEditing();
    if (editing !== (action.kind === 'alias' || action.kind === 'save-alias' || action.kind === 'cancel-alias')) return;
    switch (action.kind) {
      case 'alias': this.repositoryAlias.set(action.value); break;
      case 'begin-alias': this.beginRepositoryAliasEdit(); break;
      case 'save-alias': this.saveRepositoryAlias(); break;
      case 'cancel-alias': this.cancelRepositoryAliasEdit(); break;
      case 'share': void this.shareRepositoryFromTab(); break;
      case 'terminal': this.openRepositoryTerminalFromMenu(); break;
      case 'folder': void this.openRepositoryFolderFromMenu(); break;
      case 'favorite': this.toggleRepositoryFavoriteFromMenu(); break;
      case 'move': this.moveRepositoryTabFromMenu(action.direction); break;
      case 'close-right': this.closeRepositoriesToRightFromMenu(); break;
      case 'close-others': this.closeOtherRepositoriesFromMenu(); break;
      case 'close': this.closeRepositoryFromMenu(); break;
    }
  }

  protected handleRepositoryTabMenuKeydown(event: KeyboardEvent): void {
    if (this.repositoryAliasEditing()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.cancelRepositoryAliasEdit();
        return;
      }
      if (event.key !== 'Tab') return;
      const controls = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(
        'input:not([disabled]), button:not([disabled])',
      ));
      const first = controls[0];
      const last = controls.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
      return;
    }
    if (event.target instanceof HTMLInputElement && ['Home', 'End', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.dismissRepositoryTabMenu(true);
      return;
    }
    if (event.key === 'Tab') {
      const fallback = this.repositoryTabMenuLoaderClose()?.nativeElement;
      if (fallback) {
        event.preventDefault();
        event.stopPropagation();
        fallback.focus();
        return;
      }
      this.dismissRepositoryTabMenu();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(
      '[role="menuitem"]:not([disabled]), [role="menuitemcheckbox"]:not([disabled])',
    ));
    if (!items.length) return;
    event.preventDefault();
    event.stopPropagation();
    const activeIndex = items.indexOf(document.activeElement as HTMLElement);
    let nextIndex = 0;
    if (event.key === 'End') nextIndex = items.length - 1;
    else if (event.key === 'ArrowUp') nextIndex = activeIndex <= 0 ? items.length - 1 : activeIndex - 1;
    else if (event.key === 'ArrowDown') nextIndex = activeIndex < 0 || activeIndex === items.length - 1 ? 0 : activeIndex + 1;
    items[nextIndex].focus();
  }

  private dismissRepositoryTabMenu(restoreFocus = false): void {
    const target = restoreFocus ? this.repositoryTabMenuReturnFocus : null;
    this.repositoryAliasEditing.set(false);
    this.actionOverlays.close('repositoryTab');
    this.repositoryTabMenuReturnFocus = null;
    if (target) queueMicrotask(() => target.focus({ preventScroll: true }));
  }

  protected beginRepositoryAliasEdit(): void {
    this.repositoryAliasEditing.set(true);
  }

  protected cancelRepositoryAliasEdit(): void {
    const repository = this.repositoryTabMenuRepository();
    if (repository) this.repositoryAlias.set(this.git.repositoryAliases()[repository.path] ?? '');
    this.repositoryAliasEditing.set(false);
  }

  protected saveRepositoryAlias(): void {
    const menu = this.repositoryTabMenu();
    if (!menu) return;
    this.git.setRepositoryAlias(menu.repoId, this.repositoryAlias());
    this.dismissRepositoryTabMenu(true);
  }

  protected closeRepositoryFromMenu(): void {
    const menu = this.repositoryTabMenu();
    if (!menu) return;
    this.actionOverlays.close('repositoryTab');
    this.closeRepository(menu.repoId);
  }

  protected toggleRepositoryFavoriteFromMenu(): void {
    const repository = this.repositoryTabMenuRepository();
    if (!repository) return;
    this.git.toggleFavoritePath(repository.path);
  }

  protected openRepositoryTerminalFromMenu(): void {
    const menu = this.repositoryTabMenu();
    if (!menu) return;
    if (!this.terminalOpen()) this.terminalOpener = this.repositoryTabMenuReturnFocus;
    this.actionOverlays.close('repositoryTab');
    this.repositoryTabMenuReturnFocus = null;
    this.showTerminalForRepository(menu.repoId);
  }

  protected openRepositoryFolderFromMenu(): void {
    const menu = this.repositoryTabMenu();
    if (!menu) return;
    this.actionOverlays.close('repositoryTab');
    void this.git.openRepositoryInFileManager(menu.repoId);
  }

  protected closeRepositoriesToRightFromMenu(): void {
    const menu = this.repositoryTabMenu();
    if (!menu) return;
    const repositories = this.git.repositories();
    const index = repositories.findIndex((repository) => repository.id === menu.repoId);
    this.actionOverlays.close('repositoryTab');
    if (index < 0) return;
    for (const repository of repositories.slice(index + 1).reverse()) {
      this.closeRepository(repository.id);
    }
  }

  protected closeOtherRepositoriesFromMenu(): void {
    const menu = this.repositoryTabMenu();
    if (!menu) return;
    const repositories = this.git.repositories();
    const target = repositories.find((repository) => repository.id === menu.repoId);
    this.actionOverlays.close('repositoryTab');
    if (!target) return;
    this.activateRepository(target.id);
    for (const repository of repositories.filter((repository) => repository.id !== target.id).reverse()) {
      this.closeRepository(repository.id);
    }
  }

  private ownsPreviousBranchLookup(lookup: PreviousBranchLookup): boolean {
    const repository = this.git.repository();
    return this.commandPaletteOpen() && this.commandPaletteVisit() === lookup.visit
      && this.git.activeRepositoryReadScope() === lookup.checkout
      && !!repository && repository.headOid === lookup.head && repository.status.branch === lookup.branch;
  }

  private async findPreviousLocalBranch(returnFocus: HTMLElement | null): Promise<void> {
    const repository = this.git.repository();
    if (!repository?.headOid || repository.bare || this.git.busy() || this.git.browserPreview()) return;
    this.openCommandPalette('', 'branches', returnFocus);
    const lookup: PreviousBranchLookup = {
      visit: this.commandPaletteVisit(), checkout: this.git.activeRepositoryReadScope(),
      head: repository.headOid, branch: repository.status.branch,
      message: 'Finding the previous local branch…', hideActions: true,
    };
    this.previousBranchLookup.set(lookup);
    const current = () => this.previousBranchLookup() === lookup && this.ownsPreviousBranchLookup(lookup);
    try {
      const ref = await this.git.inspectPreviousLocalBranch(repository.id);
      if (!current()) return;
      if (!ref) {
        this.previousBranchLookup.set({
          ...lookup, message: 'No previous local branch is available. Type to search other branches.',
        });
        return;
      }
      const branch = this.git.repository()?.branches.find(candidate => !candidate.remote && candidate.fullName === ref);
      this.commandQuery.set(ref);
      this.previousBranchLookup.set({
        ...lookup,
        hideActions: !branch,
        message: branch ? `Previous local branch: ${branch.name}. Choose it to switch.` :
          'The previous branch is not in the current branch list. Refresh the repository and try again.',
      });
    } catch (error: unknown) {
      if (current()) this.previousBranchLookup.set({ ...lookup, error: true, message: this.git.formatError(error) });
    }
  }

  protected updateCommandQuery(query: string): void {
    const lookup = this.previousBranchLookup();
    if (lookup && !this.ownsPreviousBranchLookup(lookup)) return;
    this.previousBranchLookup.set(null);
    this.commandQuery.set(query);
  }

  protected openCommandPalette(
    query = '',
    scope: CommandPaletteScope = 'all',
    returnFocus?: HTMLElement | null,
  ): void {
    this.actionOverlays.close('context');
    this.commandPaletteOpener = returnFocus ?? (document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null);
    this.previousBranchLookup.set(null);
    this.commandPaletteScope.set(scope);
    this.commandQuery.set(query);
    this.commandPaletteVisit.update(visit => visit + 1);
    this.commandPaletteOpen.set(true);
  }

  protected closeCommandPalette(restoreFocus = true): void {
    const opener = this.commandPaletteOpener;
    this.commandPaletteOpen.set(false);
    this.previousBranchLookup.set(null);
    this.commandPaletteOpener = null;
    if (restoreFocus) queueMicrotask(() => {
      if (opener?.isConnected) opener.focus();
    });
  }

  protected handleCommandPaletteLoaderKey(event: KeyboardEvent): void {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closeCommandPalette();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      this.commandPaletteLoaderClose()?.nativeElement.focus();
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
    }
  }

  protected openKeyboardShortcuts(returnFocus?: HTMLElement | null): void {
    let opener = returnFocus === undefined && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : returnFocus ?? null;
    if (opener?.closest('.app-menu-popover')) opener = this.appMenuToggle()?.nativeElement ?? opener;
    this.keyboardShortcutsOpener = opener;
    this.keyboardShortcutsOpen.set(true);
  }

  protected closeKeyboardShortcuts(): void {
    const opener = this.keyboardShortcutsOpener;
    const outgoing = document.activeElement?.closest('gk-keyboard-shortcuts-dialog') ?? null;
    this.keyboardShortcutsOpen.set(false);
    this.keyboardShortcutsOpener = null;
    afterNextRender(() => {
      if (this.keyboardShortcutsOpen() || !this.canRestoreFocusFrom(outgoing) || !opener?.isConnected
        || opener.matches(':disabled, [aria-disabled="true"]') || opener.closest('[inert]')) return;
      opener.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  protected handleModalFocusKey(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return;
    const dialog = event.currentTarget as HTMLElement;
    const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
    )).filter((element) => element.getClientRects().length > 0);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !dialog.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  protected async runCommand(action: CommandAction): Promise<void> {
    if (!action.enabled) return;
    if (action.id === 'fetch' && this.fetchAllUnavailableReason()) return;
    const previous = this.previousBranchLookup();
    if (previous && (previous.hideActions || !this.ownsPreviousBranchLookup(previous))) return;
    const stashReview = action.stashReview;
    if (stashReview && !this.canOpenPaletteStashReview(stashReview)) return;
    if ((action.id === 'stage-all' || action.id === 'unstage-all' || action.id === 'discard-all-unstaged'
      || action.id === 'filter-working-tree' || action.id === 'show-staged-files' || action.id === 'show-unstaged-files')
      && action.workingTreeScope !== this.git.activeRepositoryReadScope()) return;
    const tagTarget = action.tagTarget;
    if (tagTarget && (tagTarget.scope !== this.git.activeRepositoryReadScope()
      || !this.git.repository()?.tags.some(tag => tag.fullName === tagTarget.ref && tag.oid === tagTarget.oid))) return;
    this.previousBranchLookup.set(null);
    this.rememberCommand(action.id);
    const paletteReturnFocus = this.commandPaletteOpener;
    this.commandPaletteOpen.set(false);
    this.commandPaletteOpener = null;
    if (stashReview) {
      this.openStashOptions(stashReview.action, stashReview.action === 'save' ? undefined : stashReview.stash, paletteReturnFocus);
      return;
    }
    if (action.id.startsWith('workspace:')) {
      await this.selectWorkspace(action.id.slice('workspace:'.length));
      setTimeout(() => this.workspaceToggle()?.nativeElement.focus());
      return;
    }
    if (action.id.startsWith('repository:')) {
      this.activateRepository(action.id.slice('repository:'.length));
      return;
    }
    if (action.id.startsWith('local-branch:')) {
      const palette = previous ? document.querySelector('.command-palette') : null;
      await this.checkoutBranch(action.id.slice('local-branch:'.length), paletteReturnFocus);
      if (previous) requestAnimationFrame(() => {
        if (!this.commandPaletteOpen() && !this.checkoutWorktreeRequest()
          && this.git.activeRepositoryReadScope() === previous.checkout && this.canRestoreFocusFrom(palette)
          && paletteReturnFocus?.isConnected && !paletteReturnFocus.matches(':disabled') && !paletteReturnFocus.closest('[inert]')) {
          paletteReturnFocus.focus({ preventScroll: true });
        }
      });
      return;
    }
    if (action.id.startsWith('remote-branch:')) {
      await this.git.checkoutRemote(action.id.slice('remote-branch:'.length));
      return;
    }
    if (action.id.startsWith('branch-rename:')) {
      this.requestPaletteBranchRename(decodeURIComponent(action.id.slice('branch-rename:'.length)));
      return;
    }
    if (action.id.startsWith('branch-delete:')) {
      this.requestPaletteBranchDelete(
        decodeURIComponent(action.id.slice('branch-delete:'.length)),
        paletteReturnFocus,
      );
      return;
    }
    if (tagTarget) {
      await this.jumpToCommit(tagTarget.oid);
      return;
    }
    if (action.id.startsWith('stash-reference:')) {
      const reference = action.id.slice('stash-reference:'.length);
      const stash = this.git.repository()?.stashes.find((candidate) => candidate.reference === reference);
      if (stash) this.selectStash(stash);
      return;
    }
    if (action.id.startsWith('stash-apply:')) {
      if (action.stashTarget) await this.runSelectedStash(false, action.stashTarget.stash, action.stashTarget.repositoryId);
      return;
    }
    if (action.id.startsWith('stash-pop:')) {
      if (action.stashTarget) await this.runSelectedStash(true, action.stashTarget.stash, action.stashTarget.repositoryId);
      return;
    }
    if (action.id.startsWith('file-conflict:')) {
      await this.openConflictTool(decodeURIComponent(action.id.slice('file-conflict:'.length)));
      return;
    }
    if (action.id.startsWith('file-diff:') || action.id.startsWith('file-history:') || action.id.startsWith('file-blame:')) {
      const [kind, stagedValue, ...encodedPath] = action.id.split(':');
      const path = decodeURIComponent(encodedPath.join(':'));
      this.selectWip();
      await this.inspectWorkingTreeFile(path, stagedValue === '1');
      if (kind === 'file-history') await this.showFileHistory();
      else if (kind === 'file-blame') await this.showFileBlame();
      return;
    }
    if (action.exactFileHistory) {
      const target = action.exactFileHistory;
      if (target.scope === this.git.activeRepositoryReadScope() && target.revision === this.git.repository()?.headOid) {
        await this.openTrackedFileInsight(target.path, 'history');
      }
      return;
    }
    if (action.id.startsWith('tracked-history:') || action.id.startsWith('tracked-blame:')) {
      const [kind, ...encodedPath] = action.id.split(':');
      await this.openTrackedFileInsight(
        decodeURIComponent(encodedPath.join(':')),
        kind === 'tracked-history' ? 'history' : 'blame',
      );
      return;
    }
    switch (action.id) {
      case 'branch-workflows': this.openBranchWorkflows(paletteReturnFocus); break;
      case 'workflow-runs': this.openWorkspaceCenter('ci', paletteReturnFocus, true); break;
      case 'hosting-center': this.openWorkspaceCenter('hosting', paletteReturnFocus); break;
      case 'content-search': case 'contributors': this.openWorkspaceCenter(action.id, paletteReturnFocus); break;
      case 'workspace-overview': this.openWorkspaceCenter('overview', paletteReturnFocus); break;
      case 'identity-profiles': this.openWorkspaceCenter('identities', paletteReturnFocus); break;
      case 'workspace-create': this.openWorkspaceDialog('create', paletteReturnFocus); break;
      case 'workspace-rename': this.openWorkspaceDialog('rename', paletteReturnFocus); break;
      case 'workspace-delete': this.requestWorkspaceDelete(paletteReturnFocus); break;
      case 'new-tab': this.openRepositoryManager('manager', paletteReturnFocus); break;
      case 'incoming-links': this.openIncomingLinks(paletteReturnFocus); break;
      case 'open-link': this.openRepositoryLink(paletteReturnFocus); break;
      case 'open': await this.chooseRepository(paletteReturnFocus); break;
      case 'clone': this.openRepositoryManager('clone', paletteReturnFocus); break;
      case 'init': this.openRepositoryManager('init', paletteReturnFocus); break;
      case 'previous-tab': this.activateRelativeRepository(-1); break;
      case 'next-tab': this.activateRelativeRepository(1); break;
      case 'close-tab':
        if (this.git.activeRepositoryId()) this.closeRepository(this.git.activeRepositoryId()!);
        break;
      case 'reopen-tab': await this.reopenClosedRepository(); break;
      case 'refresh': await this.git.refresh(); break;
      case 'merge-preview': this.openMergePreview(paletteReturnFocus); break;
      case 'integrate-branch': this.openIntegrationDialog(undefined, paletteReturnFocus); break;
      case 'previous-local-branch': await this.findPreviousLocalBranch(paletteReturnFocus); break;
      case 'maintenance': await this.git.performRepositoryMaintenance(); break;
      case 'undo': await this.git.undo(); break;
      case 'redo': await this.git.redo(); break;
      case 'fetch': await this.runAutoFetchNow(); break;
      case 'fetch-options': this.openFetchOptions(paletteReturnFocus); break;
      case 'add-remote': this.openAddRemoteDialog(paletteReturnFocus); break;
      case 'pull': await this.pullCurrentBranch(); break;
      case 'push': this.pushCurrentBranch(); break;
      case 'force-push': this.requestForcePush(); break;
      case 'stage-all': await this.git.stageAll(); break;
      case 'unstage-all': await this.git.unstageAll(); break;
      case 'discard-all-unstaged': await this.requestBulkDiscard(false, paletteReturnFocus ?? undefined); break;
      case 'stash': await this.stashCurrentChanges(); break;
      case 'apply-stash': {
        if (action.stashTarget) await this.runSelectedStash(false, action.stashTarget.stash, action.stashTarget.repositoryId);
        break;
      }
      case 'pop':
        if (action.stashTarget) await this.runSelectedStash(true, action.stashTarget.stash, action.stashTarget.repositoryId);
        break;
      case 'working-tree': this.openWorkingDirectory(); break;
      case 'filter-working-tree':
      case 'show-staged-files':
      case 'show-unstaged-files': {
        this.openWorkingDirectory(false);
        const section = action.id === 'show-staged-files' ? 'staged' : action.id === 'show-unstaged-files' ? 'unstaged' : null;
        if (section && !(section === 'staged' ? this.stagedFilesOpen() : this.unstagedFilesOpen())) {
          this.toggleWorkingTreeSection(section);
        }
        afterNextRender(() => {
          if (action.workingTreeScope === this.git.activeRepositoryReadScope()
            && this.changesOpen() && this.canRestoreFocusFrom(null)) {
            const focus = section === 'staged' ? this.stagedFilesList()
              : section === 'unstaged' ? this.unstagedFilesList() : this.workingTreeFilterInput();
            focus?.nativeElement.focus();
          }
        }, { injector: this.injector });
        break;
      }
      case 'terminal': this.toggleTerminal(); break;
      case 'file-manager': await this.git.openRepositoryInFileManager(); break;
      case 'fullscreen': await this.git.toggleFullscreen(); break;
      case 'branch':
        this.openBranchCreator();
        break;
      case 'tag-create': this.openTagCreator(); break;
      case 'search': this.openHistorySearch(); break;
      case 'compare-revisions': this.openHistorySearch('compare', paletteReturnFocus); break;
      case 'file-search': this.openCommandPalette('', 'files'); break;
      case 'file-tools': this.openFileTools(null, paletteReturnFocus); break;
      case 'editor-draft-recovery': this.openEditorDraftRecovery(paletteReturnFocus); break;
      case 'recovery-history': await this.openRecoveryHistory(); break;
      case 'merge-continue': await this.controlMerge('continue'); break;
      case 'merge-abort': await this.controlMerge('abort'); break;
      case 'history-operation-continue': await this.controlHistoryOperation('continue'); break;
      case 'history-operation-skip': await this.controlHistoryOperation('skip'); break;
      case 'history-operation-abort': await this.controlHistoryOperation('abort'); break;
      case 'history-operation-quit': await this.controlHistoryOperation('quit'); break;
      case 'bisect-start': this.requestBisectFromSelection(paletteReturnFocus); break;
      case 'bisect-good': await this.markBisect('good', action.bisectTarget ?? null); break;
      case 'bisect-bad': await this.markBisect('bad', action.bisectTarget ?? null); break;
      case 'bisect-skip': await this.markBisect('skip', action.bisectTarget ?? null); break;
      case 'bisect-reset': await this.git.resetBisect(); break;
      case 'left-panel': this.setPanelVisibility('left-panel', !this.sidebarVisible()); break;
      case 'commit-panel': this.setPanelVisibility('commit-panel', !this.detailsVisible()); break;
      case 'preferences': this.openPreferences('general', paletteReturnFocus); break;
      case 'reset-ui':
        this.openPreferences('general', paletteReturnFocus);
        this.resetUiConfirmation.set(true);
        break;
      case 'theme-toggle': this.toggleAppTheme(); break;
      case 'zoom-in': await this.stepZoom(1); break;
      case 'zoom-out': await this.stepZoom(-1); break;
      case 'zoom-reset': await this.resetZoom(); break;
      case 'diff-view': this.openDiffViewer(); break;
      case 'shortcuts': this.openKeyboardShortcuts(paletteReturnFocus); break;
      case 'application-updates': this.openApplicationUpdates(paletteReturnFocus); break;
      case 'activity-log': this.showActivityLogs(this.activityLogTab(), paletteReturnFocus); break;
      case 'sparse-configure': this.openSparseCheckoutPreferences(); break;
      case 'sparse-reapply': await this.reapplySparseCheckout(); break;
      case 'sparse-disable': this.requestSparseCheckoutDisable(paletteReturnFocus); break;
      case 'submodule-manage':
        this.showSubmodulePane();
        this.openWorktreeRegistrationReview(true, paletteReturnFocus);
        break;
      case 'submodule-add':
        this.showSubmodulePane();
        this.openSubmoduleDialog(paletteReturnFocus);
        break;
      case 'lfs-configure':
        this.openPreferences('git');
        break;
    }
  }

  protected toggleTerminal(): void {
    const repository = this.git.repository();
    if (!repository) return;
    if (this.terminalOpen() && this.terminalRepositoryId() === repository.id) {
      this.terminalOpen.set(false);
      this.restoreTerminalFocus();
      return;
    }
    if (!this.terminalOpen()) this.rememberTerminalOpener();
    this.showTerminalForRepository(repository.id);
  }

  protected closeTerminalPanel(repoId: string): void {
    this.terminalRepositoryIds.update((ids) => ids.filter((id) => id !== repoId));
    if (this.terminalRepositoryId() === repoId) {
      this.terminalOpen.set(false);
      this.terminalRepositoryId.set(null);
      this.restoreTerminalFocus();
    }
  }

  protected closeTerminalFallback(repoId: string): void {
    if (this.terminalOpen() && this.terminalRepositoryId() === repoId) this.closeTerminalPanel(repoId);
  }

  protected hideTerminalPanel(repoId: string): void {
    if (this.terminalRepositoryId() !== repoId) return;
    this.terminalOpen.set(false);
    this.restoreTerminalFocus();
  }

  protected async setZoom(value: number): Promise<void> {
    const zoom = normalizeZoom(value);
    this.zoomPercent.set(zoom);
    try {
      localStorage.setItem(ZOOM_PREFERENCE_KEY, String(zoom));
    } catch {
      // Zoom remains available when WebView storage is unavailable.
    }
  }

  protected async resetZoom(): Promise<void> {
    this.zoomPercent.set(DEFAULT_ZOOM);
    try {
      localStorage.removeItem(ZOOM_PREFERENCE_KEY);
    } catch {
      // Zoom remains available when WebView storage is unavailable.
    }
  }

  protected async stepZoom(direction: -1 | 1): Promise<void> {
    const current = this.zoomPercent();
    const next = direction > 0
      ? ZOOM_LEVELS.find((level) => level > current) ?? ZOOM_LEVELS.at(-1)!
      : [...ZOOM_LEVELS].reverse().find((level) => level < current) ?? ZOOM_LEVELS[0];
    await this.setZoom(next);
  }

  private showTerminalForRepository(repoId: string, automatic = false): void {
    this.automaticTerminal.set(automatic);
    this.terminalRepositoryIds.update((ids) => ids.includes(repoId) ? ids : [...ids, repoId]);
    this.terminalRepositoryId.set(repoId);
    this.terminalOpen.set(true);
  }

  private rememberTerminalOpener(): void {
    const active = document.activeElement;
    this.terminalOpener = active instanceof HTMLElement && !active.closest('gk-terminal-panel')
      ? active
      : null;
  }

  private restoreTerminalFocus(): void {
    const opener = this.terminalOpener;
    this.terminalOpener = null;
    setTimeout(() => {
      const target = opener?.isConnected ? opener : this.terminalToggle()?.nativeElement;
      target?.focus({ preventScroll: true });
    });
  }

  private syncOpenTerminalToActiveRepository(): void {
    const repoId = this.git.activeRepositoryId();
    if (!this.terminalOpen() || !repoId || this.terminalRepositoryId() === repoId) return;
    const repo = this.git.repository();
    // A manually opened panel normally follows navigation, but must not
    // reveal a hidden pin or reconnect its job in the destination checkout.
    // Automatic restoration still waits for the destination's status scan.
    if (this.automaticTerminal() || repo?.id !== repoId || readTerminalPins(repo.path)?.visible === false) {
      this.terminalOpen.set(false);
      this.terminalRepositoryId.set(null);
      return;
    }
    this.showTerminalForRepository(repoId);
  }

  protected toggleToolbarOptions(event: MouseEvent, kind: ToolbarOptionsKind): void {
    event.stopPropagation();
    this.toolbarOverlays.toggle({ kind, scope: this.git.activeRepositoryReadScope() }, event.currentTarget as HTMLElement);
  }

  private readonly toolbarOptionsFallback = viewChild<ElementRef<HTMLButtonElement>>('toolbarOptionsFallbackControl');
  private readonly toolbarOptionsFallbackFocus = afterRenderEffect(() => {
    const fallback = this.toolbarOptionsFallback()?.nativeElement;
    const overlay = this.toolbarOverlays.activeOverlay();
    if (fallback && overlay && overlay.kind !== 'moreActions' && this.toolbarOptionsView()
      && (document.activeElement === document.body || document.activeElement === overlay.returnFocus)) {
      fallback.focus({ preventScroll: true });
    }
  });

  protected toolbarOptionsReady(view: ToolbarOptionsView, menu: HTMLElement): void {
    const overlay = this.toolbarOverlays.activeOverlay();
    if (!overlay || this.toolbarOptionsView() !== view || !menu.isConnected) return;
    const active = document.activeElement;
    if (active === document.body || active === overlay.returnFocus || menu.contains(active)) {
      const item = this.visibleToolbarMenuItems(menu)[0];
      const opener = overlay.returnFocus;
      if (item) item.focus();
      else if (opener?.isConnected && !opener.matches(':disabled') && !opener.closest('[inert]')) {
        opener.focus({ preventScroll: true });
      }
    }
  }

  protected dismissToolbarOptions(): void {
    if (this.toolbarOptionsView()) this.closeToolbarMenus(true);
  }

  protected runToolbarOptionsAction(view: ToolbarOptionsView, action: ToolbarOptionsAction): void {
    const opener = this.toolbarOverlays.activeOverlay()?.returnFocus;
    const currentView = this.toolbarOptionsView();
    if (this.git.busy()) return;
    if (action === 'fetchOptions') {
      // Remote status can redraw this menu without changing its checkout visit.
      // This action only opens a live review; it does not execute a fetch.
      if (currentView?.kind === 'fetch' && currentView.visit === view.visit) this.openFetchOptionsFromToolbar();
      return;
    }
    if (action === 'stashOptions') {
      // Open a live review, not a Git command. A status refresh can replace
      // the view object while keeping the menu lease and checkout unchanged.
      if (currentView?.kind === 'stash' && currentView.visit === view.visit && !currentView.stashSaveUnavailable) {
        this.openStashOptionsFromToolbar();
      }
      return;
    }
    if (action === 'forcePush') {
      // This only opens a review. A status refresh can redraw the count
      // between input and activation without changing the open menu or its
      // destination. Never accept an action from a replaced menu or target.
      if (view.kind === 'push' && currentView?.kind === 'push' && currentView.visit === view.visit
        && view.destination.upstream && currentView.destination.upstream
        && currentView.destination.remote === view.destination.remote
        && currentView.destination.branch === view.destination.branch) {
        this.requestForcePush();
      }
      return;
    }
    if (action === 'pruneLfs') {
      // Refreshing LFS status can redraw the same menu before activation.
      // Keep that visit's read-only preview reachable, not a stale menu or write.
      if (view.kind === 'lfs' && currentView?.kind === 'lfs' && currentView.visit === view.visit
        && !view.busy && view.lfs.available && currentView.lfs.available) {
        this.requestLfsPrune(opener);
      }
      return;
    }
    if (currentView !== view) return;
    if (typeof action !== 'string') {
      if (action.kind === 'checkout') void this.checkoutFromToolbar(action.branch);
      else if (action.kind === 'pull') void this.executePullStrategy(action.strategy);
      else this.setDefaultPullStrategy(action.strategy);
      return;
    }
    switch (action) {
      case 'fetchAll': this.toolbarOverlays.close('fetch'); void this.runAutoFetchNow(); break;
      case 'push': this.toolbarOverlays.close('push'); void this.pushCurrentBranch(); break;
      case 'createBranch': this.openBranchCreatorFromToolbarMenu(); break;
      case 'previousBranch': this.toolbarOverlays.close('branch'); void this.findPreviousLocalBranch(opener ?? null); break;
      case 'integrate': this.openIntegrationFromToolbarMenu(); break;
      case 'stashAll': this.toolbarOverlays.close('stash'); void this.stashCurrentChanges(); break;
      case 'pullLfs': void this.pullLfsObjects(); break;
      case 'editSparse': this.openSparseCheckoutPreferences(); break;
      case 'reapplySparse': void this.reapplySparseCheckout(); break;
      case 'disableSparse': this.requestSparseCheckoutDisable(opener); break;
    }
  }

  protected toggleMoreActionsMenu(event: MouseEvent): void {
    event.stopPropagation();
    this.toolbarOverlays.toggle({ kind: 'moreActions' }, event.currentTarget as HTMLElement);
  }

  private readonly compactRepositoryActionsFallback = viewChild<ElementRef<HTMLButtonElement>>('compactRepositoryActionsFallback');
  private readonly compactRepositoryActionsFallbackFocus = afterRenderEffect(() => {
    const fallback = this.compactRepositoryActionsFallback()?.nativeElement;
    const overlay = this.toolbarOverlays.activeOverlay();
    if (fallback && overlay?.kind === 'moreActions'
      && (document.activeElement === document.body || document.activeElement === overlay.returnFocus)) {
      fallback.focus({ preventScroll: true });
    }
  });

  protected compactRepositoryActionsReady(menu: HTMLElement): void {
    const overlay = this.toolbarOverlays.activeOverlay();
    if (overlay?.kind !== 'moreActions' || !menu.isConnected) return;
    const active = document.activeElement;
    if (active === document.body || active === overlay.returnFocus || menu.contains(active)) {
      this.visibleToolbarMenuItems(menu)[0]?.focus();
    }
  }

  protected dismissCompactRepositoryActions(): void {
    this.toolbarOverlays.close('moreActions', true);
  }

  protected runCompactRepositoryAction(action: CompactRepositoryAction, view: CompactRepositoryActionsView): void {
    const overlay = this.toolbarOverlays.activeOverlay();
    const repo = this.git.repository();
    if (overlay?.kind !== 'moreActions' || repo?.id !== view.repositoryId || repo.path !== view.repositoryPath) return;
    // These reviews own the current opener and close the menu themselves.
    if (action === 'fetchOptions') { this.openFetchOptionsFromToolbar(); return; }
    if (action === 'stashOptions') { this.openStashOptionsFromToolbar(); return; }
    this.toolbarOverlays.close('moreActions');
    if (typeof action !== 'string') { this.selectToolbarRemote(action.remote); return; }
    switch (action) {
      case 'switchBranch': this.openCommandPalette('', 'branches', overlay.returnFocus); break;
      case 'fetchAll': void this.runAutoFetchNow(); break;
      case 'terminal': this.toggleTerminal(); break;
      case 'undo': void this.git.undo(); break;
      case 'redo': void this.git.redo(); break;
      case 'stashAll': void this.stashCurrentChanges(); break;
      case 'popStash': void this.git.popStash(repo.stashes[0], repo.id); break;
      case 'pullLfs': void this.pullLfsObjects(); break;
      case 'pruneLfs': this.requestLfsPrune(); break;
      case 'editSparse': this.openSparseCheckoutPreferences(); break;
      case 'reapplySparse': void this.reapplySparseCheckout(); break;
      case 'disableSparse': this.requestSparseCheckoutDisable(); break;
    }
  }

  protected handleToolbarActionMenuKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeToolbarMenus(true);
      return;
    }
    if (isTabKey(event)) {
      this.exitToolbarOptionsByTab(event.currentTarget as HTMLElement);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = this.visibleToolbarMenuItems(event.currentTarget as HTMLElement);
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = current;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length;
    else next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
    event.preventDefault();
    event.stopPropagation();
    items[next].focus();
  }

  private exitToolbarOptionsByTab(menu: HTMLElement | null): void {
    const opener = this.toolbarOverlays.activeOverlay()?.returnFocus;
    if (opener?.isConnected && !opener.matches(':disabled') && !opener.closest('[inert]')) {
      // Angular detaches the menu after this event; exclude its controls now.
      if (menu) menu.inert = true;
      opener.focus({ preventScroll: true });
    }
    this.closeToolbarMenus();
  }

  private visibleToolbarMenuItems(menu: ParentNode): HTMLButtonElement[] {
    return Array.from(menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
      .filter((item) => item.getClientRects().length > 0);
  }

  private setSidebarActionMenu(kind: 'worktree' | 'submodule', path: string | null): void {
    if (path === null) this.actionOverlays.close(kind);
    else {
      this.sidebarItemMenuScope.set(this.git.activeRepositoryReadScope());
      this.actionOverlays.open({ kind, value: path }, this.sidebarActionMenuReturnFocus);
    }
  }

  protected async pullLfsObjects(): Promise<void> {
    this.toolbarOverlays.close('lfs');
    await this.git.lfs('lfs_pull');
  }

  protected requestLfsPrune(returnFocus?: HTMLElement | null): void {
    const owner = this.captureRepositoryEditorOwner();
    if (!owner) return;
    const request: CheckoutVisitReview = { ...owner, checkoutVisit: this.git.activeRepositoryReadScope(),
      returnFocus: this.captureSecondaryConfirmationOpener(returnFocus) };
    this.toolbarOverlays.close('lfs');
    this.lfsPruneReview.set(request);
    this.lfsPrunePreview.set(null);
    this.lfsPruneReviewing.set(true);
    void this.reviewLfsPrune(request);
  }

  private async reviewLfsPrune(request: CheckoutVisitReview): Promise<void> {
    let preview: LfsPrunePreview | null = null;
    try {
      preview = await this.git.previewLfsPrune(request.repositoryId);
    } finally {
      if (this.lfsPruneReview() === request && this.ownsCheckoutVisitReview(request)) this.lfsPruneReviewing.set(false);
    }
    if (this.lfsPruneReview() !== request || !this.ownsCheckoutVisitReview(request)) return;
    if (!preview) {
      this.closeLfsPrune(true, request);
      return;
    }
    this.lfsPrunePreview.set(preview);
  }

  protected closeLfsPrune(restoreFocus = true, expected = this.lfsPruneReview()): void {
    if (this.lfsPruneReview() !== expected) return;
    this.lfsPruneReview.set(null);
    this.lfsPrunePreview.set(null);
    this.lfsPruneReviewing.set(false);
    if (restoreFocus && expected && this.ownsCheckoutVisitReview(expected)) this.restoreRepositoryReviewFocus(expected);
  }

  protected async confirmLfsPrune(expected = this.lfsPruneReview()): Promise<void> {
    const request = this.lfsPruneReview();
    const preview = this.lfsPrunePreview();
    if (!request || request !== expected || !this.ownsCheckoutVisitReview(request)
      || this.git.busy() || this.lfsPruneReviewing() || !preview?.objects.length) return;
    this.closeLfsPrune(true, request);
    await this.git.pruneLfsObjects(preview, request.repositoryId);
  }

  protected async confirmLfsRetentionPrune(expected = this.lfsPruneReview()): Promise<void> {
    const request = this.lfsPruneReview();
    if (!request || request !== expected || !this.ownsCheckoutVisitReview(request) || this.git.busy() || this.lfsPruneReviewing()) return;
    this.closeLfsPrune(true, request);
    await this.git.lfs('lfs_prune');
  }

  protected async executePullStrategy(strategy: PullStrategy): Promise<void> {
    this.toolbarOverlays.close('pull');
    await this.pullCurrentBranch(strategy);
  }

  protected async pullCurrentBranch(strategy: PullStrategy = this.pullStrategy()): Promise<void> {
    const remote = this.currentRemote();
    const branch = this.currentRemoteBranch();
    if (!remote || !branch || this.git.busy()) return;
    await this.git.pull(strategy, remote.name, branch);
  }

  protected syncConfiguredUpstream(
    direction: 'push' | 'pull',
    displayedTarget: NonNullable<Branch['upstreamTarget']>,
    displayedRepository: RepositorySnapshot,
  ): void {
    if (displayedRepository !== this.git.repository() || displayedRepository.bare || this.git.busy()) return;
    const target = this.configuredUpstreamTarget();
    const current = this.currentBranch();
    const sync = this.currentBranchSync();
    if (!target || target.remote !== displayedTarget.remote || target.branch !== displayedTarget.branch
      || !current || sync.gone) return;
    if (direction === 'push' && sync.ahead) {
      void this.git.remote('push_repository', {
        remote: target.remote, branch: target.branch, expectedHeadOid: current.oid,
      });
    } else if (direction === 'pull' && sync.behind) {
      void this.git.pull(this.pullStrategy(), target.remote, target.branch);
    }
  }

  private setDefaultPullStrategy(strategy: PullStrategy): void {
    this.pullStrategy.set(strategy);
    try {
      localStorage.setItem('git-khronos.pull.strategy', strategy);
    } catch {
      // The selected strategy remains active for this session.
    }
  }

  protected pullStrategyLabel(strategy: PullStrategy = this.pullStrategy()): string {
    return PULL_STRATEGY_LABEL[strategy];
  }

  protected pullToolbarLabel(): string {
    const sync = this.currentBranchSync();
    const remote = this.currentRemote();
    const branch = this.currentRemoteBranch();
    if (!remote || !branch) return 'Pull unavailable: no remote selected';
    if (this.currentRemoteIsUpstream() && sync.gone) return 'Pull unavailable: upstream branch is gone';
    if (this.currentRemoteIsUpstream() && sync.behind) return `Pull ${sync.behind} ${sync.behind === 1 ? 'commit' : 'commits'} from ${remote.name}/${branch}`;
    return `Pull from ${remote.name}/${branch}`;
  }

  protected pushToolbarLabel(): string {
    const sync = this.currentBranchSync();
    const remote = this.currentRemote();
    const branch = this.currentRemoteBranch();
    if (!remote || !branch) {
      const current = this.currentBranch();
      return current && !current.upstream
        ? `Publish ${current.name} to a remote`
        : 'Push unavailable: no remote selected';
    }
    if (this.currentRemoteIsUpstream() && sync.gone) return `Push and recreate ${remote.name}/${branch}`;
    if (this.currentRemoteIsUpstream() && sync.ahead) return `Push ${sync.ahead} ${sync.ahead === 1 ? 'commit' : 'commits'} to ${remote.name}/${branch}`;
    return this.currentBranch()?.upstream ? `Push to ${remote.name}/${branch}` : `Publish ${branch} to ${remote.name}`;
  }

  protected pushCurrentBranch(): void {
    const opener = this.captureSecondaryConfirmationOpener();
    this.toolbarOverlays.close('push');
    const plan = this.branchPushPlan();
    const current = this.currentBranch();
    if (!current || this.git.busy() || !plan) return;
    if (plan.kind === 'push') void this.git.remote('push_repository',
      { remote: plan.remote.name, branch: plan.branch, expectedHeadOid: current.oid });
    else this.openPublishBranchReview(plan.branch, plan.remote?.name ?? '', opener);
  }

  private openPublishBranchReview(branch: string, remote: string, returnFocus: HTMLElement | null): void {
    const owner = this.captureRepositoryEditorOwner();
    const source = this.capturePublishSource(branch);
    if (!owner || !source) return;
    this.publishRemote.set(remote);
    this.pendingPublishBranch.set({ ...owner, ...source, returnFocus, checkoutVisit: this.git.activeRepositoryReadScope() });
  }

  private publishUpstream(branch: Branch): string | null {
    const target = branch.upstreamTarget;
    return target ? target.remote + '/' + target.branch : branch.upstream;
  }

  private capturePublishSource(name: string): BranchPublishSource | undefined {
    const repo = this.git.repository();
    const branch = repo?.branches.find(row => !row.remote && row.name === name);
    if (!repo || !branch) return;
    return { branch: name, branchOid: branch.oid, upstream: this.publishUpstream(branch),
      remotes: repo.remotes.map(remote => ({ ...remote })) };
  }

  private async publishSelectedBranch(source: BranchPublishSource, name: string): Promise<void> {
    const remote = source.remotes.find(row => row.name === name);
    const repo = this.git.repository();
    const current = repo?.branches.find(row => !row.remote && row.name === source.branch);
    const live = repo?.remotes.find(row => row.name === name);
    if (!remote || !live || !current || current.oid !== source.branchOid || this.publishUpstream(current) !== source.upstream
      || (live.pushUrl || live.fetchUrl) !== (remote.pushUrl || remote.fetchUrl)) {
      this.git.error.set('The branch or push destination changed. Check the branch and try again.');
      return;
    }
    await this.git.publishBranch(name, source.branch, source.branchOid, remote.pushUrl || remote.fetchUrl);
  }

  protected async pushContextBranch(menu: ContextMenuState, remote: string): Promise<void> {
    if (!this.ownsLocalBranchMenu(menu) || !menu.publish || this.git.busy()) return;
    this.dismissGraphActionMenu(true);
    await this.publishSelectedBranch(menu.publish, remote);
  }

  protected requestForcePush(): void {
    const opener = this.captureSecondaryConfirmationOpener();
    this.toolbarOverlays.close('push');
    if (!this.currentRemoteIsUpstream() || this.git.busy()) return;
    const repository = this.git.repository();
    const branch = this.currentBranch();
    const remote = this.currentRemote();
    const target = this.configuredUpstreamTarget();
    if (!repository || !branch || !remote || !target) return;
    const tracking = repository.branches.find(candidate => candidate.remote && candidate.fullName === target.trackingRef);
    if (!tracking) {
      this.git.error.set(`Cannot safely force push because ${target.remote}/${target.branch} has no fetched tracking ref. Fetch the remote, then review the force-push target again.`);
      return;
    }
    this.git.error.set(null);
    const request: PendingForcePushReview = {
      repositoryId: repository.id,
      repositoryPath: repository.path,
      checkoutVisit: this.git.activeRepositoryReadScope(),
      returnFocus: opener,
      branchRef: branch.fullName,
      branchName: branch.name,
      remote: remote.name,
      remoteBranch: target.branch,
      expectedRemoteOid: tracking.oid,
      expectedHeadOid: branch.oid,
    };
    this.forcePushDestination.set(null);
    this.pendingForcePush.set(request);
    void this.reviewForcePushDestination(request);
  }

  private async reviewForcePushDestination(request: PendingForcePushReview): Promise<void> {
    const destination = await this.git.reviewPushDestination(request.remote, request.repositoryId);
    if (this.pendingForcePush() !== request || !this.ownsCheckoutVisitReview(request)) return;
    if (!destination) { this.closeForcePush(true, request); return; }
    this.forcePushDestination.set(destination);
  }

  protected async confirmForcePush(expected = this.pendingForcePush()): Promise<void> {
    const review = this.pendingForcePush();
    const destination = this.forcePushDestination();
    if (!review || review !== expected || !destination || !this.ownsCheckoutVisitReview(review) || this.git.busy()) return;
    this.closeForcePush(true, review);
    if (this.git.activeRepositoryId() !== review.repositoryId || this.currentBranch()?.fullName !== review.branchRef) {
      this.git.error.set('The repository or branch changed after force-push review. Reopen the confirmation and review the current target.');
      return;
    }
    if (!this.git.repository()?.remotes.some(candidate => candidate.name === review.remote)) {
      this.git.error.set('The selected remote is no longer configured. Review the current remote before force-pushing.');
      return;
    }
    await this.git.forcePushWithLease(
      review.remote,
      review.remoteBranch,
      review.expectedRemoteOid,
      review.expectedHeadOid,
      destination.state,
    );
  }

  protected closeForcePush(restoreFocus = true, expected = this.pendingForcePush()): void {
    if (this.pendingForcePush() !== expected) return;
    this.pendingForcePush.set(null);
    this.forcePushDestination.set(null);
    if (restoreFocus && expected && this.ownsCheckoutVisitReview(expected)) this.restoreRepositoryReviewFocus(expected);
  }

  protected setPublishRemote(value: string, expected = this.pendingPublishBranch()): void {
    if (!expected || this.pendingPublishBranch() !== expected || !this.ownsCheckoutVisitReview(expected) || this.git.busy()) return;
    this.publishRemote.set(value);
  }

  protected openPublishRemoteEditor(expected = this.pendingPublishBranch()): void {
    if (!expected || this.pendingPublishBranch() !== expected || !this.ownsCheckoutVisitReview(expected) || this.git.busy()) return;
    this.closePublishBranch(false, expected);
    this.openAddRemoteDialog(expected.returnFocus);
  }

  protected async confirmPublishBranch(expected = this.pendingPublishBranch()): Promise<void> {
    const pending = this.pendingPublishBranch();
    const remote = this.publishRemote();
    if (!pending || pending !== expected || !this.ownsCheckoutVisitReview(pending) || this.git.busy()
      || !this.git.repository()?.remotes.some((candidate) => candidate.name === remote)) return;
    this.closePublishBranch(true, pending);
    await this.publishSelectedBranch(pending, remote);
  }

  protected closePublishBranch(restoreFocus = true, expected = this.pendingPublishBranch()): void {
    if (this.pendingPublishBranch() !== expected) return;
    this.pendingPublishBranch.set(null);
    if (restoreFocus && expected && this.ownsCheckoutVisitReview(expected)) this.restoreRepositoryReviewFocus(expected);
  }

  protected async checkoutFromToolbar(branch: Branch): Promise<void> {
    if (this.git.busy()) return;
    const menu = document.getElementById('branch-options-menu');
    const target = this.toolbarMenuReturnFocus;
    const repositoryId = this.git.activeRepositoryId();
    this.closeToolbarMenus();
    if (!branch.current) await this.checkoutBranch(branch.name, target);
    queueMicrotask(() => requestAnimationFrame(() => {
      if (this.git.activeRepositoryId() === repositoryId && !this.branchMenuOpen()
        && this.canRestoreFocusFrom(menu) && target?.isConnected && !target.matches(':disabled')) {
        target.focus({ preventScroll: true });
      }
    }));
  }

  protected toggleReferenceSectionOpen(section: ReferenceSection): void {
    const open = this.referenceSectionOpenSignal(section);
    const next = !open();
    open.set(next);
    const preference = section === 'pullRequests' ? 'pull-requests' : section;
    try {
      localStorage.setItem(`git-khronos.ui.section-${preference}-open`, String(next));
    } catch {
      // Disclosure state remains active for this session.
    }
  }

  protected openHostedReviewRequests(): void {
    const destination = this.hostedReviewRequests();
    if (!destination) return;
    void this.git.openExternalUrl(destination.reviewRequestsUrl, `Browser launch requested for ${destination.provider} review requests`);
  }

  protected maximizeReferenceSection(section: ReferenceSection): void {
    if (this.maximizedReferenceSection() === section) {
      this.maximizedReferenceSection.set(null);
      const snapshot = this.referenceOpenSnapshot;
      if (snapshot) {
        this.worktreesOpen.set(snapshot.worktrees);
        this.localBranchesOpen.set(snapshot.local);
        this.remoteBranchesOpen.set(snapshot.remote);
        this.pullRequestsOpen.set(snapshot.pullRequests);
        this.tagsOpen.set(snapshot.tags);
        this.stashesOpen.set(snapshot.stashes);
        this.submodulesOpen.set(snapshot.submodules);
      }
      this.referenceOpenSnapshot = null;
      return;
    }
    this.referenceOpenSnapshot = {
      worktrees: this.worktreesOpen(),
      local: this.localBranchesOpen(),
      remote: this.remoteBranchesOpen(),
      pullRequests: this.pullRequestsOpen(),
      tags: this.tagsOpen(),
      stashes: this.stashesOpen(),
      submodules: this.submodulesOpen(),
    };
    this.referenceSectionOpenSignal(section).set(true);
    this.maximizedReferenceSection.set(section);
  }

  private referenceSectionOpen(section: ResizableReferenceSection): boolean {
    if (section === 'ci') return this.sidebarRuns()?.open() ?? false;
    return this.referenceSectionOpenSignal(section)();
  }

  private referenceSectionOpenSignal(section: ReferenceSection) {
    return {
      worktrees: this.worktreesOpen,
      local: this.localBranchesOpen,
      remote: this.remoteBranchesOpen,
      pullRequests: this.pullRequestsOpen,
      tags: this.tagsOpen,
      stashes: this.stashesOpen,
      submodules: this.submodulesOpen,
    }[section];
  }

  protected readonly recoveryHistoryView = computed(() => ({
    git: this.git,
    savedDiscards: this.savedDiscards,
    savedDiscardConfirmation: this.savedDiscardConfirmation,
    savedDiscardsLoading: this.savedDiscardsLoading,
    recoveryQuery: this.recoveryQuery,
    recoveryCaptureBusy: this.recoveryCaptureBusy,
    recoveryReadError: this.recoveryReadError,
    recoveryCaptureAction: this.recoveryCaptureAction,
    recoveryCaptureBranch: this.recoveryCaptureBranch,
    operationRecoveries: this.operationRecoveries,
    filteredOperationRecoveries: this.filteredOperationRecoveries,
    filteredRecoveryEntries: this.filteredRecoveryEntries,
    recoveryBranchEntry: this.recoveryBranchEntry,
    recoveryBranchName: this.recoveryBranchName,
    recoveryBranchError: this.recoveryBranchError,
    ...bindViewActions(this, {
      closeRecoveryHistory: this.closeRecoveryHistory,
      handleRecoveryHistoryKeydown: this.handleRecoveryHistoryKeydown,
      refreshRecoveryHistory: this.refreshRecoveryHistory,
      openSavedDiscardsFromHistory: this.openSavedDiscardsFromHistory,
      shortOid: this.shortOid,
      beginRecoveryCaptureAction: this.beginRecoveryCaptureAction,
      confirmRecoveryCaptureAction: this.confirmRecoveryCaptureAction,
      cancelRecoveryCaptureAction: this.cancelRecoveryCaptureAction,
      recoveryEntryInGraph: this.recoveryEntryInGraph,
      viewRecoveryEntry: this.viewRecoveryEntry,
      copyRecoveryOid: this.copyRecoveryOid,
      beginRecoveryBranch: this.beginRecoveryBranch,
      cancelRecoveryBranch: this.cancelRecoveryBranch,
      createRecoveryBranch: this.createRecoveryBranch,
    }),
  }));

  protected async openRecoveryHistory(): Promise<void> {
    const repository = this.captureRepositoryEditorOwner();
    if (!repository || this.git.busy() || this.recoveryHistoryOwner()) return;
    this.appMenuOpen.set(false);
    this.activityLogOpen.set(false);
    this.recoveryHistoryOwner.set({
      ...repository,
      returnFocus: document.querySelector<HTMLElement>('[aria-label="Main menu"]'),
    });
    await this.refreshRecoveryHistory();
  }

  private reviewRecoveryRepository(owner: RepositoryReviewScope): boolean {
    if (this.ownsRepositoryScope(owner)) return true;
    this.git.error.set('The active repository changed. Close this dialog and review the intended repository.');
    return false;
  }

  private isCurrentRecoveryHistory(owner: RepositoryReviewScope): boolean {
    return this.recoveryHistoryOwner() === owner && this.ownsRepositoryScope(owner);
  }

  protected async refreshRecoveryHistory(): Promise<void> {
    const owner = this.recoveryHistoryOwner();
    if (!owner || this.git.busy() || this.recoveryCaptureBusy()) return;
    if (!this.reviewRecoveryRepository(owner)) {
      this.focusRecoveryError(null, owner);
      return;
    }
    this.recoveryReadError.set(null);
    this.git.error.set(null);
    this.recoveryCaptureBusy.set(true);
    try {
      const reflogError = await this.git.loadReflog();
      if (!this.isCurrentRecoveryHistory(owner)) return;
      const result = await this.git.loadOperationRecoveries(owner.repositoryId);
      if (this.isCurrentRecoveryHistory(owner)) {
        this.recoveryReadError.set([reflogError, result.error].filter(Boolean).join(' ') || null);
        this.operationRecoveries.set(result.records);
      }
    } finally {
      if (this.recoveryHistoryOwner() === owner) this.recoveryCaptureBusy.set(false);
    }
  }

  protected beginRecoveryCaptureAction(record: OperationRecovery, kind: 'restore' | 'remove'): void {
    const owner = this.recoveryHistoryOwner();
    if (!owner || !this.isCurrentRecoveryHistory(owner)) return;
    const action = { record, kind };
    this.recoveryCaptureAction.set(action);
    this.recoveryCaptureBranch.set(`recovery/${this.shortOid(record.headOid)}`);
    afterNextRender(() => {
      if (!this.isCurrentRecoveryHistory(owner) || this.recoveryCaptureAction() !== action) return;
      const form = document.querySelector<HTMLElement>('.recovery-capture-form');
      form?.querySelector<HTMLElement>(kind === 'restore' ? 'input' : '[data-capture-cancel]')?.focus();
    }, { injector: this.injector });
  }

  protected cancelRecoveryCaptureAction(): void {
    const owner = this.recoveryHistoryOwner();
    const action = this.recoveryCaptureAction();
    this.recoveryCaptureAction.set(null);
    afterNextRender(() => {
      if (!owner || !action || !this.isCurrentRecoveryHistory(owner) || this.recoveryCaptureAction()) return;
      const captures = [...document.querySelectorAll<HTMLElement>('.operation-capture')];
      const capture = captures.find((element) => element.dataset['captureId'] === action.record.id);
      if (this.canRestoreFocusFrom(capture ?? null)) {
        capture?.querySelector<HTMLElement>(`[data-capture-action="${action.kind}"]`)?.focus();
      }
    }, { injector: this.injector });
  }

  protected async confirmRecoveryCaptureAction(): Promise<void> {
    const action = this.recoveryCaptureAction();
    const owner = this.recoveryHistoryOwner();
    if (!action || !owner || this.git.busy() || this.recoveryCaptureBusy()) return;
    if (!this.reviewRecoveryRepository(owner)) {
      this.focusRecoveryError(null, owner);
      return;
    }
    const { repositoryId } = owner;
    if (action.kind === 'restore') {
      const branch = this.recoveryCaptureBranch().trim();
      if (!branch) return;
      await this.git.restoreOperationRecovery(action.record.id, branch, repositoryId);
    } else {
      await this.git.forgetOperationRecovery(action.record.id, repositoryId);
    }
    if (!this.isCurrentRecoveryHistory(owner) || this.recoveryCaptureAction() !== action) return;
    if (this.git.error()) {
      this.focusRecoveryError(null, owner);
      return;
    }
    this.recoveryCaptureAction.set(null);
    await this.refreshRecoveryHistory();
    afterNextRender(() => {
      if (this.isCurrentRecoveryHistory(owner)) {
        document.querySelector<HTMLElement>('[aria-label="Refresh recovery history"]')?.focus();
      }
    }, { injector: this.injector });
  }

  protected handleRecoveryHistoryKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('.recovery-capture-form')) {
        if (!this.git.busy()) this.cancelRecoveryCaptureAction();
      } else if (target?.closest('.recovery-branch-form')) {
        if (!this.git.busy()) this.cancelRecoveryBranch();
      } else {
        this.closeRecoveryHistory();
      }
      return;
    }
    this.cycleDialogFocus(document.querySelector<HTMLElement>('.recovery-dialog') ?? undefined, event);
  }

  protected closeRecoveryHistory(): void {
    const owner = this.recoveryHistoryOwner();
    if (!owner) return;
    this.recoveryHistoryOwner.set(null);
    this.recoveryQuery.set('');
    this.recoveryBranchEntry.set(null);
    this.recoveryBranchName.set('');
    this.recoveryCaptureAction.set(null);
    this.operationRecoveries.set(null);
    this.recoveryCaptureBusy.set(false);
    this.savedDiscardsLoading.set(false);
    this.recoveryReadError.set(null);
    this.recoveryBranchError.set(null);
    this.git.clearReflog();
    const opener = owner.returnFocus;
    afterNextRender(() => {
      if (!this.recoveryHistoryOwner() && opener?.isConnected && this.canRestoreFocusFrom(null)) {
        opener.focus({ preventScroll: true });
      }
    }, { injector: this.injector });
  }

  protected recoveryEntryInGraph(entry: ReflogEntry): boolean {
    return this.graphCommitByOid().has(entry.oid);
  }

  protected async viewRecoveryEntry(entry: ReflogEntry): Promise<void> {
    const owner = this.recoveryHistoryOwner();
    if (!owner || !this.reviewRecoveryRepository(owner)) return;
    this.closeRecoveryHistory();
    await this.jumpToCommit(entry.oid);
  }

  protected beginRecoveryBranch(entry: ReflogEntry): void {
    const owner = this.recoveryHistoryOwner();
    if (this.git.busy() || !owner || !this.isCurrentRecoveryHistory(owner)) return;
    this.recoveryBranchEntry.set(entry);
    this.recoveryBranchName.set(`recovery/${this.shortOid(entry.oid)}`);
    this.recoveryBranchError.set(null);
    afterNextRender(() => {
      if (!this.isCurrentRecoveryHistory(owner) || this.recoveryBranchEntry() !== entry) return;
      const input = document.querySelector<HTMLInputElement>('.recovery-branch-form input');
      input?.focus();
      input?.select();
    }, { injector: this.injector });
  }

  protected cancelRecoveryBranch(): void {
    const owner = this.recoveryHistoryOwner();
    const form = document.querySelector<HTMLElement>('.recovery-branch-form');
    const opener = form?.closest('.recovery-entry')?.querySelector<HTMLButtonElement>('.recovery-actions .primary');
    this.recoveryBranchEntry.set(null);
    this.recoveryBranchName.set('');
    this.recoveryBranchError.set(null);
    afterNextRender(() => {
      if (owner && this.isCurrentRecoveryHistory(owner) && !this.recoveryBranchEntry()
        && this.canRestoreFocusFrom(form) && opener?.isConnected && !opener.disabled) {
        opener.focus();
      }
    }, { injector: this.injector });
  }

  protected async createRecoveryBranch(): Promise<void> {
    const entry = this.recoveryBranchEntry();
    const name = this.recoveryBranchName().trim();
    const owner = this.recoveryHistoryOwner();
    if (!entry || !name || !owner || this.git.busy()) return;
    if (!this.reviewRecoveryRepository(owner)) {
      this.focusRecoveryError(null, owner);
      return;
    }
    const { repositoryId } = owner;
    const form = document.querySelector<HTMLElement>('.recovery-branch-form');
    const returnFocus = form?.closest('.recovery-entry')?.querySelector<HTMLButtonElement>('.recovery-actions .primary');
    this.recoveryBranchError.set(null);
    const result = await this.git.createBranchReference(name, entry.oid, repositoryId);
    if (!result || !this.isCurrentRecoveryHistory(owner) || this.recoveryBranchEntry() !== entry) return;
    if (result.status === 'success') {
      this.recoveryBranchEntry.set(null);
      this.recoveryBranchName.set('');
      queueMicrotask(() => requestAnimationFrame(() => {
        if (this.isCurrentRecoveryHistory(owner)
          && !this.recoveryBranchEntry() && this.canRestoreFocusFrom(form)
          && returnFocus?.isConnected && !returnFocus.disabled) {
          returnFocus.focus({ preventScroll: true });
        }
      }));
      const readError = await this.git.loadReflog();
      if (readError && this.isCurrentRecoveryHistory(owner)) this.recoveryReadError.set(readError);
    } else {
      this.recoveryBranchError.set(result.error ?? 'Branch creation was interrupted. Try again.');
      queueMicrotask(() => requestAnimationFrame(() => {
        if (this.isCurrentRecoveryHistory(owner)
          && this.recoveryBranchEntry() === entry && this.canRestoreFocusFrom(form)) {
          form?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
        }
      }));
    }
  }

  protected async copyRecoveryOid(entry: ReflogEntry): Promise<void> {
    await this.copyText(entry.oid);
  }

  protected openErrorActivityLog(): void {
    const latestError = [...this.git.activityLogs()].reverse().find((entry) => entry.status === 'error');
    this.repositoryDialog.set(null);
    this.showActivityLogs(latestError?.repositoryId ? 'repository' : 'application');
  }

  protected async copyCommitOid(oid: string): Promise<void> {
    const generation = ++this.commitOidCopyGeneration;
    const scope = this.git.activeRepositoryReadScope();
    const feedback = { oid, scope, status: await this.copyText(oid) ? 'copied' : 'failed' } as const;
    if (generation !== this.commitOidCopyGeneration || scope !== this.git.activeRepositoryReadScope()) return;
    this.commitOidCopyFeedback.set(feedback);
    window.setTimeout(() => {
      if (this.commitOidCopyFeedback() === feedback) this.commitOidCopyFeedback.set(null);
    }, 2_000);
  }

  protected openTagCreator(): void {
    const repository = this.git.repository();
    if (!repository) return;
    const selected = !this.changesOpen() ? this.selectedCommitData() : null;
    const oid = selected?.oid ?? repository.headOid;
    if (!oid) return;
    this.showTagCreator(
      oid,
      selected?.subject || this.currentBranch()?.name || shortLabel(oid),
    );
  }

  private showTagCreator(oid: string, label: string): void {
    const repository = this.git.repository();
    if (!repository) return;
    this.tagCreationError.set(null);
    this.contextTagName.set('');
    this.signNewTag.set(false);
    this.tagCreationKind.set('lightweight');
    this.tagCreationMessage.set('');
    this.pendingTagTarget.set({ oid, label, repositoryId: repository.id, repositoryPath: repository.path,
      returnFocus: this.captureSecondaryConfirmationOpener(this.contextMenuReturnFocus) });
  }

  protected async submitTagCreation(): Promise<void> {
    const target = this.pendingTagTarget();
    const name = this.contextTagName().trim();
    const message = this.tagCreationKind() === 'annotated' ? this.tagCreationMessage().trim() : null;
    if (!target || !this.ownsRepositoryScope(target) || !name || (this.tagCreationKind() === 'annotated' && !message) || this.git.busy()) return;
    this.tagCreationError.set(null);
    const result = await this.git.createTag(name, target.oid, message, message !== null && this.signNewTag());
    if (this.pendingTagTarget() !== target || !this.ownsRepositoryScope(target)) return;
    if (result?.status !== 'success') {
      this.tagCreationError.set(result?.error ?? 'Tag creation did not complete. Refresh the repository before retrying.');
    } else {
      this.pendingTagTarget.set(null);
      this.contextTagName.set('');
      this.tagCreationMessage.set('');
      this.tagsOpen.set(true);
    }
  }

  protected compareSelectedCommitWithWorkingTree(oid: string): void {
    this.startWorkingTreeComparison(oid);
  }

  protected requestSelectedCommitCherryPick(commit: CommitSummary, event?: MouseEvent): void {
    this.resetMode.set('mixed');
    this.openHistoryConfirmation({
      kind: 'cherry-pick',
      oid: commit.oid,
      oids: [commit.oid],
      label: commit.subject || shortLabel(commit.oid),
    }, event?.currentTarget instanceof HTMLElement ? event.currentTarget : null);
  }

  protected openCommitMenu(event: MouseEvent, commit: CommitSummary, focusMenu = true): void {
    const stash = this.stashForOid(commit.oid);
    if (stash) {
      this.openStashMenu(event, stash, focusMenu);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const selection = this.selectedCommits();
    const includesCommit = selection.length <= 2
      ? selection.includes(commit.oid) : this.selectedCommitOids().has(commit.oid);
    if (!includesCommit) this.selectCommit(commit.oid);
    const selected = this.selectedCommits();
    // History actions need visible graph order, not selection order. Avoid
    // scanning the whole history for one commit or rescanning a large range.
    const orderedOids: string[] = [];
    if (selected.length > 1) {
      const selectedOids = this.selectedCommitOids();
      const rows = this.visibleGraphRows();
      for (let index = rows.length - 1; index >= 0; index -= 1) {
        const oid = rows[index].commit.oid;
        if (selectedOids.has(oid)) orderedOids.push(oid);
      }
    }
    this.openContextMenu(
      'commit',
      commit.oid,
      commit.subject || shortLabel(commit.oid),
      event,
      orderedOids.length ? orderedOids : [commit.oid],
      focusMenu,
    );
  }

  protected openSelectedCommitActions(event: MouseEvent): void {
    const commit = this.selectedCommitData();
    if (!commit || this.selectedCommits().length < 2) return;
    this.openCommitMenu(event, commit, true);
  }

  protected clearCommitSelection(): void {
    this.selectWip();
    queueMicrotask(() => this.commitListElement
      ?.querySelector<HTMLElement>('.wip-row:not(.linked-worktree)[data-graph-row]')
      ?.focus({ preventScroll: true }));
  }

  protected handleContextMenuKeydown(event: KeyboardEvent, expected: ContextMenuState | StashContextMenuState): void {
    // The dismissed menu can receive a key before Angular removes its element.
    const current = this.contextMenu() ?? this.stashContextMenu();
    if (!current) return;
    if (current !== expected) {
      event.stopPropagation();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.dismissGraphActionMenu(true);
      return;
    }

    this.navigateContextMenu(event);
  }

  protected handleFileContextMenuKeydown(event: KeyboardEvent): void {
    if (!this.fileContextMenu() && !this.commitFileContextMenu()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.dismissFileActionMenu(true);
      return;
    }

    this.navigateContextMenu(event);
  }

  protected handleSidebarActionMenuKeydown(event: KeyboardEvent): void {
    if (!this.worktreeMenuPath() && !this.submoduleMenuPath()) {
      if (event.key === 'Escape' && (this.worktreeMoveRequest() || this.worktreeRegistrationRequest())) {
        event.preventDefault();
        event.stopPropagation();
        if (!this.git.busy()) {
          if (this.worktreeMoveRequest()) this.closeDeferredGitAction();
          else this.closeWorktreeRegistrationLoader();
        }
      }
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.dismissSidebarActionMenu(true);
      return;
    }

    this.navigateContextMenu(event);
  }

  protected handleSidebarContextMenuKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.dismissSidebarContextMenu(true);
      return;
    }

    this.navigateContextMenu(event);
  }

  protected handleBranchDropMenuKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.dismissBranchDropMenu(true);
      return;
    }

    this.navigateContextMenu(event);
  }

  private navigateContextMenu(event: KeyboardEvent): void {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const menuItems = Array.from(
      (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled]), [role="menuitemcheckbox"]:not([disabled])',
      ),
    );
    if (!menuItems.length) return;
    event.preventDefault();
    event.stopPropagation();
    const activeIndex = menuItems.indexOf(document.activeElement as HTMLElement);
    let nextIndex = 0;
    if (event.key === 'End') nextIndex = menuItems.length - 1;
    else if (event.key === 'ArrowUp') nextIndex = activeIndex <= 0 ? menuItems.length - 1 : activeIndex - 1;
    else if (event.key === 'ArrowDown') nextIndex = activeIndex < 0 || activeIndex === menuItems.length - 1 ? 0 : activeIndex + 1;
    menuItems[nextIndex].focus();
  }

  protected compareContextCommitWithWorkingTree(): void {
    const menu = this.contextMenu();
    if (!menu || menu.kind !== 'commit' || menu.oids.length !== 1) return;
    this.actionOverlays.close('context');
    this.startWorkingTreeComparison(menu.oid);
  }

  protected saveContextCommitSourceZip(request: ContextMenuState): void {
    const repo = this.git.repository();
    if (!repo || repo.id !== request.repositoryId || this.git.busy() || this.git.browserPreview() || this.contextMenu() !== request
      || request.kind !== 'commit' || request.oids.length !== 1 || request.oids[0] !== request.oid) return;
    this.dismissGraphActionMenu(true);
    void this.git.saveCommitSourceZip(repo.id, request.oid);
  }

  protected compareFromContextCommit(request: ContextMenuState): void {
    const repo = this.git.repository();
    if (!repo || repo.id !== request.repositoryId || this.git.busy() || this.git.browserPreview() || this.contextMenu() !== request
      || request.kind !== 'commit' || request.oids.length !== 1 || request.oids[0] !== request.oid) return;
    const opener = this.contextMenuReturnFocus;
    this.dismissGraphActionMenu();
    this.openHistorySearch('compare', opener, request.oid);
  }

  protected compareContextReferenceWithWorkingTree(): void {
    const menu = this.contextMenu();
    if (!menu || (menu.kind !== 'branch' && menu.kind !== 'remote')) return;
    this.actionOverlays.close('context');
    this.startWorkingTreeComparison(menu.oid);
  }

  private startWorkingTreeComparison(oid: string): void {
    this.clearPanelFileSelection();
    this.selectedWorktreePath.set(null);
    this.selectedCommits.set([oid]);
    this.commitSelectionAnchor.set(oid);
    this.selectedCommit.set(oid);
    this.changesOpen.set(false);
    this.setPanelVisibility('commit-panel', true);
    void this.git.compareCommitWithWorkingTree(oid);
  }

  protected stashForOid(oid: string): StashEntry | null {
    return this.git.repository()?.stashes.find((stash) => stash.oid === oid) ?? null;
  }

  protected isStashHidden(oid: string): boolean {
    return this.hiddenStashOids().includes(oid);
  }

  protected selectStash(stash: StashEntry): void {
    void this.jumpToCommit(stash.oid);
  }

  protected openStashMenu(event: MouseEvent, stash: StashEntry, focusMenu = true): void {
    event.preventDefault();
    event.stopPropagation();
    const repositoryId = this.git.activeRepositoryId();
    if (!repositoryId) return;
    this.contextMenuGeneration += 1;
    this.prepareActionMenu('graph');
    this.actionOverlays.close('context');
    this.actionMenuElement()?.nativeElement.classList.remove('positioned');
    this.actionOverlays.close('file');
    this.actionOverlays.close('commitFile');
    if (focusMenu && event.currentTarget instanceof HTMLElement) {
      this.contextMenuReturnFocus = event.currentTarget;
    } else if (!focusMenu) {
      this.contextMenuReturnFocus = null;
    }
    this.selectStash(stash);
    const anchor = this.actionMenuAnchor(event);
    const preferredPosition = {
      x: anchor?.x ?? event.clientX,
      y: anchor?.y ?? event.clientY,
    };
    this.actionOverlays.open({ kind: 'stash', value: {
      stash,
      repositoryId,
      checkoutVisit: this.git.activeRepositoryReadScope(),
      preferredPosition,
      x: Math.max(VIEWPORT_MENU_GUTTER, Math.min(
        preferredPosition.x,
        window.innerWidth - GRAPH_ACTION_MENU_WIDTH - VIEWPORT_MENU_GUTTER,
      )),
      y: Math.max(VIEWPORT_MENU_GUTTER, Math.min(preferredPosition.y, window.innerHeight - 320)),
    } }, this.contextMenuReturnFocus);
    this.settleGraphActionMenuPosition(preferredPosition, focusMenu);
  }

  private canOpenPaletteStashReview(review: NonNullable<CommandAction['stashReview']>): boolean {
    const repository = this.git.repository();
    if (!repository?.headOid || repository.bare || repository.status.conflicted || this.git.busy()
      || this.git.activeRepositoryReadScope() !== review.scope) return false;
    if (review.action === 'save') return repository.status.entryCount > 0;
    if (review.action === 'branch' && repository.status.entryCount) return false;
    return repository.stashes.some(stash => stash.reference === review.stash.reference && stash.oid === review.stash.oid);
  }

  protected openStashOptions(action: StashDialogRequest['action'], stash?: StashEntry, explicitReturnFocus?: HTMLElement | null): void {
    const repository = this.git.repository();
    if (!repository || this.git.busy() || (action === 'save' && this.git.stashSaveUnavailableReason())) return;
    if (stash && !this.git.requireRecoveryRepository(this.stashActionRepositoryId(stash) ?? '')) return;
    const menu = this.contextMenu();
    const branch = action === 'switch' ? repository.branches.find(candidate =>
      !candidate.remote && candidate.name === menu?.label && !candidate.current) : undefined;
    if (action === 'switch' && (!branch || !repository.headOid)) return;
    const returnFocus = explicitReturnFocus !== undefined
      ? explicitReturnFocus
      : (action === 'save' ? this.workingTreeOptionsToggle()?.nativeElement : null) ?? this.contextMenuReturnFocus
        ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    this.actionOverlays.close('context');
    this.actionOverlays.close('stash');
    this.workingTreeOptionsOpen.set(false);
    this.git.error.set(null);
    this.stashDialog.set({ action, repositoryId: repository.id, repositoryPath: repository.path, stash, branch,
      headOid: repository.headOid ?? undefined, message: this.stashMessage(), returnFocus,
      checkoutVisit: this.git.activeRepositoryReadScope() });
  }

  protected openStashOptionsFromToolbar(): void {
    const returnFocus = this.toolbarMenuReturnFocus;
    this.closeToolbarMenus();
    this.openStashOptions('save', undefined, returnFocus);
  }

  protected beginStashRename(stash?: StashEntry): void {
    const target = stash ?? this.stashContextMenu()?.stash ?? this.selectedStash();
    if (!target) return;
    const repositoryId = this.stashActionRepositoryId(target);
    if (!repositoryId || !this.git.requireRecoveryRepository(repositoryId)) return;
    this.stashRenameRepositoryId = repositoryId;
    this.actionOverlays.close('stash');
    this.stashRenameMessage.set(target.message.replace(/^(?:On|WIP on) [^:]+:\s*/, ''));
    this.stashRenameTarget.set(target);
  }

  protected async confirmStashRename(): Promise<void> {
    const stash = this.stashRenameTarget();
    const message = this.stashRenameMessage().trim();
    const repositoryId = this.stashRenameRepositoryId;
    if (!stash || !message || !repositoryId || this.git.busy()) return;
    const renamed = await this.git.renameStash(stash.reference, stash.oid, message, repositoryId);
    if (renamed && this.stashRenameTarget() === stash && this.stashRenameRepositoryId === repositoryId) this.stashRenameTarget.set(null);
  }

  protected async applyStashFromMenu(pop: boolean): Promise<void> {
    const menu = this.stashContextMenu();
    if (this.actionOverlays.activeOverlay()?.kind === 'stash' && !menu) return;
    const stash = menu?.stash ?? this.selectedStash();
    const repositoryId = menu?.repositoryId ?? this.git.activeRepositoryId();
    if (!stash || !repositoryId) return;
    this.actionOverlays.close('stash');
    await this.runSelectedStash(pop, stash, repositoryId);
  }

  private async runSelectedStash(pop: boolean, stash: StashEntry, repositoryId: string): Promise<void> {
    if (this.git.busy()) return;
    const checkoutVisit = this.git.activeRepositoryReadScope();
    const inspection = this.selectedCommit();
    const succeeded = pop
      ? await this.git.popStashEntry(stash.reference, stash.oid, repositoryId)
      : await this.git.applyStash(stash.reference, stash.oid, repositoryId);
    if (succeeded && this.git.activeRepositoryReadScope() === checkoutVisit
      && this.git.activeRepositoryId() === repositoryId && this.selectedCommit() === inspection) this.selectWip();
  }

  protected requestStashDelete(stash?: StashEntry): void {
    const target = stash ?? this.stashContextMenu()?.stash ?? this.selectedStash();
    const repositoryId = target ? this.stashActionRepositoryId(target) : null;
    if (!target || !repositoryId || this.pendingStashDelete() || !this.git.requireRecoveryRepository(repositoryId)) return;
    const returnFocus = this.stashContextMenu()
      ? this.contextMenuReturnFocus
      : document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.actionOverlays.close('stash');
    this.pendingStashDelete.set({ repositoryId, checkoutVisit: this.git.activeRepositoryReadScope(), stash: target, returnFocus });
  }

  protected requestStashClear(): void {
    const request = this.stashContextMenu();
    const repository = this.git.repository();
    if (!request || !repository || request.repositoryId !== repository.id || !repository.stashes.length
      || this.pendingStashClear() || !this.git.requireRecoveryRepository(repository.id)) return;
    this.actionOverlays.close('stash');
    this.pendingStashClear.set({ repositoryId: repository.id, checkoutVisit: request.checkoutVisit, entries: repository.stashes.map(stash => ({
      reference: stash.reference, oid: stash.oid, message: stash.message,
    })), returnFocus: this.contextMenuReturnFocus });
  }

  protected closeStashClear(result: { request: StashClearRequest; cleared: boolean }): void {
    if (!this.ownsStashClearReview(result.request)) return;
    this.pendingStashClear.set(null);
    if (this.git.activeRepositoryId() !== result.request.repositoryId) return;
    if (result.cleared) this.selectWip();
    afterNextRender(() => {
      if (this.pendingStashClear() || this.pendingStashDelete()
        || this.git.activeRepositoryReadScope() !== result.request.checkoutVisit) return;
      if (result.request.returnFocus?.isConnected) result.request.returnFocus.focus();
      else document.querySelector<HTMLButtonElement>('.stash-item:not([disabled]), .wip-nav:not([disabled])')?.focus();
    }, { injector: this.injector });
  }

  private stashActionRepositoryId(stash: StashEntry): string | null {
    const menu = this.stashContextMenu();
    return menu?.stash === stash ? menu.repositoryId : this.git.activeRepositoryId();
  }

  protected closeStashDelete(result: { request: StashDeleteRequest; deleted: boolean }): void {
    if (!this.ownsStashDeleteReview(result.request)) return;
    this.pendingStashDelete.set(null);
    if (this.git.activeRepositoryId() !== result.request.repositoryId) return;
    if (result.deleted) this.selectWip();
    afterNextRender(() => {
      if (this.pendingStashDelete() || this.pendingStashClear()
        || this.git.activeRepositoryReadScope() !== result.request.checkoutVisit) return;
      const opener = result.request.returnFocus;
      if (opener?.isConnected) opener.focus();
      else document.querySelector<HTMLButtonElement>('.stash-item:not([disabled]), .wip-nav:not([disabled])')?.focus();
    }, { injector: this.injector });
  }

  protected toggleStashVisibility(stash: StashEntry): void {
    this.hiddenStashOids.update((oids) => oids.includes(stash.oid)
      ? oids.filter((oid) => oid !== stash.oid)
      : [...oids, stash.oid]);
    this.storeHiddenStashes();
    this.actionOverlays.close('stash');
  }

  protected showAllStashes(): void {
    this.hiddenStashOids.set([]);
    this.storeHiddenStashes();
    this.actionOverlays.close('stash');
  }

  protected hideAllStashes(): void {
    this.hiddenStashOids.set(this.git.repository()?.stashes.map((stash) => stash.oid) ?? []);
    this.storeHiddenStashes();
    this.actionOverlays.close('stash');
  }

  protected handleReferenceActionKeydown(
    event: KeyboardEvent,
    kind: 'branch' | 'remote' | 'tag' | 'checkpoint' | 'original',
    name: string,
    oid: string,
    renderedBranch?: Branch,
  ): void {
    if (kind === 'branch' && matchesShortcut('checkoutBranch', event) && !event.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      // A renderer row may still be painted while a snapshot or checkout is
      // changing. Only an entry owned by the live branch inventory is actionable.
      if (!event.repeat && renderedBranch && !renderedBranch.current && !renderedBranch.remote
        && this.graphBranches().includes(renderedBranch)) {
        void this.checkoutBranch(renderedBranch.name, event.currentTarget as HTMLElement);
      }
      return;
    }
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    const bounds = target.getBoundingClientRect();
    this.contextMenuReturnFocus = target;
    if (kind === 'tag') this.closeTagPreview();
    this.openContextMenu(kind, oid, name, new MouseEvent('contextmenu', {
      clientX: Math.min(bounds.right - 10, bounds.left + 220),
      clientY: bounds.bottom,
    }), [oid], true);
  }

  protected handleStashActionKeydown(event: KeyboardEvent, stash: StashEntry): void {
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    const bounds = target.getBoundingClientRect();
    this.contextMenuReturnFocus = target;
    this.openStashMenu(new MouseEvent('contextmenu', {
      clientX: Math.min(bounds.right - 10, bounds.left + 220),
      clientY: bounds.bottom,
    }), stash, true);
  }

  protected openBranchMenu(event: MouseEvent, name: string, oid: string): void {
    event.preventDefault();
    event.stopPropagation();
    this.openContextMenu('branch', oid, name, event, [oid], true);
  }

  protected openCheckpointMenu(event: MouseEvent, reference: string, oid: string): void {
    event.preventDefault();
    event.stopPropagation();
    this.openContextMenu('checkpoint', oid, reference, event, [oid], true);
  }

  protected openOriginalReferenceMenu(event: MouseEvent, decoration: string, oid: string): void {
    event.preventDefault();
    event.stopPropagation();
    if (this.decorationKind(decoration) !== 'original') return;
    this.openContextMenu('original', oid, this.decorationLabel(decoration), event, [oid], true);
  }

  protected openFileMenu(
    event: MouseEvent,
    entry: WorkingTreeEntry,
    staged: boolean,
    focusMenu = true,
    opener: HTMLElement | null = null,
  ): void {
    event.preventDefault();
    event.stopPropagation();
    if (this.isUntrackedDirectory(entry)) return;
    this.prepareActionMenu('file');
    this.actionOverlays.close('context');
    this.actionOverlays.close('stash');
    this.actionOverlays.close('commitFile');
    this.fileContextMenuReturnFocus = focusMenu ? opener ?? this.fileMenuReturnTarget(event) : null;
    const preferredPosition = { x: event.clientX, y: event.clientY };
    const state: FileContextMenuState = {
      content: this.workingMediaSelection(entry.path, staged),
      path: entry.path,
      staged,
      untracked: entry.indexStatus === '?',
      conflicted: entry.conflicted,
      renameSource: (staged ? entry.indexStatus : entry.worktreeStatus) === 'R' ? entry.previousPath ?? null : undefined,
      renameRepositoryPath: this.git.repository()?.path,
      headInsight: this.workingFileHeadInsight(entry),
      preferredPosition,
      x: Math.max(VIEWPORT_MENU_GUTTER, Math.min(preferredPosition.x, window.innerWidth - 260)),
      y: Math.max(VIEWPORT_MENU_GUTTER, Math.min(preferredPosition.y, window.innerHeight - 310)),
    };
    this.openFileActionMenu({ kind: 'file', value: state }, focusMenu);
  }

  private workingFileHeadInsight(entry: WorkingTreeEntry): FileContextMenuState['headInsight'] {
    const repository = this.git.repository();
    if (!repository?.headOid || entry.conflicted || ['?', 'A', 'C'].includes(entry.indexStatus)
      || ['A', 'C'].includes(entry.worktreeStatus) || repository.submodules.some(module => module.path === entry.path)) return null;
    const stagedRename = entry.indexStatus === 'R';
    const unstagedRename = entry.worktreeStatus === 'R';
    // A single previous path cannot describe two successive renames.
    if (stagedRename && unstagedRename) return null;
    const path = stagedRename || unstagedRename ? entry.previousPath : entry.path;
    if (!path) return null;
    return { path, revision: repository.headOid, scope: this.git.activeRepositoryReadScope() };
  }

  protected openCommitFileMenu(
    event: MouseEvent,
    file: CommitFile,
    oid: string,
    source: 'commit' | 'comparison',
    focusMenu = true,
    opener: HTMLElement | null = null,
  ): void {
    event.preventDefault();
    event.stopPropagation();
    this.prepareActionMenu('file');
    this.actionOverlays.close('context');
    this.actionOverlays.close('stash');
    this.actionOverlays.close('file');
    this.fileContextMenuReturnFocus = focusMenu ? opener ?? this.fileMenuReturnTarget(event) : null;
    const selected = this.panelFileSelectionSource() === source && this.selectedPanelFiles().includes(file.path)
      ? this.selectedPanelFiles()
      : [file.path];
    this.selectedPanelFiles.set(selected);
    this.panelFileSelectionSource.set(source);
    this.panelFileSelectionAnchor.set(file.path);
    const preferredPosition = { x: event.clientX, y: event.clientY };
    this.openFileActionMenu({ kind: 'commitFile', value: {
      content: this.commitMediaSelection(file, oid, source),
      repositoryId: this.git.activeRepositoryId(),
      file,
      oid,
      paths: selected,
      source,
      preferredPosition,
      x: Math.max(VIEWPORT_MENU_GUTTER, Math.min(preferredPosition.x, window.innerWidth - 278)),
      y: Math.max(VIEWPORT_MENU_GUTTER, Math.min(preferredPosition.y, window.innerHeight - 245)),
    } }, focusMenu);
  }

  protected handleFileActionKeydown(
    event: KeyboardEvent,
    entry: WorkingTreeEntry,
    staged: boolean,
  ): void {
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
    event.preventDefault();
    event.stopPropagation();
    const target = this.fileMenuReturnTarget(event);
    if (!target) return;
    const bounds = target.getBoundingClientRect();
    this.openFileMenu(new MouseEvent('contextmenu', {
      clientX: Math.min(bounds.right - 10, bounds.left + 240),
      clientY: bounds.bottom,
    }), entry, staged, true, target);
  }

  protected handleCommitFileActionKeydown(
    event: KeyboardEvent,
    file: CommitFile,
    oid: string,
    source: 'commit' | 'comparison',
  ): void {
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
    event.preventDefault();
    event.stopPropagation();
    const target = this.fileMenuReturnTarget(event);
    if (!target) return;
    const bounds = target.getBoundingClientRect();
    this.openCommitFileMenu(new MouseEvent('contextmenu', {
      clientX: Math.min(bounds.right - 10, bounds.left + 250),
      clientY: bounds.bottom,
    }), file, oid, source, true, target);
  }

  protected viewContextFileContent(source: 'working' | 'commit'): void {
    const menu = source === 'working' ? this.fileContextMenu() : this.commitFileContextMenu();
    const selection = menu?.content;
    if (!selection) return;
    if (selection.repoId !== this.git.activeRepositoryId()) { this.dismissFileActionMenu(); return; }
    const returnFocus = this.fileContextMenuReturnFocus;
    this.dismissFileActionMenu();
    this.fileContentDialog.set({ selection, returnFocus, editing: signal(false) });
  }

  protected openEditorDraftRecovery(returnFocus: HTMLElement | null = null): void {
    if (this.fileContentDialog()) { this.git.error.set('Finish the current editor or file preview before opening draft recovery.'); return; }
    this.editorDraftRecoveryReturnFocus = returnFocus ?? this.appMenuToggle()?.nativeElement
      ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    this.appMenuOpen.set(false); this.editorDraftRecoveryOpen.set(true);
  }

  protected closeEditorDraftRecovery(): void {
    this.editorDraftRecoveryOpen.set(false);
    const target = this.editorDraftRecoveryReturnFocus; this.editorDraftRecoveryReturnFocus = null;
    queueMicrotask(() => { if (!this.fileContentDialog() && target?.isConnected) target.focus({ preventScroll: true }); });
  }

  protected reviewEditorDraft(request: EditorDraftOpenRequest): void {
    const repository = this.git.repository();
    if (this.git.busy() || this.fileContentDialog() || repository?.path !== request.repositoryPath) return;
    const selection = this.workingMediaSelection(request.path, false);
    if (!selection) return;
    const returnFocus = this.editorDraftRecoveryReturnFocus;
    this.editorDraftRecoveryOpen.set(false); this.editorDraftRecoveryReturnFocus = null;
    this.fileContentDialog.set({ selection, returnFocus, editing: signal(false), recovery: { ...request.reference } });
  }

  protected openApplicationUpdates(opener?: HTMLElement | null): void {
    if (this.applicationUpdatesRequest() || this.fileContentDialog()) return;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const returnFocus = opener ?? (active?.closest('[role=menu]')
      ? document.querySelector<HTMLElement>('[aria-label="Main menu"]') : active);
    const request: ApplicationUpdatesRequest = { id: ++this.applicationUpdatesSequence, returnFocus };
    this.appMenuOpen.set(false);
    this.applicationUpdatesRequest.set(request);
    afterNextRender(() => { if (this.ownsApplicationUpdates(request)) this.applicationUpdatesLoaderClose()?.nativeElement.focus(); }, { injector: this.injector });
  }

  protected closeApplicationUpdates(request: ApplicationUpdatesRequest): void {
    if (!this.ownsApplicationUpdates(request) || this.applicationUpdatesDialog()?.updates.installing()) return;
    this.applicationUpdatesRequest.set(null);
    queueMicrotask(() => {
      if (this.applicationUpdatesRequest() || this.applicationUpdatesSequence !== request.id) return;
      const origin = request.returnFocus;
      const target = origin?.isConnected ? origin : origin?.classList.contains('status-update')
        ? document.querySelector<HTMLElement>('[aria-label="Main menu"]') : null;
      if (target && !target.closest('[inert]')) target.focus();
    });
  }

  protected handleApplicationUpdatesLoaderKey(event: KeyboardEvent, request: ApplicationUpdatesRequest): void {
    if (!this.ownsApplicationUpdates(request)) return;
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); this.closeApplicationUpdates(request); }
    else if (event.key === 'Tab') { event.preventDefault(); this.applicationUpdatesLoaderClose()?.nativeElement.focus(); }
    else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.repeat || event.isComposing)) event.preventDefault();
  }

  protected openWindowsLauncher(): void {
    if (!this.windowsLauncherAvailable()) return;
    this.windowsLauncherReturnFocus = this.appMenuToggle()?.nativeElement
      ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    this.appMenuOpen.set(false); this.windowsLauncherOpen.set(true);
  }

  protected closeWindowsLauncher(): void {
    this.windowsLauncherOpen.set(false);
    const target = this.windowsLauncherReturnFocus; this.windowsLauncherReturnFocus = null;
    queueMicrotask(() => { if (target?.isConnected) target.focus({ preventScroll: true }); });
  }

  protected closeFileContentDialog(): void {
    const request = this.fileContentDialog();
    this.fileContentDialog.set(null);
    if (request?.selection.repoId === this.git.activeRepositoryId()) {
      setTimeout(() => {
        if (!this.fileContentDialog() && request.selection.repoId === this.git.activeRepositoryId()
          && (request.historyScope === undefined || request.historyScope === this.git.activeRepositoryReadScope())
          && request.returnFocus?.isConnected) {
          request.returnFocus.focus({ preventScroll: true });
        }
      });
    }
  }

  protected async viewCommitFileChanges(): Promise<void> {
    if (!await this.inspectContextCommitFile()) return;
    this.openDiffViewer();
  }

  protected async viewCommitFileInsight(mode: 'history' | 'blame'): Promise<void> {
    if (!await this.inspectContextCommitFile()) return;
    this.openDiffViewer();
    if (mode === 'history') await this.showFileHistory();
    else await this.showFileBlame();
  }

  protected requestRestoreCommitFile(): void {
    const menu = this.commitFileContextMenu();
    if (!menu) return;
    const returnFocus = this.fileContextMenuReturnFocus;
    this.dismissFileActionMenu();
    this.openFileConfirmation({
      kind: 'restore-commit',
      path: menu.file.path,
      paths: menu.paths,
      oid: menu.oid,
      untracked: false,
    }, returnFocus);
  }

  protected isStashFileMenu(menu: CommitFileContextMenuState): boolean {
    return menu.source === 'commit' && !!this.git.inspectedStashReference()
      && this.git.commitDetails()?.oid === menu.oid && this.selectedStash()?.oid === menu.oid;
  }

  protected requestApplySelectedStashFile(event: MouseEvent): void {
    const file = this.selectedStashFile();
    const stash = this.selectedStash();
    const repositoryId = this.git.activeRepositoryId();
    if (!file || !stash || !repositoryId) return;
    this.openStashFileDialog(file, stash.oid, repositoryId,
      event.currentTarget instanceof HTMLElement ? event.currentTarget : null);
  }

  protected requestApplyStashFileFromMenu(): void {
    const menu = this.commitFileContextMenu();
    if (!menu || !menu.repositoryId || !this.isStashFileMenu(menu)) return;
    const returnFocus = this.fileContextMenuReturnFocus;
    this.dismissFileActionMenu();
    this.openStashFileDialog(menu.file, menu.oid, menu.repositoryId, returnFocus);
  }

  private openStashFileDialog(file: CommitFile, oid: string, repositoryId: string, returnFocus: HTMLElement | null): void {
    if (this.git.busy() || !this.git.requireRecoveryRepository(repositoryId)) return;
    const repository = this.git.repository();
    if (!repository || repository.id !== repositoryId) return;
    const stash = this.selectedStash();
    if (!stash || stash.oid !== oid || this.git.commitDetails()?.oid !== oid || !this.git.inspectedStashReference()) {
      this.git.error.set('The selected stash changed. Refresh and review the file again.');
      return;
    }
    this.git.error.set(null);
    this.stashDialog.set({ action: 'apply-file', repositoryId, repositoryPath: repository.path, stash, file, returnFocus,
      checkoutVisit: this.git.activeRepositoryReadScope() });
  }

  private async inspectContextCommitFile(): Promise<boolean> {
    const menu = this.commitFileContextMenu();
    if (!menu) return false;
    this.actionOverlays.close('commitFile');
    if (menu.source === 'comparison') await this.git.inspectComparisonFile(menu.file);
    else await this.git.inspectCommitFile(menu.file);
    return menu.source === 'comparison' ? !!this.git.comparisonFileDiff() : !!this.git.commitFileDiff();
  }

  private clearPanelFileSelection(): void {
    this.selectedPanelFiles.set([]);
    this.panelFileSelectionSource.set(null);
    this.panelFileSelectionAnchor.set(null);
  }

  protected async viewFileChanges(): Promise<void> {
    const menu = this.fileContextMenu();
    if (!menu) return;
    this.actionOverlays.close('file');
    await this.inspectWorkingTreeFile(menu.path, menu.staged);
  }

  protected async toggleFileStaging(): Promise<void> {
    const menu = this.fileContextMenu();
    if (!menu) return;
    this.actionOverlays.close('file');
    const scope = { repositoryPath: menu.renameRepositoryPath, renameSource: menu.renameSource };
    if (menu.staged) await this.git.unstagePath(menu.path, scope);
    else await this.git.stagePath(menu.path, scope);
  }

  protected requestDiscardFile(): void {
    const menu = this.fileContextMenu();
    if (!menu || menu.staged) return;
    const returnFocus = this.fileContextMenuReturnFocus;
    // Preparation can take time or refuse without opening a dialog.
    this.dismissFileActionMenu(true);
    if (menu.renameSource !== undefined) {
      if (menu.renameSource && menu.renameRepositoryPath === this.git.repository()?.path) {
        void this.requestBulkDiscard(false, returnFocus ?? undefined, [menu.renameSource, menu.path]);
      }
      return;
    }
    void this.requestSingleDiscard(menu.path, menu.untracked, returnFocus);
  }

  private async requestSingleDiscard(path: string, untracked: boolean, returnFocus: HTMLElement | null): Promise<void> {
    const repositoryId = this.git.activeRepositoryId();
    if (!repositoryId || this.git.busy()) return;
    const checkout = this.fileActionCheckout();
    const generation = ++this.fileActionGeneration;
    const preview = await this.git.previewDiscard([path]);
    if (!preview) return;
    if (checkout !== this.fileActionCheckout() || generation !== this.fileActionGeneration) {
      this.git.releaseDiscardPreview(repositoryId, preview.token);
      return;
    }
    if (preview.paths.length !== 1 || preview.paths[0] !== path || preview.blockedPaths.length
      || preview.skippedPaths.length || preview.untracked !== Number(untracked)) {
      this.git.releaseDiscardPreview(repositoryId, preview.token);
      this.git.error.set('The selected file changed or is not eligible for discard. Refresh and review the file again.');
      return;
    }
    this.openFileConfirmation({ kind: 'discard', path, untracked, preview, repositoryId }, returnFocus);
  }

  protected startDiscardSelection(): void {
    this.workingTreeOptionsOpen.set(false);
    if (this.git.busy() || !this.unstagedEntries().length) return;
    const checkout = this.fileActionCheckout();
    if (!this.unstagedFilesOpen()) this.toggleWorkingTreeSection('unstaged');
    this.discardSelectionMode.set(true);
    afterNextRender(() => {
      if (checkout === this.fileActionCheckout() && this.discardSelectionMode() && this.canRestoreFocusFrom(null)) {
        this.unstagedFilesList()?.nativeElement.focus();
      }
    }, { injector: this.injector });
  }

  protected toggleDiscardSelection(path: string): void {
    this.selectedDiscardPaths.update(paths => paths.includes(path)
      ? paths.filter(candidate => candidate !== path) : [...paths, path]);
  }

  protected cancelDiscardSelection(): void {
    const checkout = this.fileActionCheckout();
    this.discardSelectionMode.set(false);
    this.selectedDiscardPaths.set([]);
    afterNextRender(() => {
      if (checkout === this.fileActionCheckout() && !this.discardSelectionMode() && this.canRestoreFocusFrom(null)) {
        (this.unstagedFilesList() ?? this.workingTreeOptionsToggle())?.nativeElement.focus();
      }
    }, { injector: this.injector });
  }

  protected async requestBulkDiscard(selected = false, returnFocus?: HTMLElement, move?: [string, string]): Promise<void> {
    const repositoryId = this.git.activeRepositoryId();
    if (!repositoryId || this.git.busy()) return;
    const checkout = this.fileActionCheckout();
    const generation = ++this.fileActionGeneration;
    const selection = selected ? this.selectedDiscardPaths() : null;
    if (move && this.git.renameSourceForPath(move[1], false) !== move[0]) return;
    const destinations = selected ? new Set(this.selectedEligibleDiscardPaths()) : null;
    const paths = move ?? (destinations ? this.unstagedEntries().filter(entry => destinations.has(entry.path))
      .flatMap(entry => entry.worktreeStatus === 'R' && entry.previousPath ? [entry.previousPath, entry.path] : [entry.path]) : null);
    if (selected && !paths?.length) return;
    const preview = await this.git.previewDiscard(paths);
    if (checkout !== this.fileActionCheckout() || generation !== this.fileActionGeneration
      || (selection && selection !== this.selectedDiscardPaths())) {
      this.git.releaseDiscardPreview(repositoryId, preview?.token);
      return;
    }
    const selectionChanged = preview && paths && !this.discardPreviewMatchesSelection(
      paths, [...preview.paths, ...preview.blockedPaths, ...preview.skippedPaths],
    );
    if (!preview || selectionChanged || (move && (preview.blockedPaths.length || preview.skippedPaths.length))) {
      if (preview) {
        this.git.releaseDiscardPreview(repositoryId, preview.token);
        this.git.error.set('The discard preview no longer matches your selection. No files were discarded. Refresh and review your selection again.');
      }
      // Menus may unmount the opener, and buttons may lose focus while busy.
      // Restore focus on refusal only if the user hasn't moved it elsewhere.
      if (returnFocus) requestAnimationFrame(() => {
        if (checkout === this.fileActionCheckout() && generation === this.fileActionGeneration
          && document.activeElement === document.body && returnFocus.isConnected
          && !returnFocus.matches(':disabled') && !returnFocus.closest('[inert]')) {
          returnFocus.focus({ preventScroll: true });
        }
      });
      return;
    }
    this.openFileConfirmation({
      kind: 'discard-bulk', path: this.discardPreviewLabel(preview),
      untracked: false, preview, repositoryId,
    }, returnFocus ?? this.workingTreeOptionsToggle()?.nativeElement ?? null);
  }

  private discardPreviewMatchesSelection(paths: string[], reviewedPaths: string[]): boolean {
    const selected = new Set(paths);
    const accounted = new Set<string>();
    for (const path of reviewedPaths) {
      let matched = selected.has(path);
      if (matched) accounted.add(path);
      // A collapsed untracked-directory row ends with a slash; the native
      // preview expands it to individual files. Match whole ancestors only.
      for (let slash = path.indexOf('/'); slash !== -1; slash = path.indexOf('/', slash + 1)) {
        const ancestor = path.slice(0, slash + 1);
        if (selected.has(ancestor)) {
          matched = true;
          accounted.add(ancestor);
        }
      }
      if (!matched) return false;
    }
    return accounted.size === selected.size;
  }

  private discardPreviewLabel(preview: { paths: readonly string[]; blockedPaths: readonly string[] }): string {
    const eligible = preview.paths.length;
    const blocked = preview.blockedPaths.length;
    return blocked ? `${eligible} eligible · ${blocked} blocked`
      : `${eligible} unstaged ${eligible === 1 ? 'file' : 'files'}`;
  }

  protected async chooseEligibleFilesFromBlockedDiscard(action = this.pendingFileAction()): Promise<void> {
    const repositoryId = action?.repositoryId;
    if (!action || action.kind !== 'discard-bulk' || !action.preview?.blockedPaths.length || !repositoryId
      || this.fileConfirmationDetailsReady() !== action) return;
    if (!this.ownsFileActionReview(action)) {
      this.blockedDiscardChoiceError.set('The active repository changed. Close this review and inspect the other repository before continuing.');
      return;
    }
    if (this.git.busy() || this.blockedDiscardChoiceLoading()) return;

    const request = ++this.blockedDiscardChoiceRequest;
    this.blockedDiscardChoiceLoading.set(true);
    this.blockedDiscardChoiceError.set(null);
    try {
      const preview = await this.git.previewDiscard(null);
      if (request !== this.blockedDiscardChoiceRequest || this.pendingFileAction() !== action) {
        this.git.releaseDiscardPreview(repositoryId, preview?.token);
        return;
      }
      if (!this.ownsFileActionReview(action)) {
        this.git.releaseDiscardPreview(repositoryId, preview?.token);
        this.blockedDiscardChoiceError.set('The active repository changed while refreshing the file list. No files were discarded.');
        return;
      }
      if (!preview) {
        this.blockedDiscardChoiceError.set('A fresh file preview could not be prepared. No files were discarded; retry or cancel this review.');
        return;
      }

      const refreshedAction: FileActionReview = {
        ...action,
        path: 'Choose eligible files',
        preview,
      };
      this.pendingFileAction.set(refreshedAction);
      this.fileConfirmationDetailsReady.set(null);
      this.blockedDiscardChoicePaths.set(preview.paths);
      this.blockedDiscardChoiceSelectedPaths.set([]);
      afterNextRender(() => {
        if (this.pendingFileAction() === refreshedAction && this.blockedDiscardChoicePaths() === preview.paths) {
          const dialog = this.fileConfirmationDialog()?.nativeElement;
          (dialog?.querySelector<HTMLInputElement>('.blocked-discard-choice input[type="checkbox"]:not(:disabled)')
            ?? dialog?.querySelector<HTMLButtonElement>('[data-file-dialog-cancel]'))?.focus({ preventScroll: true });
        }
      }, { injector: this.injector });
    } finally {
      if (request === this.blockedDiscardChoiceRequest) this.blockedDiscardChoiceLoading.set(false);
    }
  }

  protected toggleBlockedDiscardChoicePath(path: string, action = this.pendingFileAction()): void {
    const candidates = this.blockedDiscardChoicePaths();
    if (!action || !this.ownsFileActionReview(action) || !candidates?.includes(path)
      || this.git.busy() || this.blockedDiscardChoiceLoading()) return;
    this.blockedDiscardChoiceError.set(null);
    this.blockedDiscardChoiceSelectedPaths.update(paths => paths.includes(path)
      ? paths.filter(candidate => candidate !== path) : [...paths, path]);
  }

  protected selectBlockedDiscardChoicePaths(all: boolean, action = this.pendingFileAction()): void {
    const candidates = this.blockedDiscardChoicePaths();
    if (!action || !this.ownsFileActionReview(action) || !candidates
      || this.git.busy() || this.blockedDiscardChoiceLoading()) return;
    if (this.blockedDiscardChoiceSelectedPaths().length === (all ? candidates.length : 0)) return;
    this.blockedDiscardChoiceError.set(null);
    this.blockedDiscardChoiceSelectedPaths.set(all ? [...candidates] : []);
  }

  protected selectShownBlockedDiscardChoicePaths(shown: readonly string[], action = this.pendingFileAction()): void {
    const candidates = this.blockedDiscardChoicePaths();
    if (!action || !this.ownsFileActionReview(action) || !candidates
      || this.git.busy() || this.blockedDiscardChoiceLoading()) return;
    const selected = this.blockedDiscardChoiceSelectedPaths();
    const requested = new Set([...selected, ...shown]);
    const eligible = candidates.filter(path => requested.has(path));
    if (eligible.length === selected.length) return;
    this.blockedDiscardChoiceError.set(null);
    this.blockedDiscardChoiceSelectedPaths.set(eligible);
  }

  protected returnToBlockedDiscardReview(action = this.pendingFileAction()): void {
    if (!action || !this.ownsFileActionReview(action) || this.git.busy() || this.blockedDiscardChoiceLoading()) return;
    this.blockedDiscardChoiceRequest++;
    this.blockedDiscardChoiceLoading.set(false);
    if (action?.kind === 'discard-bulk' && action.preview) {
      const restored: FileActionReview = {
        ...action,
        path: this.discardPreviewLabel(action.preview),
      };
      this.blockedDiscardBackFocus = restored;
      this.pendingFileAction.set(restored);
      this.fileConfirmationDetailsReady.set(null);
    }
    this.blockedDiscardChoicePaths.set(null);
    this.blockedDiscardChoiceSelectedPaths.set([]);
    this.blockedDiscardChoiceError.set(null);
  }

  protected async previewBlockedDiscardChoice(action = this.pendingFileAction()): Promise<void> {
    const repositoryId = action?.repositoryId;
    const candidates = this.blockedDiscardChoicePaths();
    const selected = this.blockedDiscardChoiceSelectedPaths();
    if (!action || action.kind !== 'discard-bulk' || !repositoryId || !candidates || !selected.length) return;
    const candidateSet = new Set(candidates);
    if (selected.some(path => !candidateSet.has(path))) return;
    const selectedSet = new Set(selected);
    if (!this.ownsFileActionReview(action)) {
      this.blockedDiscardChoiceError.set('The active repository changed. Close this review and inspect the other repository before continuing.');
      return;
    }
    if (this.git.busy() || this.blockedDiscardChoiceLoading()) return;

    const request = ++this.blockedDiscardChoiceRequest;
    this.blockedDiscardChoiceLoading.set(true);
    this.blockedDiscardChoiceError.set(null);
    try {
      const preview = await this.git.previewDiscard(selected);
      if (request !== this.blockedDiscardChoiceRequest || this.pendingFileAction() !== action) {
        this.git.releaseDiscardPreview(repositoryId, preview?.token);
        return;
      }
      if (!this.ownsFileActionReview(action)) {
        this.git.releaseDiscardPreview(repositoryId, preview?.token);
        this.blockedDiscardChoiceError.set('The active repository changed while preparing the selected-file preview. No files were discarded.');
        return;
      }
      if (!preview) {
        this.blockedDiscardChoiceError.set(
          `${this.git.error() || 'The selected files could not be previewed.'} No files were discarded; adjust the selection or retry.`,
        );
        return;
      }

      const unexpectedPaths = preview.paths.filter(path => !selectedSet.has(path));
      if (unexpectedPaths.length) {
        this.git.releaseDiscardPreview(repositoryId, preview.token);
        this.blockedDiscardChoiceError.set(
          `The fresh preview included files you did not select: ${unexpectedPaths.join(', ')}. No files were discarded.`,
        );
        return;
      }

      const accountedPaths = new Set([...preview.paths, ...preview.blockedPaths, ...preview.skippedPaths]);
      const missingPaths = selected.filter(path => !accountedPaths.has(path));
      if (missingPaths.length) {
        this.git.releaseDiscardPreview(repositoryId, preview.token);
        this.blockedDiscardChoiceError.set(
          `The fresh preview no longer includes: ${missingPaths.join(', ')}. No files were discarded; go back and choose again.`,
        );
        return;
      }

      const returnFocus = this.fileActionReturnFocus;
      this.dismissFileConfirmation(false);
      this.openFileConfirmation({
        ...action,
        path: this.discardPreviewLabel(preview),
        preview,
      }, returnFocus);
    } finally {
      if (request === this.blockedDiscardChoiceRequest) this.blockedDiscardChoiceLoading.set(false);
    }
  }

  protected async openSavedDiscards(): Promise<void> {
    const repositoryId = this.git.activeRepositoryId();
    if (!repositoryId || this.git.busy()) return;
    const returnFocus = this.workingTreeOptionsToggle()?.nativeElement ?? null;
    const recoveries = await this.git.loadDiscardRecoveries(repositoryId);
    if (!recoveries || !returnFocus?.isConnected || repositoryId !== this.git.activeRepositoryId()) return;
    this.showSavedDiscards(repositoryId, recoveries, returnFocus);
  }

  protected async openSavedDiscardsFromHistory(event: MouseEvent): Promise<void> {
    const opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    const owner = this.recoveryHistoryOwner();
    if (!opener || !owner || this.git.busy() || this.recoveryCaptureBusy()) return;
    if (!this.reviewRecoveryRepository(owner)) {
      this.focusRecoveryError(opener, owner);
      return;
    }
    this.savedDiscardsLoading.set(true);
    try {
      const recoveries = await this.git.loadDiscardRecoveries(owner.repositoryId);
      if (!opener.isConnected || this.recoveryHistoryOwner() !== owner) return;
      if (!this.reviewRecoveryRepository(owner) || !recoveries) {
        this.focusRecoveryError(opener, owner);
        return;
      }
      this.showSavedDiscards(owner.repositoryId, recoveries, opener);
    } finally {
      if (this.recoveryHistoryOwner() === owner) this.savedDiscardsLoading.set(false);
    }
  }

  private focusRecoveryError(opener: HTMLElement | null, owner = this.recoveryHistoryOwner()): void {
    if (!owner) return;
    afterNextRender(() => {
      if (this.recoveryHistoryOwner() === owner && (!opener || opener.isConnected)) {
        document.querySelector<HTMLElement>('.recovery-dialog .recovery-error')?.focus();
      }
    }, { injector: this.injector });
  }

  private showSavedDiscards(repositoryId: string, recoveries: DiscardRecovery[], returnFocus: HTMLElement | null): void {
    this.savedDiscardsReturnFocus = returnFocus;
    this.savedDiscardsRepositoryId.set(repositoryId);
    this.savedDiscards.set(recoveries);
    queueMicrotask(() => requestAnimationFrame(() => {
      if (this.savedDiscards() === recoveries && this.savedDiscardsRepositoryId() === repositoryId) {
        document.querySelector<HTMLButtonElement>('[data-saved-discards-close]')?.focus();
      }
    }));
  }

  protected markFileConfirmationDetailsReady(action: PendingFileAction): void {
    if (this.pendingFileAction() !== action) return;
    this.fileConfirmationDetailsReady.set(action);
    if (this.blockedDiscardBackFocus !== action) return;
    this.blockedDiscardBackFocus = null;
    afterNextRender(() => {
      if (this.pendingFileAction() !== action || this.blockedDiscardChoicePaths() !== null) return;
      const dialog = this.fileConfirmationDialog()?.nativeElement;
      const target = dialog?.querySelector<HTMLButtonElement>('[data-choose-root-files]:not(:disabled)')
        ?? dialog?.querySelector<HTMLButtonElement>('[data-file-dialog-cancel]');
      target?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  protected requestSavedDiscard(recovery: DiscardRecovery, remove = false): void {
    if (!remove && recovery.stateBlocked) return;
    const repositoryId = this.savedDiscardsRepositoryId();
    const returnFocus = this.savedDiscardsReturnFocus;
    this.savedDiscardsReturnFocus = null;
    this.savedDiscardsRepositoryId.set(null);
    this.savedDiscards.set(null);
    this.openFileConfirmation({
      kind: remove ? 'forget-discard' : 'recover-discard',
      path: savedDiscardReviewTitle(recovery), untracked: false, repositoryId: repositoryId ?? undefined, recovery,
    }, returnFocus);
  }

  protected requestDiscardEntry(entry: WorkingTreeEntry, event: MouseEvent): void {
    event.stopPropagation();
    if (entry.conflicted || this.isUntrackedDirectory(entry)) return;
    if (entry.worktreeStatus === 'R') {
      if (entry.previousPath) void this.requestBulkDiscard(false,
        event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined, [entry.previousPath, entry.path]);
      return;
    }
    void this.requestSingleDiscard(entry.path, entry.indexStatus === '?',
      event.currentTarget instanceof HTMLElement ? event.currentTarget : null);
  }

  protected async applyHunk(path: string, staged: boolean, hunkIndex: number): Promise<void> {
    const diff = this.selectableWorkingTreeDiff();
    if (!diff || diff.path !== path || diff.staged !== staged || diff.truncated || this.git.busy()) return;
    await this.applyDiffChange(() => this.git.applyWorkingTreeHunk(path, staged, hunkIndex, staged ? 'unstage' : 'stage', diff.patch));
  }

  private async applyDiffChange(change: () => Promise<boolean>): Promise<void> {
    const groups = this.selectedDiffLineGroups();
    const checkout = this.fileActionCheckout();
    const generation = this.fileActionGeneration;
    if (await change() && checkout === this.fileActionCheckout() && generation === this.fileActionGeneration
      && groups === this.selectedDiffLineGroups()) {
      this.selectedDiffLineGroups.set([]);
    }
  }

  protected diffLineSelectionKey(line: DiffLine): string {
    return `${line.hunkIndex}:${line.changeIndices.join(',')}`;
  }

  protected isDiffLineSelected(line: DiffLine): boolean {
    return this.selectedDiffLineGroupSet().has(this.diffLineSelectionKey(line));
  }

  protected toggleDiffLineSelection(line: DiffLine): void {
    if (line.hunkIndex === null || !line.changeIndices.length || !this.selectableWorkingTreeDiff()) return;
    const key = this.diffLineSelectionKey(line);
    this.selectedDiffLineGroups.update((groups) => {
      const sameHunk = groups.filter((group) => Number(group.split(':', 1)[0]) === line.hunkIndex);
      return sameHunk.includes(key) ? sameHunk.filter((group) => group !== key) : [...sameHunk, key];
    });
  }

  protected async applySelectedDiffLines(): Promise<void> {
    const diff = this.selectableWorkingTreeDiff();
    const selection = this.selectedDiffLines();
    if (!diff || !selection || diff.truncated || this.git.busy()) return;
    await this.applyDiffChange(() => this.git.applyWorkingTreeLines(
      diff.path,
      diff.staged,
      selection.hunkIndex,
      selection.lineIndices,
      diff.staged ? 'unstage' : 'stage',
      diff.patch,
    ));
  }

  protected async reloadWorkingTreeDiff(): Promise<void> {
    const diff = this.activeWorkingTreeDiff();
    if (!diff || this.git.busy()) return;
    this.selectedDiffLineGroups.set([]);
    await this.git.inspectWorkingTreeFile(diff.path, diff.staged);
  }

  protected requestDiscardSelectedDiffLines(): void {
    const diff = this.selectableWorkingTreeDiff();
    const selection = this.selectedDiffLines();
    if (!diff || diff.staged || diff.truncated || !selection || this.isUntrackedPath(diff.path)) return;
    this.openFileConfirmation({
      kind: 'discard-lines',
      path: diff.path,
      untracked: false,
      staged: false,
      hunkIndex: selection.hunkIndex,
      lineIndices: selection.lineIndices,
      expectedPatch: diff.patch,
    });
  }

  protected requestDiscardHunk(path: string, hunkIndex: number): void {
    const diff = this.selectableWorkingTreeDiff();
    if (!diff || diff.path !== path || diff.staged || diff.truncated || this.isUntrackedPath(path)) return;
    this.openFileConfirmation({
      kind: 'discard-hunk',
      path,
      untracked: false,
      staged: false,
      hunkIndex,
      expectedPatch: diff.patch,
    });
  }

  protected clearStashHunkQueue(): void {
    this.stashHunkQueue.set(null);
  }

  protected toggleStashHunk(path: string, hunkIndex: number): void {
    const diff = this.selectableWorkingTreeDiff();
    const side = this.stashHunkSide();
    if (side === null || !diff || diff.path !== path || this.git.busy()) return;
    const checkout = this.fileActionCheckout();
    const selections = this.reviewedStashHunks();
    const entry = selections.find(selection => selection.path === path && !!selection.staged === diff.staged);
    if (entry && entry.expectedPatch !== diff.patch) {
      this.git.error.set('This file changed after it was selected. Clear the hunk selection and review its new diff.');
      return;
    }
    const selected = entry?.hunkIndices.includes(hunkIndex);
    const files = new Set(selections.map(selection => selection.path));
    if (!selected && (this.queuedStashHunkCount() >= 128 || (!files.has(path) && files.size >= 32))) {
      this.git.error.set('Select up to 128 hunks from 32 files in one stash.');
      return;
    }
    if (!entry) {
      const encoder = new TextEncoder();
      const bytes = selections.reduce((total, item) => total + encoder.encode(item.expectedPatch).length,
        encoder.encode(diff.patch).length);
      if (bytes > 16 * 1024 * 1024) {
        this.git.error.set('The selected diffs are too large for one stash. Clear the selection and choose fewer files.');
        return;
      }
    }
    const hunkIndices = selected ? entry!.hunkIndices.filter(index => index !== hunkIndex)
      : [...(entry?.hunkIndices ?? []), hunkIndex].sort((a, b) => a - b);
    const next = entry
      ? selections.flatMap(item => item !== entry ? [item] : hunkIndices.length ? [{ ...item, hunkIndices }] : [])
      : [...selections, { path, expectedPatch: diff.patch, hunkIndices, ...(side === undefined ? {} : { staged: side }) }];
    this.stashHunkQueue.set({ checkout, selections: next });
  }

  protected requestStashHunkBatch(): void {
    const selections = this.reviewedStashHunks();
    const repository = this.git.repository();
    if (!selections.length || !repository?.headOid || this.git.busy() || !this.diffViewerOpen()) return;
    this.openFileConfirmation({
      kind: 'stash-hunk',
      path: selections[0].path,
      untracked: false,
      stashSelections: selections,
      stashCheckout: { headOid: repository.headOid, branch: repository.status.branch },
    });
  }

  protected requestStashHunk(path: string, hunkIndex: number): void {
    const diff = this.selectableWorkingTreeDiff();
    const repository = this.git.repository();
    const side = this.stashHunkSide();
    if (side === null || !diff || diff.path !== path || !repository?.headOid || this.git.busy()) return;
    this.openFileConfirmation({
      kind: 'stash-hunk',
      path,
      untracked: false,
      ...(side === undefined ? { hunkIndex, expectedPatch: diff.patch }
        : { stashSelections: [{ path, expectedPatch: diff.patch, hunkIndices: [hunkIndex], staged: side }] }),
      stashCheckout: { headOid: repository.headOid, branch: repository.status.branch },
    });
  }

  protected async requestIgnoreFile(patternKind: 'file' | 'extension' | 'directory'): Promise<void> {
    const menu = this.fileContextMenu();
    if (!menu || menu.staged || menu.renameSource !== undefined) return;
    const returnFocus = this.fileContextMenuReturnFocus;
    this.dismissFileActionMenu();
    if (menu.untracked && patternKind === 'file') {
      await this.git.ignorePath(menu.path, patternKind, false);
      return;
    }
    this.openFileConfirmation({
      kind: 'ignore',
      path: menu.path,
      untracked: menu.untracked,
      patternKind,
    }, returnFocus);
  }

  protected ownsFileActionReview(action: FileActionReview): boolean {
    return action === this.pendingFileAction() && action.repositoryId === this.git.activeRepositoryId()
      && action.checkout === this.fileActionCheckout();
  }

  private restoreDiscardFocus(checkout: string, generation: number, opener: HTMLElement | null): void {
    afterNextRender(() => {
      if (checkout !== this.fileActionCheckout() || generation !== this.fileActionGeneration
        || document.activeElement !== document.body) return;
      const usable = (element: HTMLElement | null | undefined): element is HTMLElement =>
        !!element?.isConnected && !element.matches(':disabled') && !element.closest('[inert]');
      const heading = this.unstagedSectionHeading()?.nativeElement;
      const target = usable(opener) ? opener : usable(heading) ? heading : null;
      target?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  protected async confirmFileAction(action = this.pendingFileAction()): Promise<void> {
    if (!action || action !== this.pendingFileAction() || this.git.busy()) return;
    const returnFocus = this.fileActionReturnFocus;
    if (!action.repositoryId || !this.git.requireRecoveryRepository(action.repositoryId)) {
      this.dismissFileConfirmation(false);
      if (this.recoveryHistoryOpen()) this.focusRecoveryError(returnFocus);
      return;
    }
    if (!this.ownsFileActionReview(action)) {
      this.dismissFileConfirmation(false);
      this.git.error.set('The checkout, branch or HEAD changed. Open a fresh file review before continuing.');
      if (this.recoveryHistoryOpen()) this.focusRecoveryError(returnFocus);
      return;
    }
    this.closeFileConfirmation(false);
    const generation = this.fileActionGeneration;
    if (action.kind === 'discard-bulk' && action.preview) {
      const selection = this.selectedDiscardPaths();
      const succeeded = await this.git.discardPrepared(action.preview, action.repositoryId);
      if (succeeded && action.checkout === this.fileActionCheckout() && selection === this.selectedDiscardPaths()) {
        this.selectedDiscardPaths.set([]);
        this.discardSelectionMode.set(false);
      }
      this.restoreDiscardFocus(action.checkout, generation, returnFocus);
    } else if ((action.kind === 'recover-discard' || action.kind === 'forget-discard') && action.recovery) {
      if (action.kind === 'forget-discard') {
        await this.git.forgetSavedDiscard(action.recovery.id, action.recovery.contentSha256);
      } else {
        await this.git.applySavedDiscard(action.recovery.id, action.recovery.restored, action.recovery.contentSha256);
      }
      if (this.git.error() && this.recoveryHistoryOpen()) {
        this.focusRecoveryError(returnFocus);
      } else {
        afterNextRender(() => {
          if (returnFocus?.isConnected && !returnFocus.closest('[inert]') && !this.pendingFileAction() && !this.savedDiscards()) {
            returnFocus.focus({ preventScroll: true });
          }
        }, { injector: this.injector });
      }
    } else if (action.kind === 'discard' && action.preview) {
      await this.git.discardPrepared(action.preview, action.repositoryId,
        action.untracked ? 'Discard Untracked File' : 'Discard Changes');
      this.restoreDiscardFocus(action.checkout, generation, returnFocus);
    } else if (action.kind === 'stash-hunk' && action.stashSelections?.length && action.stashCheckout) {
      const { headOid, branch } = action.stashCheckout;
      const selection = action.stashSelections;
      await this.applyDiffChange(async () => {
        const { saved, retireReview } = await this.git.stashHunks(selection, headOid, branch);
        if ((saved || retireReview) && action.checkout === this.fileActionCheckout()
          && this.reviewedStashHunks().some(queued => selection.some(chosen => chosen.path === queued.path))) {
          this.clearStashHunkQueue();
        }
        return saved;
      });
      this.restoreDiscardFocus(action.checkout, generation, returnFocus);
    } else if (action.kind === 'stash-hunk' && action.hunkIndex !== undefined && action.expectedPatch && action.stashCheckout) {
      const { headOid, branch } = action.stashCheckout;
      await this.applyDiffChange(() => this.git.stashHunk(action.path, action.hunkIndex!, action.expectedPatch!, headOid, branch));
      this.restoreDiscardFocus(action.checkout, generation, returnFocus);
    } else if (action.kind === 'discard-hunk' && action.hunkIndex !== undefined) {
      await this.applyDiffChange(() => this.git.applyWorkingTreeHunk(action.path, false, action.hunkIndex!, 'discard', action.expectedPatch));
    } else if (action.kind === 'discard-lines' && action.hunkIndex !== undefined && action.lineIndices?.length) {
      await this.applyDiffChange(() => this.git.applyWorkingTreeLines(action.path, false, action.hunkIndex!, action.lineIndices!, 'discard', action.expectedPatch));
    } else if (action.kind === 'restore-commit' && action.oid) {
      const view = this.fileActionView();
      const succeeded = await this.git.restoreFilesFromCommit(action.oid, action.paths?.length ? action.paths : [action.path]);
      if (succeeded && view === this.fileActionView()) this.selectWip();
    } else if (action.patternKind) {
      await this.git.ignorePath(action.path, action.patternKind, !action.untracked);
    }
  }

  protected isUntrackedPath(path: string): boolean {
    return this.untrackedPaths().has(path);
  }

  protected fileHasExtension(path: string): boolean {
    const name = this.fileName(path);
    return name.lastIndexOf('.') > 0 && name.lastIndexOf('.') < name.length - 1;
  }

  protected fileHasParentDirectory(path: string): boolean {
    return this.fileDirectory(path) !== '';
  }

  private async copyDiffPath(path: string): Promise<void> {
    if (!this.diffViewerOpen() || this.activeDiff()?.path !== path) return;
    const generation = ++this.diffPathCopyGeneration;
    const view = this.fileActionView();
    this.diffPathCopyFeedback.set(null);
    const copied = await this.copyText(path);
    if (generation !== this.diffPathCopyGeneration || this.fileActionView() !== view) return;
    if (copied) this.diffPathCopyFeedback.set(view);
    else this.git.error.set('Could not copy the diff path. Clipboard access is unavailable.');
  }

  private async copyDiffPatch(): Promise<void> {
    const diff = this.activeDiff();
    if (!this.diffViewerOpen() || this.diffInsightMode() !== 'diff' || !diff?.patch) return;
    const generation = ++this.diffPatchCopyGeneration;
    const view = this.fileActionView();
    this.diffPatchCopyFeedback.set(null);
    const copied = await this.copyText(diff.patch);
    if (generation !== this.diffPatchCopyGeneration || this.fileActionView() !== view) return;
    if (copied) this.diffPatchCopyFeedback.set(view);
    else this.git.error.set('Could not copy the patch. Clipboard access is unavailable.');
  }

  protected async copyContextValue(value: string): Promise<void> {
    const generation = this.contextMenuGeneration;
    const copied = await this.copyText(value);
    if (this.contextMenuGeneration !== generation || !this.contextMenu()) return;
    this.dismissGraphActionMenu(true);
    if (!copied) this.git.error.set('Could not copy the graph item. Clipboard access is unavailable.');
  }

  protected async copyContextReference(): Promise<void> {
    const menu = this.contextMenu();
    if (!menu || (menu.kind !== 'branch' && menu.kind !== 'remote' && menu.kind !== 'tag')) return;
    const namespace = menu.kind === 'branch' ? 'heads' : menu.kind === 'remote' ? 'remotes' : 'tags';
    const generation = this.contextMenuGeneration;
    const copied = await this.copyText(`refs/${namespace}/${menu.label}`);
    if (this.contextMenuGeneration !== generation || !this.contextMenu()) return;
    this.dismissGraphActionMenu(true);
    if (!copied) this.git.error.set('Could not copy the Git ref. Clipboard access is unavailable.');
    else if (!this.git.busy()) this.git.activity.set('Copied full Git ref');
  }

  protected async checkoutContextTarget(): Promise<void> {
    const menu = this.contextMenu();
    if (!menu || (menu.kind !== 'tag' && this.git.busy())) return;
    const element = this.actionMenuElement()?.nativeElement ?? null;
    const target = this.contextMenuReturnFocus;
    const repositoryId = this.git.activeRepositoryId();
    this.dismissGraphActionMenu();
    const generation = this.contextMenuGeneration;
    if (menu.kind === 'branch') await this.checkoutBranch(menu.label, target);
    else if (menu.kind === 'commit') {
      const repo = this.git.repository();
      if (!repo || repo.bare || menu.oids.length !== 1 || menu.repositoryId !== repo.id || menu.repositoryPath !== repo.path) return;
      this.openHistoryConfirmation({
        kind: 'checkout-commit', oid: menu.oid, oids: [menu.oid], label: menu.label,
        checkout: { scope: this.git.activeRepositoryReadScope(), path: repo.path, headOid: repo.headOid, branch: repo.status.branch },
      }, target);
      return;
    }
    else if (menu.kind === 'remote') await this.git.checkoutRemote(menu.label);
    else this.selectCommit(menu.oid);
    queueMicrotask(() => requestAnimationFrame(() => {
      if (this.git.activeRepositoryId() === repositoryId && generation === this.contextMenuGeneration
        && this.canRestoreFocusFrom(element) && target?.isConnected && !target.matches(':disabled')) {
        target.focus({ preventScroll: true });
      }
    }));
  }

  private ownsContextBranchCreator(request: ContextBranchCreation | null): request is ContextBranchCreation {
    const menu = this.contextMenu();
    return !!request && this.contextBranchCreator() === request && this.ownsRepositoryScope(request)
      && this.contextMenuGeneration === request.menuGeneration && menu?.kind === request.menuKind
      && menu.oid === request.oid && menu.repositoryId === request.repositoryId && menu.repositoryPath === request.repositoryPath;
  }

  protected changeContextBranchName(value: string, request: ContextBranchCreation): void {
    if (!this.ownsContextBranchCreator(request) || this.git.busy()) return;
    this.contextBranchName.set(value);
    this.contextBranchError.set(null);
  }

  protected async createContextBranch(request = this.contextBranchCreator()): Promise<void> {
    const name = this.contextBranchName().trim();
    if (!this.ownsContextBranchCreator(request) || !name || this.git.busy()) return;
    this.contextBranchError.set(null);
    const result = await this.git.createBranchAt(name, request.oid, request.repositoryId);
    if (!this.ownsContextBranchCreator(request) || !result) return;
    if (result.status === 'success') {
      this.contextBranchName.set('');
      this.dismissGraphActionMenu(true);
      return;
    }
    this.contextBranchError.set(result.error ?? 'Branch creation was interrupted. Try again.');
    queueMicrotask(() => requestAnimationFrame(() => {
      const active = this.contextMenu();
      const element = this.actionMenuElement()?.nativeElement;
      if (!this.ownsContextBranchCreator(request) || !active || !element) return;
      this.graphActionMenuPosition.set(this.fittedMenuPosition(element, this.graphActionMenuPosition()));
      if (this.canRestoreFocusFrom(element)) {
        element.querySelector<HTMLInputElement>('#context-branch-name')?.focus({ preventScroll: true });
        element.querySelector<HTMLElement>('#context-branch-error')?.scrollIntoView({ block: 'nearest' });
      }
    }));
  }

  protected openContextBranchCreator(event: Event, menu = this.contextMenu()): void {
    event.preventDefault();
    event.stopPropagation();
    const owner = this.captureRepositoryEditorOwner();
    if (!menu || this.contextMenu() !== menu || !owner || menu.repositoryId !== owner.repositoryId
      || menu.repositoryPath !== owner.repositoryPath) return;
    const request: ContextBranchCreation = { ...owner, menuGeneration: this.contextMenuGeneration,
      revision: ++this.contextBranchCreatorRevision, menuKind: menu.kind, oid: menu.oid };
    this.actionMenuElement()?.nativeElement.classList.remove('positioned');
    this.contextBranchName.set('');
    this.contextBranchError.set(null);
    this.contextBranchCreator.set(request);
    this.settleGraphActionMenuPosition(this.graphActionMenuPosition(), false);
    queueMicrotask(() => requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!this.ownsContextBranchCreator(request)) return;
      this.actionMenuElement()?.nativeElement.querySelector<HTMLInputElement>('#context-branch-name')?.focus();
    })));
  }

  protected handleContextBranchCreatorKeydown(event: KeyboardEvent, request = this.contextBranchCreator()): void {
    if (!this.ownsContextBranchCreator(request)) return;
    event.stopPropagation();
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey || event.altKey
      || event.shiftKey || event.repeat || event.isComposing)) {
      event.preventDefault();
      return;
    }
    if (event.key === 'Escape') {
      this.closeContextBranchCreator(event, request);
      return;
    }
    if (event.key !== 'Tab') return;
    const form = event.currentTarget;
    if (!(form instanceof HTMLFormElement)) return;
    const controls = [...form.querySelectorAll<HTMLElement>('input:not(:disabled),button:not(:disabled)')];
    if (!controls.length) return;
    const index = controls.indexOf(document.activeElement as HTMLElement);
    event.preventDefault();
    controls[event.shiftKey ? (index <= 0 ? controls.length - 1 : index - 1) : (index + 1) % controls.length].focus();
  }

  protected closeContextBranchCreator(event?: Event, request = this.contextBranchCreator()): void {
    event?.preventDefault();
    event?.stopPropagation();
    if (!this.ownsContextBranchCreator(request)) return;
    this.actionMenuElement()?.nativeElement.classList.remove('positioned');
    this.contextBranchName.set('');
    this.contextBranchCreator.set(null);
    this.contextBranchError.set(null);
    this.settleGraphActionMenuPosition(this.graphActionMenuPosition(), false);
    queueMicrotask(() => requestAnimationFrame(() => requestAnimationFrame(() => {
      if (this.contextBranchCreator() || this.contextBranchCreatorRevision !== request.revision
        || this.contextMenuGeneration !== request.menuGeneration || !this.ownsRepositoryScope(request)) return;
      this.actionMenuElement()?.nativeElement.querySelector<HTMLElement>('[data-create-context-branch]')?.focus();
    })));
  }

  protected openContextTagCreator(): void {
    const menu = this.contextMenu();
    if (!menu) return;
    this.actionOverlays.close('context');
    this.showTagCreator(menu.oid, menu.label);
  }

  protected prepareContextCommitFixup(): void {
    const menu = this.contextMenu();
    const repository = this.git.repository();
    if (!menu || menu.kind !== 'commit' || menu.oids.length !== 1 || !repository
      || menu.repositoryId !== repository.id || menu.repositoryPath !== repository.path
      || !repository.headOid || this.git.busy() || this.repositoryOperation().historyOperation) return;
    this.commitFixup.set({
      repositoryId: repository.id,
      repositoryPath: repository.path,
      target: { oid: menu.oid, expectedHeadOid: repository.headOid, expectedBranch: repository.status.branch },
      subject: menu.label,
    });
    this.amendPrevious.set(false);
    this.pushAfterCommit.set(false);
    this.actionOverlays.close('context');
    this.selectWip();
  }

  protected cancelCommitFixup(): void {
    this.commitFixup.set(null);
  }

  protected requestReferenceAction(action: ReferenceActionRequest['action'], menu = this.contextMenu()): void {
    const owner = this.captureRepositoryEditorOwner();
    const checkoutVisit = this.git.activeRepositoryReadScope();
    if (!menu || this.contextMenu() !== menu || !owner || menu.repositoryId !== owner.repositoryId
      || menu.repositoryPath !== owner.repositoryPath || menu.repositoryVisit !== checkoutVisit || this.git.busy()) return;
    const remoteAction = action === 'delete-remote-branch' || action === 'rename-remote-branch';
    if (remoteAction ? menu.kind !== 'remote' : menu.kind !== 'tag') return;
    const remote = menu.kind === 'remote' ? this.remoteLocationName(menu.label) : undefined;
    const name = menu.kind === 'remote' ? this.remoteBranchLabel(menu.label) : menu.label;
    const returnFocus = this.contextMenuReturnFocus;
    this.actionOverlays.close('context');
    this.git.dismissError();
    this.referenceAction.set({ action, ...owner, checkoutVisit, name, oid: menu.oid, remote, returnFocus });
  }

  protected async verifyContextTag(): Promise<void> {
    const menu = this.contextMenu();
    if (!menu || menu.kind !== 'tag') return;
    this.actionOverlays.close('context');
    await this.git.manageReference('verify-tag', menu.label);
  }

  protected async renameContextBranch(menu = this.contextMenu()): Promise<void> {
    const name = this.contextRenameName().trim();
    if (!menu || !this.ownsLocalBranchMenu(menu) || !name || name === menu.label || this.git.busy()) return;
    const checkoutVisit = this.git.activeRepositoryReadScope();
    const wasPinned = this.pinnedBranch() === menu.label;
    this.actionOverlays.close('context');
    const renamed = await this.git.renameBranch(menu.label, name);
    if (renamed && checkoutVisit === this.git.activeRepositoryReadScope()) this.followRenamedBranch(menu.label, name, wasPinned);
  }

  private ownsLocalBranchMenu(menu: ContextMenuState): boolean {
    const owner = this.git.repository();
    return this.contextMenu() === menu && menu.kind === 'branch'
      && !!owner && menu.repositoryId === owner.id && menu.repositoryPath === owner.path
      && menu.repositoryVisit === this.git.activeRepositoryReadScope();
  }

  protected setContextBranchRenameName(value: string, menu: ContextMenuState): void {
    // Busy blocks submission, not drafting in the still-owned input.
    if (this.ownsLocalBranchMenu(menu)) this.contextRenameName.set(value);
  }

  /** Keeps per-repository branch preferences attached to a branch after it is renamed. */
  private followRenamedBranch(previous: string, name: string, wasPinned: boolean): void {
    if (wasPinned && this.pinnedBranch() === previous) {
      this.pinnedBranch.set(name);
      this.storePinnedBranch();
    }
    const oldRef = graphFilterRef(previous);
    this.remapReferenceFilters(ref => ref === oldRef ? graphFilterRef(name) : ref);
  }

  protected handleReferenceRenamed(renamed: ReferenceRenamed): void {
    if (this.ownsReferenceAction(renamed.request) && renamed.kind === 'remote-branch' && renamed.remote) {
      const previous = graphFilterRef(`${renamed.remote}/${renamed.name}`, true);
      this.remapReferenceFilters(ref => ref === previous
        ? graphFilterRef(`${renamed.remote}/${renamed.newName}`, true) : ref);
    }
  }

  private requestPaletteBranchRename(branch: string): void {
    const owner = this.captureRepositoryEditorOwner();
    if (!owner || this.git.busy() || !this.git.repository()?.branches.some((candidate) => !candidate.remote && candidate.name === branch)) return;
    const request: PendingBranchRename = { ...owner, branch, checkoutVisit: this.git.activeRepositoryReadScope(),
      returnFocus: document.activeElement instanceof HTMLElement ? document.activeElement : null };
    this.contextRenameName.set(branch);
    this.pendingBranchRename.set(request);
    afterNextRender(() => {
      if (this.pendingBranchRename() !== request || !this.ownsCheckoutVisitReview(request)) return;
      this.branchRenameInput()?.nativeElement.focus();
      this.branchRenameInput()?.nativeElement.select();
    }, { injector: this.injector });
  }

  protected closeBranchRename(restoreFocus = true, request = this.pendingBranchRename()): void {
    if (!request || this.pendingBranchRename() !== request) return;
    this.pendingBranchRename.set(null);
    if (restoreFocus) queueMicrotask(() => {
      const opener = request.returnFocus;
      if (!this.pendingBranchRename() && this.ownsCheckoutVisitReview(request) && opener?.isConnected && !opener.closest('[inert]')) opener.focus();
    });
  }

  protected handleBranchRenameKey(event: KeyboardEvent, request: PendingBranchRename): void {
    if (this.pendingBranchRename() !== request || !this.ownsCheckoutVisitReview(request)) return;
    event.stopPropagation();
    // Stopping propagation does not cancel WebKit's implicit form submission.
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey || event.altKey
      || event.shiftKey || event.repeat || event.isComposing)) {
      event.preventDefault();
      return;
    }
    if (event.key === 'Escape') { event.preventDefault(); this.closeBranchRename(true, request); }
    else this.cycleDialogFocus(event.currentTarget as HTMLElement, event);
  }

  protected async confirmPaletteBranchRename(request = this.pendingBranchRename()): Promise<void> {
    if (!request || this.pendingBranchRename() !== request) return;
    if (!this.ownsCheckoutVisitReview(request)) { this.closeBranchRename(false, request); return; }
    const name = this.contextRenameName().trim();
    if (!name || name === request.branch || this.git.busy()) return;
    const wasPinned = this.pinnedBranch() === request.branch;
    this.closeBranchRename(false, request);
    const renamed = await this.git.renameBranch(request.branch, name);
    if (renamed && this.ownsCheckoutVisitReview(request)) this.followRenamedBranch(request.branch, name, wasPinned);
  }

  protected setPaletteBranchRenameName(value: string, request: PendingBranchRename): void {
    if (this.pendingBranchRename() === request && this.ownsCheckoutVisitReview(request)) {
      this.contextRenameName.set(value);
    }
  }

  private requestPaletteBranchDelete(branch: string, returnFocus: HTMLElement | null = null): void {
    const candidate = this.git.repository()?.branches.find(
      (item) => !item.remote && item.name === branch,
    );
    if (!candidate?.oid || candidate.current) return;
    this.forceBranchDelete.set(false);
    this.openBranchConfirmation({ kind: 'delete', branch, expectedOid: candidate.oid }, returnFocus);
  }

  protected contextBranchUpstream(name: string): string | null {
    return this.git.repository()?.branches.find((branch) => !branch.remote && branch.name === name)?.upstream ?? null;
  }

  protected requestBranchUpstream(): void {
    const menu = this.contextMenu();
    const repository = this.git.repository();
    if (!repository || !menu || menu.kind !== 'branch') return;
    const branch = this.git.repository()?.branches.find((candidate) => !candidate.remote && candidate.name === menu.label);
    const options = this.remoteUpstreamBranches();
    if (!branch || !options.length) return;
    const sameName = options.find((candidate) => candidate.name.endsWith(`/${branch.name}`));
    this.branchUpstreamChoice.set(branch.upstream ?? sameName?.name ?? options[0].name);
    this.pendingBranchUpstream.set({ branch: branch.name, current: branch.upstream,
      repositoryId: repository.id, repositoryPath: repository.path,
      returnFocus: this.captureSecondaryConfirmationOpener(this.contextMenuReturnFocus) });
    this.actionOverlays.close('context');
  }

  protected async confirmBranchUpstream(upstream: string | null = this.branchUpstreamChoice()): Promise<void> {
    const pending = this.pendingBranchUpstream();
    if (!pending || !this.ownsRepositoryScope(pending) || this.git.busy() || (upstream !== null && !this.remoteUpstreamBranches().some((branch) => branch.name === upstream))) return;
    this.pendingBranchUpstream.set(null);
    await this.git.setBranchUpstream(pending.branch, upstream);
  }

  protected async unsetContextBranchUpstream(): Promise<void> {
    const menu = this.contextMenu();
    if (!menu || menu.kind !== 'branch' || !this.contextBranchUpstream(menu.label) || this.git.busy()) return;
    this.actionOverlays.close('context');
    await this.git.setBranchUpstream(menu.label, null);
  }

  // The selected row is the receiver here, unlike merge into the checkout.
  protected async advanceContextBranch(menu: ContextMenuState): Promise<void> {
    const pair = menu.integration;
    if (!pair || !this.ownsLocalBranchMenu(menu) || this.git.busy()) return;
    const available = this.contextBranchAvailable() && this.contextIntegrationMatches(pair);
    this.dismissGraphActionMenu(true);
    const { source, sourceOid, target, targetOid } = pair.review;
    if (!available || sourceOid === targetOid) return;
    await this.git.advanceBranch({
      branch: source, expectedBranchOid: sourceOid, currentBranch: target, expectedHeadOid: targetOid,
    });
  }

  protected async integrateContextBranch(
    strategy: 'merge' | 'ff-only' | 'squash',
    integration: ContextBranchIntegration,
  ): Promise<void> {
    if (this.contextMenu()?.integration !== integration || this.git.busy()) return;
    this.actionOverlays.close('context');
    await this.applyContextIntegration(strategy, integration);
  }

  private contextIntegrationMatches(integration: ContextBranchIntegration): boolean {
    const repository = this.git.repository();
    const review = integration.review;
    return integration.scope === this.git.activeRepositoryReadScope()
      && repository?.status.branch === review.target
      && repository.headOid === review.targetOid
      && this.reviewedBranchPairMatches(review);
  }

  private async applyContextIntegration(
    strategy: 'merge' | 'ff-only' | 'squash' | 'rebase', integration: ContextBranchIntegration,
  ): Promise<void> {
    if (!this.contextIntegrationMatches(integration)) {
      this.git.error.set('The repository, receiving checkout, or source branch changed. Open the branch menu again.');
      return;
    }
    const review = integration.review;
    await this.git.integrateBranch(review.source, strategy, {
      receivingBranch: review.target, receivingOid: review.targetOid,
      sourceBranch: review.source, sourceOid: review.sourceOid,
    });
  }

  protected requestContextRebase(integration: ContextBranchIntegration): void {
    if (this.contextMenu()?.integration !== integration || this.git.busy()) return;
    const returnFocus = this.contextMenuReturnFocus;
    this.dismissGraphActionMenu();
    if (!this.contextIntegrationMatches(integration)) {
      this.git.error.set('The repository, receiving checkout, or source branch changed. Open the branch menu again.');
      return;
    }
    this.openBranchConfirmation({ kind: 'rebase', branch: integration.review.source, integration }, returnFocus);
  }

  protected requestContextBranchDelete(expected: ContextMenuState): void {
    const menu = this.contextMenu();
    const repository = this.git.repository();
    if (!menu || menu !== expected || menu.kind !== 'branch' || !repository || this.git.busy()
      || menu.repositoryId !== repository.id || menu.repositoryPath !== repository.path
      || menu.label === repository.status.branch) return;
    const returnFocus = this.contextMenuReturnFocus;
    this.dismissGraphActionMenu();
    this.forceBranchDelete.set(false);
    if (!this.contextBranchDeleteMatches(menu.label, menu.oid)) return;
    this.openBranchConfirmation({ kind: 'delete', branch: menu.label, expectedOid: menu.oid }, returnFocus);
  }

  private contextBranchDeleteMatches(branch: string, expectedOid: string): boolean {
    const repository = this.git.repository();
    if (repository && branch !== repository.status.branch
      && repository.branches.some(candidate => !candidate.remote && candidate.name === branch && candidate.oid === expectedOid)) return true;
    this.git.error.set('The selected branch moved, was checked out, or no longer exists. Open the branch menu again.');
    return false;
  }

  protected requestStoredReferenceDelete(expected: ContextMenuState): void {
    const menu = this.contextMenu();
    const repository = this.git.repository();
    const repositoryVisit = this.git.activeRepositoryReadScope();
    if (!menu || menu !== expected || (menu.kind !== 'checkpoint' && menu.kind !== 'original') || !repository
      || this.git.busy() || this.git.historyLoading() || this.git.checkpointVisibilityUpdating()) return;
    if (menu.repositoryId !== repository.id || menu.repositoryPath !== repository.path
      || menu.repositoryVisit !== repositoryVisit) {
      this.dismissGraphActionMenu();
      this.git.error.set('The active repository changed. Open the reference again before deleting it.');
      return;
    }
    const action: PendingStoredReferenceDelete = {
      kind: menu.kind, repoId: repository.id, repositoryPath: repository.path, repositoryVisit,
      reference: menu.label, oid: menu.oid, returnFocus: this.contextMenuReturnFocus,
    };
    this.dismissGraphActionMenu();
    this.pendingStoredReferenceDelete.set(action);
    queueMicrotask(() => requestAnimationFrame(() => {
      if (this.pendingStoredReferenceDelete() !== action || !this.ownsStoredReferenceDelete(action)) return;
      this.storedReferenceConfirmationDialog()?.nativeElement
        .querySelector<HTMLElement>('[data-checkpoint-dialog-cancel]')
        ?.focus();
    }));
  }

  protected dismissStoredReferenceConfirmation(restoreFocus = true, expected = this.pendingStoredReferenceDelete()): void {
    if (!expected || this.pendingStoredReferenceDelete() !== expected) return;
    this.pendingStoredReferenceDelete.set(null);
    if (restoreFocus) this.restoreStoredReferenceActionFocus(expected);
  }

  protected handleStoredReferenceConfirmationKeydown(event: KeyboardEvent, expected: PendingStoredReferenceDelete): void {
    const active = this.pendingStoredReferenceDelete();
    if (!active) return;
    event.stopPropagation();
    if (active !== expected) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.dismissStoredReferenceConfirmation(true, expected);
      return;
    }
    this.cycleDialogFocus(this.storedReferenceConfirmationDialog()?.nativeElement, event);
  }

  protected async confirmStoredReferenceDelete(action: PendingStoredReferenceDelete): Promise<void> {
    if (this.pendingStoredReferenceDelete() !== action || this.git.busy()
      || this.git.historyLoading() || this.git.checkpointVisibilityUpdating()) return;
    this.dismissStoredReferenceConfirmation(false, action);
    if (!this.ownsStoredReferenceDelete(action)) {
      this.git.error.set('The active repository changed. Open the reference again before deleting it.');
      return;
    }
    if (action.kind === 'original') await this.git.deleteOriginalReference(action.repoId, action.reference, action.oid);
    else await this.git.deleteCheckpointReference(action.reference, action.oid);
    if (this.ownsStoredReferenceDelete(action)) this.reconcileCheckpointSelection(action.repoId);
    this.restoreStoredReferenceActionFocus(action);
  }

  private ownsStoredReferenceDelete(action: PendingStoredReferenceDelete): boolean {
    const repository = this.git.repository();
    return repository?.id === action.repoId && repository.path === action.repositoryPath
      && this.git.activeRepositoryReadScope() === action.repositoryVisit;
  }

  private restoreStoredReferenceActionFocus(action: PendingStoredReferenceDelete): void {
    queueMicrotask(() => {
      if (this.pendingStoredReferenceDelete() || !this.ownsStoredReferenceDelete(action)) return;
      const target = action.returnFocus;
      const available = (element: HTMLElement | null | undefined) => element?.isConnected
        && element.getClientRects().length && !element.closest('[inert]')
        && getComputedStyle(element).visibility !== 'hidden';
      const stackTrigger = target?.closest('.commit-ref-stack, .commit-detail-ref-stack')
        ?.querySelector<HTMLElement>('.reference-stack-trigger');
      const fallback = this.historyInert()
        ? this.commitPanelClose()?.nativeElement
        : this.graphSettingsToggle()?.nativeElement;
      (available(target) ? target : available(stackTrigger) ? stackTrigger : fallback)
        ?.focus({ preventScroll: true });
    });
  }

  protected setBranchForceDelete(value: boolean, expected = this.pendingBranchAction()): void {
    if (!expected || this.pendingBranchAction() !== expected || !this.ownsCheckoutVisitReview(expected) || this.git.busy()) return;
    this.forceBranchDelete.set(value);
  }

  protected async confirmBranchAction(expected = this.pendingBranchAction()): Promise<void> {
    const action = this.pendingBranchAction();
    if (!action || action !== expected || !this.ownsCheckoutVisitReview(action) || this.git.busy()) return;
    if (action.kind === 'rebase') {
      await this.applyContextIntegration('rebase', action.integration);
      if (this.pendingBranchAction() === action && this.ownsCheckoutVisitReview(action)) this.dismissBranchConfirmation(false, action);
      return;
    }
    if (!this.contextBranchDeleteMatches(action.branch, action.expectedOid)) {
      this.dismissBranchConfirmation(true, action);
      return;
    }
    const wasPinned = this.pinnedBranch() === action.branch;
    const outcome = await this.git.deleteBranch(action.branch, action.unmerged || this.forceBranchDelete(), action.expectedOid);
    if (this.pendingBranchAction() !== action || !this.ownsCheckoutVisitReview(action)) return;
    if (outcome === 'notMerged') {
      this.openBranchConfirmation({ kind: 'delete', branch: action.branch, expectedOid: action.expectedOid, unmerged: true }, action.returnFocus);
      return;
    }
    this.dismissBranchConfirmation(false, action);
    if (outcome === 'deleted' && wasPinned && this.pinnedBranch() === action.branch) {
      this.pinnedBranch.set(null);
      this.storePinnedBranch();
    }
  }

  protected requestHistoryAction(
    kind: Exclude<PendingHistoryAction['kind'], 'checkout-commit'>,
    menu: ContextMenuState,
  ): void {
    if (this.contextMenu() !== menu) return;
    if (kind === 'reset' && menu.integration) {
      if (this.git.busy()) return;
      const returnFocus = this.contextMenuReturnFocus;
      this.dismissGraphActionMenu();
      if (!this.contextIntegrationMatches(menu.integration)) {
        this.git.error.set('The checkout or branch tip changed. Open the menu again to review a reset.');
        return;
      }
      const { source, sourceOid, target, targetOid } = menu.integration.review;
      this.resetMode.set('mixed');
      this.openHistoryConfirmation({ kind, oid: sourceOid, oids: [sourceOid],
        label: `${source} at ${shortLabel(sourceOid)}`, receiving: { branch: target, oid: targetOid } }, returnFocus);
      return;
    }
    if (menu.kind !== 'commit') return;
    const oids = kind === 'cherry-pick' ? menu.oids : kind === 'revert' ? [...menu.oids].reverse() : [menu.oid];
    const returnFocus = this.contextMenuReturnFocus;
    this.dismissGraphActionMenu();
    this.resetMode.set('mixed');
    this.openHistoryConfirmation(
      { kind, oid: kind === 'revert' ? oids[0] : menu.oid, oids, label: menu.label },
      returnFocus,
    );
  }

  protected requestRebaseSplit(): void {
    const repository = this.git.repository();
    if (!repository?.headOid || !this.repositoryOperation().rebaseEditStopped || this.repositoryOperation().rebaseSplit || this.isRebaseRootStop() || this.git.busy()) return;
    const head = repository.commits.find(commit => commit.oid === repository.headOid);
    this.openHistoryConfirmation({ kind: 'split', oid: repository.headOid,
      oids: [repository.headOid], label: head?.subject || shortLabel(repository.headOid) });
  }

  protected canStartBisectAt(oid: string): boolean {
    const repository = this.git.repository();
    return !!repository?.headOid
      && oid !== repository.headOid
      && !this.repositoryOperation().rebaseInProgress
      && !this.repositoryOperation().bisectInProgress
      && !this.git.busy();
  }

  protected requestBisectFromContext(): void {
    const menu = this.contextMenu();
    if (!menu || menu.kind !== 'commit' || menu.oids.length !== 1 || !this.canStartBisectAt(menu.oid)) return;
    this.actionOverlays.close('context');
    this.openBisectConfirmation(menu.oid, menu.label);
  }

  protected requestBisectFromSelection(returnFocus: HTMLElement | null = null): void {
    const commit = this.selectedCommitData();
    if (!commit || !this.canStartBisectAt(commit.oid)) return;
    this.openBisectConfirmation(commit.oid, commit.subject || shortLabel(commit.oid), returnFocus);
  }

  private openBisectConfirmation(goodOid: string, goodLabel: string, returnFocus: HTMLElement | null = null): void {
    const repository = this.git.repository();
    if (!repository?.headOid) return;
    const head = repository.commits.find((commit) => commit.oid === repository.headOid);
    this.bisectKeepCheckout.set(false);
    this.bisectFirstParent.set(false);
    this.pendingBisectStart.set({
      checkoutScope: this.git.activeRepositoryReadScope(),
      repositoryId: repository.id,
      repositoryPath: repository.path,
      branch: repository.status.branch,
      goodOid,
      goodLabel,
      badOid: repository.headOid,
      badLabel: head?.subject || this.currentBranch()?.name || shortLabel(repository.headOid),
      returnFocus,
    });
  }

  protected bisectStartReviewCurrent(review: PendingBisectStart): boolean {
    const repository = this.git.repository();
    return !!repository && this.git.activeRepositoryReadScope() === review.checkoutScope
      && repository.id === review.repositoryId && repository.path === review.repositoryPath
      && repository.headOid === review.badOid && repository.status.branch === review.branch;
  }

  protected dismissBisectStart(review: PendingBisectStart, restoreFocus = true): void {
    if (this.pendingBisectStart() !== review) return;
    this.pendingBisectStart.set(null);
    if (!restoreFocus) return;
    setTimeout(() => {
      if (this.pendingBisectStart() || document.activeElement !== document.body || !this.bisectStartReviewCurrent(review)) return;
      const opener = review.returnFocus;
      if (opener?.isConnected && opener.getClientRects().length && !opener.closest('[inert]')) {
        opener.focus();
        return;
      }
      // Resolve the OID at restoration time: a recycled row is not a stable opener.
      this.commitList()?.nativeElement.querySelector<HTMLElement>(
        `[data-graph-row][data-commit-oid="${CSS.escape(review.goodOid)}"]`,
      )?.focus({ preventScroll: true });
    });
  }

  protected async confirmBisectStart(review: PendingBisectStart): Promise<void> {
    const noCheckout = this.bisectKeepCheckout();
    const firstParent = this.bisectFirstParent();
    if (this.pendingBisectStart() !== review || this.git.busy() || !this.bisectStartReviewCurrent(review)
      || (!noCheckout && this.bisectCheckoutNeedsCleanFiles())) return;
    this.dismissBisectStart(review, false);
    await this.git.startBisect({
      badOid: review.badOid, goodOid: review.goodOid, branch: review.branch, noCheckout, firstParent,
    });
  }

  protected async markBisect(verdict: 'good' | 'bad' | 'skip', target: BisectVoteTarget | null): Promise<void> {
    const current = this.bisectVoteTarget();
    if (this.git.busy() || !target || !current || current.checkoutScope !== target.checkoutScope
      || !sameBisectCandidate(current.candidate, target.candidate)) return;
    await this.git.markBisect(verdict, target.candidate);
  }

  protected async resetBisect(): Promise<void> {
    await this.git.resetBisect();
  }

  private ownsHistoryAction(action: OwnedHistoryAction | null): action is OwnedHistoryAction {
    return !!action && this.pendingHistoryAction() === action && this.ownsCheckoutVisitReview(action);
  }

  protected async confirmHistoryAction(action = this.pendingHistoryAction()): Promise<void> {
    if (!this.ownsHistoryAction(action) || this.git.busy()) return;
    const repositoryId = action.repositoryId;
    if (!this.git.requireRecoveryRepository(repositoryId)) return;
    const parents = this.historyMergeParents();
    const mainline = this.historyMainline();
    const noCommit = this.historyNoCommit();
    if (parents.length && (action.oids.length !== 1 || !mainline || mainline > parents.length)) return;
    if (action.kind === 'reset') {
      const preview = this.resetPreview();
      if (!preview || preview.mode !== this.resetMode() || preview.targetOid !== action.oid) return;
      await this.git.resetPrepared(preview, repositoryId);
      if (!this.ownsHistoryAction(action)) return;
      this.resetPreview.set(null);
      if (!this.git.error()) this.dismissHistoryConfirmation(true, action);
      else afterNextRender(() => {
        if (!this.ownsHistoryAction(action)) return;
        this.historyConfirmationDialog()?.nativeElement.querySelector<HTMLElement>('.recovery-error')?.focus();
      }, { injector: this.injector });
      return;
    }
    if (action.kind === 'checkout-commit') {
      if (!this.historyCheckoutReady()) return;
      const result = await this.git.checkoutCommit(action.oid, action.checkout.headOid, action.checkout.branch);
      if (!result || result.status === 'cancelled') return;
    } else if (action.kind === 'cherry-pick') {
      if (action.targetBranch && this.git.repository()?.status.branch !== action.targetBranch) {
        const result = await this.git.checkout(action.targetBranch);
        if (result?.status !== 'success' || !this.ownsHistoryAction(action)) return;
        if (!this.git.requireRecoveryRepository(repositoryId)) return;
        if (this.git.repository()?.status.branch !== action.targetBranch) return;
      }
      await this.git.cherryPick(action.oids, mainline, noCommit);
    }
    else if (action.kind === 'revert') {
      if (action.oids.length > 1) await this.git.revertCommits(action.oids, noCommit);
      else await this.git.revertCommit(action.oid, mainline, noCommit);
    }
    else if (action.kind === 'split') {
      await this.git.beginRebaseSplit(action.oid);
      if (!this.git.error() && this.ownsHistoryAction(action)) {
        this.amendPrevious.set(false);
        this.selectWip();
      }
    }
    if (!this.ownsHistoryAction(action)) return;
    if (!this.git.error()) this.dismissHistoryConfirmation(true, action);
    else afterNextRender(() => {
      if (!this.ownsHistoryAction(action)) return;
      this.historyConfirmationDialog()?.nativeElement.querySelector<HTMLElement>('.recovery-error')?.focus();
    }, { injector: this.injector });
  }

  protected async refreshResetPreview(mode: ResetMode = this.resetMode(), action = this.pendingHistoryAction()): Promise<void> {
    if (!this.ownsHistoryAction(action) || action.kind !== 'reset' || this.git.busy()) return;
    const request = ++this.resetPreviewRequest;
    this.resetMode.set(mode);
    this.resetPreview.set(null);
    this.resetPreviewBusy.set(true);
    try {
      const preview = await this.git.previewReset(action.oid, mode);
      if (request === this.resetPreviewRequest && this.ownsHistoryAction(action)) {
        if (preview && action.receiving && (preview.headOid !== action.receiving.oid
          || preview.headReference !== `refs/heads/${action.receiving.branch}`)) {
          this.git.error.set('The receiving checkout changed. Cancel and open the menu again to review a reset.');
        } else {
          this.resetPreview.set(preview);
        }
      }
    } finally {
      if (request === this.resetPreviewRequest && this.ownsHistoryAction(action)) this.resetPreviewBusy.set(false);
    }
  }

  protected setHistoryMainline(value: number | null, action: OwnedHistoryAction): void {
    if (this.ownsHistoryAction(action)) this.historyMainline.set(value);
  }

  protected setHistoryNoCommit(value: boolean, action: OwnedHistoryAction): void {
    if (this.ownsHistoryAction(action)) this.historyNoCommit.set(value);
  }

  protected handleHistoryConfirmationKeydown(event: KeyboardEvent, action = this.pendingHistoryAction()): void {
    if (!this.ownsHistoryAction(action)) {
      if (this.pendingHistoryAction()) event.stopPropagation();
      return;
    }
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      this.dismissHistoryConfirmation(true, action);
      return;
    }
    this.cycleDialogFocus(this.historyConfirmationDialog()?.nativeElement, event);
  }

  protected handleBranchConfirmationKeydown(event: KeyboardEvent, expected = this.pendingBranchAction()): void {
    if (!expected || this.pendingBranchAction() !== expected) {
      if (this.pendingBranchAction()) event.stopPropagation();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.dismissBranchConfirmation(true, expected);
      return;
    }
    this.cycleDialogFocus(this.branchConfirmationDialog()?.nativeElement, event);
  }

  protected handleFileConfirmationKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.dismissFileConfirmation(true);
      return;
    }

    this.cycleDialogFocus(this.fileConfirmationDialog()?.nativeElement, event);
  }

  protected handleSavedDiscardsKeydown(event: KeyboardEvent): void {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      this.dismissSavedDiscards();
      return;
    }
    this.cycleDialogFocus(document.querySelector<HTMLElement>('.saved-discards-dialog') ?? undefined, event);
  }

  protected dismissSavedDiscards(): void {
    const target = this.savedDiscardsReturnFocus;
    this.savedDiscardsReturnFocus = null;
    this.savedDiscardsRepositoryId.set(null);
    this.savedDiscards.set(null);
    afterNextRender(() => {
      if (target?.isConnected && !target.closest('[inert]')) target.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  protected dismissFileConfirmation(restoreFocus = true, action = this.pendingFileAction()): void {
    if (action !== this.pendingFileAction()) return;
    this.git.releaseDiscardPreview(action?.repositoryId, action?.preview?.token);
    this.closeFileConfirmation(restoreFocus);
  }

  private closeFileConfirmation(restoreFocus: boolean): void {
    const review = this.pendingFileAction();
    const target = restoreFocus && review && this.ownsFileActionReview(review) ? review.cancelFocus : null;
    const focusGeneration = this.destructiveReviewFocusGeneration;
    const generation = ++this.fileActionGeneration;
    const checkout = this.fileActionCheckout();
    this.blockedDiscardChoiceRequest++;
    this.pendingFileAction.set(null);
    this.fileConfirmationDetailsReady.set(null);
    this.blockedDiscardBackFocus = null;
    this.blockedDiscardChoicePaths.set(null);
    this.blockedDiscardChoiceSelectedPaths.set([]);
    this.blockedDiscardChoiceLoading.set(false);
    this.blockedDiscardChoiceError.set(null);
    this.fileActionReturnFocus = null;
    if (target) {
      afterNextRender(() => {
        if (generation === this.fileActionGeneration && checkout === this.fileActionCheckout()
          && focusGeneration === this.destructiveReviewFocusGeneration && this.canRestoreFocusFrom(null)) {
          restoreDestructiveReviewFocus(target);
        }
      }, { injector: this.injector });
    }
  }

  private openFileConfirmation(
    input: PendingFileAction,
    returnFocus: HTMLElement | null = null,
  ): void {
    const previous = this.pendingFileAction();
    if (previous?.preview && previous.preview.token !== input.preview?.token) {
      this.git.releaseDiscardPreview(previous.repositoryId, previous.preview.token);
    }
    const activeElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.fileActionReturnFocus = returnFocus ?? activeElement;
    const action: FileActionReview = {
      ...input,
      repositoryId: input.repositoryId ?? this.git.activeRepositoryId() ?? undefined,
      checkout: this.fileActionCheckout(),
      cancelFocus: captureDestructiveReviewFocus(this.fileActionReturnFocus),
    };
    this.fileConfirmationDetailsReady.set(null);
    this.fileActionGeneration++;
    this.destructiveReviewFocusGeneration++;
    this.pendingFileAction.set(action);
    queueMicrotask(() => requestAnimationFrame(() => {
      if (this.pendingFileAction() !== action) return;
      this.fileConfirmationDialog()?.nativeElement
        .querySelector<HTMLElement>('[data-file-dialog-cancel]')
        ?.focus();
    }));
  }

  protected dismissBranchConfirmation(restoreFocus = true, expected = this.pendingBranchAction()): void {
    if (this.pendingBranchAction() !== expected) return;
    this.pendingBranchAction.set(null);
    this.forceBranchDelete.set(false);
    if (restoreFocus && expected && this.ownsCheckoutVisitReview(expected)) {
      this.restoreRepositoryReviewFocus(expected, expected.cancelFocus);
    }
  }

  private restoreRepositoryReviewFocus(review: RepositoryReviewScope, cancelFocus?: DestructiveReviewFocus | null): void {
    const checkoutVisit = this.git.activeRepositoryReadScope();
    const current = () => this.git.activeRepositoryReadScope() === checkoutVisit && this.ownsRepositoryScope(review)
      && !this.pendingBranchAction() && !this.pendingSparseCheckoutReview() && !this.pendingWorktreeAction()
      && !this.pendingForcePush() && !this.pendingPublishBranch() && !this.remoteRemovalOwner()
      && !this.lfsPruneReview() && !this.pendingHistoryAction();
    if (cancelFocus === undefined) {
      queueMicrotask(() => {
        if (current() && review.returnFocus?.isConnected) review.returnFocus.focus({ preventScroll: true });
      });
    } else if (cancelFocus) {
      const generation = this.destructiveReviewFocusGeneration;
      afterNextRender(() => {
        if (generation === this.destructiveReviewFocusGeneration && current()
          && !this.pendingFileAction() && this.canRestoreFocusFrom(null)) {
          restoreDestructiveReviewFocus(cancelFocus);
        }
      }, { injector: this.injector });
    }
  }

  private openBranchConfirmation(
    action: BranchAction,
    returnFocus: HTMLElement | null = null,
  ): void {
    const owner = this.captureRepositoryEditorOwner();
    if (!owner) return;
    const activeElement = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const opener = returnFocus ?? activeElement;
    const request: PendingBranchAction = { ...action, ...owner, returnFocus: opener,
      checkoutVisit: this.git.activeRepositoryReadScope(), cancelFocus: captureDestructiveReviewFocus(opener) };
    this.forceBranchDelete.set(false);
    this.destructiveReviewFocusGeneration++;
    this.pendingBranchAction.set(request);
    queueMicrotask(() => requestAnimationFrame(() => {
      if (this.pendingBranchAction() !== request || !this.ownsCheckoutVisitReview(request)) return;
      this.branchConfirmationDialog()?.nativeElement
        .querySelector<HTMLElement>('[data-branch-dialog-cancel]')
        ?.focus();
    }));
  }

  private cycleDialogFocus(dialog: HTMLElement | undefined, event: KeyboardEvent): void {
    if (!isTabKey(event) || !dialog) return;
    const candidates = Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    ));
    const unselectedRadioGroups = new Set<string>();
    const focusable = candidates.filter((element) => {
      if (element.hidden || element.getAttribute('aria-hidden') === 'true' || !element.getClientRects().length) {
        return false;
      }
      if (!(element instanceof HTMLInputElement) || element.type !== 'radio' || !element.name) {
        return true;
      }
      const selected = candidates.find((candidate) =>
        candidate instanceof HTMLInputElement
        && candidate.type === 'radio'
        && candidate.name === element.name
        && candidate.checked);
      if (selected) return selected === element;
      if (unselectedRadioGroups.has(element.name)) return false;
      unselectedRadioGroups.add(element.name);
      return true;
    });
    if (!focusable.length) return;

    const activeIndex = focusable.indexOf(document.activeElement as HTMLElement);
    const nextIndex = event.shiftKey
      ? (activeIndex <= 0 ? focusable.length - 1 : activeIndex - 1)
      : (activeIndex < 0 || activeIndex === focusable.length - 1 ? 0 : activeIndex + 1);
    event.preventDefault();
    event.stopPropagation();
    focusable[nextIndex].focus();
  }

  protected dismissHistoryConfirmation(restoreFocus = true, action = this.pendingHistoryAction()): void {
    if (!action || this.pendingHistoryAction() !== action) return;
    const restore = restoreFocus && this.ownsCheckoutVisitReview(action);
    this.pendingHistoryAction.set(null);
    this.resetPreviewRequest++;
    this.resetPreview.set(null);
    this.resetPreviewBusy.set(false);
    if (restore) this.restoreRepositoryReviewFocus(action, action.cancelFocus);
  }

  private openHistoryConfirmation(
    action: PendingHistoryAction,
    returnFocus: HTMLElement | null = null,
  ): void {
    const owner = this.captureRepositoryEditorOwner();
    if (!owner) return;
    const activeElement = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const opener = returnFocus ?? activeElement;
    const request: OwnedHistoryAction = { ...action, ...owner, returnFocus: opener,
      checkoutVisit: this.git.activeRepositoryReadScope(), cancelFocus: captureDestructiveReviewFocus(opener) };
    this.historyMainline.set(null);
    this.historyNoCommit.set(false);
    this.resetPreviewRequest++;
    this.resetPreview.set(null);
    this.resetPreviewBusy.set(false);
    this.destructiveReviewFocusGeneration++;
    this.pendingHistoryAction.set(request);
    if (request.kind === 'reset') void this.refreshResetPreview(this.resetMode(), request);
    queueMicrotask(() => requestAnimationFrame(() => {
      if (!this.ownsHistoryAction(request)) return;
      this.historyConfirmationDialog()?.nativeElement
        .querySelector<HTMLElement>('[data-history-dialog-cancel]')
        ?.focus();
    }));
  }

  private openContextMenu(
    kind: 'commit' | 'branch' | 'remote' | 'tag' | 'checkpoint' | 'original',
    oid: string,
    label: string,
    event: MouseEvent,
    oids: string[] = [oid],
    focusMenu = false,
  ): void {
    this.prepareActionMenu('graph');
    this.actionOverlays.close('stash');
    this.contextMenuGeneration += 1;
    this.actionMenuElement()?.nativeElement.classList.remove('positioned');
    if (focusMenu && event.currentTarget instanceof HTMLElement) {
      // A label's popover can collapse when focus moves to the action menu.
      const trigger = event.currentTarget;
      this.contextMenuReturnFocus = trigger.matches('.grouped-reference-row')
        ? trigger.closest('.multi-ref')?.querySelector<HTMLElement>('.reference-stack-trigger') ?? trigger : trigger;
    } else if (!focusMenu) {
      this.contextMenuReturnFocus = null;
    }
    this.contextBranchName.set('');
    this.contextBranchCreator.set(null);
    this.contextBranchError.set(null);
    this.contextTagName.set('');
    this.contextRenameName.set(kind === 'branch' ? label : '');
    const anchor = this.actionMenuAnchor(event);
    const preferredPosition = {
      x: anchor?.x ?? event.clientX,
      y: anchor?.y ?? event.clientY,
    };
    const repository = this.git.repository();
    const receiving = repository?.status.branch;
    // A commit menu can reuse the native branch-tip review only when one
    // selected commit is the tip of a different local branch.
    const source = kind === 'branch' ? label
      : kind === 'commit' && oids.length === 1 && oid !== repository?.headOid
        ? repository?.branches.find(branch => !branch.remote && branch.name !== receiving && branch.oid === oid)?.name
        : undefined;
    const pair = source && receiving ? this.captureBranchPair(source, receiving) : null;
    const integration = pair && pair.sourceOid === oid && pair.targetOid === repository?.headOid
      ? { scope: this.git.activeRepositoryReadScope(), review: pair } : undefined;
    const publish = kind === 'branch' ? this.capturePublishSource(label) : undefined;
    this.actionOverlays.open({ kind: 'context', value: {
      kind,
      publish: publish?.branchOid === oid ? publish : undefined,
      repositoryId: this.git.activeRepositoryId(),
      repositoryPath: this.git.repository()?.path,
      repositoryVisit: this.git.activeRepositoryReadScope(),
      oid,
      oids,
      label,
      integration,
      x: Math.max(VIEWPORT_MENU_GUTTER, Math.min(
        preferredPosition.x,
        window.innerWidth - GRAPH_ACTION_MENU_WIDTH - VIEWPORT_MENU_GUTTER,
      )),
      y: Math.max(VIEWPORT_MENU_GUTTER, Math.min(preferredPosition.y, window.innerHeight - 440)),
    } }, this.contextMenuReturnFocus);
    this.settleGraphActionMenuPosition(preferredPosition, focusMenu);
  }

  private actionMenuAnchor(event: MouseEvent): { x: number; y: number } | null {
    const trigger = event.currentTarget;
    if (!(trigger instanceof HTMLElement)
      || !trigger.matches('.commit-row-action, .inspector-overflow-action, .branch-overflow-action, .remote-branch-overflow-action, .reference-overflow-action')) return null;
    const bounds = trigger.getBoundingClientRect();
    return { x: bounds.right - GRAPH_ACTION_MENU_WIDTH, y: bounds.bottom + 4 };
  }

  private fileMenuReturnTarget(event: Event): HTMLElement | null {
    const target = event.target instanceof Element
      ? event.target.closest<HTMLElement>('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')
      : null;
    if (target) return target;
    const current = event.currentTarget;
    if (!(current instanceof HTMLElement)) return null;
    if (current.tabIndex >= 0) return current;
    return current.querySelector<HTMLElement>('.file-name-button, .commit-file');
  }

  private sidebarMenuReturnTarget(event: Event, fallbackSelector: string): HTMLElement | null {
    const target = event.target instanceof Element
      ? event.target.closest<HTMLElement>('button, [tabindex]:not([tabindex="-1"])')
      : null;
    if (target) return target;
    return event.currentTarget instanceof HTMLElement
      ? event.currentTarget.querySelector<HTMLElement>(fallbackSelector)
      : null;
  }

  private focusSidebarActionMenu(event: MouseEvent): void {
    const bounds = event.currentTarget instanceof HTMLElement ? event.currentTarget.getBoundingClientRect() : null;
    const preferred = event.type === 'contextmenu' || !bounds
      ? { x: event.clientX, y: event.clientY }
      : { x: bounds.right - 218, y: bounds.bottom + 4 };
    this.sidebarItemMenuAnchor = preferred;
    this.sidebarActionMenuPosition.set(preferred);
    const overlay = this.sidebarItemOverlay();
    const initialFocus = document.activeElement;
    queueMicrotask(() => requestAnimationFrame(() => {
      if (!overlay || overlay !== this.sidebarItemOverlay()) return;
      const element = this.sidebarActionMenuElement()?.nativeElement;
      if (!element) return;
      this.fitSidebarItemMenu(element, document.activeElement === initialFocus || this.canRestoreFocusFrom(element));
    }));
  }

  protected sidebarItemActionsReady(view: SidebarItemActionsView): void {
    const element = this.sidebarActionMenuElement()?.nativeElement;
    if (!element || view !== this.sidebarItemActionsView()) return;
    this.fitSidebarItemMenu(element, document.activeElement === this.sidebarActionMenuReturnFocus
      || this.canRestoreFocusFrom(element));
  }

  protected closeSidebarItemLoader(view: SidebarItemActionsView): void {
    if (view === this.sidebarItemActionsView()) this.dismissSidebarActionMenu(true);
  }

  private fitSidebarItemMenu(element: HTMLElement, focus: boolean): void {
    this.sidebarActionMenuPosition.set(this.fittedMenuPosition(element, this.sidebarItemMenuAnchor));
    if (focus) element.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus({ preventScroll: true });
  }

  private fittedMenuPosition(element: HTMLElement, preferred: { x: number; y: number }): { x: number; y: number } {
    return {
      x: Math.max(VIEWPORT_MENU_GUTTER, Math.min(preferred.x, window.innerWidth - element.offsetWidth - VIEWPORT_MENU_GUTTER)),
      y: Math.max(VIEWPORT_MENU_GUTTER, Math.min(preferred.y, window.innerHeight - element.offsetHeight - VIEWPORT_MENU_GUTTER)),
    };
  }

  // Pointer presses also reach disabled controls and do not require a completed click.
  private readonly dismissOutsideActionMenus = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (!this.actionMenuElement()?.nativeElement.contains(target)) this.dismissGraphActionMenu();
    if (!this.fileActionMenuElement()?.nativeElement.contains(target)) this.dismissFileActionMenu();
    if (!this.sidebarContextMenuElement()?.nativeElement.contains(target)) this.dismissSidebarContextMenu();
    if (!this.repositoryTabMenuElement()?.nativeElement.contains(target)) this.dismissRepositoryTabMenu();
    const sidebarToggle = target instanceof Element && target.closest('.worktree-list-actions, .submodule-actions');
    if (!sidebarToggle && !this.sidebarActionMenuElement()?.nativeElement.contains(target)) this.dismissSidebarActionMenu();
    if (!this.branchDropMenuElement()?.nativeElement.contains(target)) this.dismissBranchDropMenu();
    if (!this.graphSettingsToggle()?.nativeElement.contains(target) && !this.graphSettingsPanel()?.nativeElement.contains(target)) {
      this.graphSettingsOpen.set(false);
      this.graphSettingsPosition.set(null);
    }
    this.dismissOutsideDropdowns(target);
  };

  // Many surfaces stop click propagation, so dropdowns cannot rely on the bubbling document click to close.
  private dismissOutsideDropdowns(target: Node): void {
    const inside = (...areas: (Element | string | null | undefined)[]): boolean => areas.some((area) => {
      if (typeof area === 'string') {
        return target instanceof Element && !!target.closest(area);
      }
      return !!area?.contains(target);
    });
    if (this.appMenuOpen() && !inside(this.appMenuToggle()?.nativeElement, '.app-menu-popover')) this.appMenuOpen.set(false);
    if (this.repositoryTabsOpen() && !inside(this.repositoryTabsToggle()?.nativeElement, this.repositoryTabsMenu()?.nativeElement)) {
      this.repositoryTabsOpen.set(false);
    }
    if (this.toolbarRemoteMenuOpen() && !inside(this.toolbarRemoteToggle()?.nativeElement, '.remote-nav-menu')) {
      this.toolbarRemoteMenuOpen.set(false);
    }
    if (this.toolbarCheckoutMenuOpen() && !inside(this.toolbarBranchToggle()?.nativeElement, '#branch-picker')) {
      this.closeToolbarCheckoutMenu();
    }
    const toolbarMenuOpen = this.fetchMenuOpen() || this.pullMenuOpen() || this.pushMenuOpen() || this.branchMenuOpen()
      || this.stashMenuOpen() || this.lfsMenuOpen() || this.sparseCheckoutMenuOpen() || this.moreActionsMenuOpen();
    if (toolbarMenuOpen && !inside('.toolbar-menu:not(.panel-options-menu)', '.split-toggle', '.tool-button[aria-haspopup="menu"]')) {
      this.closeToolbarMenus();
    }
    if (this.identityPopover() && !inside('.identity-popover', '.identity-chip')) {
      this.identityPopover.set(null);
    }
    if (this.authorFilterOpen() && !inside('.author-filter-menu', '.author-filter-toggle')) this.authorFilterOpen.set(false);
    if (this.coAuthorPickerOpen() && !inside('.coauthor-picker', '.add-coauthor')) this.coAuthorPickerOpen.set(false);
    if (this.workingTreeOptionsOpen()
      && !inside(this.workingTreeOptionsToggle()?.nativeElement, this.workingTreeOptionsMenu()?.nativeElement)) {
      this.workingTreeOptionsOpen.set(false);
    }
    if (this.diffFileMenuOpen() && !inside(this.diffWorkspace()?.nativeElement.querySelector<HTMLButtonElement>('.diff-file-position'), '#diff-file-menu')) this.diffFileMenuOpen.set(false);
    const expandedReferenceOid = this.expandedReferenceStackOid();
    if (expandedReferenceOid) {
      const targetElement = target instanceof Element ? target : target.parentElement;
      const stack = targetElement?.closest('.commit-ref-stack');
      if (stack?.closest('[data-commit-oid]')?.getAttribute('data-commit-oid') !== expandedReferenceOid) {
        this.dismissGraphReferenceStack();
      }
    }
    const detailStack = this.commitReferenceStrip()?.stackElement()?.nativeElement;
    if (this.detailReferenceStackOpen() && !inside(detailStack)) {
      this.cancelDetailReferenceStackClose();
      this.detailReferenceStackOpen.set(false);
    }
  }

  private prepareActionMenu(kind: 'graph' | 'file' | 'sidebar' | 'sidebar-context' | 'repository' | 'settings' | 'stack'): void {
    if (kind !== 'graph') this.dismissGraphActionMenu();
    if (kind !== 'file') this.dismissFileActionMenu();
    if (kind !== 'sidebar') this.dismissSidebarActionMenu();
    if (kind !== 'sidebar-context') this.dismissSidebarContextMenu();
    if (kind !== 'repository') this.dismissRepositoryTabMenu();
    if (kind !== 'settings') {
      this.graphSettingsOpen.set(false);
      this.graphSettingsPosition.set(null);
    }
    this.appMenuOpen.set(false);
    this.workspaceMenuOpen.set(false);
    this.repositoryTabsOpen.set(false);
    this.toolbarRemoteMenuOpen.set(false);
    this.closeToolbarCheckoutMenu();
    this.closeToolbarMenus();
    this.dismissBranchDropMenu();
  }

  private settleSidebarContextMenuPosition(
    target: 'reference' | 'remote',
    key: string,
    preferred: { x: number; y: number },
  ): void {
    const isCurrent = () => {
      const reference = this.referencePaneMenu();
      const remote = this.remoteGroupMenu();
      const activeKey = target === 'reference' ? reference && 'reference' : remote?.remote;
      return activeKey === key;
    };
    queueMicrotask(() => requestAnimationFrame(() => this.runWhenElementRendered(
      () => isCurrent() ? this.sidebarContextMenuElement()?.nativeElement : undefined,
      (element) => {
        const reference = this.referencePaneMenu();
        const remote = this.remoteGroupMenu();
        if (!isCurrent()) return;

        const x = Math.max(
          VIEWPORT_MENU_GUTTER,
          Math.min(preferred.x, window.innerWidth - element.offsetWidth - VIEWPORT_MENU_GUTTER),
        );
        const y = Math.max(
          VIEWPORT_MENU_GUTTER,
          Math.min(preferred.y, window.innerHeight - element.offsetHeight - VIEWPORT_MENU_GUTTER),
        );
        if (target === 'reference' && reference && (reference.x !== x || reference.y !== y)) {
          this.actionOverlays.open({ kind: 'referencePane', value: { ...reference, x, y } }, this.sidebarContextMenuReturnFocus);
        } else if (target === 'remote' && remote && (remote.x !== x || remote.y !== y)) {
          this.actionOverlays.open({ kind: 'remoteGroup', value: { ...remote, x, y } }, this.sidebarContextMenuReturnFocus);
        }
        element.querySelector<HTMLElement>(
          '[role="menuitem"]:not([disabled]), [role="menuitemcheckbox"]:not([disabled])',
        )?.focus();
      },
      30,
      isCurrent,
    )));
  }

  private openFileActionMenu(request: FileActionMenu, focusMenu: boolean): void {
    const initialFocus = document.activeElement;
    this.actionOverlays.open(request, this.fileContextMenuReturnFocus);
    // The controller adds return-focus metadata to its own overlay record.
    const current = () => this.fileActionMenu()?.value === request.value;
    queueMicrotask(() => requestAnimationFrame(() => this.runWhenElementRendered(
      () => this.fileActionMenuElement()?.nativeElement,
      (element) => this.fitFileActionMenu(request, element, focusMenu
        && (document.activeElement === initialFocus || this.canRestoreFocusFrom(element))),
      30,
      current,
    )));
  }

  protected fileActionMenuReady(request: FileActionMenu): void {
    const element = this.fileActionMenuElement()?.nativeElement;
    if (!element || this.fileActionMenu() !== request) return;
    const active = document.activeElement;
    const fallbackFocused = element.contains(active) && !element.querySelector('gk-file-action-menu')?.contains(active);
    // The loading button may have just been removed. Don't take focus from
    // a control the user reached elsewhere while the chunk was loading.
    const restoreInside = fallbackFocused || (!!this.fileContextMenuReturnFocus
      && (active === document.body || active === this.fileContextMenuReturnFocus));
    this.fitFileActionMenu(request, element, restoreInside);
  }

  private fitFileActionMenu(request: FileActionMenu, element: HTMLElement, focus: boolean): void {
    const { x, y } = this.fittedMenuPosition(element, request.value.preferredPosition);
    if (request.value.x !== x || request.value.y !== y) {
      const next: FileActionMenu = request.kind === 'file'
        ? { kind: 'file', value: { ...request.value, x, y } }
        : { kind: 'commitFile', value: { ...request.value, x, y } };
      this.actionOverlays.open(next, this.fileContextMenuReturnFocus);
    }
    if (focus) element.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
  }

  protected closeFileMenuLoader(request: FileActionMenu): void {
    if (this.fileActionMenu() === request) this.dismissFileActionMenu(true);
  }

  protected runFileMenuAction(request: FileActionMenu, action: FileMenuAction): void {
    if (this.fileActionMenu() !== request) return;
    if (action === 'copy-path' || action === 'copy-previous-path') {
      const current = request.kind === 'file' ? request.value.path : request.value.file.path;
      const previous = request.kind === 'file' ? request.value.renameSource : request.value.file.previousPath;
      const path = action === 'copy-previous-path' ? previous : current;
      if (!path || (action === 'copy-previous-path' && path === current)) return;
      const scope = this.git.activeRepositoryReadScope();
      const generation = ++this.filePathCopyGeneration;
      this.dismissFileActionMenu(true);
      void this.copyText(path).then(copied => {
        if (generation !== this.filePathCopyGeneration || scope !== this.git.activeRepositoryReadScope()) return;
        if (!copied) this.git.error.set('Could not copy the file path. Clipboard access is unavailable.');
        else if (!this.git.busy()) this.git.activity.set(`Copied file path: ${path}`);
      });
      return;
    }
    if (request.kind === 'file') {
      switch (action) {
        case 'merge-tool': this.dismissFileActionMenu(); void this.openConflictTool(request.value.path); break;
        case 'content': void this.viewContextFileContent('working'); break;
        case 'changes': void this.viewFileChanges(); break;
        case 'history':
        case 'blame': {
          const target = request.value.headInsight;
          if (!target) return;
          if (target.scope !== this.git.activeRepositoryReadScope() || target.revision !== this.git.repository()?.headOid) {
            this.dismissFileActionMenu(true);
            this.git.error.set('The checkout changed. Reopen the file menu to inspect its committed version.');
            return;
          }
          this.dismissFileActionMenu();
          const section = request.value.staged ? 'staged' : 'unstaged';
          const list = (request.value.staged ? this.stagedFilesList() : this.unstagedFilesList())?.nativeElement;
          void this.openTrackedFileInsight(target.path, action, {
            section, scope: this.fileActionCheckout(), path: request.value.path, scrollTop: list?.scrollTop ?? 0,
          });
          break;
        }
        case 'stage-toggle': void this.toggleFileStaging(); break;
        case 'lfs': this.configureLfsForContextFile(); break;
        case 'discard': this.requestDiscardFile(); break;
        case 'ignore-file': this.requestIgnoreFile('file'); break;
        case 'ignore-extension': this.requestIgnoreFile('extension'); break;
        case 'ignore-directory': this.requestIgnoreFile('directory'); break;
      }
    } else {
      switch (action) {
        case 'content': void this.viewContextFileContent('commit'); break;
        case 'changes': void this.viewCommitFileChanges(); break;
        case 'history': void this.viewCommitFileInsight('history'); break;
        case 'blame': void this.viewCommitFileInsight('blame'); break;
        case 'apply-stash': this.requestApplyStashFileFromMenu(); break;
        case 'restore': this.requestRestoreCommitFile(); break;
      }
    }
  }

  protected graphActionMenuReady(expected: ContextMenuState): void {
    const menu = this.contextMenu();
    const element = this.actionMenuElement()?.nativeElement;
    if (menu !== expected || !element?.querySelector('gk-graph-action-menu')) return;
    // The loaded controls can render before the loading action has taken focus.
    const active = document.activeElement;
    this.fitGraphActionMenu(element, this.graphActionMenuPosition(), element.contains(active)
      || (!!this.contextMenuReturnFocus && (active === this.contextMenuReturnFocus || this.canRestoreFocusFrom(element))));
  }

  protected closeGraphMenuLoader(expected: ContextMenuState): void {
    if (this.contextMenu() === expected) this.dismissGraphActionMenu(true);
  }

  protected stashActionMenuReady(request: StashContextMenuState): void {
    const element = this.actionMenuElement()?.nativeElement;
    if (this.stashContextMenu() !== request || !element?.classList.contains('stash-context-menu')) return;
    this.fitGraphActionMenu(element, request.preferredPosition, this.contextMenuReturnFocus !== null
      && (document.activeElement === this.contextMenuReturnFocus || this.canRestoreFocusFrom(element)));
  }

  protected closeStashMenuLoader(request: StashContextMenuState): void {
    if (this.stashContextMenu() === request) this.dismissGraphActionMenu(true);
  }

  protected runStashMenuAction(request: StashContextMenuState, action: StashMenuAction): void {
    if (this.stashContextMenu() !== request || request.repositoryId !== this.git.activeRepositoryId()) return;
    switch (action) {
      case 'apply': void this.applyStashFromMenu(false); break;
      case 'apply-options': this.openStashOptions('apply', request.stash); break;
      case 'branch': this.openStashOptions('branch', request.stash); break;
      case 'pop': void this.applyStashFromMenu(true); break;
      case 'rename': this.beginStashRename(request.stash); break;
      case 'visibility': this.toggleStashVisibility(request.stash); break;
      case 'hide-all': this.hideAllStashes(); break;
      case 'show-all': this.showAllStashes(); break;
      case 'delete': this.requestStashDelete(request.stash); break;
      case 'clear-all': this.requestStashClear(); break;
    }
  }

  private settleGraphActionMenuPosition(
    preferred: { x: number; y: number },
    focusMenu: boolean,
  ): void {
    const request = this.contextMenu() ?? this.stashContextMenu();
    const initialFocus = this.stashContextMenu() ? this.contextMenuReturnFocus : document.activeElement;
    afterNextRender(() => {
      const element = this.actionMenuElement()?.nativeElement;
      if (!element || !request || request !== (this.contextMenu() ?? this.stashContextMenu())) return;
      this.fitGraphActionMenu(element, preferred, focusMenu
        && (document.activeElement === initialFocus || this.canRestoreFocusFrom(element)));
    }, { injector: this.injector });
  }

  private fitGraphActionMenu(element: HTMLElement, preferred: { x: number; y: number }, focusMenu: boolean): void {
    const menuWidth = element.offsetWidth;
    const borderHeight = element.offsetHeight - element.clientHeight;
    const naturalMenuHeight = element.scrollHeight + borderHeight;
    const statusbarHeight = Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--statusbar-height'),
    ) || 0;
    const bottomBoundary = window.innerHeight - statusbarHeight - VIEWPORT_MENU_GUTTER;
    const menuHeight = Math.min(naturalMenuHeight, bottomBoundary - VIEWPORT_MENU_GUTTER);
    const x = Math.max(VIEWPORT_MENU_GUTTER, Math.min(preferred.x, window.innerWidth - menuWidth - VIEWPORT_MENU_GUTTER));
    const y = Math.max(VIEWPORT_MENU_GUTTER, Math.min(preferred.y, bottomBoundary - menuHeight));
    const position = this.graphActionMenuPosition();
    if (position.x !== x || position.y !== y) this.graphActionMenuPosition.set({ x, y });
    element.classList.add('positioned');
    if (focusMenu) element.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
  }

  protected dismissGraphActionMenu(restoreFocus = false): void {
    const target = restoreFocus ? this.contextMenuReturnFocus : null;
    const menu = this.actionMenuElement()?.nativeElement ?? null;
    const rowOid = target?.matches('.commit-row[data-commit-oid]')
      ? this.contextMenu()?.oid ?? this.stashContextMenu()?.stash.oid : null;
    const visit = target && this.git.activeRepositoryReadScope();
    const generation = ++this.contextMenuGeneration;
    this.actionOverlays.close('context');
    this.contextBranchCreator.set(null);
    this.actionOverlays.close('stash');
    this.contextBranchError.set(null);
    this.contextMenuReturnFocus = null;
    if (target && this.canRestoreFocusFrom(menu)) afterNextRender(() => {
      if (generation !== this.contextMenuGeneration || visit !== this.git.activeRepositoryReadScope()
        || !this.canRestoreFocusFrom(menu)) return;
      const opener = rowOid ? this.commitListElement?.querySelector<HTMLElement>(`[data-commit-oid="${CSS.escape(rowOid)}"]`) : target;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  private dismissFileActionMenu(restoreFocus = false): void {
    const target = restoreFocus ? this.fileContextMenuReturnFocus : null;
    const menu = restoreFocus ? this.fileActionMenuElement()?.nativeElement ?? null : null;
    this.actionOverlays.close('file');
    this.actionOverlays.close('commitFile');
    this.fileContextMenuReturnFocus = null;
    if (target) queueMicrotask(() => {
      if (!this.fileActionMenu() && target.isConnected && this.canRestoreFocusFrom(menu)) {
        target.focus({ preventScroll: true });
      }
    });
  }

  private dismissSidebarActionMenu(restoreFocus = false): void {
    const target = restoreFocus ? this.sidebarActionMenuReturnFocus : null;
    const menu = restoreFocus ? this.sidebarActionMenuElement()?.nativeElement ?? null : null;
    this.actionOverlays.close('worktree');
    this.actionOverlays.close('submodule');
    this.sidebarActionMenuReturnFocus = null;
    if (target) queueMicrotask(() => {
      if (!this.sidebarItemActionsView() && target.isConnected && this.canRestoreFocusFrom(menu)) {
        target.focus({ preventScroll: true });
      }
    });
  }

  private dismissSidebarContextMenu(restoreFocus = false): void {
    const target = restoreFocus ? this.sidebarContextMenuReturnFocus : null;
    this.actionOverlays.close('referencePane');
    this.actionOverlays.close('remoteGroup');
    this.sidebarContextMenuReturnFocus = null;
    if (target) queueMicrotask(() => target.focus({ preventScroll: true }));
  }

  protected dismissBranchDropMenu(restoreFocus = false): void {
    const target = restoreFocus ? this.branchDropMenuReturnFocus : null;
    const menu = this.branchDropMenuElement()?.nativeElement ?? null;
    this.branchDropMenu.set(null);
    this.branchDropComparison.set(null);
    this.branchDropTarget.set(null);
    this.branchDropMenuReturnFocus = null;
    this.focusedBranchDrop = null;
    if (target) queueMicrotask(() => {
      if (!this.branchDropMenu() && target.isConnected && this.canRestoreFocusFrom(menu)) {
        target.focus({ preventScroll: true });
      }
    });
  }

  protected openTagMenu(event: MouseEvent, name: string, oid: string): void {
    event.preventDefault();
    event.stopPropagation();
    this.closeTagPreview();
    this.openContextMenu('tag', oid, name, event, [oid], true);
  }

  protected openRemoteMenu(event: MouseEvent, name: string, oid: string): void {
    event.preventDefault();
    event.stopPropagation();
    this.openContextMenu('remote', oid, name, event, [oid], true);
  }

  private async copyText(value: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Clipboard access can be unavailable in browser-only previews.
      return false;
    }
  }

  private readWidth(panel: ResizablePanel): number {
    const fallback = PANEL_WIDTH_LIMITS[panel].default;
    try {
      const value = Number(localStorage.getItem(`git-khronos.panel.${panel}.width`));
      return Number.isFinite(value) && value > 0 ? this.clampPanelWidth(panel, value) : fallback;
    } catch {
      return fallback;
    }
  }

  private hasStoredPanelWidth(panel: ResizablePanel): boolean {
    try {
      const width = Number(localStorage.getItem(`git-khronos.panel.${panel}.width`));
      return Number.isFinite(width) && width > 0;
    } catch {
      return false;
    }
  }

  private clampPanelWidth(panel: ResizablePanel, width: number): number {
    const { minimum, maximum } = PANEL_WIDTH_LIMITS[panel];
    return Math.max(minimum, Math.min(maximum, width));
  }

  protected panelWidth(panel: ResizablePanel): number {
    return this.renderedPanelWidths()[panel];
  }

  protected panelMaximumWidth(panel: ResizablePanel): number {
    const other = panel === 'sidebar' ? 'details' : 'sidebar';
    return Math.max(PANEL_WIDTH_LIMITS[panel].minimum,
      Math.min(PANEL_WIDTH_LIMITS[panel].maximum, this.viewportWidth() - 420 - this.panelWidth(other)));
  }

  private readReferenceSectionHeight(section: ResizableReferenceSection): number | null {
    try {
      const value = Number(localStorage.getItem(`git-khronos.sidebar.section.${section}.height`));
      return Number.isFinite(value) && value >= REFERENCE_SECTION_MIN_HEIGHT
        ? Math.min(value, REFERENCE_SECTION_MAX_HEIGHT)
        : null;
    } catch {
      return null;
    }
  }

  private storeReferenceSectionHeight(section: ResizableReferenceSection, height: number): void {
    try {
      localStorage.setItem(`git-khronos.sidebar.section.${section}.height`, String(Math.round(height)));
    } catch {
      // Section resizing remains active for this session.
    }
  }

  private workingTreeFileListHeightSignal(section: WorkingTreeFileListSection) {
    return this.workingTreeFileListHeights[section];
  }

  private readWorkingTreeFileListHeight(section: WorkingTreeFileListSection): number {
    try {
      const value = Number(localStorage.getItem(`git-khronos.working-tree.${section}-file-list-height`));
      return Number.isFinite(value) && value >= WORKING_TREE_FILE_LIST_MIN_HEIGHT
        ? Math.min(value, WORKING_TREE_FILE_LIST_MAX_HEIGHT)
        : WORKING_TREE_FILE_LIST_DEFAULT_HEIGHT;
    } catch {
      return WORKING_TREE_FILE_LIST_DEFAULT_HEIGHT;
    }
  }

  private hasStoredWorkingTreeFileListHeight(section: WorkingTreeFileListSection): boolean {
    try {
      const value = Number(localStorage.getItem(`git-khronos.working-tree.${section}-file-list-height`));
      return Number.isFinite(value) && value >= WORKING_TREE_FILE_LIST_MIN_HEIGHT;
    } catch {
      return false;
    }
  }

  private storeWorkingTreeFileListHeight(section: WorkingTreeFileListSection, height: number): void {
    try {
      localStorage.setItem(`git-khronos.working-tree.${section}-file-list-height`, String(Math.round(height)));
    } catch {
      // Resizing remains active for this session.
    }
  }

  private storeWidth(panel: ResizablePanel, width: number): void {
    try {
      localStorage.setItem(`git-khronos.panel.${panel}.width`, String(width));
    } catch {
      // Resizing remains usable when WebView storage is unavailable.
    }
  }

  private readStoredZoom(): number | null {
    try {
      localStorage.removeItem(LEGACY_ZOOM_PREFERENCE_KEY);
      const stored = localStorage.getItem(ZOOM_PREFERENCE_KEY);
      return stored === null ? null : normalizeZoom(stored);
    } catch {
      return null;
    }
  }

  /** Screen size in CSS pixels; any OS scaling already applied by the web view is not repeated. */
  private measureAutoZoom(): number {
    if (typeof screen === 'undefined') return DEFAULT_ZOOM;
    return automaticZoom(screen.width, screen.height);
  }

  private refreshAutoZoom(): void {
    const next = this.measureAutoZoom();
    if (next !== untracked(this.autoZoom)) this.autoZoom.set(next);
  }

  private readAppTheme(): AppTheme {
    try {
      return normalizeAppTheme(localStorage.getItem('git-khronos.ui.theme'));
    } catch {
      return 'khronos';
    }
  }

  protected setAppTheme(value: unknown): void {
    const theme = normalizeAppTheme(value);
    this.appTheme.set(theme);
    this.applyAppTheme(theme);
    try {
      localStorage.setItem('git-khronos.ui.theme', theme);
    } catch {
      // The selected theme remains active for this session.
    }
  }

  protected toggleAppTheme(): void {
    this.setAppTheme(this.appTheme() === 'khronos' ? 'midnight' : 'khronos');
  }

  protected handleAppThemeKeydown(event: KeyboardEvent, theme: AppTheme): void {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const next = appThemeNavigationValue(theme, event.key as AppThemeNavigationKey);
    this.setAppTheme(next);
    queueMicrotask(() => (event.currentTarget as HTMLElement)
      .closest('[role="radiogroup"]')
      ?.querySelector<HTMLElement>(`[data-app-theme="${next}"]`)
      ?.focus());
  }

  private applyAppTheme(theme: AppTheme): void {
    if (typeof document !== 'undefined') document.documentElement.dataset['theme'] = theme;
  }

  private readWorkingTreeViewMode(): WorkingTreeViewMode {
    try {
      return localStorage.getItem('git-khronos.ui.working-tree-view') === 'tree' ? 'tree' : 'path';
    } catch {
      return 'path';
    }
  }

  private readPullStrategy(): PullStrategy {
    try {
      const value = localStorage.getItem('git-khronos.pull.strategy');
      return value === 'ff-only' || value === 'rebase' ? value : 'merge';
    } catch {
      return 'merge';
    }
  }

  private readUiPreference(preference: string, fallback: boolean): boolean {
    try {
      const value = localStorage.getItem(`git-khronos.ui.${preference}`);
      return value === null ? fallback : value === 'true';
    } catch {
      return fallback;
    }
  }

  private readRecentCommandIds(): string[] {
    try {
      const value = JSON.parse(localStorage.getItem('git-khronos.ui.recent-commands') ?? '[]');
      return Array.isArray(value)
        ? value.filter((id): id is string => typeof id === 'string').slice(0, COMMAND_QUICK_ACTION_LIMIT)
        : [];
    } catch {
      return [];
    }
  }

  private rememberCommand(id: string): void {
    const ids = [id, ...this.recentCommandIds().filter((candidate) => candidate !== id)]
      .slice(0, COMMAND_QUICK_ACTION_LIMIT);
    this.recentCommandIds.set(ids);
    try {
      localStorage.setItem('git-khronos.ui.recent-commands', JSON.stringify(ids));
    } catch {
      // The palette remains fully functional when preference storage is unavailable.
    }
  }

  private readGraphDateFormat(): GraphDateFormat {
    try {
      const value = localStorage.getItem('git-khronos.ui.graph-date-format');
      return value === 'relative' || value === 'iso' ? value : 'compact';
    } catch {
      return 'compact';
    }
  }

  private readAuthorMarkerStyle(): AuthorMarkerStyle {
    try {
      return localStorage.getItem('git-khronos.ui.author-marker-style') === 'color' ? 'color' : 'initials';
    } catch {
      return 'initials';
    }
  }

  private readAutoFetchInterval(): AutoFetchIntervalMinutes {
    try {
      const stored = localStorage.getItem('git-khronos.remote.auto-fetch-minutes');
      if (stored === null) return 5;
      const value = Number(stored) as AutoFetchIntervalMinutes;
      return AUTO_FETCH_INTERVALS.includes(value) ? value : 5;
    } catch {
      return 5;
    }
  }

  private async runAutoFetchCycle(force: boolean): Promise<void> {
    this.cancelAutoFetchTimer();
    const repositoryId = this.git.activeRepositoryId();
    const interval = this.autoFetchIntervalMinutes();
    if (!repositoryId || this.git.incomingRepositoryLinksPending() || this.git.repositoryLinkPolicies()[repositoryId]?.autoFetchPaused || this.git.browserPreview() || (interval === 0 && !force)) return;
    const intervalMs = (interval || 5) * 60_000;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (this.git.busy() || this.git.backgroundFetchBusy()) {
      this.scheduleAutoFetch(Math.min(intervalMs, 30_000));
      return;
    }
    const lastFetch = this.git.backgroundFetchLastAt()[repositoryId] ?? 0;
    const remaining = intervalMs - (Date.now() - lastFetch);
    if (!force && !lastFetch) {
      this.scheduleAutoFetch(intervalMs);
      return;
    }
    if (!force && lastFetch && remaining > 0) {
      this.scheduleAutoFetch(remaining);
      return;
    }
    await this.git.fetchInBackground(repositoryId);
    if (interval > 0) this.scheduleAutoFetch(intervalMs);
  }

  private scheduleAutoFetch(delayMs: number): void {
    if (typeof window === 'undefined') return;
    this.autoFetchTimer = window.setTimeout(
      () => void this.runAutoFetchCycle(true),
      Math.max(1_000, delayMs),
    );
  }

  private cancelAutoFetchTimer(): void {
    if (this.autoFetchTimer === null) return;
    clearTimeout(this.autoFetchTimer);
    this.autoFetchTimer = null;
  }

  private scheduleRepositoryRefresh(repositoryId: string): void {
    this.git.queueRepositoryChangeRefresh(repositoryId);
  }

  private scheduleLiveStatusRefresh(delayMs = LIVE_STATUS_REFRESH_MS): void {
    this.cancelLiveStatusRefresh();
    if (typeof window === 'undefined' || this.git.browserPreview() || !this.git.activeRepositoryId()) return;
    this.liveStatusTimer = window.setTimeout(() => void this.runLiveStatusRefresh(), delayMs);
  }

  private async runLiveStatusRefresh(): Promise<void> {
    this.liveStatusTimer = null;
    if (typeof document !== 'undefined' && document.hidden) return;
    await this.git.refreshStatusInBackground();
    this.scheduleLiveStatusRefresh();
  }

  private cancelLiveStatusRefresh(): void {
    if (this.liveStatusTimer === null) return;
    clearTimeout(this.liveStatusTimer);
    this.liveStatusTimer = null;
  }

  private readTerminalFontFamily(): string {
    try {
      return localStorage.getItem('git-khronos.terminal.font-family')
        ?? '"SFMono-Regular", Consolas, "Liberation Mono", monospace';
    } catch {
      return '"SFMono-Regular", Consolas, "Liberation Mono", monospace';
    }
  }

  private readDiffNumber(preference: string, fallback: number, allowed: number[]): number {
    try {
      const value = Number(localStorage.getItem(`git-khronos.diff.${preference}`));
      return allowed.includes(value) ? value : fallback;
    } catch {
      return fallback;
    }
  }

  private readDiffBoolean(preference: string, fallback: boolean): boolean {
    try {
      const value = localStorage.getItem(`git-khronos.diff.${preference}`);
      return value === null ? fallback : value === 'true';
    } catch {
      return fallback;
    }
  }

  private readDiffViewMode(): DiffViewMode {
    try {
      const value = localStorage.getItem('git-khronos.diff.view-mode');
      return value === 'inline' || value === 'split' ? value : 'hunk';
    } catch {
      return 'hunk';
    }
  }

  private readTerminalNumber(preference: string, fallback: number, allowed: number[]): number {
    try {
      const value = Number(localStorage.getItem(`git-khronos.terminal.${preference}`));
      return allowed.includes(value) ? value : fallback;
    } catch {
      return fallback;
    }
  }

  private readTerminalCursorStyle(): TerminalCursorStyle {
    try {
      const value = localStorage.getItem('git-khronos.terminal.cursor-style');
      return value === 'underline' || value === 'bar' ? value : 'block';
    } catch {
      return 'block';
    }
  }

  private closeToolbarMenus(restoreFocus = false): void {
    this.toolbarOverlays.closeAll(restoreFocus);
  }

  private storeColumnWidth(column: GraphColumn, width: number): void {
    try {
      const key = column === 'graph'
        ? this.graphColumnWidthPreferenceKey(this.compactGraphColumn())
        : this.graphPreferenceKey(`column.${column}.width`);
      localStorage.setItem(key, String(width));
    } catch {
      // Column resizing remains available when WebView storage is unavailable.
    }
  }

  private graphColumnWidthLimits(column: GraphColumn): [number, number] {
    return {
      branch: [75, 800],
      graph: [42, Math.max(800, this.graphMaximumWidth())],
      message: [180, Math.max(GRAPH_MESSAGE_COLUMN_MAX, this.messageColumnWidth())],
      author: [70, 800],
      date: [this.dateColumnContentWidth(), 800],
      sha: [54, 800],
    }[column] as [number, number];
  }

  private columnWidthSignal(column: GraphColumn) {
    return {
      branch: this.branchColumnWidth,
      graph: this.graphColumnWidth,
      message: this.messageColumnWidth,
      author: this.authorColumnWidth,
      date: this.dateColumnWidth,
      sha: this.shaColumnWidth,
    }[column];
  }

  private isGraphColumnVisible(column: GraphColumn): boolean {
    return this.columnVisibilitySignal(column)();
  }

  private defaultGraphColumnVisible(column: GraphColumn): boolean {
    if (!isDefaultGraphColumnVisible(column)) return false;
    if (column !== 'author' && column !== 'date') return true;
    const viewportWidth = this.graphViewportWidth();
    if (viewportWidth > 0) return viewportWidth >= GRAPH_METADATA_MIN_VIEWPORT_WIDTH;
    return typeof window === 'undefined' || window.innerWidth >= WIDE_GRAPH_METADATA_BREAKPOINT;
  }

  private syncDefaultGraphMetadataColumns(): void {
    if (!this.git.repository()) return;
    for (const column of ['author', 'date'] as const) {
      let customized = false;
      try {
        customized = localStorage.getItem(this.graphPreferenceKey(`column.${column}.visible`)) !== null;
      } catch {
        // Keep the in-memory adaptive default when WebView storage is unavailable.
      }
      if (!customized) this.columnVisibilitySignal(column).set(this.defaultGraphColumnVisible(column));
    }
  }

  private columnVisibilitySignal(column: GraphColumn) {
    return {
      branch: this.showBranchColumn,
      graph: this.showGraphColumn,
      message: this.showMessageColumn,
      author: this.showAuthorColumn,
      date: this.showDateColumn,
      sha: this.showShaColumn,
    }[column];
  }

  private loadGraphPreferences(): void {
    if (!this.git.repository()) return;
    this.authorFilter.set(null);
    this.loadReferenceFilters();
    this.loadPinnedBranch();
    this.loadHiddenStashes();
    this.loadRemoteIcons();
    this.loadCollapsedRemoteLocations();
    try {
      this.selectedRemoteName.set(localStorage.getItem(this.graphPreferenceKey('selected-remote')) ?? '');
      const storedOrder = JSON.parse(localStorage.getItem(this.graphPreferenceKey('column.order')) ?? 'null');
      if (
        Array.isArray(storedOrder) &&
        storedOrder.length === DEFAULT_GRAPH_COLUMNS.length &&
        DEFAULT_GRAPH_COLUMNS.every((column) => storedOrder.includes(column))
      ) {
        this.graphColumnOrder.set(storedOrder as GraphColumn[]);
      } else {
        this.graphColumnOrder.set([...DEFAULT_GRAPH_COLUMNS]);
      }
      for (const column of DEFAULT_GRAPH_COLUMNS) {
        this.columnVisibilitySignal(column).set(
          this.readGraphBoolean(`column.${column}.visible`, this.defaultGraphColumnVisible(column)),
        );
      }
      this.smartBranchVisibility.set(this.readGraphBoolean('smart-branch-visibility', false));
      this.compactGraphColumn.set(this.readGraphBoolean('column.graph.compact', false));
      this.showGraphScrollMarkers.set(this.readGraphBoolean('scroll-markers', true));
      this.branchColumnWidth.set(GRAPH_COLUMN_DEFAULT_WIDTHS.branch);
      this.graphColumnWidth.set(graphColumnLayout(this.compactGraphColumn()).defaultWidth);
      this.messageColumnWidth.set(GRAPH_COLUMN_DEFAULT_WIDTHS.message);
      this.messageColumnManuallyResized.set(false);
      this.authorColumnWidth.set(GRAPH_COLUMN_DEFAULT_WIDTHS.author);
      this.dateColumnWidth.set(GRAPH_COLUMN_DEFAULT_WIDTHS.date);
      this.shaColumnWidth.set(GRAPH_COLUMN_DEFAULT_WIDTHS.sha);
      for (const column of DEFAULT_GRAPH_COLUMNS) {
        const preferredKey = column === 'graph'
          ? this.graphColumnWidthPreferenceKey(this.compactGraphColumn())
          : this.graphPreferenceKey(`column.${column}.width`);
        const preferred = localStorage.getItem(preferredKey);
        const legacy = column === 'graph' && !this.compactGraphColumn()
          ? localStorage.getItem(this.graphPreferenceKey('column.graph.width'))
          : null;
        const stored = Number(preferred ?? legacy);
        if (Number.isFinite(stored) && stored > 0) {
          this.columnWidthSignal(column).set(
            column === 'graph'
              ? normalizeGraphColumnWidth(
                  stored,
                  this.compactGraphColumn(),
                  Math.max(MAXIMUM_PERSISTED_GRAPH_COLUMN_WIDTH, this.graphMaximumWidth()),
                )
              : stored,
          );
        }
      }
      this.messageColumnManuallyResized.set(
        localStorage.getItem(this.graphPreferenceKey('column.message.width')) !== null,
      );
    } catch {
      this.selectedRemoteName.set('');
      this.graphColumnOrder.set([...DEFAULT_GRAPH_COLUMNS]);
      this.smartBranchVisibility.set(false);
      this.compactGraphColumn.set(false);
      this.showGraphScrollMarkers.set(true);
      this.messageColumnManuallyResized.set(false);
    }
  }

  private loadRemoteIcons(): void {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(this.graphPreferenceKey('remote-icons')) ?? '{}');
      if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
        this.remoteLocationIcons.set({});
        return;
      }
      this.remoteLocationIcons.set(Object.fromEntries(
        Object.entries(stored).filter(
          (entry): entry is [string, RemoteLocationIcon] => isRemoteLocationIcon(entry[1]),
        ),
      ));
    } catch {
      this.remoteLocationIcons.set({});
    }
  }

  private loadCollapsedRemoteLocations(): void {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(this.graphPreferenceKey('remote-collapsed')) ?? '[]');
      const available = new Set(this.remoteBranchGroups().map((group) => group.name));
      this.collapsedRemoteLocations.set(Array.isArray(stored)
        ? stored.filter((name): name is string => typeof name === 'string' && available.has(name))
        : []);
    } catch {
      this.collapsedRemoteLocations.set([]);
    }
  }

  private storeCollapsedRemoteLocations(): void {
    try {
      localStorage.setItem(this.graphPreferenceKey('remote-collapsed'), JSON.stringify(this.collapsedRemoteLocations()));
    } catch {
      // Remote disclosure state remains available for this session.
    }
  }

  private readGraphBoolean(key: string, fallback: boolean): boolean {
    const value = localStorage.getItem(this.graphPreferenceKey(key));
    return value === null ? fallback : value === 'true';
  }

  private storeGraphColumnOrder(): void {
    try {
      localStorage.setItem(this.graphPreferenceKey('column.order'), JSON.stringify(this.graphColumnOrder()));
    } catch {
      // Column ordering remains available for this session.
    }
  }

  private graphPreferenceKey(setting: string): string {
    return `git-khronos.graph.${encodeURIComponent(this.git.repository()?.path ?? 'default')}.${setting}`;
  }

  private graphColumnWidthPreferenceKey(compact: boolean): string {
    return this.graphPreferenceKey(`column.graph.${compact ? 'compact' : 'expanded'}.width`);
  }

  private loadHiddenStashes(): void {
    try {
      const value = JSON.parse(localStorage.getItem(this.graphPreferenceKey('stash.hidden')) ?? '[]');
      const available = new Set(this.git.repository()?.stashes.map((stash) => stash.oid) ?? []);
      this.hiddenStashOids.set(Array.isArray(value)
        ? value.filter((oid): oid is string => typeof oid === 'string' && available.has(oid))
        : []);
    } catch {
      this.hiddenStashOids.set([]);
    }
  }

  private storeHiddenStashes(): void {
    try {
      localStorage.setItem(this.graphPreferenceKey('stash.hidden'), JSON.stringify(this.hiddenStashOids()));
    } catch {
      // Stash visibility remains available for this session.
    }
  }

  private toggleReferenceFilters(refs: string[], solo: boolean): void {
    if (!refs.length) return;
    this.setSmartBranchVisibility(false);
    const target = solo ? this.soloBranches : this.hiddenBranches;
    (solo ? this.hiddenBranches : this.soloBranches).set([]);
    const current = new Set(target());
    if (refs.every(ref => current.has(ref))) for (const ref of refs) current.delete(ref);
    else for (const ref of refs) current.add(ref);
    target.set([...current]);
    this.storeReferenceFilters();
  }

  private remapReferenceFilters(remap: (ref: string) => string): void {
    let changed = false;
    for (const target of [this.hiddenBranches, this.soloBranches]) {
      const next = target().map(remap);
      if (next.some((ref, index) => ref !== target()[index])) {
        target.set([...new Set(next)]);
        changed = true;
      }
    }
    if (changed) this.storeReferenceFilters();
  }

  private loadReferenceFilters(): void {
    const read = (key: string) => {
      try {
        const value = JSON.parse(localStorage.getItem(this.graphPreferenceKey(key)) ?? 'null');
        if (Array.isArray(value?.refs)) return value.refs.filter((ref: unknown) => typeof ref === 'string');
        if (Array.isArray(value) && value.length) {
          // A legacy short name affected every matching branch. Preserve
          // those choices without assigning the name to just one namespace.
          const names = new Set(value);
          return this.graphBranches().filter(branch => names.has(branch.name)).map(branch => branch.fullName);
        }
      } catch {
        // Invalid stored choices do not affect the other filter.
      }
      return [];
    };
    this.hiddenBranches.set(read('references.hidden'));
    this.soloBranches.set(read('references.solo'));
  }

  private storeReferenceFilters(): void {
    try {
      localStorage.setItem(this.graphPreferenceKey('references.hidden'), JSON.stringify({ refs: this.hiddenBranches() }));
      localStorage.setItem(this.graphPreferenceKey('references.solo'), JSON.stringify({ refs: this.soloBranches() }));
    } catch {
      // Reference filters remain active for this session.
    }
  }

  private loadPinnedBranch(): void {
    try {
      const name = localStorage.getItem(this.graphPreferenceKey('branch.pinned'));
      const exists = this.git.repository()?.branches.some((branch) => !branch.remote && branch.name === name);
      this.pinnedBranch.set(exists ? name : null);
    } catch {
      this.pinnedBranch.set(null);
    }
  }

  private storePinnedBranch(): void {
    try {
      const name = this.pinnedBranch();
      if (name) localStorage.setItem(this.graphPreferenceKey('branch.pinned'), name);
      else localStorage.removeItem(this.graphPreferenceKey('branch.pinned'));
    } catch {
      // The pinned branch remains active for this session.
    }
  }

  private async applyZoom(value: number): Promise<void> {
    const request = ++this.zoomApplication;
    try {
      const { getCurrentWebview } = await import('@tauri-apps/api/webview');
      if (request !== this.zoomApplication) return;
      await getCurrentWebview().setZoom(value / 100);
    } catch {
      // Browser-only previews do not expose a Tauri webview.
    }
  }
}

function filePathMatches(query: string, path: string, previousPath?: string | null): boolean {
  return path.toLocaleLowerCase().includes(query) || !!previousPath?.toLocaleLowerCase().includes(query);
}

function createWorkingTreePathQuery(staged: boolean) {
  return createIncrementalQuery<WorkingTreeEntry>((entry, query) => {
    const status = staged ? entry.indexStatus : entry.worktreeStatus;
    return filePathMatches(query, entry.path, status === 'R' ? entry.previousPath : null);
  });
}

function sortWorkingTreeEntries(entries: WorkingTreeEntry[], ascending: boolean): WorkingTreeEntry[] {
  return [...entries].sort((left, right) => {
    const comparison = compareNaturalNames(left.path, right.path);
    return ascending ? comparison : -comparison;
  });
}

function prepareWorkingTree(entries: WorkingTreeEntry[], ascending: boolean) {
  return prepareFileTree<WorkingTreeEntry, WorkingTreeDisplayRow>(entries, ascending,
    (kind, path, label, depth, entry) => ({ kind, path, label, depth, key: `${kind}:${path}`, entry }));
}

function sortCommitFiles(files: CommitFile[], ascending: boolean): CommitFile[] {
  return [...files].sort((left, right) => {
    const comparison = compareNaturalNames(left.path, right.path);
    return ascending ? comparison : -comparison;
  });
}

function prepareCommitFileTree(files: CommitFile[], ascending: boolean) {
  return prepareFileTree<CommitFile, CommitFileDisplayRow>(files, ascending,
    (kind, path, label, depth, file) => ({ kind, path, label, depth, key: `${kind}:${path}`, file }));
}

function readStoredBoolean(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === 'true';
  } catch {
    return fallback;
  }
}

// Creating Intl formatters is far slower than using them, and history can hold many thousands of commits.
let commitDateFormatters: {
  title: Intl.DateTimeFormat;
  date: Intl.DateTimeFormat;
  time: Intl.DateTimeFormat;
  relative: Intl.RelativeTimeFormat;
} | null = null;

function formatCommitDate(value: string, format: GraphDateFormat, now = Date.now()): CommitDateDisplay {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { primary: '—', secondary: '', title: value };
  const formatters = commitDateFormatters ??= {
    title: new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'long', hourCycle: 'h23' }),
    date: new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' }),
    time: new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    relative: new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'narrow' }),
  };
  const display = (primary: string, secondary: string): CommitDateDisplay => {
    let title: string | undefined;
    return { primary, secondary, get title() { return title ??= formatters.title.format(date); } };
  };
  if (format === 'iso') {
    const iso = date.toISOString();
    return display(iso.slice(0, 10), `${iso.slice(11, 16)} Z`);
  }
  const compactDate = formatters.date.format(date);
  if (format === 'compact') return display(compactDate, formatters.time.format(date));

  const seconds = (date.getTime() - now) / 1_000;
  const absolute = Math.abs(seconds);
  const [amount, unit]: [number, Intl.RelativeTimeFormatUnit] = absolute < 60
    ? [0, 'second']
    : absolute < 3_600
      ? [Math.round(seconds / 60), 'minute']
      : absolute < 86_400
        ? [Math.round(seconds / 3_600), 'hour']
        : absolute < 604_800
          ? [Math.round(seconds / 86_400), 'day']
          : absolute < 2_592_000
            ? [Math.round(seconds / 604_800), 'week']
            : absolute < 31_536_000
              ? [Math.round(seconds / 2_592_000), 'month']
              : [Math.round(seconds / 31_536_000), 'year'];
  return display(formatters.relative.format(amount, unit), compactDate);
}

function graphFilterRef(name: string, remote = false): string {
  return `refs/${remote ? 'remotes' : 'heads'}/${name}`;
}

function shortLabel(oid: string): string {
  return oid.slice(0, 8);
}

function isRemoteLocationIcon(value: unknown): value is RemoteLocationIcon {
  return REMOTE_LOCATION_ICONS.some((option) => option.value === value);
}

function commitMessageBody(message: string): string {
  const newline = message.indexOf('\n');
  return newline < 0 ? '' : message.slice(newline + 1);
}

function parseCoAuthors(body: string): { body: string; authors: CoAuthor[] } {
  const authors: CoAuthor[] = [];
  const content: string[] = [];
  const seen = new Set<string>();
  for (const line of body.split(/\r?\n/)) {
    const match = line.match(/^\s*Co-authored-by:\s*(.+?)\s*<([^<>\s]+@[^<>\s]+)>\s*$/i);
    if (!match) {
      content.push(line);
      continue;
    }
    const email = match[2].trim();
    if (seen.has(email.toLowerCase())) continue;
    seen.add(email.toLowerCase());
    authors.push({ name: match[1].trim(), email });
  }
  return { body: content.join('\n').trim(), authors };
}

export type GraphRowView = ReturnType<AppComponent['graphRowView']>;
export type RecoveryHistoryView = ReturnType<AppComponent['recoveryHistoryView']>;
export type PreferencesDialogView = ReturnType<AppComponent['preferencesDialogView']>;

export type TagCreationView = ReturnType<AppComponent['tagCreationView']>;
export type BranchUpstreamView = ReturnType<AppComponent['branchUpstreamView']>;

export type GraphActionMenuView = ReturnType<AppComponent['graphActionMenuView']>;
export type GraphActionMenuContext = NonNullable<ReturnType<AppComponent['contextMenu']>>;

export type MainMenuView = ReturnType<AppComponent['mainMenuView']>;

export type CommandPaletteActionSources = AppComponent['commandPaletteActionSources'];

export type RevisionInspectorView = AppComponent['revisionInspectorView'];
