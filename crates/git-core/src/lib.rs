#![cfg_attr(test, allow(clippy::unwrap_used))]

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::Component;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Output, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;

mod fetch_refspec_scope;
mod local_fast_forward;
pub use local_fast_forward::fast_forward_local_branch;
mod push_destination;
pub use push_destination::{PushDestinationReview, review_push_destination};

mod configured_tools;
mod discard;
mod file_content;
mod file_statistics;
mod index_rename;
pub use index_rename::{stage_worktree_rename, unstage_index_rename, working_tree_rename_diff};
mod working_tree_summary;
pub use working_tree_summary::{
    WorkingTreeChangeSummary, WorkingTreeSummaries, working_tree_change_summary,
    working_tree_summaries,
};
mod file_tool_model;
mod ignore_rules;
mod original_references;
pub use original_references::delete_original_reference;
#[cfg(unix)]
mod process_pipe;
mod working_file_text;
pub use file_tool_model::{
    FileToolCleanupReview, FileToolLaunchReview, FileToolMergeStageResult,
    FileToolMergeWriteResult, FileToolProcessState, FileToolProcessStatus, FileToolRequest,
    FileToolSideReview, FileToolSource,
};
#[cfg(target_os = "linux")]
mod file_tool_process;
#[cfg(target_os = "linux")]
mod file_tool_snapshots;
#[cfg(target_os = "linux")]
mod file_tools;
#[cfg(target_os = "linux")]
pub use file_tool_process::FileToolProcess;
pub mod draft_recovery;
pub mod draft_recovery_editor;
#[cfg(target_os = "linux")]
pub mod draft_recovery_store;
pub use configured_tools::{ToolArgumentContext, ToolProfile, ToolRole};
#[cfg(target_os = "linux")]
pub use file_tool_snapshots::{FileToolResult, FileToolSnapshotRole, FileToolSnapshots};
#[cfg(target_os = "linux")]
pub use file_tools::{PreparedFileTool, PreparedFileToolCleanup, prepare_file_tool};
mod working_file_edit;
pub use working_file_edit::{
    WORKING_FILE_EDIT_AVAILABLE, WorkingFileEdit, WorkingFileSave, WorkingFileWriteStatus,
    open_working_file_edit,
};
pub use working_file_text::{
    DecodedWorkingText, MAX_WORKING_TEXT_BYTES, WorkingTextEncoding, decode_working_text,
};
mod file_comparison;
mod gitlink_range;
pub use gitlink_range::{GitlinkCommit, GitlinkRangePage, inspect_gitlink_range};
mod file_media;
mod identity_scope;
pub use identity_scope::{
    IdentityScopeReview, IdentityWriteScope, apply_identity_scope_review,
    prepare_identity_scope_review,
};
mod no_lazy_fetch;
mod repository_files;
mod repository_link_inspection;
mod repository_links;
pub use file_comparison::{
    FileComparisonContent, FileComparisonContext, FileComparisonRequest, FileComparisonSide,
    FileComparisonUnavailable, FileComparisonValue, StashContentLayer, read_file_comparison,
};
pub use file_content::{
    FileContent, FileContentKind, FileContentLocation, MAX_FILE_CONTENT_BYTES, read_file_content,
    resolve_working_file_for_reveal,
};
pub use file_media::{
    FileLfsPointer, FileMediaComparison, FileMediaSide, FileMediaState, MAX_PREVIEW_DIMENSION,
    MAX_PREVIEW_PIXELS, RasterMetadata, read_file_media, read_file_media_with_rasters,
};
pub use no_lazy_fetch::{without_lazy_fetch, without_lazy_fetch_cancellable};
pub use repository_files::{
    RepositoryFile, RepositoryFiles, create_repository_file, delete_repository_file,
    repository_files, with_repository_regular_file,
};
pub use repository_link_inspection::{
    RepositoryLinkInspection, RepositoryLinkTargetState, inspect_repository_link,
};
pub use repository_links::{
    RepositoryLink, RepositoryLinkTarget, create_repository_link, parse_repository_link,
    repository_link_remote_identity,
};
mod no_commit_replay;
mod operation_recovery;
mod operation_storage;
mod rebase_resume_comparison;
mod rebase_split;
pub use rebase_split::{RebaseSplitStatus, begin_rebase_split};
mod branch_workflow;
mod commit_cancellation;
pub use commit_cancellation::{COMMIT_CANCELLATION_AVAILABLE, commit_with_cancellation};
mod ci;
mod ci_job_logs;
pub use ci_job_logs::{CiJobLogPreview, load_ci_job_log};
mod git_cancellation;
mod hosted_pull_filters;
mod hosted_pull_templates;
mod hosting;
mod workspace_hosted_reviews;
pub use workspace_hosted_reviews::{
    WorkspaceReviewCard, WorkspaceReviewProvider, WorkspaceReviewRemote, WorkspaceReviewSummary,
    selected_workspace_github_account, workspace_github_reviews, workspace_gitlab_reviews_with,
};
mod issue_branch;
pub use branch_workflow::{
    BranchWorkflowBinding, BranchWorkflowFinishOptions, BranchWorkflowFinishPhase,
    BranchWorkflowFinishPlan, BranchWorkflowFinishStatus, BranchWorkflowFinishTag,
    BranchWorkflowFinishTarget, BranchWorkflowHead, BranchWorkflowKind, BranchWorkflowMergePolicy,
    BranchWorkflowSettings, BranchWorkflowSetup, BranchWorkflowStart, BranchWorkflowState,
    BranchWorkflowTagRequest, BranchWorkflowTopic, abort_branch_workflow_finish,
    acknowledge_branch_workflow_finish, apply_branch_workflow_setup,
    apply_branch_workflow_setup_cancellable, branch_workflow_state,
    branch_workflow_state_cancellable, finish_branch_workflow, load_branch_workflow_finish,
    load_branch_workflow_finish_cancellable, prepare_branch_workflow_finish,
    prepare_branch_workflow_finish_cancellable, prepare_branch_workflow_setup,
    prepare_branch_workflow_setup_cancellable, prepare_branch_workflow_start,
    prepare_branch_workflow_start_cancellable, resume_branch_workflow_finish,
    start_branch_workflow,
};
pub use issue_branch::{IssueBranchReview, create_reviewed_issue_branch};
mod hosted_clone;
pub use hosted_clone::{
    HostedClonePlan, HostedCloneRequest, HostedCloneTransport, execute_hosted_clone,
    prepare_hosted_clone,
};
mod gitlab_clone;
mod hosted_repositories;
pub use gitlab_clone::{
    GitLabClonePlan, GitLabCloneRequest, GitLabProjectInspection, clone_gitlab_plan,
    execute_gitlab_clone_with, inspect_gitlab_project_with, prepare_gitlab_clone_with,
    revalidate_gitlab_clone_with,
};
mod gitlab_forks;
pub use gitlab_forks::{
    GitLabForkImportState, GitLabForkInspection, GitLabForkPage, GitLabForkQuery,
    GitLabForkSelection, GitLabNamespace, GitLabNamespaceInspection, GitLabNamespaceKind,
    GitLabNamespacePage, GitLabNamespaceQuery, GitLabNamespaceSelection, inspect_gitlab_fork_with,
    inspect_gitlab_namespace_with, load_gitlab_fork_page_with, load_gitlab_namespace_page_with,
};
mod gitlab_fork_reconcile;
mod gitlab_fork_remote;
mod gitlab_https;
pub use gitlab_https::note as gitlab_note;
mod gitlab_project_locator;
pub use gitlab_fork_reconcile::reconcile_gitlab_fork_with;
pub use gitlab_fork_remote::{
    GitLabForkRemoteAction, GitLabForkRemotePlan, GitLabForkRemoteRequest, GitLabForkRemoteReview,
    RevalidatedGitLabForkRemote, apply_revalidated_gitlab_fork_remote, prepare_gitlab_fork_remote,
    revalidate_gitlab_fork_remote,
};
pub use gitlab_https::{GitLabForkHttpsTransport, GitLabHttpsTransport};
mod gitlab_fork_dispatch;
pub use gitlab_fork_dispatch::{GitLabForkDispatch, GitLabForkPostReply, GitLabForkWriteTransport};
mod gitlab_fork_record;
pub use gitlab_fork_record::{
    GitLabForkFailure, GitLabForkIntent, GitLabForkPhase, GitLabForkRecord,
};
mod gitlab_fork_plan;
pub use gitlab_fork_plan::{
    GitLabForkPlan, GitLabForkPrepareRequest, GitLabForkPreview, prepare_gitlab_fork_with,
    revalidate_gitlab_fork_with,
};
#[cfg(target_os = "linux")]
mod gitlab_fork_journal;
#[cfg(target_os = "linux")]
pub use gitlab_fork_journal::{
    GitLabForkJournal, GitLabForkJournalEntry, GitLabForkJournalInspection, GitLabForkJournalIssue,
    GitLabForkJournalIssueKind, GitLabForkJournalLease,
};
pub mod gitlab_merge_requests;
mod gitlab_projects;
pub use gitlab_projects::{
    GitLabAccount, GitLabInstance, GitLabProject, GitLabProjectPage, GitLabProjectQuery,
    GitLabProjectScope, GitLabReadTransport, load_gitlab_account_with,
    load_gitlab_project_page_with,
};
mod hosted_fork_remote;
mod hosted_fork_request;
mod hosted_forks;
pub use hosted_fork_remote::{
    HostedForkRemotePlan, HostedForkRemoteReceipt, HostedForkRemoteRequest,
    execute_hosted_fork_remote, prepare_hosted_fork_remote,
};
pub use hosted_fork_request::{
    HostedForkIntent, HostedForkOwner, HostedForkOwnerKind, HostedForkPhase, HostedForkPlan,
    HostedForkRepository, HostedForkRequest, HostedForkStatus, acknowledge_hosted_fork_request,
    archive_hosted_fork_request, execute_hosted_fork, list_hosted_fork_requests,
    load_hosted_fork_request, prepare_hosted_fork, reconcile_hosted_fork,
};
pub use hosted_forks::{
    HostedForkInspection, HostedForkPage, HostedForkQuery, HostedForkSelection,
    inspect_hosted_fork, load_hosted_fork_page,
};
pub use hosted_repositories::{
    HostedAccount, HostedRepository, HostedRepositoryAffiliation, HostedRepositoryDirection,
    HostedRepositoryIdentity, HostedRepositoryInspection, HostedRepositoryPage,
    HostedRepositoryQuery, HostedRepositorySort, HostedRepositoryVisibility,
    inspect_hosted_repository, load_hosted_repository_page,
};
mod hosted_suggestion_apply;
mod hosting_cleanup;
pub mod hosting_issue;
mod hosting_pr_commits;
mod hosting_reviewers;
mod hosting_threads;
mod hosting_writes;
pub use ci::{
    CiProviderId, CiProviderInfo, CiRun, CiRunStatus, CiRunsPage, CiRunsQuery, list_ci_providers,
    load_ci_run_details, load_ci_runs,
};
pub use hosted_pull_filters::{
    HostedFilteredPullPage, HostedPullFilterQuery, HostedPullFilterScope, HostedPullFilters,
    HostedPullMatch, load_hosted_filtered_pull_page,
};
pub use hosted_pull_templates::{
    HostedPullTemplateQuery, HostedPullTemplateResult, HostedPullTemplateSource,
    load_hosted_pull_templates,
};
pub use hosted_suggestion_apply::{
    HostedSuggestionPlan, HostedSuggestionReceipt, HostedSuggestionReview,
    HostedSuggestionSelection, prepare_hosted_suggestion,
};
pub use hosting::{
    CiJob, CiRunDetails, CiRunSelection, CiStep, HostedEntry, HostedInlineCommentPage,
    HostedInlineCommentQuery, HostedReview, HostedReviewDecision, HostedReviewFile,
    HostedReviewHistoryEntry, HostedReviewQuery, HostedReviewSections, HostedReviewStatus,
    HostingPage, HostingQuery, HostingSection, HostingState, load_hosted_inline_comments,
    load_hosted_review, load_hosted_workflow_jobs, load_hosting_page,
};
pub use hosting_pr_commits::{
    HostedCommitRevision, HostedPullCommit, HostedPullCommitPage, HostedPullCommitQuery,
    load_hosted_pull_commits,
};
pub use hosting_reviewers::{
    HostedReviewerKind, HostedReviewerOutcome, HostedReviewerPage, HostedReviewerQuery,
    HostedReviewerSelection, load_hosted_reviewer_page,
};
pub use hosting_threads::{HostedThreadPage, HostedThreadQuery, load_hosted_threads};
pub use hosting_writes::{
    HostedMergeMethod, HostedReviewEvent, HostedWritePlan, HostedWriteReceipt, HostedWriteRequest,
    execute_hosted_write, prepare_hosted_write,
};
mod host_git;
pub use host_git::{host_command, host_environment_overrides};
mod isolated_git;
mod merge_checkout_guard;
mod rerere_config;
mod source_zip;
mod subtree_split;
pub use rerere_config::{
    ConflictReuseChange, ConflictReuseReview, apply_conflict_reuse_change,
    review_conflict_reuse_change,
};
pub use source_zip::export_source_zip;
pub use subtree_split::{SubtreeSplitReview, review_subtree_split, split_subtree};
mod merge_preview;
pub use merge_preview::{MergePreview, MergePreviewRequest, preview_merge};
mod merge_rebase;
pub use merge_rebase::{
    MergeRebasePlan, MergeRebaseRequest, execute_merge_rebase, prepare_merge_rebase,
};
mod previous_branch;
pub use previous_branch::previous_local_branch;
mod patch_exchange;
pub use patch_exchange::{
    PatchRequest, PatchReview, PatchTarget, export_patch, export_revision_patch, import_patch,
    review_patch,
};
mod bundle_exchange;
pub use bundle_exchange::{
    BundleExportRange, BundleRequest, BundleReview, BundleTip, export_bundle,
    export_bundle_with_base, import_bundle, review_bundle, review_bundle_export_range,
};
mod exchange_files;
mod mail_patch;
pub use mail_patch::{
    KernelMailRecipientSuggestions, MailDeliveryEnvelope, MailDeliveryMessage, MailPatchAction,
    MailPatchCommit, MailPatchEntry, MailPatchImportRequest, MailPatchImportReview,
    MailPatchMessagePreview, MailPatchProgress, MailPatchRecipients, MailPatchRequest,
    MailPatchReview, MailPatchWhitespaceReport, MailSmtpTls, MailSmtpTransport, RebaseComparison,
    check_kernel_mail_patches, check_mail_patch_whitespace, compare_mail_patch_revisions,
    compare_rebase_revisions, control_mail_patch, export_mail_patch, export_mail_patch_files,
    import_mail_patch, preview_mail_patch_message, review_mail_delivery_envelope,
    review_mail_patch_export, review_mail_patch_export_with_cover,
    review_mail_patch_export_with_version, review_mail_patch_import, review_mail_patch_submission,
    review_mail_patch_submission_with_notes, suggest_kernel_mail_recipients,
};
#[cfg(unix)]
pub use mail_patch::{PreparedMailDelivery, dry_run_mail_delivery, prepare_mail_delivery};
mod fetch_options;
mod pull_merge_guard;
mod remote_checkout;
pub use remote_checkout::{RemoteCheckoutOutcome, sync_checkout_remote_branch};
mod worktree_actions;
mod worktree_diagnostics;
pub use worktree_diagnostics::{
    WorktreeRegistration, WorktreeRegistrationReview, review_worktree_registrations,
};
mod worktree_prune;
pub use worktree_prune::{
    WorktreeRegistrationPrune, WorktreeRegistrationPruneResult, prune_worktree_registration,
};
mod submodule_review;
pub use submodule_review::{
    SubmoduleConflict, SubmoduleState, SubmoduleStateReview, review_submodule_state,
};
mod submodule_sync;
pub use submodule_sync::{SubmoduleUrlSync, SubmoduleUrlSyncResult, sync_submodule_url};
mod submodule_branch;
pub use submodule_branch::{
    SubmoduleTrackingBranchChange, SubmoduleTrackingBranchResult, set_submodule_tracking_branch,
};
mod submodule_checkout;
pub use submodule_checkout::{
    SubmoduleNestedCheckout, SubmoduleRecordedCheckout, SubmoduleRecordedCheckoutResult,
    checkout_recorded_submodule_commit,
};
mod submodule_deinit;
pub use submodule_deinit::{
    SubmoduleDeinit, SubmoduleDeinitResult, SubmoduleSetting, deinit_submodule,
};
mod submodule_remove;
pub use submodule_remove::{SubmoduleRemoval, SubmoduleRemovalResult, remove_submodule};
mod lfs_checkout;
mod lfs_fetch;
mod lfs_locks;
mod lfs_objects;
mod lfs_prune;
mod lfs_tracking;
pub use fetch_options::{
    FetchHistory, FetchOptions, ShallowHistoryState, fetch_with_options, shallow_history_state,
};
pub use lfs_checkout::{LfsCheckoutPreview, checkout_lfs_object, preview_lfs_checkout};
pub use lfs_fetch::{LfsFetchPreview, fetch_lfs_object, preview_lfs_fetch};
pub use lfs_locks::{LfsLock, LfsLocks, lfs_locks, lock_lfs_file, unlock_lfs_file};
pub use lfs_objects::{LfsObjectFile, LfsObjects, lfs_objects};
pub use lfs_prune::{LfsPruneObject, LfsPrunePreview, preview_lfs_prune, prune_lfs_objects};
pub use lfs_tracking::{
    LfsAttribute, LfsFileAttributes, LfsTrackingPattern, LfsTrackingRules, lfs_file_attributes,
    lfs_tracking_rules, untrack_lfs_pattern,
};
pub use operation_recovery::{
    OperationRecovery, ResetPlan, ResetPreview, delete_operation_recovery, execute_reset,
    operation_recoveries, prepare_reset, preserve_operation, restore_operation_branch,
};
pub use worktree_actions::{WorktreeMove, WorktreeRepair, move_worktree, repair_worktree};
mod commit_file_moves;
mod commit_template;
mod git_failure_hints;
mod history_walk;
mod integrity;
pub use integrity::collect_without_pruning;
mod unstaged_moves;
pub use integrity::{IntegrityReport, inspect_integrity};
mod branch_comparison;
mod reference_actions;
pub use branch_comparison::{BranchComparison, ComparedCommit, compare_branches};
mod reference_rename;
pub use reference_rename::{RemoteTagLease, rename_remote_branch, rename_tag};
mod stash_file_restore;
mod stash_options;
mod stash_overlap;
pub use stash_file_restore::apply_stashed_file;
pub use stash_options::{
    StashOptions, apply_stash_with_index, create_branch_from_stash, stash_and_checkout,
    stash_with_options, stash_with_options_reviewed,
};
pub use stash_overlap::{StashOverlapReview, review_stash_overlap};
#[cfg(test)]
mod branch_comparison_tests;
#[cfg(all(test, unix))]
mod literal_file_tests;
#[cfg(test)]
mod no_commit_replay_tests;
#[cfg(test)]
mod ordered_revert_tests;
#[cfg(test)]
mod rebase_split_tests;
#[cfg(test)]
mod reference_actions_tests;
#[cfg(test)]
mod reference_rename_tests;
#[cfg(test)]
mod selected_rebase_tests;
#[cfg(test)]
mod stash_file_restore_tests;
#[cfg(all(test, unix))]
mod transport_stderr_tests;
pub use reference_actions::{
    configure_remote_urls, create_signed_tag, delete_local_tag, preserve_reference,
    remote_tag_object, set_remote_push_url, transport_reference, verify_tag,
};
pub mod authentication;
pub mod backfill;
pub mod commit_notes;
pub mod content_search;
pub mod file_move;
pub mod history_search;
pub mod porcelain_reports;
pub mod revision_reports;
pub use discard::{
    DiscardPlan, DiscardPreview, DiscardRecoveryInfo, StashHunkSelection, delete_discard_recovery,
    delete_discard_recovery_reviewed, discard_plan_fingerprint, discarded_change_recoveries,
    execute_discard, prepare_discard, prepare_partial_discard,
    prepare_partial_discard_with_preview, recover_discarded_changes,
    recover_discarded_changes_reviewed, stash_reviewed_hunk, stash_reviewed_hunks,
};
#[cfg(target_os = "linux")]
pub use discard::{
    MixedStashHunkFile, MixedStashHunkPlan, MixedStashHunkSelection, MixedStashHunkSide,
    prepare_mixed_stash_hunks, stash_prepared_mixed_hunks,
};

pub const MINIMUM_GIT_VERSION: &str = "2.39.0";
const EMPTY_TREE_OID: &str = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const EMPTY_TREE_SHA256_OID: &str =
    "6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321";
const MAX_REFLOG_OUTPUT_BYTES: usize = 2 * 1024 * 1024;
const MAX_TAG_DETAILS_OUTPUT_BYTES: usize = 64 * 1024;

#[derive(Clone, Default)]
pub struct CancellationToken(Arc<AtomicBool>);

impl CancellationToken {
    pub fn cancel(&self) {
        self.0.store(true, Ordering::Release);
    }

    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::Acquire)
    }
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SystemGitInfo {
    pub version: Option<String>,
    pub supported: bool,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryData {
    pub name: String,
    pub path: String,
    pub identity: GitIdentity,
    pub signing: SigningInfo,
    pub head_oid: Option<String>,
    pub status: RepositoryStatus,
    pub remotes: Vec<Remote>,
    pub branches: Vec<Branch>,
    pub stashes: Vec<StashEntry>,
    pub tags: Vec<Tag>,
    pub worktrees: Vec<Worktree>,
    pub submodules: Vec<Submodule>,
    pub lfs: LfsInfo,
    pub sparse_checkout: SparseCheckoutInfo,
    pub commit_template: Option<String>,
    pub commit_template_error: Option<AppError>,
    pub commits: Vec<CommitSummary>,
    pub history_truncated: bool,
    /// Bare repositories have no working tree; working-tree actions are unavailable.
    pub bare: bool,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct LfsInfo {
    pub enabled: bool,
    /// No positive LFS settings were found before discovery failed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub enablement_unknown: Option<bool>,
    pub available: bool,
    /// The startup snapshot deliberately deferred the executable check.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub availability_unchecked: Option<bool>,
    pub version: Option<String>,
    pub tracked_files: Option<usize>,
    /// Entries Git LFS did not report as full objects in the working tree.
    pub pointer_files: Option<usize>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SparseCheckoutInfo {
    pub enabled: bool,
    pub cone_mode: bool,
    pub sparse_index: bool,
    pub paths: Vec<String>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ReflogEntry {
    pub oid: String,
    pub selector: String,
    pub subject: String,
    pub author_name: String,
    pub author_email: String,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ReflogPage {
    pub entries: Vec<ReflogEntry>,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Remote {
    pub name: String,
    pub fetch_url: String,
    pub push_url: String,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct GitIdentity {
    pub name: Option<String>,
    pub email: Option<String>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SigningInfo {
    pub enabled: bool,
    pub format: String,
    pub key: Option<String>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SigningDiagnostic {
    pub available: bool,
    pub program: String,
    pub format: String,
    pub key_configured: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Submodule {
    pub name: String,
    pub path: String,
    pub absolute_path: String,
    pub url: String,
    pub oid: Option<String>,
    pub head_oid: Option<String>,
    pub initialized: bool,
    pub out_of_sync: bool,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Worktree {
    pub path: String,
    pub oid: String,
    pub branch: Option<String>,
    pub current: bool,
    pub locked: bool,
    pub lock_reason: Option<String>,
    pub prunable: bool,
    pub status_loaded: bool,
    pub changes: usize,
    pub ahead: usize,
    pub behind: usize,
}

#[derive(Debug, Clone, Default, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryStatus {
    pub branch: Option<String>,
    pub ahead: usize,
    pub behind: usize,
    pub staged: usize,
    pub unstaged: usize,
    pub untracked: usize,
    pub conflicted: usize,
    /// Observed Git operations. Empty means idle; null supports older snapshot producers.
    /// Multiple operations may coexist. Bisect is orthogonal.
    pub operations: Option<Vec<RepositoryOperation>>,
    /// @deprecated Read operations instead.
    pub merge_in_progress: bool,
    /// @deprecated Read operations instead.
    pub history_operation: Option<String>,
    /// @deprecated Read the replay operation's noCommit instead.
    pub history_no_commit: bool,
    /// @deprecated Read operations instead.
    pub rebase_in_progress: bool,
    /// @deprecated Read the rebase operation's editStopped instead.
    pub rebase_edit_stopped: bool,
    /// @deprecated Read the rebase operation's split instead.
    pub rebase_split: Option<RebaseSplitStatus>,
    /// @deprecated Read operations instead.
    pub mail_patch_in_progress: bool,
    pub bisect_in_progress: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bisect_candidate: Option<BisectCandidate>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bisect_result: Option<BisectResult>,
    /// This read intentionally omitted file discovery; zero is not a clean result.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub files_unscanned: Option<bool>,
    pub entry_count: usize,
    pub entries_truncated: bool,
    pub entries: Vec<WorkingTreeEntry>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum RepositoryOperation {
    Merge,
    Rebase {
        #[serde(rename = "editStopped")]
        edit_stopped: bool,
        split: Option<RebaseSplitStatus>,
    },
    CherryPick {
        #[serde(rename = "noCommit")]
        no_commit: bool,
    },
    Revert {
        #[serde(rename = "noCommit")]
        no_commit: bool,
    },
    MailPatch,
}

impl RepositoryStatus {
    fn with_operations(operations: Vec<RepositoryOperation>, bisect: bool) -> Self {
        let mut status = Self {
            bisect_in_progress: bisect,
            ..Self::default()
        };
        for operation in &operations {
            match operation {
                RepositoryOperation::Merge => status.merge_in_progress = true,
                RepositoryOperation::Rebase {
                    edit_stopped,
                    split,
                } => {
                    status.rebase_in_progress = true;
                    status.rebase_edit_stopped = *edit_stopped;
                    status.rebase_split = split.clone();
                }
                RepositoryOperation::CherryPick { no_commit } => {
                    status.history_operation = Some("cherry-pick".into());
                    status.history_no_commit = *no_commit;
                }
                RepositoryOperation::Revert { no_commit } => {
                    status.history_operation = Some("revert".into());
                    status.history_no_commit = *no_commit;
                }
                RepositoryOperation::MailPatch => status.mail_patch_in_progress = true,
            }
        }
        status.operations = Some(operations);
        status
    }
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct WorkingTreeEntry {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub previous_path: Option<String>,
    pub index_status: String,
    pub worktree_status: String,
    pub conflicted: bool,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct UpstreamTarget {
    pub remote: String,
    pub branch: String,
    pub tracking_ref: String,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Branch {
    pub full_name: String,
    pub name: String,
    pub oid: String,
    pub current: bool,
    pub remote: bool,
    pub upstream: Option<String>,
    pub upstream_target: Option<UpstreamTarget>,
    pub tracking: Option<String>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct StashEntry {
    pub reference: String,
    pub oid: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    pub full_name: String,
    pub name: String,
    pub oid: String,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct TagDetails {
    pub name: String,
    pub oid: String,
    pub annotated: bool,
    pub message: Option<String>,
    pub tagger_name: Option<String>,
    pub tagger_email: Option<String>,
    pub tagged_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CommitSummary {
    pub oid: String,
    pub parents: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shallow_boundary: Option<bool>,
    pub author_name: String,
    pub author_email: String,
    pub authored_at: String,
    pub subject: String,
    pub description: String,
    pub decorations: Vec<String>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CommitHistoryPage {
    pub commits: Vec<CommitSummary>,
    pub history_truncated: bool,
}

/// Incremental history state used by the desktop to avoid increasingly
/// expensive `git log --skip=N` traversals in very large repositories.
///
/// Pages are produced in-process by a gitoxide-backed walk when the repository
/// can be opened that way, falling back to `git log` over a frontier otherwise.
#[derive(Default)]
pub struct CommitHistoryCursor {
    emitted: HashSet<String>,
    frontier: Vec<String>,
    walk: Option<history_walk::HistoryWalk>,
    stashes: Vec<StashEntry>,
    reset_failure: Option<AppError>,
    show_checkpoints: bool,
}

impl CommitHistoryCursor {
    pub fn reset(&mut self, path: &Path, initial: &[CommitSummary]) -> Result<(), AppError> {
        self.reset_with_checkpoint_visibility(path, initial, false)
    }

    pub fn reset_with_checkpoint_visibility(
        &mut self,
        path: &Path,
        initial: &[CommitSummary],
        show_checkpoints: bool,
    ) -> Result<(), AppError> {
        self.reset_with_stashes(path, initial, show_checkpoints, None)
    }

    /// The published first page and its native cursor must identify stash
    /// commits from the same observation, even if the stash reflog changes
    /// externally before the cursor is seeded.
    pub fn reset_from_snapshot(
        &mut self,
        path: &Path,
        data: &RepositoryData,
        show_checkpoints: bool,
    ) -> Result<(), AppError> {
        self.reset_with_stashes(path, &data.commits, show_checkpoints, Some(&data.stashes))
    }

    fn reset_with_stashes(
        &mut self,
        path: &Path,
        initial: &[CommitSummary],
        show_checkpoints: bool,
        snapshot_stashes: Option<&[StashEntry]>,
    ) -> Result<(), AppError> {
        // Reset may clear the old frontier before a metadata read fails. An
        // empty, partially initialized cursor must never mean complete history.
        self.show_checkpoints = show_checkpoints;
        let result = self.reset_inner(path, initial, snapshot_stashes);
        self.reset_failure = result.as_ref().err().cloned();
        result
    }

    fn reset_inner(
        &mut self,
        path: &Path,
        initial: &[CommitSummary],
        snapshot_stashes: Option<&[StashEntry]>,
    ) -> Result<(), AppError> {
        self.emitted = initial.iter().map(|commit| commit.oid.clone()).collect();
        self.frontier.clear();
        self.stashes.clear();
        // Reusing the open repository keeps its loaded pack indexes and
        // object cache warm across refreshes of the same repository.
        let reusable = self.walk.take().filter(|walk| walk.can_reuse_for(path));

        if let Some(mut walk) = reusable.or_else(|| history_walk::HistoryWalk::open(path)) {
            let mut args = vec!["log", "--no-walk"];
            add_history_format_arguments(&mut args, self.show_checkpoints);
            add_history_ref_arguments(&mut args, self.show_checkpoints);
            let tips = read_commits_with_arguments(path, &args)?;
            self.stashes = match snapshot_stashes {
                Some(stashes) => stashes.to_vec(),
                None => read_stashes(path)?,
            };
            let stash_oids = self
                .stashes
                .iter()
                .map(|stash| stash.oid.clone())
                .collect::<Vec<_>>();
            if walk.reset(&tips, initial, &stash_oids).is_ok() {
                self.walk = Some(walk);
                return Ok(());
            }
        }

        self.reset_git_frontier(path, initial)
    }

    fn reset_git_frontier(
        &mut self,
        path: &Path,
        initial: &[CommitSummary],
    ) -> Result<(), AppError> {
        let mut args = vec!["rev-list", "--no-walk"];
        add_history_ref_arguments(&mut args, self.show_checkpoints);
        let tips = run_git(path, &args)?;
        ensure_success("prepare incremental commit history", &tips)?;
        let mut queued = HashSet::new();
        for oid in String::from_utf8_lossy(&tips.stdout)
            .lines()
            .map(str::trim)
            .filter(|oid| !oid.is_empty())
            .chain(
                initial
                    .iter()
                    .flat_map(|commit| commit.parents.iter().map(String::as_str)),
            )
        {
            if !self.emitted.contains(oid) && queued.insert(oid.to_owned()) {
                self.frontier.push(oid.to_owned());
            }
        }
        Ok(())
    }

    pub fn next_page(&mut self, path: &Path, limit: usize) -> Result<CommitHistoryPage, AppError> {
        if let Some(error) = &self.reset_failure {
            return Err(error.clone());
        }
        if let Some(walk) = self.walk.as_mut() {
            let commits = walk.next_page(limit)?;
            return Ok(CommitHistoryPage {
                commits: normalize_stash_history(commits, &self.stashes),
                history_truncated: walk.has_more(),
            });
        }

        let mut commits = Vec::with_capacity(limit);
        while commits.len() < limit && !self.frontier.is_empty() {
            let remaining = limit - commits.len();
            let batch = read_commits_from_revisions(
                path,
                remaining,
                &self.frontier,
                self.show_checkpoints,
            )?;
            if batch.is_empty() {
                self.frontier.clear();
                break;
            }

            let returned = batch
                .iter()
                .map(|commit| commit.oid.clone())
                .collect::<HashSet<_>>();
            self.frontier.retain(|oid| !returned.contains(oid));
            let mut queued = self.frontier.iter().cloned().collect::<HashSet<_>>();

            for commit in batch {
                let is_new = self.emitted.insert(commit.oid.clone());
                for parent in &commit.parents {
                    if !self.emitted.contains(parent)
                        && !returned.contains(parent)
                        && queued.insert(parent.clone())
                    {
                        self.frontier.push(parent.clone());
                    }
                }
                if is_new {
                    commits.push(commit);
                }
            }
            self.frontier.retain(|oid| !self.emitted.contains(oid));
        }

        let stashes = read_stashes(path)?;
        let commits = normalize_stash_history(commits, &stashes);
        Ok(CommitHistoryPage {
            commits,
            history_truncated: !self.frontier.is_empty(),
        })
    }
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct TrackedFileSearch {
    pub paths: Vec<String>,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CommitFile {
    pub status: String,
    pub path: String,
    pub previous_path: Option<String>,
    pub additions: Option<usize>,
    pub deletions: Option<usize>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CommitDetails {
    pub oid: String,
    pub message: String,
    pub signature: CommitSignature,
    pub files: Vec<CommitFile>,
    pub files_truncated: bool,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CommitSignature {
    pub status: String,
    pub signer: Option<String>,
    pub key: Option<String>,
    pub fingerprint: Option<String>,
    pub trust: Option<String>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CommitComparison {
    pub base_oid: String,
    pub target_oid: String,
    pub working_tree: bool,
    pub files: Vec<CommitFile>,
    pub line_totals_partial: bool,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct InteractiveRebaseCommit {
    pub oid: String,
    pub author_name: String,
    pub author_email: String,
    pub subject: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct InteractiveRebasePlan {
    pub source: String,
    pub target: String,
    pub base: String,
    pub tips: InteractiveRebaseTips,
    pub commits: Vec<InteractiveRebaseCommit>,
    pub remote_reachable_oids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InteractiveRebaseTips {
    pub source_oid: String,
    pub target_oid: String,
}

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct InteractiveRebaseStep {
    pub oid: String,
    pub action: String,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CommitFileDiff {
    pub oid: String,
    pub path: String,
    pub patch: String,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct WorkingTreeFileDiff {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub previous_path: Option<String>,
    pub staged: bool,
    pub patch: String,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FileHistoryEntry {
    pub oid: String,
    pub author_name: String,
    pub author_email: String,
    pub authored_at: String,
    pub subject: String,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FileBlameLine {
    pub line_number: usize,
    pub oid: String,
    pub author_name: String,
    pub author_email: String,
    pub authored_at: i64,
    pub summary: String,
    pub text: String,
    pub path: Option<String>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FileBlamePage {
    pub lines: Vec<FileBlameLine>,
    pub next_line: Option<usize>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ConflictDetails {
    pub path: String,
    pub ancestor: Option<String>,
    pub current: Option<String>,
    pub incoming: Option<String>,
    pub output: Option<String>,
    pub binary: bool,
    pub truncated: bool,
    pub state: String,
    pub editable: bool,
    pub current_exists: bool,
    pub incoming_exists: bool,
    pub submodule: bool,
}

#[derive(Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ConflictReuseSettings {
    pub enabled: Option<bool>,
    pub auto_update: bool,
}

/// Read effective Git configuration without invoking rerere or opening its cache.
pub fn conflict_reuse_settings(path: &Path) -> Result<ConflictReuseSettings, AppError> {
    git_cancellation::inspect_within(std::time::Duration::from_secs(3), || {
        let config_bool = |key| match run_git_with_stdout_limit(
            path,
            &["config", "--type=bool", "--get", key],
            32,
        )? {
            (output, false) if output.status.success() && output.stdout == b"true\n" => {
                Ok(Some(true))
            }
            (output, false) if output.status.success() && output.stdout == b"false\n" => {
                Ok(Some(false))
            }
            (output, false)
                if output.status.code() == Some(1)
                    && output.stdout.is_empty()
                    && output.stderr.is_empty() =>
            {
                Ok(None)
            }
            _ => Err(AppError::new(
                "conflictReuseSettingsUnavailable",
                "Git could not read the conflict reuse settings.",
                Some("Check that rerere.enabled and rerere.autoupdate are valid Git booleans."),
            )),
        };
        Ok(ConflictReuseSettings {
            enabled: config_bool("rerere.enabled")?,
            auto_update: config_bool("rerere.autoupdate")?.unwrap_or(false),
        })
    })
}

// Keep previews comfortably below the payload size that can monopolize a
// WebView frame once each diff line becomes interactive DOM. Git is stopped as
// soon as this bound is crossed, so generated files do not consume unbounded
// native memory either.
const MAX_FILE_DIFF_BYTES: usize = 256_000;
// Commit selection is latency-sensitive: the resulting metadata is serialized
// through Tauri and immediately feeds several Angular views. Keep pathological
// root/generated commits from turning one click into a multi-megabyte UI update.
const MAX_COMMIT_DETAILS_BYTES: usize = 256_000;
const MAX_COMMIT_MESSAGE_BYTES: usize = 256_000;
const MAX_FILE_HISTORY_BYTES: usize = 2 * 1024 * 1024;
const MAX_INTERACTIVE_REBASE_COMMITS: usize = 500;
const MAX_INTERACTIVE_REBASE_BYTES: usize = 2 * 1024 * 1024;
const MAX_COMMIT_FILES: usize = 300;
const COMMIT_RENAME_LIMIT: usize = 200;
const MAX_TRACKED_FILE_SEARCH_BYTES: usize = 1_000_000;
// Unicode queries cannot use Git's ASCII-only case-insensitive pathspec.
// Bound the raw path inventory independently of the result list.
const MAX_UNICODE_FILE_SEARCH_BYTES: usize = 16 * 1024 * 1024;
const TRACKED_FILE_SEARCH_BUDGET: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, Serialize, Deserialize, thiserror::Error, specta::Type)]
#[serde(rename_all = "camelCase")]
#[error("{message}")]
pub struct AppError {
    pub kind: String,
    pub message: String,
    pub hint: Option<String>,
}

impl AppError {
    fn new(kind: &str, message: impl Into<String>, hint: Option<&str>) -> Self {
        Self {
            kind: kind.to_owned(),
            message: message.into(),
            hint: hint.map(str::to_owned),
        }
    }

    fn git_failure(operation: &str, output: &Output) -> Self {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let redacted = redact_url_credentials(stderr.trim());
        let detail = redacted.trim();
        let message = if detail.is_empty() {
            format!("Git could not {operation} (exit code {}).", output.status)
        } else {
            detail.to_owned()
        };
        Self::new(
            "gitFailure",
            message,
            Some(git_failure_hints::recovery_hint(detail)),
        )
    }
}

pub fn detect_git() -> SystemGitInfo {
    let output = host_git::command().arg("--version").output();
    let Some(version) = output
        .ok()
        .filter(|result| result.status.success())
        .and_then(|result| parse_git_version(&result.stdout))
    else {
        return SystemGitInfo {
            version: None,
            supported: false,
        };
    };

    SystemGitInfo {
        supported: version_at_least(&version, MINIMUM_GIT_VERSION),
        version: Some(version),
    }
}

pub fn resolve_repository(path: &Path) -> Result<PathBuf, AppError> {
    if !path.exists() {
        return Err(AppError::new(
            "pathNotFound",
            "That path no longer exists.",
            Some("Choose an existing Git working tree."),
        ));
    }

    let output = run_git(path, &["rev-parse", "--show-toplevel"])?;
    if !output.status.success() {
        let error = classify_open_failure(path, &output);
        if error.kind == "bareRepositoryUnsupported"
            && let Some(bare) = explicit_bare_repository_root(path)
        {
            return Ok(bare);
        }
        return Err(error);
    }
    git_absolute_path(&output.stdout)?
        .canonicalize()
        .map_err(|error| {
            AppError::new(
                "invalidRepositoryPath",
                format!("Could not resolve the repository path: {error}"),
                None,
            )
        })
}

/// Resolve an explicitly chosen checkout without opening it, reading status,
/// or treating a subdirectory as consent to map its containing checkout.
pub fn resolve_workspace_layout_checkout(
    path: &Path,
    cancellation: &CancellationToken,
) -> Result<PathBuf, AppError> {
    let invalid = || {
        AppError::new(
            "workspaceLayoutFolder",
            "Choose the root folder of an existing local Git checkout.",
            None,
        )
    };
    if !path.is_absolute() || path.as_os_str().len() > 16 * 1024 {
        return Err(invalid());
    }
    without_lazy_fetch_cancellable(cancellation, || {
        git_cancellation::inspect_within(Duration::from_secs(3), || {
            git_cancellation::inspection_checkpoint()?;
            let chosen = path.canonicalize().map_err(|_| invalid())?;
            if !chosen.is_dir() {
                return Err(invalid());
            }
            let root = resolve_repository(&chosen)?;
            git_cancellation::inspection_checkpoint()?;
            if root != chosen {
                return Err(invalid());
            }
            Ok(root)
        })
    })
}

/// Git writes one raw pathname followed by a line terminator. Whitespace in
/// the pathname itself is filesystem data, even if it ends in a line break.
fn git_absolute_path(stdout: &[u8]) -> Result<&Path, AppError> {
    let path = stdout.strip_suffix(b"\n").and_then(|field| {
        #[cfg(windows)]
        let field = field.strip_suffix(b"\r").unwrap_or(field);
        let path = Path::new(std::str::from_utf8(field).ok()?);
        (path.is_absolute() && !field.contains(&0)).then_some(path)
    });
    path.ok_or_else(|| {
        AppError::new(
            "invalidRepositoryPath",
            "Git did not return an absolute path that Git Khronos can represent.",
            None,
        )
    })
}

/// Accepts `path` as a read-only bare repository only when it is the
/// repository directory itself. The explicit `GIT_DIR` form keeps working
/// under `safe.bareRepository=explicit`, which refuses implicit discovery.
fn explicit_bare_repository_root(path: &Path) -> Option<PathBuf> {
    let root = path.canonicalize().ok()?;
    let output = git_in(&root)
        .arg("--git-dir")
        .arg(&root)
        .args(["rev-parse", "--is-bare-repository", "--absolute-git-dir"])
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("LC_ALL", "C")
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let stdout = output.stdout.as_slice();
    let git_dir = stdout
        .strip_prefix(b"true\n")
        .or_else(|| stdout.strip_prefix(b"true\r\n"))?;
    if git_absolute_path(git_dir).ok()?.canonicalize().ok()? != root {
        return None;
    }
    remember_explicit_bare_repository(&root);
    Some(root)
}

/// Explains repository shapes Git Khronos cannot open as a working tree,
/// keeping Git's own wording as the detail.
fn classify_open_failure(path: &Path, output: &Output) -> AppError {
    let mut error = AppError::git_failure("open this repository", output);
    let detail = error.message.to_ascii_lowercase();
    let (kind, summary, hint) = if detail.contains("must be run in a work tree")
        || detail.contains("cannot use bare repository")
    {
        if path.components().any(|part| part.as_os_str() == ".git") {
            (
                "repositoryDataFolder",
                "This folder is Git's internal repository data, not the project's working tree.",
                "Open the project folder that contains this .git folder.",
            )
        } else {
            (
                "bareRepositoryUnsupported",
                "This folder belongs to a bare repository but is not its top-level folder.",
                "Open the bare repository folder itself (often named project.git) to browse it read-only. Nothing was changed.",
            )
        }
    } else if detail.contains("unknown repository extension")
        || detail.contains("expected git repo version")
    {
        (
            "unsupportedRepositoryFormat",
            "This repository uses a format that the installed Git does not support.",
            "Update Git, or use the tool that created the repository. Nothing was changed.",
        )
    } else if detail.contains("dubious ownership") {
        (
            "untrustedRepositoryOwner",
            "Git refused this repository because another user owns it.",
            "Check who owns the folder. Only if you trust it, add it to safe.directory with local Git, then open it again.",
        )
    } else {
        return error;
    };
    error.kind = kind.to_owned();
    error.message = format!("{summary} Git reported: {}", error.message);
    error.hint = Some(hint.to_owned());
    error
}

pub struct RepositoryWatchPaths {
    pub non_recursive: Vec<PathBuf>,
    pub recursive: Vec<PathBuf>,
}

fn repository_metadata_roots(path: &Path) -> Result<Vec<PathBuf>, AppError> {
    // Startup usually needs both locations. The two values are raw lines;
    // fall back to one query per path when a literal newline makes them ambiguous.
    if let Ok(output) = run_git(
        path,
        &[
            "rev-parse",
            "--path-format=absolute",
            "--absolute-git-dir",
            "--git-common-dir",
        ],
    ) && output.status.success()
    {
        let mut fields = output.stdout.split_inclusive(|byte| *byte == b'\n');
        if let (Some(private), Some(common), None) = (fields.next(), fields.next(), fields.next())
            && let (Ok(private), Ok(common)) =
                (git_absolute_path(private), git_absolute_path(common))
        {
            return Ok(if private == common {
                vec![private.to_path_buf()]
            } else {
                vec![private.to_path_buf(), common.to_path_buf()]
            });
        }
    }

    let mut roots = Vec::with_capacity(2);
    for args in [
        ["rev-parse", "--absolute-git-dir"].as_slice(),
        ["rev-parse", "--path-format=absolute", "--git-common-dir"].as_slice(),
    ] {
        let output = run_git(path, args)?;
        ensure_success("locate Git repository metadata", &output)?;
        let metadata = git_absolute_path(&output.stdout)?;
        if !roots.iter().any(|root| root == metadata) {
            roots.push(metadata.to_path_buf());
        }
    }
    Ok(roots)
}

pub fn repository_watch_paths(path: &Path) -> Result<RepositoryWatchPaths, AppError> {
    let mut metadata_roots = repository_metadata_roots(path)?;
    let mut recursive = Vec::new();
    if let Some(common_dir) = metadata_roots.last() {
        for relative in ["refs", "worktrees"] {
            let candidate = common_dir.join(relative);
            if candidate.is_dir() {
                recursive.push(candidate);
            }
        }
    }
    // Git atomically replaces tables.list within each stack rather than
    // changing its parent metadata root. Linked checkouts can have a
    // private reftable stack in addition to the common one.
    let reftables: Vec<_> = metadata_roots
        .iter()
        .map(|root| root.join("reftable"))
        .filter(|path| fs::symlink_metadata(path).is_ok_and(|entry| entry.is_dir()))
        .collect();
    metadata_roots.extend(reftables);
    Ok(RepositoryWatchPaths {
        non_recursive: metadata_roots,
        recursive,
    })
}

pub fn clone_repository(
    remote: &str,
    parent: &Path,
    folder: &str,
    branch: Option<&str>,
    depth: Option<u32>,
) -> Result<PathBuf, AppError> {
    clone_repository_with_submodules(remote, parent, folder, branch, depth, false)
}

/// Clones like [`clone_repository`]; `recurse_submodules` asks Git to initialize
/// and clone every submodule recursively, recording `submodule.active=.`.
pub fn clone_repository_with_submodules(
    remote: &str,
    parent: &Path,
    folder: &str,
    branch: Option<&str>,
    depth: Option<u32>,
    recurse_submodules: bool,
) -> Result<PathBuf, AppError> {
    clone_repository_with_options(
        remote,
        parent,
        folder,
        &CloneOptions {
            branch,
            depth,
            recurse_submodules,
            ..CloneOptions::default()
        },
    )
}

#[derive(Default)]
pub struct CloneOptions<'a> {
    pub branch: Option<&'a str>,
    pub depth: Option<u32>,
    pub recurse_submodules: bool,
    pub sparse_directories: Option<&'a [String]>,
    pub defer_blobs: bool,
}

fn validate_large_clone_options(
    recurse_submodules: bool,
    sparse_directories: Option<&[String]>,
    defer_blobs: bool,
) -> Result<Option<Vec<String>>, AppError> {
    if recurse_submodules && (sparse_directories.is_some() || defer_blobs) {
        return Err(AppError::new(
            "incompatibleCloneOptions",
            "Clone submodules separately when using sparse or partial clone.",
            None,
        ));
    }
    sparse_directories
        .map(normalize_sparse_directories)
        .transpose()
}

pub fn clone_repository_with_options(
    remote: &str,
    parent: &Path,
    folder: &str,
    options: &CloneOptions<'_>,
) -> Result<PathBuf, AppError> {
    let CloneOptions {
        branch,
        depth,
        recurse_submodules,
        sparse_directories,
        defer_blobs,
    } = *options;
    validate_parent_directory(parent)?;
    validate_folder_name(folder)?;
    let sparse_directories =
        validate_large_clone_options(recurse_submodules, sparse_directories, defer_blobs)?;
    let remote = remote.trim();
    if remote.is_empty()
        || remote.starts_with('-')
        || remote.chars().any(|char| matches!(char, '\n' | '\r'))
    {
        return Err(AppError::new(
            "invalidRemote",
            "Enter a valid repository URL or local repository path.",
            None,
        ));
    }
    if let Some(branch) = branch.filter(|value| !value.is_empty()) {
        validate_branch_name(parent, branch)?;
    }
    if depth == Some(0) {
        return Err(AppError::new(
            "invalidCloneDepth",
            "Shallow clone depth must be at least 1.",
            None,
        ));
    }
    let destination = parent.join(folder);
    if destination.exists() {
        return Err(AppError::new(
            "destinationExists",
            "The clone destination already exists.",
            Some("Choose another folder name or open the existing repository."),
        ));
    }
    authentication::validate_arguments(&[remote])?;
    // Reserve only the new, empty directory. Git's URL review needs the actual
    // destination context for conditional includes, not the parent repository.
    fs::create_dir(&destination).map_err(|error| {
        AppError::new(
            if error.kind() == std::io::ErrorKind::AlreadyExists {
                "destinationExists"
            } else {
                "createCloneDestinationFailed"
            },
            "The clone destination could not be created.",
            Some("Check the destination permissions or choose another folder name."),
        )
    })?;
    let destination = destination.canonicalize().map_err(|error| {
        let _ = fs::remove_dir(&destination);
        AppError::new(
            "invalidRepositoryPath",
            format!("Could not resolve the clone destination: {error}"),
            None,
        )
    })?;
    let mut args = vec!["clone".to_owned()];
    if let Some(branch) = branch.filter(|value| !value.is_empty()) {
        args.extend([
            "--branch".to_owned(),
            branch.to_owned(),
            "--single-branch".to_owned(),
        ]);
    }
    if let Some(depth) = depth {
        args.extend(["--depth".to_owned(), depth.to_string()]);
    }
    if recurse_submodules {
        args.push("--recurse-submodules".to_owned());
    }
    if sparse_directories.is_some() || defer_blobs {
        args.push("--no-checkout".to_owned());
    }
    // A plain local path otherwise uses Git's direct-copy fast path, which ignores depth.
    if depth.is_some() || defer_blobs {
        args.push("--no-local".to_owned());
    }
    if defer_blobs {
        args.push("--filter=blob:none".to_owned());
    }
    args.extend([
        "--".to_owned(),
        remote.to_owned(),
        destination.to_string_lossy().into_owned(),
    ]);
    let borrowed = args.iter().map(String::as_str).collect::<Vec<_>>();
    let cloned = run_transport(parent, &borrowed, None, Some((remote, &destination)))
        .and_then(|output| {
            ensure_success("clone that repository", &output)?;
            if defer_blobs && String::from_utf8_lossy(&output.stderr)
                .contains("filtering not recognized by server, ignoring")
            {
                return Err(AppError::new(
                    "partialCloneUnsupported",
                    "The remote did not honor partial clone. Git transferred objects without filtering and the working tree was not checked out.",
                    None,
                ));
            }
            if let Some(paths) = sparse_directories.as_deref() {
                set_normalized_sparse_checkout(&destination, paths, false)?;
            }
            if sparse_directories.is_some() || defer_blobs {
                let head = run_git(&destination, &["rev-parse", "--verify", "--quiet", "HEAD"])?;
                match head.status.code() {
                    Some(0) => {
                        let checkout = run_transport(&destination, &["read-tree", "-m", "-u", "HEAD"], None, None)?;
                        ensure_success("populate the new working tree", &checkout)?;
                    }
                    // A clone of an empty repository has no HEAD to populate.
                    Some(1) => {}
                    _ => ensure_success("inspect the cloned HEAD", &head)?,
                }
            }
            Ok(())
        });
    if let Err(mut error) = cloned {
        // Never recursively remove partial work. This succeeds only when the
        // directory reserved above is still empty (for example after refusal).
        let _ = fs::remove_dir(&destination);
        // Git keeps a checked-out superproject when only a submodule clone fails.
        let superproject_ready = recurse_submodules
            && error.kind != "operationCancelled"
            && run_git(&destination, &["rev-parse", "--verify", "--quiet", "HEAD"])
                .is_ok_and(|output| output.status.success())
            && run_git(&destination, &["rev-parse", "--show-toplevel"]).is_ok_and(|output| {
                output.status.success()
                    && git_absolute_path(&output.stdout)
                        .ok()
                        .and_then(|root| root.canonicalize().ok())
                        .is_some_and(|root| {
                            destination.canonicalize().is_ok_and(|dest| dest == root)
                        })
            });
        if superproject_ready {
            error.kind = "submoduleCloneIncomplete".to_owned();
            error.message = format!(
                "The repository was cloned, but some submodules could not be cloned. Git reported: {}",
                error.message
            );
            error.hint = Some(format!(
                "Open {} and review its Submodules to retry the missing ones, or delete that folder and clone again.",
                destination.display()
            ));
        } else if destination.symlink_metadata().is_ok() {
            // Cancellation stops Git before it can remove its own partial work.
            error.hint = Some(format!(
                "Partial clone data remains at {}. Delete that folder before retrying, or choose another folder name.",
                destination.display()
            ));
        }
        return Err(error);
    }
    destination.canonicalize().map_err(|error| {
        AppError::new(
            "invalidRepositoryPath",
            format!("Could not resolve the cloned repository: {error}"),
            None,
        )
    })
}

pub fn initialize_repository(
    parent: &Path,
    folder: &str,
    initial_branch: &str,
    create_readme: bool,
) -> Result<PathBuf, AppError> {
    validate_parent_directory(parent)?;
    validate_folder_name(folder)?;
    validate_branch_name(parent, initial_branch)?;
    let destination = parent.join(folder);
    if destination.exists() {
        return Err(AppError::new(
            "destinationExists",
            "The repository destination already exists.",
            Some("Choose another folder name or open the existing directory."),
        ));
    }
    let destination_text = destination.to_string_lossy().into_owned();
    let output = run_git(
        parent,
        &["init", "-b", initial_branch, "--", &destination_text],
    )?;
    ensure_success("initialize that repository", &output)?;
    if create_readme {
        fs::write(destination.join("README.md"), format!("# {folder}\n")).map_err(|error| {
            AppError::new(
                "createReadmeFailed",
                format!("The repository was created, but README.md could not be written: {error}"),
                Some("Open the repository and create README.md manually."),
            )
        })?;
    }
    destination.canonicalize().map_err(|error| {
        AppError::new(
            "invalidRepositoryPath",
            format!("Could not resolve the initialized repository: {error}"),
            None,
        )
    })
}

fn validate_parent_directory(parent: &Path) -> Result<(), AppError> {
    if parent.is_dir() {
        Ok(())
    } else {
        Err(AppError::new(
            "invalidParentDirectory",
            "Choose an existing destination directory.",
            None,
        ))
    }
}

fn validate_folder_name(folder: &str) -> Result<(), AppError> {
    let mut components = Path::new(folder).components();
    let valid = folder.trim() == folder
        && !folder.is_empty()
        && matches!(components.next(), Some(Component::Normal(_)))
        && components.next().is_none();
    if valid {
        Ok(())
    } else {
        Err(AppError::new(
            "invalidFolderName",
            "Enter a single folder name without path separators.",
            None,
        ))
    }
}

pub fn snapshot(path: &Path) -> Result<RepositoryData, AppError> {
    snapshot_with_limits(path, 200, usize::MAX)
}

pub fn snapshot_with_commit_limit(
    path: &Path,
    commit_limit: usize,
) -> Result<RepositoryData, AppError> {
    snapshot_with_limits(path, commit_limit, usize::MAX)
}

pub fn snapshot_with_limits(
    path: &Path,
    commit_limit: usize,
    status_limit: usize,
) -> Result<RepositoryData, AppError> {
    snapshot_with_options(path, commit_limit, status_limit, true, true, "all", false)
}

/// Builds the latency-sensitive snapshot used by the desktop shell.
///
/// Linked worktrees can number in the hundreds and each `git status` walks a
/// separate checkout. Untracked-file discovery can also dominate startup in a
/// very large working tree. Both are deferred until after the first usable
/// frame; tracked changes are still included in this snapshot.
pub fn snapshot_with_limits_fast(
    path: &Path,
    commit_limit: usize,
    status_limit: usize,
) -> Result<RepositoryData, AppError> {
    snapshot_with_limits_fast_and_checkpoint_visibility(path, commit_limit, status_limit, false)
}

/// Builds a fast snapshot with optional Copilot checkpoint history.
pub fn snapshot_with_limits_fast_and_checkpoint_visibility(
    path: &Path,
    commit_limit: usize,
    status_limit: usize,
    show_checkpoints: bool,
) -> Result<RepositoryData, AppError> {
    snapshot_with_options(
        path,
        commit_limit,
        status_limit,
        false,
        false,
        "no",
        show_checkpoints,
    )
}

/// Hydrates startup metadata and the first authoritative working-tree list
/// together, without scanning linked checkouts or computing all upstream counts.
pub fn snapshot_with_initial_file_status(
    path: &Path,
    commit_limit: usize,
    status_limit: usize,
    show_checkpoints: bool,
) -> Result<RepositoryData, AppError> {
    snapshot_with_options(
        path,
        commit_limit,
        status_limit,
        false,
        false,
        "normal",
        show_checkpoints,
    )
}

#[derive(Debug, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StartupCheckout {
    pub head_oid: String,
    pub branch: Option<String>,
}

impl StartupCheckout {
    fn confirm(&self, path: &Path) -> Result<(), AppError> {
        if checkout_matches(path, Some(&self.head_oid), self.branch.as_deref())? {
            Ok(())
        } else {
            Err(checkout_changed_during_snapshot())
        }
    }
}

pub fn status_for_startup_checkout(
    path: &Path,
    limit: usize,
    checkout: &StartupCheckout,
) -> Result<RepositoryStatus, AppError> {
    checkout.confirm(path)?;
    let status = status_with_entry_limit_fast(path, limit)?;
    if status.branch != checkout.branch {
        return Err(checkout_changed_during_snapshot());
    }
    checkout.confirm(path)?;
    Ok(status)
}

pub fn metadata_for_startup_checkout(
    path: &Path,
    limit: usize,
    show_checkpoints: bool,
    checkout: &StartupCheckout,
) -> Result<RepositoryData, AppError> {
    checkout.confirm(path)?;
    let mut status = read_head_status(path)?;
    status.files_unscanned = Some(true);
    let snapshot = snapshot_with_status(
        path,
        limit,
        false,
        false,
        SnapshotMetadata::Full,
        show_checkpoints,
        status,
    )?;
    if snapshot.bare
        || snapshot.head_oid.as_deref() != Some(checkout.head_oid.as_str())
        || snapshot.status.branch != checkout.branch
        || !snapshot_checkout_agrees(&snapshot)
    {
        return Err(checkout_changed_during_snapshot());
    }
    checkout.confirm(path)?;
    Ok(snapshot)
}

/// Builds the first-frame snapshot without walking the working tree.
///
/// A tracked-file status scan can take tens of seconds on cold, very large
/// repositories. The desktop refreshes status asynchronously once the usable
/// repository view is visible, so startup only needs the current branch here.
pub fn snapshot_with_limits_startup(
    path: &Path,
    commit_limit: usize,
    status_limit: usize,
) -> Result<RepositoryData, AppError> {
    snapshot_with_limits_startup_and_checkpoint_visibility(
        path,
        commit_limit,
        status_limit,
        false,
        false,
    )
}

/// Builds a startup snapshot with optional Copilot checkpoint history. The
/// saved startup restore can postpone the LFS executable check until hydration.
pub fn snapshot_with_limits_startup_and_checkpoint_visibility(
    path: &Path,
    commit_limit: usize,
    _status_limit: usize,
    show_checkpoints: bool,
    defer_lfs_availability: bool,
) -> Result<RepositoryData, AppError> {
    snapshot_with_checkout_retry(|| {
        let mut status = read_head_status(path)?;
        status.files_unscanned = Some(true);
        snapshot_with_status(
            path,
            commit_limit,
            false,
            false,
            SnapshotMetadata::Startup {
                defer_lfs_availability,
            },
            show_checkpoints,
            status,
        )
    })
}

fn snapshot_with_options(
    path: &Path,
    commit_limit: usize,
    status_limit: usize,
    include_linked_worktree_status: bool,
    include_all_branch_tracking: bool,
    untracked_files: &str,
    show_checkpoints: bool,
) -> Result<RepositoryData, AppError> {
    snapshot_with_checkout_retry(|| {
        // The complete first file list is published with this snapshot, not
        // checked by a second status IPC. Bracket its read with HEAD samples.
        let head_before = (untracked_files == "normal").then(|| read_snapshot_head(path));
        let status = display_status(path, status_limit, untracked_files)?;
        let snapshot = snapshot_with_status(
            path,
            commit_limit,
            include_linked_worktree_status,
            include_all_branch_tracking,
            SnapshotMetadata::Full,
            show_checkpoints,
            status,
        )?;
        if head_before.is_some_and(|head| head != snapshot.head_oid) {
            return Err(checkout_changed_during_snapshot());
        }
        Ok(snapshot)
    })
}

fn snapshot_with_checkout_retry(
    mut read: impl FnMut() -> Result<RepositoryData, AppError>,
) -> Result<RepositoryData, AppError> {
    // Status, refs and history are read separately. A switch by another Git
    // process can cross those reads, even when both branches share one tip.
    // Compare the already gathered samples; the stable path adds no Git reads.
    for _ in 0..2 {
        match read() {
            Ok(snapshot) if snapshot_checkout_agrees(&snapshot) => return Ok(snapshot),
            Ok(_) => {}
            Err(error) if error.kind == "checkoutChangedDuringRead" => {}
            Err(error) => return Err(error),
        }
    }
    Err(checkout_changed_during_snapshot())
}

fn checkout_changed_during_snapshot() -> AppError {
    AppError::new(
        "checkoutChangedDuringRead",
        "The checkout changed while Git Khronos was reading the repository.",
        Some("Wait for the other Git operation to finish, then refresh or reopen the repository."),
    )
}

fn read_snapshot_head(path: &Path) -> Option<String> {
    run_git(path, &["rev-parse", "--verify", "HEAD"])
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

fn snapshot_checkout_agrees(snapshot: &RepositoryData) -> bool {
    if snapshot.bare {
        return true;
    }
    let head = snapshot.head_oid.as_deref();
    let branch = snapshot.status.branch.as_deref();
    let registration = snapshot.worktrees.iter().find(|tree| tree.current);
    if registration.is_some_and(|tree| {
        // Git lists an all-zero HEAD in an unborn worktree.
        let registered_head = (!tree.oid.is_empty() && !tree.oid.bytes().all(|byte| byte == b'0'))
            .then_some(tree.oid.as_str());
        tree.branch.as_deref() != branch || registered_head != head
    }) {
        return false;
    }
    // A missing branch-list row is not detach evidence. A present current
    // row for a different branch or tip is evidence the samples disagree.
    !snapshot.branches.iter().any(|item| {
        !item.remote
            && item.current
            && (Some(item.name.as_str()) != branch || Some(item.oid.as_str()) != head)
    })
}

enum SnapshotMetadata {
    Startup { defer_lfs_availability: bool },
    Full,
}

fn snapshot_with_status(
    path: &Path,
    commit_limit: usize,
    include_linked_worktree_status: bool,
    include_all_branch_tracking: bool,
    metadata: SnapshotMetadata,
    show_checkpoints: bool,
    mut status: RepositoryStatus,
) -> Result<RepositoryData, AppError> {
    let hydrate_deferred_metadata = matches!(metadata, SnapshotMetadata::Full);
    let bare = is_explicit_bare_repository(path);
    if bare {
        status.files_unscanned = None;
    }
    // Three read-only lanes overlap Git process startup without creating one
    // thread per query. Fall back to serial reads if a worker cannot be started.
    let read_references = || {
        let remotes = read_remotes(path)?;
        let branches = read_branches(path, &status, include_all_branch_tracking)?;
        // Tag peeling is deferred for the first usable desktop frame.
        let tags = if hydrate_deferred_metadata {
            read_tags(path)?
        } else {
            Vec::new()
        };
        let worktrees = read_worktrees(path, &status, include_linked_worktree_status)?;
        Ok::<_, AppError>((remotes, branches, tags, worktrees))
    };
    let read_metadata = || {
        let submodules = if bare {
            Vec::new()
        } else {
            read_submodules(path)?
        };
        let lfs = match metadata {
            SnapshotMetadata::Startup {
                defer_lfs_availability: true,
            } => read_lfs_info_without_availability(path),
            _ => read_lfs_info(path, hydrate_deferred_metadata),
        };
        let sparse_checkout = read_sparse_checkout_info(path);
        let (commit_template, commit_template_error) = match commit_template::read(path) {
            Ok(template) => (template, None),
            Err(error) => (None, Some(error)),
        };
        let (identity, signing) = read_identity_and_signing(path);
        Ok::<_, AppError>((
            submodules,
            lfs,
            sparse_checkout,
            commit_template,
            commit_template_error,
            identity,
            signing,
        ))
    };
    let (references, metadata, history) = thread::scope(|scope| {
        // A fetch-free scope is thread-bound. Keep its composed readers on the
        // current worker so cancellation and the no-lazy-fetch policy stay active.
        let references = if no_lazy_fetch::enabled() {
            None
        } else {
            thread::Builder::new()
                .name("snapshot-references".into())
                .spawn_scoped(scope, read_references)
                .ok()
        };
        let metadata = if no_lazy_fetch::enabled() {
            None
        } else {
            thread::Builder::new()
                .name("snapshot-metadata".into())
                .spawn_scoped(scope, read_metadata)
                .ok()
        };
        let history = (|| {
            let stashes = read_stashes(path)?;
            let history_read_limit = commit_limit
                .saturating_add(stashes.len().saturating_mul(2))
                .saturating_add(1);
            let commits = normalize_stash_history(
                read_commits_with_checkpoint_visibility(
                    path,
                    history_read_limit,
                    show_checkpoints,
                )?,
                &stashes,
            );
            let head_oid = read_snapshot_head(path);
            Ok::<_, AppError>((stashes, commits, head_oid))
        })();
        fn join<T>(handle: thread::ScopedJoinHandle<'_, T>) -> T {
            handle
                .join()
                .unwrap_or_else(|panic| std::panic::resume_unwind(panic))
        }
        (
            references.map_or_else(read_references, join),
            metadata.map_or_else(read_metadata, join),
            history,
        )
    });
    let (remotes, branches, tags, worktrees) = references?;
    let (
        submodules,
        lfs,
        sparse_checkout,
        commit_template,
        commit_template_error,
        identity,
        signing,
    ) = metadata?;
    let (stashes, mut commits, head_oid) = history?;
    let history_truncated = commits.len() > commit_limit;
    commits.truncate(commit_limit);

    Ok(RepositoryData {
        name: path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| path.to_string_lossy().into_owned()),
        path: path.to_string_lossy().into_owned(),
        identity,
        signing,
        head_oid,
        status,
        remotes,
        branches,
        stashes,
        tags,
        worktrees,
        submodules,
        lfs,
        sparse_checkout,
        commit_template,
        commit_template_error,
        commits,
        history_truncated,
        bare,
    })
}

pub fn commit_history_page(
    path: &Path,
    offset: usize,
    limit: usize,
) -> Result<CommitHistoryPage, AppError> {
    let stashes = read_stashes(path)?;
    if stashes.is_empty() {
        let commits = read_commit_page(path, offset, limit.saturating_add(1))?;
        let history_truncated = commits.len() > limit;
        return Ok(CommitHistoryPage {
            commits: commits.into_iter().take(limit).collect(),
            history_truncated,
        });
    }
    let read_limit = offset
        .saturating_add(limit)
        .saturating_add(stashes.len().saturating_mul(2))
        .saturating_add(1);
    let commits = normalize_stash_history(read_commits(path, read_limit)?, &stashes)
        .into_iter()
        .skip(offset)
        .take(limit.saturating_add(1))
        .collect::<Vec<_>>();
    let history_truncated = commits.len() > limit;
    Ok(CommitHistoryPage {
        commits: commits.into_iter().take(limit).collect(),
        history_truncated,
    })
}

/// Deletes only the checkpoint ref the user reviewed, provided it has not moved.
pub fn delete_checkpoint_reference(
    path: &Path,
    reference: &str,
    expected_oid: &str,
) -> Result<(), AppError> {
    if !reference.starts_with(CHECKPOINT_REF_PREFIX)
        || reference.len() == CHECKPOINT_REF_PREFIX.len()
        || reference.contains(['\0', '\n', '\r'])
    {
        return Err(AppError::new(
            "invalidCheckpointReference",
            "That is not a valid Copilot checkpoint reference.",
            Some("Refresh the repository and choose a checkpoint again."),
        ));
    }
    let valid = run_git(path, &["check-ref-format", reference])?;
    if !valid.status.success() {
        return Err(AppError::new(
            "invalidCheckpointReference",
            "That is not a valid Copilot checkpoint reference.",
            Some("Refresh the repository and choose a checkpoint again."),
        ));
    }
    validate_commit_oid(expected_oid)?;
    if expected_oid.bytes().all(|byte| byte == b'0') {
        return Err(AppError::new(
            "invalidCommit",
            "That checkpoint identifier is invalid.",
            Some("Refresh the repository and choose a checkpoint again."),
        ));
    }

    let current = run_git(
        path,
        &[
            "rev-parse",
            "--verify",
            "--quiet",
            "--end-of-options",
            reference,
        ],
    )?;
    if current.status.code() == Some(1)
        || (current.status.success()
            && !String::from_utf8_lossy(&current.stdout)
                .trim()
                .eq_ignore_ascii_case(expected_oid))
    {
        return Err(AppError::new(
            "checkpointChanged",
            "That checkpoint has moved or no longer exists.",
            Some("Refresh the repository and review the checkpoint again."),
        ));
    }
    ensure_success("read that checkpoint", &current)?;
    run_mutation(
        path,
        &["update-ref", "--no-deref", "-d", reference, expected_oid],
        "delete that checkpoint reference",
    )
}

pub fn search_tracked_files(
    path: &Path,
    query: &str,
    limit: usize,
) -> Result<TrackedFileSearch, AppError> {
    let query = query.trim();
    if query.is_empty() {
        return Ok(TrackedFileSearch {
            paths: Vec::new(),
            truncated: false,
        });
    }
    if query.chars().count() > 200 || query.contains(['\0', '\n', '\r']) {
        return Err(AppError::new(
            "invalidFileSearch",
            "Enter a shorter single-line file search.",
            None,
        ));
    }
    // Default Git pathspec wildcards span directory separators. Unlike
    // glob magic, one pattern therefore covers names and descendants.
    let pathspec = query.is_ascii().then(|| {
        format!(
            ":(icase)*{}*",
            query.chars().fold(String::new(), |mut escaped, character| {
                match character {
                    '*' => escaped.push_str("[*]"),
                    '?' => escaped.push_str("[?]"),
                    '[' => escaped.push_str("[[]"),
                    ']' => escaped.push_str("[]]"),
                    '\\' => escaped.push_str("[\\\\]"),
                    _ => escaped.push(character),
                }
                escaped
            })
        )
    });
    let mut arguments = vec!["ls-files", "-z", "--cached", "--deduplicate"];
    let max_bytes = if let Some(pathspec) = pathspec.as_deref() {
        arguments.extend(["--", pathspec]);
        MAX_TRACKED_FILE_SEARCH_BYTES
    } else {
        MAX_UNICODE_FILE_SEARCH_BYTES
    };
    let (output, output_truncated) =
        git_cancellation::inspect_within(TRACKED_FILE_SEARCH_BUDGET, || {
            run_git_with_stdout_limit(path, &arguments, max_bytes)
        })
        .map_err(|error| {
            if error.kind == "gitInspectionTimeout" {
                AppError::new(
                    "trackedFileSearchTimedOut",
                    "Git took too long to list tracked files.",
                    Some("Retry the search; no partial results were returned."),
                )
            } else {
                error
            }
        })?;
    if !output_truncated {
        ensure_success("search tracked files", &output)?;
    }
    let result_limit = limit.clamp(1, 100);
    let needle = query.to_lowercase();
    let complete_output = if output_truncated && output.stdout.last() != Some(&0) {
        output
            .stdout
            .iter()
            .rposition(|byte| *byte == 0)
            .map_or(&[][..], |index| &output.stdout[..=index])
    } else {
        &output.stdout
    };
    let mut matches = complete_output
        .split(|byte| *byte == 0)
        .filter(|bytes| !bytes.is_empty())
        .filter_map(|bytes| std::str::from_utf8(bytes).ok())
        .filter(|candidate| candidate.to_lowercase().contains(&needle))
        .take(result_limit.saturating_add(1))
        .map(str::to_owned)
        .collect::<Vec<_>>();
    let truncated = output_truncated || matches.len() > result_limit;
    matches.truncate(result_limit);
    Ok(TrackedFileSearch {
        paths: matches,
        truncated,
    })
}

pub fn reflog_entries(path: &Path, limit: usize) -> Result<ReflogPage, AppError> {
    let limit = limit.clamp(1, 500);
    let count = format!("--max-count={}", limit.saturating_add(1));
    let (output, output_truncated) = run_git_with_stdout_limit(
        path,
        &[
            "reflog",
            "show",
            "--all",
            &count,
            "--format=%H%x1f%gD%x1f%gs%x1f%gn%x1f%ge%x1e",
        ],
        MAX_REFLOG_OUTPUT_BYTES,
    )?;
    if !output_truncated {
        ensure_success("read repository recovery history", &output)?;
    }

    let text = String::from_utf8_lossy(&output.stdout);
    let mut entries = text
        .split('\x1e')
        .filter_map(|record| {
            let fields = record
                .trim_start_matches('\n')
                .split('\x1f')
                .collect::<Vec<_>>();
            (fields.len() >= 5).then(|| ReflogEntry {
                oid: fields[0].to_owned(),
                selector: fields[1].to_owned(),
                subject: fields[2].to_owned(),
                author_name: fields[3].to_owned(),
                author_email: fields[4].trim_end_matches('\n').to_owned(),
            })
        })
        .collect::<Vec<_>>();
    let truncated = output_truncated || entries.len() > limit;
    entries.truncate(limit);
    Ok(ReflogPage { entries, truncated })
}

fn read_remotes(path: &Path) -> Result<Vec<Remote>, AppError> {
    let output = run_git(path, &["remote"])?;
    ensure_success("read repository remotes", &output)?;
    let mut names = String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(str::trim)
        .filter(|remote| !remote.is_empty())
        .map(str::to_owned)
        .collect::<Vec<_>>();
    names.sort();
    names.dedup();
    names
        .into_iter()
        .map(|name| {
            let fetch_url = remote_url(path, &name, false)?;
            let push_url = remote_url(path, &name, true)?;
            Ok(Remote {
                name,
                fetch_url,
                push_url,
            })
        })
        .collect()
}

fn remote_url(path: &Path, name: &str, push: bool) -> Result<String, AppError> {
    let args = if push {
        vec!["remote", "get-url", "--push", name]
    } else {
        vec!["remote", "get-url", name]
    };
    let output = run_git(path, &args)?;
    if !output.status.success() {
        return Ok(String::new());
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

fn read_identity_and_signing(path: &Path) -> (GitIdentity, SigningInfo) {
    let output = run_git(
        path,
        &[
            "config",
            "--get-regexp",
            r"^(user\.name|user\.email|user\.signingkey|commit\.gpgsign|gpg\.format)$",
        ],
    );
    let mut name = None;
    let mut email = None;
    let mut key = None;
    let mut signing_enabled = false;
    let mut format = None;
    if let Ok(output) = output {
        for line in String::from_utf8_lossy(&output.stdout).lines() {
            let Some((config_key, value)) = line.split_once(' ') else {
                continue;
            };
            let value = value.trim();
            if value.is_empty() {
                continue;
            }
            match config_key.to_ascii_lowercase().as_str() {
                "user.name" => name = Some(value.to_owned()),
                "user.email" => email = Some(value.to_owned()),
                "user.signingkey" => key = Some(value.to_owned()),
                "commit.gpgsign" => {
                    signing_enabled = matches!(
                        value.to_ascii_lowercase().as_str(),
                        "true" | "yes" | "on" | "1"
                    );
                }
                "gpg.format" => format = Some(value.to_ascii_lowercase()),
                _ => {}
            }
        }
    }
    (
        GitIdentity { name, email },
        SigningInfo {
            enabled: signing_enabled,
            format: format.unwrap_or_else(|| "openpgp".to_owned()),
            key,
        },
    )
}

pub fn signing_diagnostic(path: &Path) -> Result<SigningDiagnostic, AppError> {
    let (output, truncated) = run_git_with_stdout_limit(
        path,
        &[
            "config",
            "--null",
            "--get-regexp",
            r"^(user\.signingkey|gpg\.(format|program|openpgp\.program|ssh\.program|x509\.program))$",
        ],
        64 * 1024,
    )?;
    if truncated {
        return Err(AppError::new(
            "signingConfigIncomplete",
            "Signing configuration exceeds the diagnostic output limit.",
            Some("Inspect effective signing settings with Git; no signer was invoked."),
        ));
    }
    if !(output.status.code() == Some(1) && output.stdout.is_empty() && output.stderr.is_empty()) {
        ensure_success("read effective signing configuration", &output)?;
    }
    let config = std::str::from_utf8(&output.stdout).map_err(|_| {
        AppError::new(
            "invalidSigningConfig",
            "Signing configuration is not valid UTF-8.",
            Some("Inspect the configured format, key and signer paths with Git."),
        )
    })?;
    let mut format = "openpgp";
    let mut key_configured = false;
    let mut openpgp = None;
    let mut ssh = None;
    let mut x509 = None;
    for record in config.split_inclusive('\0') {
        let Some((name, value)) = record
            .strip_suffix('\0')
            .and_then(|record| record.split_once('\n'))
        else {
            return Err(AppError::new(
                "invalidSigningConfig",
                "Git returned an incomplete or valueless signing setting.",
                Some(
                    "Set explicit signing values before retrying the diagnostic. No signer was invoked.",
                ),
            ));
        };
        match name {
            "gpg.format" => format = value,
            "user.signingkey" => key_configured = !value.is_empty(),
            "gpg.program" | "gpg.openpgp.program" => openpgp = Some(value),
            "gpg.ssh.program" => ssh = Some(value),
            "gpg.x509.program" => x509 = Some(value),
            _ => {}
        }
    }
    let program = match format {
        "openpgp" => openpgp.unwrap_or("gpg"),
        "ssh" => ssh.unwrap_or("ssh-keygen"),
        "x509" => x509.unwrap_or("gpgsm"),
        _ => {
            return Ok(SigningDiagnostic {
                available: false,
                program: "Unknown".into(),
                format: format.to_owned(),
                key_configured,
                message: format!("Git reports an unsupported signing format: {}.", format),
            });
        }
    };
    if program.is_empty() {
        return Err(AppError::new(
            "invalidSigningProgram",
            "The configured signing program is empty.",
            Some(
                "Correct the effective signer setting before retrying. No default program was substituted.",
            ),
        ));
    }
    let available = executable_available(path, program);
    let message = if available {
        if key_configured {
            format!("{program} is available and Git has an explicit signing key configured.")
        } else {
            format!("{program} is available; Git will select its default signing key.")
        }
    } else {
        format!("{program} was not found in the configured path or system PATH.")
    };
    Ok(SigningDiagnostic {
        available,
        program: program.to_owned(),
        format: format.to_owned(),
        key_configured,
        message,
    })
}

fn executable_available(repository: &Path, program: &str) -> bool {
    let configured = Path::new(program);
    if configured.is_absolute() || configured.components().count() > 1 {
        let candidate = if configured.is_absolute() {
            configured.to_path_buf()
        } else {
            repository.join(configured)
        };
        return executable_file(&candidate);
    }
    std::env::var_os("PATH")
        .into_iter()
        .flat_map(|paths| std::env::split_paths(&paths).collect::<Vec<_>>())
        .any(|directory| {
            executable_candidates(&directory, program)
                .into_iter()
                .any(|path| executable_file(&path))
        })
}

fn executable_candidates(directory: &Path, program: &str) -> Vec<PathBuf> {
    #[cfg(windows)]
    {
        let path = Path::new(program);
        if path.extension().is_some() {
            return vec![directory.join(path)];
        }
        let extensions = std::env::var("PATHEXT").unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".into());
        return extensions
            .split(';')
            .filter(|extension| !extension.is_empty())
            .map(|extension| directory.join(format!("{program}{}", extension.to_ascii_lowercase())))
            .collect();
    }
    #[cfg(not(windows))]
    {
        vec![directory.join(program)]
    }
}

fn executable_file(path: &Path) -> bool {
    let Ok(metadata) = fs::metadata(path) else {
        return false;
    };
    if !metadata.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        metadata.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

pub fn add_submodule(path: &Path, url: &str, target: &str) -> Result<(), AppError> {
    validate_submodule_url(url)?;
    validate_relative_path(
        target,
        "invalidSubmodulePath",
        "Enter a repository-relative submodule path.",
    )?;
    run_mutation(
        path,
        &[
            "-c",
            "protocol.file.allow=always",
            "submodule",
            "add",
            "--",
            url,
            target,
        ],
        "add that submodule",
    )
}

pub fn initialize_submodule(path: &Path, target: &str) -> Result<(), AppError> {
    validate_known_submodule(path, target)?;
    run_mutation(
        path,
        &[
            "-c",
            "protocol.file.allow=always",
            "submodule",
            "update",
            "--init",
            "--recursive",
            "--",
            target,
        ],
        "initialize that submodule",
    )
}

pub fn initialize_all_submodules(path: &Path) -> Result<(), AppError> {
    initialize_all_submodules_with_cancellation(path, None)
}

pub fn initialize_all_submodules_cancellable(
    path: &Path,
    cancellation: &CancellationToken,
) -> Result<(), AppError> {
    initialize_all_submodules_with_cancellation(path, Some(cancellation))
}

fn initialize_all_submodules_with_cancellation(
    path: &Path,
    cancellation: Option<&CancellationToken>,
) -> Result<(), AppError> {
    if read_submodules(path)?.is_empty() {
        return Err(AppError::new(
            "noSubmodules",
            "This repository has no submodules to initialize.",
            None,
        ));
    }
    run_mutation_with_cancellation(
        path,
        &[
            "-c",
            "protocol.file.allow=always",
            "submodule",
            "update",
            "--init",
            "--recursive",
        ],
        "initialize all submodules",
        cancellation,
    )
}

pub fn update_submodule(path: &Path, target: &str) -> Result<(), AppError> {
    update_submodule_with_cancellation(path, target, None)
}

pub fn update_submodule_cancellable(
    path: &Path,
    target: &str,
    cancellation: &CancellationToken,
) -> Result<(), AppError> {
    update_submodule_with_cancellation(path, target, Some(cancellation))
}

pub fn update_all_submodules_cancellable(
    path: &Path,
    cancellation: &CancellationToken,
) -> Result<(), AppError> {
    let review = review_submodule_state(path)?;
    if review.entries.is_empty() {
        return Err(AppError::new(
            "noSubmodules",
            "This repository has no submodules to update.",
            None,
        ));
    }
    let missing = review
        .entries
        .iter()
        .filter(|submodule| !submodule.checked_out)
        .count();
    if missing > 0 {
        return Err(AppError::new(
            "submodulesNotInitialized",
            format!("{missing} submodule(s) are not initialized."),
            Some("Initialize missing submodules before updating all of them from their remotes."),
        ));
    }
    if let Some(blocked) = review
        .entries
        .iter()
        .find(|entry| !submodule_can_update_from_remote(entry))
    {
        let affected = submodule_review::remote_update_blocker(path, blocked);
        return Err(AppError::new(
            "submoduleUpdateUnsafe",
            format!(
                "{affected} must be declared, recorded, conflict-free and clean before updating all submodules."
            ),
            Some("Review the submodule state and resolve local changes before trying again."),
        ));
    }
    run_mutation_with_cancellation(
        path,
        &[
            "-c",
            "protocol.file.allow=always",
            "submodule",
            "update",
            "--remote",
            "--recursive",
        ],
        "update all submodules",
        Some(cancellation),
    )
}

fn submodule_can_update_from_remote(submodule: &SubmoduleState) -> bool {
    submodule.checked_out
        && submodule.name.is_some()
        && submodule.index_oid.is_some()
        && submodule.conflict.is_none()
        && !submodule.tracked_changes
        && !submodule.untracked_changes
}

fn update_submodule_with_cancellation(
    path: &Path,
    target: &str,
    cancellation: Option<&CancellationToken>,
) -> Result<(), AppError> {
    let submodule = validate_known_submodule(path, target)?;
    if !submodule.initialized {
        return Err(AppError::new(
            "submoduleNotInitialized",
            "Initialize that submodule before updating it.",
            None,
        ));
    }
    let review = review_submodule_state(path)?;
    let entry = review.entries.iter().find(|entry| entry.path == target);
    if !entry.is_some_and(submodule_can_update_from_remote) {
        let affected = entry.map_or_else(
            || target.to_owned(),
            |blocked| submodule_review::remote_update_blocker(path, blocked),
        );
        return Err(AppError::new(
            "submoduleUpdateUnsafe",
            format!(
                "{affected} must be declared, recorded, conflict-free and clean before updating."
            ),
            Some("Review the submodule state and resolve local changes before trying again."),
        ));
    }
    run_mutation_with_cancellation(
        path,
        &[
            "-c",
            "protocol.file.allow=always",
            "submodule",
            "update",
            "--remote",
            "--recursive",
            "--",
            target,
        ],
        "update that submodule",
        cancellation,
    )
}

/// A bulk index action is not explicit approval to resolve an unmerged path.
/// Observe Git's index directly; the renderer's status can be stale or partial.
fn require_conflict_free_bulk_index(path: &Path) -> Result<(), AppError> {
    // Bulk Git commands can affect the whole index even from a subdirectory.
    let (output, truncated) =
        run_git_with_stdout_limit(path, &["ls-files", "--unmerged", "-z", "--", ":/"], 512)?;
    if !truncated {
        ensure_success("check the index for unresolved conflicts", &output)?;
    }
    if truncated || !output.stdout.is_empty() {
        return Err(AppError::new(
            "bulkIndexConflicts",
            "Bulk staging and unstaging are unavailable while the index has unresolved conflicts.",
            Some(
                "Resolve conflicted files individually, or stage and unstage other files one at a time.",
            ),
        ));
    }
    Ok(())
}

pub fn stage_all(path: &Path) -> Result<(), AppError> {
    require_conflict_free_bulk_index(path)?;
    run_mutation(path, &["add", "--all", "--"], "stage all changes")?;
    if !read_sparse_checkout_info(path).enabled {
        return Ok(());
    }
    // `git add --all` succeeds silently while skipping changed tracked files
    // outside the sparse selection; report them instead of implying all staged.
    let output = run_git(
        path,
        &["status", "--porcelain=v2", "-z", "--untracked-files=no"],
    )?;
    ensure_success("check staged sparse checkout changes", &output)?;
    let mut skipped = Vec::new();
    let mut records = output.stdout.split(|byte| *byte == 0);
    while let Some(record) = records.next() {
        let record = String::from_utf8_lossy(record);
        let fields = if record.starts_with("1 ") {
            8
        } else if record.starts_with("2 ") {
            records.next();
            9
        } else {
            continue;
        };
        let mut parts = record.splitn(fields + 1, ' ');
        let worktree = parts.nth(1).and_then(|xy| xy.chars().nth(1));
        let submodule = parts.next().is_some_and(|sub| sub.starts_with('S'));
        if worktree != Some('.')
            && !submodule
            && let Some(file) = parts.nth(fields - 3)
        {
            skipped.push(file.to_owned());
        }
    }
    if skipped.is_empty() {
        return Ok(());
    }
    let shown = skipped
        .iter()
        .take(5)
        .cloned()
        .collect::<Vec<_>>()
        .join(", ");
    let more = skipped.len().saturating_sub(5);
    Err(AppError::new(
        "sparsePathsNotStaged",
        format!(
            "Other changes were staged, but Git left {} changed path(s) outside the sparse checkout selection unstaged: {shown}{}.",
            skipped.len(),
            if more > 0 {
                format!(" and {more} more")
            } else {
                String::new()
            }
        ),
        Some(SPARSE_OUTSIDE_HINT),
    ))
}

const SPARSE_OUTSIDE_HINT: &str = "Add their directories to the sparse checkout selection and stage again, or restore those files.";

pub fn stage_path(path: &Path, file: &str) -> Result<(), AppError> {
    let output = run_git(path, &["--literal-pathspecs", "add", "--", file])?;
    ensure_stage_path_success(file, &output)
}

fn ensure_stage_path_success(file: &str, output: &Output) -> Result<(), AppError> {
    if !output.status.success()
        && String::from_utf8_lossy(&output.stderr)
            .contains("outside of your sparse-checkout definition")
    {
        return Err(AppError::new(
            "sparsePathOutsideSelection",
            format!("{file} is outside the sparse checkout selection, so Git did not stage it."),
            Some(SPARSE_OUTSIDE_HINT),
        ));
    }
    ensure_success("stage that file", output)
}

pub fn unstage_all(path: &Path) -> Result<(), AppError> {
    require_conflict_free_bulk_index(path)?;
    let head = run_git(path, &["rev-parse", "--verify", "HEAD"])?;
    if head.status.success() {
        run_mutation(path, &["reset", "--mixed", "HEAD", "--"], "unstage changes")
    } else {
        run_mutation(
            path,
            &[
                "rm",
                "--cached",
                "--force",
                "-r",
                "--ignore-unmatch",
                "--",
                ".",
            ],
            "unstage changes",
        )
    }
}

pub fn unstage_path(path: &Path, file: &str) -> Result<(), AppError> {
    let head = run_git(path, &["rev-parse", "--verify", "HEAD"])?;
    if head.status.success() {
        run_mutation(
            path,
            &[
                "--literal-pathspecs",
                "reset",
                "--mixed",
                "HEAD",
                "--",
                file,
            ],
            "unstage that file",
        )
    } else {
        run_mutation(
            path,
            &[
                "--literal-pathspecs",
                "rm",
                "--cached",
                "--force",
                "--ignore-unmatch",
                "--",
                file,
            ],
            "unstage that file",
        )
    }
}

pub fn discard_path(path: &Path, file: &str, untracked: bool) -> Result<(), AppError> {
    let entry = validate_worktree_path(path, file)?;
    if untracked != (entry.index_status == "?") {
        return Err(AppError::new(
            "staleWorkingTreeFile",
            "That file's status changed before it could be discarded.",
            Some("Refresh the repository and try again."),
        ));
    }
    if untracked {
        run_mutation(
            path,
            &["--literal-pathspecs", "clean", "-f", "-d", "--", file],
            "discard that untracked file",
        )
    } else {
        run_mutation(
            path,
            &["--literal-pathspecs", "restore", "--worktree", "--", file],
            "discard that file's changes",
        )
    }
}

pub fn working_tree_file_recovery_patch(
    path: &Path,
    file: &str,
    untracked: bool,
) -> Result<Vec<u8>, AppError> {
    let entry = validate_worktree_path(path, file)?;
    if untracked != (entry.index_status == "?") {
        return Err(AppError::new(
            "staleWorkingTreeFile",
            "That file's status changed before it could be discarded.",
            Some("Refresh the repository and try again."),
        ));
    }
    let output = if untracked {
        run_git_allow_diff_exit(
            path,
            &[
                "-c",
                "diff.noprefix=false",
                "-c",
                "diff.mnemonicPrefix=false",
                "diff",
                "--no-index",
                "--binary",
                "--full-index",
                "--no-ext-diff",
                "--no-textconv",
                "--no-color",
                "--src-prefix=a/",
                "--dst-prefix=b/",
                "--unified=3",
                "--",
                "/dev/null",
                file,
            ],
        )?
    } else {
        run_git(
            path,
            &[
                "--literal-pathspecs",
                "-c",
                "diff.noprefix=false",
                "-c",
                "diff.mnemonicPrefix=false",
                "diff",
                "--binary",
                "--full-index",
                "--no-ext-diff",
                "--no-textconv",
                "--no-color",
                "--src-prefix=a/",
                "--dst-prefix=b/",
                "--unified=3",
                "--",
                file,
            ],
        )?
    };
    if !untracked {
        ensure_success("prepare discard recovery", &output)?;
    }
    if output.stdout.is_empty() {
        return Err(AppError::new(
            "missingRecoveryPatch",
            "Git could not create a recovery patch for that file.",
            Some("Refresh the repository and review the file before discarding it."),
        ));
    }
    Ok(output.stdout)
}

pub fn working_tree_hunk_recovery_patch(
    path: &Path,
    file: &str,
    hunk_index: usize,
) -> Result<Vec<u8>, AppError> {
    let (_, output) = read_working_tree_patch(path, file, false)?;
    ensure_success("read that file's changes", &output)?;
    Ok(select_patch_hunk(&String::from_utf8_lossy(&output.stdout), hunk_index)?.into_bytes())
}

pub fn working_tree_lines_recovery_patch(
    path: &Path,
    file: &str,
    hunk_index: usize,
    line_indices: &[usize],
) -> Result<Vec<u8>, AppError> {
    let (_, output) = read_working_tree_patch(path, file, false)?;
    ensure_success("read that file's changes", &output)?;
    Ok(select_patch_lines_with_context(
        &String::from_utf8_lossy(&output.stdout),
        hunk_index,
        line_indices,
        true,
    )?
    .into_bytes())
}

pub fn apply_working_tree_recovery(
    path: &Path,
    patch_path: &Path,
    reverse: bool,
) -> Result<(), AppError> {
    let patch = fs::File::open(patch_path).map_err(|error| {
        AppError::new(
            "recoveryPatchUnavailable",
            format!("Could not open the discard recovery patch: {error}"),
            Some("The temporary recovery data may no longer be available."),
        )
    })?;
    let mut command = git_in(path);
    command.args(["apply", "--recount", "--whitespace=nowarn"]);
    if reverse {
        command.arg("--reverse");
    }
    let output = command
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("LC_ALL", "C")
        .stdin(Stdio::from(patch))
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .map_err(|error| {
            AppError::new(
                "gitUnavailable",
                format!("Could not start Git: {error}"),
                Some("Install Git and ensure it is available on PATH."),
            )
        })?;
    ensure_success(
        if reverse {
            "discard those changes again"
        } else {
            "restore those discarded changes"
        },
        &output,
    )
}

pub fn ignore_path(
    path: &Path,
    file: &str,
    pattern_kind: &str,
    stop_tracking: bool,
) -> Result<(), AppError> {
    let entry = validate_worktree_path(path, file)?;
    let tracked = entry.index_status != "?";
    if tracked && !stop_tracking {
        return Err(AppError::new(
            "trackedFileRequiresUntracking",
            "Git cannot ignore a file that is still tracked.",
            Some("Choose Ignore and stop tracking instead."),
        ));
    }

    let file_path = Path::new(file);
    let rule = match pattern_kind {
        "file" => format!("/{}", escape_gitignore_literal(file)),
        "extension" => {
            let extension = file_path
                .extension()
                .and_then(|value| value.to_str())
                .filter(|value| !value.is_empty())
                .ok_or_else(|| {
                    AppError::new(
                        "missingFileExtension",
                        "That file does not have an extension to ignore.",
                        None,
                    )
                })?;
            format!("*.{}", escape_gitignore_literal(extension))
        }
        "directory" => {
            let parent = file_path
                .parent()
                .filter(|parent| !parent.as_os_str().is_empty())
                .ok_or_else(|| {
                    AppError::new(
                        "missingParentDirectory",
                        "That file is already at the repository root.",
                        None,
                    )
                })?;
            format!("/{}/", escape_gitignore_literal(&parent.to_string_lossy()))
        }
        _ => {
            return Err(AppError::new(
                "invalidIgnorePattern",
                "Choose a valid ignore pattern.",
                None,
            ));
        }
    };

    ignore_rules::update(path, &rule, file, stop_tracking)
}

pub fn commit(path: &Path, message: &str) -> Result<(), AppError> {
    commit_with_options(path, message, false, false, None)
}

#[derive(Debug, Clone, Default, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CommitPolicy {
    pub sign_off: bool,
    pub allow_empty: bool,
    #[serde(default)]
    pub author: Option<CommitIdentity>,
    #[serde(default)]
    pub committer: Option<CommitIdentity>,
}

#[derive(Debug, Clone, Deserialize, Serialize, specta::Type)]
#[serde(deny_unknown_fields)]
pub struct CommitIdentity {
    pub name: String,
    pub email: String,
}

#[derive(Debug, Clone, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CommitFixupTarget {
    pub oid: String,
    pub expected_head_oid: String,
    pub expected_branch: Option<String>,
}

fn validate_commit_identity(identity: &CommitIdentity) -> Result<(), AppError> {
    let invalid = identity.name.is_empty()
        || identity.name.trim() != identity.name
        || identity.name.len() > 256
        || identity
            .name
            .chars()
            .any(|character| character.is_control() || matches!(character, '<' | '>'))
        || identity.email.is_empty()
        || identity.email.len() > 320
        || identity.email.chars().any(|character| {
            character.is_whitespace() || character.is_control() || matches!(character, '<' | '>')
        })
        || identity.email.split('@').count() != 2
        || identity.email.starts_with('@')
        || identity.email.ends_with('@');
    if invalid {
        return Err(AppError::new(
            "invalidCommitIdentity",
            "Enter a nonempty name and an explicit email for each enabled commit identity override.",
            Some(
                "Names cannot contain control characters or angle brackets. Emails need one @ with text on both sides. Repository configuration is not changed.",
            ),
        ));
    }
    Ok(())
}

pub fn commit_with_options(
    path: &Path,
    message: &str,
    amend: bool,
    skip_hooks: bool,
    sign: Option<bool>,
) -> Result<(), AppError> {
    commit_with_policy(
        path,
        message,
        amend,
        skip_hooks,
        sign,
        &CommitPolicy::default(),
    )
}

pub fn commit_with_policy(
    path: &Path,
    message: &str,
    amend: bool,
    skip_hooks: bool,
    sign: Option<bool>,
    policy: &CommitPolicy,
) -> Result<(), AppError> {
    commit_with_policy_inner(
        path,
        message,
        amend,
        skip_hooks,
        sign,
        policy,
        GitStop::Immediate,
    )
}

fn commit_with_policy_inner(
    path: &Path,
    message: &str,
    amend: bool,
    skip_hooks: bool,
    sign: Option<bool>,
    policy: &CommitPolicy,
    stop: GitStop,
) -> Result<(), AppError> {
    let operations = repository_operation_state(path)?;
    if stop == GitStop::AllowGitCleanup
        && (amend
            || operations.merge
            || operations.rebase
            || operations.rebase_split.is_some()
            || operations.bisect
            || operations.history.is_some()
            || operations.mail_patch
            || operations.history_no_commit)
    {
        return Err(AppError::new(
            "commitCancellationUnavailable",
            "Only an ordinary commit can be canceled.",
            Some("Review the current Git operation before committing."),
        ));
    }
    if let Some(split) = &operations.rebase_split
        && (amend || policy.allow_empty || split.preparing || split.part_count >= 500)
    {
        return Err(AppError::new(
            "rebaseSplitCommit",
            "Create separate ordinary commits for the active split; do not amend its parent.",
            Some(
                "Disable Amend and unchanged-tree permission. A saved but unfinished reset requires Abort. At most 500 split commits are supported.",
            ),
        ));
    }
    if operations.history_no_commit {
        return Err(AppError::new(
            "noCommitReplayInProgress",
            "Finish the no-commit replay before creating a commit.",
            Some(
                "Stage resolved changes and Continue, or choose Finish manually to retain current changes and end the sequence.",
            ),
        ));
    }
    if operations.mail_patch {
        return Err(AppError::new(
            "mailPatchCommit",
            "Finish the paused mail-patch series before creating a commit.",
            Some(
                "Resolve and stage the current patch, then Continue, Skip this patch or Abort in Preferences → Git Features → Mail patches.",
            ),
        ));
    }
    if message.trim().is_empty() {
        return Err(AppError::new(
            "invalidCommitMessage",
            "A commit message is required.",
            None,
        ));
    }
    for identity in policy.author.iter().chain(policy.committer.iter()) {
        validate_commit_identity(identity)?;
    }
    let author = policy
        .author
        .as_ref()
        .map(|identity| format!("{} <{}>", identity.name, identity.email));
    let mut args = vec!["commit"];
    if amend {
        args.push("--amend");
    }
    if skip_hooks {
        args.push("--no-verify");
    }
    if policy.sign_off {
        args.push("--signoff");
    }
    if policy.allow_empty {
        args.push("--allow-empty");
    }
    if let Some(author) = &author {
        args.extend(["--author", author]);
    }
    match sign {
        Some(true) => args.push("--gpg-sign"),
        Some(false) => args.push("--no-gpg-sign"),
        None => {}
    }
    args.extend(["-m", message]);
    let mut environment = Vec::new();
    if let Some(committer) = &policy.committer {
        environment.extend([
            ("GIT_COMMITTER_NAME", committer.name.as_str()),
            ("GIT_COMMITTER_EMAIL", committer.email.as_str()),
        ]);
    }
    let create_commit = || {
        let output = run_git_with_environment_policy(path, &args, &environment, stop)?;
        ensure_success("create the commit", &output)
    };
    if amend
        && !operations.merge
        && !operations.rebase
        && !operations.bisect
        && operations.history.is_none()
    {
        operation_recovery::with_preserved_operation(path, "Before amended commit", create_commit)
    } else {
        create_commit()
    }
}

/// Create a standard `fixup!` commit only against a captured commit that is
/// still reachable from the exact reviewed checkout, and only with staged work.
pub fn create_fixup_commit(
    path: &Path,
    target: &CommitFixupTarget,
    skip_hooks: bool,
    sign: Option<bool>,
) -> Result<(), AppError> {
    validate_commit_oid(&target.oid)?;
    validate_commit_oid(&target.expected_head_oid)?;
    let operations = repository_operation_state(path)?;
    if operations.merge
        || operations.history.is_some()
        || operations.rebase
        || operations.rebase_split.is_some()
        || operations.mail_patch
        || operations.bisect
    {
        return Err(AppError::new(
            "operationInProgress",
            "A fixup commit cannot be created during another Git operation.",
            Some("Finish or abort the active operation, refresh the repository, then try again."),
        ));
    }
    reviewed_commit_head(
        path,
        &target.expected_head_oid,
        target.expected_branch.as_deref(),
    )?;
    let ancestor = run_git(
        path,
        &[
            "merge-base",
            "--is-ancestor",
            &target.oid,
            &target.expected_head_oid,
        ],
    )?;
    if !ancestor.status.success() {
        if ancestor.status.code() == Some(1) {
            return Err(AppError::new(
                "commitNotInHistory",
                "The fixup target is not in the current branch history.",
                Some(
                    "Choose a commit reachable from the current branch, then review the staged changes again.",
                ),
            ));
        }
        ensure_success(
            "verify the fixup target is in the current history",
            &ancestor,
        )?;
    }
    let staged = run_git(path, &["diff", "--cached", "--quiet"])?;
    if staged.status.success() {
        return Err(AppError::new(
            "noStagedChanges",
            "Stage at least one change before creating a fixup commit.",
            Some("The fixup operation never stages working-tree changes automatically."),
        ));
    }
    if staged.status.code() != Some(1) {
        ensure_success("inspect staged changes for a fixup commit", &staged)?;
    }
    let mut args = vec!["commit", "--fixup", &target.oid, "--no-edit"];
    if skip_hooks {
        args.push("--no-verify");
    }
    match sign {
        Some(true) => args.push("--gpg-sign"),
        Some(false) => args.push("--no-gpg-sign"),
        None => {}
    }
    let output = run_git(path, &args)?;
    ensure_success("create the fixup commit", &output)
}

pub fn update_head_message(
    path: &Path,
    expected_oid: &str,
    expected_branch: Option<&str>,
    message: &str,
    skip_hooks: bool,
) -> Result<(), AppError> {
    validate_commit_oid(expected_oid)?;
    let operations = repository_operation_state(path)?;
    if operations.rebase_split.is_some() {
        return Err(AppError::new(
            "rebaseSplitCommit",
            "Message-only amendment is unavailable during a guided split.",
            Some("Create the reviewed split parts without amending the parent, then Continue."),
        ));
    }
    if message.trim().is_empty() {
        return Err(AppError::new(
            "invalidCommitMessage",
            "A commit message is required.",
            None,
        ));
    }
    reviewed_commit_head(path, expected_oid, expected_branch)?;
    let mut args = vec!["commit", "--amend", "--only"];
    if skip_hooks {
        args.push("--no-verify");
    }
    args.extend(["-m", message]);
    let update_message = || {
        reviewed_commit_head(path, expected_oid, expected_branch)?;
        run_mutation(path, &args, "update the commit message")
    };
    if !operations.merge
        && !operations.rebase
        && !operations.bisect
        && operations.history.is_none()
        && !operations.mail_patch
    {
        operation_recovery::with_preserved_operation(
            path,
            "Before commit-message amendment",
            update_message,
        )
    } else {
        update_message()
    }
}

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CommitAuthorInput {
    pub name: String,
    pub email: String,
}

#[derive(Debug, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CommitRewriteCheckout {
    pub head_oid: String,
    pub branch: Option<String>,
}

fn stale_commit_edit() -> AppError {
    AppError::new(
        "staleCommit",
        "The branch or HEAD changed before the commit edit could be saved.",
        Some("Refresh the repository and review the edit again."),
    )
}

/// Return the reviewed full branch ref, or None for a detached HEAD.
fn reviewed_commit_head(
    path: &Path,
    expected_oid: &str,
    expected_branch: Option<&str>,
) -> Result<Option<String>, AppError> {
    let head = run_git(path, &["rev-parse", "--verify", "HEAD"])?;
    ensure_success("read the current commit", &head)?;
    if String::from_utf8_lossy(&head.stdout).trim() != expected_oid {
        return Err(stale_commit_edit());
    }
    let symbolic = run_git(path, &["symbolic-ref", "--quiet", "--no-recurse", "HEAD"])?;
    if symbolic.status.success() {
        let target = std::str::from_utf8(&symbolic.stdout)
            .map_err(|_| stale_commit_edit())?
            .trim_end_matches(['\r', '\n']);
        let name = target
            .strip_prefix("refs/heads/")
            .ok_or_else(stale_commit_edit)?;
        if Some(name) != expected_branch {
            return Err(stale_commit_edit());
        }
        Ok(Some(target.to_owned()))
    } else if symbolic.status.code() == Some(1) && expected_branch.is_none() {
        Ok(None)
    } else {
        Err(stale_commit_edit())
    }
}

const MAX_EDITED_HISTORY_COMMITS: usize = 5_000;

/// Changes the message and author of `target_oid`, which must be HEAD or one
/// of its ancestors. Later commits are recreated with their original trees,
/// authors and messages, so the index and working tree are left untouched.
pub fn edit_commit(
    path: &Path,
    expected_head: &str,
    expected_branch: Option<&str>,
    target_oid: &str,
    message: &str,
    author: &CommitAuthorInput,
    skip_hooks: bool,
) -> Result<(), AppError> {
    validate_commit_oid(expected_head)?;
    validate_commit_oid(target_oid)?;
    let state = repository_operation_state(path)?;
    if state.merge
        || state.history.is_some()
        || state.rebase
        || state.rebase_split.is_some()
        || state.mail_patch
        || state.bisect
    {
        return Err(AppError::new(
            "operationInProgress",
            "Commits can't be edited while another Git operation is in progress.",
            Some("Finish or abort the current operation, then try again."),
        ));
    }
    if message.trim().is_empty() {
        return Err(AppError::new(
            "invalidCommitMessage",
            "A commit message is required.",
            None,
        ));
    }
    if message.len() > MAX_COMMIT_MESSAGE_BYTES {
        return Err(AppError::new(
            "invalidCommitMessage",
            "The commit message is too long.",
            None,
        ));
    }
    let name = author.name.trim();
    let email = author.email.trim();
    validate_author_part(name, "name")?;
    validate_author_part(email, "email")?;

    let reviewed_ref = reviewed_commit_head(path, expected_head, expected_branch)?;
    let identity = format!("{name} <{email}>");
    if target_oid == expected_head {
        let date = run_git(path, &["log", "-1", "--format=%ad", "--date=raw", "HEAD"])?;
        ensure_success("read the author date", &date)?;
        let date = format!("@{}", String::from_utf8_lossy(&date.stdout).trim());
        let mut args = vec!["commit", "--amend", "--only"];
        if skip_hooks {
            args.push("--no-verify");
        }
        args.extend(["--author", &identity, "--date", &date, "-m", message]);
        reviewed_commit_head(path, expected_head, expected_branch)?;
        return run_mutation(path, &args, "edit the commit");
    }

    let ancestor = run_git(
        path,
        &["merge-base", "--is-ancestor", target_oid, expected_head],
    )?;
    if !ancestor.status.success() {
        return Err(AppError::new(
            "commitNotInHistory",
            "Only commits in the current history can be edited.",
            Some("Check out a branch that contains this commit, then try again."),
        ));
    }
    let range = format!("{target_oid}..{expected_head}");
    let descendants = run_git(
        path,
        &[
            "rev-list",
            "--topo-order",
            "--reverse",
            "--ancestry-path",
            &range,
        ],
    )?;
    ensure_success("list the commits to rewrite", &descendants)?;
    let descendants = String::from_utf8_lossy(&descendants.stdout)
        .lines()
        .map(str::to_owned)
        .collect::<Vec<_>>();
    if descendants.len() >= MAX_EDITED_HISTORY_COMMITS {
        return Err(AppError::new(
            "historyTooLong",
            "Too many later commits would have to be rewritten.",
            Some("Use an interactive rebase for edits this far back."),
        ));
    }
    let cleaned = run_git_with_input_output(path, &["stripspace"], message.as_bytes())?;
    ensure_success("clean up the commit message", &cleaned)?;
    let sign = run_git(path, &["config", "--type=bool", "commit.gpgSign"])?;
    let sign = sign.status.success() && String::from_utf8_lossy(&sign.stdout).trim() == "true";

    let mut rewritten = std::collections::HashMap::<String, String>::new();
    for oid in std::iter::once(target_oid.to_owned()).chain(descendants) {
        let raw = run_git(path, &["cat-file", "commit", &oid])?;
        ensure_success("read a commit", &raw)?;
        let original = parse_raw_commit(&raw.stdout)?;
        let edited = oid == target_oid;
        let tree = original.tree.clone();
        let mut args = vec![];
        if let Some(encoding) = original.encoding.as_deref().filter(|_| !edited) {
            args.extend(["-c".to_owned(), format!("i18n.commitEncoding={encoding}")]);
        }
        args.extend(["commit-tree".to_owned(), tree]);
        for parent in &original.parents {
            args.push("-p".into());
            args.push(rewritten.get(parent).unwrap_or(parent).clone());
        }
        if sign {
            args.push("-S".into());
        }
        args.extend(["-F".into(), "-".into()]);
        let (author_name, author_email) = if edited {
            (name.to_owned(), email.to_owned())
        } else {
            (original.author_name.clone(), original.author_email.clone())
        };
        let author_date = format!("@{}", original.author_date);
        let environment = [
            ("GIT_AUTHOR_NAME", std::ffi::OsStr::new(&author_name)),
            ("GIT_AUTHOR_EMAIL", std::ffi::OsStr::new(&author_email)),
            ("GIT_AUTHOR_DATE", std::ffi::OsStr::new(&author_date)),
        ];
        let input = if edited {
            cleaned.stdout.as_slice()
        } else {
            original.message.as_slice()
        };
        let arguments = args.iter().map(String::as_str).collect::<Vec<_>>();
        let created = run_git_with_input_environment(path, &arguments, input, &environment)?;
        ensure_success("rewrite a commit", &created)?;
        let created = String::from_utf8_lossy(&created.stdout).trim().to_owned();
        validate_commit_oid(&created)?;
        rewritten.insert(oid, created);
    }
    let new_head = rewritten
        .get(expected_head)
        .cloned()
        .ok_or_else(|| AppError::new("rewriteFailed", "The edited history is incomplete.", None))?;
    let reflog = format!(
        "Git Khronos: edit commit {}",
        &target_oid[..12.min(target_oid.len())]
    );
    reviewed_commit_head(path, expected_head, expected_branch)?;
    // Don't rediscover the write target after building the replacement graph.
    // Use the reviewed ref and let Git compare-and-swap its expected tip.
    let output = run_git(
        path,
        &[
            "update-ref",
            "--no-deref",
            "-m",
            &reflog,
            reviewed_ref.as_deref().unwrap_or("HEAD"),
            &new_head,
            expected_head,
        ],
    )?;
    if !output.status.success() {
        return Err(stale_commit_edit());
    }
    Ok(())
}

fn validate_author_part(value: &str, label: &str) -> Result<(), AppError> {
    if value.is_empty() || value.len() > 1_024 || value.contains(['<', '>', '\n', '\r', '\0']) {
        return Err(AppError::new(
            "invalidAuthor",
            format!("Enter a valid author {label}."),
            Some(
                "Author names and emails can't be empty or contain angle brackets or line breaks.",
            ),
        ));
    }
    Ok(())
}

struct RawCommit {
    tree: String,
    parents: Vec<String>,
    author_name: String,
    author_email: String,
    author_date: String,
    encoding: Option<String>,
    message: Vec<u8>,
}

fn parse_raw_commit(raw: &[u8]) -> Result<RawCommit, AppError> {
    let invalid = || AppError::new("invalidCommit", "Git returned an unreadable commit.", None);
    let split = raw
        .windows(2)
        .position(|pair| pair == b"\n\n")
        .ok_or_else(invalid)?;
    let headers = std::str::from_utf8(&raw[..split]).map_err(|_| invalid())?;
    let mut commit = RawCommit {
        tree: String::new(),
        parents: Vec::new(),
        author_name: String::new(),
        author_email: String::new(),
        author_date: String::new(),
        encoding: None,
        message: raw[split + 2..].to_vec(),
    };
    for line in headers.lines().filter(|line| !line.starts_with(' ')) {
        let (key, value) = line.split_once(' ').unwrap_or((line, ""));
        match key {
            "tree" => commit.tree = value.to_owned(),
            "parent" => commit.parents.push(value.to_owned()),
            "encoding" => commit.encoding = Some(value.to_owned()),
            "author" => {
                let open = value.find(" <").ok_or_else(invalid)?;
                let close = value.rfind("> ").ok_or_else(invalid)?;
                if close < open {
                    return Err(invalid());
                }
                commit.author_name = value[..open].to_owned();
                commit.author_email = value[open + 2..close].to_owned();
                commit.author_date = value[close + 2..].to_owned();
            }
            _ => {}
        }
    }
    if commit.tree.is_empty() || commit.author_date.is_empty() {
        return Err(invalid());
    }
    Ok(commit)
}

fn switch_checkout(path: &Path, target: &[&str], operation: &str) -> Result<(), AppError> {
    // A switch is not consent to create a guessed branch, overwrite an
    // ignored local file, or move an initialized nested checkout.
    let mut args = vec![
        "switch",
        "--no-guess",
        "--no-overwrite-ignore",
        "--no-recurse-submodules",
    ];
    args.extend_from_slice(target);
    run_mutation(path, &args, operation)
}

pub fn checkout_branch(path: &Path, name: &str) -> Result<(), AppError> {
    validate_branch_name(path, name)?;
    switch_checkout(path, &["--", name], "switch branches").map_err(|mut error| {
        // Git makes the switch decision. Use fresh refs and registrations to
        // classify a refusal rather than parsing Git's prose.
        if error.kind == "gitFailure" {
            let reference = format!("refs/heads/{name}");
            if run_git(path, &["show-ref", "--verify", "--quiet", &reference])
                .is_ok_and(|output| output.status.code() == Some(1))
            {
                return AppError::new(
                    "localBranchNotFound",
                    format!("Local branch '{name}' no longer exists."),
                    Some("Refresh the repository. To create a tracking branch, explicitly select its remote branch."),
                );
            }
            if worktree_diagnostics::branch_has_other_checkout(path, name).unwrap_or(false) {
                error.kind = "branchInAnotherWorktree".into();
            }
        }
        error
    })
}

pub fn checkout_remote_branch(path: &Path, name: &str) -> Result<(), AppError> {
    validate_branch_name(path, name)?;
    let (_, local_name) = name.split_once('/').ok_or_else(|| {
        AppError::new(
            "invalidRemoteBranch",
            "Select a branch that belongs to a configured remote.",
            None,
        )
    })?;
    if local_name == "HEAD" {
        return Err(AppError::new(
            "invalidRemoteBranch",
            "Select a remote branch instead of the remote HEAD alias.",
            None,
        ));
    }
    validate_branch_name(path, local_name)?;
    let reference = format!("refs/remotes/{name}");
    let output = run_git(path, &["show-ref", "--verify", "--quiet", &reference])?;
    if !output.status.success() {
        return Err(AppError::new(
            "remoteBranchNotFound",
            format!("Remote branch '{name}' no longer exists."),
            Some("Fetch the remotes and try again."),
        ));
    }
    switch_checkout(
        path,
        &["--track", "--", &reference],
        "create a local tracking branch",
    )
}

pub fn set_branch_upstream(
    path: &Path,
    branch: &str,
    upstream: Option<&str>,
) -> Result<(), AppError> {
    validate_branch_name(path, branch)?;
    let local_reference = format!("refs/heads/{branch}");
    let local = run_git(path, &["show-ref", "--verify", "--quiet", &local_reference])?;
    if !local.status.success() {
        return Err(AppError::new(
            "localBranchNotFound",
            format!("Local branch '{branch}' no longer exists."),
            Some("Refresh the repository and try again."),
        ));
    }
    if let Some(upstream) = upstream {
        validate_branch_name(path, upstream)?;
        let remote_reference = format!("refs/remotes/{upstream}");
        let remote = run_git(
            path,
            &["show-ref", "--verify", "--quiet", &remote_reference],
        )?;
        if !remote.status.success() {
            return Err(AppError::new(
                "remoteBranchNotFound",
                format!("Remote branch '{upstream}' no longer exists."),
                Some("Fetch the remotes and try again."),
            ));
        }
        run_mutation(
            path,
            &["branch", "--set-upstream-to", upstream, branch],
            "set that branch upstream",
        )
    } else {
        run_mutation(
            path,
            &["branch", "--unset-upstream", branch],
            "unset that branch upstream",
        )
    }
}

pub fn create_branch(path: &Path, name: &str) -> Result<(), AppError> {
    validate_branch_name(path, name)?;
    switch_checkout(path, &["-c", name], "create the branch")
}

pub fn create_branch_at(path: &Path, name: &str, oid: &str) -> Result<(), AppError> {
    validate_branch_name(path, name)?;
    validate_commit_oid(oid)?;
    switch_checkout(
        path,
        &["-c", name, "--", oid],
        "create the branch at that commit",
    )
}

pub fn create_branch_reference(path: &Path, name: &str, oid: &str) -> Result<(), AppError> {
    validate_branch_name(path, name)?;
    validate_commit_oid(oid)?;
    run_mutation(
        path,
        &["branch", "--", name, oid],
        "create the branch at that commit",
    )
}

pub fn create_worktree(
    path: &Path,
    parent: &Path,
    folder: &str,
    branch: &str,
    base: &str,
) -> Result<(), AppError> {
    validate_parent_directory(parent)?;
    validate_folder_name(folder)?;
    validate_branch_name(path, branch)?;
    validate_commitish(path, base)?;
    let destination = parent.join(folder);
    if destination.exists() {
        return Err(AppError::new(
            "destinationExists",
            "That worktree destination already exists.",
            Some("Choose another folder name or parent directory."),
        ));
    }
    let destination_text = destination.to_string_lossy().into_owned();
    run_mutation(
        path,
        &[
            "worktree",
            "add",
            "-b",
            branch,
            "--",
            &destination_text,
            base,
        ],
        "create that session worktree",
    )
}

pub fn create_worktree_for_branch(
    path: &Path,
    parent: &Path,
    folder: &str,
    branch: &str,
) -> Result<(), AppError> {
    validate_parent_directory(parent)?;
    validate_folder_name(folder)?;
    validate_branch_name(path, branch)?;
    validate_commitish(path, branch)?;
    let destination = parent.join(folder);
    if destination.exists() {
        return Err(AppError::new(
            "destinationExists",
            "That worktree destination already exists.",
            Some("Choose another folder name or parent directory."),
        ));
    }
    let destination_text = destination.to_string_lossy().into_owned();
    run_mutation(
        path,
        &["worktree", "add", "--", &destination_text, branch],
        "create a worktree for that branch",
    )
}

pub fn set_worktree_locked(path: &Path, target: &str, locked: bool) -> Result<(), AppError> {
    set_worktree_locked_with_reason(path, target, locked, None)
}

pub fn set_worktree_locked_with_reason(
    path: &Path,
    target: &str,
    locked: bool,
    reason: Option<&str>,
) -> Result<(), AppError> {
    let worktree = managed_worktree(path, target)?;
    if worktree.current {
        return Err(AppError::new(
            "currentWorktree",
            "The currently open worktree cannot be locked here.",
            Some("Open another worktree first."),
        ));
    }
    if !locked && reason.is_some() {
        return Err(AppError::new(
            "invalidWorktreeLockReason",
            "A lock reason can only be supplied while locking a worktree.",
            None,
        ));
    }
    if reason.is_some_and(|reason| reason.chars().count() > 500 || reason.contains('\0')) {
        return Err(AppError::new(
            "invalidWorktreeLockReason",
            "A worktree lock reason must be no more than 500 characters and cannot contain NUL.",
            Some("Shorten the reason and retry. The worktree was not changed."),
        ));
    }
    let mut args = vec!["worktree".to_owned()];
    args.push(if locked { "lock" } else { "unlock" }.to_owned());
    if locked && let Some(reason) = reason.filter(|reason| !reason.trim().is_empty()) {
        args.push("--reason".to_owned());
        args.push(reason.to_owned());
    }
    args.push(target.to_owned());
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    run_mutation(
        path,
        &args,
        if locked {
            "lock that worktree"
        } else {
            "unlock that worktree"
        },
    )
}

pub fn remove_worktree(
    path: &Path,
    target: &str,
    delete_branch: bool,
    force: bool,
) -> Result<(), AppError> {
    let worktree = managed_worktree(path, target)?;
    if worktree.current {
        return Err(AppError::new(
            "currentWorktree",
            "The currently open worktree cannot be removed.",
            Some("Open another worktree first."),
        ));
    }
    if worktree.locked {
        return Err(AppError::new(
            "lockedWorktree",
            "Unlock that worktree before removing it.",
            None,
        ));
    }
    let branch_to_delete = if delete_branch {
        Some(worktree.branch.clone().ok_or_else(|| {
            AppError::new(
                "detachedWorktree",
                "That worktree did not have a branch to delete.",
                None,
            )
        })?)
    } else {
        None
    };
    let mut arguments = vec!["worktree", "remove"];
    if force {
        arguments.push("--force");
    }
    arguments.push(target);
    let Some(branch) = branch_to_delete else {
        return run_mutation(path, &arguments, "remove that worktree");
    };
    let affected_checkout = Path::new(target);
    let changes = read_status(affected_checkout)?.entry_count;
    let (tip, record) = protect_branch_tip(path, &branch, Some(&worktree.oid)).map_err(|error| {
        if error.kind == "branchDeleteReviewChanged" {
            error
        } else {
            AppError::new(
                "worktreeRecoveryUnavailable",
                "The worktree was not removed because its branch recovery could not be saved.",
                Some("Check repository storage and permissions. Retry only once recovery is available."),
            )
        }
    })?;
    let reference = format!("refs/heads/{branch}");
    let removed = std::cell::Cell::new(false);
    operation_recovery::with_commit_recovery(
        path,
        record,
        || {
            let current = managed_worktree(path, target)?;
            if current.branch.as_deref() != Some(branch.as_str())
                || current.oid != tip
                || current.current
                || current.locked
                || read_status(affected_checkout)?.entry_count != changes
            {
                return Err(AppError::new(
                    "worktreeRemovalChanged",
                    "The linked checkout changed while branch recovery was saved. No worktree was removed.",
                    Some("Refresh and review the linked checkout again."),
                ));
            }
            run_mutation(path, &arguments, "remove that worktree")?;
            removed.set(true);
            let incomplete = || {
                AppError::new(
                    "worktreeRemovedBranchRemovalIncomplete",
                    "The worktree was removed, but its branch deletion did not complete.",
                    Some(
                        "The original branch tip was saved in Recovery History. Refresh and review the current branch before deleting it separately.",
                    ),
                )
            };
            if reference_tip(path, &reference).as_deref() != Some(tip.as_str()) {
                return Err(incomplete());
            }
            run_mutation(
                path,
                &["branch", "-D", "--", &branch],
                "delete that worktree branch",
            )
            .map_err(|_| incomplete())
        },
        || !removed.get() && reference_tip(path, &reference).as_deref() == Some(tip.as_str()),
    )
}

pub fn checkout_commit(path: &Path, oid: &str) -> Result<(), AppError> {
    validate_commit_oid(oid)?;
    switch_checkout(path, &["--detach", "--", oid], "check out that commit")
}

/// Revalidate the checkout shown by the detach review. Git still owns the
/// actual switch and refuses conflicting index or working-tree changes.
pub fn checkout_commit_reviewed(
    path: &Path,
    oid: &str,
    expected_head_oid: Option<&str>,
    expected_branch: Option<&str>,
) -> Result<(), AppError> {
    validate_commit_oid(oid)?;
    if let Some(head) = expected_head_oid {
        validate_commit_oid(head)?;
    }
    let stale = || {
        AppError::new(
            "staleCheckout",
            "The branch or HEAD changed before this commit could be checked out.",
            Some("Refresh and review the checkout again."),
        )
    };
    let head = run_git(path, &["rev-parse", "--verify", "--quiet", "HEAD"])?;
    if !head.status.success() && head.status.code() != Some(1) {
        ensure_success("read the current commit", &head)?;
    }
    let actual_head = if head.status.success() {
        Some(
            std::str::from_utf8(&head.stdout)
                .map_err(|_| stale())?
                .trim(),
        )
    } else {
        None
    };
    let symbolic = run_git(path, &["symbolic-ref", "--quiet", "HEAD"])?;
    if !symbolic.status.success() && symbolic.status.code() != Some(1) {
        ensure_success("read the current branch", &symbolic)?;
    }
    let actual_branch = if symbolic.status.success() {
        Some(
            std::str::from_utf8(&symbolic.stdout)
                .map_err(|_| stale())?
                .trim_end_matches(['\r', '\n'])
                .strip_prefix("refs/heads/")
                .ok_or_else(stale)?,
        )
    } else {
        None
    };
    if actual_head != expected_head_oid
        || actual_branch != expected_branch
        || (actual_head.is_none() && actual_branch.is_none())
    {
        return Err(stale());
    }
    checkout_commit(path, oid)
}

pub fn rename_branch(path: &Path, old_name: &str, new_name: &str) -> Result<(), AppError> {
    validate_branch_name(path, old_name)?;
    validate_branch_name(path, new_name)?;
    run_mutation(
        path,
        &["branch", "--move", old_name, new_name],
        "rename that branch",
    )
}

fn reference_tip(path: &Path, reference: &str) -> Option<String> {
    run_git(path, &["rev-parse", "--verify", "--quiet", reference])
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

fn branch_delete_review_changed() -> AppError {
    AppError::new(
        "branchDeleteReviewChanged",
        "The selected branch moved or no longer exists. No branch was deleted.",
        Some("Refresh the repository and open the branch menu again."),
    )
}

fn protect_branch_tip(
    path: &Path,
    name: &str,
    expected_oid: Option<&str>,
) -> Result<(String, OperationRecovery), AppError> {
    let reference = format!("refs/heads/{name}");
    let tip = reference_tip(path, &reference);
    if let Some(expected) = expected_oid
        && !tip
            .as_deref()
            .is_some_and(|oid| oid.eq_ignore_ascii_case(expected))
    {
        return Err(branch_delete_review_changed());
    }
    let tip = tip.ok_or_else(|| {
        AppError::new(
            "branchNotFound",
            format!("{name} no longer exists."),
            Some("Refresh the repository and choose the branch again."),
        )
    })?;
    let record =
        operation_recovery::preserve_commits(path, &format!("Delete branch {name}"), &tip, None)?;
    Ok((tip, record))
}

pub fn delete_branch(path: &Path, name: &str, force: bool) -> Result<(), AppError> {
    delete_branch_inner(path, name, force, None)
}

pub fn delete_branch_with_review(
    path: &Path,
    name: &str,
    force: bool,
    expected_oid: &str,
) -> Result<(), AppError> {
    validate_commit_oid(expected_oid)?;
    delete_branch_inner(path, name, force, Some(expected_oid))
}

fn delete_branch_inner(
    path: &Path,
    name: &str,
    force: bool,
    expected_oid: Option<&str>,
) -> Result<(), AppError> {
    validate_branch_name(path, name)?;
    let reference = format!("refs/heads/{name}");
    let (tip, record) = protect_branch_tip(path, name, expected_oid)?;
    operation_recovery::with_commit_recovery(
        path,
        record,
        || {
            // Preserve Git's checked-out worktree and merged-branch checks.
            // Review again after capturing recovery, immediately before Git.
            if expected_oid.is_some()
                && reference_tip(path, &reference).as_deref() != Some(tip.as_str())
            {
                return Err(branch_delete_review_changed());
            }
            let output = run_git(path, &["branch", if force { "-D" } else { "-d" }, name])?;
            if !force && !output.status.success() && is_unmerged_branch_refusal(&output.stderr) {
                // Report the safety refusal distinctly so the interface can offer an explicit force delete.
                return Err(AppError::new(
                    "branchNotMerged",
                    format!(
                        "{name} has commits that are not merged into its upstream or the current branch."
                    ),
                    Some("Deleting it anyway can make those commits unreachable from any branch."),
                ));
            }
            ensure_success("delete that branch", &output)
        },
        || reference_tip(path, &reference).as_deref() == Some(tip.as_str()),
    )
}

fn is_unmerged_branch_refusal(stderr: &[u8]) -> bool {
    String::from_utf8_lossy(stderr).contains("is not fully merged")
}

/// The two local branch tips a user reviewed, in the native operation's
/// direction: receive into the checked-out branch, bring in the source.
#[derive(Debug, Clone, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct BranchIntegrationReview {
    pub receiving_branch: String,
    pub receiving_oid: String,
    pub source_branch: String,
    pub source_oid: String,
}

fn local_branch_ref_and_tip(path: &Path, name: &str) -> Result<(String, String), AppError> {
    validate_branch_name(path, name)?;
    let reference = format!("refs/heads/{name}");
    // Unlike rev-parse, show-ref --verify cannot fall back to tags or remote refs.
    let output = run_git(path, &["show-ref", "--verify", "--hash", "--", &reference])?;
    if !output.status.success() {
        return Err(AppError::new(
            "branchNotFound",
            format!("Local branch '{name}' no longer exists."),
            Some("Refresh the repository and choose the branch again."),
        ));
    }
    let tip = String::from_utf8_lossy(&output.stdout).trim().to_owned();
    validate_commit_oid(&tip)?;
    Ok((reference, tip))
}

fn integration_review_changed() -> AppError {
    AppError::new(
        "integrationReviewChanged",
        "The checked-out branch or a reviewed branch tip changed. No integration was started.",
        Some("Refresh the repository and review both branches again."),
    )
}

fn validate_integration_review(
    path: &Path,
    review: &BranchIntegrationReview,
) -> Result<(String, String), AppError> {
    validate_commit_oid(&review.receiving_oid)?;
    validate_commit_oid(&review.source_oid)?;
    let stale_if_missing = |error: AppError| {
        if error.kind == "branchNotFound" {
            integration_review_changed()
        } else {
            error
        }
    };
    let (receiving_ref, receiving_tip) =
        local_branch_ref_and_tip(path, &review.receiving_branch).map_err(stale_if_missing)?;
    let (_, source_tip) =
        local_branch_ref_and_tip(path, &review.source_branch).map_err(stale_if_missing)?;
    if review.receiving_branch == review.source_branch
        || !receiving_tip.eq_ignore_ascii_case(&review.receiving_oid)
        || !source_tip.eq_ignore_ascii_case(&review.source_oid)
    {
        return Err(integration_review_changed());
    }
    Ok((receiving_ref, source_tip))
}

pub fn checkout_branch_for_integration(
    path: &Path,
    name: &str,
    review: &BranchIntegrationReview,
) -> Result<(), AppError> {
    if name != review.receiving_branch {
        return Err(integration_review_changed());
    }
    validate_integration_review(path, review)?;
    switch_checkout(path, &["--", name], "switch branches")
}

pub fn integrate_branch(path: &Path, name: &str, strategy: &str) -> Result<(), AppError> {
    integrate_branch_with_review(path, name, strategy, None)
}

fn ensure_review_receiving_checkout(
    path: &Path,
    receiving_ref: &str,
    receiving_oid: &str,
) -> Result<(), AppError> {
    let head = run_git(path, &["symbolic-ref", "--quiet", "HEAD"])?;
    if !head.status.success()
        || String::from_utf8_lossy(&head.stdout).trim() != receiving_ref
        || !reference_tip(path, "HEAD").is_some_and(|oid| oid.eq_ignore_ascii_case(receiving_oid))
    {
        return Err(integration_review_changed());
    }
    Ok(())
}

pub fn integrate_branch_with_review(
    path: &Path,
    name: &str,
    strategy: &str,
    review: Option<&BranchIntegrationReview>,
) -> Result<(), AppError> {
    // Reject unsupported strategies before looking up refs or changing Git state.
    if !matches!(strategy, "merge" | "ff-only" | "squash" | "rebase") {
        return Err(AppError::new(
            "invalidIntegrationStrategy",
            "That branch integration strategy is not supported.",
            Some("Choose merge, fast-forward, squash, or rebase."),
        ));
    }
    let (operand, receiving) = if let Some(review) = review {
        if review.source_branch != name {
            return Err(integration_review_changed());
        }
        let (receiving_ref, source_tip) = validate_integration_review(path, review)?;
        ensure_review_receiving_checkout(path, &receiving_ref, &review.receiving_oid)?;
        // Git consumes the actual reviewed object, never a source ref that
        // could resolve differently between the check and process startup.
        (
            source_tip,
            Some((receiving_ref, review.receiving_oid.as_str())),
        )
    } else {
        (local_branch_ref_and_tip(path, name)?.0, None)
    };
    if strategy == "rebase" {
        merge_checkout_guard::ensure_rebase_start_preserves_ignored_files(path, None, &operand)?;
        if let Some((receiving_ref, receiving_oid)) = receiving.as_ref() {
            ensure_review_receiving_checkout(path, receiving_ref, receiving_oid)?;
        }
        // A reviewed integration authorizes rewriting the receiving branch,
        // not any sibling refs that happen to point into the replayed range.
        let args: &[&str] = if review.is_some() {
            &["-c", "rebase.updateRefs=false", "rebase", "--", &operand]
        } else {
            &["rebase", "--", &operand]
        };
        return run_mutation(path, args, "integrate that branch");
    }
    if strategy != "ff-only" {
        merge_checkout_guard::ensure_ignored_files_preserved(path, &operand)?;
        if let Some((receiving_ref, receiving_oid)) = receiving {
            ensure_review_receiving_checkout(path, &receiving_ref, receiving_oid)?;
        }
    }
    let message = format!("Merge branch '{name}'");
    let mut args = vec![
        "-c",
        "submodule.recurse=false",
        "merge",
        "--no-overwrite-ignore",
    ];
    match strategy {
        "merge" => {
            args.extend(["--no-edit", "--no-squash"]);
            if review.is_some() {
                args.extend(["-m", &message]);
            }
        }
        "ff-only" => args.extend(["--ff-only", "--no-squash"]),
        "squash" => args.push("--squash"),
        _ => unreachable!(),
    }
    args.extend(["--", &operand]);
    run_mutation(path, &args, "integrate that branch")
}

pub fn continue_merge(path: &Path) -> Result<(), AppError> {
    if !repository_operation_state(path)?.merge {
        return Err(AppError::new(
            "mergeNotInProgress",
            "No merge is currently in progress.",
            None,
        ));
    }
    run_mutation(
        path,
        &["-c", "core.editor=true", "merge", "--continue"],
        "continue the merge",
    )
}

pub fn abort_merge(path: &Path) -> Result<(), AppError> {
    if !repository_operation_state(path)?.merge {
        return Err(AppError::new(
            "mergeNotInProgress",
            "No merge is currently in progress.",
            None,
        ));
    }
    merge_checkout_guard::ensure_recovery_reset_preserves_ignored_files(
        path,
        merge_checkout_guard::RecoveryReset::MergeAbort,
    )?;
    run_mutation(path, &["merge", "--abort"], "abort the merge")
}

pub fn prepare_interactive_rebase(
    path: &Path,
    source: &str,
    target: &str,
) -> Result<InteractiveRebasePlan, AppError> {
    prepare_interactive_rebase_with_selection(path, source, target, None)
}

pub fn prepare_interactive_rebase_with_selection(
    path: &Path,
    source: &str,
    target: &str,
    selection: Option<&[String]>,
) -> Result<InteractiveRebasePlan, AppError> {
    prepare_interactive_rebase_with_options(path, source, target, selection, false)
}

pub fn prepare_interactive_rebase_with_options(
    path: &Path,
    source: &str,
    target: &str,
    selection: Option<&[String]>,
    root: bool,
) -> Result<InteractiveRebasePlan, AppError> {
    prepare_rebase_review(path, source, target, selection, root, false, None)
}

fn prepare_rebase_review(
    path: &Path,
    source: &str,
    target: &str,
    selection: Option<&[String]>,
    root: bool,
    preserve_merges: bool,
    reviewed_tips: Option<&InteractiveRebaseTips>,
) -> Result<InteractiveRebasePlan, AppError> {
    validate_branch_name(path, source)?;
    validate_branch_name(path, target)?;
    if root {
        if source != target || selection.is_some() {
            return Err(AppError::new(
                "invalidRootRebase",
                "Whole-history editing requires the current local branch without a selected range.",
                Some("Moving an entire history onto another base is a separate workflow."),
            ));
        }
        let shallow = run_git(path, &["rev-parse", "--is-shallow-repository"])?;
        ensure_success("check complete history for root editing", &shallow)?;
        if shallow.stdout != b"false\n" {
            return Err(AppError::new(
                "shallowRootRebase",
                "Whole-history editing requires complete history, not a shallow boundary.",
                Some("Deepen the repository to its actual root and prepare a fresh review."),
            ));
        }
    } else if let Some(oids) = selection {
        if source != target || oids.is_empty() || oids.len() > MAX_INTERACTIVE_REBASE_COMMITS {
            return Err(AppError::new(
                "invalidRebaseSelection",
                "Select 1-500 consecutive commits to edit on the current local branch.",
                Some(
                    "Selected-range editing keeps the original base; it does not move history to another branch.",
                ),
            ));
        }
        let mut seen = HashSet::new();
        for oid in oids {
            validate_commit_oid(oid)?;
            if !seen.insert(oid.to_ascii_lowercase()) {
                return Err(AppError::new(
                    "invalidRebaseSelection",
                    "A rebase selection cannot contain duplicate commits.",
                    None,
                ));
            }
        }
    } else if source == target {
        return Err(AppError::new(
            "invalidInteractiveRebase",
            "Choose two different branches for interactive rebase.",
            None,
        ));
    }
    if rebase_in_progress(path)? {
        return Err(AppError::new(
            "rebaseInProgress",
            "An interactive rebase is already in progress.",
            Some("Continue, skip, or abort the active rebase first."),
        ));
    }
    let status = read_status(path)?;
    if status.merge_in_progress || status.history_operation.is_some() || status.bisect_in_progress {
        return Err(AppError::new(
            "historyOperationInProgress",
            "Finish or abort the active Git operation before preparing interactive rebase.",
            None,
        ));
    }
    if status.entry_count != 0 || status.entries_truncated {
        return Err(AppError::new(
            "dirtyWorkingTree",
            "Commit or stash working directory changes before interactive rebase.",
            None,
        ));
    }
    require_visible_replay_index(path)?;
    require_no_git_sequence(path)?;
    if selection.is_some() || root || preserve_merges {
        let head = run_git(path, &["symbolic-ref", "--quiet", "HEAD"])?;
        ensure_success("identify the branch for history editing", &head)?;
        if head.stdout != format!("refs/heads/{source}\n").as_bytes() {
            return Err(AppError::new(
                "staleInteractiveRebase",
                "The reviewed history belongs to a different current branch.",
                Some("Return to its local branch and prepare a fresh review."),
            ));
        }
    }
    let (worktrees, truncated) = run_git_with_stdout_limit(
        path,
        &["worktree", "list", "--porcelain", "-z"],
        1024 * 1024,
    )?;
    if truncated {
        return Err(AppError::new(
            "interactiveRebasePlanIncomplete",
            "The complete worktree list exceeds the interactive rebase review limit.",
            None,
        ));
    }
    ensure_success("check source branch occupancy", &worktrees)?;
    let registrations = worktree_diagnostics::parse_registrations(&worktrees.stdout)?;
    let current_path = resolve_repository(path)?;
    for registration in registrations {
        if registration.branch.as_deref() != Some(source) {
            continue;
        }
        let current =
            fs::canonicalize(&registration.path).is_ok_and(|registered| current_path == registered);
        if !current {
            return Err(AppError::new(
                "branchInAnotherWorktree",
                "The source branch is checked out in another worktree.",
                Some(
                    "Open its worktree to review and rebase that branch. Missing or locked registrations still occupy their branches.",
                ),
            ));
        }
    }
    for branch in [source, target] {
        let reference = format!("refs/heads/{branch}");
        let output = run_git(path, &["show-ref", "--verify", "--quiet", &reference])?;
        if !output.status.success() {
            return Err(AppError::new(
                "unknownBranch",
                format!("Local branch '{branch}' no longer exists."),
                Some("Refresh the repository and choose another branch."),
            ));
        }
    }
    let source_ref = format!("refs/heads/{source}");
    let target_ref = format!("refs/heads/{target}");
    let source_oid = interactive_rebase_tip(path, &source_ref)?;
    let target_oid = if source_ref == target_ref {
        source_oid.clone()
    } else {
        interactive_rebase_tip(path, &target_ref)?
    };
    if reviewed_tips
        .is_some_and(|tips| tips.source_oid != source_oid || tips.target_oid != target_oid)
    {
        return Err(stale_interactive_rebase_tips());
    }
    let base = if root {
        String::new()
    } else if let Some(oids) = selection {
        let output = run_git(
            path,
            &["rev-list", "--parents", "--no-walk", &oids[0], "--"],
        )?;
        ensure_success("inspect the selected range boundary", &output)?;
        let text = std::str::from_utf8(&output.stdout).map_err(|_| {
            AppError::new(
                "invalidRebaseSelection",
                "Git returned unsupported range boundary metadata.",
                None,
            )
        })?;
        let fields: Vec<_> = text.split_whitespace().collect();
        if fields.len() != 2 || !fields[0].eq_ignore_ascii_case(&oids[0]) {
            return Err(AppError::new(
                "invalidRebaseSelection",
                "The first selected commit must have exactly one available parent.",
                Some(
                    "Root, shallow-boundary and merge-start editing require a separate workflow. No history has been changed.",
                ),
            ));
        }
        validate_commit_oid(fields[1])?;
        fields[1].to_owned()
    } else {
        let base_output = run_git(path, &["merge-base", &source_oid, &target_oid])?;
        ensure_success("find a common ancestor for those branches", &base_output)?;
        String::from_utf8_lossy(&base_output.stdout)
            .trim()
            .to_owned()
    };
    if base.is_empty() && !root {
        return Err(AppError::new(
            "unrelatedBranches",
            "Those branches do not share a common ancestor.",
            None,
        ));
    }
    let range = if root {
        source_oid.clone()
    } else {
        format!("{base}..{source_oid}")
    };
    let count_limit = format!("--max-count={}", MAX_INTERACTIVE_REBASE_COMMITS + 1);
    let (topology, truncated) = run_git_with_stdout_limit(
        path,
        &["rev-list", "--reverse", "--parents", &count_limit, &range],
        MAX_INTERACTIVE_REBASE_BYTES,
    )?;
    if truncated {
        return Err(AppError::new(
            "interactiveRebasePlanIncomplete",
            "The complete source topology exceeds the interactive rebase review limit.",
            None,
        ));
    }
    ensure_success("inspect the source branch history", &topology)?;
    let topology_lines = std::str::from_utf8(&topology.stdout).map_err(|_| {
        AppError::new(
            "invalidInteractiveRebasePlan",
            "Git returned a non-UTF-8 rebase topology.",
            None,
        )
    })?;
    if topology_lines.lines().count() > MAX_INTERACTIVE_REBASE_COMMITS {
        return Err(AppError::new(
            "interactiveRebasePlanIncomplete",
            "Interactive rebase supports at most 500 commits in one reviewed plan.",
            Some("Choose a smaller source range in local Git. No partial plan is offered."),
        ));
    }
    if !preserve_merges
        && topology_lines
            .lines()
            .any(|line| line.split_whitespace().count() > 2)
    {
        return Err(AppError::new(
            "mergeCommitInRebase",
            "Interactive rebase is unavailable because the source range contains a merge commit.",
            Some("Choose a linear source branch or use a regular rebase."),
        ));
    }
    if root {
        let mut previous = None;
        for line in topology_lines.lines() {
            let fields = line.split_whitespace().collect::<Vec<_>>();
            let valid = match previous {
                None => fields.len() == 1,
                Some(parent) => fields.len() == 2 && fields[1] == parent,
            };
            if !valid {
                return Err(AppError::new(
                    "invalidRootRebase",
                    "Whole-history editing requires one complete linear history from its actual root.",
                    Some("Merge-preserving history editing is a separate workflow."),
                ));
            }
            previous = fields.first().copied();
        }
    }
    let (log, truncated) = run_git_with_stdout_limit(
        path,
        &[
            "log",
            "-z",
            "--no-notes",
            "--no-show-signature",
            "--encoding=none",
            "--reverse",
            &count_limit,
            "--format=%H%x00%an%x00%ae%x00%s%x00%B",
            &range,
            "--",
        ],
        MAX_INTERACTIVE_REBASE_BYTES,
    )?;
    if truncated {
        return Err(AppError::new(
            "interactiveRebasePlanIncomplete",
            "The complete commit messages exceed the 2 MiB interactive rebase review limit.",
            Some("Inspect and edit the history using local Git. No partial plan is offered."),
        ));
    }
    ensure_success("prepare the interactive rebase", &log)?;
    let commits = parse_interactive_rebase_commits(&log.stdout)?;
    if let Some(oids) = selection
        && (oids.len() > commits.len()
            || !oids
                .iter()
                .zip(&commits)
                .all(|(oid, commit)| oid.eq_ignore_ascii_case(&commit.oid)))
    {
        return Err(AppError::new(
            "invalidRebaseSelection",
            "The selected commits are not a consecutive oldest-to-newest range on the current branch.",
            Some(
                "Select one starting commit or a contiguous range. All later commits through HEAD will also be reviewed.",
            ),
        ));
    }
    let topology_oids = topology_lines
        .lines()
        .map(|line| line.split_whitespace().next().unwrap_or_default())
        .collect::<Vec<_>>();
    if !commits
        .iter()
        .map(|commit| commit.oid.as_str())
        .eq(topology_oids)
    {
        return Err(AppError::new(
            "staleInteractiveRebase",
            "The source history changed while the rebase plan was being prepared.",
            Some("Refresh and prepare the plan again."),
        ));
    }
    if commits.is_empty() {
        return Err(AppError::new(
            "emptyInteractiveRebase",
            format!("Branch '{source}' has no commits to replay onto '{target}'."),
            None,
        ));
    }
    let (reachability, truncated) = run_git_with_stdout_limit(
        path,
        &["rev-list", &count_limit, &range, "--not", "--remotes", "--"],
        MAX_INTERACTIVE_REBASE_BYTES,
    )?;
    ensure_success(
        "inspect recorded remote reachability for the rebase review",
        &reachability,
    )?;
    let unrecorded = std::str::from_utf8(&reachability.stdout)
        .map_err(|_| {
            AppError::new(
                "invalidInteractiveRebasePlan",
                "Git returned unsupported remote reachability metadata.",
                None,
            )
        })?
        .lines()
        .collect::<HashSet<_>>();
    if truncated
        || unrecorded.len() > commits.len()
        || unrecorded
            .iter()
            .any(|oid| !commits.iter().any(|commit| &commit.oid == oid))
    {
        return Err(AppError::new(
            "staleInteractiveRebase",
            "The source history changed while remote reachability was inspected.",
            Some("Refresh and prepare the complete plan again."),
        ));
    }
    let remote_reachable_oids = commits
        .iter()
        .filter(|commit| !unrecorded.contains(commit.oid.as_str()))
        .map(|commit| commit.oid.clone())
        .collect();
    let tips = InteractiveRebaseTips {
        source_oid,
        target_oid,
    };
    if !interactive_rebase_tips_match(path, &source_ref, &target_ref, &tips)? {
        return Err(stale_interactive_rebase_tips());
    }
    Ok(InteractiveRebasePlan {
        source: source.to_owned(),
        target: target.to_owned(),
        base,
        tips,
        commits,
        remote_reachable_oids,
    })
}

fn interactive_rebase_tip(path: &Path, reference: &str) -> Result<String, AppError> {
    let output = run_git(path, &["show-ref", "--verify", "--hash", "--", reference])?;
    ensure_success("read the interactive rebase branch tip", &output)?;
    let oid = String::from_utf8_lossy(&output.stdout).trim().to_owned();
    validate_commit_oid(&oid)?;
    Ok(oid)
}

fn interactive_rebase_tips_match(
    path: &Path,
    source_ref: &str,
    target_ref: &str,
    tips: &InteractiveRebaseTips,
) -> Result<bool, AppError> {
    Ok(interactive_rebase_tip(path, source_ref)? == tips.source_oid
        && (source_ref == target_ref
            || interactive_rebase_tip(path, target_ref)? == tips.target_oid))
}

fn stale_interactive_rebase_tips() -> AppError {
    AppError::new(
        "staleInteractiveRebase",
        "The source or destination branch changed after the interactive rebase was reviewed.",
        Some("Prepare a fresh plan before rewriting history. No rebase was started."),
    )
}

fn parse_interactive_rebase_commits(
    bytes: &[u8],
) -> Result<Vec<InteractiveRebaseCommit>, AppError> {
    let invalid = || {
        AppError::new(
            "invalidInteractiveRebasePlan",
            "Git returned incomplete or unsupported commit metadata for interactive rebase.",
            Some(
                "Inspect the history in local Git. No commits are silently omitted or text replaced.",
            ),
        )
    };
    if bytes.is_empty() {
        return Ok(Vec::new());
    }
    let text = std::str::from_utf8(bytes).map_err(|_| invalid())?;
    let text = text.strip_suffix('\0').ok_or_else(invalid)?;
    let fields = text.split('\0').collect::<Vec<_>>();
    let (records, remainder) = fields.as_chunks::<5>();
    if !remainder.is_empty() || records.len() > MAX_INTERACTIVE_REBASE_COMMITS {
        return Err(invalid());
    }
    let mut seen = std::collections::HashSet::new();
    records
        .iter()
        .map(|fields| {
            validate_commit_oid(fields[0]).map_err(|_| invalid())?;
            if !seen.insert(fields[0]) || fields[4].len() > MAX_COMMIT_MESSAGE_BYTES {
                return Err(invalid());
            }
            Ok(InteractiveRebaseCommit {
                oid: fields[0].to_owned(),
                author_name: fields[1].to_owned(),
                author_email: fields[2].to_owned(),
                subject: fields[3].to_owned(),
                message: fields[4].to_owned(),
            })
        })
        .collect()
}

pub fn execute_interactive_rebase(
    path: &Path,
    source: &str,
    target: &str,
    steps: &[InteractiveRebaseStep],
) -> Result<(), AppError> {
    execute_interactive_rebase_with_selection(path, source, target, steps, None)
}

pub fn execute_interactive_rebase_with_selection(
    path: &Path,
    source: &str,
    target: &str,
    steps: &[InteractiveRebaseStep],
    selection: Option<&[String]>,
) -> Result<(), AppError> {
    execute_interactive_rebase_with_options(path, source, target, steps, selection, false)
}

pub fn execute_interactive_rebase_with_options(
    path: &Path,
    source: &str,
    target: &str,
    steps: &[InteractiveRebaseStep],
    selection: Option<&[String]>,
    root: bool,
) -> Result<(), AppError> {
    execute_interactive_rebase_with_destination(path, source, target, steps, selection, root, None)
}

pub fn execute_interactive_rebase_with_destination(
    path: &Path,
    source: &str,
    target: &str,
    steps: &[InteractiveRebaseStep],
    selection: Option<&[String]>,
    root: bool,
    onto_oid: Option<&str>,
) -> Result<(), AppError> {
    execute_interactive_rebase_impl(path, source, target, steps, selection, root, onto_oid, None)
}

#[allow(clippy::too_many_arguments)]
pub fn execute_reviewed_interactive_rebase(
    path: &Path,
    source: &str,
    target: &str,
    steps: &[InteractiveRebaseStep],
    selection: Option<&[String]>,
    root: bool,
    onto_oid: Option<&str>,
    tips: &InteractiveRebaseTips,
) -> Result<(), AppError> {
    execute_interactive_rebase_impl(
        path,
        source,
        target,
        steps,
        selection,
        root,
        onto_oid,
        Some(tips),
    )
}

#[allow(clippy::too_many_arguments)]
fn execute_interactive_rebase_impl(
    path: &Path,
    source: &str,
    target: &str,
    steps: &[InteractiveRebaseStep],
    selection: Option<&[String]>,
    root: bool,
    onto_oid: Option<&str>,
    reviewed_tips: Option<&InteractiveRebaseTips>,
) -> Result<(), AppError> {
    if let Some(destination) = onto_oid {
        if !root && selection.is_none() {
            return Err(AppError::new(
                "invalidRebaseDestination",
                "Choose an explicit destination only for selected history or whole-history editing.",
                Some("Ordinary branch replay keeps its reviewed target branch."),
            ));
        }
        validate_commit_oid(destination)?;
        let output = run_git(
            path,
            &[
                "rev-parse",
                "--verify",
                &format!("{destination}^{{commit}}"),
            ],
        )?;
        ensure_success("verify the explicit rebase destination commit", &output)?;
        if !output
            .stdout
            .eq_ignore_ascii_case(format!("{destination}\n").as_bytes())
        {
            return Err(AppError::new(
                "invalidRebaseDestination",
                "The destination must identify the exact reviewed commit, not another object.",
                Some("Refresh the repository and select an available destination commit."),
            ));
        }
    }
    let plan = prepare_rebase_review(path, source, target, selection, root, false, reviewed_tips)?;
    if let Some(destination) = onto_oid
        && plan
            .commits
            .iter()
            .any(|commit| commit.oid.eq_ignore_ascii_case(destination))
    {
        return Err(AppError::new(
            "invalidRebaseDestination",
            "The destination cannot be a commit in the history being replayed.",
            Some("Choose a commit outside the history being replayed."),
        ));
    }
    if steps.len() != plan.commits.len() {
        return Err(AppError::new(
            "staleInteractiveRebase",
            "The interactive rebase plan is incomplete.",
            Some("Reset the plan and try again."),
        ));
    }
    let expected = plan
        .commits
        .iter()
        .map(|commit| commit.oid.as_str())
        .collect::<std::collections::HashSet<_>>();
    let supplied = steps
        .iter()
        .map(|step| step.oid.as_str())
        .collect::<std::collections::HashSet<_>>();
    if expected != supplied || supplied.len() != steps.len() {
        return Err(AppError::new(
            "staleInteractiveRebase",
            "The interactive rebase commits changed.",
            Some("Reset the plan and try again."),
        ));
    }
    let mut retained = false;
    let mut empty_rewords = HashSet::new();
    for step in steps {
        validate_commit_oid(&step.oid)?;
        match step.action.as_str() {
            "drop" => {}
            "squash" | "fixup" | "fixup-reword" if !retained => {
                return Err(AppError::new(
                    "invalidInteractiveRebase",
                    "Squash and Fixup need a preceding retained commit.",
                    Some(
                        "Pick or reword an earlier commit, or change this action. Dropped commits cannot receive combined changes.",
                    ),
                ));
            }
            "pick" | "edit" | "squash" | "fixup" => retained = true,
            "fixup-reword" => {
                let commit = plan
                    .commits
                    .iter()
                    .find(|commit| commit.oid == step.oid)
                    .ok_or_else(stale_interactive_rebase_tips)?;
                let replacement = if commit.subject.starts_with("amend! ") {
                    commit
                        .message
                        .split_once('\n')
                        .map(|(_, body)| body.trim())
                        .unwrap_or_default()
                } else {
                    commit.message.trim()
                };
                if replacement.is_empty()
                    || replacement.len() > MAX_COMMIT_MESSAGE_BYTES
                    || replacement.contains('\0')
                {
                    return Err(AppError::new(
                        "invalidInteractiveRebase",
                        "Fixup + message needs a non-empty replacement message within Git's message limit.",
                        Some(
                            "Edit the amend! commit message, or choose ordinary Fixup to retain the target message.",
                        ),
                    ));
                }
                retained = true;
            }
            "reword" => {
                let message = step.message.as_deref().unwrap_or_default().trim();
                if message.is_empty()
                    || message.len() > MAX_COMMIT_MESSAGE_BYTES
                    || message.contains('\0')
                {
                    return Err(AppError::new(
                        "invalidInteractiveRebase",
                        format!(
                            "Every reworded commit needs a non-empty message no larger than {MAX_COMMIT_MESSAGE_BYTES} bytes, without NUL characters."
                        ),
                        None,
                    ));
                }
                let unchanged =
                    run_git(path, &["diff-tree", "--root", "--quiet", &step.oid, "--"])?;
                if unchanged.status.success() {
                    empty_rewords.insert(step.oid.as_str());
                } else if unchanged.status.code() != Some(1) {
                    ensure_success("inspect an originally empty reword commit", &unchanged)?;
                }
                retained = true;
            }
            _ => {
                return Err(AppError::new(
                    "invalidInteractiveRebase",
                    "Choose Pick, Reword, Edit, Squash, Fixup, or Drop for every commit.",
                    None,
                ));
            }
        }
    }
    if root && !retained {
        return Err(AppError::new(
            "invalidRootRebase",
            "Retain at least one commit when editing the whole history.",
            Some("Dropping every commit is not a branch deletion or unborn-branch workflow."),
        ));
    }

    let source_ref = format!("refs/heads/{source}");
    let target_ref = if let Some(destination) = onto_oid {
        destination.to_owned()
    } else if selection.is_some() {
        plan.base.clone()
    } else {
        plan.tips.target_oid.clone()
    };
    if !root || onto_oid.is_some() {
        // A branch explicitly passed to git rebase may itself need a checkout
        // before Git changes to the base. Neither may clobber ignored files.
        let checkout_source = (selection.is_none() && !root).then_some(source_ref.as_str());
        merge_checkout_guard::ensure_rebase_start_preserves_ignored_files(
            path,
            checkout_source,
            &target_ref,
        )?;
    }
    if !interactive_rebase_tips_match(
        path,
        &source_ref,
        &format!("refs/heads/{target}"),
        &plan.tips,
    )? {
        return Err(stale_interactive_rebase_tips());
    }
    let support_dir = rebase_support_dir(path)?;
    preserve_reference(
        path,
        &plan.tips.source_oid,
        &if let Some(destination) = onto_oid.filter(|_| root) {
            format!("Whole-history editing {source} including root onto {destination}")
        } else if let Some(destination) = onto_oid {
            format!("Selected history {source} onto {destination}")
        } else if root {
            format!("Whole-history editing {source} including root")
        } else {
            format!("Interactive rebase {source} onto {target}")
        },
    )?;
    if support_dir.exists() {
        fs::remove_dir_all(&support_dir).map_err(|error| {
            AppError::new(
                "rebaseSetupFailed",
                format!("Could not reset interactive rebase support files: {error}"),
                None,
            )
        })?;
    }
    fs::create_dir_all(&support_dir).map_err(|error| {
        AppError::new(
            "rebaseSetupFailed",
            format!("Could not prepare interactive rebase support files: {error}"),
            None,
        )
    })?;
    operation_storage::directory(&support_dir)?;
    let mut todo = String::new();
    for (index, step) in steps.iter().enumerate() {
        match step.action.as_str() {
            "pick" => todo.push_str(&format!("pick {}\n", step.oid)),
            "edit" => todo.push_str(&format!("edit {}\n", step.oid)),
            "drop" => todo.push_str(&format!("drop {}\n", step.oid)),
            "squash" => todo.push_str(&format!("squash {}\n", step.oid)),
            "fixup" => todo.push_str(&format!("fixup {}\n", step.oid)),
            // Git maps amend! commits to `fixup -C`, combining their tree
            // while replacing the target message with the marked commit's.
            "fixup-reword" => todo.push_str(&format!("fixup -C {}\n", step.oid)),
            "reword" => {
                let message = step.message.as_deref().unwrap_or_default().trim();
                let message_path = support_dir.join(format!("message-{index}.txt"));
                fs::write(&message_path, format!("{message}\n")).map_err(|error| {
                    AppError::new(
                        "rebaseSetupFailed",
                        format!("Could not save a reworded commit message: {error}"),
                        None,
                    )
                })?;
                todo.push_str(&format!(
                    "pick {}\nexec git commit --amend {}-F {}\n",
                    step.oid,
                    if empty_rewords.contains(step.oid.as_str()) {
                        "--allow-empty "
                    } else {
                        ""
                    },
                    shell_quote(&message_path.to_string_lossy())
                ));
            }
            _ => {
                cleanup_rebase_support(path);
                return Err(AppError::new(
                    "invalidInteractiveRebase",
                    "Choose Pick, Reword, Edit, Squash, Fixup, or Drop for every commit.",
                    None,
                ));
            }
        }
    }
    let todo_path = support_dir.join("todo");
    let editor_path = support_dir.join("sequence-editor.sh");
    fs::write(&todo_path, todo).map_err(|error| {
        AppError::new(
            "rebaseSetupFailed",
            format!("Could not save the interactive rebase plan: {error}"),
            None,
        )
    })?;
    fs::write(&editor_path, "#!/bin/sh\ncp \"$GIT_KHRONOS_TODO\" \"$1\"\n").map_err(|error| {
        AppError::new(
            "rebaseSetupFailed",
            format!("Could not create the interactive rebase editor: {error}"),
            None,
        )
    })?;
    let sequence_editor = format!("sh {}", shell_quote(&editor_path.to_string_lossy()));
    let mut command = git_in(path);
    if selection.is_some() || root {
        command.args([
            "-c",
            "rebase.updateRefs=false",
            "-c",
            "rebase.rebaseMerges=false",
            "-c",
            "rebase.autoSquash=false",
            "-c",
            "rebase.autoStash=false",
        ]);
    }
    if root {
        command.args(["rebase", "-i", "--root"]);
        if onto_oid.is_some() {
            command.args(["--onto", &target_ref]);
        }
    } else {
        command.args(["rebase", "-i", "--onto", &target_ref, &plan.base]);
    }
    if selection.is_none() && !root {
        command.arg(source);
    }
    let output = command
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("LC_ALL", "C")
        .env("GIT_SEQUENCE_EDITOR", sequence_editor)
        .env("GIT_KHRONOS_TODO", &todo_path)
        .env("GIT_EDITOR", "true")
        .output()
        .map_err(|error| {
            AppError::new(
                "gitUnavailable",
                format!("Could not start Git: {error}"),
                None,
            )
        })?;
    let result = finish_rebase_command(path, output, "run the interactive rebase");
    if reviewed_tips.is_some() && !root {
        rebase_resume_comparison::Review::record(
            &support_dir.with_file_name("rebase-merge"),
            &source_ref,
            &plan,
            &target_ref,
        );
    }
    result
}

pub fn continue_rebase(path: &Path) -> Result<(), AppError> {
    run_rebase_control(path, "--continue", "continue the rebase")
}

/// Run the existing Git Continue and return optional evidence for this
/// completion. An unsupported or unrecognized rebase still continues normally.
pub fn continue_rebase_with_comparison(
    path: &Path,
) -> Result<Option<(String, RebaseComparison)>, AppError> {
    let review = rebase_resume_comparison::Review::read(path);
    continue_rebase(path)?;
    Ok(review.and_then(|review| review.completed(path)))
}

pub fn skip_rebase(path: &Path) -> Result<(), AppError> {
    run_rebase_control(path, "--skip", "skip that interactive rebase commit")
}

pub fn abort_rebase(path: &Path) -> Result<(), AppError> {
    merge_checkout_guard::ensure_rebase_abort_preserves_ignored_files(path)?;
    let output = run_git(path, &["rebase", "--abort"])?;
    let result = ensure_success("abort the rebase", &output).map_err(|mut error| {
        if rebase_support_dir(path).is_ok_and(|directory| directory.join("split.json").is_file()) {
            error.hint = Some("Git refused to restore the branch; no force-reset is attempted. Preserve current changes. If split-created untracked files obstruct Abort, review and stage only those files, or move them safely outside the repository, then retry Abort.".into());
        }
        error
    });
    if result.is_ok() {
        cleanup_rebase_support(path);
    }
    result
}

pub fn fetch(path: &Path) -> Result<(), AppError> {
    fetch_all_remotes(path, None)
}

pub fn fetch_cancellable(path: &Path, cancellation: &CancellationToken) -> Result<(), AppError> {
    fetch_all_remotes(path, Some(cancellation))
}

pub fn fetch_remote(path: &Path, remote: &str) -> Result<(), AppError> {
    fetch_remote_with_cancellation(path, remote, None)
}

pub fn fetch_remote_cancellable(
    path: &Path,
    remote: &str,
    cancellation: &CancellationToken,
) -> Result<(), AppError> {
    fetch_remote_with_cancellation(path, remote, Some(cancellation))
}

fn fetch_remote_with_cancellation(
    path: &Path,
    remote: &str,
    cancellation: Option<&CancellationToken>,
) -> Result<(), AppError> {
    validate_remote_name(path, remote)?;
    require_remote(path, remote)?;
    fetch_refspec_scope::require_fetch_without_local_branch_updates(path, &[remote], cancellation)?;
    let mut args = fetch_command_args();
    args.extend(["--no-all", "--", remote]);
    let output = run_git_with_cancellation(path, &args, cancellation)?;
    ensure_success("fetch from the selected remote", &output)
}

/// Checks integrity before explicitly packing references and building commit graphs.
pub fn perform_repository_maintenance(path: &Path) -> Result<(), AppError> {
    let report = inspect_integrity(path, &CancellationToken::default())?;
    if !report.passed {
        return Err(AppError::new(
            "maintenanceIntegrityFailed",
            "Maintenance was not started because the integrity check failed or its report was incomplete.",
            Some(
                "Inspect integrity and preserve repository data before investigating. No maintenance task, pruning or repair was requested.",
            ),
        ));
    }
    run_mutation(
        path,
        &[
            "maintenance",
            "run",
            "--task=commit-graph",
            "--task=pack-refs",
        ],
        "perform repository maintenance",
    )
}

/// Check advertised remote refs before starting the expensive object negotiation.
///
/// Large repositories can spend substantial CPU and memory negotiating an otherwise
/// empty fetch. The dry run is cheap when nothing changed, which is the common case
/// for periodic background synchronization.
pub fn fetch_if_needed(path: &Path) -> Result<bool, AppError> {
    let remotes = fetch_all_candidates(path, None)?;
    let names = remotes.iter().map(String::as_str).collect::<Vec<_>>();
    // Check every selected mapping before previewing or contacting a remote.
    // A refusal must not hide earlier updates to another remote's refs.
    fetch_refspec_scope::require_fetch_without_local_branch_updates(path, &names, None)?;
    let mut changed = Vec::new();
    for remote in names {
        let preview = run_fetch_preview(path, remote)?;
        if !preview.stdout.is_empty() || !preview.stderr.is_empty() {
            changed.push(remote);
        }
    }
    // Older supported Git versions don't propagate --no-write-fetch-head to
    // the child commands started by multi-remote Fetch. Use named invocations.
    for remote in &changed {
        let mut args = fetch_command_args();
        args.extend(["--no-write-fetch-head", "--no-all", "--", remote]);
        let output = run_git(path, &args)?;
        ensure_success("fetch remote updates in the background", &output)?;
    }
    Ok(!changed.is_empty())
}

fn fetch_all_candidates(
    path: &Path,
    cancellation: Option<&CancellationToken>,
) -> Result<Vec<String>, AppError> {
    let remotes = run_git_with_cancellation(path, &["remote"], cancellation)?;
    ensure_success("list repository remotes", &remotes)?;
    let remotes = String::from_utf8(remotes.stdout).map_err(|_| {
        AppError::new(
            "unsupportedRemoteEncoding",
            "Remote names must be UTF-8 to verify Fetch scope.",
            None,
        )
    })?;
    if remotes.is_empty() {
        return Ok(Vec::new());
    }
    let skipped = fetch_all_skips(path, cancellation)?;
    Ok(remotes
        .lines()
        .filter(|remote| !skipped.contains(*remote))
        .map(str::to_owned)
        .collect())
}

fn fetch_all_skips(
    path: &Path,
    cancellation: Option<&CancellationToken>,
) -> Result<HashSet<String>, AppError> {
    let (output, truncated) = run_git_with_stdout_limit_and_cancellation(
        path,
        &[
            "config",
            "--null",
            "--type=bool",
            "--get-regexp",
            r"^remote\..+\.(skipfetchall|skipdefaultupdate)$",
        ],
        128 * 1024,
        cancellation,
    )?;
    if !truncated && output.status.code() == Some(1) && output.stdout.is_empty() {
        return Ok(HashSet::new());
    }
    let unavailable = || {
        AppError::new(
            "fetchAllPolicyUnavailable",
            "The list of remotes allowed for Fetch All could not be read. Nothing was fetched.",
            Some("Review the remote skipFetchAll settings in Git, then retry."),
        )
    };
    if truncated || !output.status.success() {
        return Err(unavailable());
    }
    let records = std::str::from_utf8(&output.stdout).map_err(|_| unavailable())?;
    let mut skipped = HashSet::new();
    // Git reports both aliases in configuration order; the last value wins.
    for record in records
        .strip_suffix('\0')
        .ok_or_else(unavailable)?
        .split('\0')
    {
        let (key, value) = record.split_once('\n').ok_or_else(unavailable)?;
        let (remote, _) = key
            .strip_prefix("remote.")
            .and_then(|key| key.rsplit_once('.'))
            .ok_or_else(unavailable)?;
        match value {
            "true" => {
                skipped.insert(remote.to_owned());
            }
            "false" => {
                skipped.remove(remote);
            }
            _ => return Err(unavailable()),
        }
    }
    Ok(skipped)
}

fn fetch_command_args() -> Vec<&'static str> {
    vec![
        "-c",
        "fetch.parallel=1",
        "-c",
        "pack.threads=1",
        "-c",
        "index.threads=1",
        "-c",
        "fetch.negotiationAlgorithm=skipping",
        "fetch",
        // Only Fetch options may explicitly prune the branch-tracking namespace.
        "--no-prune",
        "--no-prune-tags",
        "--no-auto-maintenance",
        "--no-recurse-submodules",
    ]
}

fn fetch_all_remotes(
    path: &Path,
    cancellation: Option<&CancellationToken>,
) -> Result<(), AppError> {
    let candidates = fetch_all_candidates(path, cancellation)?;
    let names = candidates.iter().map(String::as_str).collect::<Vec<_>>();
    fetch_refspec_scope::require_fetch_without_local_branch_updates(path, &names, cancellation)?;
    let mut args = fetch_command_args();
    args.push("--all");
    run_git_with_cancellation(path, &args, cancellation)
        .and_then(|output| ensure_success("fetch from the remotes", &output))
        .map_err(|mut error| {
            if candidates.len() > 1 && matches!(error.kind.as_str(),
                "gitFailure" | "gitTransportFailure" | "authenticationRequired" | "tlsVerificationFailed") {
                let recovery = error.hint.take().unwrap_or_default();
                error.hint = Some(format!(
                    "Some remotes may have updated even though Fetch All did not complete. Review the remote branches before retrying. {recovery}"
                ).trim_end().to_owned());
            }
            error
        })
}

fn run_fetch_preview(path: &Path, remote: &str) -> Result<Output, AppError> {
    let mut args = fetch_command_args();
    args.extend([
        "--dry-run",
        "--no-write-fetch-head",
        "--no-all",
        "--",
        remote,
    ]);
    let output = run_git(path, &args)?;
    ensure_success("check for remote updates", &output)?;
    Ok(output)
}

pub fn pull(path: &Path) -> Result<(), AppError> {
    pull_with_strategy(path, "merge")
}

pub fn pull_with_strategy(path: &Path, strategy: &str) -> Result<(), AppError> {
    pull_from_remote_with_strategy(path, strategy, None, None)
}

pub fn pull_from_remote_with_strategy(
    path: &Path,
    strategy: &str,
    remote: Option<&str>,
    branch: Option<&str>,
) -> Result<(), AppError> {
    pull_from_remote_with_strategy_and_cancellation(path, strategy, remote, branch, None, None)
}

pub fn pull_with_strategy_cancellable(
    path: &Path,
    strategy: &str,
    cancellation: &CancellationToken,
) -> Result<(), AppError> {
    pull_from_remote_with_strategy_and_cancellation(
        path,
        strategy,
        None,
        None,
        None,
        Some(cancellation),
    )
}

pub fn pull_from_remote_with_strategy_cancellable(
    path: &Path,
    strategy: &str,
    remote: Option<&str>,
    branch: Option<&str>,
    cancellation: &CancellationToken,
) -> Result<(), AppError> {
    pull_from_remote_with_strategy_and_cancellation(
        path,
        strategy,
        remote,
        branch,
        None,
        Some(cancellation),
    )
}

#[derive(Debug, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PullCheckout {
    pub head_oid: Option<String>,
    pub branch: Option<String>,
}

/// Refuse a receiver that changed before launching Git. A branch and its
/// commit are separate identities: different branches often share a tip.
pub fn pull_for_checkout_cancellable(
    path: &Path,
    strategy: &str,
    remote: Option<&str>,
    branch: Option<&str>,
    checkout: &PullCheckout,
    cancellation: &CancellationToken,
) -> Result<(), AppError> {
    pull_from_remote_with_strategy_and_cancellation(
        path,
        strategy,
        remote,
        branch,
        Some(checkout),
        Some(cancellation),
    )
}

fn require_pull_checkout(path: &Path, checkout: &PullCheckout) -> Result<(), AppError> {
    if checkout_matches(
        path,
        checkout.head_oid.as_deref(),
        checkout.branch.as_deref(),
    )? {
        return Ok(());
    }
    Err(AppError::new(
        "stalePullCheckout",
        "The checked-out branch or commit changed before Pull could start. Nothing was fetched or integrated.",
        Some("Refresh the repository and review the current branch before pulling again."),
    ))
}

fn checkout_matches(
    path: &Path,
    head_oid: Option<&str>,
    branch: Option<&str>,
) -> Result<bool, AppError> {
    fn line(bytes: &[u8]) -> Option<&[u8]> {
        bytes
            .strip_suffix(b"\r\n")
            .or_else(|| bytes.strip_suffix(b"\n"))
    }

    if let Some(oid) = head_oid {
        validate_commit_oid(oid)?;
    }
    let head = run_git(path, &["rev-parse", "--verify", "--quiet", "HEAD"])?;
    let same_commit = match head_oid {
        Some(oid) => head.status.success() && line(&head.stdout) == Some(oid.as_bytes()),
        None => branch.is_some() && head.status.code() == Some(1),
    };
    if !same_commit {
        return Ok(false);
    }
    let reference = run_git(path, &["symbolic-ref", "--quiet", "--no-recurse", "HEAD"])?;
    let same_branch = match branch {
        Some(branch) => {
            reference.status.success()
                && line(&reference.stdout).and_then(|name| name.strip_prefix(b"refs/heads/"))
                    == Some(branch.as_bytes())
        }
        None => reference.status.code() == Some(1),
    };
    Ok(same_branch)
}

fn require_unambiguous_pull_upstream(
    path: &Path,
    branch: &str,
    cancellation: Option<&CancellationToken>,
) -> Result<(), AppError> {
    let key = format!("branch.{branch}.merge");
    let (output, truncated) = run_git_with_stdout_limit_and_cancellation(
        path,
        &["config", "--null", "--get-all", &key],
        64 * 1024,
        cancellation,
    )?;
    if !truncated && output.status.code() == Some(1) && output.stdout.is_empty() {
        // Let Git report its ordinary no-upstream error for this checkout.
        return Ok(());
    }
    let unavailable = || {
        AppError::new(
            "pullUpstreamUnavailable",
            "The configured Pull upstream could not be read safely. Nothing was fetched.",
            Some("Review the branch upstream in Git, then retry."),
        )
    };
    if truncated || !output.status.success() {
        return Err(unavailable());
    }
    let values = output.stdout.strip_suffix(b"\0").ok_or_else(unavailable)?;
    let mut sources = values.split(|&byte| byte == 0);
    let first = sources.next().ok_or_else(unavailable)?;
    if sources.any(|source| source != first) {
        return Err(AppError::new(
            "multiplePullUpstreams",
            "More than one upstream branch is configured. Nothing was fetched or integrated.",
            Some(
                "Open this repository and review the destination in Pull options, or configure a single upstream before retrying the batch.",
            ),
        ));
    }
    Ok(())
}

fn pull_from_remote_with_strategy_and_cancellation(
    path: &Path,
    strategy: &str,
    remote: Option<&str>,
    branch: Option<&str>,
    checkout: Option<&PullCheckout>,
    cancellation: Option<&CancellationToken>,
) -> Result<(), AppError> {
    let strategy_arguments = match strategy {
        "merge" => ["--no-rebase", "--ff"],
        "ff-only" => ["--no-rebase", "--ff-only"],
        "rebase" => ["--rebase", "--ff"],
        _ => {
            return Err(AppError::new(
                "invalidPullStrategy",
                "That pull strategy is not supported.",
                Some("Choose fast-forward if possible, fast-forward only, or rebase."),
            ));
        }
    };

    // Pull advances the superproject, including its recorded gitlinks, but
    // nested fetch/checkout is a separate, explicitly reviewed operation.
    // Pull requests integration, not deletion of stale refs or local tags.
    // Git forwards --no-prune to fetch, even over per-remote pruning settings.
    let mut args = Vec::new();
    if strategy == "rebase" {
        // Replay was requested for the checked-out branch only. The nested
        // rebase inherits this override without modifying the user's config.
        args.extend(["-c", "rebase.updateRefs=false"]);
    }
    // A receiving branch's mergeOptions may otherwise turn even a successful
    // fast-forward (including the fast path of Pull with Rebase) into staged
    // changes without advancing the branch. None of these modes is Squash.
    args.extend([
        "pull",
        "--no-recurse-submodules",
        "--no-prune",
        "--no-squash",
        "--no-all",
    ]);
    args.extend(strategy_arguments);
    let branch_ref = match (remote, branch) {
        (Some(remote), Some(branch)) => {
            validate_remote_name(path, remote)?;
            require_remote(path, remote)?;
            validate_branch_name(path, branch)?;
            // A short fetch name can resolve to a tag even when the remote has
            // a branch of the same name. The UI selected a branch, not a tag.
            Some(format!("refs/heads/{branch}"))
        }
        (None, None) => None,
        _ => {
            return Err(AppError::new(
                "invalidRemoteTarget",
                "Pull needs both a remote and a branch.",
                Some("Select a remote and try again."),
            ));
        }
    };
    if let Some((remote, branch_ref)) = remote.zip(branch_ref.as_deref()) {
        args.extend([remote, branch_ref]);
    }
    if let Some(checkout) = checkout {
        require_pull_checkout(path, checkout)?;
        // The workspace batch offers a single upstream per repository, not an
        // octopus merge. Explicit toolbar Pull already pins exactly one source.
        if remote.is_none()
            && let Some(branch) = &checkout.branch
        {
            require_unambiguous_pull_upstream(path, branch, cancellation)?;
        }
    }
    fetch_refspec_scope::require_no_local_branch_fetch(
        path,
        remote,
        branch_ref.as_deref(),
        checkout,
        cancellation,
    )?;
    let ignore_protection = pull_merge_guard::for_checkout(path, cancellation)?;
    if let Some(checkout) = checkout {
        require_pull_checkout(path, checkout)?;
    }
    if let Some((argument, options)) = ignore_protection.as_ref() {
        args.insert(0, argument);
        let (output, _) = run_transport_with_stdout_limit(
            path,
            &args,
            cancellation,
            None,
            None,
            &[(pull_merge_guard::OPTIONS_ENV, options)],
        )?;
        return ensure_success("pull from the remote", &output);
    }
    run_mutation_with_cancellation(path, &args, "pull from the remote", cancellation)
}

pub fn push(path: &Path) -> Result<(), AppError> {
    run_mutation(path, &["push"], "push to the remote")
}

pub fn push_cancellable(path: &Path, cancellation: &CancellationToken) -> Result<(), AppError> {
    run_mutation_with_cancellation(path, &["push"], "push to the remote", Some(cancellation))
}

fn run_scoped_branch_push(
    path: &Path,
    remote: &str,
    refspec: &str,
    extra_flags: &[&str],
    readback: Option<push_destination::PushRefReadback>,
    operation: &str,
    cancellation: Option<&CancellationToken>,
) -> Result<(), AppError> {
    // A selected branch is not permission to send reachable tags or to push a
    // nested checkout. Leave configured mirror destinations to Git's refusal
    // of mirror mode with an explicit refspec.
    let mut args = vec!["push", "--no-follow-tags", "--recurse-submodules=no"];
    args.extend_from_slice(extra_flags);
    args.extend(["--", remote, refspec]);
    let outcome = run_mutation_with_cancellation(path, &args, operation, cancellation);
    if !outcome
        .as_ref()
        .is_err_and(|error| error.kind == "gitTransportFailure")
    {
        return outcome;
    }

    let observed = refspec.split_once(':').and_then(|(source, reference)| {
        let actual = authentication::without_prompt(|| {
            readback?.observe(path, remote, reference, cancellation)
        })?;
        let detail = match actual {
            Some(oid) if source == oid => {
                format!("The destination ref now points to the reviewed commit {oid}.")
            }
            Some(oid) => format!("The destination ref currently points to {oid}."),
            None => "The destination ref was not found on read-back.".to_owned(),
        };
        Some(detail)
    });
    let message = observed.map_or_else(
        || "Push outcome unknown. The exact destination ref could not be verified.".to_owned(),
        |detail| format!("Push was not acknowledged. {detail}"),
    );
    Err(AppError::new(
        "pushOutcomeUnknown",
        message,
        Some("No push was retried. Review the current destination before taking another action."),
    ))
}

pub fn push_to_remote(path: &Path, remote: &str, branch: &str) -> Result<(), AppError> {
    push_to_remote_with_cancellation(path, remote, branch, None, None)
}

pub fn push_to_remote_cancellable(
    path: &Path,
    remote: &str,
    branch: &str,
    cancellation: &CancellationToken,
) -> Result<(), AppError> {
    push_to_remote_with_cancellation(path, remote, branch, None, Some(cancellation))
}

pub fn push_to_remote_at_head_cancellable(
    path: &Path,
    remote: &str,
    branch: &str,
    expected_head_oid: &str,
    cancellation: &CancellationToken,
) -> Result<(), AppError> {
    push_to_remote_with_cancellation(
        path,
        remote,
        branch,
        Some(expected_head_oid),
        Some(cancellation),
    )
}

fn push_to_remote_with_cancellation(
    path: &Path,
    remote: &str,
    branch: &str,
    expected_head_oid: Option<&str>,
    cancellation: Option<&CancellationToken>,
) -> Result<(), AppError> {
    validate_remote_name(path, remote)?;
    require_remote(path, remote)?;
    validate_branch_name(path, branch)?;
    let source = if let Some(expected) = expected_head_oid {
        validate_commit_oid(expected)?;
        let head = run_git(path, &["rev-parse", "--verify", "HEAD"])?;
        ensure_success("check the local commit before pushing", &head)?;
        if String::from_utf8_lossy(&head.stdout).trim() != expected {
            return Err(AppError::new(
                "stalePushHead",
                "The local commit changed before Push could start. Nothing was sent.",
                Some(
                    "Refresh the repository and review the outgoing commits before pushing again.",
                ),
            ));
        }
        // Keep the refspec pinned even if another process moves HEAD after checking it.
        expected
    } else {
        "HEAD"
    };
    let refspec = format!("{source}:refs/heads/{branch}");
    run_scoped_branch_push(
        path,
        remote,
        &refspec,
        &[],
        push_destination::prepare_push_ref_readback(path, remote),
        "push to the selected remote",
        cancellation,
    )
}

pub fn push_force_with_lease_to_remote(
    path: &Path,
    remote: &str,
    branch: &str,
    expected_remote_oid: &str,
    expected_head_oid: &str,
    expected_destination_state: &str,
) -> Result<(), AppError> {
    push_force_with_reviewed_lease(
        path,
        remote,
        branch,
        expected_remote_oid,
        expected_head_oid,
        expected_destination_state,
        None,
    )
}

pub fn push_force_with_lease_to_remote_cancellable(
    path: &Path,
    remote: &str,
    branch: &str,
    expected_remote_oid: &str,
    expected_head_oid: &str,
    expected_destination_state: &str,
    cancellation: &CancellationToken,
) -> Result<(), AppError> {
    push_force_with_reviewed_lease(
        path,
        remote,
        branch,
        expected_remote_oid,
        expected_head_oid,
        expected_destination_state,
        Some(cancellation),
    )
}

fn push_force_with_reviewed_lease(
    path: &Path,
    remote: &str,
    branch: &str,
    expected_remote_oid: &str,
    expected_head_oid: &str,
    expected_destination_state: &str,
    cancellation: Option<&CancellationToken>,
) -> Result<(), AppError> {
    validate_remote_name(path, remote)?;
    require_remote(path, remote)?;
    push_destination::require_reviewed_destination(path, remote, expected_destination_state)?;
    validate_branch_name(path, branch)?;
    validate_commit_oid(expected_remote_oid)?;
    validate_commit_oid(expected_head_oid)?;
    validate_commitish(path, expected_remote_oid)?;
    let head = run_git(path, &["rev-parse", "--verify", "HEAD"])?;
    ensure_success("check the local commit before force-pushing", &head)?;
    if String::from_utf8_lossy(&head.stdout).trim() != expected_head_oid {
        return Err(AppError::new(
            "staleForcePush",
            "The local branch changed after force-push review.",
            Some("Review the current branch and try again."),
        ));
    }
    let lease = format!("--force-with-lease=refs/heads/{branch}:{expected_remote_oid}");
    let refspec = format!("{expected_head_oid}:refs/heads/{branch}");
    run_scoped_branch_push(
        path,
        remote,
        &refspec,
        &[&lease],
        push_destination::prepare_push_ref_readback(path, remote),
        "force-push to the selected remote safely",
        cancellation,
    )
}

pub fn pull_lfs(path: &Path) -> Result<(), AppError> {
    run_lfs_mutation(path, "pull", "pull Git LFS objects")
}

pub fn pull_lfs_cancellable(path: &Path, cancellation: &CancellationToken) -> Result<(), AppError> {
    run_lfs_mutation_with_cancellation(path, "pull", "pull Git LFS objects", Some(cancellation))
}

pub fn prune_lfs(path: &Path) -> Result<(), AppError> {
    run_lfs_mutation(path, "prune", "prune old Git LFS objects")
}

pub fn prune_lfs_cancellable(
    path: &Path,
    cancellation: &CancellationToken,
) -> Result<(), AppError> {
    run_lfs_mutation_with_cancellation(
        path,
        "prune",
        "prune old Git LFS objects",
        Some(cancellation),
    )
}

pub fn initialize_lfs(path: &Path) -> Result<(), AppError> {
    ensure_lfs_available(path)?;
    run_mutation(
        path,
        &["lfs", "install", "--local"],
        "initialize Git LFS for this repository",
    )
}

pub fn track_lfs_pattern(path: &Path, pattern: &str, lockable: bool) -> Result<(), AppError> {
    let pattern = pattern.trim();
    if pattern.is_empty()
        || pattern.starts_with('-')
        || pattern.chars().count() > 500
        || pattern.contains(['\0', '\n', '\r'])
    {
        return Err(AppError::new(
            "invalidLfsPattern",
            "Enter a valid Git LFS tracking pattern.",
            Some("Use a pattern such as *.psd or assets/*.zip."),
        ));
    }
    ensure_lfs_available(path)?;
    let args = if lockable {
        vec!["lfs", "track", "--lockable", pattern]
    } else {
        vec!["lfs", "track", pattern]
    };
    run_mutation(path, &args, "add that Git LFS tracking pattern")
}

pub fn set_sparse_checkout(
    path: &Path,
    paths: &[String],
    sparse_index: bool,
) -> Result<(), AppError> {
    let normalized = normalize_sparse_directories(paths)?;
    set_normalized_sparse_checkout(path, &normalized, sparse_index)
}

fn normalize_sparse_directories(paths: &[String]) -> Result<Vec<String>, AppError> {
    if paths.len() > 4_096 || paths.iter().map(String::len).sum::<usize>() > 256 * 1_024 {
        return Err(AppError::new(
            "sparseCheckoutSelectionTooLarge",
            "That sparse checkout selection is too large.",
            Some("Choose fewer repository directories and try again."),
        ));
    }
    let mut normalized = Vec::with_capacity(paths.len());
    for value in paths {
        let value = value.trim().trim_end_matches('/');
        validate_relative_path(
            value,
            "invalidSparseCheckoutPath",
            "Sparse checkout paths must be relative repository directories.",
        )?;
        if !normalized.iter().any(|candidate| candidate == value) {
            normalized.push(value.to_owned());
        }
    }
    Ok(normalized)
}

fn set_normalized_sparse_checkout(
    path: &Path,
    directories: &[String],
    sparse_index: bool,
) -> Result<(), AppError> {
    let mut input = String::new();
    for directory in directories {
        // Git interprets a line that starts with a quote as a C-quoted path.
        if directory.starts_with('"') {
            input.push('"');
            for character in directory.chars() {
                if matches!(character, '\\' | '"') {
                    input.push('\\');
                }
                input.push(character);
            }
            input.push('"');
        } else {
            input.push_str(directory);
        }
        input.push('\n');
    }
    let output = run_git_with_input_output(
        path,
        &[
            "sparse-checkout",
            "set",
            "--cone",
            if sparse_index {
                "--sparse-index"
            } else {
                "--no-sparse-index"
            },
            "--stdin",
        ],
        input.as_bytes(),
    )?;
    ensure_success("set sparse checkout directories", &output)?;
    ensure_no_sparse_paths_left(&output)
}

pub fn reapply_sparse_checkout(path: &Path) -> Result<(), AppError> {
    ensure_sparse_checkout_enabled(path)?;
    let output = run_git(path, &["sparse-checkout", "reapply"])?;
    ensure_success("reapply sparse checkout directories", &output)?;
    ensure_no_sparse_paths_left(&output)
}

/// Git applies the patterns but keeps modified or unmerged files outside them,
/// reporting those paths only as a warning (stable under `LC_ALL=C`).
fn ensure_no_sparse_paths_left(output: &Output) -> Result<(), AppError> {
    let stderr = String::from_utf8_lossy(&output.stderr);
    let mut left = Vec::new();
    let mut listing = false;
    for line in stderr.lines() {
        if line.contains("were left despite sparse patterns") {
            listing = true;
        } else if let Some(entry) = line.strip_prefix('\t').filter(|_| listing) {
            if !left.iter().any(|known| known == entry) {
                left.push(entry.to_owned());
            }
        } else if let Some(entry) = line
            .strip_prefix("warning: unable to rmdir '")
            .and_then(|rest| rest.strip_suffix("': Directory not empty"))
        {
            listing = false;
            if !left.iter().any(|known| known == entry) {
                left.push(entry.to_owned());
            }
        } else {
            listing = false;
        }
    }
    if left.is_empty() {
        return Ok(());
    }
    let shown = left.iter().take(5).cloned().collect::<Vec<_>>().join(", ");
    let more = left.len().saturating_sub(5);
    Err(AppError::new(
        "sparsePathsLeft",
        format!(
            "The directory selection was applied, but Git kept {} path(s) outside it with local changes, conflicts or populated submodules: {shown}{}.",
            left.len(),
            if more > 0 {
                format!(" and {more} more")
            } else {
                String::new()
            }
        ),
        Some(
            "Commit, stash, discard or resolve changed paths, or deinitialize kept submodules, then choose Reapply. Nothing was deleted.",
        ),
    ))
}

pub fn disable_sparse_checkout(path: &Path) -> Result<(), AppError> {
    ensure_sparse_checkout_enabled(path)?;
    run_mutation(
        path,
        &["sparse-checkout", "disable"],
        "disable sparse checkout",
    )
}

fn ensure_sparse_checkout_enabled(path: &Path) -> Result<(), AppError> {
    if read_sparse_checkout_info(path).enabled {
        Ok(())
    } else {
        Err(AppError::new(
            "sparseCheckoutDisabled",
            "Sparse checkout is not enabled for this repository.",
            Some("Choose repository directories before running this action."),
        ))
    }
}

fn ensure_lfs_available(path: &Path) -> Result<(), AppError> {
    let (output, truncated) = git_cancellation::inspect_within(LFS_SNAPSHOT_BUDGET, || {
        run_git_with_stdout_limit(path, &["lfs", "version"], 4 * 1024)
    })
    .map_err(|error| {
        lfs_preflight_error(
            error,
            "Git LFS did not respond to its version check in time.",
            "Check that git lfs version responds in a terminal, then retry.",
        )
    })?;
    if output.status.success() && !truncated && !output.stdout.is_empty() {
        Ok(())
    } else {
        Err(AppError::new(
            "lfsUnavailable",
            "Git LFS is not available on PATH.",
            Some("Install Git LFS 3.0 or newer and reopen the repository."),
        ))
    }
}

fn lfs_preflight_error(error: AppError, message: &str, hint: &str) -> AppError {
    if error.kind == "gitInspectionTimeout" {
        AppError::new("gitInspectionTimeout", message, Some(hint))
    } else {
        error
    }
}

fn run_lfs_mutation(path: &Path, subcommand: &str, operation: &str) -> Result<(), AppError> {
    run_lfs_mutation_with_cancellation(path, subcommand, operation, None)
}

fn run_lfs_mutation_with_cancellation(
    path: &Path,
    subcommand: &str,
    operation: &str,
    cancellation: Option<&CancellationToken>,
) -> Result<(), AppError> {
    let preflight = || {
        git_cancellation::inspect_within(LFS_SNAPSHOT_BUDGET, || {
            let enabled = without_lazy_fetch(|| lfs_enabled(path));
            // A timed-out or cancelled discovery is not evidence that LFS
            // is disabled; report the real failure before any transfer.
            git_cancellation::inspection_checkpoint().map_err(|error| {
                lfs_preflight_error(
                    error,
                    "Git did not finish checking whether this repository uses LFS.",
                    "No transfer or cleanup started. Retry after Git is responsive.",
                )
            })?;
            if !enabled {
                return Err(AppError::new(
                    "lfsNotEnabled",
                    "Git LFS is not enabled for this repository.",
                    Some("Add an LFS tracking rule before running this action."),
                ));
            }
            ensure_lfs_available(path)
        })
    };
    if cancellation.is_some() {
        git_cancellation::with(cancellation, preflight)?;
    } else {
        preflight()?;
    }
    run_mutation_with_cancellation(path, &["lfs", subcommand], operation, cancellation)
}

pub fn publish_branch(path: &Path, remote: &str, branch: &str) -> Result<(), AppError> {
    publish_branch_with_cancellation(path, remote, branch, None, None)
}

pub fn publish_branch_cancellable(
    path: &Path,
    remote: &str,
    branch: &str,
    expected_branch_oid: &str,
    expected_push_url: &str,
    cancellation: &CancellationToken,
) -> Result<(), AppError> {
    publish_branch_with_cancellation(
        path,
        remote,
        branch,
        Some((expected_branch_oid, expected_push_url)),
        Some(cancellation),
    )
}

fn publish_branch_with_cancellation(
    path: &Path,
    remote: &str,
    branch: &str,
    reviewed: Option<(&str, &str)>,
    cancellation: Option<&CancellationToken>,
) -> Result<(), AppError> {
    let (local_reference, readback) = git_cancellation::with(cancellation, || {
        let (review, endpoints) = push_destination::read_push_destination(path, remote)?;
        // The publish dialog reviews exactly one effective URL. Never let an
        // additional pushurl silently expand this to a second destination.
        let [endpoint]: [String; 1] = endpoints.try_into().map_err(|_| {
            AppError::new(
                "multiplePublishDestinations",
                "This remote has more than one push destination. Nothing was sent.",
                Some("Choose a remote with a single push URL."),
            )
        })?;
        let (reference, tip) = local_branch_ref_and_tip(path, branch)?;
        // A symbolic local ref would make Git install the upstream on its
        // referent, even when both refs have the exact reviewed OID.
        let symbolic = run_git(
            path,
            &["symbolic-ref", "--quiet", "--no-recurse", &reference],
        )?;
        if symbolic.status.code() != Some(1) {
            return Err(AppError::new(
                "indirectPublishBranch",
                "The selected ref is not a direct local branch. Nothing was sent.",
                Some("Refresh the repository and choose the branch itself."),
            ));
        }
        if let Some((expected_tip, expected_url)) = reviewed {
            validate_commit_oid(expected_tip)?;
            if tip != expected_tip || endpoint != expected_url {
                return Err(AppError::new(
                    "stalePublishReview",
                    "The selected branch or push destination changed. Nothing was sent.",
                    Some("Refresh the repository and review the branch and destination again."),
                ));
            }
        }
        Ok((
            reference,
            push_destination::push_ref_readback(review, endpoint),
        ))
    })?;
    // Git needs a named source to set the upstream on success. Use full
    // branch refs, not HEAD or an ambiguous short name. The preflight above
    // cannot lock out another Git process between inspection and dispatch.
    let refspec = format!("{local_reference}:{local_reference}");
    run_scoped_branch_push(
        path,
        remote,
        &refspec,
        &["--set-upstream"],
        readback,
        "publish that branch",
        cancellation,
    )
}

pub fn add_remote(path: &Path, name: &str, url: &str) -> Result<(), AppError> {
    validate_remote_name(path, name)?;
    validate_remote_url(url)?;
    if read_remotes(path)?.iter().any(|remote| remote.name == name) {
        return Err(AppError::new(
            "remoteAlreadyExists",
            format!("Remote '{name}' already exists."),
            Some("Choose another remote name or edit the existing remote."),
        ));
    }
    run_mutation(path, &["remote", "add", name, url], "add that remote")
}

pub fn set_remote_url(path: &Path, name: &str, url: &str) -> Result<(), AppError> {
    validate_remote_name(path, name)?;
    validate_remote_url(url)?;
    require_remote(path, name)?;
    let args = if remote_has_configured_url(path, name)? {
        vec!["remote", "set-url", name, url]
    } else {
        vec!["remote", "set-url", "--add", name, url]
    };
    run_mutation(path, &args, "update that remote URL")
}

pub fn set_repository_identity(path: &Path, name: &str, email: &str) -> Result<(), AppError> {
    validate_identity_value(name, "invalidIdentityName", "Enter a Git author name.")?;
    validate_identity_value(email, "invalidIdentityEmail", "Enter a Git author email.")?;
    run_mutation(
        path,
        &["config", "--local", "--replace-all", "user.name", name],
        "update the repository author name",
    )?;
    run_mutation(
        path,
        &["config", "--local", "--replace-all", "user.email", email],
        "update the repository author email",
    )
}

fn remote_has_configured_url(path: &Path, name: &str) -> Result<bool, AppError> {
    let key = format!("remote.{name}.url");
    let output = run_git(path, &["config", "--get-all", &key])?;
    Ok(output.status.success() && !output.stdout.is_empty())
}

pub fn remove_remote(path: &Path, name: &str) -> Result<(), AppError> {
    validate_remote_name(path, name)?;
    require_remote(path, name)?;
    run_mutation(path, &["remote", "remove", name], "remove that remote")
}

/// Renames a remote with `git remote rename`, which also moves its
/// remote-tracking refs and rewrites branch upstream configuration.
pub fn rename_remote(path: &Path, name: &str, new_name: &str) -> Result<(), AppError> {
    validate_remote_rename(path, name, new_name)?;
    if name == new_name {
        return Ok(());
    }
    run_mutation(
        path,
        &["remote", "rename", name, new_name],
        "rename that remote",
    )
}

fn validate_remote_rename(path: &Path, name: &str, new_name: &str) -> Result<(), AppError> {
    validate_remote_name(path, name)?;
    validate_remote_name(path, new_name)?;
    let remotes = read_remotes(path)?;
    if !remotes.iter().any(|remote| remote.name == name) {
        return Err(remote_not_found(name));
    }
    if name != new_name && remotes.iter().any(|remote| remote.name == new_name) {
        return Err(AppError::new(
            "remoteAlreadyExists",
            format!("Remote '{new_name}' already exists."),
            Some("Choose a name that no other remote uses."),
        ));
    }
    Ok(())
}

fn require_remote(path: &Path, name: &str) -> Result<(), AppError> {
    if read_remotes(path)?.iter().any(|remote| remote.name == name) {
        return Ok(());
    }
    Err(remote_not_found(name))
}

fn remote_not_found(name: &str) -> AppError {
    AppError::new(
        "remoteNotFound",
        format!("Remote '{name}' is not configured for this repository."),
        Some("Refresh the repository and try again."),
    )
}

fn validate_remote_name(path: &Path, name: &str) -> Result<(), AppError> {
    if name.is_empty()
        || name.starts_with('-')
        || name.trim() != name
        || name.contains(['\0', '\n', '\r'])
    {
        return Err(AppError::new(
            "invalidRemoteName",
            "Enter a valid remote name.",
            Some("Use a short name such as origin or upstream."),
        ));
    }
    let reference = format!("refs/remotes/{name}/placeholder");
    let output = run_git(path, &["check-ref-format", &reference])?;
    if output.status.success() {
        Ok(())
    } else {
        Err(AppError::new(
            "invalidRemoteName",
            format!("'{name}' cannot be used as a remote name."),
            Some("Use a short name without spaces or Git reference punctuation."),
        ))
    }
}

fn validate_remote_url(url: &str) -> Result<(), AppError> {
    authentication::validate_arguments(&[url])?;
    if url.is_empty() || url.trim() != url || url.contains(['\0', '\n', '\r']) {
        return Err(AppError::new(
            "invalidRemoteUrl",
            "Enter a valid remote URL.",
            Some("Use an HTTPS, SSH, or local repository URL."),
        ));
    }
    Ok(())
}

pub fn stash(path: &Path) -> Result<(), AppError> {
    stash_with_message(path, None)
}

pub fn stash_with_message(path: &Path, message: Option<&str>) -> Result<(), AppError> {
    let message = message
        .map(validate_stash_message)
        .transpose()?
        .filter(|message| !message.is_empty());
    let mut args = vec!["stash", "push", "--include-untracked"];
    if let Some(message) = message {
        args.extend(["--message", message]);
    }
    run_mutation(path, &args, "stash working directory changes")
}

pub fn rename_stash(
    path: &Path,
    reference: &str,
    expected_oid: &str,
    message: &str,
) -> Result<(), AppError> {
    validate_stash_reference(reference)?;
    let message = validate_stash_message(message)?;
    if message.is_empty() {
        return Err(AppError::new(
            "invalidStashMessage",
            "Enter a stash message.",
            None,
        ));
    }

    let index = reference
        .strip_prefix("stash@{")
        .and_then(|value| value.strip_suffix('}'))
        .and_then(|value| value.parse::<usize>().ok())
        .ok_or_else(|| AppError::new("invalidStash", "That stash reference is invalid.", None))?;

    let output = run_git(
        path,
        &[
            "rev-parse",
            "--path-format=absolute",
            "--git-path",
            "logs/refs/stash",
        ],
    )?;
    ensure_success("find the stash log", &output)?;
    let reflog_path = PathBuf::from(String::from_utf8_lossy(&output.stdout).trim());
    let mut lock_name = reflog_path.as_os_str().to_os_string();
    lock_name.push(".lock");
    let lock_path = PathBuf::from(lock_name);
    let mut lock_file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&lock_path)
        .map_err(|error| {
            AppError::new(
                "stashLocked",
                format!("Could not lock the stash log: {error}"),
                Some("Wait for the current Git operation to finish, then try again."),
            )
        })?;

    let write_result = (|| -> Result<(), AppError> {
        let contents = fs::read(&reflog_path).map_err(|error| {
            AppError::new(
                "readStashLogFailed",
                format!("Could not read the stash log: {error}"),
                Some("Refresh the repository and try again."),
            )
        })?;
        let lines = contents
            .split(|byte| *byte == b'\n')
            .enumerate()
            .filter(|(_, line)| !line.is_empty())
            .collect::<Vec<_>>();
        let (line_number, line) = lines.iter().rev().nth(index).copied().ok_or_else(|| {
            AppError::new(
                "unknownStash",
                "That stash no longer exists.",
                Some("Refresh the repository and choose the stash again."),
            )
        })?;
        let message_offset = line.iter().position(|byte| *byte == b'\t').ok_or_else(|| {
            AppError::new(
                "invalidStashLog",
                "The stash log has an unexpected format.",
                Some("Use Git to inspect or repair the stash log, then refresh."),
            )
        })?;
        let actual_oid = line[..message_offset]
            .split(|byte| *byte == b' ')
            .nth(1)
            .unwrap_or_default();
        if actual_oid != expected_oid.as_bytes() {
            return Err(AppError::new(
                "staleStash",
                "The stash stack changed before its message could be updated.",
                Some("Refresh the repository and choose the stash again."),
            ));
        }
        let line_start = contents
            .split(|byte| *byte == b'\n')
            .take(line_number)
            .map(|line| line.len() + 1)
            .sum::<usize>();
        let message_start = line_start + message_offset + 1;
        let line_end = line_start + line.len();
        let mut updated = Vec::with_capacity(contents.len() + message.len());
        updated.extend_from_slice(&contents[..message_start]);
        updated.extend_from_slice(message.as_bytes());
        updated.extend_from_slice(&contents[line_end..]);
        lock_file.write_all(&updated).map_err(|error| {
            AppError::new(
                "writeStashLogFailed",
                format!("Could not update the stash log: {error}"),
                Some("Check that the repository is writable."),
            )
        })?;
        lock_file.sync_all().map_err(|error| {
            AppError::new(
                "writeStashLogFailed",
                format!("Could not save the stash log: {error}"),
                Some("Check that the repository is writable."),
            )
        })
    })();
    drop(lock_file);
    if let Err(error) = write_result {
        let _ = fs::remove_file(&lock_path);
        return Err(error);
    }
    fs::rename(&lock_path, &reflog_path).map_err(|error| {
        let _ = fs::remove_file(&lock_path);
        AppError::new(
            "commitStashLogFailed",
            format!("Could not commit the stash message update: {error}"),
            Some("Check that the repository is writable, then try again."),
        )
    })
}

pub fn pop_stash(path: &Path) -> Result<(), AppError> {
    run_mutation(path, &["stash", "pop"], "pop the latest stash")
}

pub fn pop_stash_entry(path: &Path, reference: &str) -> Result<(), AppError> {
    validate_stash_reference(reference)?;
    run_mutation(path, &["stash", "pop", reference], "pop that stash")
}

pub fn apply_stash(path: &Path, reference: &str) -> Result<(), AppError> {
    validate_stash_reference(reference)?;
    run_mutation(path, &["stash", "apply", reference], "apply that stash")
}

fn validate_selected_stash(
    path: &Path,
    reference: &str,
    expected_oid: &str,
) -> Result<(), AppError> {
    validate_stash_reference(reference)?;
    validate_commit_oid(expected_oid)?;
    if !reference_tip(path, reference).is_some_and(|oid| oid.eq_ignore_ascii_case(expected_oid)) {
        return Err(AppError::new(
            "staleStash",
            "The selected stash changed before the action could start.",
            Some(
                "Refresh the repository and select the stash again. No saved changes were applied.",
            ),
        ));
    }
    Ok(())
}

pub fn apply_stash_checked(
    path: &Path,
    reference: &str,
    expected_oid: &str,
) -> Result<(), AppError> {
    validate_selected_stash(path, reference, expected_oid)?;
    merge_checkout_guard::ensure_stash_restore_preserves_local_files(path, expected_oid)?;
    // A concurrent push may renumber the stack after validation. Apply the
    // captured object, never resolve the mutable selector a second time.
    run_mutation(
        path,
        &["stash", "apply", expected_oid],
        "apply the selected stash",
    )
    .map_err(|error| stash_restore_error(path, error))
}

// A failed stash apply can still populate the index and working tree. Inspect
// the current index rather than interpreting localized Git output or assuming
// this particular attempt created every unresolved entry.
fn stash_restore_error(path: &Path, mut error: AppError) -> AppError {
    let unresolved =
        run_git_with_stdout_limit(path, &["ls-files", "--unmerged", "-z", "--", ":/"], 512)
            .is_ok_and(|(output, truncated)| {
                truncated || (output.status.success() && !output.stdout.is_empty())
            });
    if unresolved {
        error.kind = "stashRestoreConflicts".into();
        error.hint = Some("The stash was kept. Open Conflicted Files and resolve the remaining paths before applying anything else. Applying a stash does not start a merge operation.".into());
    } else {
        error.hint = Some("The stash was kept. Inspect the working directory for restored changes before retrying.".into());
    }
    error
}

pub fn pop_stash_checked(path: &Path, reference: &str, expected_oid: &str) -> Result<(), AppError> {
    apply_stash_checked(path, reference, expected_oid)?;
    // Do not replay an apply when only removal failed. Revalidate the selected
    // entry before capture/removal and report this partial outcome explicitly.
    drop_stash_checked(path, reference, expected_oid).map_err(|error| {
        AppError::new(
            "stashAppliedButRetained",
            format!("Saved changes were applied, but stash removal did not complete: {}", error.message),
            Some("Do not apply or pop this stash again. Review the working directory, refresh the stash list, then delete the saved entry separately if it is no longer needed. Recovery History may also contain its capture."),
        )
    })
}

pub fn stash_details(path: &Path, reference: &str) -> Result<CommitDetails, AppError> {
    validate_stash_reference(reference)?;
    let oid_output = run_git(path, &["rev-parse", "--verify", reference])?;
    ensure_success("resolve that stash", &oid_output)?;
    let oid = String::from_utf8_lossy(&oid_output.stdout)
        .trim()
        .to_owned();
    stash_details_at_oid(path, &oid)
}

pub fn stash_details_at_oid(path: &Path, oid: &str) -> Result<CommitDetails, AppError> {
    validate_commit_oid(oid)?;
    let (message_output, message_truncated) = run_git_with_stdout_limit(
        path,
        &[
            "show",
            "-s",
            "--encoding=UTF-8",
            "--no-notes",
            "--no-show-signature",
            "--no-color",
            "--format=%B",
            oid,
            "--",
        ],
        MAX_COMMIT_MESSAGE_BYTES,
    )?;
    if !message_truncated {
        ensure_success("read that stash", &message_output)?;
    }
    let (files_output, files_output_truncated) = run_git_with_stdout_limit(
        path,
        &[
            "stash",
            "show",
            "--name-status",
            "-z",
            "--include-untracked",
            "--find-renames",
            "--no-ext-diff",
            "--no-textconv",
            "--no-color",
            oid,
        ],
        MAX_COMMIT_DETAILS_BYTES,
    )?;
    if !files_output_truncated {
        ensure_success("read the files in that stash", &files_output)?;
    }
    let (stats_output, stats_output_truncated) = run_git_with_stdout_limit(
        path,
        &[
            "stash",
            "show",
            "--numstat",
            "-z",
            "--include-untracked",
            "--find-renames",
            "--no-ext-diff",
            "--no-textconv",
            "--no-color",
            oid,
        ],
        MAX_COMMIT_DETAILS_BYTES,
    )?;
    if !stats_output_truncated {
        ensure_success("read the file statistics in that stash", &stats_output)?;
    }
    let mut files = parse_commit_files_with_stats(&files_output.stdout, &stats_output.stdout);
    let files_truncated =
        files_output_truncated || stats_output_truncated || files.len() > MAX_COMMIT_FILES;
    files.truncate(MAX_COMMIT_FILES);
    let mut message = String::from_utf8_lossy(&message_output.stdout)
        .trim_end()
        .to_owned();
    if message_truncated {
        message.push_str("\n\n[Commit message truncated]");
    }
    // Detect presence without invoking a configured verifier merely to preview
    // a stash. A signed object must not be presented as unsigned.
    let (object, truncated) =
        run_git_with_stdout_limit(path, &["cat-file", "commit", oid], MAX_COMMIT_DETAILS_BYTES)?;
    if !truncated {
        ensure_success("inspect the stash signature header", &object)?;
    }
    let has_signature = commit_has_signature_header(&object.stdout)?;
    Ok(CommitDetails {
        oid: oid.to_owned(),
        message,
        signature: CommitSignature {
            status: if has_signature {
                "unverifiable"
            } else {
                "unsigned"
            }
            .to_owned(),
            signer: None,
            key: None,
            fingerprint: None,
            trust: None,
        },
        files,
        files_truncated,
    })
}

pub fn stash_file_diff(
    path: &Path,
    reference: &str,
    file: &str,
    previous_file: Option<&str>,
) -> Result<CommitFileDiff, AppError> {
    validate_stash_reference(reference)?;
    let oid_output = run_git(path, &["rev-parse", "--verify", reference])?;
    ensure_success("resolve that stash", &oid_output)?;
    let oid = String::from_utf8_lossy(&oid_output.stdout)
        .trim()
        .to_owned();
    stash_file_diff_at_oid(path, &oid, file, previous_file)
}

pub fn stash_file_diff_at_oid(
    path: &Path,
    oid: &str,
    file: &str,
    previous_file: Option<&str>,
) -> Result<CommitFileDiff, AppError> {
    validate_commit_oid(oid)?;
    if file.is_empty() {
        return Err(AppError::new(
            "invalidPath",
            "Choose a file to inspect.",
            None,
        ));
    }
    let untracked_tree = format!("{oid}^3");
    let untracked = run_git(
        path,
        &[
            "--literal-pathspecs",
            "ls-tree",
            "-r",
            "--name-only",
            "-z",
            &untracked_tree,
            "--",
            file,
        ],
    )
    .is_ok_and(|output| output.status.success() && !output.stdout.is_empty());
    let base = if untracked {
        // Both IDs hash the canonical `tree 0\0` object header. The selected
        // full OID identifies which of Git's supported object formats to use.
        if oid.len() == 64 {
            EMPTY_TREE_SHA256_OID
        } else {
            EMPTY_TREE_OID
        }
        .to_owned()
    } else {
        format!("{oid}^1")
    };
    let target = if untracked {
        untracked_tree
    } else {
        oid.to_owned()
    };
    let mut args = vec![
        "--literal-pathspecs",
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "--find-renames",
        "--unified=3",
        &base,
        &target,
        "--",
        file,
    ];
    if let Some(previous_file) = previous_file.filter(|previous| *previous != file) {
        args.push(previous_file);
    }
    let (output, truncated) = run_git_with_stdout_limit(path, &args, MAX_FILE_DIFF_BYTES)?;
    if !truncated {
        ensure_success("read that stashed file's changes", &output)?;
    }
    let bytes = &output.stdout[..output.stdout.len().min(MAX_FILE_DIFF_BYTES)];
    Ok(CommitFileDiff {
        oid: oid.to_owned(),
        path: file.to_owned(),
        patch: String::from_utf8_lossy(bytes).into_owned(),
        truncated,
    })
}

pub fn drop_stash(path: &Path, reference: &str) -> Result<(), AppError> {
    drop_stash_inner(path, reference, None)
}

pub fn drop_stash_checked(
    path: &Path,
    reference: &str,
    expected_oid: &str,
) -> Result<(), AppError> {
    validate_commit_oid(expected_oid)?;
    drop_stash_inner(path, reference, Some(expected_oid))
}

/// Remove all stash references only after every stash object has a durable
/// Recovery History reference. The caller supplies the reviewed OID sequence
/// so a stale confirmation can never clear a changed stash list.
pub fn clear_stashes_checked(path: &Path, expected_oids: &[String]) -> Result<(), AppError> {
    const MAX_STASHES_TO_CLEAR: usize = 500;
    if expected_oids.len() > MAX_STASHES_TO_CLEAR {
        return Err(AppError::new(
            "tooManyStashes",
            "The stash list is too large to clear safely in one operation.",
            Some("Delete stashes individually or reduce the stash list first."),
        ));
    }
    for oid in expected_oids {
        validate_commit_oid(oid)?;
    }
    let stale = || {
        AppError::new(
            "staleStash",
            "The stash list changed since it was reviewed.",
            Some("Refresh the repository and review the complete stash list again."),
        )
    };
    let entries = read_stashes(path)?;
    if entries
        .iter()
        .map(|entry| entry.oid.as_str())
        .ne(expected_oids.iter().map(String::as_str))
    {
        return Err(stale());
    }
    if entries.is_empty() {
        return Ok(());
    }

    // Preserve each exact stash merge commit, including staged, unstaged and
    // untracked parents, before deleting any reflog entries.
    for (index, entry) in entries.iter().enumerate() {
        let base = reference_tip(path, &format!("{}^1", entry.oid)).ok_or_else(stale)?;
        let label = format!(
            "Clear stash {}: {}",
            index + 1,
            entry.message.chars().take(384).collect::<String>()
        );
        operation_recovery::preserve_commits(path, &label, &base, Some(&entry.oid))?;
    }

    // Re-read after recovery records are installed and immediately before the
    // destructive command. Captures are deliberately retained if this check
    // fails; that is safer than attempting to clean them up on stale state.
    let current = read_stashes(path)?;
    if current
        .iter()
        .map(|entry| entry.oid.as_str())
        .ne(expected_oids.iter().map(String::as_str))
    {
        return Err(stale());
    }
    run_mutation(path, &["stash", "clear"], "clear the stash list")?;
    if !read_stashes(path)?.is_empty() {
        return Err(AppError::new(
            "stashClearIncomplete",
            "Git did not clear the complete stash list.",
            Some("The original stash objects were preserved in Recovery History."),
        ));
    }
    Ok(())
}

fn drop_stash_inner(
    path: &Path,
    reference: &str,
    expected_oid: Option<&str>,
) -> Result<(), AppError> {
    validate_stash_reference(reference)?;
    let stale = || {
        AppError::new(
            "staleStash",
            "That stash changed since it was selected.",
            Some("Refresh the repository and choose the stash again."),
        )
    };
    let oid = reference_tip(path, reference).ok_or_else(stale)?;
    if expected_oid.is_some_and(|expected| !expected.eq_ignore_ascii_case(&oid)) {
        return Err(stale());
    }
    let base = reference_tip(path, &format!("{oid}^1")).ok_or_else(stale)?;
    let (subject, truncated) = run_git_with_stdout_limit(
        path,
        &[
            "log",
            "-1",
            "--encoding=UTF-8",
            "--no-show-signature",
            "--no-notes",
            "--no-color",
            "--format=%s",
            &oid,
        ],
        2048,
    )?;
    if !truncated {
        ensure_success("read the stash message", &subject)?;
    }
    // This is a bounded display label, not the saved stash message. Preserve
    // the complete stash object by OID below; external Git can create labels
    // much longer than this application's input limit or in legacy encodings.
    let text = String::from_utf8_lossy(&subject.stdout[..subject.stdout.len().min(2048)]);
    let mut characters = text.trim().chars();
    let mut subject = characters
        .by_ref()
        .take(512)
        .map(|character| {
            if character.is_control() {
                ' '
            } else {
                character
            }
        })
        .collect::<String>();
    if truncated || characters.next().is_some() {
        subject.push('…');
    }
    let record = operation_recovery::preserve_commits(
        path,
        &format!("Delete stash: {subject}"),
        &base,
        Some(&oid),
    )?;
    operation_recovery::with_commit_recovery(
        path,
        record,
        || {
            // Stash indexes shift when entries change; drop only the reviewed entry.
            if reference_tip(path, reference).as_deref() != Some(oid.as_str()) {
                return Err(stale());
            }
            run_mutation(path, &["stash", "drop", reference], "delete that stash")
        },
        || read_stashes(path).is_ok_and(|entries| entries.iter().any(|entry| entry.oid == oid)),
    )
}

pub fn create_tag(
    path: &Path,
    name: &str,
    oid: &str,
    message: Option<&str>,
) -> Result<(), AppError> {
    validate_tag_name(path, name)?;
    validate_commit_oid(oid)?;
    if let Some(message) = message {
        let message = message.trim();
        if message.is_empty() || message.len() > MAX_COMMIT_MESSAGE_BYTES || message.contains('\0')
        {
            return Err(AppError::new(
                "invalidTagMessage",
                "Enter a tag message between 1 byte and 1 MB.",
                None,
            ));
        }
        run_mutation(
            path,
            &["tag", "--annotate", "--message", message, name, oid],
            "create that annotated tag",
        )
    } else {
        run_mutation(path, &["tag", name, oid], "create that tag")
    }
}

pub fn cherry_pick(path: &Path, oid: &str) -> Result<(), AppError> {
    cherry_pick_commits(path, &[oid.to_owned()])
}

pub fn cherry_pick_commits(path: &Path, oids: &[String]) -> Result<(), AppError> {
    cherry_pick_commits_with_mainline(path, oids, None)
}

pub fn cherry_pick_commits_with_mainline(
    path: &Path,
    oids: &[String],
    mainline: Option<u32>,
) -> Result<(), AppError> {
    cherry_pick_commits_with_options(path, oids, mainline, false)
}

pub fn cherry_pick_commits_with_options(
    path: &Path,
    oids: &[String],
    mainline: Option<u32>,
    no_commit: bool,
) -> Result<(), AppError> {
    if no_commit {
        return no_commit_replay::start(path, no_commit_replay::Kind::CherryPick, oids, mainline);
    }
    if oids.is_empty() {
        return Err(AppError::new(
            "invalidCommit",
            "Select at least one commit to cherry-pick.",
            None,
        ));
    }
    for oid in oids {
        validate_commit_oid(oid)?;
    }
    validate_replay_mainline(path, oids, mainline)?;
    let mut arguments = Vec::with_capacity(oids.len() + 3);
    arguments.push("cherry-pick");
    let parent = mainline.map(|value| value.to_string());
    if let Some(parent) = &parent {
        preserve_replay_tip(path)?;
        arguments.extend(["--mainline", parent.as_str()]);
    }
    arguments.extend(oids.iter().map(String::as_str));
    run_mutation(path, &arguments, "cherry-pick the selected commits")
}

pub fn revert_commit(path: &Path, oid: &str) -> Result<(), AppError> {
    revert_commit_with_mainline(path, oid, None)
}

pub fn revert_commit_with_mainline(
    path: &Path,
    oid: &str,
    mainline: Option<u32>,
) -> Result<(), AppError> {
    revert_commit_with_options(path, oid, mainline, false)
}

pub fn revert_commit_with_options(
    path: &Path,
    oid: &str,
    mainline: Option<u32>,
    no_commit: bool,
) -> Result<(), AppError> {
    if no_commit {
        return no_commit_replay::start(
            path,
            no_commit_replay::Kind::Revert,
            &[oid.to_owned()],
            mainline,
        );
    }
    validate_commit_oid(oid)?;
    validate_replay_mainline(path, &[oid.to_owned()], mainline)?;
    let parent = mainline.map(|value| value.to_string());
    let mut args = vec!["revert", "--no-edit"];
    if let Some(parent) = &parent {
        preserve_replay_tip(path)?;
        args.extend(["--mainline", parent.as_str()]);
    }
    args.push(oid);
    run_mutation(path, &args, "revert that commit")
}

pub fn revert_commits(path: &Path, oids: &[String]) -> Result<(), AppError> {
    revert_commits_with_options(path, oids, false)
}

pub fn revert_commits_with_options(
    path: &Path,
    oids: &[String],
    no_commit: bool,
) -> Result<(), AppError> {
    if oids.is_empty() || oids.len() > 500 {
        return Err(AppError::new(
            "invalidRevertRange",
            "Select between 1 and 500 commits to revert.",
            None,
        ));
    }
    let mut unique = HashSet::new();
    for oid in oids {
        validate_commit_oid(oid)?;
        if !unique.insert(oid.to_ascii_lowercase()) {
            return Err(AppError::new(
                "invalidRevertRange",
                "The reviewed revert sequence contains a duplicate commit.",
                Some("Review each selected commit once before starting."),
            ));
        }
    }
    validate_replay_mainline(path, oids, None)?;
    if no_commit {
        return no_commit_replay::start(path, no_commit_replay::Kind::Revert, oids, None);
    }
    require_no_git_sequence(path)?;
    require_visible_replay_index(path)?;
    preserve_replay_tip(path)?;
    let mut args = vec!["revert", "--no-edit", "--no-walk=unsorted"];
    args.extend(oids.iter().map(String::as_str));
    run_mutation(path, &args, "revert the reviewed commits in order")
}

fn require_visible_replay_index(path: &Path) -> Result<(), AppError> {
    let flags = run_git(path, &["ls-files", "-v", "-z"])?;
    ensure_success(
        "inspect hidden tracked changes before reviewed replay",
        &flags,
    )?;
    if flags
        .stdout
        .split(|byte| *byte == 0)
        .any(|record| record.first().is_some_and(u8::is_ascii_lowercase))
    {
        return Err(AppError::new(
            "hiddenIndexChanges",
            "Assume-unchanged entries prevent a complete reviewed replay preflight.",
            Some(
                "Clear assume-unchanged flags and review local changes before applying the sequence.",
            ),
        ));
    }
    Ok(())
}

fn require_no_git_sequence(path: &Path) -> Result<(), AppError> {
    let output = run_git(path, &["rev-parse", "--absolute-git-dir"])?;
    ensure_success("inspect competing Git operations", &output)?;
    let value = std::str::from_utf8(&output.stdout).map_err(|_| {
        AppError::new(
            "invalidGitDirectory",
            "Git returned an unsupported repository metadata path.",
            None,
        )
    })?;
    let directory = Path::new(value.strip_suffix('\n').unwrap_or(value));
    if [
        "sequencer",
        "rebase-apply",
        "rebase-merge",
        "MERGE_HEAD",
        "CHERRY_PICK_HEAD",
        "REVERT_HEAD",
    ]
    .iter()
    .any(|file| directory.join(file).exists())
    {
        return Err(AppError::new(
            "historyOperationInProgress",
            "Another Git operation is active.",
            Some("Finish or abort that operation before starting another replay."),
        ));
    }
    Ok(())
}

fn validate_replay_mainline(
    path: &Path,
    oids: &[String],
    mainline: Option<u32>,
) -> Result<(), AppError> {
    if mainline.is_some() && oids.len() != 1 {
        return Err(AppError::new(
            "invalidMainline",
            "Replay merge commits individually so each parent choice can be reviewed.",
            None,
        ));
    }
    for oid in oids {
        let output = run_git(path, &["rev-list", "--parents", "--no-walk", oid, "--"])?;
        ensure_success("inspect replay commit parents", &output)?;
        let parents = String::from_utf8_lossy(&output.stdout)
            .split_whitespace()
            .count()
            .saturating_sub(1);
        if parents > 1 {
            if !mainline.is_some_and(|parent| parent > 0 && parent as usize <= parents) {
                return Err(AppError::new(
                    "mainlineRequired",
                    "Choose a valid mainline parent before replaying this merge commit.",
                    Some(
                        "The chosen parent is the baseline: cherry-pick applies the merge difference; revert reverses that difference. Parent 1 is not selected automatically.",
                    ),
                ));
            }
        } else if mainline.is_some() {
            return Err(AppError::new(
                "invalidMainline",
                "Mainline selection is only valid for a merge commit.",
                None,
            ));
        }
    }
    Ok(())
}

fn preserve_replay_tip(path: &Path) -> Result<String, AppError> {
    let operations = repository_operation_state(path)?;
    if operations.merge || operations.rebase || operations.bisect || operations.history.is_some() {
        return Err(AppError::new(
            "historyOperationInProgress",
            "Finish or abort the active Git operation before replaying changes.",
            None,
        ));
    }
    let status = read_status(path)?;
    if status.entry_count != 0 || status.entries_truncated {
        return Err(AppError::new(
            "dirtyWorkingTree",
            "Commit or stash local changes before replaying changes.",
            None,
        ));
    }
    let output = run_git(path, &["rev-parse", "--verify", "HEAD"])?;
    ensure_success("read original history before replay", &output)?;
    let oid = String::from_utf8_lossy(&output.stdout).trim().to_owned();
    preserve_reference(path, &oid, "Original tip before reviewed replay")?;
    Ok(oid)
}

pub fn control_history_operation(
    path: &Path,
    operation: &str,
    action: &str,
) -> Result<(), AppError> {
    if !matches!(operation, "cherry-pick" | "revert") {
        return Err(AppError::new(
            "invalidHistoryOperation",
            "That history operation is not supported.",
            Some("Choose cherry-pick or revert."),
        ));
    }
    let state = repository_operation_state(path)?;
    let active = state.history;
    if active.as_deref() != Some(operation) {
        return Err(AppError::new(
            "historyOperationNotInProgress",
            format!("No {operation} operation is currently in progress."),
            None,
        ));
    }
    if state.history_no_commit {
        return no_commit_replay::control(path, action);
    }
    if operation == "revert"
        && action == "continue"
        && !state.revert_head_present
        && read_status(path)?.staged > 0
    {
        return Err(AppError::new(
            "revertCommitRequired",
            "The interrupted inverse step is staged but Git has no pending revert commit marker.",
            Some(
                "Review and explicitly commit the staged inverse step, then Continue the saved sequence; or Abort. Do not replay the full selection again.",
            ),
        ));
    }
    use merge_checkout_guard::RecoveryReset;
    let (option, reset) = match action {
        "continue" => ("--continue", None),
        "skip" => ("--skip", Some(RecoveryReset::HistorySkip)),
        "abort" => (
            "--abort",
            Some(RecoveryReset::HistoryAbort {
                native_sequencer: true,
            }),
        ),
        _ => {
            return Err(AppError::new(
                "invalidHistoryOperationAction",
                "That recovery action is not supported.",
                Some("Choose continue, skip, or abort."),
            ));
        }
    };
    if let Some(reset) = reset {
        merge_checkout_guard::ensure_recovery_reset_preserves_ignored_files(path, reset)?;
    }
    run_mutation(
        path,
        &["-c", "core.editor=true", operation, option],
        &format!("{action} the {operation}"),
    )
}

pub fn reset_to_commit(path: &Path, oid: &str, mode: &str) -> Result<(), AppError> {
    execute_reset(path, &prepare_reset(path, oid, mode)?).map(|_| ())
}

#[derive(Debug, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct BisectStartReview {
    pub bad_oid: String,
    pub good_oid: String,
    pub branch: Option<String>,
    #[serde(default)]
    pub no_checkout: bool,
    #[serde(default)]
    pub first_parent: bool,
}

pub fn start_bisect(path: &Path, bad_oid: &str, good_oid: &str) -> Result<(), AppError> {
    start_bisect_at(path, bad_oid, good_oid, None, false, false)
}

pub fn start_reviewed_bisect(path: &Path, review: &BisectStartReview) -> Result<(), AppError> {
    start_bisect_at(
        path,
        &review.bad_oid,
        &review.good_oid,
        Some(review.branch.as_deref()),
        review.no_checkout,
        review.first_parent,
    )
}

fn start_bisect_at(
    path: &Path,
    bad_oid: &str,
    good_oid: &str,
    reviewed_branch: Option<Option<&str>>,
    no_checkout: bool,
    first_parent: bool,
) -> Result<(), AppError> {
    validate_commit_oid(bad_oid)?;
    validate_commit_oid(good_oid)?;
    if bad_oid == good_oid {
        return Err(AppError::new(
            "invalidBisectRange",
            "Choose different known-good and known-bad commits.",
            None,
        ));
    }
    let ensure_available = || {
        let operations = repository_operation_state(path)?;
        if operations.rebase {
            return Err(AppError::new(
                "rebaseInProgress",
                "Finish or abort the current rebase before starting bisect.",
                None,
            ));
        }
        if operations.bisect {
            return Err(AppError::new(
                "bisectInProgress",
                "A bisect session is already in progress.",
                Some("Mark the current commit or reset the active bisect session."),
            ));
        }
        Ok(())
    };
    ensure_available()?;
    if !no_checkout && read_status(path)?.entry_count > 0 {
        return Err(AppError::new(
            "workingTreeNotClean",
            "Commit or stash working directory changes before switching to bisect candidates.",
            Some("Choose Keep current checkout to bisect without switching files."),
        ));
    }
    if !no_checkout
        && merge_checkout_guard::ensure_bisect_start_preserves_ignored_files(
            path,
            bad_oid,
            good_oid,
            first_parent,
        )?
    {
        ensure_available()?;
    }
    if let Some(branch) = reviewed_branch {
        reviewed_commit_head(path, bad_oid, branch).map_err(|error| {
            if error.kind == "staleCommit" {
                AppError::new(
                    "staleBisectStart",
                    "The branch or HEAD changed after the bisect range was reviewed.",
                    Some("Refresh the repository and choose the bisect range again."),
                )
            } else {
                error
            }
        })?;
    }
    let mut args = vec!["bisect", "start"];
    if no_checkout {
        args.push("--no-checkout");
    }
    if first_parent {
        args.push("--first-parent");
    }
    args.extend([bad_oid, good_oid]);
    run_mutation(path, &args, "start bisect")
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
pub struct BisectTerms {
    pub old: String,
    pub new: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct BisectCandidate {
    pub oid: String,
    pub no_checkout: bool,
    #[serde(default)]
    pub first_parent: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub terms: Option<BisectTerms>,
}

fn read_bisect_terms(path: &Path, directory: &Path) -> Result<Option<BisectTerms>, AppError> {
    let unavailable = || {
        AppError::new(
            "bisectTermsUnavailable",
            "Git's bisect terms could not be verified. No vote was recorded.",
            Some("Inspect the session with git bisect terms, or reset the search."),
        )
    };
    let Some(data) =
        operation_storage::read_bounded(directory, "BISECT_TERMS", 8 * 1024, unavailable)?
    else {
        // Git may not create this file until a boundary has been marked.
        return Ok(None);
    };
    let stored = std::str::from_utf8(&data).map_err(|_| unavailable())?;
    let (new, old) = stored
        .strip_suffix('\n')
        .and_then(|data| data.split_once('\n'))
        .ok_or_else(unavailable)?;
    if (new, old) == ("bad", "good") {
        return Ok(None);
    }
    if new == old || matches!(new, "good" | "old") || matches!(old, "bad" | "new") {
        return Err(unavailable());
    }
    for term in [new, old] {
        // The file is editable. A value must never dispatch a built-in
        // bisect operation, even if it would be a valid ref name.
        if term.is_empty()
            || term.chars().any(char::is_control)
            || matches!(
                term,
                "start"
                    | "skip"
                    | "next"
                    | "reset"
                    | "replay"
                    | "log"
                    | "run"
                    | "visualize"
                    | "view"
                    | "terms"
                    | "help"
            )
        {
            return Err(unavailable());
        }
        let name = format!("refs/bisect/{term}");
        if !run_git(path, &["check-ref-format", &name])?
            .status
            .success()
        {
            return Err(unavailable());
        }
    }
    Ok(Some(BisectTerms {
        old: old.to_owned(),
        new: new.to_owned(),
    }))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum BisectResult {
    Found {
        oid: String,
        term: String,
    },
    Ambiguous {
        #[serde(rename = "possibleOids")]
        possible_oids: Vec<String>,
        term: String,
    },
}

fn parse_bisect_result_record<'a>(line: &'a [u8], expected_term: &str) -> Option<&'a str> {
    let delimiter = b" commit: [";
    let split = line
        .windows(delimiter.len())
        .position(|part| part == delimiter)?;
    let after = &line[split + delimiter.len()..];
    let end = after.iter().position(|byte| *byte == b']')?;
    let term = std::str::from_utf8(&line[..split]).ok()?;
    let oid = std::str::from_utf8(&after[..end]).ok()?;
    // Git 2.56 quotes result terms. Match the actual session term, not a
    // stripped guess: a custom term may itself contain apostrophes.
    let matches = term == expected_term
        || term
            .strip_prefix('\'')
            .and_then(|rest| rest.strip_suffix('\''))
            == Some(expected_term);
    (matches && validate_commit_oid(oid).is_ok()).then_some(oid)
}

fn bisect_ref_matches(path: &Path, name: &str, oid: &str) -> Result<bool, AppError> {
    let target = format!("refs/bisect/{name}");
    let observed = run_git(path, &["show-ref", "--verify", "--hash", &target])?;
    Ok(observed.status.success() && observed.stdout.trim_ascii() == oid.as_bytes())
}

fn read_bisect_result(path: &Path) -> Result<Option<BisectResult>, AppError> {
    let unavailable = || {
        AppError::new(
            "bisectLogUnavailable",
            "The bisect log could not be read within its supported bounds.",
            Some("Inspect the result with git bisect log or reset the search."),
        )
    };
    let inconsistent = || {
        AppError::new(
            "bisectResultUnverified",
            "The final bisect log records do not match the current Git result.",
            Some("Refresh after other Git operations finish, or reset the search."),
        )
    };
    let marker = operation_storage::git_entry(path, "BISECT_LOG")?;
    let directory = marker.parent().ok_or_else(unavailable)?;
    let log = operation_storage::read_bounded(directory, "BISECT_LOG", 256 * 1024, unavailable)?
        .ok_or_else(unavailable)?;
    let log = log.strip_suffix(b"\n").ok_or_else(unavailable)?;
    // Only a complete terminal block is meaningful; a subject or a prior
    // result elsewhere in the replayable log does not end the current round.
    let mut lines = log.rsplit(|byte| *byte == b'\n');
    let last = lines.next().ok_or_else(inconsistent)?;
    let active_term = || -> Result<String, AppError> {
        Ok(read_bisect_terms(path, directory)?.map_or_else(|| "bad".to_owned(), |terms| terms.new))
    };
    if let Some(record) = last.strip_prefix(b"# first ") {
        let term = active_term()?;
        let oid = parse_bisect_result_record(record, &term).ok_or_else(inconsistent)?;
        if !bisect_ref_matches(path, &term, oid)? {
            return Err(inconsistent());
        }
        return Ok(Some(BisectResult::Found {
            oid: oid.to_owned(),
            term,
        }));
    }

    let prefix = b"# possible first ";
    let header = b"# only skipped commits left to test";
    let Some(record) = last.strip_prefix(prefix) else {
        return if last == header {
            Err(inconsistent())
        } else {
            Ok(None)
        };
    };
    let term = active_term()?;
    let last_oid = parse_bisect_result_record(record, &term).ok_or_else(inconsistent)?;
    let mut seen = HashSet::from([last_oid]);
    let mut possible_oids = vec![last_oid.to_owned()];
    loop {
        let line = lines.next().ok_or_else(inconsistent)?;
        if line == header {
            break;
        }
        let record = line.strip_prefix(prefix).ok_or_else(inconsistent)?;
        let oid = parse_bisect_result_record(record, &term).ok_or_else(inconsistent)?;
        if !seen.insert(oid) {
            return Err(inconsistent());
        }
        possible_oids.push(oid.to_owned());
    }
    if possible_oids.len() < 2 {
        return Err(inconsistent());
    }
    // One ref-store query handles all possible commits, including reftable
    // repositories. Each result must still be either skipped or the new tip.
    let refs = run_git(
        path,
        &[
            "for-each-ref",
            "--format=%(objectname)%09%(refname)",
            "refs/bisect/",
        ],
    )?;
    ensure_success("verify possible bisect results", &refs)?;
    let refs = refs
        .stdout
        .split(|byte| *byte == b'\n')
        .collect::<HashSet<_>>();
    let boundary = format!("refs/bisect/{term}");
    if !possible_oids.iter().all(|oid| {
        refs.contains(format!("{oid}\trefs/bisect/skip-{oid}").as_bytes())
            || refs.contains(format!("{oid}\t{boundary}").as_bytes())
    }) {
        return Err(inconsistent());
    }
    possible_oids.reverse();
    Ok(Some(BisectResult::Ambiguous {
        possible_oids,
        term,
    }))
}

fn add_bisect_progress(path: &Path, status: &mut RepositoryStatus) {
    if !status.bisect_in_progress {
        return;
    }
    match read_bisect_result(path) {
        Ok(Some(result)) => status.bisect_result = Some(result),
        Ok(None) => status.bisect_candidate = read_bisect_candidate(path).ok(),
        // Leave Reset available if the current round cannot be verified.
        Err(_) => (),
    }
}

fn read_bisect_candidate(path: &Path) -> Result<BisectCandidate, AppError> {
    let unavailable = || {
        AppError::new(
            "bisectCandidateUnavailable",
            "Git could not verify the current bisect candidate.",
            Some("Refresh the repository before classifying a commit."),
        )
    };
    let marker = operation_storage::git_entry(path, "BISECT_FIRST_PARENT")?;
    let directory = marker.parent().ok_or_else(unavailable)?;
    let terms = read_bisect_terms(path, directory)?;
    let first_parent =
        match operation_storage::read_bounded(directory, "BISECT_FIRST_PARENT", 1, unavailable)?
            .as_deref()
        {
            None => false,
            Some(b"\n") => true,
            _ => return Err(unavailable()),
        };
    let (oid, no_checkout) = if let Some(oid) = merge_checkout_guard::exact_bisect_head(path)? {
        (oid, true)
    } else {
        let oid = reference_tip(path, "HEAD").ok_or_else(unavailable)?;
        validate_commit_oid(&oid).map_err(|_| unavailable())?;
        (oid, false)
    };
    Ok(BisectCandidate {
        oid,
        no_checkout,
        first_parent,
        terms,
    })
}

fn scripted_bisect(path: &Path) -> Result<bool, AppError> {
    let version = run_git(path, &["version"])?;
    Ok(parse_git_version(&version.stdout).is_some_and(|version| {
        let mut parts = version.split('.');
        let release = parts
            .next()
            .and_then(|major| major.parse::<u32>().ok())
            .zip(parts.next().and_then(|minor| minor.parse::<u32>().ok()));
        release.is_some_and(|release| release < (2, 40))
    }))
}

pub fn mark_bisect(path: &Path, verdict: &str, expected: &BisectCandidate) -> Result<(), AppError> {
    if !repository_operation_state(path)?.bisect {
        return Err(AppError::new(
            "bisectNotInProgress",
            "No bisect session is in progress.",
            None,
        ));
    }
    let verdict = match verdict {
        "good" => "good",
        "bad" => "bad",
        "skip" => "skip",
        _ => {
            return Err(AppError::new(
                "invalidBisectVerdict",
                "Choose Good, Bad, or Skip for the current commit.",
                None,
            ));
        }
    };
    validate_commit_oid(&expected.oid)?;
    let verify_review = || {
        if let Some(result) = read_bisect_result(path)? {
            let (kind, message) = match result {
                BisectResult::Found { .. } => (
                    "bisectResultAlreadyFound",
                    "Git has already found the result for this bisect.",
                ),
                BisectResult::Ambiguous { .. } => (
                    "bisectResultAmbiguous",
                    "Git has already ended this bisect without a unique result.",
                ),
            };
            return Err(AppError::new(
                kind,
                message,
                Some("Refresh to see the result, or reset the search to finish."),
            ));
        }
        if &read_bisect_candidate(path)? != expected {
            return Err(AppError::new(
                "staleBisectCandidate",
                "The candidate or its search settings changed since it was shown. No verdict was recorded.",
                Some("Refresh the repository and test the current candidate before marking it."),
            ));
        }
        Ok(())
    };
    verify_review()?;
    if merge_checkout_guard::ensure_bisect_vote_preserves_ignored_files(path, expected, verdict)? {
        if !repository_operation_state(path)?.bisect {
            return Err(AppError::new(
                "bisectNotInProgress",
                "No bisect session is in progress.",
                None,
            ));
        }
        verify_review()?;
    }
    let term = match (&expected.terms, verdict) {
        (Some(terms), "good") => terms.old.as_str(),
        (Some(terms), "bad") => terms.new.as_str(),
        _ => verdict,
    };
    // Git 2.39's scripted bisect requires the subcommand first. Modern
    // Git also supports option-shaped terms after --; never pass one in
    // the command position, where it might be interpreted as an option.
    let output = if term.starts_with('-') {
        if scripted_bisect(path)? {
            return Err(AppError::new(
                "bisectOptionTermUnsupported",
                "This Git cannot use the selected option-shaped bisect term. No vote was recorded.",
                Some(
                    "Use newer Git, or reset and restart with terms that do not begin with a hyphen.",
                ),
            ));
        }
        run_git(path, &["bisect", "--", term, &expected.oid])?
    } else {
        run_git(path, &["bisect", term, &expected.oid])?
    };
    // Git can record the vote but return 2 because only skipped revisions
    // remain. Accept this outcome only when both pieces of native state agree.
    if output.status.code() == Some(2)
        && matches!(
            read_bisect_result(path),
            Ok(Some(BisectResult::Ambiguous { .. }))
        )
    {
        let recorded_ref = if verdict == "bad" {
            term.to_owned()
        } else {
            format!("{term}-{}", expected.oid)
        };
        if bisect_ref_matches(path, &recorded_ref, &expected.oid)? {
            return Ok(());
        }
    }
    ensure_success("advance bisect", &output)
}

pub fn reset_bisect(path: &Path) -> Result<(), AppError> {
    if !repository_operation_state(path)?.bisect {
        return Ok(());
    }
    merge_checkout_guard::ensure_bisect_reset_preserves_ignored_files(path)?;
    run_mutation(path, &["bisect", "reset"], "reset bisect")
}

pub fn move_head_if_current(
    path: &Path,
    expected_oid: &str,
    target_oid: &str,
) -> Result<(), AppError> {
    validate_commit_oid(expected_oid)?;
    validate_commit_oid(target_oid)?;
    let current = snapshot(path)?.head_oid;
    if current.as_deref() != Some(expected_oid) {
        return Err(AppError::new(
            "historyChanged",
            "HEAD changed after that operation, so it cannot be safely undone or redone.",
            Some("Refresh the repository and inspect its current history."),
        ));
    }
    reset_to_commit(path, target_oid, "soft")
}

// A selected merge shows what changed on its receiving branch. Use the same
// parent for the file list, line counts and patch, regardless of Git config.
const COMMIT_INSPECTOR_MERGE_DIFF: &str = "--diff-merges=first-parent";

pub fn commit_details(path: &Path, oid: &str) -> Result<CommitDetails, AppError> {
    commit_details_against_parent(path, oid, None)
}

fn validate_inspected_merge_parent(
    path: &Path,
    oid: &str,
    parent_oid: &str,
) -> Result<(), AppError> {
    validate_commit_oid(parent_oid)?;
    let parents = file_comparison::parents(path, oid)?;
    if parents.len() < 2
        || !parents
            .iter()
            .any(|parent| parent.eq_ignore_ascii_case(parent_oid))
    {
        return Err(AppError::new(
            "invalidMergeComparisonParent",
            "That object is not a parent of the selected merge commit.",
            Some("Reopen the commit and choose one of its listed parents."),
        ));
    }
    Ok(())
}

/// Default inspections retain the current first-parent/root behavior. An
/// explicit baseline must be an actual parent in the selected commit object.
pub fn commit_details_against_parent(
    path: &Path,
    oid: &str,
    parent_oid: Option<&str>,
) -> Result<CommitDetails, AppError> {
    validate_commit_oid(oid)?;
    if let Some(parent) = parent_oid {
        validate_inspected_merge_parent(path, oid, parent)?;
    }
    let rename_limit = format!("-l{COMMIT_RENAME_LIMIT}");
    let read_message = |format: &str| {
        run_git_with_stdout_limit(
            path,
            &[
                "show",
                "-s",
                "--encoding=UTF-8",
                "--no-notes",
                "--no-show-signature",
                "--no-color",
                format,
                oid,
                "--",
            ],
            MAX_COMMIT_MESSAGE_BYTES,
        )
    };
    let (mut message_output, mut message_truncated) =
        read_message("--format=%G?%x00%GS%x00%GK%x00%GF%x00%GT%x00%B")?;
    // Git before 2.40 aborts on %GT when a signature has no trust level.
    if !message_output.status.success()
        && String::from_utf8_lossy(&message_output.stderr).contains("invalid trust level")
    {
        (message_output, message_truncated) =
            read_message("--format=%G?%x00%GS%x00%GK%x00%GF%x00%x00%B")?;
    }
    if !message_truncated {
        ensure_success("read that commit", &message_output)?;
    }
    let read_files = |format: &[&str], renames: bool| {
        let mut args = vec!["diff-tree", "--no-commit-id", "-r", "-z"];
        if renames {
            args.extend(["--find-renames", &rename_limit]);
        } else {
            args.push("--no-renames");
        }
        if parent_oid.is_none() {
            args.extend(["--root", COMMIT_INSPECTOR_MERGE_DIFF]);
        }
        args.extend_from_slice(format);
        args.extend(parent_oid);
        args.extend([oid, "--"]);
        without_lazy_fetch(|| run_git_with_stdout_limit(path, &args, MAX_COMMIT_DETAILS_BYTES))
    };
    let raw = ["--raw", "--no-abbrev"];
    let (mut files_output, mut files_output_truncated) = read_files(&raw, true)?;
    if missing_promised_diff_object(&files_output) {
        (files_output, files_output_truncated) = read_files(&raw, false)?;
    }
    if !files_output_truncated {
        ensure_success("read the files in that commit", &files_output)?;
    }
    let (stats_output, stats_output_truncated) = read_files(&["--numstat"], true)?;
    let missing_stats = missing_promised_diff_object(&stats_output);
    if !stats_output_truncated && !missing_stats {
        ensure_success("read the file statistics in that commit", &stats_output)?;
    }
    let mut files = commit_file_moves::committed_files(
        &files_output.stdout,
        if missing_stats {
            &[]
        } else {
            &stats_output.stdout
        },
        !files_output_truncated,
    );
    let files_truncated =
        files_output_truncated || stats_output_truncated || files.len() > MAX_COMMIT_FILES;
    files.truncate(MAX_COMMIT_FILES);
    let (mut signature, mut message) = parse_commit_signature(&message_output.stdout)?;
    if signature.status == "unsigned" {
        let (object, truncated) = run_git_with_stdout_limit(
            path,
            &["cat-file", "commit", oid],
            MAX_COMMIT_DETAILS_BYTES,
        )?;
        if !truncated {
            ensure_success("inspect the commit signature header", &object)?;
        }
        if commit_has_signature_header(&object.stdout)? {
            signature.status = "unverifiable".to_owned();
        }
    }
    if message_truncated {
        message.push_str("\n\n[Commit message truncated]");
    }

    Ok(CommitDetails {
        oid: oid.to_owned(),
        message,
        signature,
        files,
        files_truncated,
    })
}

fn parse_commit_signature(output: &[u8]) -> Result<(CommitSignature, String), AppError> {
    let text = String::from_utf8_lossy(output);
    let fields = text.splitn(6, '\0').collect::<Vec<_>>();
    let invalid = || {
        AppError::new(
            "invalidCommitSignatureOutput",
            "Commit verification metadata is incomplete or invalid.",
            Some(
                "Refresh the commit details. Incomplete metadata cannot establish a signature status.",
            ),
        )
    };
    if fields.len() != 6 {
        return Err(invalid());
    }
    let status = match fields[0] {
        "G" => "valid",
        "U" => "valid-unknown",
        "B" => "invalid",
        "X" => "expired-signature",
        "Y" => "expired-key",
        "R" => "revoked-key",
        "E" => "unverifiable",
        "N" => "unsigned",
        _ => return Err(invalid()),
    };
    let optional_field = |field: &str| {
        let value = field.trim();
        (!value.is_empty()).then(|| value.to_owned())
    };
    let signature = CommitSignature {
        status: status.to_owned(),
        signer: optional_field(fields[1]),
        key: optional_field(fields[2]),
        fingerprint: optional_field(fields[3]),
        trust: optional_field(fields[4]),
    };
    let message = fields[5].trim_end().to_owned();
    Ok((signature, message))
}

fn commit_has_signature_header(object: &[u8]) -> Result<bool, AppError> {
    let Some(end) = object.windows(2).position(|bytes| bytes == b"\n\n") else {
        return Err(AppError::new(
            "commitSignatureHeaderIncomplete",
            "The complete commit header could not be read; signature presence is unknown.",
            Some(
                "Inspect the commit with Git. An incomplete header cannot establish that it is unsigned.",
            ),
        ));
    };
    Ok(object[..end]
        .split(|byte| *byte == b'\n')
        .any(|line| line.starts_with(b"gpgsig ") || line.starts_with(b"gpgsig-sha256 ")))
}

// The bounded Git reader runs with LC_ALL=C. Only Git's specific promisor
// diagnostic means the content is missing locally; other errors keep their
// existing semantics rather than being mistaken for a missing blob.
fn missing_promised_diff_object(output: &Output) -> bool {
    !output.status.success()
        && String::from_utf8_lossy(&output.stderr).lines().any(|line| {
            line.strip_prefix("fatal: could not fetch ")
                .and_then(|line| line.strip_suffix(" from promisor remote"))
                .is_some_and(|oid| validate_commit_oid(oid).is_ok())
        })
}

fn read_offline_file_diff(path: &Path, args: &[&str]) -> Result<(Output, bool), AppError> {
    let (output, truncated) =
        without_lazy_fetch(|| run_git_with_stdout_limit(path, args, MAX_FILE_DIFF_BYTES))?;
    if missing_promised_diff_object(&output) {
        return Err(AppError::new(
            "promisedDiffContentMissing",
            "This diff needs file content that is not available locally. No download was started.",
            Some(
                "Use Repository Integrity to review and download missing partial-clone objects, then reopen the diff.",
            ),
        ));
    }
    Ok((output, truncated))
}

pub fn commit_file_diff(
    path: &Path,
    oid: &str,
    file: &str,
    previous_file: Option<&str>,
) -> Result<CommitFileDiff, AppError> {
    commit_file_diff_against_parent(path, oid, file, previous_file, None)
}

pub fn commit_file_diff_against_parent(
    path: &Path,
    oid: &str,
    file: &str,
    previous_file: Option<&str>,
    parent_oid: Option<&str>,
) -> Result<CommitFileDiff, AppError> {
    validate_commit_oid(oid)?;
    if file.is_empty() {
        return Err(AppError::new(
            "invalidPath",
            "Choose a file to inspect.",
            None,
        ));
    }
    let mut args = vec!["--literal-pathspecs"];
    if let Some(parent) = parent_oid {
        validate_inspected_merge_parent(path, oid, parent)?;
        args.push("diff");
    } else {
        args.extend(["show", "--format=", COMMIT_INSPECTOR_MERGE_DIFF]);
    }
    args.extend([
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "--find-renames",
        "--unified=3",
    ]);
    args.extend(parent_oid);
    args.extend([oid, "--", file]);
    if let Some(previous_file) = previous_file.filter(|previous| *previous != file) {
        args.push(previous_file);
    }
    let (output, truncated) = read_offline_file_diff(path, &args)?;
    if !truncated {
        ensure_success("read that file's changes", &output)?;
    }
    let bytes = &output.stdout[..output.stdout.len().min(MAX_FILE_DIFF_BYTES)];
    Ok(CommitFileDiff {
        oid: oid.to_owned(),
        path: file.to_owned(),
        patch: String::from_utf8_lossy(bytes).into_owned(),
        truncated,
    })
}

pub fn compare_commits(
    path: &Path,
    base_oid: &str,
    target_oid: &str,
) -> Result<CommitComparison, AppError> {
    validate_commit_oid(base_oid)?;
    validate_commit_oid(target_oid)?;
    if base_oid == target_oid {
        return Err(AppError::new(
            "identicalCommits",
            "Choose two different commits to compare.",
            None,
        ));
    }
    let (files, line_totals_partial) = read_offline_comparison_files(
        path,
        &[base_oid, target_oid],
        "compare those commits",
        "read the file statistics for that comparison",
    )?;
    Ok(CommitComparison {
        base_oid: base_oid.to_owned(),
        target_oid: target_oid.to_owned(),
        working_tree: false,
        files,
        line_totals_partial,
    })
}

fn read_offline_comparison_files(
    path: &Path,
    revisions: &[&str],
    inventory_action: &str,
    stats_action: &str,
) -> Result<(Vec<CommitFile>, bool), AppError> {
    let read = |format, rename| {
        let mut args = vec!["diff", format, "-z", rename];
        args.extend_from_slice(revisions);
        args.push("--");
        without_lazy_fetch(|| run_git(path, &args))
    };
    let mut output = read("--name-status", "--find-renames")?;
    if missing_promised_diff_object(&output) {
        output = read("--name-status", "--no-renames")?;
    }
    ensure_success(inventory_action, &output)?;
    let stats_output = read("--numstat", "--find-renames")?;
    let partial = missing_promised_diff_object(&stats_output);
    let stats = if partial {
        &[][..]
    } else {
        ensure_success(stats_action, &stats_output)?;
        &stats_output.stdout
    };
    Ok((
        parse_commit_files_with_stats(&output.stdout, stats),
        partial,
    ))
}

pub fn compare_commit_with_working_tree(
    path: &Path,
    base_oid: &str,
) -> Result<CommitComparison, AppError> {
    validate_commit_oid(base_oid)?;
    let (mut files, tracked_totals_partial) = read_offline_comparison_files(
        path,
        &[base_oid],
        "compare that commit with the working directory",
        "read the file statistics for that working directory comparison",
    )?;
    let known: HashSet<_> = files.iter().map(|file| file.path.as_str()).collect();
    let entries: Vec<_> = without_lazy_fetch(|| read_status(path))?
        .entries
        .into_iter()
        .filter(|entry| entry.index_status == "?" && !known.contains(entry.path.as_str()))
        .collect();
    let paths: Vec<_> = entries.iter().map(|entry| entry.path.as_str()).collect();
    let counts = without_lazy_fetch(|| file_statistics::untracked_additions(path, &paths))?;
    for (entry, additions) in entries.into_iter().zip(counts.counts) {
        files.push(CommitFile {
            status: "A".to_owned(),
            path: entry.path,
            previous_path: None,
            additions,
            deletions: additions.map(|_| 0),
        });
    }
    files.sort_by(|left, right| left.path.cmp(&right.path));
    Ok(CommitComparison {
        base_oid: base_oid.to_owned(),
        target_oid: base_oid.to_owned(),
        working_tree: true,
        files,
        line_totals_partial: tracked_totals_partial || counts.partial,
    })
}

pub fn compare_commit_file_with_working_tree(
    path: &Path,
    base_oid: &str,
    file: &str,
    previous_file: Option<&str>,
) -> Result<CommitFileDiff, AppError> {
    validate_commit_oid(base_oid)?;
    validate_relative_path(
        file,
        "invalidPath",
        "Choose a repository-relative file to compare.",
    )?;
    let untracked = without_lazy_fetch(|| read_status(path))?
        .entries
        .into_iter()
        .any(|entry| entry.path == file && entry.index_status == "?");
    let (output, truncated) = if untracked {
        run_git_with_stdout_limit(
            path,
            &[
                "diff",
                "--no-index",
                "--no-ext-diff",
                "--no-textconv",
                "--no-color",
                "--unified=3",
                "--",
                "/dev/null",
                file,
            ],
            MAX_FILE_DIFF_BYTES,
        )?
    } else {
        let mut args = vec![
            "--literal-pathspecs",
            "diff",
            "--no-ext-diff",
            "--no-textconv",
            "--no-color",
            "--find-renames",
            "--unified=3",
            base_oid,
            "--",
            file,
        ];
        if let Some(previous_file) = previous_file.filter(|previous| *previous != file) {
            args.push(previous_file);
        }
        read_offline_file_diff(path, &args)?
    };
    if !truncated {
        if untracked {
            if !output.status.success() && output.status.code() != Some(1) {
                ensure_success("compare that untracked file", &output)?;
            }
        } else {
            ensure_success("compare that working directory file", &output)?;
        }
    }
    let bytes = &output.stdout[..output.stdout.len().min(MAX_FILE_DIFF_BYTES)];
    Ok(CommitFileDiff {
        oid: base_oid.to_owned(),
        path: file.to_owned(),
        patch: String::from_utf8_lossy(bytes).into_owned(),
        truncated,
    })
}

pub fn compare_commit_file(
    path: &Path,
    base_oid: &str,
    target_oid: &str,
    file: &str,
    previous_file: Option<&str>,
) -> Result<CommitFileDiff, AppError> {
    validate_commit_oid(base_oid)?;
    validate_commit_oid(target_oid)?;
    if file.is_empty() {
        return Err(AppError::new(
            "invalidPath",
            "Choose a file to inspect.",
            None,
        ));
    }
    let mut args = vec![
        "--literal-pathspecs",
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "--find-renames",
        "--unified=3",
        base_oid,
        target_oid,
        "--",
        file,
    ];
    if let Some(previous_file) = previous_file.filter(|previous| *previous != file) {
        args.push(previous_file);
    }
    let (output, truncated) = read_offline_file_diff(path, &args)?;
    if !truncated {
        ensure_success("compare that file", &output)?;
    }
    let bytes = &output.stdout[..output.stdout.len().min(MAX_FILE_DIFF_BYTES)];
    Ok(CommitFileDiff {
        oid: target_oid.to_owned(),
        path: file.to_owned(),
        patch: String::from_utf8_lossy(bytes).into_owned(),
        truncated,
    })
}

pub fn working_tree_file_diff(
    path: &Path,
    file: &str,
    staged: bool,
) -> Result<WorkingTreeFileDiff, AppError> {
    let (entry, output) = read_working_tree_patch(path, file, staged)?;
    if entry.index_status != "?" || staged {
        ensure_success("read that file's changes", &output)?;
    }
    let truncated = output.stdout.len() > MAX_FILE_DIFF_BYTES;
    let bytes = &output.stdout[..output.stdout.len().min(MAX_FILE_DIFF_BYTES)];
    Ok(WorkingTreeFileDiff {
        path: file.to_owned(),
        previous_path: None,
        staged,
        patch: String::from_utf8_lossy(bytes).into_owned(),
        truncated,
    })
}

pub fn file_history(
    path: &Path,
    revision: &str,
    file: &str,
) -> Result<Vec<FileHistoryEntry>, AppError> {
    validate_commit_oid(revision)?;
    if file.is_empty() {
        return Err(AppError::new(
            "invalidPath",
            "Choose a file to inspect.",
            None,
        ));
    }
    let output = history_search::bounded_git_with_limit(
        path,
        &[
            "--literal-pathspecs",
            "log",
            "--follow",
            "-200",
            "--encoding=UTF-8",
            "--no-notes",
            "--no-show-signature",
            "--no-color",
            "--no-decorate",
            "--no-patch",
            "--format=tformat:%H%x00%an%x00%ae%x00%aI%x00%s%x00",
            revision,
            "--",
            file,
        ]
        .map(str::to_owned),
        &CancellationToken::default(),
        MAX_FILE_HISTORY_BYTES,
    )?;
    ensure_success("read that file's history", &output)?;
    parse_file_history_records(&output.stdout)
}

fn parse_file_history_records(mut bytes: &[u8]) -> Result<Vec<FileHistoryEntry>, AppError> {
    let invalid = || {
        AppError::new(
            "invalidFileHistoryOutput",
            "Git returned incomplete or invalid file-history records.",
            Some(
                "File history was not replaced with partial results. Check repository integrity and retry the read.",
            ),
        )
    };
    let mut history = Vec::new();
    let mut seen = HashSet::new();
    while !bytes.is_empty() {
        let fields = decode_nul_record::<5>(&mut bytes)
            .ok_or_else(invalid)?
            .map(String::from_utf8_lossy);
        if validate_commit_oid(&fields[0]).is_err() || !seen.insert(fields[0].to_string()) {
            return Err(invalid());
        }
        history.push(FileHistoryEntry {
            oid: fields[0].to_string(),
            author_name: fields[1].to_string(),
            author_email: fields[2].to_string(),
            authored_at: fields[3].to_string(),
            subject: fields[4].to_string(),
        });
    }
    Ok(history)
}

pub fn file_blame(path: &Path, revision: &str, file: &str) -> Result<Vec<FileBlameLine>, AppError> {
    validate_commit_oid(revision)?;
    if file.is_empty() {
        return Err(AppError::new(
            "invalidPath",
            "Choose a file to inspect.",
            None,
        ));
    }
    let output = read_blame_output(path, revision, file, None, 16 * 1024 * 1024)?;
    parse_blame_porcelain(&String::from_utf8_lossy(&output.stdout))
}

fn read_blame_output(
    path: &Path,
    revision: &str,
    file: &str,
    range: Option<&str>,
    limit: usize,
) -> Result<Output, AppError> {
    let mut args = vec![
        "--literal-pathspecs",
        "-c",
        "core.quotePath=true",
        "-c",
        "blame.blankBoundary=false",
        "-c",
        "blame.coloring=none",
        "blame",
        "--line-porcelain",
        "--encoding=UTF-8",
        "--no-textconv",
        "--root",
    ];
    if let Some(range) = range {
        args.extend(["-L", range]);
    }
    args.extend([revision, "--", file]);
    history_search::bounded_git_with_limit(
        path,
        &args.into_iter().map(str::to_owned).collect::<Vec<_>>(),
        &CancellationToken::default(),
        limit,
    )
}

pub fn file_blame_page(
    path: &Path,
    revision: &str,
    file: &str,
    first_line: usize,
) -> Result<FileBlamePage, AppError> {
    validate_commit_oid(revision)?;
    // This is a single literal argv path, not line-framed input. Whitespace and
    // control characters other than NUL are valid Git filename bytes.
    if file.is_empty()
        || file.contains('\0')
        || !Path::new(file)
            .components()
            .all(|component| matches!(component, Component::Normal(_)))
    {
        return Err(AppError::new(
            "invalidPath",
            "Choose a repository-relative file.",
            None,
        ));
    }
    if first_line == 0 || first_line > u32::MAX as usize - 100 {
        return Err(AppError::new(
            "invalidBlameRange",
            "Choose a positive whole line number within the file.",
            None,
        ));
    }
    let range = format!("{first_line},+101");
    let output = match read_blame_output(path, revision, file, Some(&range), 2 * 1024 * 1024) {
        Ok(output) => output,
        Err(error) => {
            // Git refuses -L on an empty blob. Verify the object, not a localized
            // stderr substring, before treating that failure as an empty file.
            if first_line == 1
                && error.kind != "historyTimeout"
                && error.kind != "historyOutputLimit"
            {
                let object = format!("{revision}:{file}");
                let query = |flag: &str| {
                    history_search::bounded_git_with_limit(
                        path,
                        &["cat-file".into(), flag.into(), object.clone()],
                        &CancellationToken::default(),
                        1024,
                    )
                };
                if query("-t").is_ok_and(|result| result.stdout == b"blob\n")
                    && query("-s").is_ok_and(|result| result.stdout == b"0\n")
                {
                    return Ok(FileBlamePage {
                        lines: Vec::new(),
                        next_line: None,
                    });
                }
            }
            return Err(error);
        }
    };
    let mut lines =
        parse_blame_porcelain_from(&String::from_utf8_lossy(&output.stdout), first_line)?;
    if lines.len() > 101 {
        return Err(AppError::new(
            "invalidBlameOutput",
            "Git returned lines outside the requested blame page.",
            None,
        ));
    }
    let next_line = (lines.len() > 100).then_some(first_line + 100);
    lines.truncate(100);
    Ok(FileBlamePage { lines, next_line })
}

pub fn restore_files_from_commit(path: &Path, oid: &str, files: &[String]) -> Result<(), AppError> {
    validate_commit_oid(oid)?;
    if files.is_empty() || files.iter().any(|file| file.is_empty()) {
        return Err(AppError::new(
            "invalidPath",
            "Choose at least one file to restore.",
            None,
        ));
    }
    let mut arguments = vec![
        "--literal-pathspecs".to_owned(),
        "restore".to_owned(),
        "--source".to_owned(),
        oid.to_owned(),
        "--staged".to_owned(),
        "--worktree".to_owned(),
        "--".to_owned(),
    ];
    arguments.extend(files.iter().cloned());
    let borrowed = arguments.iter().map(String::as_str).collect::<Vec<_>>();
    let output = run_git(path, &borrowed)?;
    ensure_success("restore files from that commit", &output)
}

pub fn conflict_details(path: &Path, file: &str) -> Result<ConflictDetails, AppError> {
    let entry = validate_worktree_path(path, file)?;
    if !entry.conflicted {
        return Err(AppError::new(
            "notConflicted",
            "That file is no longer conflicted.",
            Some("Refresh the repository and choose another file."),
        ));
    }
    let (state, editable_path, submodule) = conflict_state(path, file)?;
    let ancestor = read_conflict_stage(path, file, 1)?;
    let current = read_conflict_stage(path, file, 2)?;
    let incoming = read_conflict_stage(path, file, 3)?;
    let output_bytes = if editable_path {
        match fs::File::open(path.join(file)) {
            Ok(input) => {
                let mut bytes = Vec::new();
                input
                    .take((MAX_FILE_DIFF_BYTES + 1) as u64)
                    .read_to_end(&mut bytes)
                    .map_err(discard::io_error)?;
                Some(bytes)
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
            Err(error) => return Err(discard::io_error(error)),
        }
    } else {
        None
    };
    let truncated = [&ancestor, &current, &incoming, &output_bytes]
        .into_iter()
        .flatten()
        .any(|bytes| bytes.len() > MAX_FILE_DIFF_BYTES);
    let binary = [&ancestor, &current, &incoming, &output_bytes]
        .into_iter()
        .flatten()
        .any(|bytes| bytes.contains(&0) || std::str::from_utf8(bytes).is_err());
    let current_exists = current.is_some();
    let incoming_exists = incoming.is_some();
    if conflict_state(path, file)?.0 != state {
        return Err(AppError::new(
            "staleConflictPreview",
            "The conflict changed while its preview was loading.",
            Some("Reload the conflict to inspect one consistent state."),
        ));
    }
    let text = |value: Option<Vec<u8>>| {
        (!binary)
            .then(|| {
                value.map(|bytes| {
                    String::from_utf8_lossy(&bytes[..bytes.len().min(MAX_FILE_DIFF_BYTES)])
                        .into_owned()
                })
            })
            .flatten()
    };
    Ok(ConflictDetails {
        path: file.to_owned(),
        ancestor: text(ancestor),
        current: text(current),
        incoming: text(incoming),
        output: text(output_bytes),
        binary,
        truncated,
        state,
        editable: editable_path && !binary && !truncated,
        current_exists,
        incoming_exists,
        submodule,
    })
}

fn conflict_state(path: &Path, file: &str) -> Result<(String, bool, bool), AppError> {
    let mut ancestor = path.to_path_buf();
    let components = Path::new(file).components().collect::<Vec<_>>();
    for component in components.iter().take(components.len().saturating_sub(1)) {
        ancestor.push(component);
        let metadata = fs::symlink_metadata(&ancestor).map_err(discard::io_error)?;
        if !metadata.is_dir() || metadata.is_symlink() {
            return Err(AppError::new(
                "conflictPathObstruction",
                "A conflict path has a non-directory or symbolic-link ancestor.",
                Some("Restore the tracked directory layout before resolving this conflict."),
            ));
        }
    }
    let stages = run_git(
        path,
        &[
            "--literal-pathspecs",
            "ls-files",
            "--unmerged",
            "-z",
            "--",
            file,
        ],
    )?;
    ensure_success("read conflict index entries", &stages)?;
    let head = run_git(path, &["rev-parse", "--verify", "HEAD"])?;
    ensure_success("read conflict history base", &head)?;
    let branch = run_git(path, &["symbolic-ref", "--quiet", "HEAD"])?;
    if !branch.status.success() && branch.status.code() != Some(1) {
        return Err(AppError::git_failure("read conflict branch", &branch));
    }
    let special = stages
        .stdout
        .split(|byte| *byte == 0)
        .any(|record| record.starts_with(b"120000 ") || record.starts_with(b"160000 "));
    let submodule = stages
        .stdout
        .split(|byte| *byte == 0)
        .any(|record| record.starts_with(b"160000 "));
    let (worktree, regular) = match fs::symlink_metadata(path.join(file)) {
        Ok(metadata) if metadata.is_file() => {
            let hash = run_git(path, &["hash-object", "--no-filters", "--", file])?;
            ensure_success("lease conflict working contents", &hash)?;
            let readonly = metadata.permissions().readonly();
            #[cfg(unix)]
            let mode = {
                use std::os::unix::fs::PermissionsExt;
                metadata.permissions().mode()
            };
            #[cfg(not(unix))]
            let mode = 0;
            (
                format!(
                    "file:{mode}:{readonly}:{}",
                    String::from_utf8_lossy(&hash.stdout)
                ),
                true,
            )
        }
        Ok(metadata) if metadata.is_symlink() => {
            let target = fs::read_link(path.join(file)).map_err(discard::io_error)?;
            (format!("symlink:{target:?}"), false)
        }
        Ok(_) => ("directory".into(), false),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => ("absent".into(), true),
        Err(error) => return Err(discard::io_error(error)),
    };
    Ok((
        format!(
            "{}\n{}\n{}\n{worktree}",
            String::from_utf8_lossy(&head.stdout),
            String::from_utf8_lossy(&branch.stdout),
            String::from_utf8_lossy(&stages.stdout)
        ),
        regular && !special,
        submodule,
    ))
}

pub fn resolve_conflict(
    path: &Path,
    file: &str,
    resolution: &str,
    output: Option<&str>,
) -> Result<(), AppError> {
    resolve_conflict_with_preview(path, file, resolution, output, None)
}

pub fn resolve_conflict_with_preview(
    path: &Path,
    file: &str,
    resolution: &str,
    output: Option<&str>,
    expected_state: Option<&str>,
) -> Result<(), AppError> {
    let entry = validate_worktree_path(path, file)?;
    if !entry.conflicted {
        return Err(AppError::new(
            "notConflicted",
            "That file is no longer conflicted.",
            Some("Refresh the repository and choose another file."),
        ));
    }
    let details = conflict_details(path, file)?;
    if expected_state.is_some_and(|state| state != details.state)
        || (resolution == "draft" && expected_state.is_none())
    {
        return Err(AppError::new(
            "staleConflictPreview",
            "The conflict index, branch or working file changed. Nothing was resolved.",
            Some("Reload the conflict and review the latest contents before resolving it."),
        ));
    }
    let stages = run_git(
        path,
        &[
            "--literal-pathspecs",
            "ls-files",
            "--unmerged",
            "-z",
            "--",
            file,
        ],
    )?;
    ensure_success("inspect conflict file types", &stages)?;
    if details.submodule && matches!(resolution, "current" | "incoming") {
        let stage = if resolution == "current" { 2 } else { 3 };
        match conflict_stage_index_entry(&stages.stdout, stage)? {
            Some((mode, oid)) if mode == "160000" => run_mutation(
                path,
                &["update-index", "--add", "--cacheinfo", "160000", &oid, file],
                "stage that submodule commit",
            ),
            None => run_mutation(
                path,
                &["update-index", "--force-remove", "--", file],
                "accept that submodule deletion",
            ),
            Some(_) => Err(AppError::new(
                "mixedSubmoduleConflict",
                "The selected conflict side is not a submodule commit.",
                Some(
                    "Resolve this file-to-submodule type change with Git, then refresh the repository.",
                ),
            )),
        }?;
        return Ok(());
    }
    match resolution {
        "current" | "incoming" => {
            let (stage, option) = if resolution == "current" {
                (2, "--ours")
            } else {
                (3, "--theirs")
            };
            if read_conflict_stage(path, file, stage)?.is_some() {
                run_mutation(
                    path,
                    &["--literal-pathspecs", "checkout", option, "--", file],
                    "choose that conflict side",
                )?;
                run_mutation(
                    path,
                    &["--literal-pathspecs", "add", "--", file],
                    "mark that conflict resolved",
                ).map_err(|error| AppError::new(
                    "conflictSavedButNotStaged", error.message,
                    Some("The chosen side replaced the working file, but staging failed. Review it before marking it resolved."),
                ))
            } else {
                run_mutation(
                    path,
                    &["--literal-pathspecs", "rm", "-f", "--", file],
                    "accept that file deletion",
                )
            }
        }
        "output" | "draft" => {
            if !details.editable {
                return Err(AppError::new(
                    "conflictNotEditable",
                    "This conflict cannot be saved through the text editor.",
                    Some(
                        "Choose a complete side for binary, symlink or oversized files, or resolve it with Git.",
                    ),
                ));
            }
            let contents = output.ok_or_else(|| {
                AppError::new(
                    "missingConflictOutput",
                    "The resolved output is missing.",
                    None,
                )
            })?;
            if contents.len() > MAX_FILE_DIFF_BYTES {
                return Err(AppError::new(
                    "conflictOutputTooLarge",
                    "The resolved output is larger than 256 KB.",
                    Some("Use an external merge tool for this file."),
                ));
            }
            if contents.contains('\0') {
                return Err(AppError::new(
                    "binaryConflictOutput",
                    "Text conflict output cannot contain NUL bytes.",
                    Some("Use a complete side or a binary-aware local tool."),
                ));
            }
            if resolution == "output"
                && contents.split('\n').any(|line| {
                    let line = line.strip_suffix('\r').unwrap_or(line);
                    let width = line.len() - line.trim_start_matches('<').len();
                    width >= 7 && matches!(line.as_bytes().get(width), None | Some(b' ' | b'\t'))
                })
            {
                return Err(AppError::new(
                    "unresolvedConflictMarkers",
                    "The edited output still contains a conflict marker.",
                    Some("Remove the markers before staging the output, or save it as a draft."),
                ));
            }
            if conflict_state(path, file)?.0 != details.state {
                return Err(AppError::new(
                    "staleConflictPreview",
                    "The conflict changed before saving. Nothing was resolved.",
                    Some("Reload the conflict and review its latest contents."),
                ));
            }
            let destination = path.join(file);
            let temporary = destination.with_file_name(format!(
                ".git-khronos-resolution-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map_err(|error| AppError::new("conflictWriteFailed", error.to_string(), None))?
                    .as_nanos()
            ));
            let mut options = fs::OpenOptions::new();
            options.create_new(true).write(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            let mut created = false;
            let save = (|| {
                let mut target = options.open(&temporary).map_err(discard::io_error)?;
                created = true;
                match fs::metadata(&destination) {
                    Ok(metadata) => target
                        .set_permissions(metadata.permissions())
                        .map_err(discard::io_error)?,
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                        #[cfg(unix)]
                        {
                            use std::os::unix::fs::PermissionsExt;
                            let executable = stages
                                .stdout
                                .split(|byte| *byte == 0)
                                .any(|record| record.starts_with(b"100755 "));
                            target
                                .set_permissions(fs::Permissions::from_mode(if executable {
                                    0o755
                                } else {
                                    0o644
                                }))
                                .map_err(discard::io_error)?;
                        }
                    }
                    Err(error) => return Err(discard::io_error(error)),
                }
                target
                    .write_all(contents.as_bytes())
                    .and_then(|_| target.sync_all())
                    .map_err(discard::io_error)?;
                drop(target);
                if conflict_state(path, file)?.0 != details.state {
                    return Err(AppError::new(
                        "staleConflictPreview",
                        "The conflict changed while saving. Nothing was resolved.",
                        Some("Reload the conflict and review its latest contents."),
                    ));
                }
                fs::rename(&temporary, &destination).map_err(discard::io_error)
            })();
            if let Err(error) = save {
                if created {
                    match fs::remove_file(&temporary) {
                        Ok(()) => {}
                        Err(cleanup) if cleanup.kind() == std::io::ErrorKind::NotFound => {}
                        Err(cleanup) => {
                            return Err(AppError::new(
                                "conflictWriteFailed",
                                format!(
                                    "{} Temporary output remains at {}: {cleanup}",
                                    error.message,
                                    temporary.display()
                                ),
                                Some(
                                    "The original conflict was not replaced. Inspect and remove the temporary file.",
                                ),
                            ));
                        }
                    }
                }
                return Err(error);
            }
            if resolution == "draft" {
                return Ok(());
            }
            run_mutation(path, &["--literal-pathspecs", "add", "--", file], "mark that conflict resolved")
                .map_err(|error| AppError::new("conflictSavedButNotStaged", error.message,
                    Some("The edited working file was saved, but staging failed. Review it and retry marking it resolved.")))
        }
        _ => Err(AppError::new(
            "invalidConflictResolution",
            "Choose Current, Incoming, or edited Output.",
            None,
        )),
    }
}

pub fn apply_working_tree_hunk(
    path: &Path,
    file: &str,
    staged: bool,
    hunk_index: usize,
    action: &str,
) -> Result<(), AppError> {
    apply_working_tree_hunk_with_preview(path, file, staged, hunk_index, action, None)
}

pub fn apply_working_tree_hunk_with_preview(
    path: &Path,
    file: &str,
    staged: bool,
    hunk_index: usize,
    action: &str,
    expected_patch: Option<&str>,
) -> Result<(), AppError> {
    let full_patch = read_selection_patch(path, file, staged, action, expected_patch)?;
    let patch = select_patch_hunk(&full_patch, hunk_index)?;
    let (args, operation): (&[&str], &str) = match (staged, action) {
        (false, "stage") => (
            &["apply", "--cached", "--recount", "--whitespace=nowarn", "-"],
            "stage that hunk",
        ),
        (true, "unstage") => (
            &[
                "apply",
                "--cached",
                "--reverse",
                "--recount",
                "--whitespace=nowarn",
                "-",
            ],
            "unstage that hunk",
        ),
        (false, "discard") => (
            &[
                "apply",
                "--reverse",
                "--recount",
                "--whitespace=nowarn",
                "-",
            ],
            "discard that hunk",
        ),
        _ => {
            return Err(AppError::new(
                "invalidHunkAction",
                "That hunk action is not available for this diff.",
                Some("Refresh the repository and try again."),
            ));
        }
    };
    run_git_with_input(path, args, patch.as_bytes(), operation)
}

pub fn apply_working_tree_lines(
    path: &Path,
    file: &str,
    staged: bool,
    hunk_index: usize,
    line_indices: &[usize],
    action: &str,
) -> Result<(), AppError> {
    apply_working_tree_lines_with_preview(
        path,
        file,
        staged,
        hunk_index,
        line_indices,
        action,
        None,
    )
}

pub fn apply_working_tree_lines_with_preview(
    path: &Path,
    file: &str,
    staged: bool,
    hunk_index: usize,
    line_indices: &[usize],
    action: &str,
    expected_patch: Option<&str>,
) -> Result<(), AppError> {
    if line_indices.is_empty() || line_indices.len() > 10_000 {
        return Err(AppError::new(
            "invalidLineSelection",
            "Select at least one changed line.",
            None,
        ));
    }
    let full_patch = read_selection_patch(path, file, staged, action, expected_patch)?;
    let patch = select_patch_lines_with_context(
        &full_patch,
        hunk_index,
        line_indices,
        staged || action == "discard",
    )?;
    let (args, operation): (&[&str], &str) = match (staged, action) {
        (false, "stage") => (
            &["apply", "--cached", "--recount", "--whitespace=nowarn", "-"],
            "stage those lines",
        ),
        (true, "unstage") => (
            &[
                "apply",
                "--cached",
                "--reverse",
                "--recount",
                "--whitespace=nowarn",
                "-",
            ],
            "unstage those lines",
        ),
        (false, "discard") => (
            &[
                "apply",
                "--reverse",
                "--recount",
                "--whitespace=nowarn",
                "-",
            ],
            "discard those lines",
        ),
        _ => {
            return Err(AppError::new(
                "invalidLineAction",
                "That line action is not available for this diff.",
                Some("Refresh the repository and try again."),
            ));
        }
    };
    run_git_with_input(path, args, patch.as_bytes(), operation)
}

fn read_selection_patch(
    path: &Path,
    file: &str,
    staged: bool,
    action: &str,
    expected_patch: Option<&str>,
) -> Result<String, AppError> {
    let (entry, output) = read_working_tree_patch(path, file, staged)?;
    if entry.index_status == "?" {
        if staged || action != "stage" {
            return Err(AppError::new(
                "invalidUntrackedSelection",
                "New-file selections can be staged, but not unstaged or partially discarded.",
                Some("Use the file discard action to capture and remove an untracked file."),
            ));
        }
    } else {
        ensure_success("read that file's changes", &output)?;
    }
    if output.stdout.len() > MAX_FILE_DIFF_BYTES {
        return Err(AppError::new(
            "diffSelectionTooLarge",
            "This diff is too large for a complete selectable preview.",
            Some("Stage or unstage the whole file, or use a local Git tool to review its changes."),
        ));
    }
    let patch = String::from_utf8(output.stdout).map_err(|_| {
        AppError::new(
            "unsupportedDiffEncoding",
            "Individual changes require a UTF-8 text diff.",
            Some("Stage or unstage the whole file to preserve its original bytes."),
        )
    })?;
    if expected_patch.is_some_and(|expected| expected != patch) {
        return Err(AppError::new(
            "staleDiffSelection",
            "The file or index changed after this diff was opened. Nothing was staged or unstaged.",
            Some("Reload the diff and select changes from its current contents."),
        ));
    }
    Ok(patch)
}

fn read_working_tree_patch(
    path: &Path,
    file: &str,
    staged: bool,
) -> Result<(WorkingTreeEntry, Output), AppError> {
    let entry = validate_worktree_path(path, file)?;
    let status = if staged {
        &entry.index_status
    } else {
        &entry.worktree_status
    };
    if status == "R" {
        return Err(AppError::new(
            "wholeRenameRequired",
            "This change is a rename, not a change to one path.",
            Some("Open the rename from Changes and stage or unstage both paths together."),
        ));
    }
    let mut output = if staged {
        run_git(
            path,
            &[
                "-c",
                "diff.noprefix=false",
                "-c",
                "diff.mnemonicPrefix=false",
                "--literal-pathspecs",
                "diff",
                "--cached",
                "--no-ext-diff",
                "--no-textconv",
                "--no-color",
                "--src-prefix=a/",
                "--dst-prefix=b/",
                "--unified=3",
                "--",
                file,
            ],
        )?
    } else if entry.index_status == "?" {
        run_git_allow_diff_exit(
            path,
            &[
                "-c",
                "diff.noprefix=false",
                "-c",
                "diff.mnemonicPrefix=false",
                "--literal-pathspecs",
                "diff",
                "--no-index",
                "--no-ext-diff",
                "--no-textconv",
                "--no-color",
                "--src-prefix=a/",
                "--dst-prefix=b/",
                "--unified=3",
                "--",
                "/dev/null",
                file,
            ],
        )?
    } else {
        run_git(
            path,
            &[
                "-c",
                "diff.noprefix=false",
                "-c",
                "diff.mnemonicPrefix=false",
                "--literal-pathspecs",
                "diff",
                "--no-ext-diff",
                "--no-textconv",
                "--no-color",
                "--src-prefix=a/",
                "--dst-prefix=b/",
                "--unified=3",
                "--",
                file,
            ],
        )?
    };
    if entry.index_status == "?" && !staged {
        let executable_mode = b"\nnew file mode 100755\n";
        if let Some(offset) = output
            .stdout
            .windows(executable_mode.len())
            .position(|bytes| bytes == executable_mode)
        {
            // No-index diff reports filesystem mode even when Git ignores executable bits.
            let mode = run_git(path, &["config", "--bool", "--get", "core.filemode"])?;
            if mode.status.success() && mode.stdout == b"false\n" {
                output.stdout.splice(
                    offset..offset + executable_mode.len(),
                    b"\nnew file mode 100644\n".iter().copied(),
                );
            } else if !mode.status.success() && mode.status.code() != Some(1) {
                return Err(AppError::git_failure(
                    "read Git executable-mode policy",
                    &mode,
                ));
            }
        }
    }
    Ok((entry, output))
}

fn select_patch_hunk(patch: &str, hunk_index: usize) -> Result<String, AppError> {
    let lines = patch.split_inclusive('\n').collect::<Vec<_>>();
    let first_hunk = lines
        .iter()
        .position(|line| line.starts_with("@@ "))
        .ok_or_else(|| {
            AppError::new(
                "missingDiffHunk",
                "That change has no selectable text hunk.",
                None,
            )
        })?;
    let starts = lines
        .iter()
        .enumerate()
        .filter_map(|(index, line)| line.starts_with("@@ ").then_some(index))
        .collect::<Vec<_>>();
    let start = *starts.get(hunk_index).ok_or_else(|| {
        AppError::new(
            "staleDiffHunk",
            "That diff hunk no longer exists.",
            Some("The file changed. Review its latest diff and try again."),
        )
    })?;
    let end = starts.get(hunk_index + 1).copied().unwrap_or(lines.len());
    Ok(lines[..first_hunk]
        .iter()
        .chain(lines[start..end].iter())
        .copied()
        .collect())
}

fn select_patch_lines_with_context(
    patch: &str,
    hunk_index: usize,
    line_indices: &[usize],
    reverse_context: bool,
) -> Result<String, AppError> {
    let selected = line_indices
        .iter()
        .copied()
        .collect::<std::collections::HashSet<_>>();
    if selected.len() != line_indices.len() {
        return Err(AppError::new(
            "invalidLineSelection",
            "The selected lines contain duplicates.",
            None,
        ));
    }
    let hunk = select_patch_hunk(patch, hunk_index)?;
    let lines = hunk.split_inclusive('\n').collect::<Vec<_>>();
    let hunk_start = lines
        .iter()
        .position(|line| line.starts_with("@@ "))
        .ok_or_else(|| AppError::new("missingDiffHunk", "That change has no text hunk.", None))?;
    let mut output = lines[..=hunk_start].concat();
    // A no-final-newline notice belongs to the preceding patch row. It
    // neither ends a replacement run nor has its own selection index.
    let mut source = lines[hunk_start + 1..].iter().copied().peekable();
    let mut body = Vec::new();
    while let Some(line) = source.next() {
        if line.starts_with("\\ ") {
            return Err(AppError::new(
                "invalidDiffLine",
                "The selected diff contains an unattached end-of-file notice.",
                Some("Reload the diff and review the change again."),
            ));
        }
        let notice = if source.peek().is_some_and(|line| line.starts_with("\\ ")) {
            source.next()
        } else {
            None
        };
        body.push((line, notice));
    }
    let mut old_end = false;
    let mut new_end = false;
    let mut emit =
        |(text, notice): (&str, Option<&str>), as_context: bool| -> Result<(), AppError> {
            let prefix = if as_context { b' ' } else { text.as_bytes()[0] };
            let old = prefix != b'+';
            let new = prefix != b'-';
            if (old && old_end) || (new && new_end) {
                return Err(AppError::new(
                    "partialFinalNewline",
                    "That selection would join lines at the end of the file.",
                    Some("Select the neighbouring final lines together, or use the whole hunk."),
                ));
            }
            if as_context {
                output.push(' ');
                output.push_str(&text[1..]);
            } else {
                output.push_str(text);
            }
            if let Some(notice) = notice {
                output.push_str(notice);
                old_end |= old;
                new_end |= new;
            }
            Ok(())
        };
    let mut index = 0;
    let mut change_index = 0;
    let mut seen = 0;
    while index < body.len() {
        if body[index].0.starts_with('-') {
            let mut deletions = Vec::new();
            while body
                .get(index)
                .is_some_and(|(line, _)| line.starts_with('-'))
            {
                deletions.push((body[index], change_index));
                change_index += 1;
                index += 1;
            }
            let mut additions = Vec::new();
            while body
                .get(index)
                .is_some_and(|(line, _)| line.starts_with('+'))
            {
                additions.push((body[index], change_index));
                change_index += 1;
                index += 1;
            }
            let pairs = deletions.len().min(additions.len());
            for pair in 0..pairs {
                let chosen =
                    selected.contains(&deletions[pair].1) || selected.contains(&additions[pair].1);
                if chosen {
                    emit(deletions[pair].0, false)?;
                    emit(additions[pair].0, false)?;
                    seen += usize::from(selected.contains(&deletions[pair].1));
                    seen += usize::from(selected.contains(&additions[pair].1));
                } else {
                    emit(
                        if reverse_context {
                            additions[pair].0
                        } else {
                            deletions[pair].0
                        },
                        true,
                    )?;
                }
            }
            for (line, line_index) in &deletions[pairs..] {
                if selected.contains(line_index) {
                    emit(*line, false)?;
                    seen += 1;
                } else if !reverse_context {
                    emit(*line, true)?;
                }
            }
            for (line, line_index) in &additions[pairs..] {
                if selected.contains(line_index) {
                    emit(*line, false)?;
                    seen += 1;
                } else if reverse_context {
                    emit(*line, true)?;
                }
            }
            continue;
        }
        if body[index].0.starts_with('+') {
            if selected.contains(&change_index) {
                emit(body[index], false)?;
                seen += 1;
            } else if reverse_context {
                emit(body[index], true)?;
            }
            change_index += 1;
        } else {
            emit(body[index], false)?;
        }
        index += 1;
    }
    if seen != selected.len() {
        return Err(AppError::new(
            "staleDiffLine",
            "One or more selected lines no longer exist.",
            Some("The file changed. Review its latest diff and try again."),
        ));
    }
    if seen < change_index
        && lines[..hunk_start]
            .iter()
            .any(|line| line.starts_with("new file mode 120000"))
    {
        return Err(AppError::new(
            "partialSymlinkUnsupported",
            "A symbolic link must be staged or unstaged as a complete target.",
            Some("Use the whole-file action to preserve the link target."),
        ));
    }
    if reverse_context
        && seen < change_index
        && lines[..hunk_start]
            .iter()
            .any(|line| line.starts_with("new file mode "))
    {
        // Keeping some new-file lines turns deletion into an ordinary content edit.
        let new_path = lines[..hunk_start]
            .iter()
            .find_map(|line| line.strip_prefix("+++ "))
            .ok_or_else(|| {
                AppError::new(
                    "invalidDiffHeader",
                    "The new-file diff has no destination path.",
                    None,
                )
            })?;
        let old_path = new_path.replacen("b/", "a/", 1);
        output = output
            .split_inclusive('\n')
            .filter_map(|line| {
                if line.starts_with("new file mode ") || line.starts_with("index ") {
                    None
                } else if line == "--- /dev/null\n" {
                    Some(format!("--- {old_path}"))
                } else if line.starts_with("@@ ") {
                    Some("@@ -1 +1 @@\n".into())
                } else {
                    Some(line.to_owned())
                }
            })
            .collect();
    }
    Ok(output)
}

fn validate_commit_oid(oid: &str) -> Result<(), AppError> {
    if matches!(oid.len(), 40 | 64) && oid.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        Ok(())
    } else {
        Err(AppError::new(
            "invalidCommit",
            "That commit identifier is invalid.",
            Some("Refresh the repository and choose the commit again."),
        ))
    }
}

fn validate_commitish(path: &Path, reference: &str) -> Result<(), AppError> {
    if reference.is_empty() || reference.starts_with('-') || reference.contains(['\0', '\n', '\r'])
    {
        return Err(AppError::new(
            "invalidRevision",
            "Choose a valid base branch or commit.",
            None,
        ));
    }
    let revision = format!("{reference}^{{commit}}");
    let output = run_git(
        path,
        &["rev-parse", "--verify", "--end-of-options", &revision],
    )?;
    ensure_success("find that session base", &output)
}

fn validate_worktree_path(path: &Path, file: &str) -> Result<WorkingTreeEntry, AppError> {
    let candidate = Path::new(file);
    let safe = !file.is_empty()
        && !file.contains(['\0', '\n', '\r'])
        && candidate
            .components()
            .all(|component| matches!(component, Component::Normal(_)));
    if !safe {
        return Err(AppError::new(
            "invalidWorkingTreePath",
            "That working tree path is invalid.",
            Some("Refresh the repository and choose the file again."),
        ));
    }
    read_status(path)?
        .entries
        .into_iter()
        .find(|entry| entry.path == file)
        .ok_or_else(|| {
            AppError::new(
                "unknownWorkingTreeFile",
                "That file is no longer changed.",
                Some("Refresh the repository and choose the file again."),
            )
        })
}

fn escape_gitignore_literal(value: &str) -> String {
    value
        .chars()
        .flat_map(|character| {
            if matches!(character, '\\' | '!' | '#' | '[' | ']' | '*' | '?' | ' ') {
                vec!['\\', character]
            } else {
                vec![character]
            }
        })
        .collect()
}

fn parse_commit_files(output: &[u8]) -> Vec<CommitFile> {
    let records = output
        .split(|byte| *byte == 0)
        .filter(|record| !record.is_empty())
        .collect::<Vec<_>>();
    let mut files = Vec::new();
    let mut index = 0;
    while index < records.len() {
        let status = String::from_utf8_lossy(records[index])
            .trim_start_matches('\n')
            .to_owned();
        index += 1;
        if index >= records.len() {
            break;
        }
        if (status.starts_with('R') || status.starts_with('C')) && index + 1 < records.len() {
            let previous_path = String::from_utf8_lossy(records[index]).into_owned();
            let path = String::from_utf8_lossy(records[index + 1]).into_owned();
            files.push(CommitFile {
                status,
                path,
                previous_path: Some(previous_path),
                additions: None,
                deletions: None,
            });
            index += 2;
        } else {
            files.push(CommitFile {
                status,
                path: String::from_utf8_lossy(records[index]).into_owned(),
                previous_path: None,
                additions: None,
                deletions: None,
            });
            index += 1;
        }
    }
    files
}

fn parse_commit_files_with_stats(status_output: &[u8], stats_output: &[u8]) -> Vec<CommitFile> {
    let mut files = parse_commit_files(status_output);
    let stats = parse_numstat(stats_output);
    for file in &mut files {
        if let Some((additions, deletions)) = stats.get(&file.path) {
            file.additions = *additions;
            file.deletions = *deletions;
        }
    }
    files
}

fn parse_numstat(
    output: &[u8],
) -> std::collections::HashMap<String, (Option<usize>, Option<usize>)> {
    numstat_entries(output)
        .map(|(path, additions, deletions)| {
            (
                String::from_utf8_lossy(path).into_owned(),
                (additions, deletions),
            )
        })
        .collect()
}

fn numstat_entries(output: &[u8]) -> impl Iterator<Item = (&[u8], Option<usize>, Option<usize>)> {
    let mut records = output
        .split(|byte| *byte == 0)
        .filter(|record| !record.is_empty());
    std::iter::from_fn(move || {
        loop {
            let record = records.next()?;
            let record = record.strip_prefix(b"\n").unwrap_or(record);
            let mut fields = record.splitn(3, |byte| *byte == b'\t');
            let additions = fields.next().and_then(parse_numstat_count);
            let deletions = fields.next().and_then(parse_numstat_count);
            let Some(inline_path) = fields.next() else {
                continue;
            };
            let path = if inline_path.is_empty() {
                // NUL-delimited rename records carry separate old and new paths.
                records.next()?;
                records.next()?
            } else {
                inline_path
            };
            return Some((path, additions, deletions));
        }
    })
}

fn parse_numstat_count(value: &[u8]) -> Option<usize> {
    (value != b"-")
        .then(|| String::from_utf8_lossy(value).parse().ok())
        .flatten()
}

fn parse_blame_porcelain(output: &str) -> Result<Vec<FileBlameLine>, AppError> {
    parse_blame_porcelain_from(output, 1)
}

fn parse_blame_porcelain_from(
    output: &str,
    first_line: usize,
) -> Result<Vec<FileBlameLine>, AppError> {
    let invalid = || {
        AppError::new(
            "invalidBlameOutput",
            "Git returned incomplete or inconsistent blame information.",
            Some(
                "No partial blame lines were accepted. Retry the read or inspect the file with Git.",
            ),
        )
    };
    if !output.is_empty() && !output.ends_with('\n') {
        return Err(invalid());
    }
    let mut lines = output.split_terminator('\n');
    let mut blamed = Vec::new();
    while let Some(header) = lines.next() {
        let fields = header.split_ascii_whitespace().collect::<Vec<_>>();
        if !(fields.len() == 3 || fields.len() == 4)
            || validate_commit_oid(fields[0]).is_err()
            || fields[0].bytes().all(|byte| byte == b'0')
            || fields[1..]
                .iter()
                .any(|field| field.parse::<usize>().map_or(true, |number| number == 0))
        {
            return Err(invalid());
        }
        let line_number = fields[2].parse::<usize>().map_err(|_| invalid())?;
        if Some(line_number) != first_line.checked_add(blamed.len()) {
            return Err(invalid());
        }
        let oid = fields[0].to_owned();
        let mut author_name = None;
        let mut author_email = None;
        let mut authored_at = None;
        let mut summary = None;
        let mut text = None;
        let mut historical_path = None;
        for metadata in lines.by_ref() {
            if let Some(contents) = metadata.strip_prefix('\t') {
                text = Some(contents.to_owned());
                break;
            }
            if let Some(value) = metadata.strip_prefix("author ") {
                if author_name.replace(value.to_owned()).is_some() {
                    return Err(invalid());
                }
            } else if let Some(value) = metadata.strip_prefix("author-mail ") {
                let email = value
                    .strip_prefix('<')
                    .and_then(|value| value.strip_suffix('>'))
                    .ok_or_else(invalid)?;
                if author_email.replace(email.to_owned()).is_some() {
                    return Err(invalid());
                }
            } else if let Some(value) = metadata.strip_prefix("author-time ") {
                let time = value.parse::<i64>().map_err(|_| invalid())?;
                if !(-8_640_000_000_000..=8_640_000_000_000).contains(&time)
                    || authored_at.replace(time).is_some()
                {
                    return Err(invalid());
                }
            } else if let Some(value) = metadata.strip_prefix("summary ") {
                if summary.replace(value.to_owned()).is_some() {
                    return Err(invalid());
                }
            } else if let Some(value) = metadata.strip_prefix("filename ") {
                let decoded = history_search::decode_git_path(value)?;
                if decoded.is_empty() || historical_path.replace(decoded).is_some() {
                    return Err(invalid());
                }
            } else if metadata
                .split_ascii_whitespace()
                .next()
                .is_some_and(|field| validate_commit_oid(field).is_ok())
            {
                return Err(invalid());
            }
        }
        blamed.push(FileBlameLine {
            line_number,
            oid,
            author_name: author_name.ok_or_else(invalid)?,
            author_email: author_email.ok_or_else(invalid)?,
            authored_at: authored_at.ok_or_else(invalid)?,
            summary: summary.ok_or_else(invalid)?,
            text: text.ok_or_else(invalid)?,
            path: Some(historical_path.ok_or_else(invalid)?),
        });
    }
    Ok(blamed)
}

fn validate_branch_name(path: &Path, name: &str) -> Result<(), AppError> {
    if name.trim() != name || name.is_empty() || name.starts_with('-') {
        return Err(AppError::new(
            "invalidBranchName",
            "Enter a valid branch name.",
            None,
        ));
    }
    let output = run_git(path, &["check-ref-format", "--branch", name])?;
    ensure_success("validate that branch name", &output)
}

fn read_status(path: &Path) -> Result<RepositoryStatus, AppError> {
    read_status_with_limit(path, usize::MAX)
}

pub fn status_with_entry_limit(
    path: &Path,
    entry_limit: usize,
) -> Result<RepositoryStatus, AppError> {
    display_status(path, entry_limit, "all")
}

pub fn status_with_entry_limit_fast(
    path: &Path,
    entry_limit: usize,
) -> Result<RepositoryStatus, AppError> {
    display_status(path, entry_limit, "normal")
}

fn display_status(
    path: &Path,
    limit: usize,
    untracked: &str,
) -> Result<RepositoryStatus, AppError> {
    let mut status = read_status_with_limit_mode(path, limit, untracked)?;
    unstaged_moves::group(path, &mut status, limit);
    Ok(status)
}

#[derive(Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SavedCheckoutStatus {
    pub branch: Option<String>,
    pub bare: bool,
    pub unborn: bool,
    pub staged: usize,
    pub unstaged: usize,
    pub untracked: usize,
    pub conflicted: usize,
    pub ahead: usize,
    pub behind: usize,
}

/// Read a saved root without enrolling it in the application's open sessions.
pub fn inspect_saved_checkout_status(
    path: &Path,
    cancellation: &CancellationToken,
) -> Result<SavedCheckoutStatus, AppError> {
    without_lazy_fetch_cancellable(cancellation, || {
        let changed = || {
            AppError::new(
                "savedCheckoutMoved",
                "The saved path is no longer the same Git checkout root.",
                Some("Locate the repository again to update the saved path."),
            )
        };
        if !path.is_absolute() || path.as_os_str().len() > 16 * 1024 {
            return Err(changed());
        }
        let root = resolve_repository(path)?;
        if path != root {
            return Err(changed());
        }
        let bare = is_explicit_bare_repository(&root);
        let (status, unborn) = if bare {
            let status = read_head_status(&root)?;
            let head = run_git(&root, &["rev-parse", "--verify", "--quiet", "HEAD"])?;
            if !head.status.success() && head.status.code() != Some(1) {
                ensure_success("read saved repository HEAD", &head)?;
            }
            (status, !head.status.success())
        } else {
            let args = [
                "-c",
                "core.fsmonitor=false",
                "status",
                "--porcelain=v1",
                "-z",
                "--branch",
                "--untracked-files=normal",
                "--ignore-submodules=none",
            ]
            .map(str::to_owned);
            let output =
                history_search::bounded_git_with_limit(&root, &args, cancellation, 4 * 1024 * 1024)
                    .map_err(|error| match error.kind.as_str() {
                        "historyTimeout" | "historyOutputLimit" => AppError::new(
                            "savedCheckoutStatusLimit",
                            "Saved checkout status exceeded the local read limit.",
                            Some("Open the checkout to inspect it in more detail."),
                        ),
                        _ => error,
                    })?;
            let first = output
                .stdout
                .split(|byte| *byte == 0)
                .next()
                .unwrap_or_default();
            if !first.starts_with(b"## ") {
                return Err(AppError::new(
                    "invalidStatus",
                    "Git returned no checkout status.",
                    None,
                ));
            }
            let unborn = first.starts_with(b"## No commits yet on ")
                || first.starts_with(b"## Initial commit on ");
            (
                parse_porcelain_status(
                    &output.stdout,
                    RepositoryStatus::default(),
                    0,
                    false,
                    StatusOverflow::default(),
                ),
                unborn,
            )
        };
        Ok(SavedCheckoutStatus {
            branch: status.branch,
            bare,
            unborn,
            staged: status.staged,
            unstaged: status.unstaged,
            untracked: status.untracked,
            conflicted: status.conflicted,
            ahead: status.ahead,
            behind: status.behind,
        })
    })
}

fn read_status_with_limit(path: &Path, entry_limit: usize) -> Result<RepositoryStatus, AppError> {
    read_status_with_limit_mode(path, entry_limit, "all")
}

fn read_status_with_limit_mode(
    path: &Path,
    entry_limit: usize,
    untracked_files: &str,
) -> Result<RepositoryStatus, AppError> {
    if is_explicit_bare_repository(path) {
        return read_head_status(path);
    }
    let (output, output_truncated, overflow) =
        run_status_with_limit(path, entry_limit, untracked_files)?;
    let mut status = parse_porcelain_status(
        &output.stdout,
        repository_operation_state(path)?.into_status()?,
        entry_limit,
        output_truncated,
        overflow,
    );
    status.files_unscanned = (untracked_files == "no").then_some(true);
    add_bisect_progress(path, &mut status);
    Ok(status)
}

fn porcelain_status_records(stdout: &[u8]) -> impl Iterator<Item = (&[u8], Option<&[u8]>)> {
    let mut records = stdout.split(|byte| *byte == 0);
    std::iter::from_fn(move || {
        loop {
            let record = records.next()?;
            if record.is_empty() {
                continue;
            }
            let previous = if record.len() >= 3
                && !record.starts_with(b"## ")
                && record[..2].iter().any(|code| matches!(code, b'R' | b'C'))
            {
                records.next()
            } else {
                None
            };
            return Some((record, previous));
        }
    })
}

fn porcelain_status_conflicted(code: &[u8]) -> bool {
    matches!(code, b"DD" | b"AU" | b"UD" | b"UA" | b"DU" | b"AA" | b"UU")
}

fn parse_porcelain_status(
    stdout: &[u8],
    mut status: RepositoryStatus,
    entry_limit: usize,
    output_truncated: bool,
    overflow: StatusOverflow,
) -> RepositoryStatus {
    for (record, previous) in porcelain_status_records(stdout) {
        if record.starts_with(b"## ") {
            parse_branch_header(&String::from_utf8_lossy(&record[3..]), &mut status);
            continue;
        }
        if record.len() < 3 {
            continue;
        }

        let x = record[0] as char;
        let y = record[1] as char;
        let code = &record[..2];
        let conflicted = porcelain_status_conflicted(code);
        let untracked = code == b"??";
        if conflicted {
            status.conflicted += 1;
        } else if untracked {
            status.untracked += 1;
        } else {
            if x != ' ' && x != '!' {
                status.staged += 1;
            }
            if y != ' ' && y != '!' {
                status.unstaged += 1;
            }
        }
        let index_grouped = matches!(x, 'R' | 'C');
        let worktree_grouped = matches!(y, 'R' | 'C');
        let exact_rename = (x == 'R' && !worktree_grouped) || (y == 'R' && !index_grouped);
        status.entry_count += 1;
        if status.entries.len() < entry_limit {
            status.entries.push(WorkingTreeEntry {
                path: String::from_utf8_lossy(&record[3..]).into_owned(),
                previous_path: if exact_rename && std::str::from_utf8(&record[3..]).is_ok() {
                    previous
                        .and_then(|previous| std::str::from_utf8(previous).ok())
                        .filter(|previous| !previous.is_empty())
                        .map(str::to_owned)
                } else {
                    None
                },
                index_status: x.to_string(),
                worktree_status: y.to_string(),
                conflicted,
            });
        }
    }
    status.staged += overflow.staged;
    status.unstaged += overflow.unstaged;
    status.untracked += overflow.untracked;
    status.conflicted += overflow.conflicted;
    status.entry_count += overflow.entry_count;
    status.entries_truncated = output_truncated || status.entry_count > status.entries.len();
    status
}

fn read_head_status(path: &Path) -> Result<RepositoryStatus, AppError> {
    // --short may return "heads/main" when a tag also uses "main". The
    // initial snapshot and later porcelain status must name the same branch.
    let branch = run_git(path, &["symbolic-ref", "--quiet", "HEAD"])?;
    let branch = if branch.status.success() {
        // Worktree and porcelain reports use lossy decoding for display.
        // Use the same spelling here, never as an exact mutation input.
        let raw = String::from_utf8_lossy(&branch.stdout);
        let reference = raw.trim_end_matches(['\r', '\n']);
        let name = reference.strip_prefix("refs/heads/").unwrap_or(reference);
        (!name.is_empty()).then(|| name.to_owned())
    } else {
        None
    };
    let operations = repository_operation_state(path)?;
    let mut status = RepositoryStatus {
        branch,
        ..operations.into_status()?
    };
    add_bisect_progress(path, &mut status);
    Ok(status)
}

#[derive(Default)]
struct StatusOverflow {
    staged: usize,
    unstaged: usize,
    untracked: usize,
    conflicted: usize,
    entry_count: usize,
}

impl StatusOverflow {
    fn record(&mut self, code: &[u8]) {
        let x = code[0] as char;
        let y = code[1] as char;
        let conflicted = porcelain_status_conflicted(code);
        if conflicted {
            self.conflicted += 1;
        } else if code == b"??" {
            self.untracked += 1;
        } else {
            if x != ' ' && x != '!' {
                self.staged += 1;
            }
            if y != ' ' && y != '!' {
                self.unstaged += 1;
            }
        }
        self.entry_count += 1;
    }
}

fn run_status_with_limit(
    path: &Path,
    entry_limit: usize,
    untracked_files: &str,
) -> Result<(Output, bool, StatusOverflow), AppError> {
    let untracked_argument = format!("--untracked-files={untracked_files}");
    let args = [
        "status",
        "--porcelain=v1",
        "-z",
        "--branch",
        untracked_argument.as_str(),
    ];
    if entry_limit == usize::MAX {
        let output = run_git(path, &args)?;
        ensure_success("read repository status", &output)?;
        return Ok((output, false, StatusOverflow::default()));
    }

    let child = git_in(path)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("LC_ALL", "C")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| {
            AppError::new(
                "gitUnavailable",
                format!("Could not start Git: {error}"),
                Some("Install Git and ensure it is available on PATH."),
            )
        })?;
    let (output, truncated, overflow) = collect_status_output(child, entry_limit)?;
    ensure_success("read repository status", &output)?;
    Ok((output, truncated, overflow))
}

fn collect_status_output(
    mut child: Child,
    entry_limit: usize,
) -> Result<(Output, bool, StatusOverflow), AppError> {
    let stdout = child.stdout.take().ok_or_else(|| {
        AppError::new(
            "gitFailure",
            "Git Khronos could not read repository status output.",
            Some("Try refreshing the repository."),
        )
    })?;
    // Git can emit more than a pipe buffer of warnings before it finishes
    // writing status. Drain both pipes concurrently, retaining only a bounded
    // diagnostic prefix while still consuming the complete stderr stream.
    const STDERR_LIMIT: u64 = 128 * 1024;
    let stderr = child.stderr.take();
    let diagnostics = thread::spawn(move || -> std::io::Result<Vec<u8>> {
        let mut retained = Vec::new();
        if let Some(mut stderr) = stderr {
            (&mut stderr)
                .take(STDERR_LIMIT)
                .read_to_end(&mut retained)?;
            std::io::copy(&mut stderr, &mut std::io::sink())?;
        }
        Ok(retained)
    });
    let records = read_status_records(stdout, entry_limit);
    if records.is_err() {
        let _ = child.kill();
    }
    let status = child.wait();
    let diagnostics = diagnostics.join();
    let (stdout, truncated, overflow) = records?;
    let status = status.map_err(|error| {
        AppError::new(
            "gitFailure",
            format!("Git Khronos could not finish reading repository status: {error}"),
            Some("Try refreshing the repository."),
        )
    })?;
    let stderr = diagnostics
        .map_err(|_| AppError::new("gitFailure", "Git status diagnostics reader stopped.", None))?
        .map_err(|error| {
            AppError::new(
                "gitFailure",
                format!("Git Khronos could not read a Git error: {error}"),
                Some("Try refreshing the repository."),
            )
        })?;
    Ok((
        Output {
            status,
            stdout,
            stderr,
        },
        truncated,
        overflow,
    ))
}

fn read_status_records(
    stdout: impl Read,
    entry_limit: usize,
) -> Result<(Vec<u8>, bool, StatusOverflow), AppError> {
    let mut reader = BufReader::new(stdout);
    let mut captured = Vec::new();
    let mut record = Vec::new();
    let mut entry_count = 0usize;
    let mut expect_rename_source = false;
    let mut capture_rename_source = false;
    let mut truncated = false;
    let mut overflow = StatusOverflow::default();

    loop {
        record.clear();
        if reader.read_until(0, &mut record).map_err(|error| {
            AppError::new(
                "gitFailure",
                format!("Git Khronos could not read repository status: {error}"),
                Some("Try refreshing the repository."),
            )
        })? == 0
        {
            break;
        }
        if expect_rename_source {
            if capture_rename_source {
                captured.extend_from_slice(&record);
            }
            expect_rename_source = false;
            capture_rename_source = false;
            continue;
        }
        let content = record.strip_suffix(&[0]).unwrap_or(&record);
        let status_record = content.len() >= 3 && !content.starts_with(b"## ");
        if status_record {
            entry_count = entry_count.saturating_add(1);
            if entry_count > entry_limit {
                truncated = true;
                overflow.record(&content[..2]);
                let x = content[0] as char;
                let y = content[1] as char;
                expect_rename_source = matches!(x, 'R' | 'C') || matches!(y, 'R' | 'C');
                continue;
            }
            let x = content[0] as char;
            let y = content[1] as char;
            expect_rename_source = matches!(x, 'R' | 'C') || matches!(y, 'R' | 'C');
            capture_rename_source = expect_rename_source;
        }
        captured.extend_from_slice(&record);
    }

    Ok((captured, truncated, overflow))
}

fn parse_branch_header(header: &str, status: &mut RepositoryStatus) {
    let branch_part = header.split("...").next().unwrap_or(header);
    status.branch = if branch_part == "HEAD (no branch)" {
        None
    } else {
        Some(
            branch_part
                .strip_prefix("No commits yet on ")
                .or_else(|| branch_part.strip_prefix("Initial commit on "))
                .unwrap_or(branch_part)
                .to_owned(),
        )
    };
    if let Some(metadata) = header
        .split_once('[')
        .and_then(|(_, rest)| rest.strip_suffix(']'))
    {
        for part in metadata.split(',').map(str::trim) {
            if let Some(value) = part.strip_prefix("ahead ") {
                status.ahead = value.parse().unwrap_or_default();
            } else if let Some(value) = part.strip_prefix("behind ") {
                status.behind = value.parse().unwrap_or_default();
            }
        }
    }
}

fn read_branches(
    path: &Path,
    status: &RepositoryStatus,
    include_all_tracking: bool,
) -> Result<Vec<Branch>, AppError> {
    // `%(upstream:track)` walks commit history for every local branch. On
    // repositories with many long-lived branches (such as the Linux kernel),
    // that optional decoration can dominate the entire first-frame snapshot.
    // The latency-sensitive snapshot keeps upstream names and derives current
    // branch divergence from `git status`; full snapshots retain all tracking.
    // Names are action inputs: strip the known namespace, rather than using
    // ambiguity-dependent abbreviations such as `heads/main` or `remotes/x/y`.
    let tracking_format = if include_all_tracking {
        "%(upstream:track)"
    } else {
        ""
    };
    let format_argument = format!(
        "--format=%(refname)%1f%(refname:lstrip=2)%1f%(objectname)%1f%(HEAD)%1f%(upstream)%1f{tracking_format}%1f%(symref)%1f%(upstream:remotename)%1f%(upstream:remoteref)%1e"
    );
    let output = run_git(
        path,
        &[
            "for-each-ref",
            &format_argument,
            "refs/heads",
            "refs/remotes",
        ],
    )?;
    ensure_success("read branches", &output)?;
    let text = String::from_utf8_lossy(&output.stdout);
    Ok(text
        .split('\x1e')
        .filter_map(|record| {
            let fields = record
                .trim_start_matches('\n')
                .split('\x1f')
                .collect::<Vec<_>>();
            (fields.len() == 9 && fields[6].is_empty()).then(|| {
                let current = fields[3].trim() == "*";
                let remote = fields[0].starts_with("refs/remotes/");
                let upstream_ref = fields[4];
                // Git supplies the remote and source ref independently of the
                // tracking ref name (which may come from a custom fetch refspec).
                let upstream_target = match (
                    non_empty(fields[7]).filter(|name| name != "."),
                    fields[8].strip_prefix("refs/heads/").and_then(non_empty),
                ) {
                    (Some(remote), Some(branch)) if !upstream_ref.is_empty() => {
                        Some(UpstreamTarget {
                            remote,
                            branch,
                            tracking_ref: upstream_ref.to_owned(),
                        })
                    }
                    _ => None,
                };
                let tracking = non_empty(
                    fields[5]
                        .trim_end_matches('\n')
                        .trim_start_matches('[')
                        .trim_end_matches(']'),
                );
                Branch {
                    full_name: fields[0].to_owned(),
                    name: fields[1].to_owned(),
                    oid: fields[2].to_owned(),
                    current,
                    remote,
                    upstream: upstream_ref.splitn(3, '/').nth(2).and_then(non_empty),
                    upstream_target,
                    tracking: (!remote)
                        .then_some(tracking)
                        .flatten()
                        .or_else(|| current.then(|| tracking_label(status)).flatten()),
                }
            })
        })
        .collect())
}

fn tracking_label(status: &RepositoryStatus) -> Option<String> {
    let mut parts = Vec::new();
    if status.ahead > 0 {
        parts.push(format!("ahead {}", status.ahead));
    }
    if status.behind > 0 {
        parts.push(format!("behind {}", status.behind));
    }
    (!parts.is_empty()).then(|| format!("[{}]", parts.join(", ")))
}

fn read_worktrees(
    path: &Path,
    current_status: &RepositoryStatus,
    include_linked_status: bool,
) -> Result<Vec<Worktree>, AppError> {
    let output = run_git(path, &["worktree", "list", "--porcelain", "-z"])?;
    ensure_success("read repository worktrees", &output)?;
    let current_path = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    let text = String::from_utf8_lossy(&output.stdout);

    Ok(text
        .split_terminator("\0\0")
        .enumerate()
        .filter_map(|(index, record)| {
            let mut worktree_path = None;
            let mut oid = String::new();
            let mut branch = None;
            let mut locked = false;
            let mut lock_reason = None;
            let mut prunable = false;
            // Git paths and registration reasons can contain literal newlines.
            for line in record.split('\0') {
                if let Some(value) = line.strip_prefix("worktree ") {
                    worktree_path = Some(PathBuf::from(value));
                } else if let Some(value) = line.strip_prefix("HEAD ") {
                    oid = value.to_owned();
                } else if let Some(value) = line.strip_prefix("branch ") {
                    branch = Some(
                        value
                            .strip_prefix("refs/heads/")
                            .unwrap_or(value)
                            .to_owned(),
                    );
                } else if line == "locked" {
                    locked = true;
                } else if let Some(reason) = line.strip_prefix("locked ") {
                    locked = true;
                    lock_reason = Some(reason.to_owned());
                } else if line == "prunable" || line.starts_with("prunable ") {
                    prunable = true;
                }
            }
            let worktree_path = worktree_path?;
            let resolved = worktree_path
                .canonicalize()
                .unwrap_or_else(|_| worktree_path.clone());
            // Git can list the main worktree of an absorbed submodule by its
            // metadata directory. Match the private gitdir, not the common
            // directory shared with linked checkouts.
            let metadata_alias = index == 0
                && resolved != current_path
                && current_path.join(".git").is_file()
                && resolved.join("HEAD").is_file()
                && run_git(path, &["rev-parse", "--absolute-git-dir"])
                    .ok()
                    .filter(|output| output.status.success())
                    .and_then(|output| git_absolute_path(&output.stdout).ok()?.canonicalize().ok())
                    .is_some_and(|git_dir| git_dir == resolved);
            let current = resolved == current_path || metadata_alias;
            let worktree_path = if metadata_alias {
                current_path.clone()
            } else {
                worktree_path
            };
            let linked_status = (!current && include_linked_status)
                .then(|| read_status(&worktree_path).ok())
                .flatten();
            let status = if current {
                Some(current_status)
            } else {
                linked_status.as_ref()
            };
            Some(Worktree {
                path: worktree_path.to_string_lossy().into_owned(),
                oid,
                branch,
                current,
                locked,
                lock_reason,
                prunable,
                status_loaded: current || linked_status.is_some(),
                changes: status.as_ref().map_or(0, |value| value.entry_count),
                ahead: status.as_ref().map_or(0, |value| value.ahead),
                behind: status.as_ref().map_or(0, |value| value.behind),
            })
        })
        .collect())
}

fn read_submodules(path: &Path) -> Result<Vec<Submodule>, AppError> {
    if !path.join(".gitmodules").is_file() {
        return Ok(Vec::new());
    }
    let output = run_git(
        path,
        &[
            "config",
            "--file",
            ".gitmodules",
            "--get-regexp",
            r"^submodule\..*\.path$",
        ],
    )?;
    if !output.status.success() {
        return Ok(Vec::new());
    }
    let mut submodules = Vec::new();
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        let Some((key, target)) = line.split_once(char::is_whitespace) else {
            continue;
        };
        let target = target.trim_start();
        let Some(name) = key
            .strip_prefix("submodule.")
            .and_then(|value| value.strip_suffix(".path"))
        else {
            continue;
        };
        if validate_relative_path(
            target,
            "invalidSubmodulePath",
            "That submodule path is invalid.",
        )
        .is_err()
        {
            continue;
        }
        let url_key = format!("submodule.{name}.url");
        let url = run_git(
            path,
            &["config", "--file", ".gitmodules", "--get", &url_key],
        )
        .ok()
        .filter(|value| value.status.success())
        .map(|value| String::from_utf8_lossy(&value.stdout).trim().to_owned())
        .unwrap_or_default();
        let oid = run_git(path, &["ls-files", "--stage", "--", target])
            .ok()
            .filter(|value| value.status.success())
            .and_then(|value| {
                String::from_utf8_lossy(&value.stdout)
                    .split_ascii_whitespace()
                    .nth(1)
                    .map(str::to_owned)
            });
        let absolute_path = path.join(target);
        let initialized = absolute_path.join(".git").exists();
        let head_oid = initialized
            .then(|| run_git(&absolute_path, &["rev-parse", "--verify", "HEAD"]))
            .transpose()?
            .filter(|value| value.status.success())
            .map(|value| String::from_utf8_lossy(&value.stdout).trim().to_owned());
        let out_of_sync = initialized && oid.is_some() && head_oid != oid;
        submodules.push(Submodule {
            name: name.to_owned(),
            path: target.to_owned(),
            absolute_path: absolute_path.to_string_lossy().into_owned(),
            url,
            oid,
            head_oid,
            initialized,
            out_of_sync,
        });
    }
    submodules.sort_by(|left, right| left.path.cmp(&right.path));
    Ok(submodules)
}

fn lfs_enabled(path: &Path) -> bool {
    read_lfs_enablement(path, true) == Some(true)
}

fn read_lfs_enablement(path: &Path, inspect_attributes: bool) -> Option<bool> {
    if path.join(".lfsconfig").is_file() {
        return Some(true);
    }
    // A local LFS configuration is enough; don't scan attributes first.
    let config = run_git(path, &["config", "--local", "--get", "filter.lfs.process"]).ok();
    if config
        .as_ref()
        .is_some_and(|output| output.status.success() && !output.stdout.is_empty())
    {
        return Some(true);
    }
    if !inspect_attributes {
        // An attribute walk can read the whole tree. Its absence has not
        // been established on the first-frame snapshot.
        return None;
    }
    let attributes = run_git(
        path,
        &[
            "grep",
            "-I",
            "-q",
            "-e",
            "filter=lfs",
            "--",
            ".gitattributes",
            ":(glob)**/.gitattributes",
        ],
    )
    .ok()?;
    if attributes.status.success() {
        return Some(true);
    }
    // Git reports an absent configuration key or no matches with exit 1.
    // Other failures (including a deadline) do not prove LFS is disabled.
    (attributes.status.code() == Some(1)
        && config.is_some_and(|output| output.status.success() || output.status.code() == Some(1)))
    .then_some(false)
}

// LFS counts are optional snapshot data. A slow helper must not hold up the
// repository refresh indefinitely, especially during the first usable view.
const LFS_SNAPSHOT_BUDGET: Duration = Duration::from_secs(2);
const LFS_DIAGNOSTIC_BUDGET: Duration = Duration::from_secs(15);

fn read_lfs_info_without_availability(path: &Path) -> LfsInfo {
    let enabled = without_lazy_fetch(|| {
        git_cancellation::inspect_within(LFS_SNAPSHOT_BUDGET, || read_lfs_enablement(path, false))
    });
    LfsInfo {
        enabled: enabled == Some(true),
        enablement_unknown: enabled.is_none().then_some(true),
        available: false,
        availability_unchecked: Some(true),
        version: None,
        tracked_files: None,
        pointer_files: None,
    }
}

fn read_lfs_info(path: &Path, hydrate_inventory: bool) -> LfsInfo {
    without_lazy_fetch(|| {
        git_cancellation::inspect_within(LFS_SNAPSHOT_BUDGET, || {
            let probe_version = || run_git_with_stdout_limit(path, &["lfs", "version"], 4 * 1024);
            let (enabled, version) = thread::scope(|scope| {
                // Repository intent and executable availability are independent.
                // A slow attribute scan must not erase a successful version read.
                let probe = thread::Builder::new()
                    .name("lfs-version".into())
                    .spawn_scoped(
                        scope,
                        git_cancellation::inherit(|| without_lazy_fetch(probe_version)),
                    );
                let enabled = read_lfs_enablement(path, hydrate_inventory);
                let version = match probe {
                    Ok(probe) => probe
                        .join()
                        .unwrap_or_else(|panic| std::panic::resume_unwind(panic)),
                    Err(_) => probe_version(),
                };
                (enabled, version)
            });
            build_lfs_info(path, enabled, hydrate_inventory, version)
        })
    })
}

fn build_lfs_info(
    path: &Path,
    enablement: Option<bool>,
    include_counts: bool,
    version_output: Result<(Output, bool), AppError>,
) -> LfsInfo {
    let available = version_output
        .as_ref()
        .is_ok_and(|(output, truncated)| !truncated && output.status.success());
    let version = version_output
        .ok()
        .filter(|(output, truncated)| !truncated && output.status.success())
        .map(|(output, _)| String::from_utf8_lossy(&output.stdout).trim().to_owned())
        .filter(|value| !value.is_empty());
    let enabled = enablement == Some(true);
    let counts = if include_counts && enabled && available {
        lfs_objects::checkout_counts(path)
    } else {
        None
    };
    let tracked_files = counts.map(|(tracked, _)| tracked);
    let pointer_files = counts.map(|(_, pointers)| pointers);
    LfsInfo {
        enabled,
        enablement_unknown: enablement.is_none().then_some(true),
        available,
        availability_unchecked: None,
        version,
        tracked_files,
        pointer_files,
    }
}

fn read_sparse_checkout_info(path: &Path) -> SparseCheckoutInfo {
    let config_enabled = |key: &str| {
        run_git(path, &["config", "--bool", "--get", key])
            .ok()
            .filter(|output| output.status.success())
            .is_some_and(|output| String::from_utf8_lossy(&output.stdout).trim() == "true")
    };
    let enabled = config_enabled("core.sparseCheckout");
    let paths = if enabled {
        run_git(path, &["sparse-checkout", "list"])
            .ok()
            .filter(|output| output.status.success())
            .map(|output| {
                String::from_utf8_lossy(&output.stdout)
                    .lines()
                    .map(str::trim)
                    .filter(|value| !value.is_empty())
                    .map(str::to_owned)
                    .collect()
            })
            .unwrap_or_default()
    } else {
        Vec::new()
    };
    SparseCheckoutInfo {
        enabled,
        cone_mode: enabled && config_enabled("core.sparseCheckoutCone"),
        sparse_index: enabled && config_enabled("index.sparse"),
        paths,
    }
}

fn validate_submodule_url(url: &str) -> Result<(), AppError> {
    if url.trim() == url
        && !url.is_empty()
        && !url.starts_with('-')
        && !url.contains(['\0', '\n', '\r'])
    {
        Ok(())
    } else {
        Err(AppError::new(
            "invalidSubmoduleUrl",
            "Enter a valid HTTPS, SSH, or local repository URL.",
            None,
        ))
    }
}

fn validate_relative_path(value: &str, kind: &str, message: &str) -> Result<(), AppError> {
    let candidate = Path::new(value);
    let safe = !value.is_empty()
        && value.trim() == value
        && !value.contains(['\0', '\n', '\r'])
        && candidate
            .components()
            .all(|component| matches!(component, Component::Normal(_)));
    if safe {
        Ok(())
    } else {
        Err(AppError::new(kind, message, None))
    }
}

fn validate_known_submodule(path: &Path, target: &str) -> Result<Submodule, AppError> {
    validate_relative_path(
        target,
        "invalidSubmodulePath",
        "That submodule path is invalid.",
    )?;
    read_submodules(path)?
        .into_iter()
        .find(|submodule| submodule.path == target)
        .ok_or_else(|| {
            AppError::new(
                "unknownSubmodule",
                "That submodule is no longer registered with this repository.",
                Some("Refresh the repository and try again."),
            )
        })
}

fn managed_worktree(path: &Path, target: &str) -> Result<Worktree, AppError> {
    if target.is_empty() || target.contains(['\0', '\n', '\r']) {
        return Err(AppError::new(
            "invalidWorktree",
            "That worktree path is invalid.",
            None,
        ));
    }
    // Mutation lookup only needs the registrations. Callers that need file
    // status inspect the selected checkout, not every linked repository.
    read_worktrees(path, &RepositoryStatus::default(), false)?
        .into_iter()
        .find(|worktree| worktree.path == target)
        .ok_or_else(|| {
            AppError::new(
                "unknownWorktree",
                "That worktree is no longer registered with this repository.",
                Some("Refresh the repository and try again."),
            )
        })
}

fn read_stashes(path: &Path) -> Result<Vec<StashEntry>, AppError> {
    if is_explicit_bare_repository(path) {
        return Ok(Vec::new());
    }
    let output = run_git(
        path,
        &[
            "stash",
            "list",
            "--encoding=UTF-8",
            "--no-color",
            "--no-notes",
            "--no-show-signature",
            "--format=tformat:%gd%x00%H%x00%gs%x00",
        ],
    )?;
    ensure_success("read stashes", &output)?;
    parse_stash_records(&output.stdout)
}

fn parse_stash_records(mut bytes: &[u8]) -> Result<Vec<StashEntry>, AppError> {
    let invalid = || {
        AppError::new(
            "invalidStashOutput",
            "Git returned incomplete or invalid stash records.",
            Some(
                "The stash list was not replaced with partial results. Check the stash reflog, then refresh. No stash was applied or removed by this read.",
            ),
        )
    };
    let mut stashes = Vec::new();
    while !bytes.is_empty() {
        let fields = decode_nul_record::<3>(&mut bytes)
            .ok_or_else(invalid)?
            .map(String::from_utf8_lossy);
        // This command lists the complete, newest-first stash reflog. Selectors
        // must remain its actual ordinals; a label cannot supply a new selector.
        if fields[0] != format!("stash@{{{}}}", stashes.len())
            || validate_commit_oid(&fields[1]).is_err()
        {
            return Err(invalid());
        }
        // Repeated object IDs are valid: Git can store one stash more than once.
        stashes.push(StashEntry {
            reference: fields[0].to_string(),
            oid: fields[1].to_string(),
            message: fields[2].to_string(),
        });
    }
    Ok(stashes)
}

fn normalize_stash_history(
    mut commits: Vec<CommitSummary>,
    stashes: &[StashEntry],
) -> Vec<CommitSummary> {
    let stash_oids = stashes
        .iter()
        .map(|stash| stash.oid.as_str())
        .collect::<std::collections::HashSet<_>>();
    let synthetic_parents = commits
        .iter()
        .filter(|commit| stash_oids.contains(commit.oid.as_str()))
        .flat_map(|commit| commit.parents.iter().skip(1).cloned())
        .collect::<std::collections::HashSet<_>>();
    commits.retain(|commit| !synthetic_parents.contains(&commit.oid));
    for commit in &mut commits {
        if stash_oids.contains(commit.oid.as_str()) {
            commit.parents.truncate(1);
        }
    }
    commits
}

fn read_tags(path: &Path) -> Result<Vec<Tag>, AppError> {
    // Keep the exact tag name even when a branch has the same name.
    let output = run_git(
        path,
        &[
            "for-each-ref",
            "--format=%(refname)%1f%(refname:lstrip=2)%1f%(objectname)%1f%(*objectname)%1e",
            "refs/tags",
        ],
    )?;
    ensure_success("read tags", &output)?;
    let text = String::from_utf8_lossy(&output.stdout);
    Ok(text
        .split('\x1e')
        .filter_map(|record| {
            let fields = record
                .trim_start_matches('\n')
                .split('\x1f')
                .collect::<Vec<_>>();
            (fields.len() >= 4).then(|| Tag {
                full_name: fields[0].to_owned(),
                name: fields[1].to_owned(),
                oid: non_empty(fields[3].trim_end_matches('\n'))
                    .unwrap_or_else(|| fields[2].to_owned()),
            })
        })
        .collect())
}

pub fn tag_details(path: &Path, name: &str) -> Result<TagDetails, AppError> {
    validate_tag_name(path, name)?;
    let reference = format!("refs/tags/{name}");
    let (output, truncated) = run_git_with_stdout_limit(
        path,
        &[
            "for-each-ref",
            "--count=1",
            "--format=%(refname)%00%(objectname)%00%(*objectname)%00%(objecttype)%00%(taggername)%00%(taggeremail)%00%(taggerdate:iso-strict)%00%(contents:subject)",
            &reference,
        ],
        MAX_TAG_DETAILS_OUTPUT_BYTES,
    )?;
    ensure_success("read tag details", &output)?;
    let not_found = || {
        AppError::new(
            "tagNotFound",
            format!("Tag '{name}' was not found."),
            Some("Refresh the repository and try again."),
        )
    };
    // A ref filter can match a slash-delimited prefix. Never present another
    // tag's annotation as the requested one, even if the old ref disappeared.
    if output.stdout.split(|byte| *byte == 0).next() != Some(reference.as_bytes()) {
        return Err(not_found());
    }
    if truncated {
        return Err(AppError::new(
            "tagDetailsTooLarge",
            "That tag annotation is too large to preview safely.",
            Some("Inspect the tag from the terminal for its complete annotation."),
        ));
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let fields = text
        .trim_end_matches('\n')
        .splitn(8, '\0')
        .collect::<Vec<_>>();
    if fields.len() < 8 || fields[1].is_empty() {
        return Err(not_found());
    }
    let annotated = fields[3] == "tag";
    let optional = |value: &str| (!value.is_empty()).then(|| value.to_owned());
    Ok(TagDetails {
        name: name.to_owned(),
        oid: non_empty(fields[2]).unwrap_or_else(|| fields[1].to_owned()),
        annotated,
        message: annotated
            .then(|| fields[7].to_owned())
            .filter(|value| !value.is_empty()),
        tagger_name: annotated.then(|| optional(fields[4])).flatten(),
        tagger_email: annotated
            .then(|| optional(fields[5].trim_matches(|character| matches!(character, '<' | '>'))))
            .flatten(),
        tagged_at: annotated.then(|| optional(fields[6])).flatten(),
    })
}

fn validate_tag_name(path: &Path, name: &str) -> Result<(), AppError> {
    if name.trim() != name || name.is_empty() || name.starts_with('-') {
        return Err(AppError::new(
            "invalidTagName",
            "Enter a valid tag name.",
            None,
        ));
    }
    let full_name = format!("refs/tags/{name}");
    let output = run_git(path, &["check-ref-format", &full_name])?;
    ensure_success("validate that tag name", &output)
}

fn validate_stash_reference(reference: &str) -> Result<(), AppError> {
    let index = reference
        .strip_prefix("stash@{")
        .and_then(|value| value.strip_suffix('}'));
    if index
        .is_some_and(|value| !value.is_empty() && value.bytes().all(|byte| byte.is_ascii_digit()))
    {
        Ok(())
    } else {
        Err(AppError::new(
            "invalidStash",
            "That stash reference is invalid.",
            Some("Refresh the repository and choose the stash again."),
        ))
    }
}

fn validate_stash_message(message: &str) -> Result<&str, AppError> {
    let message = message.trim();
    if message.chars().count() > 500
        || message
            .chars()
            .any(|character| matches!(character, '\0' | '\r' | '\n'))
    {
        Err(AppError::new(
            "invalidStashMessage",
            "That stash message is not valid.",
            Some("Use a single-line stash message of 500 characters or fewer."),
        ))
    } else {
        Ok(message)
    }
}

// Git-produced field terminators cannot collide with ordinary commit text.
// Explicit tformat also terminates the last record with a newline.
const HISTORY_FORMAT: &str = "--format=tformat:%H%x00%P%x00%an%x00%ae%x00%aI%x00%s%x00%b%x00%D%x00";

const CHECKPOINT_REF_PREFIX: &str = "refs/copilot/checkpoints/";

fn add_history_ref_arguments(args: &mut Vec<&str>, show_checkpoints: bool) {
    // Excluding decorations alone would still walk checkpoint commits;
    // --exclude must precede the --all argument it affects.
    args.push("--exclude=refs/git-khronos/recovery/*");
    if !show_checkpoints {
        args.push("--exclude=refs/copilot/checkpoints/*");
    }
    args.push("--all");
}

fn add_history_format_arguments(args: &mut Vec<&str>, show_checkpoints: bool) {
    args.extend([
        if show_checkpoints {
            "--decorate=full"
        } else {
            "--decorate=short"
        },
        "--decorate-refs-exclude=refs/remotes/*/HEAD",
        "--decorate-refs-exclude=refs/git-khronos/recovery/*",
        "--decorate-refs-exclude=refs/original/*",
    ]);
    if !show_checkpoints {
        args.push("--decorate-refs-exclude=refs/copilot/checkpoints/*");
    }
    args.push(HISTORY_FORMAT);
}

fn read_commits(path: &Path, limit: usize) -> Result<Vec<CommitSummary>, AppError> {
    read_commits_with_checkpoint_visibility(path, limit, false)
}

fn read_commits_with_checkpoint_visibility(
    path: &Path,
    limit: usize,
    show_checkpoints: bool,
) -> Result<Vec<CommitSummary>, AppError> {
    let count = format!("-{limit}");
    read_commits_with_pagination(path, &count, None, show_checkpoints)
}

fn read_commit_page(
    path: &Path,
    offset: usize,
    limit: usize,
) -> Result<Vec<CommitSummary>, AppError> {
    let count = format!("-{limit}");
    let skip = format!("--skip={offset}");
    read_commits_with_pagination(path, &count, Some(&skip), false)
}

fn read_commits_with_pagination(
    path: &Path,
    count: &str,
    skip: Option<&str>,
    show_checkpoints: bool,
) -> Result<Vec<CommitSummary>, AppError> {
    let mut args = vec!["log", count];
    if let Some(skip) = skip {
        args.push(skip);
    }
    add_history_format_arguments(&mut args, show_checkpoints);
    add_history_ref_arguments(&mut args, show_checkpoints);
    read_commits_with_arguments(path, &args)
}

fn read_commits_from_revisions(
    path: &Path,
    limit: usize,
    revisions: &[String],
    show_checkpoints: bool,
) -> Result<Vec<CommitSummary>, AppError> {
    if limit == 0 || revisions.is_empty() {
        return Ok(Vec::new());
    }
    let count = format!("-{limit}");
    let mut args = vec!["log", count.as_str()];
    add_history_format_arguments(&mut args, show_checkpoints);
    args.extend(revisions.iter().map(String::as_str));
    read_commits_with_arguments(path, &args)
}

fn read_commits_with_arguments(path: &Path, args: &[&str]) -> Result<Vec<CommitSummary>, AppError> {
    let mut arguments = args.to_vec();
    // These are log commands, not human-readable displays. Repository settings
    // must not inject notes, signature output, colors, or encoded NUL bytes into
    // the framed UTF-8 stream.
    arguments.splice(
        1..1,
        [
            "--encoding=UTF-8",
            "--no-notes",
            "--no-show-signature",
            "--no-color",
        ],
    );
    let output = run_git(path, &arguments)?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        if stderr.contains("does not have any commits yet")
            || stderr.contains("your current branch")
        {
            return Ok(Vec::new());
        }
        ensure_success("read commit history", &output)?;
    }
    let mut commits = parse_history_records(&output.stdout)?;
    let mut full_names = args.contains(&"--decorate=full");
    // A branch can shorten to the exact spelling of a checkpoint ref.
    if !full_names
        && commits.iter().any(|commit| {
            commit.decorations.iter().any(|decoration| {
                decoration
                    .strip_prefix("HEAD -> ")
                    .unwrap_or(decoration)
                    .starts_with(CHECKPOINT_REF_PREFIX)
            })
        })
    {
        let full_arguments = arguments
            .iter()
            .map(|arg| {
                if *arg == "--decorate=short" {
                    "--decorate=full"
                } else {
                    *arg
                }
            })
            .collect::<Vec<_>>();
        let full = run_git(path, &full_arguments)?;
        ensure_success("read unambiguous commit references", &full)?;
        commits = parse_history_records(&full.stdout)?;
        full_names = true;
    }
    if full_names {
        for commit in &mut commits {
            for decoration in &mut commit.decorations {
                if let Some(name) = decoration.strip_prefix("tag: refs/tags/") {
                    *decoration = format!("tag: {name}");
                }
            }
        }
    }
    mark_shallow_boundaries(path, &mut commits);
    original_references::decorate(path, &mut commits)?;
    Ok(commits)
}

fn mark_shallow_boundaries(path: &Path, commits: &mut [CommitSummary]) {
    // Ordinary history needs no additional read. Git can also use this
    // decoration for legacy grafts or a branch literally named "grafted".
    if !commits.iter().any(|commit| {
        commit.parents.is_empty() && commit.decorations.iter().any(|name| name == "grafted")
    }) {
        return;
    }
    // Resolve the shared metadata path through Git. The visual marker is
    // optional; an unreadable or unusually large file must not break history.
    let Ok(location) = run_git(
        path,
        &[
            "rev-parse",
            "--path-format=absolute",
            "--git-path",
            "shallow",
        ],
    ) else {
        return;
    };
    if !location.status.success() {
        return;
    }
    let Ok(file) = git_absolute_path(&location.stdout) else {
        return;
    };
    const MAX_BYTES: u64 = 1024 * 1024;
    if !fs::metadata(file).is_ok_and(|metadata| metadata.is_file() && metadata.len() <= MAX_BYTES) {
        return;
    }
    let mut contents = String::new();
    if fs::File::open(file)
        .and_then(|file| file.take(MAX_BYTES + 1).read_to_string(&mut contents))
        .is_ok_and(|size| size as u64 <= MAX_BYTES)
    {
        let oids = contents.lines().collect::<HashSet<_>>();
        for commit in commits {
            if commit.parents.is_empty() && oids.contains(commit.oid.as_str()) {
                commit.shallow_boundary = Some(true);
            }
        }
    }
}

fn decode_nul_record<'a, const N: usize>(bytes: &mut &'a [u8]) -> Option<[&'a [u8]; N]> {
    let mut fields = [&[][..]; N];
    for field in &mut fields {
        let remaining = *bytes;
        let end = remaining.iter().position(|byte| *byte == 0)?;
        *field = &remaining[..end];
        *bytes = &remaining[end + 1..];
    }
    *bytes = bytes.strip_prefix(b"\n")?;
    Some(fields)
}

fn parse_history_records(mut bytes: &[u8]) -> Result<Vec<CommitSummary>, AppError> {
    let invalid = || {
        AppError::new(
            "invalidHistoryOutput",
            "Git returned incomplete or invalid commit history records.",
            Some(
                "History was not replaced with partial results. Check repository integrity, then refresh history.",
            ),
        )
    };
    let valid_oid = |oid: &str| {
        matches!(oid.len(), 40 | 64) && oid.as_bytes().iter().all(u8::is_ascii_hexdigit)
    };
    let mut commits = Vec::new();
    let mut seen = HashSet::new();
    while !bytes.is_empty() {
        let fields = decode_nul_record::<8>(&mut bytes)
            .ok_or_else(invalid)?
            .map(String::from_utf8_lossy);
        let oid = fields[0].as_ref();
        let parents = fields[1]
            .split_ascii_whitespace()
            .map(str::to_owned)
            .collect::<Vec<_>>();
        if !valid_oid(oid)
            || !seen.insert(oid.to_owned())
            || parents.iter().any(|oid| !valid_oid(oid))
        {
            return Err(invalid());
        }
        commits.push(CommitSummary {
            oid: oid.to_owned(),
            parents,
            shallow_boundary: None,
            author_name: fields[2].to_string(),
            author_email: fields[3].to_string(),
            authored_at: fields[4].to_string(),
            subject: fields[5].to_string(),
            description: fields[6].trim().to_owned(),
            decorations: fields[7]
                .split(',')
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_owned)
                .collect(),
        });
    }
    Ok(commits)
}

fn non_empty(value: &str) -> Option<String> {
    (!value.is_empty()).then(|| value.to_owned())
}

fn validate_identity_value(value: &str, kind: &str, message: &str) -> Result<(), AppError> {
    if value.is_empty()
        || value.trim() != value
        || value
            .chars()
            .any(|character| matches!(character, '\0' | '\n' | '\r'))
    {
        return Err(AppError::new(kind, message, None));
    }
    Ok(())
}

fn run_mutation(path: &Path, args: &[&str], operation: &str) -> Result<(), AppError> {
    let output = run_git(path, args)?;
    ensure_success(operation, &output)
}

fn run_mutation_with_cancellation(
    path: &Path,
    args: &[&str],
    operation: &str,
    cancellation: Option<&CancellationToken>,
) -> Result<(), AppError> {
    let output = run_git_with_cancellation(path, args, cancellation)?;
    ensure_success(operation, &output)
}

fn conflict_stage_index_entry(
    entries: &[u8],
    stage: u8,
) -> Result<Option<(String, String)>, AppError> {
    let expected_stage = stage.to_string();
    for record in entries
        .split(|byte| *byte == 0)
        .filter(|record| !record.is_empty())
    {
        let header = record
            .split(|byte| *byte == b'\t')
            .next()
            .unwrap_or_default();
        let fields = header.split(|byte| *byte == b' ').collect::<Vec<_>>();
        if fields.len() != 3 {
            return Err(AppError::new(
                "invalidConflictIndex",
                "Git returned an invalid conflict index entry.",
                None,
            ));
        }
        if fields[2] != expected_stage.as_bytes() {
            continue;
        }
        let mode = std::str::from_utf8(fields[0]).map_err(|_| {
            AppError::new(
                "invalidConflictIndex",
                "Git returned an invalid conflict file mode.",
                None,
            )
        })?;
        let oid = std::str::from_utf8(fields[1]).map_err(|_| {
            AppError::new(
                "invalidConflictIndex",
                "Git returned an invalid conflict object.",
                None,
            )
        })?;
        return Ok(Some((mode.to_owned(), oid.to_owned())));
    }
    Ok(None)
}

fn read_conflict_stage(path: &Path, file: &str, stage: u8) -> Result<Option<Vec<u8>>, AppError> {
    let entries = run_git(
        path,
        &[
            "--literal-pathspecs",
            "ls-files",
            "--unmerged",
            "-z",
            "--",
            file,
        ],
    )?;
    ensure_success("read conflict stage entries", &entries)?;
    if let Some((mode, oid)) = conflict_stage_index_entry(&entries.stdout, stage)? {
        if mode == "160000" {
            return Ok(Some(format!("Submodule commit {oid}\n").into_bytes()));
        }
        let (output, truncated) =
            run_git_with_stdout_limit(path, &["cat-file", "blob", &oid], MAX_FILE_DIFF_BYTES + 1)?;
        if !truncated {
            ensure_success("read conflict object contents", &output)?;
        }
        return Ok(Some(output.stdout));
    }
    Ok(None)
}

fn run_rebase_control(path: &Path, action: &str, operation: &str) -> Result<(), AppError> {
    if !rebase_in_progress(path)? {
        return Err(AppError::new(
            "noRebaseInProgress",
            "There is no rebase in progress.",
            None,
        ));
    }
    if action == "--continue" {
        let status = read_status(path)?;
        rebase_split::require_continue(&status)?;
        if status.rebase_edit_stopped && (status.staged > 0 || status.unstaged > 0) {
            return Err(AppError::new(
                "rebaseEditNeedsAmend",
                "The Edit stop still has uncommitted changes.",
                Some(
                    "Stage and explicitly amend or commit the reviewed changes before Continue. Continue unchanged is available when tracked files are clean.",
                ),
            ));
        }
    }
    if action == "--skip" {
        if read_status(path)?.rebase_split.is_some() {
            return Err(AppError::new(
                "rebaseSplitIncomplete",
                "Skip is unavailable during a guided split.",
                Some(
                    "Complete and explicitly commit the split parts, then Continue; or Abort the entire rebase.",
                ),
            ));
        }
        merge_checkout_guard::ensure_recovery_reset_preserves_ignored_files(
            path,
            merge_checkout_guard::RecoveryReset::RebaseSkip,
        )?;
    }
    let output = git_in(path)
        .args(["rebase", action])
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("LC_ALL", "C")
        .env("GIT_EDITOR", "true")
        .output()
        .map_err(|error| {
            AppError::new(
                "gitUnavailable",
                format!("Could not start Git: {error}"),
                None,
            )
        })?;
    finish_rebase_command(path, output, operation)
}

fn finish_rebase_command(path: &Path, output: Output, operation: &str) -> Result<(), AppError> {
    if output.status.success() {
        if !rebase_in_progress(path)? {
            cleanup_rebase_support(path);
        }
        return Ok(());
    }
    if rebase_in_progress(path).unwrap_or(false) {
        let mut error = AppError::git_failure(operation, &output);
        if error.hint.as_deref() == Some(git_failure_hints::GENERIC_HINT) {
            error.kind = "rebaseConflict".into();
            error.hint = Some(
                "Resolve conflicted files, stage them, then Continue; or choose Skip or Abort."
                    .into(),
            );
        }
        Err(error)
    } else {
        cleanup_rebase_support(path);
        Err(AppError::git_failure(operation, &output))
    }
}

struct RepositoryOperationState {
    merge: bool,
    history: Option<String>,
    history_no_commit: bool,
    revert_head_present: bool,
    rebase: bool,
    rebase_edit: bool,
    rebase_split: Option<RebaseSplitStatus>,
    mail_patch: bool,
    bisect: bool,
}

impl RepositoryOperationState {
    fn into_status(self) -> Result<RepositoryStatus, AppError> {
        let mut operations = Vec::new();
        if self.merge {
            operations.push(RepositoryOperation::Merge);
        }
        match self.history.as_deref() {
            Some("cherry-pick") => operations.push(RepositoryOperation::CherryPick {
                no_commit: self.history_no_commit,
            }),
            Some("revert") => operations.push(RepositoryOperation::Revert {
                no_commit: self.history_no_commit,
            }),
            None => {}
            Some(_) => {
                return Err(AppError::new(
                    "invalidHistorySequence",
                    "The observed Git sequence does not identify a supported replay operation.",
                    Some(
                        "Inspect Git's sequencer state and preserve current changes before manual recovery.",
                    ),
                ));
            }
        }
        if self.rebase {
            operations.push(RepositoryOperation::Rebase {
                edit_stopped: self.rebase_edit,
                split: self.rebase_split,
            });
        }
        if self.mail_patch {
            operations.push(RepositoryOperation::MailPatch);
        }
        Ok(RepositoryStatus::with_operations(operations, self.bisect))
    }
}

fn repository_operation_state(path: &Path) -> Result<RepositoryOperationState, AppError> {
    let output = run_git(path, &["rev-parse", "--absolute-git-dir"])?;
    ensure_success("inspect repository operation state", &output)?;
    let value = std::str::from_utf8(&output.stdout).map_err(|_| {
        AppError::new(
            "invalidGitDirectory",
            "Git returned an unsupported repository metadata path.",
            None,
        )
    })?;
    let directory = Path::new(value.strip_suffix('\n').unwrap_or(value));
    if !directory.is_absolute() || !directory.is_dir() {
        return Err(AppError::new(
            "invalidGitDirectory",
            "Git returned an invalid repository metadata directory.",
            None,
        ));
    }
    let no_commit_operation =
        no_commit_replay::operation(&directory.join("git-khronos-no-commit.json"))?;
    let history_no_commit = no_commit_operation.is_some();
    let sequence = if history_no_commit {
        no_commit_operation.map(str::to_owned)
    } else {
        native_history_sequence(directory)?
    };
    let merge_rebase = directory.join("rebase-merge").is_dir();
    let apply_rebase = directory.join("rebase-apply/rebasing").is_file();
    let rebase_edit = merge_rebase && directory.join("rebase-merge/amend").is_file();
    Ok(RepositoryOperationState {
        merge: directory.join("MERGE_HEAD").is_file(),
        history: if history_no_commit {
            sequence.clone()
        } else if directory.join("CHERRY_PICK_HEAD").is_file() {
            Some("cherry-pick".into())
        } else if directory.join("REVERT_HEAD").is_file() {
            Some("revert".into())
        } else {
            sequence
        },
        history_no_commit,
        revert_head_present: directory.join("REVERT_HEAD").is_file(),
        rebase: merge_rebase || apply_rebase,
        rebase_edit,
        rebase_split: rebase_split::inspect(path, directory, merge_rebase, rebase_edit)?,
        mail_patch: directory.join("rebase-apply/applying").is_file(),
        bisect: directory.join("BISECT_START").is_file(),
    })
}

fn native_history_sequence(directory: &Path) -> Result<Option<String>, AppError> {
    if !directory.join("sequencer").exists() {
        return Ok(None);
    }
    let mut prefix = Vec::new();
    fs::File::open(directory.join("sequencer/todo"))
        .and_then(|file| file.take(7).read_to_end(&mut prefix))
        .map_err(|error| {
            AppError::new(
                "invalidHistorySequence",
                format!("Could not inspect the active Git sequence: {error}"),
                Some("Inspect Git's sequencer state and preserve current changes before manual recovery."),
            )
        })?;
    if prefix.starts_with(b"revert ") {
        Ok(Some("revert".into()))
    } else if prefix.starts_with(b"pick ") {
        Ok(Some("cherry-pick".into()))
    } else {
        Err(AppError::new(
            "invalidHistorySequence",
            "The active Git sequence does not identify a supported replay operation.",
            Some(
                "Inspect Git's sequencer state and preserve current changes before manual recovery.",
            ),
        ))
    }
}

fn rebase_in_progress(path: &Path) -> Result<bool, AppError> {
    Ok(repository_operation_state(path)?.rebase)
}

fn rebase_support_dir(path: &Path) -> Result<PathBuf, AppError> {
    let directory = operation_storage::git_entry(path, "git-khronos-rebase")?;
    operation_storage::directory(&directory)?;
    Ok(directory)
}

fn cleanup_rebase_support(path: &Path) {
    if let Ok(directory) = rebase_support_dir(path) {
        let _ = fs::remove_dir_all(directory);
    }
}

fn shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

/// Bare repositories the user explicitly opened. Git's `safe.bareRepository`
/// may refuse implicit discovery, so these get an explicit `GIT_DIR`.
static EXPLICIT_BARE_REPOSITORIES: std::sync::Mutex<Vec<PathBuf>> =
    std::sync::Mutex::new(Vec::new());

fn remember_explicit_bare_repository(path: &Path) {
    if let Ok(mut paths) = EXPLICIT_BARE_REPOSITORIES.lock()
        && !paths.iter().any(|known| known == path)
    {
        paths.push(path.to_path_buf());
    }
}

/// Reports whether `path` is a bare repository opened through [`resolve_repository`].
pub fn is_explicit_bare_repository(path: &Path) -> bool {
    EXPLICIT_BARE_REPOSITORIES
        .lock()
        .is_ok_and(|paths| paths.iter().any(|known| known == path))
}

/// Inherited shell overrides that must not replace a UI-selected Git context.
pub const GIT_CONTEXT_ENVIRONMENT_VARIABLES: [&str; 9] = [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_COMMON_DIR",
    "GIT_INDEX_FILE",
    "GIT_CONFIG",
    "GIT_LITERAL_PATHSPECS",
    "GIT_GLOB_PATHSPECS",
    "GIT_NOGLOB_PATHSPECS",
    "GIT_ICASE_PATHSPECS",
];

/// Starts a Git command scoped to `path`, the only way repository commands are spawned.
pub(crate) fn git_in(path: &Path) -> Command {
    git_command_for(path, false)
}

fn git_command_for(path: &Path, explicit_transport: bool) -> Command {
    let mut command = host_git::command();
    if no_lazy_fetch::enabled() {
        // Older supported Git understands the environment guard even when it
        // rejects the newer switch. Also deny transport for local readers;
        // explicit fetch/push keep the caller's own protocol policy.
        command.env("GIT_NO_LAZY_FETCH", "1");
        if !explicit_transport {
            command.env("GIT_ALLOW_PROTOCOL", "");
        }
    }
    command.arg("-C").arg(path);
    // UI commands choose their repository and exact paths explicitly. Shell
    // overrides must not redirect its index/worktree/config file or reinterpret path magic.
    // System/global/count configuration remains the user's Git policy.
    // Internal callers can still set a scoped alternate index after this step.
    for variable in GIT_CONTEXT_ENVIRONMENT_VARIABLES {
        command.env_remove(variable);
    }
    // Unit fixtures configure their own repositories. Host signing settings,
    // hooks and LFS filters must not change their inputs or execute user hooks.
    // Keep normal application commands governed by the user's Git settings.
    #[cfg(test)]
    command.env("GIT_CONFIG_NOSYSTEM", "1").env(
        "GIT_CONFIG_GLOBAL",
        concat!(env!("CARGO_MANIFEST_DIR"), "/test-support/gitconfig"),
    );
    if is_explicit_bare_repository(path) {
        command.env("GIT_DIR", path);
    }
    command
}

fn run_git(path: &Path, args: &[&str]) -> Result<Output, AppError> {
    if authentication::is_transport(args) {
        return run_transport(path, args, None, None);
    }
    run_git_with_environment(path, args, &[])
}

fn run_git_with_environment(
    path: &Path,
    args: &[&str],
    environment: &[(&str, &str)],
) -> Result<Output, AppError> {
    run_git_with_environment_policy(path, args, environment, GitStop::Immediate)
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum GitStop {
    Immediate,
    AllowGitCleanup,
}

fn run_git_with_environment_policy(
    path: &Path,
    args: &[&str],
    environment: &[(&str, &str)],
    stop: GitStop,
) -> Result<Output, AppError> {
    let mut command = git_in(path);
    command
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("LC_ALL", "C")
        .envs(environment.iter().copied());
    if let Some(cancellation) = git_cancellation::current() {
        command
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        configure_process_tree(&mut command);
        return capture_cancellable_command_with_stop(
            command,
            &cancellation,
            None,
            StderrCapture::Complete,
            stop,
        )
        .map(|capture| capture.output);
    }
    command.output().map_err(|error| {
        AppError::new(
            "gitUnavailable",
            format!("Could not start Git: {error}"),
            Some("Install Git and ensure it is available on PATH."),
        )
    })
}

fn run_git_with_cancellation(
    path: &Path,
    args: &[&str],
    cancellation: Option<&CancellationToken>,
) -> Result<Output, AppError> {
    if authentication::is_transport(args) {
        return run_transport(path, args, cancellation, None);
    }
    let Some(cancellation) = cancellation else {
        return run_git(path, args);
    };
    if cancellation.is_cancelled() {
        return Err(operation_cancelled());
    }

    let mut command = git_in(path);
    command
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("LC_ALL", "C")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    configure_process_tree(&mut command);
    run_cancellable_command(command, cancellation)
}

fn run_transport(
    path: &Path,
    args: &[&str],
    cancellation: Option<&CancellationToken>,
    clone_url: Option<(&str, &Path)>,
) -> Result<Output, AppError> {
    run_transport_with_stdout_limit(path, args, cancellation, clone_url, None, &[])
        .map(|(output, _)| output)
}

fn run_transport_with_stdout_limit(
    path: &Path,
    args: &[&str],
    cancellation: Option<&CancellationToken>,
    clone_url: Option<(&str, &Path)>,
    stdout_limit: Option<usize>,
    environment: &[(&str, &str)],
) -> Result<(Output, bool), AppError> {
    run_transport_with_diagnostics(
        path,
        args,
        cancellation,
        clone_url,
        stdout_limit,
        environment,
        None,
    )
}

fn run_transport_with_diagnostics(
    path: &Path,
    args: &[&str],
    cancellation: Option<&CancellationToken>,
    clone_url: Option<(&str, &Path)>,
    stdout_limit: Option<usize>,
    environment: &[(&str, &str)],
    reviewed_lfs_oid: Option<&str>,
) -> Result<(Output, bool), AppError> {
    authentication::validate_arguments(args)?;
    let mut command = git_command_for(path, true);
    command.arg("-c").arg(if authentication::interactive() {
        "credential.interactive=true"
    } else {
        "credential.interactive=false"
    });
    // Git sees configuration copied by clone templates only after preflight.
    // Enforce its password-in-URL refusal at the actual transport boundary too.
    command.args(["-c", "transfer.credentialsInUrl=die"]);
    command
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("LC_ALL", "C")
        .envs(environment.iter().copied())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let scoped_cancellation = authentication::configure(&mut command);
    configure_process_tree(&mut command);
    let fallback = CancellationToken::default();
    let cancellation = cancellation
        .or(scoped_cancellation.as_ref())
        .unwrap_or(&fallback);
    if let Some((remote, destination)) = clone_url {
        authentication::validate_clone_url(remote, destination, cancellation)?;
    } else {
        authentication::validate_repository_urls(path, args, cancellation)?;
    }
    let CapturedCommand {
        output,
        truncated,
        diagnostics,
    } = capture_cancellable_command(
        command,
        cancellation,
        stdout_limit,
        StderrCapture::Transport,
    )?;
    if cancellation.is_cancelled() {
        return Err(operation_cancelled());
    }
    // A size refusal terminates the owned process group deliberately. Let the
    // caller report its inspection limit instead of classifying that termination
    // as an authentication or network failure.
    if truncated {
        Ok((output, true))
    } else {
        let facts = diagnostics.expect("transport capture always collects diagnostic facts");
        let lfs_denial = !output.status.success()
            && reviewed_lfs_oid.is_some_and(|oid| {
                // Operate on complete lines of the bounded excerpt only. Raw
                // transport text never leaves this boundary.
                let end = output
                    .stderr
                    .iter()
                    .rposition(|byte| *byte == b'\n')
                    .unwrap_or(0);
                lfs_fetch::reported_access_denial(&output.stderr[..end], oid)
            });
        authentication::check_output_with_facts(output, args, facts)
            .map(|output| (output, false))
            .map_err(|error| {
                if lfs_denial
                    && matches!(
                        error.kind.as_str(),
                        "gitTransportFailure" | "authenticationRequired"
                    )
                {
                    AppError::new(
                        "lfsAccessDenied",
                        "Git LFS reported that the remote denied access to the reviewed object.",
                        Some("Check the LFS credentials and permissions for the reviewed remote."),
                    )
                } else {
                    error
                }
            })
    }
}

fn run_cancellable_command(
    command: Command,
    cancellation: &CancellationToken,
) -> Result<Output, AppError> {
    run_cancellable_command_with_stdout_limit(command, cancellation, None).map(|(output, _)| output)
}

fn run_cancellable_command_with_stdout_limit(
    command: Command,
    cancellation: &CancellationToken,
    stdout_limit: Option<usize>,
) -> Result<(Output, bool), AppError> {
    capture_cancellable_command(command, cancellation, stdout_limit, StderrCapture::Complete)
        .map(|capture| (capture.output, capture.truncated))
}

enum StderrCapture {
    Complete,
    Limited(usize),
    Transport,
}

struct CapturedCommand {
    output: Output,
    truncated: bool,
    diagnostics: Option<authentication::diagnostics::DiagnosticFacts>,
}

fn capture_cancellable_command(
    command: Command,
    cancellation: &CancellationToken,
    stdout_limit: Option<usize>,
    stderr_capture: StderrCapture,
) -> Result<CapturedCommand, AppError> {
    capture_cancellable_command_with_stop(
        command,
        cancellation,
        stdout_limit,
        stderr_capture,
        GitStop::Immediate,
    )
}

fn capture_cancellable_command_with_stop(
    mut command: Command,
    cancellation: &CancellationToken,
    stdout_limit: Option<usize>,
    stderr_capture: StderrCapture,
    stop: GitStop,
) -> Result<CapturedCommand, AppError> {
    let scoped = git_cancellation::current();
    let deadline = git_cancellation::deadline();
    let timed_out = || deadline.is_some_and(|deadline| std::time::Instant::now() >= deadline);
    let cancelled = || {
        cancellation.is_cancelled()
            || scoped.as_ref().is_some_and(CancellationToken::is_cancelled)
            || timed_out()
    };
    let cancellation_error = || {
        if timed_out() {
            AppError::new(
                "gitInspectionTimeout",
                "Git state inspection exceeded its time limit.",
                Some("The action may already have applied. Inspect current state before retrying."),
            )
        } else {
            operation_cancelled()
        }
    };
    if cancelled() {
        return Err(cancellation_error());
    }
    let mut child = command.spawn().map_err(|error| {
        AppError::new(
            "gitUnavailable",
            format!("Could not start Git: {error}"),
            Some("Install Git and ensure it is available on PATH."),
        )
    })?;
    let stdout = child.stdout.take().ok_or_else(|| {
        terminate_process_tree(&mut child);
        AppError::new("gitOutputUnavailable", "Could not read Git output.", None)
    })?;
    let stderr = child.stderr.take().ok_or_else(|| {
        terminate_process_tree(&mut child);
        AppError::new("gitOutputUnavailable", "Could not read Git errors.", None)
    })?;
    let stop_readers = Arc::new(AtomicBool::new(false));
    #[cfg(unix)]
    let stdout =
        process_pipe::InterruptiblePipe::new(stdout, stop_readers.clone()).map_err(|error| {
            terminate_process_tree(&mut child);
            let _ = child.wait();
            AppError::new(
                "gitOutputUnavailable",
                format!("Could not prepare Git output: {error}"),
                None,
            )
        })?;
    #[cfg(unix)]
    let stderr =
        process_pipe::InterruptiblePipe::new(stderr, stop_readers.clone()).map_err(|error| {
            terminate_process_tree(&mut child);
            let _ = child.wait();
            AppError::new(
                "gitOutputUnavailable",
                format!("Could not prepare Git errors: {error}"),
                None,
            )
        })?;
    let truncated = Arc::new(AtomicBool::new(false));
    let reader_truncated = truncated.clone();
    // EOF wakes the coordinator immediately on short commands. Each reader
    // retains one sender until it finishes (or unwinds), so a disconnected
    // channel means it is safe to join both readers.
    let (stdout_open, readers) = std::sync::mpsc::channel::<std::convert::Infallible>();
    let stderr_open = stdout_open.clone();
    let stderr_truncated = truncated.clone();
    let stdout_reader = thread::spawn(move || {
        let _reader_open = stdout_open;
        let mut output = Vec::new();
        stdout
            .take(stdout_limit.map_or(u64::MAX, |limit| limit.saturating_add(1) as u64))
            .read_to_end(&mut output)
            .map(|_| {
                if let Some(limit) = stdout_limit
                    && output.len() > limit
                {
                    output.truncate(limit);
                    reader_truncated.store(true, Ordering::Release);
                }
                output
            })
    });
    let stderr_reader = thread::spawn(move || {
        let _reader_open = stderr_open;
        match stderr_capture {
            StderrCapture::Complete => {
                let mut output = Vec::new();
                let mut stderr = stderr;
                stderr.read_to_end(&mut output).map(|_| (output, None))
            }
            StderrCapture::Limited(limit) => {
                let mut output = Vec::new();
                stderr
                    .take(limit.saturating_add(1) as u64)
                    .read_to_end(&mut output)?;
                if output.len() > limit {
                    output.truncate(limit);
                    stderr_truncated.store(true, Ordering::Release);
                }
                Ok((output, None))
            }
            StderrCapture::Transport => authentication::diagnostics::read_transport_stderr(stderr)
                .map(|capture| (capture.retained, Some(capture.diagnostics))),
        }
    });

    let mut parent_status = None;
    let mut limit_terminated = false;
    let mut readers_finished = false;
    let mut first_exit_probe = true;
    let status = loop {
        if truncated.load(Ordering::Acquire) && !limit_terminated {
            stop_readers.store(true, Ordering::Release);
            terminate_process_tree(&mut child);
            limit_terminated = true;
        }
        if parent_status.is_none() {
            match child.try_wait() {
                Ok(status) => parent_status = status,
                Err(error) => {
                    stop_readers.store(true, Ordering::Release);
                    terminate_process_tree(&mut child);
                    let _ = child.wait();
                    let _ = stdout_reader.join();
                    let _ = stderr_reader.join();
                    return Err(AppError::new(
                        "gitWaitFailed",
                        format!("Could not check whether Git completed: {error}"),
                        None,
                    ));
                }
            }
        }
        if cancelled() {
            stop_readers.store(true, Ordering::Release);
            if stop == GitStop::AllowGitCleanup && parent_status.is_none() {
                allow_owned_git_cleanup(&mut child);
            }
            terminate_process_tree(&mut child);
            let _ = child.wait();
            let _ = stdout_reader.join();
            let _ = stderr_reader.join();
            return Err(cancellation_error());
        }
        // A descendant may still own a pipe after Git exits. Keep cancellation
        // active until both readers finish instead of blocking in their joins.
        let cancellation_poll = Duration::from_millis(30);
        if readers_finished {
            if let Some(status) = parent_status {
                break status;
            }
            // Git may close both streams long before it exits; a disconnected
            // channel must not turn that case into a busy loop.
            // A normal exit often closes both streams just before the kernel
            // reports the child's status. Probe once quickly, then back off.
            let delay = if std::mem::take(&mut first_exit_probe) {
                Duration::from_millis(1)
            } else {
                cancellation_poll
            };
            thread::sleep(delay);
        } else {
            readers_finished = matches!(
                readers.recv_timeout(cancellation_poll),
                Err(std::sync::mpsc::RecvTimeoutError::Disconnected)
            );
        }
    };
    let stdout = stdout_reader
        .join()
        .map_err(|_| AppError::new("gitOutputFailed", "Could not collect Git output.", None))?
        .map_err(|error| {
            AppError::new(
                "gitOutputFailed",
                format!("Could not read Git output: {error}"),
                None,
            )
        })?;
    let (stderr, diagnostics) = stderr_reader
        .join()
        .map_err(|_| AppError::new("gitOutputFailed", "Could not collect Git errors.", None))?
        .map_err(|error| {
            AppError::new(
                "gitOutputFailed",
                format!("Could not read Git errors: {error}"),
                None,
            )
        })?;
    Ok(CapturedCommand {
        output: Output {
            status,
            stdout,
            stderr,
        },
        truncated: truncated.load(Ordering::Acquire),
        diagnostics,
    })
}

fn operation_cancelled() -> AppError {
    AppError::new(
        "operationCancelled",
        "The Git operation was canceled. It may have made partial changes.",
        Some("Refresh the repository and check its state before retrying."),
    )
}

fn configure_process_tree(command: &mut Command) {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        command.creation_flags(CREATE_NEW_PROCESS_GROUP);
    }
}

fn terminate_process_tree(child: &mut std::process::Child) {
    #[cfg(unix)]
    #[expect(unsafe_code, reason = "signal the owned Git process group")]
    {
        unsafe extern "C" {
            fn kill(pid: i32, signal: i32) -> i32;
        }
        const SIGKILL: i32 = 9;
        if let Ok(process_group) = i32::try_from(child.id()) {
            unsafe {
                kill(-process_group, SIGKILL);
            }
        }
    }
    #[cfg(windows)]
    {
        let process_id = child.id().to_string();
        let _ = Command::new("taskkill")
            .args(["/PID", &process_id, "/T", "/F"])
            .output();
    }
    let _ = child.kill();
}

fn allow_owned_git_cleanup(child: &mut std::process::Child) {
    #[cfg(target_os = "linux")]
    #[expect(unsafe_code, reason = "signal the owned Git process group for cleanup")]
    {
        // Git removes its own transient index lock on SIGTERM. Give its
        // handler a bounded chance to run before the usual group kill.
        if let Ok(owned_group) = i32::try_from(child.id()) {
            unsafe extern "C" {
                fn kill(pid: i32, signal: i32) -> i32;
            }
            const SIGTERM: i32 = 15;
            unsafe {
                kill(-owned_group, SIGTERM);
            }
            let until = std::time::Instant::now() + Duration::from_millis(250);
            while std::time::Instant::now() < until {
                if child.try_wait().ok().flatten().is_some() {
                    break;
                }
                thread::sleep(Duration::from_millis(5));
            }
        }
    }
    #[cfg(not(target_os = "linux"))]
    let _ = child;
}

fn run_git_with_stdout_limit(
    path: &Path,
    args: &[&str],
    limit: usize,
) -> Result<(Output, bool), AppError> {
    run_git_with_stdout_limit_and_cancellation(path, args, limit, None)
}

fn run_git_with_stdout_limit_and_cancellation(
    path: &Path,
    args: &[&str],
    limit: usize,
    cancellation: Option<&CancellationToken>,
) -> Result<(Output, bool), AppError> {
    // These LFS invocations are local. A missing version command is not
    // a transport failure. In particular, `lfs env` fingerprints effective
    // settings before and inside an authenticated action; transport-only
    // configuration would make an unchanged review look stale.
    let local_lfs_metadata = matches!(args, ["lfs", "version" | "env" | "ls-files", ..]);
    if authentication::is_transport(args) && !local_lfs_metadata {
        return run_transport_with_stdout_limit(path, args, cancellation, None, Some(limit), &[]);
    }
    let mut command = git_in(path);
    command
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    configure_process_tree(&mut command);
    let default = CancellationToken::default();
    run_cancellable_command_with_stdout_limit(
        command,
        cancellation.unwrap_or(&default),
        Some(limit),
    )
}

fn run_git_with_input(
    path: &Path,
    args: &[&str],
    input: &[u8],
    operation: &str,
) -> Result<(), AppError> {
    ensure_success(operation, &run_git_with_input_output(path, args, input)?)
}

fn run_git_with_input_output(path: &Path, args: &[&str], input: &[u8]) -> Result<Output, AppError> {
    run_git_with_input_environment(path, args, input, &[])
}

fn run_git_with_input_environment(
    path: &Path,
    args: &[&str],
    input: &[u8],
    environment: &[(&str, &std::ffi::OsStr)],
) -> Result<Output, AppError> {
    if let Some(cancellation) = git_cancellation::current() {
        let mut command = git_in(path);
        command
            .args(args)
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("LC_ALL", "C")
            .envs(environment.iter().copied());
        return git_cancellation::run_input(command, input, &cancellation);
    }
    let mut child = git_in(path)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("LC_ALL", "C")
        .envs(environment.iter().copied())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| {
            AppError::new(
                "gitUnavailable",
                format!("Could not start Git: {error}"),
                Some("Install Git and ensure it is available on PATH."),
            )
        })?;
    let Some(mut input_pipe) = child.stdin.take() else {
        let _ = child.kill();
        let _ = child.wait();
        return Err(AppError::new(
            "gitInputUnavailable",
            "Could not send input to Git.",
            None,
        ));
    };
    thread::scope(|scope| {
        // Drain output while sending input: commands that respond per input
        // record can otherwise fill stdout and deadlock against a full stdin.
        let writer = scope.spawn(move || input_pipe.write_all(input));
        let output = child.wait_with_output().map_err(|error| {
            AppError::new(
                "gitWaitFailed",
                format!("Could not finish the Git operation: {error}"),
                None,
            )
        })?;
        let sent = writer.join();
        if !output.status.success() {
            // Preserve Git's diagnostic when it closes stdin early. The child
            // has been reaped and callers still inspect its exit status.
            return Ok(output);
        }
        sent.map_err(|_| {
            AppError::new(
                "gitInputFailed",
                "Could not finish sending input to Git.",
                None,
            )
        })?
        .map_err(|error| {
            AppError::new(
                "gitInputFailed",
                format!("Could not send input to Git: {error}"),
                None,
            )
        })?;
        Ok(output)
    })
}

fn run_git_allow_diff_exit(path: &Path, args: &[&str]) -> Result<Output, AppError> {
    let output = run_git(path, args)?;
    if output.status.success() || output.status.code() == Some(1) {
        Ok(output)
    } else {
        Err(AppError::git_failure("read that file's changes", &output))
    }
}

fn ensure_success(operation: &str, output: &Output) -> Result<(), AppError> {
    if output.status.success() {
        Ok(())
    } else {
        Err(AppError::git_failure(operation, output))
    }
}

fn redact_url_credentials(input: &str) -> String {
    let mut output = input.to_owned();
    for scheme in ["https://", "http://"] {
        let mut search_from = 0;
        while let Some(relative_start) = output[search_from..].find(scheme) {
            let authority_start = search_from + relative_start + scheme.len();
            let authority_end = output[authority_start..]
                .find(['/', ' ', '\n', '\r'])
                .map(|offset| authority_start + offset)
                .unwrap_or(output.len());
            let Some(at_offset) = output[authority_start..authority_end].rfind('@') else {
                search_from = authority_end;
                continue;
            };
            let at = authority_start + at_offset;
            output.replace_range(authority_start..=at, "[credentials]@");
            search_from = authority_start + "[credentials]@".len();
        }
    }
    output
}

fn parse_git_version(output: &[u8]) -> Option<String> {
    String::from_utf8_lossy(output)
        .split_ascii_whitespace()
        .find(|part| {
            part.chars()
                .next()
                .is_some_and(|char| char.is_ascii_digit())
        })
        .map(|part| part.trim().to_owned())
}

fn version_at_least(actual: &str, minimum: &str) -> bool {
    let parts = |version: &str| {
        version
            .split('.')
            .take(3)
            .map(|part| {
                part.chars()
                    .take_while(|char| char.is_ascii_digit())
                    .collect::<String>()
                    .parse::<u32>()
                    .unwrap_or_default()
            })
            .chain(std::iter::repeat(0))
            .take(3)
            .collect::<Vec<_>>()
    };
    parts(actual) >= parts(minimum)
}

// The rustix *at constructors for FIFOs are not available on macOS.
#[cfg(all(test, unix))]
fn create_test_fifo(path: &std::path::Path) {
    assert!(
        std::process::Command::new("mkfifo")
            .args(["-m", "600"])
            .arg(path)
            .status()
            .expect("run mkfifo for an owned fixture")
            .success()
    );
}

#[cfg(test)]
mod tests {
    #[cfg(target_os = "linux")]
    #[test]
    fn bounded_status_drains_diagnostics_before_parsing_records() {
        // A regression in the pipe handling must fail rather than hang this
        // test process indefinitely.
        let child = std::process::Command::new("timeout")
            .args([
                "5s",
                "sh",
                "-c",
                "head -c 262144 /dev/zero >&2; printf '## main\\000 M visible.txt\\000?? hidden.txt\\000'",
            ])
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        let (output, truncated, overflow) = super::collect_status_output(child, 1).unwrap();
        assert!(output.status.success());
        assert_eq!(output.stderr.len(), 128 * 1024);
        assert_eq!(output.stdout, b"## main\0 M visible.txt\0");
        assert!(truncated);
        assert_eq!((overflow.entry_count, overflow.untracked), (1, 1));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn bounded_status_preserves_actionable_failure_diagnostics() {
        let child = std::process::Command::new("timeout")
            .args([
                "5s",
                "sh",
                "-c",
                "printf 'fatal: owned fixture could not read repository status\\n' >&2; head -c 262144 /dev/zero >&2; exit 7",
            ])
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        let (output, _, _) = super::collect_status_output(child, 1).unwrap();
        assert_eq!(output.status.code(), Some(7));
        assert_eq!(output.stderr.len(), 128 * 1024);
        let error = super::ensure_success("read repository status", &output).unwrap_err();
        assert!(
            error
                .message
                .contains("owned fixture could not read repository status")
        );
    }

    use super::*;
    use std::fs;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_ID: AtomicU64 = AtomicU64::new(0);

    struct TestRepository {
        path: PathBuf,
    }

    impl TestRepository {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!(
                "git-khronos-test-{}-{}",
                std::process::id(),
                TEST_ID.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir_all(&path).expect("create test repository directory");
            let repository = Self { path };
            repository.git(&["init", "-b", "main"]);
            repository.git(&["config", "user.name", "Khronos Tester"]);
            repository.git(&["config", "user.email", "khronos@example.test"]);
            repository
        }
    }

    #[test]
    fn portable_workspace_layout_checkout_is_canonical_and_refuses_subfolders() {
        let fixture = TestRepository::new();
        let cancellation = CancellationToken::default();
        let root = fixture.path.canonicalize().unwrap();
        let head = fs::read(root.join(".git/HEAD")).unwrap();
        let config = fs::read(root.join(".git/config")).unwrap();
        assert_eq!(
            resolve_workspace_layout_checkout(&root, &cancellation).unwrap(),
            root
        );
        assert!(resolve_workspace_layout_checkout(Path::new("."), &cancellation).is_err());
        let child = root.join("child");
        fs::create_dir(&child).unwrap();
        assert_eq!(
            resolve_workspace_layout_checkout(&child, &cancellation)
                .unwrap_err()
                .kind,
            "workspaceLayoutFolder"
        );
        #[cfg(unix)]
        {
            let alias = child.join("alias");
            std::os::unix::fs::symlink(&root, &alias).unwrap();
            assert_eq!(
                resolve_workspace_layout_checkout(&alias, &cancellation).unwrap(),
                root
            );
        }
        assert_eq!(fs::read(root.join(".git/HEAD")).unwrap(), head);
        assert_eq!(fs::read(root.join(".git/config")).unwrap(), config);
        assert!(!root.join(".git/index").exists());
    }

    include!("stash_overlap_tests.rs");
    include!("commit_cancellation_tests.rs");

    #[test]
    fn backfill_downloads_missing_history_blobs_without_changing_checkout() {
        let source = TestRepository::new();
        let help = run_git(&source.path, &["backfill", "-h"]).unwrap();
        if ![help.stdout, help.stderr]
            .concat()
            .windows(b"<revision-range>".len())
            .any(|s| s == b"<revision-range>")
        {
            return;
        }
        source.git(&["config", "uploadpack.allowFilter", "true"]);
        source.write("tracked", "history only");
        source.git(&["add", "."]);
        source.git(&["commit", "-m", "old"]);
        source.write("tracked", "current");
        source.git(&["commit", "-am", "new"]);
        let root = TestRepository::new();
        let url = url::Url::from_directory_path(&source.path).unwrap();
        root.git(&["clone", "--filter=blob:none", url.as_str(), "partial"]);
        let path = root.path.join("partial");
        let missing = || {
            let out = without_lazy_fetch(|| {
                run_git(&path, &["rev-list", "--objects", "HEAD", "--missing=print"])
            })
            .unwrap();
            assert!(out.status.success());
            String::from_utf8_lossy(&out.stdout)
                .lines()
                .filter(|l| l.starts_with('?'))
                .count()
        };
        assert!(missing() > 0);
        let review = backfill::review(&path).unwrap();
        assert!(missing() > 0, "review must not fetch");
        backfill::execute(&path, &review, &CancellationToken::default()).unwrap();
        assert_eq!(missing(), 0);
        assert_eq!(fs::read_to_string(path.join("tracked")).unwrap(), "current");
        assert_eq!(backfill::review(&path).unwrap(), review);
    }

    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    #[test]
    fn file_move_preserves_different_staged_and_working_contents_and_no_clobber() {
        let repo = TestRepository::new();
        repo.write("before", "committed");
        repo.write("sibling", "old");
        repo.git(&["add", "."]);
        repo.git(&["commit", "-m", "base"]);
        repo.write("before", "staged");
        repo.write("sibling", "sibling staged");
        repo.git(&["add", "."]);
        repo.write("before", "worktree");
        repo.write("sibling", "sibling not staged");
        fs::create_dir(repo.path.join("folder")).unwrap();
        let head = repo.git_output(&["rev-parse", "HEAD"]);
        assert!(
            file_move::review(
                &repo.path,
                "before",
                "folder/new",
                Some(head.trim()),
                Some("main")
            )
            .is_err()
        );
        let dest = "new [name]";
        let review =
            file_move::review(&repo.path, "before", dest, Some(head.trim()), Some("main")).unwrap();
        repo.write(dest, "occupied");
        assert!(file_move::execute(&repo.path, &review).is_err());
        assert_eq!(
            fs::read_to_string(repo.path.join(dest)).unwrap(),
            "occupied"
        );
        fs::remove_file(repo.path.join(dest)).unwrap();
        repo.write(".git/index.lock", "busy");
        assert!(file_move::execute(&repo.path, &review).is_err());
        assert_eq!(
            fs::read_to_string(repo.path.join(".git/index.lock")).unwrap(),
            "busy"
        );
        fs::remove_file(repo.path.join(".git/index.lock")).unwrap();
        file_move::execute(&repo.path, &review).unwrap();
        assert_eq!(repo.git_output(&["show", ":new [name]"]), "staged");
        assert_eq!(
            fs::read_to_string(repo.path.join(dest)).unwrap(),
            "worktree"
        );
        assert!(!repo.path.join("before").exists());
        assert!(repo.git_output(&["ls-files", "--", "before"]).is_empty());
        assert_eq!(repo.git_output(&["show", ":sibling"]), "sibling staged");
        assert_eq!(
            fs::read_to_string(repo.path.join("sibling")).unwrap(),
            "sibling not staged"
        );
    }

    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    #[test]
    fn file_move_refuses_replaced_sources_and_symlink_parents() {
        use std::os::unix::fs::symlink;
        let repo = TestRepository::new();
        repo.write("a", "first");
        repo.git(&["add", "a"]);
        repo.git(&["commit", "-m", "base"]);
        let oid = repo.git_output(&["rev-parse", "HEAD"]);
        let review =
            file_move::review(&repo.path, "a", "b", Some(oid.trim()), Some("main")).unwrap();
        repo.write("replacement", "unreviewed");
        fs::rename(repo.path.join("replacement"), repo.path.join("a")).unwrap();
        assert!(file_move::execute(&repo.path, &review).is_err());
        assert!(!repo.path.join("b").exists());
        assert_eq!(repo.git_output(&["show", ":a"]), "first");
        let external = TestRepository::new();
        symlink(&external.path, repo.path.join("link")).unwrap();
        assert!(
            file_move::review(&repo.path, "a", "link/out", Some(oid.trim()), Some("main")).is_err()
        );
        assert!(!external.path.join("out").exists());
    }

    #[test]
    fn commit_notes_create_first_note_and_reject_symbolic_refs() {
        let repo = TestRepository::new();
        repo.git(&["commit", "--allow-empty", "-m", "selected"]);
        let oid = repo.git_output(&["rev-parse", "HEAD"]).trim().to_owned();
        let initial = commit_notes::review(&repo.path, &oid).unwrap();
        assert_eq!(initial.notes_tip, None);
        commit_notes::save(&repo.path, &initial, Some("first")).unwrap();
        assert_eq!(repo.git_output(&["notes", "show", "HEAD"]), "first");
        repo.git(&["symbolic-ref", "refs/notes/commits", "refs/heads/main"]);
        assert!(commit_notes::review(&repo.path, &oid).is_err());
        assert_eq!(repo.git_output(&["rev-parse", "HEAD"]).trim(), oid);
    }

    #[test]
    fn commit_notes_interoperate_preserve_other_notes_and_refuse_stale_updates() {
        let repo = TestRepository::new();
        repo.git(&["commit", "--allow-empty", "-m", "old"]);
        repo.git(&["notes", "add", "-m", "keep this", "HEAD"]);
        repo.git(&["commit", "--allow-empty", "-m", "selected"]);
        let oid = repo.git_output(&["rev-parse", "HEAD"]).trim().to_owned();
        let initial = commit_notes::review(&repo.path, &oid).unwrap();
        assert_eq!(initial.text, None);
        commit_notes::save(&repo.path, &initial, Some("local text\n")).unwrap();
        assert_eq!(repo.git_output(&["notes", "show", "HEAD"]), "local text\n");
        assert!(commit_notes::save(&repo.path, &initial, Some("stale")).is_err());
        let edit = commit_notes::review(&repo.path, &oid).unwrap();
        commit_notes::save(&repo.path, &edit, Some("revised\n")).unwrap();
        let delete = commit_notes::review(&repo.path, &oid).unwrap();
        repo.git(&["notes", "add", "-f", "-m", "external", "HEAD"]);
        assert!(commit_notes::save(&repo.path, &delete, None).is_err());
        let fresh = commit_notes::review(&repo.path, &oid).unwrap();
        commit_notes::save(&repo.path, &fresh, None).unwrap();
        assert_eq!(commit_notes::review(&repo.path, &oid).unwrap().text, None);
        assert_eq!(repo.git_output(&["notes", "show", "HEAD~1"]), "keep this\n");
        assert_eq!(repo.git_output(&["rev-parse", "HEAD"]).trim(), oid);
    }

    #[test]
    fn backfill_review_refuses_complete_clones_and_pins_promisor_destination() {
        let repo = TestRepository::new();
        repo.git(&["commit", "--allow-empty", "-m", "start"]);
        assert!(backfill::review(&repo.path).is_err());
        repo.git(&["remote", "add", "origin", "/missing-origin"]);
        repo.git(&["config", "remote.origin.promisor", "true"]);
        let help = run_git(&repo.path, &["backfill", "-h"]).unwrap();
        if ![help.stdout, help.stderr]
            .concat()
            .windows(16)
            .any(|s| s == b"<revision-range>")
        {
            assert!(backfill::review(&repo.path).is_err());
            return;
        }
        let review = backfill::review(&repo.path).unwrap();
        assert_eq!(review.remotes, ["origin"]);
        repo.git(&["remote", "set-url", "origin", "/new-missing-origin"]);
        assert!(
            backfill::execute(&repo.path, &review, &CancellationToken::default())
                .unwrap_err()
                .message
                .contains("changed")
        );
    }

    #[test]
    fn reviewed_gc_packs_objects_without_losing_recovery_or_working_files() {
        let repo = TestRepository::new();
        repo.write("file", "before");
        repo.git(&["add", "."]);
        repo.git(&["commit", "-m", "first"]);
        repo.git(&["commit", "--allow-empty", "-m", "recoverable"]);
        let previous = repo.git_output(&["rev-parse", "HEAD"]);
        repo.git(&["reset", "--hard", "HEAD~1"]);
        repo.write("file", "staged");
        repo.git(&["add", "file"]);
        repo.write("file", "unstaged");
        repo.git(&["config", "gc.pruneExpire", "now"]);
        repo.git(&["config", "gc.reflogExpire", "now"]);
        assert!(integrity::collect_without_pruning(&repo.path, Path::new("wrong")).is_err());
        repo.git(&["config", "gc.refs/heads/*.reflogExpire", "now"]);
        assert_eq!(
            integrity::collect_without_pruning(&repo.path, &repo.path)
                .unwrap_err()
                .kind,
            "gcRetentionPolicy"
        );
        repo.git(&["config", "--unset", "gc.refs/heads/*.reflogExpire"]);
        integrity::collect_without_pruning(&repo.path, &repo.path).unwrap();
        assert_eq!(repo.git_output(&["rev-parse", "HEAD@{1}"]), previous);
        repo.git(&["cat-file", "-e", previous.trim()]);
        assert_eq!(repo.git_output(&["show", ":file"]), "staged");
        assert_eq!(
            fs::read_to_string(repo.path.join("file")).unwrap(),
            "unstaged"
        );
        assert!(
            repo.path
                .join(".git/objects/pack")
                .read_dir()
                .unwrap()
                .flatten()
                .any(|e| e.path().extension().is_some_and(|ext| ext == "pack"))
        );
    }

    #[test]
    fn history_drop_reports_impact_without_changing_refs_index_or_worktree() {
        let repo = TestRepository::new();
        if !repo
            .git_output(&["--list-cmds=builtins"])
            .lines()
            .any(|line| line == "history")
        {
            return;
        }
        let mut ids = Vec::new();
        for name in ["one", "two", "three"] {
            repo.write(name, name);
            repo.git(&["add", name]);
            repo.git(&["commit", "-m", name]);
            ids.push(repo.git_output(&["rev-parse", "HEAD"]).trim().to_owned());
        }
        repo.write("three", "staged");
        repo.git(&["add", "three"]);
        repo.write("three", "unstaged");
        let refs = repo.git_output(&["show-ref"]);
        let report = porcelain_reports::preview_history_drop(&repo.path, &ids[2], &ids[1]).unwrap();
        assert!(report.summary.contains("1 later") && report.summary.contains("1 file changed"));
        assert_eq!(
            (
                report.paths[0].change.as_str(),
                report.paths[0].path.as_str()
            ),
            ("Removed", "two")
        );
        assert!(!report.paths_truncated);
        let tip_report =
            porcelain_reports::preview_history_drop(&repo.path, &ids[2], &ids[2]).unwrap();
        assert!(
            tip_report.summary.contains("0 later") && tip_report.summary.contains("1 file changed")
        );
        assert!(porcelain_reports::preview_history_drop(&repo.path, &ids[2], &ids[0]).is_err());
        assert!(porcelain_reports::preview_history_drop(&repo.path, &ids[1], &ids[0]).is_err());
        assert_eq!(repo.git_output(&["show-ref"]), refs);
        assert_eq!(repo.git_output(&["show", ":three"]), "staged");
        assert_eq!(
            fs::read_to_string(repo.path.join("three")).unwrap(),
            "unstaged"
        );
    }

    #[test]
    fn history_drop_lists_net_tree_changes_and_caps_large_previews() {
        let repo = TestRepository::new();
        if !repo
            .git_output(&["--list-cmds=builtins"])
            .lines()
            .any(|name| name == "history")
        {
            return;
        }
        repo.write("01 restore", "gone later");
        repo.write("02 edit", "base");
        repo.git(&["add", "."]);
        repo.git(&["commit", "-m", "base"]);
        fs::remove_file(repo.path.join("01 restore")).unwrap();
        repo.write("02 edit", "changed");
        for i in 0..14 {
            repo.write(&format!("extra-{i:02}"), "created");
        }
        repo.git(&["add", "-A"]);
        repo.git(&["commit", "-m", "mixed paths"]);
        let tip = repo.git_output(&["rev-parse", "HEAD"]);
        let report =
            porcelain_reports::preview_history_drop(&repo.path, tip.trim(), tip.trim()).unwrap();
        assert!(report.summary.contains("16 files changed"));
        assert!(report.paths_truncated);
        assert_eq!(report.paths.len(), 12);
        assert_eq!(
            (&*report.paths[0].change, &*report.paths[0].path),
            ("Added", "01 restore")
        );
        assert_eq!(
            (&*report.paths[1].change, &*report.paths[1].path),
            ("Modified", "02 edit")
        );
        assert_eq!(
            (&*report.paths[2].change, &*report.paths[2].path),
            ("Removed", "extra-00")
        );
        assert!(repo.git_output(&["status", "--porcelain"]).is_empty());
    }

    #[test]
    fn revision_reports_describe_tags_and_count_a_selected_range() {
        let repo = TestRepository::new();
        repo.git(&["commit", "--allow-empty", "-m", "first"]);
        let oid = || {
            String::from_utf8(run_git(&repo.path, &["rev-parse", "HEAD"]).unwrap().stdout)
                .unwrap()
                .trim()
                .to_owned()
        };
        let base = oid();
        assert_eq!(
            revision_reports::version_description(&repo.path, &base).unwrap(),
            None
        );
        repo.git(&["tag", "deadbeef"]);
        repo.git(&["commit", "--allow-empty", "-m", "second"]);
        let tip = oid();
        assert!(
            revision_reports::version_description(&repo.path, &tip)
                .unwrap()
                .unwrap()
                .starts_with("deadbeef-1-g")
        );
        let summary = revision_reports::contributor_summary(&repo.path, &tip, Some(&base)).unwrap();
        assert_eq!(
            (
                summary.contributors[0].name.as_str(),
                summary.contributors[0].commits
            ),
            ("Khronos Tester", 1)
        );
        assert_eq!(
            revision_reports::contributor_summary(&repo.path, &tip, None)
                .unwrap()
                .contributors[0]
                .commits,
            2
        );
        assert!(revision_reports::contributor_summary(&repo.path, &tip, Some("--all")).is_err());
    }

    #[test]
    fn content_search_matches_literal_worktree_text_not_paths_or_untracked_files() {
        let repo = TestRepository::new();
        repo.write("tracked", "old");
        repo.write("-[needle]", "not a match");
        repo.git(&["add", "."]);
        repo.write("tracked", "first\n-[needle] here\n");
        repo.write("other", "-[needle]");
        let page = content_search::search(&repo.path, "-[needle]").unwrap();
        assert!(!page.truncated);
        assert_eq!(page.matches.len(), 1);
        assert_eq!(page.matches[0].path, "tracked");
        assert_eq!(page.matches[0].line, 2);
        assert_eq!(page.matches[0].text, "-[needle] here");
        assert!(
            content_search::search(&repo.path, "absent")
                .unwrap()
                .matches
                .is_empty()
        );
    }

    #[cfg(unix)]
    #[test]
    fn resolve_repository_preserves_literal_trailing_whitespace() {
        let fixtures = TestRepository::new();
        let plain = fixtures.path.join("project");
        let literal = fixtures.path.join("project \t\r\n");
        for (root, branch) in [(&plain, "different"), (&literal, "requested")] {
            fs::create_dir(root).unwrap();
            run_mutation(root, &["init", "-b", branch], "init fixture").unwrap();
        }
        let nested = literal.join("nested");
        fs::create_dir(&nested).unwrap();

        let opened = resolve_repository(&nested).unwrap();
        assert_eq!(opened, literal.canonicalize().unwrap());
        assert_eq!(
            read_status(&opened).unwrap().branch.as_deref(),
            Some("requested")
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn resolve_repository_refuses_an_unrepresentable_path_instead_of_aliasing_it() {
        use std::os::unix::ffi::OsStrExt;

        let fixtures = TestRepository::new();
        let literal = fixtures
            .path
            .join(std::ffi::OsStr::from_bytes(b"project-\xff"));
        let replacement = fixtures.path.join("project-\u{fffd}");
        for root in [&literal, &replacement] {
            fs::create_dir(root).unwrap();
            run_mutation(root, &["init", "-b", "main"], "init fixture").unwrap();
        }
        assert_eq!(
            resolve_repository(&literal).unwrap_err().kind,
            "invalidRepositoryPath"
        );
    }

    #[cfg(unix)]
    #[test]
    fn resolve_repository_accepts_only_the_exact_bare_root_with_line_breaks() {
        let fixtures = TestRepository::new();
        // The bare repository must not be nested under a working tree.
        fs::remove_dir_all(fixtures.path.join(".git")).unwrap();
        let bare = fixtures.path.join("bare\nrepo \t\n");
        fs::create_dir(&bare).unwrap();
        run_mutation(&bare, &["init", "--bare"], "init bare fixture").unwrap();

        let opened = resolve_repository(&bare).unwrap();
        assert_eq!(opened, bare.canonicalize().unwrap());
        assert!(is_explicit_bare_repository(&opened));
        let watch = repository_watch_paths(&opened).unwrap();
        assert_eq!(
            watch.non_recursive.as_slice(),
            std::slice::from_ref(&opened)
        );
        assert_eq!(watch.recursive, [opened.join("refs")]);
        assert!(resolve_repository(&bare.join("objects")).is_err());
    }

    #[test]
    fn repository_operation_observations_preserve_overlapping_markers() {
        let repository = TestRepository::new();
        repository.write("file.txt", "original\n");
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "Original"]);
        repository.write(".git/MERGE_HEAD", "a".repeat(40).as_str());
        repository.write(".git/CHERRY_PICK_HEAD", "b".repeat(40).as_str());
        repository.write(".git/BISECT_START", "main\n");
        fs::create_dir_all(repository.path.join(".git/rebase-apply")).unwrap();
        repository.write(".git/rebase-apply/applying", "");
        let status = read_status(&repository.path).unwrap();
        let operations = status.operations.as_ref().unwrap();
        assert_eq!(operations.len(), 3);
        assert!(matches!(operations[0], RepositoryOperation::Merge));
        assert!(matches!(
            operations[1],
            RepositoryOperation::CherryPick { no_commit: false }
        ));
        assert!(matches!(operations[2], RepositoryOperation::MailPatch));
        assert!(status.merge_in_progress);
        assert_eq!(status.history_operation.as_deref(), Some("cherry-pick"));
        assert!(status.mail_patch_in_progress);
        assert!(status.bisect_in_progress);
    }

    #[test]
    fn repository_operation_legacy_projection_and_wire_fields_are_consistent() {
        let status = RepositoryStatus::with_operations(
            vec![
                RepositoryOperation::Rebase {
                    edit_stopped: true,
                    split: Some(RebaseSplitStatus {
                        preparing: true,
                        part_count: 2,
                        tree_matches: false,
                    }),
                },
                RepositoryOperation::Revert { no_commit: true },
            ],
            true,
        );
        assert!(status.rebase_in_progress);
        assert!(status.rebase_edit_stopped);
        assert!(status.rebase_split.as_ref().unwrap().preparing);
        assert_eq!(status.history_operation.as_deref(), Some("revert"));
        assert!(status.history_no_commit);
        assert!(status.bisect_in_progress);
        let wire = serde_json::to_value(&status).unwrap();
        assert_eq!(wire["operations"][0]["kind"], "rebase");
        assert_eq!(wire["operations"][0]["editStopped"], true);
        assert_eq!(wire["operations"][0]["split"]["partCount"], 2);
        assert_eq!(wire["operations"][1]["noCommit"], true);
        let idle = RepositoryStatus::with_operations(Vec::new(), false);
        assert!(idle.operations.as_ref().unwrap().is_empty());
        assert!(!idle.merge_in_progress && !idle.rebase_in_progress && !idle.bisect_in_progress);
    }

    #[test]
    fn repository_operation_replay_markers_keep_legacy_precedence() {
        let repository = TestRepository::new();
        repository.write("file.txt", "original\n");
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "Original"]);
        repository.write(".git/CHERRY_PICK_HEAD", "a".repeat(40).as_str());
        repository.write(".git/REVERT_HEAD", "b".repeat(40).as_str());
        let status = read_status(&repository.path).unwrap();
        assert_eq!(status.history_operation.as_deref(), Some("cherry-pick"));
        assert!(matches!(
            status.operations.as_deref(),
            Some([RepositoryOperation::CherryPick { no_commit: false }])
        ));
    }

    impl TestRepository {
        fn git(&self, args: &[&str]) {
            let output = Command::new("git")
                .arg("-C")
                .arg(&self.path)
                .args(args)
                .output()
                .expect("run Git in test repository");
            assert!(
                output.status.success(),
                "git {args:?} failed: {}",
                String::from_utf8_lossy(&output.stderr)
            );
        }

        fn write(&self, path: &str, content: &str) {
            fs::write(self.path.join(path), content).expect("write fixture file");
        }

        /// Returns stdout without asserting success, so probes such as
        /// `symbolic-ref -q` can report an empty answer.
        fn git_output(&self, args: &[&str]) -> String {
            let output = Command::new("git")
                .arg("-C")
                .arg(&self.path)
                .args(args)
                .output()
                .expect("run Git in test repository");
            String::from_utf8(output.stdout).expect("UTF-8 Git output")
        }
    }

    #[cfg(unix)]
    #[test]
    fn lfs_read_budgets_settle_with_stalled_git_helpers() {
        use std::os::unix::fs::PermissionsExt;
        const MODE: &str = "GIT_KHRONOS_OWNED_SLOW_LFS_MODE";
        const MARKER: &str = "GIT_KHRONOS_OWNED_SLOW_LFS_MARKER";
        const REAL_GIT: &str = "GIT_KHRONOS_OWNED_SLOW_LFS_REAL_GIT";
        if let Ok(mode) = std::env::var(MODE) {
            let repository = TestRepository::new();
            repository.git(&["config", "filter.lfs.process", "git-lfs filter-process"]);
            if mode == "deferred-startup-version" {
                repository.git(&["commit", "--allow-empty", "-m", "restore fixture"]);
                let marker = PathBuf::from(std::env::var_os(MARKER).unwrap());
                let startup = snapshot_with_limits_startup_and_checkpoint_visibility(
                    &repository.path,
                    80,
                    100,
                    false,
                    true,
                )
                .unwrap();
                assert_eq!(startup.status.files_unscanned, Some(true));
                assert!(startup.lfs.enabled && !startup.lfs.available);
                assert_eq!(startup.lfs.enablement_unknown, None);
                assert_eq!(startup.lfs.availability_unchecked, Some(true));
                assert_eq!(startup.lfs.version, None);
                assert_eq!(
                    (startup.lfs.tracked_files, startup.lfs.pointer_files),
                    (None, None)
                );
                assert!(!marker.exists(), "saved startup ran git lfs version");

                let ordinary = snapshot_with_limits_startup(&repository.path, 80, 100).unwrap();
                assert!(ordinary.lfs.enabled && ordinary.lfs.available);
                assert_eq!(ordinary.lfs.availability_unchecked, None);
                assert!(
                    serde_json::to_value(&ordinary.lfs)
                        .unwrap()
                        .get("availabilityUnchecked")
                        .is_none()
                );
                assert_eq!(fs::read_to_string(&marker).unwrap(), "version\n");
                fs::remove_file(&marker).unwrap();

                // Avoid the intentionally stalled inventory in this fixture;
                // only the executable check matters for this assertion.
                repository.git(&["config", "--unset", "filter.lfs.process"]);
                let checkout = StartupCheckout {
                    head_oid: startup.head_oid.expect("committed fixture"),
                    branch: startup.status.branch,
                };
                let hydrated =
                    metadata_for_startup_checkout(&repository.path, 80, false, &checkout).unwrap();
                assert!(hydrated.lfs.available && hydrated.lfs.version.is_some());
                assert_eq!(hydrated.lfs.availability_unchecked, None);
                assert_eq!(fs::read_to_string(&marker).unwrap(), "version\n");
                fs::remove_file(&marker).unwrap();

                let bundled =
                    snapshot_with_initial_file_status(&repository.path, 80, 100, false).unwrap();
                assert!(bundled.lfs.available && bundled.lfs.version.is_some());
                assert_eq!(bundled.lfs.availability_unchecked, None);
                assert_eq!(fs::read_to_string(&marker).unwrap(), "version\n");
                return;
            }
            if mode == "snapshot-attributes" {
                repository.git(&["config", "--unset", "filter.lfs.process"]);
                let startup = read_lfs_info(&repository.path, false);
                assert!(
                    startup.available
                        && !startup.enabled
                        && startup.enablement_unknown == Some(true)
                );
                assert!(!Path::new(&std::env::var_os(MARKER).unwrap()).exists());
                let info = git_cancellation::inspect_within(Duration::from_millis(900), || {
                    read_lfs_info(&repository.path, true)
                });
                assert!(!info.enabled);
                assert_eq!(info.enablement_unknown, Some(true));
                assert!(info.available && info.version.is_some());
                assert_eq!((info.tracked_files, info.pointer_files), (None, None));
                assert_eq!(
                    fs::read_to_string(std::env::var_os(MARKER).unwrap()).unwrap(),
                    "snapshot-attributes\n",
                );
                return;
            }
            let started = std::time::Instant::now();
            if mode == "startup" {
                let info = snapshot_with_limits_startup(&repository.path, 80, 100)
                    .unwrap()
                    .lfs;
                assert!(info.enabled && info.available);
                assert!(
                    info.version
                        .as_deref()
                        .is_some_and(|value| value.starts_with("git-lfs/"))
                );
                assert_eq!((info.tracked_files, info.pointer_files), (None, None));
                assert!(!Path::new(&std::env::var_os(MARKER).unwrap()).exists());
                return;
            }
            let deadline = |mode: &str| match mode {
                "objects" => Some((
                    "object scan exceeded",
                    lfs_objects(&repository.path).map(|_| ()),
                )),
                "objects-version" => {
                    Some(("version check", lfs_objects(&repository.path).map(|_| ())))
                }
                "attributes" => Some((
                    "attribute inspection",
                    lfs_file_attributes(&repository.path, "fixture.bin").map(|_| ()),
                )),
                "tracking" => Some((
                    "tracking rules",
                    lfs_tracking_rules(&repository.path).map(|_| ()),
                )),
                _ => None,
            };
            if let Some((operation, result)) =
                git_cancellation::inspect_within(Duration::from_millis(900), || deadline(&mode))
            {
                let error = result.expect_err("a held diagnostic cannot publish partial results");
                assert_eq!(error.kind, "gitInspectionTimeout");
                assert!(error.message.contains(operation));
                assert!(started.elapsed() < Duration::from_secs(4));
                let pid = fs::read_to_string(std::env::var_os(MARKER).unwrap()).unwrap();
                let pid = pid.trim().parse::<u32>().expect("owned Git LFS helper PID");
                #[cfg(target_os = "linux")]
                {
                    // SIGKILL is asynchronous: the group leader can be
                    // reaped before a descendant is scheduled to exit.
                    // This bound is shorter than the fixture's 8 s sleep,
                    // so an un-killed helper still fails the test.
                    let stat_path = format!("/proc/{pid}/stat");
                    let exited_by = std::time::Instant::now() + Duration::from_secs(1);
                    loop {
                        let stat = match fs::read_to_string(&stat_path) {
                            Ok(stat) => stat,
                            // procfs can also return ESRCH if the helper exits
                            // after its stat file is opened but before it is read.
                            Err(error)
                                if error.kind() == std::io::ErrorKind::NotFound
                                    || error.raw_os_error()
                                        == Some(rustix::io::Errno::SRCH.raw_os_error()) =>
                            {
                                break;
                            }
                            Err(error) => panic!("cannot read owned helper {pid} state: {error}"),
                        };
                        let state = stat
                            .rsplit_once(") ")
                            .and_then(|(_, tail)| tail.split_whitespace().next())
                            .expect("owned Git LFS helper state");
                        if matches!(state, "Z" | "X") {
                            break;
                        }
                        assert!(
                            std::time::Instant::now() < exited_by,
                            "helper {pid} still running after cancellation: {state:?}"
                        );
                        std::thread::sleep(Duration::from_millis(10));
                    }
                }
                #[cfg(not(target_os = "linux"))]
                assert!(pid > 1);
                return;
            }
            let info = read_lfs_info(&repository.path, true);
            assert!(started.elapsed() < Duration::from_secs(6));
            assert!(info.enabled);
            assert_eq!(info.available, mode == "listing");
            assert_eq!(info.tracked_files, None);
            assert_eq!(info.pointer_files, None);
            assert_eq!(
                fs::read_to_string(std::env::var_os(MARKER).unwrap()).unwrap(),
                format!("{mode}\n"),
            );
            return;
        }
        let fixture = TestRepository::new();
        let bin = fixture.path.join("bin");
        fs::create_dir(&bin).unwrap();
        let helper = bin.join("git-lfs");
        fs::write(
            &helper,
            r#"#!/bin/sh
case "$1" in
  version)
    if [ "$GIT_KHRONOS_OWNED_SLOW_LFS_MODE" = deferred-startup-version ]; then
        printf 'version\n' >"$GIT_KHRONOS_OWNED_SLOW_LFS_MARKER"
    fi
    if [ "$GIT_KHRONOS_OWNED_SLOW_LFS_MODE" = objects-version ]; then
        printf '%s\n' "$$" >"$GIT_KHRONOS_OWNED_SLOW_LFS_MARKER"
        exec sleep 8
    fi
    if [ "$GIT_KHRONOS_OWNED_SLOW_LFS_MODE" = version ]; then
        printf 'version\n' >"$GIT_KHRONOS_OWNED_SLOW_LFS_MARKER"
        sleep 8
    fi
    printf 'git-lfs/3.7.1 fixture\n'
    ;;
  ls-files)
    if [ "$GIT_KHRONOS_OWNED_SLOW_LFS_MODE" = objects ]; then
        printf '%s\n' "$$" >"$GIT_KHRONOS_OWNED_SLOW_LFS_MARKER"
        printf '{"files":null}\n'
        exec sleep 8
    fi
    printf 'listing\n' >"$GIT_KHRONOS_OWNED_SLOW_LFS_MARKER"
    sleep 8
    printf '{"files":null}\n'
    ;;
  track)
    printf '%s\n' "$$" >"$GIT_KHRONOS_OWNED_SLOW_LFS_MARKER"
    printf '{"patterns":[]}\n'
    exec sleep 8
    ;;
  *) exit 1 ;;
esac
"#,
        )
        .unwrap();
        fs::set_permissions(&helper, fs::Permissions::from_mode(0o700)).unwrap();
        let wrapper = bin.join("git");
        fs::write(
            &wrapper,
            r#"#!/bin/sh
if [ "$3" = grep ] && [ "$7" = filter=lfs ] && [ "$GIT_KHRONOS_OWNED_SLOW_LFS_MODE" = snapshot-attributes ]; then
    printf 'snapshot-attributes\n' >"$GIT_KHRONOS_OWNED_SLOW_LFS_MARKER"
    exec sleep 8
fi
if [ "$3" = check-attr ] && [ "$GIT_KHRONOS_OWNED_SLOW_LFS_MODE" = attributes ]; then
    printf '%s\n' "$$" >"$GIT_KHRONOS_OWNED_SLOW_LFS_MARKER"
    printf 'fixture.bin\000filter\000lfs\000'
    exec sleep 8
fi
exec "$GIT_KHRONOS_OWNED_SLOW_LFS_REAL_GIT" "$@"
"#,
        )
        .unwrap();
        fs::set_permissions(&wrapper, fs::Permissions::from_mode(0o700)).unwrap();
        let original_path = std::env::var_os("PATH").unwrap_or_default();
        let real_git = std::env::split_paths(&original_path)
            .map(|directory| directory.join("git"))
            .find(|candidate| candidate.is_absolute() && candidate.is_file())
            .expect("Git must be available on PATH");
        let path =
            std::env::join_paths(std::iter::once(bin).chain(std::env::split_paths(&original_path)))
                .unwrap();
        let children = [
            "version",
            "listing",
            "startup",
            "deferred-startup-version",
            "snapshot-attributes",
            "objects",
            "objects-version",
            "attributes",
            "tracking",
        ]
        .map(|mode| {
            let child = Command::new(std::env::current_exe().unwrap())
                .args([
                    "--exact",
                    "tests::lfs_read_budgets_settle_with_stalled_git_helpers",
                    "--nocapture",
                ])
                .env("PATH", &path)
                .env(MODE, mode)
                .env(REAL_GIT, &real_git)
                .env(MARKER, fixture.path.join(mode))
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
                .unwrap();
            (mode, child)
        });
        let results = children.map(|(mode, child)| (mode, child.wait_with_output().unwrap()));
        for (mode, result) in results {
            assert!(
                result.status.success(),
                "{}: {}{}",
                mode,
                String::from_utf8_lossy(&result.stdout),
                String::from_utf8_lossy(&result.stderr)
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn lfs_sidebar_counts_real_newline_files_and_ignores_transfer_filters() {
        let repository = TestRepository::new();
        if ensure_lfs_available(&repository.path).is_err() {
            return;
        }
        repository.git(&["config", "core.hooksPath", ".git/hooks"]);
        repository.git(&["lfs", "install", "--local"]);
        repository.git(&["lfs", "track", "*.bin"]);
        let tricky = format!("part\n{} - looks-like-a-record.bin", "0".repeat(64));
        repository.write(&tricky, "materialized first file\n");
        repository.write("ordinary.bin", "materialized second file\n");
        repository.git(&["add", "--", ".gitattributes", &tricky, "ordinary.bin"]);
        repository.git(&["commit", "-m", "Owned LFS fixture"]);
        let pointer = repository.git_output(&["show", "HEAD:ordinary.bin"]);
        repository.write("ordinary.bin", &pointer);
        repository.git(&["config", "lfs.fetchinclude", "nonexistent.bin"]);
        let index = fs::read(repository.path.join(".git/index")).unwrap();
        let info = read_lfs_info(&repository.path, true);
        assert!(info.enabled && info.available);
        assert_eq!(info.tracked_files, Some(2));
        assert_eq!(info.pointer_files, Some(1));
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read_to_string(repository.path.join("ordinary.bin")).unwrap(),
            pointer
        );
    }

    #[test]
    fn reads_bounded_reflog_recovery_entries() {
        let repository = TestRepository::new();
        repository.write("story.txt", "first\n");
        repository.git(&["add", "story.txt"]);
        repository.git(&["commit", "-m", "First recovery point"]);
        repository.write("story.txt", "second\n");
        repository.git(&["commit", "-am", "Second recovery point"]);

        let page = reflog_entries(&repository.path, 1).expect("read reflog");
        assert_eq!(page.entries.len(), 1);
        assert!(page.truncated);
        assert_eq!(page.entries[0].oid.len(), 40);
        assert!(page.entries[0].selector.contains("@{"));
        assert!(page.entries[0].subject.contains("Second recovery point"));
        assert_eq!(page.entries[0].author_name, "Khronos Tester");
        assert_eq!(page.entries[0].author_email, "khronos@example.test");
    }

    #[cfg(unix)]
    #[test]
    fn bounded_command_preserves_complete_bytes_and_original_exit_status() {
        for limit in [3, 10] {
            let mut command = Command::new("sh");
            command
                .args(["-c", "printf abc; printf diagnostic >&2; exit 7"])
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
            configure_process_tree(&mut command);
            let (output, truncated) = run_cancellable_command_with_stdout_limit(
                command,
                &CancellationToken::default(),
                Some(limit),
            )
            .unwrap();
            assert!(!truncated);
            assert_eq!(output.status.code(), Some(7));
            assert_eq!(output.stdout, b"abc");
            assert_eq!(output.stderr, b"diagnostic");
        }
    }

    #[cfg(unix)]
    #[test]
    fn bounded_command_limit_stops_descendants_holding_error_pipes() {
        for limit in [0, 3] {
            let mut command = Command::new("sh");
            command
                .args(["-c", "sleep 20 & printf abcdef; wait"])
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
            configure_process_tree(&mut command);
            let cancellation = CancellationToken::default();
            let worker_cancellation = cancellation.clone();
            let (sender, receiver) = std::sync::mpsc::channel();
            thread::spawn(move || {
                let _ = sender.send(run_cancellable_command_with_stdout_limit(
                    command,
                    &worker_cancellation,
                    Some(limit),
                ));
            });
            let result = receiver.recv_timeout(Duration::from_secs(2));
            if result.is_err() {
                cancellation.cancel();
                let _ = receiver.recv_timeout(Duration::from_secs(2));
            }
            let (output, truncated) = result
                .expect("the size refusal must stop inherited pipe holders promptly")
                .unwrap();
            assert!(truncated);
            assert_eq!(output.stdout, &b"abcdef"[..limit]);
        }
    }

    #[cfg(unix)]
    #[test]
    fn bounded_command_remains_cancellable_after_parent_exit() {
        let repository = TestRepository::new();
        let marker = repository.path.join("bounded-child-started");
        let mut command = Command::new("sh");
        command
            .args(["-c", "sleep 20 & echo started > \"$1\"; exit 0", "git-test"])
            .arg(&marker)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        configure_process_tree(&mut command);
        let cancellation = CancellationToken::default();
        let worker_cancellation = cancellation.clone();
        let (sender, receiver) = std::sync::mpsc::channel();
        thread::spawn(move || {
            let _ = sender.send(run_cancellable_command_with_stdout_limit(
                command,
                &worker_cancellation,
                Some(1024),
            ));
        });
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        while !marker.exists() && std::time::Instant::now() < deadline {
            thread::sleep(Duration::from_millis(10));
        }
        cancellation.cancel();
        let error = receiver
            .recv_timeout(Duration::from_secs(2))
            .expect("bounded capture must remain cancellable while descendants hold pipes")
            .unwrap_err();
        assert_eq!(error.kind, "operationCancelled");
        assert!(marker.exists());
    }

    #[cfg(unix)]
    #[test]
    fn cancellation_stops_a_command_and_its_child_process_group() {
        let repository = TestRepository::new();
        let marker = repository.path.join("child-started");
        let mut command = Command::new("sh");
        command
            .args(["-c", "sleep 20 & echo started > \"$1\"; wait", "git-test"])
            .arg(marker.as_os_str())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        configure_process_tree(&mut command);

        let cancellation = CancellationToken::default();
        let worker_cancellation = cancellation.clone();
        let (sender, receiver) = std::sync::mpsc::channel();
        thread::spawn(move || {
            let _ = sender.send(run_cancellable_command(command, &worker_cancellation));
        });

        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        while !marker.exists() && std::time::Instant::now() < deadline {
            thread::sleep(Duration::from_millis(10));
        }
        cancellation.cancel();

        let error = receiver
            .recv_timeout(Duration::from_secs(2))
            .expect("the process tree should stop promptly after cancellation")
            .expect_err("a canceled command should return a cancellation error");
        assert_eq!(error.kind, "operationCancelled");
        assert!(
            marker.exists(),
            "the descendant process should have started"
        );
    }

    impl Drop for TestRepository {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    #[test]
    fn omits_remote_default_branch_aliases_from_branch_locations() {
        let repository = TestRepository::new();
        repository.write("story.txt", "first\n");
        repository.git(&["add", "story.txt"]);
        repository.git(&["commit", "-m", "First commit"]);
        repository.git(&["update-ref", "refs/remotes/origin/main", "HEAD"]);
        repository.git(&[
            "symbolic-ref",
            "refs/remotes/origin/HEAD",
            "refs/remotes/origin/main",
        ]);

        let data = snapshot(&repository.path).expect("read repository with remote alias");

        assert!(
            data.branches
                .iter()
                .any(|branch| branch.name == "origin/main")
        );
        assert!(!data.branches.iter().any(|branch| branch.name == "origin"));
        assert!(
            data.commits
                .iter()
                .flat_map(|commit| &commit.decorations)
                .any(|decoration| decoration == "origin/main")
        );
        assert!(
            !data
                .commits
                .iter()
                .flat_map(|commit| &commit.decorations)
                .any(|decoration| decoration == "origin")
        );
    }

    #[test]
    fn parses_git_versions() {
        assert_eq!(
            parse_git_version(b"git version 2.53.0\n"),
            Some("2.53.0".into())
        );
        assert!(version_at_least("2.53.0", MINIMUM_GIT_VERSION));
        assert!(version_at_least("2.39.0.windows.1", MINIMUM_GIT_VERSION));
        assert!(!version_at_least("2.38.9", MINIMUM_GIT_VERSION));
    }

    #[test]
    fn locates_reftable_stacks_for_main_and_linked_checkouts() {
        let fixture = TestRepository::new();
        let root = fixture.path.join("reftable");
        let linked = fixture.path.join("linked");
        let output = Command::new("git")
            .args(["init", "-q", "-b", "main", "--ref-format=reftable"])
            .arg(&root)
            .output()
            .unwrap();
        if !output.status.success()
            && String::from_utf8_lossy(&output.stderr).contains("unknown option")
        {
            return; // Git 2.39 still supports file-backed repositories.
        }
        ensure_success("initialize reftable fixture", &output).unwrap();
        for args in [
            &[
                "-c",
                "user.name=Fixture",
                "-c",
                "user.email=fixture@example.invalid",
                "-c",
                "commit.gpgsign=false",
                "commit",
                "--allow-empty",
                "-qm",
                "Initial",
            ][..],
            &["worktree", "add", "-qb", "topic", linked.to_str().unwrap()][..],
        ] {
            ensure_success("prepare reftable fixture", &run_git(&root, args).unwrap()).unwrap();
        }
        let common = root.join(".git/reftable").canonicalize().unwrap();
        let private = root
            .join(".git/worktrees/linked/reftable")
            .canonicalize()
            .unwrap();
        let main_paths = repository_watch_paths(&root).unwrap();
        let linked_paths = repository_watch_paths(&linked).unwrap();
        assert!(main_paths.non_recursive.contains(&common));
        assert!(linked_paths.non_recursive.contains(&common));
        assert!(linked_paths.non_recursive.contains(&private));
        assert_eq!(
            linked_paths
                .non_recursive
                .iter()
                .collect::<HashSet<_>>()
                .len(),
            linked_paths.non_recursive.len()
        );
        assert!(
            linked_paths
                .recursive
                .iter()
                .all(|path| !path.ends_with("objects"))
        );
    }

    #[cfg(unix)]
    #[test]
    fn locates_distinct_linked_metadata_roots_with_literal_line_breaks() {
        let repository = TestRepository::new();
        let root = repository.path.join("main\ncheckout");
        let linked = repository.path.join("linked checkout");
        fs::create_dir(&root).unwrap();
        run_mutation(&root, &["init", "-b", "main"], "init fixture").unwrap();
        run_mutation(
            &root,
            &[
                "-c",
                "user.name=Fixture",
                "-c",
                "user.email=fixture@example.invalid",
                "-c",
                "commit.gpgsign=false",
                "commit",
                "--allow-empty",
                "-m",
                "Fixture",
            ],
            "commit fixture",
        )
        .unwrap();
        run_mutation(
            &root,
            &["worktree", "add", "--detach", linked.to_str().unwrap()],
            "create linked fixture",
        )
        .unwrap();
        let common = root.join(".git").canonicalize().unwrap();
        let oracle = run_git(&linked, &["rev-parse", "--absolute-git-dir"]).unwrap();
        let private = git_absolute_path(&oracle.stdout).unwrap().to_path_buf();
        assert_ne!(private, common);
        let watch = repository_watch_paths(&linked).unwrap();
        assert_eq!(watch.non_recursive, [private, common.clone()]);
        assert_eq!(
            watch.recursive,
            [common.join("refs"), common.join("worktrees")]
        );
    }

    #[test]
    fn locates_repository_metadata_without_scanning_the_working_tree() {
        let repository = TestRepository::new();
        let paths = repository_watch_paths(&repository.path).expect("locate metadata paths");
        assert_eq!(paths.non_recursive, vec![repository.path.join(".git")]);
        assert_eq!(paths.recursive, vec![repository.path.join(".git/refs")]);
        assert!(
            paths
                .non_recursive
                .iter()
                .chain(&paths.recursive)
                .all(|path| path.is_dir())
        );
        assert!(
            paths
                .recursive
                .iter()
                .all(|path| path.file_name().is_none_or(|name| name != "objects"))
        );
    }

    #[test]
    fn reports_when_more_commit_history_is_available() {
        let repository = TestRepository::new();
        for index in 1..=3 {
            repository.write("history.txt", &format!("revision {index}\n"));
            repository.git(&["add", "history.txt"]);
            repository.git(&["commit", "-m", &format!("Revision {index}")]);
        }

        let limited = snapshot_with_commit_limit(&repository.path, 2)
            .expect("read a limited repository snapshot");
        assert_eq!(limited.commits.len(), 2);
        assert!(limited.history_truncated);

        let complete = snapshot_with_commit_limit(&repository.path, 3)
            .expect("read the complete repository snapshot");
        assert_eq!(complete.commits.len(), 3);
        assert!(!complete.history_truncated);

        let page = commit_history_page(&repository.path, 2, 2)
            .expect("read only the next commit history page");
        assert_eq!(page.commits.len(), 1);
        assert_eq!(page.commits[0].subject, "Revision 1");
        assert!(!page.history_truncated);
    }

    #[test]
    fn checkpoint_refs_do_not_enter_commit_history() {
        let repository = TestRepository::new();
        for index in 1..=3 {
            repository.write("history.txt", &format!("revision {index}\n"));
            repository.git(&["add", "history.txt"]);
            let date = format!("2020-01-01T00:0{index}:00+0000");
            let output = Command::new("git")
                .arg("-C")
                .arg(&repository.path)
                .args(["commit", "-m", &format!("Revision {index}")])
                .env("GIT_AUTHOR_DATE", &date)
                .env("GIT_COMMITTER_DATE", &date)
                .output()
                .expect("create dated history commit");
            ensure_success("create dated history commit", &output).expect("commit created");
        }
        let checkpoint = run_git(
            &repository.path,
            &[
                "commit-tree",
                "HEAD^{tree}",
                "-p",
                "HEAD",
                "-m",
                "copilot checkpoint: private",
            ],
        )
        .expect("create checkpoint-only commit");
        ensure_success("create checkpoint-only commit", &checkpoint).expect("commit created");
        let checkpoint_oid = String::from_utf8(checkpoint.stdout).expect("checkpoint oid");
        let checkpoint_oid = checkpoint_oid.trim();
        let private_ref = "refs/copilot/checkpoints/session/00000000000000000001/checkpoint";
        let shared_ref = "refs/copilot/checkpoints/session/00000000000000000002/checkpoint";
        repository.git(&["update-ref", private_ref, checkpoint_oid]);
        repository.git(&["update-ref", shared_ref, "HEAD"]);
        repository.git(&["update-ref", "refs/custom/marker", "HEAD~1"]);
        repository.git(&["update-ref", "refs/remotes/origin/main", "HEAD"]);
        repository.git(&["tag", "-a", "v1", "-m", "Release", "HEAD~1"]);

        let expected = vec!["Revision 3", "Revision 2", "Revision 1"];
        let check = |commits: &[CommitSummary]| {
            assert_eq!(
                commits
                    .iter()
                    .map(|commit| commit.subject.as_str())
                    .collect::<Vec<_>>(),
                expected
            );
            assert!(commits.iter().all(|commit| commit.oid != checkpoint_oid));
            assert!(
                commits
                    .iter()
                    .flat_map(|commit| &commit.decorations)
                    .all(|decoration| !decoration.starts_with("refs/copilot/checkpoints/"))
            );
            let decorations = commits
                .iter()
                .flat_map(|commit| &commit.decorations)
                .collect::<Vec<_>>();
            for reference in [
                "HEAD -> main",
                "origin/main",
                "tag: v1",
                "refs/custom/marker",
            ] {
                assert!(
                    decorations
                        .iter()
                        .any(|decoration| *decoration == reference)
                );
            }
        };

        for packed in [false, true] {
            if packed {
                repository.git(&["pack-refs", "--all", "--prune"]);
            }
            for data in [
                snapshot_with_commit_limit(&repository.path, 3),
                snapshot_with_limits_fast(&repository.path, 3, 100),
                snapshot_with_limits_startup(&repository.path, 3, 100),
            ] {
                let data = data.expect("read snapshot without checkpoints");
                check(&data.commits);
                assert!(!data.history_truncated);
            }
            let initial = read_commits(&repository.path, 1).expect("read first history row");
            let page = commit_history_page(&repository.path, 1, 2).expect("read remaining history");
            assert!(!page.history_truncated);
            let mut paged = initial.clone();
            paged.extend(page.commits);
            check(&paged);

            for initial_count in [0, 1] {
                for use_git in [false, true] {
                    let mut cursor = CommitHistoryCursor::default();
                    cursor
                        .reset(&repository.path, &initial[..initial_count])
                        .expect("reset incremental history");
                    if use_git {
                        cursor.walk = None;
                        cursor
                            .reset_git_frontier(&repository.path, &initial[..initial_count])
                            .expect("prepare Git fallback history");
                    }
                    let mut commits = initial[..initial_count].to_vec();
                    loop {
                        let page = cursor
                            .next_page(&repository.path, 1)
                            .expect("read incremental page");
                        commits.extend(page.commits);
                        if !page.history_truncated {
                            break;
                        }
                    }
                    check(&commits);
                }
            }
            let shown_initial = read_commits_with_checkpoint_visibility(&repository.path, 1, true)
                .expect("read checkpoints when enabled");
            assert_eq!(shown_initial[0].oid, checkpoint_oid);
            for data in [
                snapshot_with_limits_fast_and_checkpoint_visibility(&repository.path, 4, 100, true),
                snapshot_with_limits_startup_and_checkpoint_visibility(
                    &repository.path,
                    4,
                    100,
                    true,
                    false,
                ),
            ] {
                let data = data.expect("read snapshot with checkpoints");
                assert_eq!(data.commits.len(), 4);
                assert!(!data.history_truncated);
                assert!(data.commits.iter().any(|commit| {
                    commit.oid == checkpoint_oid
                        && commit
                            .decorations
                            .iter()
                            .any(|refname| refname == private_ref)
                }));
                assert!(data.commits.iter().any(|commit| {
                    commit.subject == "Revision 3"
                        && commit
                            .decorations
                            .iter()
                            .any(|refname| refname == shared_ref)
                }));
            }
            for use_git in [false, true] {
                let mut cursor = CommitHistoryCursor::default();
                cursor
                    .reset_with_checkpoint_visibility(&repository.path, &shown_initial, true)
                    .expect("enable checkpoints in incremental history");
                if use_git {
                    cursor.walk = None;
                    cursor
                        .reset_git_frontier(&repository.path, &shown_initial)
                        .expect("prepare enabled Git fallback history");
                }
                let mut commits = shown_initial.clone();
                loop {
                    let page = cursor
                        .next_page(&repository.path, 1)
                        .expect("read visible history");
                    commits.extend(page.commits);
                    if !page.history_truncated {
                        break;
                    }
                }
                assert_eq!(commits.len(), 4);
                assert!(commits.iter().any(|commit| {
                    commit.subject == "Revision 3"
                        && commit
                            .decorations
                            .iter()
                            .any(|refname| refname == shared_ref)
                }));
                cursor
                    .reset(&repository.path, &initial)
                    .expect("hide checkpoints again");
                let page = cursor
                    .next_page(&repository.path, 10)
                    .expect("read hidden history");
                let mut commits = initial.clone();
                commits.extend(page.commits);
                check(&commits);
            }
            // Hidden recovery refs and their objects must remain intact.
            repository.git(&["rev-parse", "--verify", private_ref]);
        }

        repository.git(&["branch", "recovered-work", checkpoint_oid]);
        let recovered = read_commits(&repository.path, 10).expect("read recovered checkpoint");
        let recovered = recovered
            .iter()
            .find(|commit| commit.oid == checkpoint_oid)
            .expect("branch-reachable checkpoint commit stays visible");
        assert_eq!(recovered.subject, "copilot checkpoint: private");
        assert_eq!(recovered.decorations, vec!["recovered-work"]);
    }

    #[test]
    fn checkpoint_names_do_not_alias_local_or_remote_branches() {
        let repository = TestRepository::new();
        repository.write("history.txt", "root\n");
        repository.git(&["add", "history.txt"]);
        repository.git(&["commit", "-m", "Root"]);

        let checkpoint = "refs/copilot/checkpoints/session/one";
        let local = format!("refs/heads/{checkpoint}");
        let remote = format!("refs/remotes/{checkpoint}");
        repository.git(&["branch", checkpoint, "HEAD"]);
        repository.git(&["update-ref", &remote, "HEAD"]);

        let check = |commits: &[CommitSummary], show_checkpoints: bool| {
            let decorations = &commits
                .iter()
                .find(|commit| commit.subject == "Root")
                .expect("root commit remains visible")
                .decorations;
            assert!(decorations.contains(&local));
            assert!(decorations.contains(&remote));
            assert_eq!(
                decorations
                    .iter()
                    .filter(|name| *name == checkpoint)
                    .count(),
                usize::from(show_checkpoints)
            );
        };
        check(
            &snapshot_with_limits_fast(&repository.path, 10, 100)
                .expect("read branch names without a checkpoint")
                .commits,
            false,
        );

        repository.git(&["update-ref", checkpoint, "HEAD"]);
        for packed in [false, true] {
            if packed {
                repository.git(&["pack-refs", "--all", "--prune"]);
            }
            for show in [false, true] {
                let initial = snapshot_with_limits_fast_and_checkpoint_visibility(
                    &repository.path,
                    10,
                    100,
                    show,
                )
                .expect("read unambiguous checkpoint history");
                check(&initial.commits, show);
                for use_git in [false, true] {
                    let mut cursor = CommitHistoryCursor::default();
                    cursor
                        .reset_with_checkpoint_visibility(&repository.path, &[], show)
                        .expect("prepare unambiguous incremental history");
                    if use_git {
                        cursor.walk = None;
                        cursor
                            .reset_git_frontier(&repository.path, &[])
                            .expect("prepare unambiguous Git fallback history");
                    }
                    let page = cursor
                        .next_page(&repository.path, 10)
                        .expect("read unambiguous history page");
                    check(&page.commits, show);
                }
            }
        }

        repository.git(&["symbolic-ref", "HEAD", &local]);
        let current = snapshot_with_limits_fast(&repository.path, 10, 100)
            .expect("read an ambiguous current branch");
        assert!(
            current.commits[0]
                .decorations
                .contains(&format!("HEAD -> {local}"))
        );
        assert!(!current.commits[0].decorations.contains(&checkpoint.into()));
    }

    #[test]
    fn deletes_only_reviewed_checkpoint_refs_with_an_exact_lease() {
        let repository = TestRepository::new();
        repository.write("history.txt", "root\n");
        repository.git(&["add", "history.txt"]);
        repository.git(&["commit", "-m", "Root"]);
        repository.write("history.txt", "next\n");
        repository.git(&["commit", "-am", "Next"]);
        let oid = |revision: &str| {
            let output = run_git(&repository.path, &["rev-parse", revision]).expect("read oid");
            ensure_success("read oid", &output).expect("oid exists");
            String::from_utf8(output.stdout)
                .expect("oid as text")
                .trim()
                .to_owned()
        };
        let old = oid("HEAD~1");
        let head = oid("HEAD");
        let checkpoint = "refs/copilot/checkpoints/session/one";
        let sibling = "refs/copilot/checkpoints/session/two";
        repository.git(&["update-ref", checkpoint, &old]);
        repository.git(&["update-ref", sibling, &head]);

        assert_eq!(
            delete_checkpoint_reference(&repository.path, "refs/heads/main", &head)
                .expect_err("cannot delete a branch as a checkpoint")
                .kind,
            "invalidCheckpointReference"
        );
        assert_eq!(
            delete_checkpoint_reference(
                &repository.path,
                "refs/copilot/checkpoints/../main",
                &head
            )
            .expect_err("reject invalid checkpoint names")
            .kind,
            "invalidCheckpointReference"
        );
        assert_eq!(
            delete_checkpoint_reference(&repository.path, checkpoint, &"0".repeat(40))
                .expect_err("reject an empty lease")
                .kind,
            "invalidCommit"
        );
        assert_eq!(
            delete_checkpoint_reference(&repository.path, checkpoint, &head)
                .expect_err("reject a moved checkpoint")
                .kind,
            "checkpointChanged"
        );
        assert_eq!(oid(checkpoint), old);
        assert_eq!(oid("refs/heads/main"), head);

        repository.git(&["pack-refs", "--all", "--prune"]);
        delete_checkpoint_reference(&repository.path, checkpoint, &old)
            .expect("delete the reviewed packed checkpoint");
        assert_eq!(
            delete_checkpoint_reference(&repository.path, checkpoint, &old)
                .expect_err("a missing checkpoint is not a successful deletion")
                .kind,
            "checkpointChanged"
        );
        assert_eq!(oid(sibling), head);
        assert_eq!(oid("refs/heads/main"), head);
        repository.git(&["cat-file", "-e", &old]);

        let loose = "refs/copilot/checkpoints/session/loose";
        repository.git(&["update-ref", loose, &head]);
        delete_checkpoint_reference(&repository.path, loose, &head)
            .expect("delete the reviewed loose checkpoint");
        assert_eq!(oid(sibling), head);

        let symbolic = "refs/copilot/checkpoints/session/symbolic";
        repository.git(&["symbolic-ref", symbolic, "refs/heads/main"]);
        delete_checkpoint_reference(&repository.path, symbolic, &head)
            .expect("delete the checkpoint symbolic ref without dereferencing it");
        let missing = run_git(
            &repository.path,
            &["show-ref", "--verify", "--quiet", symbolic],
        )
        .expect("check deleted symbolic ref");
        assert!(!missing.status.success());
        assert_eq!(oid("refs/heads/main"), head);
        assert_eq!(oid(sibling), head);
    }

    #[test]
    fn deletes_reviewed_checkpoint_in_sha256_repository() {
        let parent = TestRepository::new();
        let path = parent.path.join("sha256");
        fs::create_dir(&path).expect("create SHA-256 fixture directory");
        let repository = TestRepository { path };
        repository.git(&["init", "--object-format=sha256", "-b", "main"]);
        repository.git(&["config", "user.name", "Khronos Tester"]);
        repository.git(&["config", "user.email", "khronos@example.test"]);
        repository.write("history.txt", "root\n");
        repository.git(&["add", "history.txt"]);
        repository.git(&["commit", "-m", "Root"]);
        let output = run_git(&repository.path, &["rev-parse", "HEAD"]).expect("read SHA-256 oid");
        ensure_success("read SHA-256 oid", &output).expect("oid exists");
        let oid = String::from_utf8(output.stdout).expect("oid as text");
        let oid = oid.trim();
        assert_eq!(oid.len(), 64);
        let reference = "refs/copilot/checkpoints/sha256/one";
        repository.git(&["update-ref", reference, oid]);
        delete_checkpoint_reference(&repository.path, reference, oid)
            .expect("delete checkpoint with a SHA-256 lease");
        let missing = run_git(
            &repository.path,
            &["show-ref", "--verify", "--quiet", reference],
        )
        .expect("check deleted checkpoint");
        assert!(!missing.status.success());
        repository.git(&["cat-file", "-e", oid]);
    }

    #[test]
    fn history_cursor_reset_reuses_snapshot_stashes_only_for_its_own_page() {
        let repo = TestRepository::new();
        repo.write("tracked", "base");
        repo.git(&["add", "tracked"]);
        repo.git(&["commit", "-m", "base"]);
        repo.write("tracked", "stashed");
        repo.git(&["stash", "push", "-m", "saved"]);
        // Preserve the merge object as a normal branch after its stash is
        // dropped, so different stash identities yield observable histories.
        repo.git(&["branch", "keep", "refs/stash"]);
        let sampled = snapshot_with_limits_startup(&repo.path, 0, 1).unwrap();
        let oid = sampled.stashes[0].oid.clone();
        let index_parent = repo.git_output(&["rev-parse", "keep^2"]).trim().to_owned();
        repo.git(&["stash", "drop"]);
        let mut cursor = CommitHistoryCursor::default();
        cursor
            .reset_from_snapshot(&repo.path, &sampled, false)
            .unwrap();
        let first = cursor.next_page(&repo.path, 20).unwrap();
        assert_eq!(
            first
                .commits
                .iter()
                .find(|c| c.oid == oid)
                .unwrap()
                .parents
                .len(),
            1
        );
        assert!(!first.commits.iter().any(|c| c.oid == index_parent));

        // Independent resets must not retain old snapshot entries.
        cursor.reset(&repo.path, &[]).unwrap();
        let live = cursor.next_page(&repo.path, 20).unwrap();
        assert_eq!(
            live.commits
                .iter()
                .find(|c| c.oid == oid)
                .unwrap()
                .parents
                .len(),
            2
        );
        assert!(live.commits.iter().any(|c| c.oid == index_parent));
    }

    #[test]
    fn history_cursor_reset_drops_deleted_refs_and_unreachable_commits() {
        let repository = TestRepository::new();
        repository.write("history.txt", "root\n");
        repository.git(&["add", "history.txt"]);
        repository.git(&["commit", "-m", "Root"]);
        repository.git(&["checkout", "-b", "temporary"]);
        repository.write("history.txt", "temporary\n");
        repository.git(&["commit", "-am", "Temporary branch work"]);
        repository.git(&["checkout", "main"]);
        repository.git(&["pack-refs", "--all", "--prune"]);

        let mut cursor = CommitHistoryCursor::default();
        cursor
            .reset(&repository.path, &[])
            .expect("prepare history before deletion");
        repository.git(&["branch", "-D", "temporary"]);
        let initial = read_commits(&repository.path, 1).expect("refresh history after deletion");
        assert_eq!(initial.len(), 1);
        assert_eq!(initial[0].subject, "Root");
        assert_eq!(initial[0].decorations, vec!["HEAD -> main"]);
        cursor
            .reset(&repository.path, &initial)
            .expect("reset history after deletion");
        let page = cursor
            .next_page(&repository.path, 10)
            .expect("read refreshed cursor");
        assert!(page.commits.is_empty());
        assert!(!page.history_truncated);
    }

    #[test]
    fn incrementally_walks_branched_history_without_duplicates() {
        let repository = TestRepository::new();
        for index in 1..=4 {
            repository.write("history.txt", &format!("main revision {index}\n"));
            repository.git(&["add", "history.txt"]);
            repository.git(&["commit", "-m", &format!("Main revision {index}")]);
        }
        repository.git(&["checkout", "-b", "topic", "HEAD~2"]);
        repository.write("topic.txt", "topic revision\n");
        repository.git(&["add", "topic.txt"]);
        repository.git(&["commit", "-m", "Topic revision"]);

        let initial = read_commits(&repository.path, 2).expect("read initial history window");
        let expected = read_commits(&repository.path, 20)
            .expect("read complete fixture history")
            .into_iter()
            .map(|commit| commit.oid)
            .collect::<HashSet<_>>();
        let mut cursor = CommitHistoryCursor::default();
        cursor
            .reset(&repository.path, &initial)
            .expect("initialize incremental history");
        let mut observed = initial
            .iter()
            .map(|commit| commit.oid.clone())
            .collect::<Vec<_>>();

        loop {
            let page = cursor
                .next_page(&repository.path, 2)
                .expect("read incremental history page");
            observed.extend(page.commits.into_iter().map(|commit| commit.oid));
            if !page.history_truncated {
                break;
            }
        }

        assert_eq!(
            observed.iter().collect::<HashSet<_>>().len(),
            observed.len()
        );
        assert_eq!(observed.into_iter().collect::<HashSet<_>>(), expected);
    }

    #[test]
    fn saved_checkout_status_reports_dirty_and_unborn_roots_without_rewriting_index() {
        let fixture = TestRepository::new();
        let root = fixture.path.canonicalize().unwrap();
        let token = CancellationToken::default();
        let initial = inspect_saved_checkout_status(&root, &token).unwrap();
        assert!(initial.unborn && !initial.bare);
        fixture.write("tracked.txt", "original\n");
        fixture.git(&["add", "tracked.txt"]);
        fixture.git(&["commit", "-m", "Saved checkout fixture"]);
        fixture.git(&["checkout", "--detach"]);
        fixture.write("tracked.txt", "staged text\n");
        fixture.git(&["add", "tracked.txt"]);
        fixture.write("tracked.txt", "unstaged text\n");
        fs::create_dir(root.join("untracked")).unwrap();
        fixture.write("untracked/a.txt", "untracked A\n");
        fixture.write("untracked/b.txt", "untracked B\n");
        let index = fs::read(root.join(".git/index")).unwrap();
        let status = inspect_saved_checkout_status(&root, &token).unwrap();
        assert!(!status.bare && !status.unborn && status.branch.is_none());
        assert_eq!(
            (
                status.staged,
                status.unstaged,
                status.untracked,
                status.conflicted
            ),
            (1, 1, 1, 0)
        );
        assert_eq!(fs::read(root.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read_to_string(root.join("tracked.txt")).unwrap(),
            "unstaged text\n"
        );
        assert_eq!(
            inspect_saved_checkout_status(&root.join("untracked"), &token)
                .unwrap_err()
                .kind,
            "savedCheckoutMoved"
        );
        assert_eq!(
            inspect_saved_checkout_status(&root.join("missing"), &token)
                .unwrap_err()
                .kind,
            "pathNotFound"
        );
        token.cancel();
        assert_eq!(
            inspect_saved_checkout_status(&root, &token)
                .unwrap_err()
                .kind,
            "operationCancelled"
        );
    }

    #[test]
    fn saved_checkout_status_reports_bare_head_with_and_without_commits() {
        let fixture = TestRepository::new();
        let root = fixture.path.canonicalize().unwrap();
        let bare = root.join("bare.git");
        fixture.git(&["init", "--bare", "--initial-branch=bare-main", "bare.git"]);
        let token = CancellationToken::default();
        let empty = inspect_saved_checkout_status(&bare, &token).unwrap();
        assert!(empty.bare && empty.unborn);
        assert_eq!(empty.branch.as_deref(), Some("bare-main"));

        fixture.git(&["commit", "--allow-empty", "-m", "Published fixture"]);
        fixture.git(&["push", bare.to_str().unwrap(), "HEAD:refs/heads/bare-main"]);
        let populated = inspect_saved_checkout_status(&bare, &token).unwrap();
        assert!(populated.bare && !populated.unborn);
        assert_eq!(populated.branch.as_deref(), Some("bare-main"));
        assert_eq!(
            (populated.staged, populated.unstaged, populated.untracked),
            (0, 0, 0)
        );
    }

    #[cfg(unix)]
    #[test]
    fn saved_checkout_status_does_not_start_the_configured_fsmonitor_hook() {
        use std::os::unix::fs::PermissionsExt;
        let fixture = TestRepository::new();
        let root = fixture.path.canonicalize().unwrap();
        fixture.git(&["commit", "--allow-empty", "-m", "Initial commit"]);
        let script = root.join(".git/probe-fsmonitor");
        fs::write(&script, "#!/bin/sh\ntouch should-not-run\n").unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o700)).unwrap();
        fixture.git(&["config", "core.fsmonitor", script.to_str().unwrap()]);
        let status = inspect_saved_checkout_status(&root, &CancellationToken::default()).unwrap();
        assert!(status.branch.is_some());
        assert!(!root.join("should-not-run").exists());
    }

    #[test]
    fn incremental_history_honors_shallow_boundaries_with_locally_present_parents() {
        let repository = TestRepository::new();
        for index in 1..=4 {
            repository.write("history.txt", &format!("revision {index}\n"));
            repository.git(&["add", "history.txt"]);
            repository.git(&["commit", "-m", &format!("Revision {index}")]);
        }
        let complete = read_commits(&repository.path, 20).unwrap();
        let boundary = &complete[1].oid;
        fs::write(
            repository.path.join(".git/shallow"),
            format!("{boundary}\n"),
        )
        .unwrap();
        repository.git(&["cat-file", "-e", &complete[3].oid]);
        let expected = read_commits(&repository.path, 20).unwrap();
        assert_eq!(expected.len(), 2);
        assert_eq!(expected[0].shallow_boundary, None);
        assert_eq!(expected[1].shallow_boundary, Some(true));
        assert!(expected[1].parents.is_empty());
        let mut cursor = CommitHistoryCursor::default();
        cursor.reset(&repository.path, &expected[..1]).unwrap();
        assert!(
            cursor.walk.is_some(),
            "Shallow history must retain the in-process walk"
        );
        let page = cursor.next_page(&repository.path, 20).unwrap();
        assert_eq!(
            page.commits.len(),
            1,
            "History crossed the shallow boundary"
        );
        assert_eq!(page.commits[0].oid, *boundary);
        assert_eq!(page.commits[0].shallow_boundary, Some(true));
        assert!(
            page.commits[0].parents.is_empty(),
            "Shallow commit exposed grafted-away parents"
        );
        assert!(!page.history_truncated);
    }

    #[test]
    fn a_legacy_graft_or_branch_named_grafted_is_not_a_shallow_boundary() {
        let repository = TestRepository::new();
        repository.git(&["commit", "--allow-empty", "-m", "Initial commit"]);
        let root = read_commits(&repository.path, 1).unwrap().remove(0).oid;
        repository.git(&["branch", "grafted", &root]);
        repository.write("history.txt", "graft fixture\n");
        repository.git(&["add", "history.txt"]);
        repository.git(&["commit", "-m", "Legacy graft fixture"]);
        let tip = read_commits(&repository.path, 1).unwrap().remove(0).oid;
        fs::write(repository.path.join(".git/info/grafts"), format!("{tip}\n")).unwrap();
        let history = read_commits(&repository.path, 20).unwrap();
        assert!(
            history
                .iter()
                .any(|commit| commit.decorations.iter().any(|dec| dec == "grafted"))
        );
        assert!(
            history
                .iter()
                .all(|commit| commit.shallow_boundary.is_none())
        );
    }

    #[test]
    fn incremental_history_refreshes_shallow_boundaries_in_main_and_linked_worktrees() {
        let repository = TestRepository::new();
        for index in 1..=5 {
            repository.write("history.txt", &format!("revision {index}\n"));
            repository.git(&["add", "history.txt"]);
            repository.git(&["commit", "-m", &format!("Revision {index}")]);
        }
        let complete = read_commits(&repository.path, 20).unwrap();
        let linked = repository.path.join("linked-worktree");
        repository.git(&[
            "worktree",
            "add",
            "--detach",
            linked.to_str().unwrap(),
            "HEAD",
        ]);
        let shallow = repository.path.join(".git/shallow");
        for path in [&repository.path, &linked] {
            let mut cursor = CommitHistoryCursor::default();
            for visible in [1, 2, 4, 5] {
                if visible < 5 {
                    fs::write(&shallow, format!("{}\n", complete[visible - 1].oid)).unwrap();
                } else {
                    fs::remove_file(&shallow).unwrap();
                }
                let expected = read_commits(path, 20).unwrap();
                assert_eq!(expected.len(), visible);
                assert_eq!(
                    expected.last().unwrap().shallow_boundary,
                    (visible < 5).then_some(true)
                );
                cursor.reset(path, &expected[..1]).unwrap();
                assert!(
                    cursor.walk.is_some(),
                    "Valid shallow walks must stay in-process"
                );
                let mut actual = expected[..1].to_vec();
                loop {
                    let page = cursor.next_page(path, 1).unwrap();
                    actual.extend(page.commits);
                    if !page.history_truncated {
                        break;
                    }
                    assert!(
                        actual.len() < expected.len(),
                        "Walk did not stop at its boundary"
                    );
                }
                assert_eq!(
                    serde_json::to_value(&actual).unwrap(),
                    serde_json::to_value(&expected).unwrap(),
                    "History differs from Git at depth {visible} in {}",
                    path.display()
                );
            }
        }
    }

    #[test]
    fn incremental_history_refuses_invalid_shallow_metadata_after_refresh() {
        let repository = TestRepository::new();
        for index in 1..=3 {
            repository.write("history.txt", &format!("revision {index}\n"));
            repository.git(&["add", "history.txt"]);
            repository.git(&["commit", "-m", &format!("Revision {index}")]);
        }
        let complete = read_commits(&repository.path, 20).unwrap();
        let initial = &complete[..1];
        let mut cursor = CommitHistoryCursor::default();
        cursor.reset(&repository.path, initial).unwrap();
        assert!(cursor.walk.is_some());
        fs::write(repository.path.join(".git/shallow"), "invalid object id\n").unwrap();
        let error = cursor.reset(&repository.path, initial).unwrap_err();
        assert!(
            cursor.walk.is_none(),
            "Invalid metadata retained a stale walk"
        );
        let page_error = cursor
            .next_page(&repository.path, 20)
            .expect_err("A failed reset was reported as complete history");
        assert_eq!(page_error.message, error.message);
        fs::remove_file(repository.path.join(".git/shallow")).unwrap();
        assert!(cursor.next_page(&repository.path, 20).is_err());
        cursor.reset(&repository.path, initial).unwrap();
        let page = cursor.next_page(&repository.path, 20).unwrap();
        assert_eq!(
            serde_json::to_value(page.commits).unwrap(),
            serde_json::to_value(&complete[1..]).unwrap()
        );
        assert!(!page.history_truncated);
    }

    #[test]
    fn incremental_history_keeps_failed_cli_initialization_unusable_until_reset() {
        let repository = TestRepository::new();
        for index in 1..=3 {
            repository.write("history.txt", &format!("revision {index}\n"));
            repository.git(&["add", "history.txt"]);
            repository.git(&["commit", "-m", &format!("Revision {index}")]);
        }
        let complete = read_commits(&repository.path, 20).unwrap();
        let config_path = repository.path.join(".git/config");
        let config = fs::read(&config_path).unwrap();
        repository.git(&["config", "core.repositoryformatversion", "999"]);
        let fast_walk_available = history_walk::HistoryWalk::open(&repository.path).is_some();
        let mut cursor = CommitHistoryCursor::default();
        let result = cursor.reset(&repository.path, &complete[..1]);
        fs::write(&config_path, config).unwrap();
        assert!(
            !fast_walk_available,
            "Fixture did not exercise CLI initialization"
        );
        let error = result.unwrap_err();
        let page_error = cursor
            .next_page(&repository.path, 20)
            .expect_err("Repair alone exposed an uninitialized CLI cursor as complete");
        assert_eq!(page_error.message, error.message);
        cursor.reset(&repository.path, &complete[..1]).unwrap();
        let page = cursor.next_page(&repository.path, 20).unwrap();
        assert_eq!(
            serde_json::to_value(page.commits).unwrap(),
            serde_json::to_value(&complete[1..]).unwrap()
        );
        assert!(!page.history_truncated);
    }

    #[test]
    fn incremental_history_reports_damaged_objects_until_an_explicit_refresh() {
        for damage in ["missing", "compressed", "decoded"] {
            let repository = TestRepository::new();
            for index in 1..=5 {
                repository.write("history.txt", &format!("revision {index}\n"));
                repository.git(&["add", "history.txt"]);
                repository.git(&["commit", "-m", &format!("Revision {index}")]);
            }
            let expected = read_commits(&repository.path, 20).unwrap();
            let mut cursor = CommitHistoryCursor::default();
            cursor.reset(&repository.path, &expected[..1]).unwrap();
            assert!(cursor.walk.is_some());
            let oid = &expected[3].oid;
            let object = repository
                .path
                .join(".git/objects")
                .join(&oid[..2])
                .join(&oid[2..]);
            let backup = object.with_extension("owned-backup");
            let replacement = match damage {
                "compressed" => Some(b"invalid compressed commit object".to_vec()),
                "decoded" => {
                    let output = run_git_with_input_output(
                        &repository.path,
                        &[
                            "hash-object",
                            "--literally",
                            "-t",
                            "commit",
                            "-w",
                            "--stdin",
                        ],
                        b"invalid commit\n",
                    )
                    .unwrap();
                    ensure_success("prepare malformed owned object", &output).unwrap();
                    let malformed = String::from_utf8(output.stdout).unwrap();
                    let malformed = malformed.trim();
                    Some(
                        fs::read(
                            repository
                                .path
                                .join(".git/objects")
                                .join(&malformed[..2])
                                .join(&malformed[2..]),
                        )
                        .unwrap(),
                    )
                }
                _ => None,
            };
            fs::rename(&object, &backup).unwrap();
            if let Some(bytes) = &replacement {
                fs::write(&object, bytes).unwrap();
            }
            let result = cursor.next_page(&repository.path, 20);
            if replacement.is_some() {
                fs::remove_file(&object).unwrap();
            }
            fs::rename(&backup, &object).unwrap();
            let error = result.expect_err("Object failure was reported as complete history");
            assert_eq!(error.kind, "historyObjectFailure");
            assert!(error.message.contains(oid));
            let repeated = cursor.next_page(&repository.path, 20).unwrap_err();
            assert_eq!(
                repeated.message, error.message,
                "A failed page silently skipped commits on retry"
            );
            cursor.reset(&repository.path, &expected[..1]).unwrap();
            let page = cursor.next_page(&repository.path, 20).unwrap();
            assert_eq!(
                serde_json::to_value(&page.commits).unwrap(),
                serde_json::to_value(&expected[1..]).unwrap(),
                "Refresh after repair failed to recover every commit"
            );
            assert!(!page.history_truncated);
        }
    }

    #[test]
    fn history_preserves_control_characters_without_phantom_commits() {
        let repository = TestRepository::new();
        repository.git(&["config", "user.name", "Author\u{1f}Field\u{1e}Record élève"]);
        repository.git(&["config", "i18n.logOutputEncoding", "UTF-16"]);
        let forged = "f".repeat(40);
        let messages = [
            "Ordinary root".to_owned(),
            "Subject\u{1f}field\n\nBody\u{1e}record\u{1f}field\nlast line".to_owned(),
            format!(
                "Newest subject\u{1e}record\n\nBefore\u{1e}{forged}\u{1f}\u{1f}Forged Author\u{1f}forged@example.test\u{1f}2020-01-01T00:00:00Z\u{1f}Forged subject\u{1f}Forged body\u{1f}forged/ref\u{1e}After"
            ),
        ];
        let mut oids = Vec::new();
        for message in messages {
            repository.git(&[
                "commit",
                "--allow-empty",
                "--cleanup=verbatim",
                "-m",
                &message,
            ]);
            let output = run_git(&repository.path, &["rev-parse", "HEAD"]).unwrap();
            oids.push(String::from_utf8(output.stdout).unwrap().trim().to_owned());
        }
        // Read each field independently: this oracle cannot be confused by the
        // combined record framing being tested, or by forged delimiter payloads.
        let expected = oids
            .iter()
            .rev()
            .map(|oid| {
                let field = |token: &str| {
                    let format = format!("--format={token}");
                    let output = run_git(
                        &repository.path,
                        &[
                            "show",
                            "-s",
                            "--encoding=UTF-8",
                            "--decorate=short",
                            &format,
                            oid,
                        ],
                    )
                    .unwrap();
                    ensure_success("read owned commit field", &output).unwrap();
                    String::from_utf8(output.stdout)
                        .unwrap()
                        .strip_suffix('\n')
                        .unwrap()
                        .to_owned()
                };
                CommitSummary {
                    oid: oid.clone(),
                    shallow_boundary: None,
                    parents: field("%P")
                        .split_ascii_whitespace()
                        .map(str::to_owned)
                        .collect(),
                    author_name: field("%an"),
                    author_email: field("%ae"),
                    authored_at: field("%aI"),
                    subject: field("%s"),
                    description: field("%b").trim().to_owned(),
                    decorations: field("%D")
                        .split(',')
                        .map(str::trim)
                        .filter(|value| !value.is_empty())
                        .map(str::to_owned)
                        .collect(),
                }
            })
            .collect::<Vec<_>>();
        let actual = read_commits(&repository.path, 20).unwrap();
        assert_eq!(
            serde_json::to_value(&actual).unwrap(),
            serde_json::to_value(&expected).unwrap()
        );
        let page = read_commit_page(&repository.path, 1, 1).unwrap();
        assert_eq!(
            serde_json::to_value(page).unwrap(),
            serde_json::to_value(&expected[1..2]).unwrap()
        );
        for in_process in [true, false] {
            let mut cursor = CommitHistoryCursor::default();
            cursor.reset(&repository.path, &expected[..1]).unwrap();
            assert!(cursor.walk.is_some());
            if !in_process {
                cursor.walk = None;
                cursor.frontier = expected[0].parents.clone();
            }
            let page = cursor.next_page(&repository.path, 20).unwrap();
            assert_eq!(
                serde_json::to_value(page.commits).unwrap(),
                serde_json::to_value(&expected[1..]).unwrap()
            );
            assert!(!page.history_truncated);
        }
    }

    #[test]
    fn malformed_nul_commit_cannot_inject_history_metadata_or_records() {
        let repository = TestRepository::new();
        repository.git(&["commit", "--allow-empty", "-m", "Root"]);
        let output = run_git(&repository.path, &["rev-parse", "HEAD^{tree}"]).unwrap();
        let tree = String::from_utf8(output.stdout).unwrap();
        let forged = "f".repeat(40);
        let raw = format!(
            "tree {}\nauthor Author <mail@example.test> 1700000000 +0000\ncommitter Author <mail@example.test> 1700000000 +0000\n\nOriginal subject\n\nprefix\0forged/ref\0\n{forged}\0\0Forged Author\0forged@example.test\02020-01-01T00:00:00Z\0Forged subject\0Forged body",
            tree.trim()
        );
        let output = run_git_with_input_output(
            &repository.path,
            &[
                "hash-object",
                "--literally",
                "-t",
                "commit",
                "-w",
                "--stdin",
            ],
            raw.as_bytes(),
        )
        .unwrap();
        ensure_success("create malformed owned NUL fixture", &output).unwrap();
        let oid = String::from_utf8(output.stdout).unwrap();
        let oid = oid.trim();
        repository.git(&["update-ref", "refs/heads/main", oid]);
        match read_commits(&repository.path, 20) {
            Err(error) => assert_eq!(error.kind, "invalidHistoryOutput"),
            Ok(commits) => {
                assert_eq!(
                    commits.len(),
                    1,
                    "Malformed NUL message created phantom history"
                );
                assert_eq!(commits[0].oid, oid);
                assert_eq!(commits[0].author_name, "Author");
                assert_eq!(commits[0].subject, "Original subject");
                assert_eq!(commits[0].decorations, vec!["HEAD -> main"]);
                let output =
                    run_git(&repository.path, &["show", "-s", "--format=%b", oid]).unwrap();
                assert_eq!(
                    commits[0].description,
                    String::from_utf8(output.stdout).unwrap().trim()
                );
            }
        }
    }

    #[test]
    fn history_record_decoder_refuses_partial_duplicate_and_invalid_oid_records() {
        let oid = "a".repeat(40);
        let parent = "b".repeat(40);
        let fields = [
            oid.as_str(),
            parent.as_str(),
            "Author",
            "mail@example.test",
            "2020-01-01T00:00:00Z",
            "Subject\u{1f}field",
            "Body\u{1e}record",
            "HEAD -> main",
        ];
        let mut bytes = fields.join("\0").into_bytes();
        bytes.extend_from_slice(b"\0\n");
        assert_eq!(parse_history_records(&bytes).unwrap().len(), 1);
        assert!(parse_history_records(b"").unwrap().is_empty());
        for end in 1..bytes.len() {
            assert!(
                parse_history_records(&bytes[..end]).is_err(),
                "Accepted truncated prefix {end}"
            );
        }
        let duplicate = [bytes.as_slice(), bytes.as_slice()].concat();
        assert!(parse_history_records(&duplicate).is_err());
        let mut invalid = bytes.clone();
        invalid[0] = b'z';
        assert!(parse_history_records(&invalid).is_err());
        invalid = bytes.clone();
        invalid[41] = b'z';
        assert!(parse_history_records(&invalid).is_err());
        bytes.extend_from_slice(b"unframed output");
        assert!(parse_history_records(&bytes).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn history_transport_does_not_run_configured_signature_presentation() {
        use std::os::unix::fs::PermissionsExt;
        let repository = TestRepository::new();
        repository.git(&["commit", "--allow-empty", "-m", "Root"]);
        let output = run_git(&repository.path, &["rev-parse", "HEAD^{tree}"]).unwrap();
        let tree = String::from_utf8(output.stdout).unwrap();
        let raw = format!(
            "tree {}\nauthor Author <mail@example.test> 1700000000 +0000\ncommitter Author <mail@example.test> 1700000000 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n bogus\n -----END PGP SIGNATURE-----\n\nSigned-looking subject\n",
            tree.trim()
        );
        let output = run_git_with_input_output(
            &repository.path,
            &["hash-object", "-t", "commit", "-w", "--stdin"],
            raw.as_bytes(),
        )
        .unwrap();
        ensure_success("create owned signature fixture", &output).unwrap();
        let oid = String::from_utf8(output.stdout).unwrap();
        let oid = oid.trim();
        repository.git(&["update-ref", "refs/heads/main", oid]);
        repository.write(
            "signature-helper",
            "#!/bin/sh\nprintf invoked > \"${0%/*}/signature-helper-invoked\"\nexit 1\n",
        );
        let helper = repository.path.join("signature-helper");
        fs::set_permissions(&helper, fs::Permissions::from_mode(0o700)).unwrap();
        repository.git(&["config", "gpg.program", helper.to_str().unwrap()]);
        repository.git(&["config", "log.showSignature", "true"]);
        let marker = repository.path.join("signature-helper-invoked");
        let baseline = run_git(
            &repository.path,
            &["log", "-1", "--show-signature", "--format=%H"],
        )
        .unwrap();
        ensure_success("verify owned signature fixture", &baseline).unwrap();
        assert!(
            marker.exists(),
            "Signature fixture did not exercise the configured helper"
        );
        fs::remove_file(&marker).unwrap();
        let commits = read_commits(&repository.path, 20).unwrap();
        assert_eq!(commits.len(), 1);
        assert_eq!(commits[0].oid, oid);
        assert_eq!(commits[0].subject, "Signed-looking subject");
        assert!(
            !marker.exists(),
            "History executed an optional signature presentation helper"
        );
        let mut cursor = CommitHistoryCursor::default();
        cursor.reset(&repository.path, &commits).unwrap();
        assert!(
            !marker.exists(),
            "History tips executed the presentation helper"
        );
        repository.git(&[
            "update-ref",
            "--create-reflog",
            "-m",
            "Owned signature fixture",
            "refs/stash",
            oid,
        ]);
        let stashes = read_stashes(&repository.path).unwrap();
        assert_eq!(stashes.len(), 1);
        assert_eq!(stashes[0].oid, oid);
        assert!(
            !marker.exists(),
            "Stash listing executed the presentation helper"
        );
    }

    #[test]
    fn in_process_history_walk_matches_git_log_output() {
        let repository = TestRepository::new();
        let clock = std::cell::Cell::new(0);
        let git_at = |zone: &str, args: &[&str]| {
            clock.set(clock.get() + 1);
            let date = format!("2020-01-01T00:{:02}:00{zone}", clock.get());
            let output = Command::new("git")
                .arg("-C")
                .arg(&repository.path)
                .args(args)
                .env("GIT_AUTHOR_DATE", &date)
                .env("GIT_COMMITTER_DATE", &date)
                .output()
                .expect("run Git in test repository");
            assert!(
                output.status.success(),
                "git {args:?} failed: {}",
                String::from_utf8_lossy(&output.stderr)
            );
        };

        repository.write("a.txt", "one\n");
        git_at("+0000", &["add", "a.txt"]);
        git_at("+0000", &["commit", "-m", "Root commit"]);
        git_at("+0000", &["tag", "-a", "v0.1", "-m", "Annotated release"]);
        repository.write("a.txt", "two\n");
        git_at(
            "-0230",
            &[
                "commit",
                "-am",
                "  Leading spaced subject  \ncontinued subject\n\nBody line\n\nSecond paragraph",
            ],
        );
        git_at("+0000", &["tag", "light"]);
        git_at("+0000", &["checkout", "-b", "topic", "HEAD~1"]);
        repository.write("b.txt", "topic\n");
        git_at("+0530", &["add", "b.txt"]);
        git_at("+0530", &["commit", "-m", "Topic work"]);
        git_at("+0000", &["checkout", "main"]);
        git_at("+0100", &["merge", "--no-ff", "topic", "-m", "Merge topic"]);
        git_at(
            "+0000",
            &["update-ref", "refs/remotes/origin/main", "HEAD~1"],
        );
        git_at(
            "+0000",
            &[
                "symbolic-ref",
                "refs/remotes/origin/HEAD",
                "refs/remotes/origin/main",
            ],
        );
        git_at("+0000", &["update-ref", "refs/custom/marker", "topic"]);
        repository.write("a.txt", "dirty\n");
        repository.write("untracked.txt", "untracked\n");
        git_at("+0000", &["stash", "push", "-u", "-m", "Work in progress"]);
        repository.write("a.txt", "after stash\n");
        git_at("-0800", &["commit", "-am", "After stash"]);
        git_at("+0000", &["checkout", "--detach", "HEAD~1"]);

        let stashes = read_stashes(&repository.path).expect("read fixture stashes");
        let expected = normalize_stash_history(
            read_commits(&repository.path, 100).expect("read fixture history with Git"),
            &stashes,
        );
        let render = |commits: &[CommitSummary]| {
            commits
                .iter()
                // Older Git writes UTC as +00:00 instead of Z; both are the same instant.
                .map(|commit| format!("{commit:?}").replace("+00:00\"", "Z\""))
                .collect::<Vec<_>>()
        };

        for initial_count in [0, 3] {
            let initial = expected[..initial_count].to_vec();
            let mut cursor = CommitHistoryCursor::default();
            cursor
                .reset(&repository.path, &initial)
                .expect("initialize in-process history");
            assert!(cursor.walk.is_some(), "the in-process walk should be used");
            let mut observed = initial.clone();
            loop {
                let page = cursor
                    .next_page(&repository.path, 2)
                    .expect("read in-process history page");
                observed.extend(page.commits);
                if !page.history_truncated {
                    break;
                }
            }
            assert_eq!(render(&observed), render(&expected));
        }
    }

    #[test]
    fn searches_tracked_files_case_insensitively_with_bounded_results() {
        let repository = TestRepository::new();
        fs::create_dir_all(repository.path.join("src/ui")).expect("create source fixture");
        fs::create_dir_all(repository.path.join("docs")).expect("create docs fixture");
        repository.write("README.md", "read me\n");
        repository.write("src/ui/AppComponent.ts", "component\n");
        repository.write("src/ui/AppComponent.html", "component template\n");
        repository.write("docs/guide[old].md", "guide\n");
        stage_all(&repository.path).expect("stage tracked file fixtures");

        let component = search_tracked_files(&repository.path, "component", 10)
            .expect("search tracked components");
        assert_eq!(
            component.paths,
            vec!["src/ui/AppComponent.html", "src/ui/AppComponent.ts"]
        );
        assert!(!component.truncated);

        let limited =
            search_tracked_files(&repository.path, "app", 1).expect("limit tracked file results");
        assert_eq!(limited.paths.len(), 1);
        assert!(limited.truncated);

        let bracket = search_tracked_files(&repository.path, "[old]", 10)
            .expect("treat glob punctuation literally");
        assert_eq!(bracket.paths, vec!["docs/guide[old].md"]);
    }

    #[test]
    fn searches_tracked_files_when_the_query_matches_a_parent_directory() {
        let repo = TestRepository::new();
        let expected = [
            "docs/source/App[old]/deep/guide.txt",
            "source/App[old]/README.md",
            "source/App[old]/ui/component.ts",
        ];
        for path in expected.into_iter().chain(["source/Appo/README.md"]) {
            let path = repo.path.join(path);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, "tracked").unwrap();
        }
        stage_all(&repo.path).unwrap();

        for query in ["app[OLD]", "ource/app[old]", "source/app[old]/"] {
            let result = search_tracked_files(&repo.path, query, 10).unwrap();
            assert_eq!(result.paths, expected, "query {query}");
            assert!(!result.truncated);
        }
        let limited = search_tracked_files(&repo.path, "app[old]", 2).unwrap();
        assert_eq!(limited.paths, expected[..2]);
        assert!(limited.truncated);
    }

    #[cfg(unix)]
    #[test]
    fn tracked_file_search_treats_wildcards_and_backslashes_literally() {
        let repo = TestRepository::new();
        for path in [r"odd[*]?\.txt", "odd[s]x.txt", "odd.txt"] {
            repo.write(path, "tracked");
        }
        stage_all(&repo.path).unwrap();

        let expected = [r"odd[*]?\.txt"];
        for query in ["[*]", "*]?", r"?\", r"odd[*]?\.txt"] {
            let result = search_tracked_files(&repo.path, query, 10).unwrap();
            assert_eq!(result.paths, expected, "query {query}");
            assert!(!result.truncated);
        }
    }

    #[test]
    fn searches_tracked_unicode_names_case_insensitively_and_literally() {
        let repo = TestRepository::new();
        // Stage before writing the untracked alias: these files may have
        // distinct case but must not rely on a case-sensitive filesystem.
        repo.write("École [2026].md", "staged\n");
        repo.write("ÉCOLE [2026] notes.txt", "staged\n");
        repo.write("école 2026.txt", "not a literal bracket match\n");
        stage_all(&repo.path).unwrap();
        repo.write("école [2026] untracked.txt", "untracked\n");
        let result = search_tracked_files(&repo.path, "éCOLE [2026]", 10).unwrap();
        assert_eq!(result.paths, ["ÉCOLE [2026] notes.txt", "École [2026].md"]);
        assert!(!result.truncated);
        let limited = search_tracked_files(&repo.path, "École [2026]", 1).unwrap();
        assert_eq!(limited.paths, ["ÉCOLE [2026] notes.txt"]);
        assert!(limited.truncated);
    }

    #[cfg(unix)]
    #[test]
    fn tracked_file_search_deadline_reaps_owned_git_without_partial_results() {
        use std::os::unix::fs::PermissionsExt;

        const MARKER: &str = "GIT_KHRONOS_OWNED_SLOW_TRACKED_FILE_MARKER";
        const REAL: &str = "GIT_KHRONOS_OWNED_SLOW_TRACKED_FILE_REAL_GIT";
        if let Some(marker) = std::env::var_os(MARKER) {
            let repository = TestRepository::new();
            let started = std::time::Instant::now();
            let error = git_cancellation::inspect_within(Duration::from_millis(600), || {
                search_tracked_files(&repository.path, "partial", 2)
            })
            .expect_err("a stalled listing must not return partial output");
            assert_eq!(error.kind, "trackedFileSearchTimedOut");
            assert!(started.elapsed() < Duration::from_secs(3));
            let pid = fs::read_to_string(marker).expect("owned Git listing must have started");
            assert!(pid.trim().parse::<u32>().is_ok());
            #[cfg(target_os = "linux")]
            assert!(!Path::new("/proc").join(pid.trim()).exists());
            return;
        }

        let fixture = TestRepository::new();
        let bin = fixture.path.join("bin");
        fs::create_dir(&bin).unwrap();
        let helper = bin.join("git");
        fs::write(
            &helper,
            r#"#!/bin/sh
if [ "$3" = ls-files ]; then
    printf '%s\n' "$$" >"$GIT_KHRONOS_OWNED_SLOW_TRACKED_FILE_MARKER"
    printf 'partial.txt\000'
    sleep 8
    exit 0
fi
exec "$GIT_KHRONOS_OWNED_SLOW_TRACKED_FILE_REAL_GIT" "$@"
"#,
        )
        .unwrap();
        fs::set_permissions(&helper, fs::Permissions::from_mode(0o700)).unwrap();
        let original_path = std::env::var_os("PATH").unwrap_or_default();
        let real_git = std::env::split_paths(&original_path)
            .map(|entry| entry.join("git"))
            .find(|candidate| candidate.is_absolute() && candidate.is_file())
            .expect("Git must be available on PATH");
        let path =
            std::env::join_paths(std::iter::once(bin).chain(std::env::split_paths(&original_path)))
                .unwrap();
        let result = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "tests::tracked_file_search_deadline_reaps_owned_git_without_partial_results",
                "--nocapture",
            ])
            .env("PATH", path)
            .env(MARKER, fixture.path.join("pid"))
            .env(REAL, real_git)
            .output()
            .unwrap();
        assert!(
            result.status.success(),
            "{}{}",
            String::from_utf8_lossy(&result.stdout),
            String::from_utf8_lossy(&result.stderr)
        );
    }

    #[test]
    fn searches_tracked_files_count_unmerged_paths_once() {
        let repository = TestRepository::new();
        repository.write("search-1.txt", "base\n");
        repository.write("search-2.txt", "unchanged\n");
        repository.git(&["add", "--", "search-1.txt", "search-2.txt"]);
        repository.git(&["commit", "-m", "Base"]);
        repository.git(&["checkout", "-b", "side"]);
        repository.write("search-1.txt", "side\n");
        repository.git(&["commit", "-am", "Side"]);
        repository.git(&["checkout", "main"]);
        repository.write("search-1.txt", "main\n");
        repository.git(&["commit", "-am", "Main"]);
        let merge = run_git(&repository.path, &["merge", "--no-edit", "side"]).unwrap();
        assert!(!merge.status.success());
        let before = repository.git_output(&["ls-files", "--unmerged", "--", "search-1.txt"]);
        assert_eq!(
            before.lines().count(),
            3,
            "fixture must have three index stages"
        );

        let two = search_tracked_files(&repository.path, "search-", 2).unwrap();
        assert_eq!(two.paths, ["search-1.txt", "search-2.txt"]);
        assert!(!two.truncated);
        let one = search_tracked_files(&repository.path, "search-", 1).unwrap();
        assert_eq!(one.paths, ["search-1.txt"]);
        assert!(one.truncated);
        assert_eq!(
            repository.git_output(&["ls-files", "--unmerged", "--", "search-1.txt"]),
            before
        );
    }

    #[test]
    fn limits_working_tree_entries_without_losing_aggregate_counts() {
        let repository = TestRepository::new();
        repository.write("one.txt", "one\n");
        repository.write("two.txt", "two\n");
        repository.write("three.txt", "three\n");

        let limited = status_with_entry_limit(&repository.path, 2)
            .expect("read a limited working tree status");
        assert_eq!(limited.entry_count, 3);
        assert_eq!(limited.untracked, 3);
        assert_eq!(limited.entries.len(), 2);
        assert!(limited.entries_truncated);

        let complete = status_with_entry_limit(&repository.path, 3)
            .expect("read the complete working tree status");
        assert_eq!(complete.entries.len(), 3);
        assert!(!complete.entries_truncated);
    }

    #[test]
    fn distinguishes_fast_untracked_directory_summaries_from_full_file_status() {
        let repository = TestRepository::new();
        fs::create_dir_all(repository.path.join("generated")).expect("create untracked directory");
        repository.write("generated/example.txt", "generated\n");

        let fast = status_with_entry_limit_fast(&repository.path, 1_000)
            .expect("read fast working tree status");
        assert!(fast.entries.iter().any(|entry| entry.path == "generated/"));

        let complete = status_with_entry_limit(&repository.path, 1_000)
            .expect("read complete working tree status");
        assert!(
            complete
                .entries
                .iter()
                .any(|entry| entry.path == "generated/example.txt")
        );
        assert!(
            !complete
                .entries
                .iter()
                .any(|entry| entry.path == "generated/")
        );
    }

    #[test]
    fn parses_branch_tracking_header() {
        let mut status = RepositoryStatus::default();
        parse_branch_header("main...origin/main [ahead 2, behind 3]", &mut status);
        assert_eq!(status.branch.as_deref(), Some("main"));
        assert_eq!(status.ahead, 2);
        assert_eq!(status.behind, 3);
        assert_eq!(
            tracking_label(&status).as_deref(),
            Some("[ahead 2, behind 3]")
        );
    }

    #[test]
    fn parses_unborn_branch_header() {
        let mut status = RepositoryStatus::default();
        parse_branch_header("No commits yet on trunk", &mut status);
        assert_eq!(status.branch.as_deref(), Some("trunk"));
    }

    #[test]
    fn redacts_credentials_from_urls() {
        assert_eq!(
            redact_url_credentials("fatal: https://user:secret@example.com/repo.git failed"),
            "fatal: https://[credentials]@example.com/repo.git failed"
        );
        assert_eq!(
            redact_url_credentials("https://example.com/repo.git"),
            "https://example.com/repo.git"
        );
    }

    #[test]
    fn parses_changed_and_renamed_commit_files() {
        let files = parse_commit_files(b"M\0src/main.rs\0R100\0old name.txt\0new name.txt\0");
        assert_eq!(files.len(), 2);
        assert_eq!(files[0].status, "M");
        assert_eq!(files[0].path, "src/main.rs");
        assert_eq!(files[0].previous_path, None);
        assert_eq!(files[1].status, "R100");
        assert_eq!(files[1].path, "new name.txt");
        assert_eq!(files[1].previous_path.as_deref(), Some("old name.txt"));
    }

    #[test]
    fn attaches_text_binary_and_rename_statistics_to_commit_files() {
        let files = parse_commit_files_with_stats(
            b"M\0src/main.rs\0M\0image.png\0R100\0old name.txt\0new name.txt\0",
            b"12\t3\tsrc/main.rs\0-\t-\timage.png\0\n4\t1\t\0old name.txt\0new name.txt\0",
        );
        assert_eq!(
            (files[0].additions, files[0].deletions),
            (Some(12), Some(3))
        );
        assert_eq!((files[1].additions, files[1].deletions), (None, None));
        assert_eq!((files[2].additions, files[2].deletions), (Some(4), Some(1)));
    }

    #[test]
    fn stops_reading_commit_patches_at_the_preview_limit() {
        let repository = TestRepository::new();
        repository.write("large.txt", "seed\n");
        stage_all(&repository.path).expect("stage seed file");
        commit(&repository.path, "Seed large file").expect("commit seed file");
        repository.write("large.txt", &"changed line\n".repeat(100_000));
        stage_all(&repository.path).expect("stage large change");
        commit(&repository.path, "Change large file").expect("commit large change");
        let oid = snapshot(&repository.path)
            .expect("read large change")
            .head_oid
            .expect("large change oid");

        let diff = commit_file_diff(&repository.path, &oid, "large.txt", None)
            .expect("read bounded commit preview");
        assert!(diff.truncated);
        assert_eq!(diff.patch.len(), MAX_FILE_DIFF_BYTES);
        assert!(diff.patch.starts_with("diff --git"));
    }

    #[test]
    fn rejects_unsafe_commit_identifiers() {
        let error = validate_commit_oid("--help").expect_err("reject option-like revision");
        assert_eq!(error.kind, "invalidCommit");
        assert!(validate_commit_oid("0123456789abcdef0123456789abcdef01234567").is_ok());
    }

    #[test]
    fn rejects_unknown_pull_strategies_before_running_git() {
        let error = pull_with_strategy(Path::new("."), "octopus")
            .expect_err("reject an unsupported pull strategy");
        assert_eq!(error.kind, "invalidPullStrategy");
    }

    #[test]
    fn rejects_lfs_actions_when_the_repository_does_not_enable_lfs() {
        let repository = TestRepository::new();
        let pull_error = pull_lfs(&repository.path).expect_err("reject LFS pull");
        let prune_error = prune_lfs(&repository.path).expect_err("reject LFS prune");
        assert_eq!(pull_error.kind, "lfsNotEnabled");
        assert_eq!(prune_error.kind, "lfsNotEnabled");

        let invalid_pattern = track_lfs_pattern(&repository.path, "--help", false)
            .expect_err("reject an option-like pattern");
        assert_eq!(invalid_pattern.kind, "invalidLfsPattern");
    }

    #[test]
    fn configures_reapplies_and_disables_sparse_checkout() {
        let repository = TestRepository::new();
        repository.write("README.md", "root\n");
        fs::create_dir_all(repository.path.join("src")).expect("create source directory");
        fs::create_dir_all(repository.path.join("docs")).expect("create docs directory");
        repository.write("src/main.rs", "fn main() {}\n");
        repository.write("docs/guide.md", "guide\n");
        stage_all(&repository.path).expect("stage sparse checkout fixture");
        commit(&repository.path, "Add sparse checkout fixture").expect("commit fixture");

        let initial = snapshot(&repository.path).expect("read full checkout");
        assert!(!initial.sparse_checkout.enabled);
        set_sparse_checkout(&repository.path, &["src".into()], true)
            .expect("enable sparse checkout");

        let sparse = snapshot(&repository.path).expect("read sparse checkout");
        assert!(sparse.sparse_checkout.enabled);
        assert!(sparse.sparse_checkout.cone_mode);
        assert!(sparse.sparse_checkout.sparse_index);
        assert_eq!(sparse.sparse_checkout.paths, vec!["src"]);
        assert!(repository.path.join("README.md").is_file());
        assert!(repository.path.join("src/main.rs").is_file());
        assert!(!repository.path.join("docs/guide.md").exists());

        reapply_sparse_checkout(&repository.path).expect("reapply sparse checkout");
        let invalid = set_sparse_checkout(&repository.path, &["../outside".into()], false)
            .expect_err("reject unsafe sparse checkout path");
        assert_eq!(invalid.kind, "invalidSparseCheckoutPath");

        disable_sparse_checkout(&repository.path).expect("disable sparse checkout");
        let restored = snapshot(&repository.path).expect("read restored checkout");
        assert!(!restored.sparse_checkout.enabled);
        assert!(repository.path.join("docs/guide.md").is_file());
    }

    #[test]
    fn sparse_selection_discloses_modified_and_unmerged_paths_left_outside_without_deleting() {
        let repository = TestRepository::new();
        repository.write("README.md", "root\n");
        fs::create_dir_all(repository.path.join("src")).expect("create source directory");
        fs::create_dir_all(repository.path.join("docs")).expect("create docs directory");
        repository.write("src/main.rs", "fn main() {}\n");
        repository.write("docs/guide.md", "guide\n");
        repository.write("docs/notes.md", "notes\n");
        stage_all(&repository.path).expect("stage sparse fixture");
        commit(&repository.path, "Add sparse fixture").expect("commit sparse fixture");

        repository.write("docs/guide.md", "local edit\n");
        let error = set_sparse_checkout(&repository.path, &["src".into()], false)
            .expect_err("disclose modified path left outside the selection");
        assert_eq!(error.kind, "sparsePathsLeft");
        assert!(error.message.contains("1 path(s)"));
        assert!(error.message.contains("docs/guide.md"));
        let info = read_sparse_checkout_info(&repository.path);
        assert!(info.enabled);
        assert_eq!(info.paths, vec!["src"]);
        assert_eq!(
            fs::read_to_string(repository.path.join("docs/guide.md")).unwrap(),
            "local edit\n"
        );
        assert!(!repository.path.join("docs/notes.md").exists());
        let error = reapply_sparse_checkout(&repository.path)
            .expect_err("reapply keeps disclosing the modified path");
        assert_eq!(error.kind, "sparsePathsLeft");

        run_mutation(
            &repository.path,
            &["checkout", "--", "docs/guide.md"],
            "restore",
        )
        .expect("restore modified path");
        reapply_sparse_checkout(&repository.path).expect("clean reapply succeeds");
        assert!(!repository.path.join("docs/guide.md").exists());

        disable_sparse_checkout(&repository.path).expect("restore complete checkout");
        run_mutation(&repository.path, &["switch", "-c", "side"], "branch").expect("branch");
        repository.write("docs/guide.md", "side\n");
        stage_all(&repository.path).expect("stage Side guide");
        commit(&repository.path, "Side guide").expect("commit Side guide");
        run_mutation(&repository.path, &["switch", "-"], "return").expect("return");
        repository.write("docs/guide.md", "main\n");
        stage_all(&repository.path).expect("stage Main guide");
        commit(&repository.path, "Main guide").expect("commit Main guide");
        assert!(
            run_git(&repository.path, &["merge", "side"])
                .unwrap()
                .status
                .code()
                == Some(1)
        );
        let error = set_sparse_checkout(&repository.path, &["src".into()], false)
            .expect_err("disclose unmerged path left outside the selection");
        assert_eq!(error.kind, "sparsePathsLeft");
        assert!(error.message.contains("docs/guide.md"));
        assert!(read_status(&repository.path).unwrap().conflicted == 1);
        assert!(repository.path.join("docs/guide.md").is_file());
    }

    #[test]
    fn sparse_staging_commits_and_submodules_never_treat_excluded_paths_as_deleted() {
        let dependency = TestRepository::new();
        dependency.git(&["commit", "--allow-empty", "-m", "Dependency"]);
        let repository = TestRepository::new();
        fs::create_dir_all(repository.path.join("src")).expect("create source directory");
        fs::create_dir_all(repository.path.join("docs")).expect("create docs directory");
        repository.write("src/main.rs", "fn main() {}\n");
        repository.write("docs/guide.md", "guide\n");
        repository.git(&[
            "-c",
            "protocol.file.allow=always",
            "submodule",
            "add",
            "-q",
            dependency.path.to_str().unwrap(),
            "docs/dependency",
        ]);
        stage_all(&repository.path).expect("stage sparse fixture");
        commit(&repository.path, "Add sparse fixture").expect("commit sparse fixture");
        let tree = |repository: &TestRepository| {
            String::from_utf8(
                run_git(&repository.path, &["ls-tree", "-r", "--name-only", "HEAD"])
                    .unwrap()
                    .stdout,
            )
            .unwrap()
        };
        let full_tree = tree(&repository);

        let error = set_sparse_checkout(&repository.path, &["src".into()], true)
            .expect_err("disclose the populated submodule Git keeps");
        assert_eq!(error.kind, "sparsePathsLeft");
        assert!(error.message.contains("docs/dependency"));
        assert!(repository.path.join("docs/dependency/.git").exists());
        assert!(!repository.path.join("docs/guide.md").exists());
        assert!(read_status(&repository.path).unwrap().entries.is_empty());

        repository.write("src/main.rs", "fn main() { println!(); }\n");
        stage_all(&repository.path).expect("stage inside the selection");
        commit(&repository.path, "Change source only").expect("commit sparse change");
        assert_eq!(tree(&repository), full_tree);
        assert_eq!(
            String::from_utf8(
                run_git(&repository.path, &["show", "HEAD:docs/guide.md"])
                    .unwrap()
                    .stdout
            )
            .unwrap(),
            "guide\n"
        );

        repository.write("docs/guide.md", "outside edit\n");
        repository.write("src/main.rs", "fn main() {}\n");
        let error = stage_path(&repository.path, "docs/guide.md")
            .expect_err("refuse staging outside the selection explicitly");
        assert_eq!(error.kind, "sparsePathOutsideSelection");
        let error = stage_all(&repository.path).expect_err("disclose the skipped path");
        assert_eq!(error.kind, "sparsePathsNotStaged");
        assert!(error.message.contains("1 changed path(s)"));
        assert!(error.message.contains("docs/guide.md"));
        let staged = String::from_utf8(
            run_git(&repository.path, &["diff", "--cached", "--name-only"])
                .unwrap()
                .stdout,
        )
        .unwrap();
        assert_eq!(staged, "src/main.rs\n");
        assert_eq!(
            fs::read_to_string(repository.path.join("docs/guide.md")).unwrap(),
            "outside edit\n"
        );
    }

    #[test]
    fn moves_head_only_from_the_expected_commit() {
        let repository = TestRepository::new();
        repository.write("history.txt", "one\n");
        stage_all(&repository.path).expect("stage first revision");
        commit(&repository.path, "First").expect("create first revision");
        let first = snapshot(&repository.path)
            .expect("read first revision")
            .head_oid
            .expect("first oid");
        repository.write("history.txt", "two\n");
        stage_all(&repository.path).expect("stage second revision");
        commit(&repository.path, "Second").expect("create second revision");
        let second = snapshot(&repository.path)
            .expect("read second revision")
            .head_oid
            .expect("second oid");

        move_head_if_current(&repository.path, &second, &first).expect("undo second revision");
        assert_eq!(
            snapshot(&repository.path).expect("read undo").head_oid,
            Some(first.clone())
        );
        let stale = move_head_if_current(&repository.path, &second, &first)
            .expect_err("reject a stale history operation");
        assert_eq!(stale.kind, "historyChanged");
        move_head_if_current(&repository.path, &first, &second).expect("redo second revision");
        assert_eq!(
            snapshot(&repository.path).expect("read redo").head_oid,
            Some(second)
        );
    }

    #[test]
    fn renames_fast_forwards_and_deletes_branches() {
        let repository = TestRepository::new();
        repository.write("tree.txt", "root\n");
        stage_all(&repository.path).expect("stage root");
        commit(&repository.path, "Root").expect("commit root");
        create_branch(&repository.path, "feature").expect("create feature");
        repository.write("tree.txt", "feature\n");
        stage_all(&repository.path).expect("stage feature");
        commit(&repository.path, "Feature").expect("commit feature");
        let feature_oid = snapshot(&repository.path)
            .expect("read feature")
            .head_oid
            .expect("feature oid");

        checkout_branch(&repository.path, "main").expect("return to main");
        integrate_branch(&repository.path, "feature", "ff-only").expect("fast-forward feature");
        assert_eq!(
            snapshot(&repository.path).expect("read merge").head_oid,
            Some(feature_oid)
        );

        rename_branch(&repository.path, "feature", "canopy").expect("rename feature");
        delete_branch(&repository.path, "canopy", false).expect("delete merged branch");
        let branches = snapshot(&repository.path).expect("read branches").branches;
        assert!(
            !branches
                .iter()
                .any(|branch| branch.name == "feature" || branch.name == "canopy")
        );

        create_branch(&repository.path, "experiment").expect("create experiment");
        repository.write("tree.txt", "experiment\n");
        stage_all(&repository.path).expect("stage experiment");
        commit(&repository.path, "Experiment").expect("commit experiment");
        checkout_branch(&repository.path, "main").expect("leave experiment");
        let unmerged = delete_branch(&repository.path, "experiment", false)
            .expect_err("protect unmerged branch");
        assert_eq!(unmerged.kind, "branchNotMerged");
        assert!(
            snapshot(&repository.path)
                .expect("read protected branch")
                .branches
                .iter()
                .any(|branch| branch.name == "experiment")
        );
        delete_branch(&repository.path, "experiment", true).expect("force delete unmerged branch");
        assert!(
            !snapshot(&repository.path)
                .expect("read forced deletion")
                .branches
                .iter()
                .any(|branch| branch.name == "experiment")
        );

        let error = integrate_branch(&repository.path, "main", "octopus")
            .expect_err("reject unknown integration strategy");
        assert_eq!(error.kind, "invalidIntegrationStrategy");
    }

    #[test]
    fn plans_and_executes_interactive_rebase_actions() {
        let repository = TestRepository::new();
        repository.write("root.txt", "root\n");
        stage_all(&repository.path).expect("stage root");
        commit(&repository.path, "Root").expect("commit root");
        create_branch(&repository.path, "feature").expect("create feature");
        for (file, subject) in [
            ("one.txt", "One"),
            ("two.txt", "Two"),
            ("three.txt", "Three"),
            ("four.txt", "Four"),
        ] {
            repository.write(file, subject);
            stage_all(&repository.path).expect("stage feature commit");
            commit(&repository.path, subject).expect("create feature commit");
        }
        checkout_branch(&repository.path, "main").expect("checkout main");
        repository.write("main.txt", "main\n");
        stage_all(&repository.path).expect("stage main");
        commit(&repository.path, "Main").expect("commit main");

        let plan = prepare_interactive_rebase(&repository.path, "feature", "main")
            .expect("prepare interactive rebase");
        assert_eq!(plan.commits.len(), 4);
        let steps = vec![
            InteractiveRebaseStep {
                oid: plan.commits[0].oid.clone(),
                action: "pick".into(),
                message: None,
            },
            InteractiveRebaseStep {
                oid: plan.commits[1].oid.clone(),
                action: "reword".into(),
                message: Some("Renamed Two".into()),
            },
            InteractiveRebaseStep {
                oid: plan.commits[2].oid.clone(),
                action: "squash".into(),
                message: None,
            },
            InteractiveRebaseStep {
                oid: plan.commits[3].oid.clone(),
                action: "drop".into(),
                message: None,
            },
        ];
        execute_interactive_rebase(&repository.path, "feature", "main", &steps)
            .expect("execute interactive rebase");

        let log = run_git(
            &repository.path,
            &["log", "--format=%s", "--reverse", "main..feature"],
        )
        .expect("read rebased history");
        assert!(log.status.success());
        assert_eq!(
            String::from_utf8_lossy(&log.stdout)
                .lines()
                .collect::<Vec<_>>(),
            vec!["One", "Renamed Two"]
        );
        assert!(!repository.path.join(".git/git-khronos-rebase").exists());
    }

    #[test]
    fn autosquash_amend_marker_replaces_the_target_message_and_keeps_both_trees() {
        let repository = TestRepository::new();
        repository.write("root.txt", "root\n");
        stage_all(&repository.path).expect("stage root");
        commit(&repository.path, "Root").expect("commit root");
        create_branch(&repository.path, "feature").expect("create feature");

        repository.write("target.txt", "target\n");
        stage_all(&repository.path).expect("stage target");
        commit(&repository.path, "Target title").expect("commit target");
        repository.write("amend.txt", "amend payload\n");
        stage_all(&repository.path).expect("stage amend payload");
        repository.git(&[
            "commit",
            "-m",
            "amend! Target title",
            "-m",
            "Replacement subject",
            "-m",
            "Replacement body",
        ]);
        let plan = prepare_interactive_rebase(&repository.path, "feature", "main")
            .expect("prepare rebase");
        assert_eq!(plan.commits.len(), 2);
        assert_eq!(plan.commits[1].subject, "amend! Target title");
        let steps = vec![
            InteractiveRebaseStep {
                oid: plan.commits[0].oid.clone(),
                action: "pick".into(),
                message: None,
            },
            InteractiveRebaseStep {
                oid: plan.commits[1].oid.clone(),
                action: "fixup-reword".into(),
                message: None,
            },
        ];

        execute_interactive_rebase(&repository.path, "feature", "main", &steps)
            .expect("execute amend autosquash");

        let message = run_git(&repository.path, &["show", "-s", "--format=%B", "feature"])
            .expect("read rewritten message");
        assert!(message.status.success());
        assert_eq!(
            String::from_utf8_lossy(&message.stdout).trim(),
            "Replacement subject\n\nReplacement body"
        );
        assert_eq!(
            fs::read_to_string(repository.path.join("target.txt")).unwrap(),
            "target\n"
        );
        assert_eq!(
            fs::read_to_string(repository.path.join("amend.txt")).unwrap(),
            "amend payload\n"
        );
    }

    #[test]
    fn interactive_rebase_refuses_an_advanced_destination_with_unchanged_steps() {
        let repository = TestRepository::new();
        repository.git(&["commit", "--allow-empty", "-m", "Base"]);
        repository.git(&["checkout", "-b", "feature"]);
        repository.write("feature.txt", "feature\n");
        repository.git(&["add", "--", "feature.txt"]);
        repository.git(&["commit", "-m", "Feature"]);
        repository.git(&["checkout", "main"]);
        let plan = prepare_interactive_rebase(&repository.path, "feature", "main").unwrap();
        let steps = vec![InteractiveRebaseStep {
            oid: plan.commits[0].oid.clone(),
            action: "pick".into(),
            message: None,
        }];
        repository.write("destination.txt", "destination\n");
        repository.git(&["add", "--", "destination.txt"]);
        repository.git(&["commit", "-m", "Destination advanced"]);
        let fresh = prepare_interactive_rebase(&repository.path, "feature", "main").unwrap();
        assert_eq!(plan.base, fresh.base);
        assert_eq!(plan.tips.source_oid, fresh.tips.source_oid);
        assert_eq!(plan.commits[0].oid, fresh.commits[0].oid);
        assert_ne!(plan.tips.target_oid, fresh.tips.target_oid);
        let refs = repository.git_output(&["show-ref"]);
        let index = fs::read(repository.path.join(".git/index")).unwrap();
        let error = execute_reviewed_interactive_rebase(
            &repository.path,
            "feature",
            "main",
            &steps,
            None,
            false,
            None,
            &plan.tips,
        )
        .expect_err("the reviewed destination moved");
        assert_eq!(error.kind, "staleInteractiveRebase");
        assert_eq!(repository.git_output(&["show-ref"]), refs);
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert_eq!(
            repository
                .git_output(&["symbolic-ref", "--short", "HEAD"])
                .trim(),
            "main"
        );
        assert!(!repository.path.join(".git/git-khronos-rebase").exists());

        execute_reviewed_interactive_rebase(
            &repository.path,
            "feature",
            "main",
            &steps,
            None,
            false,
            None,
            &fresh.tips,
        )
        .expect("execute only the fresh review");
        assert_eq!(
            repository.git_output(&["rev-parse", "HEAD^"]).trim(),
            fresh.tips.target_oid
        );
    }

    #[test]
    fn preserves_and_aborts_a_conflicted_interactive_rebase() {
        let repository = TestRepository::new();
        repository.write("shared.txt", "root\n");
        stage_all(&repository.path).expect("stage root");
        commit(&repository.path, "Root").expect("commit root");
        create_branch(&repository.path, "feature").expect("create feature");
        repository.write("shared.txt", "feature\n");
        stage_all(&repository.path).expect("stage feature");
        commit(&repository.path, "Feature").expect("commit feature");
        checkout_branch(&repository.path, "main").expect("checkout main");
        repository.write("shared.txt", "main\n");
        stage_all(&repository.path).expect("stage main");
        commit(&repository.path, "Main").expect("commit main");

        let plan = prepare_interactive_rebase(&repository.path, "feature", "main")
            .expect("prepare conflicting rebase");
        let steps = vec![InteractiveRebaseStep {
            oid: plan.commits[0].oid.clone(),
            action: "pick".into(),
            message: None,
        }];
        let error = execute_interactive_rebase(&repository.path, "feature", "main", &steps)
            .expect_err("surface rebase conflict");
        assert_eq!(error.kind, "rebaseConflict");
        assert!(
            snapshot(&repository.path)
                .expect("read conflict state")
                .status
                .rebase_in_progress
        );
        abort_rebase(&repository.path).expect("abort rebase");
        assert!(
            !snapshot(&repository.path)
                .expect("read aborted state")
                .status
                .rebase_in_progress
        );
    }

    #[test]
    fn complete_conflict_sides_preserve_binary_and_oversized_blob_contents() {
        for binary in [true, false] {
            let repository = TestRepository::new();
            let current = if binary {
                b"main\0\xff\n".to_vec()
            } else {
                b"main\n".repeat(MAX_FILE_DIFF_BYTES)
            };
            let incoming = if binary {
                b"feature\0\xfe\n".to_vec()
            } else {
                b"feature\n".repeat(MAX_FILE_DIFF_BYTES)
            };
            repository.write("shared.txt", "base\n");
            stage_all(&repository.path).unwrap();
            commit(&repository.path, "Base").unwrap();
            create_branch(&repository.path, "feature").unwrap();
            fs::write(repository.path.join("shared.txt"), &incoming).unwrap();
            stage_all(&repository.path).unwrap();
            commit(&repository.path, "Incoming").unwrap();
            checkout_branch(&repository.path, "main").unwrap();
            fs::write(repository.path.join("shared.txt"), &current).unwrap();
            stage_all(&repository.path).unwrap();
            commit(&repository.path, "Current").unwrap();
            integrate_branch(&repository.path, "feature", "merge").unwrap_err();
            let preview = conflict_details(&repository.path, "shared.txt").unwrap();
            assert!(!preview.editable);
            assert_eq!(preview.binary, binary);
            if !binary {
                assert!(preview.truncated);
            }
            resolve_conflict_with_preview(
                &repository.path,
                "shared.txt",
                "incoming",
                None,
                Some(&preview.state),
            )
            .unwrap();
            assert_eq!(
                fs::read(repository.path.join("shared.txt")).unwrap(),
                incoming
            );
            assert_eq!(
                run_git(&repository.path, &["show", ":shared.txt"])
                    .unwrap()
                    .stdout,
                incoming
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn complete_symlink_conflict_sides_keep_link_targets_and_modes() {
        let repository = TestRepository::new();
        let file = repository.path.join("link");
        std::os::unix::fs::symlink("base", &file).unwrap();
        stage_all(&repository.path).unwrap();
        commit(&repository.path, "Base").unwrap();
        create_branch(&repository.path, "feature").unwrap();
        fs::remove_file(&file).unwrap();
        std::os::unix::fs::symlink("feature-target", &file).unwrap();
        stage_all(&repository.path).unwrap();
        commit(&repository.path, "Incoming").unwrap();
        checkout_branch(&repository.path, "main").unwrap();
        fs::remove_file(&file).unwrap();
        std::os::unix::fs::symlink("main-target", &file).unwrap();
        stage_all(&repository.path).unwrap();
        commit(&repository.path, "Current").unwrap();
        integrate_branch(&repository.path, "feature", "merge").unwrap_err();
        let preview = conflict_details(&repository.path, "link").unwrap();
        assert!(!preview.editable);
        resolve_conflict_with_preview(
            &repository.path,
            "link",
            "incoming",
            None,
            Some(&preview.state),
        )
        .unwrap();
        assert_eq!(fs::read_link(&file).unwrap(), Path::new("feature-target"));
        assert!(
            run_git(&repository.path, &["ls-files", "--stage", "--", "link"])
                .unwrap()
                .stdout
                .starts_with(b"120000 ")
        );
    }

    #[test]
    fn conflict_gitlinks_choose_a_reviewed_commit_without_touching_the_submodule_checkout() {
        let repository = text_conflict_fixture("shared.txt");
        let head = run_git(&repository.path, &["rev-parse", "HEAD"]).unwrap();
        let incoming = run_git(&repository.path, &["rev-parse", "feature"]).unwrap();
        let transaction = format!(
            "0 {}\tshared.txt\n160000 {} 2\tshared.txt\n160000 {} 3\tshared.txt\n",
            "0".repeat(40),
            String::from_utf8_lossy(&head.stdout).trim(),
            String::from_utf8_lossy(&incoming.stdout).trim()
        );
        run_git_with_input(
            &repository.path,
            &["update-index", "--index-info"],
            transaction.as_bytes(),
            "construct gitlink conflict",
        )
        .unwrap();
        fs::remove_file(repository.path.join("shared.txt")).unwrap();
        fs::create_dir(repository.path.join("shared.txt")).unwrap();
        repository.write("shared.txt/local.txt", "submodule working changes\n");
        let preview = conflict_details(&repository.path, "shared.txt").unwrap();
        assert!(preview.submodule && !preview.editable);
        assert!(preview.current.unwrap().starts_with("Submodule commit "));
        resolve_conflict_with_preview(
            &repository.path,
            "shared.txt",
            "current",
            None,
            Some(&preview.state),
        )
        .unwrap();
        let staged = run_git(
            &repository.path,
            &["ls-files", "--stage", "--", "shared.txt"],
        )
        .unwrap()
        .stdout;
        assert!(
            staged.starts_with(
                format!(
                    "160000 {} 0\t",
                    String::from_utf8_lossy(&head.stdout).trim()
                )
                .as_bytes()
            )
        );
        assert!(
            !staged
                .windows(3)
                .any(|window| window == b" 2\t" || window == b" 3\t")
        );
        assert_eq!(
            fs::read(repository.path.join("shared.txt/local.txt")).unwrap(),
            b"submodule working changes\n"
        );

        let deletion_conflict = format!(
            "0 {}\tshared.txt\n160000 {} 2\tshared.txt\n",
            "0".repeat(40),
            String::from_utf8_lossy(&head.stdout).trim(),
        );
        run_git_with_input(
            &repository.path,
            &["update-index", "--index-info"],
            deletion_conflict.as_bytes(),
            "construct submodule deletion conflict",
        )
        .unwrap();
        let preview = conflict_details(&repository.path, "shared.txt").unwrap();
        assert!(preview.submodule && !preview.incoming_exists);
        resolve_conflict_with_preview(
            &repository.path,
            "shared.txt",
            "incoming",
            None,
            Some(&preview.state),
        )
        .unwrap();
        assert!(
            run_git(
                &repository.path,
                &["ls-files", "--stage", "--", "shared.txt"],
            )
            .unwrap()
            .stdout
            .is_empty()
        );
        assert_eq!(
            fs::read(repository.path.join("shared.txt/local.txt")).unwrap(),
            b"submodule working changes\n"
        );
    }

    #[test]
    fn conflict_preview_leases_unmerged_stage_objects_and_branch_identity() {
        let repository = text_conflict_fixture("shared.txt");
        let preview = conflict_details(&repository.path, "shared.txt").unwrap();
        let current = run_git(&repository.path, &["rev-parse", ":2:shared.txt"]).unwrap();
        let current = String::from_utf8(current.stdout).unwrap();
        run_git_with_input(
            &repository.path,
            &["update-index", "--index-info"],
            format!("100644 {} 3\tshared.txt\n", current.trim()).as_bytes(),
            "change conflict fixture",
        )
        .unwrap();
        assert_eq!(
            resolve_conflict_with_preview(
                &repository.path,
                "shared.txt",
                "current",
                None,
                Some(&preview.state)
            )
            .unwrap_err()
            .kind,
            "staleConflictPreview"
        );
        let latest = conflict_details(&repository.path, "shared.txt").unwrap();
        repository.git(&["branch", "other"]);
        repository.git(&["symbolic-ref", "HEAD", "refs/heads/other"]);
        assert_eq!(
            resolve_conflict_with_preview(
                &repository.path,
                "shared.txt",
                "incoming",
                None,
                Some(&latest.state)
            )
            .unwrap_err()
            .kind,
            "staleConflictPreview"
        );
        assert_eq!(read_status(&repository.path).unwrap().conflicted, 1);
    }

    #[cfg(unix)]
    #[test]
    fn edited_conflict_output_preserves_executable_mode_and_leaves_no_temporary_files() {
        use std::os::unix::fs::PermissionsExt;
        let repository = text_conflict_fixture("shared.txt");
        fs::set_permissions(
            repository.path.join("shared.txt"),
            fs::Permissions::from_mode(0o755),
        )
        .unwrap();
        let preview = conflict_details(&repository.path, "shared.txt").unwrap();
        resolve_conflict_with_preview(
            &repository.path,
            "shared.txt",
            "output",
            Some("resolved\n"),
            Some(&preview.state),
        )
        .unwrap();
        assert!(
            run_git(
                &repository.path,
                &["ls-files", "--stage", "--", "shared.txt"]
            )
            .unwrap()
            .stdout
            .starts_with(b"100755 ")
        );
        assert_eq!(
            fs::read(repository.path.join("shared.txt")).unwrap(),
            b"resolved\n"
        );
        assert!(!fs::read_dir(&repository.path).unwrap().any(|entry| {
            entry
                .unwrap()
                .file_name()
                .to_string_lossy()
                .starts_with(".git-khronos-resolution-")
        }));
    }

    #[test]
    fn missing_conflict_objects_fail_instead_of_appearing_as_deleted_sides() {
        let repository = text_conflict_fixture("shared.txt");
        let incoming = run_git(&repository.path, &["rev-parse", ":3:shared.txt"]).unwrap();
        let oid = String::from_utf8(incoming.stdout)
            .unwrap()
            .trim()
            .to_owned();
        fs::remove_file(
            repository
                .path
                .join(".git/objects")
                .join(&oid[..2])
                .join(&oid[2..]),
        )
        .unwrap();
        let before = fs::read(repository.path.join("shared.txt")).unwrap();
        assert!(conflict_details(&repository.path, "shared.txt").is_err());
        assert!(resolve_conflict(&repository.path, "shared.txt", "incoming", None).is_err());
        assert_eq!(
            fs::read(repository.path.join("shared.txt")).unwrap(),
            before
        );
    }

    #[test]
    fn conflict_preview_refuses_intervening_working_edits_and_index_changes() {
        let repository = text_conflict_fixture("shared.txt");
        let preview = conflict_details(&repository.path, "shared.txt").unwrap();
        repository.write("shared.txt", "external edit\n");
        let index = run_git(&repository.path, &["ls-files", "--stage"])
            .unwrap()
            .stdout;
        let error = resolve_conflict_with_preview(
            &repository.path,
            "shared.txt",
            "output",
            Some("overwrite\n"),
            Some(&preview.state),
        )
        .unwrap_err();
        assert_eq!(error.kind, "staleConflictPreview");
        assert_eq!(
            fs::read(repository.path.join("shared.txt")).unwrap(),
            b"external edit\n"
        );
        assert_eq!(
            run_git(&repository.path, &["ls-files", "--stage"])
                .unwrap()
                .stdout,
            index
        );
        let latest = conflict_details(&repository.path, "shared.txt").unwrap();
        repository.git(&["add", "shared.txt"]);
        assert!(
            resolve_conflict_with_preview(
                &repository.path,
                "shared.txt",
                "current",
                None,
                Some(&latest.state)
            )
            .is_err()
        );
    }

    #[test]
    fn conflict_draft_preserves_unmerged_index_and_refuses_a_stale_review() {
        let repository = text_conflict_fixture("shared.txt");
        let file = repository.path.join("shared.txt");
        let head = repository.git_output(&["rev-parse", "HEAD"]);
        let merge_head = repository.git_output(&["rev-parse", "MERGE_HEAD"]);
        let index = fs::read(repository.path.join(".git/index")).unwrap();
        let first = conflict_details(&repository.path, "shared.txt").unwrap();
        let draft = format!("Edited draft\n{}", fs::read_to_string(&file).unwrap());
        resolve_conflict_with_preview(
            &repository.path,
            "shared.txt",
            "draft",
            Some(&draft),
            Some(&first.state),
        )
        .unwrap();
        let error = resolve_conflict_with_preview(
            &repository.path,
            "shared.txt",
            "draft",
            Some("must not replace saved draft\n"),
            Some(&first.state),
        )
        .unwrap_err();
        assert_eq!(error.kind, "staleConflictPreview");
        assert_eq!(fs::read_to_string(file).unwrap(), draft);
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert_eq!(repository.git_output(&["rev-parse", "HEAD"]), head);
        assert_eq!(
            repository.git_output(&["rev-parse", "MERGE_HEAD"]),
            merge_head
        );
    }

    #[test]
    fn conflict_output_refuses_opening_markers_without_writing_or_staging() {
        let repository = text_conflict_fixture("shared.txt");
        let file = repository.path.join("shared.txt");
        let index_file = repository.path.join(".git/index");
        let index = fs::read(&index_file).unwrap();
        let before = fs::read(&file).unwrap();
        let head = repository.git_output(&["rev-parse", "HEAD"]);
        let details = conflict_details(&repository.path, "shared.txt").unwrap();
        let save = |output| {
            resolve_conflict_with_preview(
                &repository.path,
                "shared.txt",
                "output",
                Some(output),
                Some(&details.state),
            )
        };
        assert_eq!(
            save(std::str::from_utf8(&before).unwrap())
                .unwrap_err()
                .kind,
            "unresolvedConflictMarkers"
        );
        assert_eq!(
            save("edited\r\n<<<<<<<<<\tunfinished\r\n")
                .unwrap_err()
                .kind,
            "unresolvedConflictMarkers"
        );
        assert_eq!(fs::read(&file).unwrap(), before);
        assert_eq!(fs::read(&index_file).unwrap(), index);
        assert_eq!(repository.git_output(&["rev-parse", "HEAD"]), head);

        let ordinary = "title\n=======\n<<<<<<<literal\n";
        save(ordinary).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), ordinary);
        assert_eq!(repository.git_output(&["show", ":shared.txt"]), ordinary);
    }

    #[test]
    fn conflict_reuse_settings_never_initializes_the_cache_or_changes_the_conflict() {
        let repository = text_conflict_fixture("shared.txt");
        let git_dir = repository.path.join(".git");
        let automatic = conflict_reuse_settings(&repository.path).unwrap();
        assert_eq!(automatic.enabled, None);
        assert!(!automatic.auto_update);

        repository.git(&["config", "rerere.enabled", "true"]);
        repository.git(&["config", "rerere.autoupdate", "true"]);
        let paths = [
            git_dir.join("config"),
            git_dir.join("index"),
            git_dir.join("MERGE_HEAD"),
            repository.path.join("shared.txt"),
        ];
        let before = paths.each_ref().map(|path| fs::read(path).unwrap());
        let enabled = conflict_reuse_settings(&repository.path).unwrap();
        assert_eq!(enabled.enabled, Some(true));
        assert!(enabled.auto_update);
        assert!(!git_dir.join("rr-cache").exists());
        assert!(!git_dir.join("MERGE_RR").exists());
        assert_eq!(paths.each_ref().map(|path| fs::read(path).unwrap()), before);

        repository.git(&["config", "rerere.enabled", "false"]);
        assert_eq!(
            conflict_reuse_settings(&repository.path).unwrap().enabled,
            Some(false)
        );
        repository.git(&["config", "rerere.enabled", "not-a-boolean"]);
        assert_eq!(
            conflict_reuse_settings(&repository.path).unwrap_err().kind,
            "conflictReuseSettingsUnavailable"
        );
        assert!(!git_dir.join("rr-cache").exists());
    }

    fn text_conflict_fixture(file: &str) -> TestRepository {
        let repository = TestRepository::new();
        repository.write(file, "root\n");
        stage_all(&repository.path).unwrap();
        commit(&repository.path, "Base").unwrap();
        create_branch(&repository.path, "feature").unwrap();
        repository.write(file, "feature\n");
        stage_all(&repository.path).unwrap();
        commit(&repository.path, "Feature").unwrap();
        checkout_branch(&repository.path, "main").unwrap();
        repository.write(file, "main\n");
        stage_all(&repository.path).unwrap();
        commit(&repository.path, "Main").unwrap();
        integrate_branch(&repository.path, "feature", "merge").unwrap_err();
        repository
    }

    #[test]
    fn conflict_text_saving_refuses_binary_truncated_and_nul_output() {
        let repository = text_conflict_fixture("shared.txt");
        repository.write("shared.txt", &"large output\n".repeat(MAX_FILE_DIFF_BYTES));
        let preview = conflict_details(&repository.path, "shared.txt").unwrap();
        assert!(preview.truncated);
        assert!(!preview.editable);
        assert!(preview.output.unwrap().len() <= MAX_FILE_DIFF_BYTES);
        assert_eq!(
            resolve_conflict(&repository.path, "shared.txt", "output", Some("short\n"))
                .unwrap_err()
                .kind,
            "conflictNotEditable"
        );
        fs::write(repository.path.join("shared.txt"), b"binary\0file").unwrap();
        let preview = conflict_details(&repository.path, "shared.txt").unwrap();
        assert!(preview.binary);
        assert!(preview.current_exists && preview.incoming_exists);
        assert_eq!(
            resolve_conflict(&repository.path, "shared.txt", "output", Some("short\n"))
                .unwrap_err()
                .kind,
            "conflictNotEditable"
        );
        repository.write("shared.txt", "text\n");
        assert_eq!(
            resolve_conflict(&repository.path, "shared.txt", "output", Some("NUL\0"))
                .unwrap_err()
                .kind,
            "binaryConflictOutput"
        );
        assert_eq!(
            fs::read(repository.path.join("shared.txt")).unwrap(),
            b"text\n"
        );
        resolve_conflict(&repository.path, "shared.txt", "incoming", None).unwrap();
        assert_eq!(
            fs::read(repository.path.join("shared.txt")).unwrap(),
            b"feature\n"
        );
    }

    #[cfg(unix)]
    #[test]
    fn conflict_text_saving_never_follows_working_symlinks() {
        let repository = text_conflict_fixture("shared.txt");
        repository.write("unrelated.txt", "protected\n");
        fs::remove_file(repository.path.join("shared.txt")).unwrap();
        std::os::unix::fs::symlink("unrelated.txt", repository.path.join("shared.txt")).unwrap();
        let preview = conflict_details(&repository.path, "shared.txt").unwrap();
        assert!(!preview.editable);
        assert_eq!(
            resolve_conflict_with_preview(
                &repository.path,
                "shared.txt",
                "output",
                Some("overwrite\n"),
                Some(&preview.state)
            )
            .unwrap_err()
            .kind,
            "conflictNotEditable"
        );
        assert_eq!(
            fs::read(repository.path.join("unrelated.txt")).unwrap(),
            b"protected\n"
        );
        resolve_conflict_with_preview(
            &repository.path,
            "shared.txt",
            "current",
            None,
            Some(&preview.state),
        )
        .unwrap();
        assert!(
            !fs::symlink_metadata(repository.path.join("shared.txt"))
                .unwrap()
                .is_symlink()
        );
        assert_eq!(
            fs::read(repository.path.join("shared.txt")).unwrap(),
            b"main\n"
        );
    }

    #[test]
    fn conflict_side_resolution_is_literal_and_deletion_is_not_empty_output() {
        let repository = text_conflict_fixture("shared[1].txt");
        repository.write("shared1.txt", "unrelated\n");
        repository.git(&["add", "shared1.txt"]);
        let unchanged = run_git(
            &repository.path,
            &["ls-files", "--stage", "--", "shared1.txt"],
        )
        .unwrap()
        .stdout;
        resolve_conflict(&repository.path, "shared[1].txt", "incoming", None).unwrap();
        assert_eq!(
            fs::read(repository.path.join("shared[1].txt")).unwrap(),
            b"feature\n"
        );
        assert_eq!(
            run_git(
                &repository.path,
                &["ls-files", "--stage", "--", "shared1.txt"]
            )
            .unwrap()
            .stdout,
            unchanged
        );
        assert_eq!(
            fs::read(repository.path.join("shared1.txt")).unwrap(),
            b"unrelated\n"
        );
    }

    #[test]
    fn conflict_missing_side_accepts_deletion_or_explicit_empty_file() {
        for resolution in ["incoming", "output"] {
            let repository = TestRepository::new();
            repository.write("shared.txt", "base\n");
            stage_all(&repository.path).unwrap();
            commit(&repository.path, "Base").unwrap();
            create_branch(&repository.path, "feature").unwrap();
            repository.git(&["rm", "shared.txt"]);
            commit(&repository.path, "Delete").unwrap();
            checkout_branch(&repository.path, "main").unwrap();
            repository.write("shared.txt", "changed\n");
            stage_all(&repository.path).unwrap();
            commit(&repository.path, "Modify").unwrap();
            integrate_branch(&repository.path, "feature", "merge").unwrap_err();
            let preview = conflict_details(&repository.path, "shared.txt").unwrap();
            assert!(!preview.incoming_exists);
            assert!(preview.current_exists);
            resolve_conflict_with_preview(
                &repository.path,
                "shared.txt",
                resolution,
                Some(""),
                Some(&preview.state),
            )
            .unwrap();
            if resolution == "incoming" {
                assert!(!repository.path.join("shared.txt").exists());
                assert!(
                    run_git(&repository.path, &["ls-files", "--", "shared.txt"])
                        .unwrap()
                        .stdout
                        .is_empty()
                );
            } else {
                assert_eq!(fs::read(repository.path.join("shared.txt")).unwrap(), b"");
                assert!(
                    !run_git(&repository.path, &["ls-files", "--", "shared.txt"])
                        .unwrap()
                        .stdout
                        .is_empty()
                );
            }
            assert_eq!(read_status(&repository.path).unwrap().conflicted, 0);
        }
    }

    #[test]
    fn inspects_and_resolves_a_text_merge_conflict() {
        let repository = TestRepository::new();
        repository.write("shared.txt", "root\n");
        stage_all(&repository.path).expect("stage root");
        commit(&repository.path, "Root").expect("commit root");
        create_branch(&repository.path, "feature").expect("create feature");
        repository.write("shared.txt", "feature\n");
        stage_all(&repository.path).expect("stage feature");
        commit(&repository.path, "Feature").expect("commit feature");
        checkout_branch(&repository.path, "main").expect("checkout main");
        repository.write("shared.txt", "main\n");
        stage_all(&repository.path).expect("stage main");
        commit(&repository.path, "Main").expect("commit main");

        integrate_branch(&repository.path, "feature", "merge").expect_err("create merge conflict");
        assert!(
            snapshot(&repository.path)
                .expect("read active merge")
                .status
                .merge_in_progress
        );
        let details =
            conflict_details(&repository.path, "shared.txt").expect("inspect conflict stages");
        assert_eq!(details.ancestor.as_deref(), Some("root\n"));
        assert_eq!(details.current.as_deref(), Some("main\n"));
        assert_eq!(details.incoming.as_deref(), Some("feature\n"));
        assert!(!details.binary);

        let index_path = repository.path.join(".git/index");
        let merge_head_path = repository.path.join(".git/MERGE_HEAD");
        let index_before = fs::read(&index_path).expect("read conflicted index");
        let merge_head_before = fs::read(&merge_head_path).expect("read pending merge parent");
        let working_path = repository.path.join("shared.txt");
        let working_before = fs::read(&working_path).expect("read conflict markers");
        let head_before = run_git(&repository.path, &["rev-parse", "HEAD"])
            .expect("read current branch tip")
            .stdout;

        continue_merge(&repository.path).expect_err("unresolved conflicts cannot be committed");
        assert_eq!(fs::read(&index_path).unwrap(), index_before);
        assert_eq!(fs::read(&merge_head_path).unwrap(), merge_head_before);
        assert_eq!(fs::read(&working_path).unwrap(), working_before);
        assert_eq!(
            run_git(&repository.path, &["rev-parse", "HEAD"])
                .unwrap()
                .stdout,
            head_before
        );

        resolve_conflict(&repository.path, "shared.txt", "output", Some("resolved\n"))
            .expect("save resolved output");
        let status = snapshot(&repository.path)
            .expect("read resolved status")
            .status;
        assert_eq!(status.conflicted, 0);
        assert_eq!(status.staged, 1);
        assert_eq!(
            fs::read_to_string(repository.path.join("shared.txt")).expect("read resolution"),
            "resolved\n"
        );
        continue_merge(&repository.path).expect("continue resolved merge");
        assert!(
            !snapshot(&repository.path)
                .expect("read completed merge")
                .status
                .merge_in_progress
        );
    }

    #[test]
    fn aborts_a_conflicted_merge_and_restores_the_original_branch() {
        let repository = TestRepository::new();
        repository.write("shared.txt", "root\n");
        stage_all(&repository.path).expect("stage root");
        commit(&repository.path, "Root").expect("commit root");
        create_branch(&repository.path, "feature").expect("create feature");
        repository.write("shared.txt", "feature\n");
        stage_all(&repository.path).expect("stage feature");
        commit(&repository.path, "Feature").expect("commit feature");
        checkout_branch(&repository.path, "main").expect("checkout main");
        repository.write("shared.txt", "main\n");
        stage_all(&repository.path).expect("stage main");
        commit(&repository.path, "Main").expect("commit main");
        let before = snapshot(&repository.path)
            .expect("read pre-merge head")
            .head_oid;

        integrate_branch(&repository.path, "feature", "merge").expect_err("create merge conflict");
        abort_merge(&repository.path).expect("abort merge");
        let restored = snapshot(&repository.path).expect("read restored merge state");
        assert!(!restored.status.merge_in_progress);
        assert_eq!(restored.status.conflicted, 0);
        assert_eq!(restored.head_oid, before);
        assert_eq!(
            fs::read_to_string(repository.path.join("shared.txt")).expect("read restored file"),
            "main\n"
        );
    }

    #[test]
    fn local_clone_honors_reviewed_branch_and_depth() {
        let origin = TestRepository::new();
        for label in ["first", "second", "third"] {
            origin.git(&["commit", "--allow-empty", "-m", label]);
        }
        origin.git(&["branch", "reviewed", "HEAD^"]);
        let parent = TestRepository::new();
        let checkout = clone_repository_with_options(
            origin.path.to_str().unwrap(),
            &parent.path,
            "shallow",
            &CloneOptions {
                branch: Some("reviewed"),
                depth: Some(1),
                ..CloneOptions::default()
            },
        )
        .expect("local shallow clone");
        let git = |args: &[&str]| {
            let output = run_git(&checkout, args).unwrap();
            assert!(output.status.success(), "{args:?}: {output:?}");
            String::from_utf8_lossy(&output.stdout).trim().to_owned()
        };
        assert_eq!(git(&["branch", "--show-current"]), "reviewed");
        assert_eq!(
            git(&["rev-parse", "HEAD"]),
            origin.git_output(&["rev-parse", "reviewed"]).trim()
        );
        assert_eq!(git(&["rev-parse", "--is-shallow-repository"]), "true");
        assert_eq!(git(&["rev-list", "--count", "HEAD"]), "1");
    }

    #[test]
    fn monorepo_clone_combines_sparse_checkout_and_on_demand_blobs() {
        let origin = TestRepository::new();
        for file in [
            "README",
            "src/app/a.txt",
            "src/sibling.txt",
            "docs/manual.txt",
        ] {
            let path = origin.path.join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, file).unwrap();
        }
        origin.git(&["add", "."]);
        origin.git(&["commit", "-m", "Monorepo fixture"]);
        origin.git(&["config", "uploadpack.allowFilter", "true"]);
        origin.git(&["config", "uploadpack.allowAnySHA1InWant", "true"]);
        let parent = TestRepository::new();
        let remote = origin.path.to_str().unwrap();
        let options = CloneOptions {
            sparse_directories: Some(&["src/app".into()]),
            defer_blobs: true,
            ..CloneOptions::default()
        };
        let checkout = clone_repository_with_options(remote, &parent.path, "checkout", &options)
            .expect("sparse partial clone");
        assert_eq!(
            fs::read_to_string(checkout.join("src/app/a.txt")).unwrap(),
            "src/app/a.txt"
        );
        assert!(checkout.join("README").is_file());
        assert!(checkout.join("src/sibling.txt").is_file());
        assert!(!checkout.join("docs").exists());
        assert!(
            run_git(&checkout, &["status", "--porcelain"])
                .unwrap()
                .stdout
                .is_empty()
        );
        let branch = run_git(&checkout, &["symbolic-ref", "--short", "HEAD"]).unwrap();
        assert_eq!(String::from_utf8_lossy(&branch.stdout).trim(), "main");
        let missing = without_lazy_fetch(|| {
            run_git(
                &checkout,
                &["rev-list", "--objects", "--missing=print", "HEAD"],
            )
        })
        .unwrap();
        assert!(missing.status.success());
        let omitted = origin.git_output(&["rev-parse", "HEAD:docs/manual.txt"]);
        assert!(
            String::from_utf8_lossy(&missing.stdout)
                .lines()
                .any(|line| line.strip_prefix('?') == Some(omitted.trim()))
        );

        origin.git(&["config", "uploadpack.allowFilter", "false"]);
        let error = clone_repository_with_options(remote, &parent.path, "unsupported", &options)
            .unwrap_err();
        assert_eq!(error.kind, "partialCloneUnsupported");
        assert!(parent.path.join("unsupported/.git").is_dir());
        assert!(!parent.path.join("unsupported/README").exists());
    }

    #[test]
    fn monorepo_clone_rejects_bad_options_before_creating_a_destination() {
        let parent = TestRepository::new();
        for (options, kind) in [
            (
                CloneOptions {
                    sparse_directories: Some(&["../outside".into()]),
                    ..CloneOptions::default()
                },
                "invalidSparseCheckoutPath",
            ),
            (
                CloneOptions {
                    recurse_submodules: true,
                    defer_blobs: true,
                    ..CloneOptions::default()
                },
                "incompatibleCloneOptions",
            ),
        ] {
            let error = clone_repository_with_options("unused", &parent.path, "checkout", &options)
                .unwrap_err();
            assert_eq!(error.kind, kind);
            assert!(!parent.path.join("checkout").exists());
        }
    }

    #[test]
    fn monorepo_clone_with_empty_sparse_selection_checks_out_only_root_files() {
        let origin = TestRepository::new();
        origin.write("README", "root");
        fs::create_dir(origin.path.join("docs")).unwrap();
        origin.write("docs/manual.txt", "nested");
        origin.git(&["add", "."]);
        origin.git(&["commit", "-m", "Root and nested files"]);
        let parent = TestRepository::new();
        let checkout = clone_repository_with_options(
            origin.path.to_str().unwrap(),
            &parent.path,
            "root-only",
            &CloneOptions {
                sparse_directories: Some(&[]),
                ..CloneOptions::default()
            },
        )
        .unwrap();
        assert!(checkout.join("README").is_file());
        assert!(!checkout.join("docs").exists());
        assert!(
            run_git(&checkout, &["status", "--porcelain"])
                .unwrap()
                .stdout
                .is_empty()
        );
    }

    #[test]
    fn initializes_and_clones_repositories_into_validated_destinations() {
        let source = TestRepository::new();
        source.write("seed.txt", "seed\n");
        stage_all(&source.path).expect("stage seed");
        commit(&source.path, "Seed").expect("commit seed");
        let parent = std::env::temp_dir().join(format!(
            "git-khronos-destination-{}-{}",
            std::process::id(),
            TEST_ID.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&parent).expect("create destination parent");

        let initialized = initialize_repository(&parent, "new-grove", "trunk", true)
            .expect("initialize repository");
        let initialized_snapshot = snapshot(&initialized).expect("read initialized repository");
        assert_eq!(initialized_snapshot.status.branch.as_deref(), Some("trunk"));
        assert!(initialized.join("README.md").is_file());

        let source_text = source.path.to_string_lossy().into_owned();
        let cloned = clone_repository(&source_text, &parent, "cloned-grove", None, Some(1))
            .expect("clone repository");
        assert_eq!(snapshot(&cloned).expect("read clone").commits.len(), 1);
        let invalid = initialize_repository(&parent, "../escape", "main", false)
            .expect_err("reject a path-like folder name");
        assert_eq!(invalid.kind, "invalidFolderName");

        fs::remove_dir_all(parent).expect("remove destination parent");
    }

    #[test]
    fn ordinary_fetch_keeps_local_tags_and_stale_tracking_refs() {
        let repository = TestRepository::new();
        repository.git(&["commit", "--allow-empty", "-m", "Local seed"]);
        for name in ["origin", "upstream"] {
            let remote = repository.path.join(".git").join(format!("{name}.git"));
            let url = remote.to_str().unwrap();
            repository.git(&["init", "--bare", url]);
            repository.git(&["remote", "add", name, url]);
            repository.git(&["push", name, "HEAD:refs/heads/main"]);
            repository.git(&["update-ref", &format!("refs/remotes/{name}/gone"), "HEAD"]);
        }
        repository.git(&["tag", "-a", "unpublished", "-m", "Only local"]);
        repository.git(&["config", "fetch.pruneTags", "true"]);
        repository.git(&["config", "remote.origin.prune", "true"]);
        repository.git(&["config", "remote.upstream.pruneTags", "true"]);
        let retained = repository.git_output(&[
            "for-each-ref",
            "--format=%(refname) %(objectname)",
            "refs/tags",
            "refs/remotes/origin/gone",
            "refs/remotes/upstream/gone",
        ]);
        let config = fs::read(repository.path.join(".git/config")).unwrap();

        for remote in [Some("origin"), None] {
            match remote {
                Some(remote) => fetch_remote(&repository.path, remote),
                None => fetch(&repository.path),
            }
            .unwrap();
            let actual = repository.git_output(&[
                "for-each-ref",
                "--format=%(refname) %(objectname)",
                "refs/tags",
                "refs/remotes/origin/gone",
                "refs/remotes/upstream/gone",
            ]);
            assert_eq!(actual, retained, "Fetch for {remote:?} must not prune refs");
        }
        assert_eq!(
            fs::read(repository.path.join(".git/config")).unwrap(),
            config
        );
    }

    #[test]
    fn background_fetch_updates_tracking_refs_without_replacing_fetch_head_or_pruning() {
        let repository = TestRepository::new();
        repository.git(&["commit", "--allow-empty", "-m", "Seed"]);
        for name in ["origin", "upstream"] {
            let remote = repository.path.join(".git").join(format!("{name}.git"));
            let url = remote.to_str().unwrap();
            repository.git(&["init", "--bare", url]);
            repository.git(&["remote", "add", name, url]);
            repository.git(&["push", name, "HEAD:refs/heads/main"]);
        }
        let old = repository.git_output(&["rev-parse", "HEAD"]);
        let fetch_head = repository.path.join(".git/FETCH_HEAD");
        let user_fetch_head = format!("{}\t\tbranch 'previous-user-choice'\n", old.trim());
        fs::write(&fetch_head, &user_fetch_head).unwrap();
        repository.git(&["update-ref", "refs/remotes/origin/gone", "HEAD"]);
        repository.git(&["tag", "unpublished"]);
        repository.git(&["config", "fetch.prune", "true"]);
        repository.git(&["config", "remote.origin.pruneTags", "true"]);
        let excluded = repository.path.join(".git/not-a-remote");
        repository.git(&[
            "remote",
            "add",
            "company.Archive",
            excluded.to_str().unwrap(),
        ]);
        repository.git(&["config", "remote.company.Archive.skipFetchAll", "false"]);
        repository.git(&["config", "remote.company.Archive.skipDefaultUpdate", "on"]);
        repository.git(&["config", "remote.upstream.skipDefaultUpdate", "yes"]);
        repository.git(&["config", "remote.upstream.skipFetchAll", "no"]);

        assert!(
            !fetch_if_needed(&repository.path).unwrap(),
            "advertised branches are unchanged; stale refs are not a background update"
        );
        repository.git(&["commit", "--allow-empty", "-m", "New remote branch"]);
        let upstream = repository.path.join(".git/upstream.git");
        // Update the receiver from its own process. Git can associate even
        // a push to a literal URL with the source's configured tracking refs.
        repository.git(&[
            "-C",
            upstream.to_str().unwrap(),
            "fetch",
            "--no-tags",
            "--refmap=",
            repository.path.to_str().unwrap(),
            "HEAD:refs/heads/new",
        ]);
        assert!(
            repository
                .git_output(&["for-each-ref", "refs/remotes/upstream/new"])
                .is_empty()
        );
        let updated = repository.git_output(&["rev-parse", "HEAD"]);
        assert!(fetch_if_needed(&repository.path).unwrap());
        assert_eq!(
            repository
                .git_output(&["rev-parse", "refs/remotes/upstream/new"])
                .trim(),
            updated.trim()
        );
        assert_eq!(
            repository
                .git_output(&["rev-parse", "refs/remotes/origin/gone"])
                .trim(),
            old.trim()
        );
        assert_eq!(
            repository
                .git_output(&["rev-parse", "refs/tags/unpublished"])
                .trim(),
            old.trim()
        );
        assert_eq!(fs::read_to_string(&fetch_head).unwrap(), user_fetch_head);
        assert!(!fetch_if_needed(&repository.path).unwrap());
    }

    #[test]
    fn fetches_updates_from_every_configured_remote() {
        let source = TestRepository::new();
        source.write("seed.txt", "seed\n");
        stage_all(&source.path).expect("stage seed");
        commit(&source.path, "Seed").expect("commit seed");

        let parent = std::env::temp_dir().join(format!(
            "git-khronos-fetch-{}-{}",
            std::process::id(),
            TEST_ID.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&parent).expect("create fetch fixture directory");
        let origin = parent.join("origin.git");
        let upstream = parent.join("upstream.git");
        for remote in [&origin, &upstream] {
            let output = Command::new("git")
                .args(["clone", "--bare"])
                .arg(&source.path)
                .arg(remote)
                .output()
                .expect("create bare remote");
            assert!(
                output.status.success(),
                "create bare remote failed: {}",
                String::from_utf8_lossy(&output.stderr)
            );
        }

        let origin_text = origin.to_string_lossy().into_owned();
        let upstream_text = upstream.to_string_lossy().into_owned();
        let working = clone_repository(&origin_text, &parent, "working", None, None)
            .expect("clone working repository");
        let working_repository = TestRepository {
            path: working.clone(),
        };
        assert!(
            !fetch_if_needed(&working).expect("check unchanged origin"),
            "background synchronization should skip object negotiation when refs are unchanged"
        );
        working_repository.git(&["remote", "add", "upstream", &upstream_text]);
        source.git(&["remote", "add", "origin-fixture", &origin_text]);
        source.git(&["remote", "add", "upstream-fixture", &upstream_text]);

        source.write("seed.txt", "seed\nremote update\n");
        stage_all(&source.path).expect("stage remote update");
        commit(&source.path, "Remote update").expect("commit remote update");
        source.git(&["push", "origin-fixture", "main"]);
        source.git(&["push", "upstream-fixture", "main"]);

        assert!(
            fetch_if_needed(&working).expect("fetch changed remotes"),
            "background synchronization should fetch advertised ref changes"
        );
        assert!(
            !fetch_if_needed(&working).expect("recheck synchronized remotes"),
            "a synchronized repository should return to the cheap no-op path"
        );
        let expected = snapshot(&source.path)
            .expect("read source head")
            .head_oid
            .expect("source head oid");
        let refreshed = snapshot(&working).expect("refresh fetched repository view");
        assert!(
            refreshed
                .commits
                .iter()
                .any(|commit| commit.oid == expected),
            "the repository view should include commits reachable only from updated remote refs"
        );
        for remote_branch in ["origin/main", "upstream/main"] {
            assert!(
                refreshed.branches.iter().any(|branch| {
                    branch.remote && branch.name == remote_branch && branch.oid == expected
                }),
                "the repository view should expose the updated {remote_branch} tip"
            );
        }
        for reference in ["refs/remotes/origin/main", "refs/remotes/upstream/main"] {
            let output = run_git(&working, &["rev-parse", reference]).expect("read remote ref");
            assert!(output.status.success(), "missing fetched ref {reference}");
            assert_eq!(String::from_utf8_lossy(&output.stdout).trim(), expected);
        }

        source.write("seed.txt", "second remote update\n");
        stage_all(&source.path).unwrap();
        commit(&source.path, "Second remote update").unwrap();
        source.git(&["push", "origin-fixture", "main"]);
        let advanced = run_git(&source.path, &["rev-parse", "HEAD"])
            .unwrap()
            .stdout;
        let local_before = run_git(&working, &["rev-parse", "HEAD"]).unwrap().stdout;
        fs::rename(&upstream, parent.join("upstream-offline.git")).unwrap();
        let failure = fetch(&working).unwrap_err();
        assert_eq!(failure.kind, "gitTransportFailure");
        let hint = failure.hint.unwrap();
        assert!(hint.contains("Some remotes may have updated"));
        assert!(hint.contains("Check the remote URL"));
        assert_eq!(
            run_git(&working, &["rev-parse", "refs/remotes/origin/main"])
                .unwrap()
                .stdout,
            advanced
        );
        assert_eq!(
            run_git(&working, &["rev-parse", "HEAD"]).unwrap().stdout,
            local_before
        );

        drop(working_repository);
        fs::remove_dir_all(parent).expect("remove fetch fixture directory");
    }

    #[test]
    fn creates_a_local_tracking_branch_from_a_remote_branch() {
        let source = TestRepository::new();
        source.write("seed.txt", "seed\n");
        stage_all(&source.path).expect("stage seed");
        commit(&source.path, "Seed").expect("commit seed");

        let parent = std::env::temp_dir().join(format!(
            "git-khronos-tracking-{}-{}",
            std::process::id(),
            TEST_ID.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&parent).expect("create tracking fixture directory");
        let remote = parent.join("origin.git");
        let output = Command::new("git")
            .args(["clone", "--bare"])
            .arg(&source.path)
            .arg(&remote)
            .output()
            .expect("create bare remote");
        assert!(
            output.status.success(),
            "create bare remote failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );

        let remote_text = remote.to_string_lossy().into_owned();
        let working = clone_repository(&remote_text, &parent, "working", None, None)
            .expect("clone working repository");
        source.git(&["remote", "add", "fixture", &remote_text]);
        create_branch(&source.path, "remote-feature").expect("create remote feature");
        source.write("feature.txt", "remote feature\n");
        stage_all(&source.path).expect("stage remote feature");
        commit(&source.path, "Remote feature").expect("commit remote feature");
        source.git(&["push", "fixture", "remote-feature"]);

        fetch(&working).expect("fetch remote feature");
        checkout_remote_branch(&working, "origin/remote-feature").expect("create tracking branch");
        let tracked = snapshot(&working).expect("read tracking branch");
        assert_eq!(tracked.status.branch.as_deref(), Some("remote-feature"));
        let branch = tracked
            .branches
            .iter()
            .find(|branch| branch.name == "remote-feature" && !branch.remote)
            .expect("find local tracking branch");
        assert_eq!(branch.upstream.as_deref(), Some("origin/remote-feature"));

        fs::write(working.join("local.txt"), "ahead locally\n").expect("write local change");
        stage_all(&working).expect("stage local change");
        commit(&working, "Advance local feature").expect("commit local change");
        checkout_branch(&working, "main").expect("leave tracking branch");
        let non_current = snapshot(&working).expect("read non-current tracking branch");
        let branch = non_current
            .branches
            .iter()
            .find(|branch| branch.name == "remote-feature" && !branch.remote)
            .expect("find non-current tracking branch");
        assert_eq!(branch.tracking.as_deref(), Some("ahead 1"));

        fs::remove_dir_all(parent).expect("remove tracking fixture directory");
    }

    #[test]
    fn remote_checkout_fast_forward_refuses_to_overwrite_an_ignored_file() {
        let local = TestRepository::new();
        local.git(&["commit", "--allow-empty", "-m", "Seed"]);
        let old = local.git_output(&["rev-parse", "HEAD"]);
        let receiver = local.path.join(".git/receiver.git");
        let url = receiver.to_str().unwrap();
        local.git(&["init", "--bare", url]);
        local.git(&["remote", "add", "origin", url]);
        local.git(&["push", "origin", "HEAD:refs/heads/topic"]);
        local.git(&["branch", "--track", "topic", "origin/topic"]);
        local.git(&["switch", "-c", "publisher"]);
        local.write("settings.local", "New tracked upstream settings\n");
        local.git(&["add", "settings.local"]);
        local.git(&["commit", "-m", "Track upstream settings"]);
        let incoming = local.git_output(&["rev-parse", "HEAD"]);
        local.git(&["push", url, "HEAD:refs/heads/topic"]);
        local.git(&["switch", "main"]);
        fs::write(local.path.join(".git/info/exclude"), "/settings.local\n").unwrap();
        local.write("settings.local", "Keep these ignored local settings\n");
        let before_index = local.git_output(&["ls-files", "--stage", "-z"]);

        let error =
            sync_checkout_remote_branch(&local.path, "origin/topic", &CancellationToken::default())
                .unwrap_err();

        assert_eq!(error.kind, "remoteCheckoutUpdateFailed");
        assert_eq!(
            local
                .git_output(&["symbolic-ref", "--short", "HEAD"])
                .trim(),
            "topic"
        );
        assert_eq!(local.git_output(&["rev-parse", "HEAD"]), old);
        assert_eq!(
            local.git_output(&["rev-parse", "refs/remotes/origin/topic"]),
            incoming
        );
        assert_eq!(
            local.git_output(&["ls-files", "--stage", "-z"]),
            before_index
        );
        assert_eq!(
            fs::read_to_string(local.path.join("settings.local")).unwrap(),
            "Keep these ignored local settings\n"
        );
    }

    #[test]
    fn sync_checkout_remote_branch_handles_fresh_branch_and_divergence() {
        let source = TestRepository::new();
        source.write("seed.txt", "seed\n");
        stage_all(&source.path).unwrap();
        commit(&source.path, "Seed").unwrap();
        let parent = std::env::temp_dir().join(format!(
            "git-khronos-remote-sync-{}-{}",
            std::process::id(),
            TEST_ID.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&parent).unwrap();
        let remote = parent.join("origin.git");
        let output = Command::new("git")
            .args(["clone", "--bare"])
            .arg(&source.path)
            .arg(&remote)
            .output()
            .unwrap();
        assert!(output.status.success());
        let remote_text = remote.to_string_lossy().into_owned();
        let working = clone_repository(&remote_text, &parent, "working", None, None).unwrap();
        source.git(&["remote", "add", "fixture", &remote_text]);
        create_branch(&source.path, "topic").unwrap();
        source.write("feature.txt", "first\n");
        stage_all(&source.path).unwrap();
        commit(&source.path, "Remote feature").unwrap();
        source.git(&["push", "fixture", "topic"]);
        let token = CancellationToken::default();
        let cancelled = CancellationToken::default();
        cancelled.cancel();
        assert_eq!(
            sync_checkout_remote_branch(&working, "origin/topic", &cancelled)
                .unwrap_err()
                .kind,
            "operationCancelled"
        );
        assert_eq!(
            snapshot(&working).unwrap().status.branch.as_deref(),
            Some("main")
        );
        assert_eq!(
            sync_checkout_remote_branch(&working, "origin/topic", &token).unwrap(),
            RemoteCheckoutOutcome::Created
        );
        assert_eq!(
            snapshot(&working).unwrap().status.branch.as_deref(),
            Some("topic")
        );
        assert_eq!(
            sync_checkout_remote_branch(&working, "origin/topic", &token).unwrap(),
            RemoteCheckoutOutcome::UpToDate
        );

        source.write("feature.txt", "second\n");
        stage_all(&source.path).unwrap();
        commit(&source.path, "Advance remote").unwrap();
        source.git(&["push", "fixture", "topic"]);
        fs::write(working.join("feature.txt"), "uncommitted\n").unwrap();
        assert!(sync_checkout_remote_branch(&working, "origin/topic", &token).is_err());
        assert_eq!(
            fs::read_to_string(working.join("feature.txt")).unwrap(),
            "uncommitted\n"
        );
        fs::write(working.join("feature.txt"), "first\n").unwrap();
        fs::write(working.join("seed.txt"), "uncommitted seed\n").unwrap();
        fs::write(working.join("untracked.txt"), "untracked\n").unwrap();
        assert_eq!(
            sync_checkout_remote_branch(&working, "origin/topic", &token).unwrap(),
            RemoteCheckoutOutcome::Updated
        );
        assert_eq!(
            fs::read_to_string(working.join("feature.txt")).unwrap(),
            "second\n"
        );
        assert_eq!(
            fs::read_to_string(working.join("seed.txt")).unwrap(),
            "uncommitted seed\n"
        );
        assert_eq!(
            fs::read_to_string(working.join("untracked.txt")).unwrap(),
            "untracked\n"
        );
        fs::write(working.join("seed.txt"), "seed\n").unwrap();
        fs::remove_file(working.join("untracked.txt")).unwrap();

        fs::write(working.join("local.txt"), "local\n").unwrap();
        stage_all(&working).unwrap();
        commit(&working, "Local advance").unwrap();
        checkout_branch(&working, "main").unwrap();
        assert_eq!(
            sync_checkout_remote_branch(&working, "origin/topic", &token).unwrap(),
            RemoteCheckoutOutcome::Ahead
        );

        checkout_branch(&working, "main").unwrap();
        let occupied = parent.join("occupied");
        let occupied_text = occupied.to_str().unwrap();
        run_mutation(
            &working,
            &["worktree", "add", occupied_text, "topic"],
            "create test worktree",
        )
        .unwrap();
        let error = sync_checkout_remote_branch(&working, "origin/topic", &token).unwrap_err();
        assert_eq!(error.kind, "branchInAnotherWorktree");
        assert!(error.message.contains(occupied_text));
        run_mutation(
            &working,
            &["worktree", "remove", occupied_text],
            "remove test worktree",
        )
        .unwrap();

        source.write("remote.txt", "remote\n");
        stage_all(&source.path).unwrap();
        commit(&source.path, "Independent remote advance").unwrap();
        source.git(&["push", "fixture", "topic"]);
        checkout_branch(&working, "main").unwrap();
        assert_eq!(
            sync_checkout_remote_branch(&working, "origin/topic", &token).unwrap(),
            RemoteCheckoutOutcome::Diverged
        );
        assert_eq!(
            snapshot(&working).unwrap().status.branch.as_deref(),
            Some("topic")
        );
        assert!(working.join("local.txt").exists());
        assert!(!working.join("remote.txt").exists());

        source.git(&["push", "fixture", "--delete", "topic"]);
        assert_eq!(
            sync_checkout_remote_branch(&working, "origin/topic", &token)
                .unwrap_err()
                .kind,
            "remoteBranchDeleted"
        );
        assert_eq!(
            snapshot(&working).unwrap().status.branch.as_deref(),
            Some("topic")
        );

        create_branch(&source.path, "slash-feature").unwrap();
        source.git(&["push", "fixture", "slash-feature"]);
        run_mutation(
            &working,
            &["remote", "add", "upstream/team", &remote_text],
            "add test remote",
        )
        .unwrap();
        assert_eq!(
            sync_checkout_remote_branch(&working, "upstream/team/slash-feature", &token).unwrap(),
            RemoteCheckoutOutcome::Created
        );
        let tracked = snapshot(&working).unwrap();
        assert_eq!(tracked.status.branch.as_deref(), Some("slash-feature"));
        assert_eq!(
            tracked
                .branches
                .iter()
                .find(|branch| !branch.remote && branch.name == "slash-feature")
                .unwrap()
                .upstream
                .as_deref(),
            Some("upstream/team/slash-feature")
        );
        run_mutation(
            &working,
            &[
                "config",
                "--add",
                "remote.origin.fetch",
                "+refs/heads/*:refs/remotes/upstream/team/*",
            ],
            "add overlapping test mapping",
        )
        .unwrap();
        assert_eq!(
            sync_checkout_remote_branch(&working, "upstream/team/slash-feature", &token)
                .unwrap_err()
                .kind,
            "ambiguousRemoteBranch"
        );
        run_mutation(
            &working,
            &["remote", "add", "precise", &remote_text],
            "add exact mapping remote",
        )
        .unwrap();
        run_mutation(
            &working,
            &[
                "config",
                "--replace-all",
                "remote.precise.fetch",
                "+refs/heads/slash-feature:refs/remotes/precise/alias",
            ],
            "set exact test mapping",
        )
        .unwrap();
        assert_eq!(
            sync_checkout_remote_branch(&working, "precise/alias", &token).unwrap(),
            RemoteCheckoutOutcome::UpToDate
        );
        run_mutation(
            &working,
            &[
                "config",
                "--add",
                "remote.precise.fetch",
                "^refs/heads/slash-feature",
            ],
            "exclude exact test mapping",
        )
        .unwrap();
        assert_eq!(
            sync_checkout_remote_branch(&working, "precise/alias", &token)
                .unwrap_err()
                .kind,
            "ambiguousRemoteBranch"
        );
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn sets_and_unsets_a_local_branch_upstream() {
        let repository = TestRepository::new();
        repository.write("seed.txt", "seed\n");
        stage_all(&repository.path).expect("stage seed");
        commit(&repository.path, "Seed").expect("commit seed");
        let oid = snapshot(&repository.path)
            .expect("read seed")
            .head_oid
            .expect("seed oid");
        let repository_path = repository.path.to_string_lossy().into_owned();
        repository.git(&["remote", "add", "origin", &repository_path]);
        repository.git(&["branch", "feature"]);
        repository.git(&["update-ref", "refs/remotes/origin/feature", &oid]);

        set_branch_upstream(&repository.path, "feature", Some("origin/feature"))
            .expect("set upstream");
        let tracked = snapshot(&repository.path).expect("read tracked branch");
        let feature = tracked
            .branches
            .iter()
            .find(|branch| branch.name == "feature" && !branch.remote)
            .expect("find feature branch");
        assert_eq!(feature.upstream.as_deref(), Some("origin/feature"));

        set_branch_upstream(&repository.path, "feature", None).expect("unset upstream");
        let untracked = snapshot(&repository.path).expect("read untracked branch");
        let feature = untracked
            .branches
            .iter()
            .find(|branch| branch.name == "feature" && !branch.remote)
            .expect("find feature branch");
        assert_eq!(feature.upstream, None);
    }

    #[test]
    fn selected_branch_push_leaves_unselected_tags_and_branches_local() {
        let repository = TestRepository::new();
        repository.git(&["commit", "--allow-empty", "-m", "Selected"]);
        let remote = repository.path.join(".git").join("receiver.git");
        let url = remote.to_str().unwrap();
        repository.git(&["init", "--bare", url]);
        repository.git(&["remote", "add", "origin", url]);
        repository.git(&["branch", "private-branch"]);
        repository.git(&["tag", "-a", "private-tag", "-m", "Unselected"]);
        repository.git(&["config", "push.followTags", "true"]);
        repository.git(&["config", "remote.origin.push", "refs/heads/*:refs/heads/*"]);
        let head = repository.git_output(&["rev-parse", "HEAD"]);

        push_to_remote_at_head_cancellable(
            &repository.path,
            "origin",
            "selected",
            head.trim(),
            &CancellationToken::default(),
        )
        .unwrap();

        assert_eq!(
            repository
                .git_output(&["--git-dir", url, "for-each-ref", "--format=%(refname)"])
                .trim(),
            "refs/heads/selected"
        );
        assert_eq!(
            repository
                .git_output(&["--git-dir", url, "rev-parse", "refs/heads/selected"])
                .trim(),
            head.trim()
        );
        assert_eq!(
            repository
                .git_output(&["config", "--get", "push.followTags"])
                .trim(),
            "true"
        );
    }

    #[test]
    fn selected_branch_push_updates_parent_despite_submodules_only_config() {
        let repository = TestRepository::new();
        repository.git(&["commit", "--allow-empty", "-m", "Parent"]);
        let remote = repository.path.join(".git").join("receiver.git");
        let url = remote.to_str().unwrap();
        repository.git(&["init", "--bare", url]);
        repository.git(&["remote", "add", "origin", url]);
        repository.git(&["config", "push.recurseSubmodules", "only"]);

        push_to_remote(&repository.path, "origin", "parent").unwrap();

        let refs =
            repository.git_output(&["--git-dir", url, "for-each-ref", "--format=%(refname)"]);
        assert_eq!(refs.trim(), "refs/heads/parent");
        assert_eq!(
            repository
                .git_output(&["config", "--get", "push.recurseSubmodules"])
                .trim(),
            "only"
        );
    }

    #[test]
    fn publish_branch_pushes_main_while_dev_and_its_dirty_index_stay_untouched() {
        let repository = TestRepository::new();
        repository.git(&["commit", "--allow-empty", "-m", "Shared base"]);
        let remote = repository.path.join(".git/receiver.git");
        let url = remote.to_str().unwrap();
        repository.git(&["init", "--bare", url]);
        repository.git(&["remote", "add", "origin", url]);
        repository.git(&["push", "origin", "refs/heads/main:refs/heads/main"]);
        repository.git(&["branch", "dev"]);
        repository.git(&["commit", "--allow-empty", "-m", "Selected main"]);
        let main = repository.git_output(&["rev-parse", "HEAD"]);
        repository.git(&["checkout", "dev"]);
        repository.git(&["commit", "--allow-empty", "-m", "Private dev"]);
        let dev = repository.git_output(&["rev-parse", "HEAD"]);
        repository.write("draft", "staged");
        repository.git(&["add", "draft"]);
        repository.write("draft", "unstaged");
        let index = fs::read(repository.path.join(".git/index")).unwrap();

        publish_branch_cancellable(
            &repository.path,
            "origin",
            "main",
            main.trim(),
            url,
            &CancellationToken::default(),
        )
        .unwrap();

        assert_eq!(
            repository
                .git_output(&[
                    "--git-dir",
                    url,
                    "for-each-ref",
                    "--format=%(refname) %(objectname)"
                ])
                .trim(),
            format!("refs/heads/main {}", main.trim())
        );
        assert_eq!(
            repository
                .git_output(&["rev-parse", "--abbrev-ref", "main@{upstream}"])
                .trim(),
            "origin/main"
        );
        assert!(
            repository
                .git_output(&["config", "--get", "branch.dev.remote"])
                .is_empty()
        );
        assert_eq!(
            repository.git_output(&["symbolic-ref", "HEAD"]).trim(),
            "refs/heads/dev"
        );
        assert_eq!(repository.git_output(&["rev-parse", "HEAD"]), dev);
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read(repository.path.join("draft")).unwrap(),
            b"unstaged"
        );
    }

    #[test]
    fn publish_branch_rejects_stale_indirect_or_expanded_targets_and_non_fast_forwards() {
        let repository = TestRepository::new();
        repository.git(&["commit", "--allow-empty", "-m", "Selected main"]);
        let main = repository.git_output(&["rev-parse", "HEAD"]);
        repository.git(&["checkout", "-b", "dev"]);
        repository.git(&["commit", "--allow-empty", "-m", "Later dev"]);
        let dev = repository.git_output(&["rev-parse", "HEAD"]);
        let remote = repository.path.join(".git/receiver.git");
        let other = repository.path.join(".git/other.git");
        let url = remote.to_str().unwrap();
        let other_url = other.to_str().unwrap();
        for path in [url, other_url] {
            repository.git(&["init", "--bare", path]);
        }
        repository.git(&["remote", "add", "origin", url]);
        let reject = || {
            publish_branch_cancellable(
                &repository.path,
                "origin",
                "main",
                main.trim(),
                url,
                &CancellationToken::default(),
            )
            .unwrap_err()
        };

        repository.git(&["branch", "-f", "main", "dev"]);
        assert_eq!(reject().kind, "stalePublishReview");
        repository.git(&["branch", "-f", "main", main.trim()]);
        repository.git(&["config", "remote.origin.pushurl", other_url]);
        assert_eq!(reject().kind, "stalePublishReview");
        repository.git(&["config", "remote.origin.pushurl", url]);
        repository.git(&["config", "--add", "remote.origin.pushurl", other_url]);
        assert_eq!(reject().kind, "multiplePublishDestinations");
        repository.git(&["config", "--unset-all", "remote.origin.pushurl"]);
        repository.git(&["branch", "alias-target", main.trim()]);
        repository.git(&["symbolic-ref", "refs/heads/main", "refs/heads/alias-target"]);
        assert_eq!(reject().kind, "indirectPublishBranch");
        repository.git(&["symbolic-ref", "--delete", "refs/heads/main"]);
        repository.git(&["branch", "main", main.trim()]);
        for path in [url, other_url] {
            assert!(
                repository
                    .git_output(&["--git-dir", path, "for-each-ref"])
                    .is_empty()
            );
        }
        repository.git(&["push", "origin", "HEAD:refs/heads/main"]);
        reject();
        assert_eq!(
            repository.git_output(&["--git-dir", url, "rev-parse", "refs/heads/main"]),
            dev
        );
        assert!(
            repository
                .git_output(&["config", "--get-regexp", "^branch\\."])
                .is_empty()
        );
    }

    #[test]
    fn publish_branch_uses_qualified_names_when_a_tag_has_the_same_name() {
        let repository = TestRepository::new();
        repository.git(&["commit", "--allow-empty", "-m", "Publishable branch"]);
        repository.git(&["branch", "release"]);
        repository.git(&["tag", "-a", "release", "-m", "Do not publish this tag"]);
        repository.git(&[
            "commit",
            "--allow-empty",
            "-m",
            "Current checkout is different",
        ]);
        repository.git(&["config", "push.followTags", "true"]);
        let remote = repository.path.join(".git").join("receiver.git");
        let url = remote.to_str().unwrap();
        repository.git(&["init", "--bare", url]);
        repository.git(&["remote", "add", "origin", url]);

        publish_branch(&repository.path, "origin", "release").unwrap();

        assert_eq!(
            repository
                .git_output(&["--git-dir", url, "for-each-ref", "--format=%(refname)"])
                .trim(),
            "refs/heads/release"
        );
        assert_eq!(
            repository
                .git_output(&["--git-dir", url, "rev-parse", "refs/heads/release"])
                .trim(),
            repository
                .git_output(&["rev-parse", "refs/heads/release"])
                .trim()
        );
        assert_eq!(
            repository
                .git_output(&["config", "--get", "branch.release.remote"])
                .trim(),
            "origin"
        );
        assert_eq!(
            repository
                .git_output(&["config", "--get", "branch.release.merge"])
                .trim(),
            "refs/heads/release"
        );
    }

    #[test]
    fn reviewed_force_push_updates_only_the_leased_branch_and_retains_config() {
        let repository = TestRepository::new();
        repository.git(&["commit", "--allow-empty", "-m", "Seed updates"]);
        let remote = repository.path.join(".git").join("receiver.git");
        let url = remote.to_str().unwrap();
        repository.git(&["init", "--bare", url]);
        repository.git(&["remote", "add", "team/upstream", url]);
        repository.git(&[
            "push",
            "team/upstream",
            "HEAD:refs/heads/selected",
            "HEAD:refs/heads/keep",
        ]);
        let old = repository.git_output(&["rev-parse", "HEAD"]);
        repository.git(&[
            "commit",
            "--amend",
            "--allow-empty",
            "-m",
            "Rewritten selected branch",
        ]);
        let head = repository.git_output(&["rev-parse", "HEAD"]);
        repository.git(&["branch", "unpublished"]);
        repository.git(&["tag", "-a", "private", "-m", "Unselected annotation"]);
        repository.git(&["config", "push.followTags", "true"]);
        repository.git(&["config", "push.recurseSubmodules", "only"]);
        let config = fs::read(repository.path.join(".git/config")).unwrap();
        let review = review_push_destination(&repository.path, "team/upstream").unwrap();

        push_force_with_lease_to_remote(
            &repository.path,
            "team/upstream",
            "selected",
            old.trim(),
            head.trim(),
            &review.state,
        )
        .unwrap();

        let refs =
            repository.git_output(&["--git-dir", url, "for-each-ref", "--format=%(refname)"]);
        assert_eq!(refs.trim(), "refs/heads/keep\nrefs/heads/selected");
        assert_eq!(
            repository
                .git_output(&["--git-dir", url, "rev-parse", "refs/heads/keep"])
                .trim(),
            old.trim()
        );
        assert_eq!(
            repository
                .git_output(&["--git-dir", url, "rev-parse", "refs/heads/selected"])
                .trim(),
            head.trim()
        );
        assert_eq!(
            fs::read(repository.path.join(".git/config")).unwrap(),
            config
        );
    }

    #[test]
    fn selected_branch_push_does_not_override_the_remote_mirror_policy() {
        let repository = TestRepository::new();
        repository.git(&["commit", "--allow-empty", "-m", "Local branch"]);
        let remote = repository.path.join(".git").join("receiver.git");
        let url = remote.to_str().unwrap();
        repository.git(&["init", "--bare", url]);
        repository.git(&["remote", "add", "mirror", url]);
        repository.git(&["config", "remote.mirror.mirror", "true"]);

        assert!(push_to_remote(&repository.path, "mirror", "selected").is_err());
        assert!(
            repository
                .git_output(&["--git-dir", url, "for-each-ref"])
                .is_empty()
        );
        assert_eq!(
            repository
                .git_output(&["config", "--get", "remote.mirror.mirror"])
                .trim(),
            "true"
        );
    }

    #[test]
    fn publishes_a_local_branch_and_sets_its_upstream() {
        let repository = TestRepository::new();
        repository.write("seed.txt", "seed\n");
        stage_all(&repository.path).expect("stage seed");
        commit(&repository.path, "Seed").expect("commit seed");
        create_branch(&repository.path, "feature").expect("create feature branch");

        let parent = std::env::temp_dir().join(format!(
            "git-khronos-publish-{}-{}",
            std::process::id(),
            TEST_ID.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&parent).expect("create publish fixture directory");
        let remote = parent.join("origin.git");
        let output = Command::new("git")
            .args(["init", "--bare"])
            .arg(&remote)
            .output()
            .expect("create bare remote");
        assert!(output.status.success(), "create bare remote");
        let remote_text = remote.to_string_lossy().into_owned();
        repository.git(&["remote", "add", "origin", &remote_text]);

        publish_branch(&repository.path, "origin", "feature").expect("publish feature");
        let published = snapshot(&repository.path).expect("read published branch");
        let feature = published
            .branches
            .iter()
            .find(|branch| branch.name == "feature" && !branch.remote)
            .expect("find feature branch");
        assert_eq!(feature.upstream.as_deref(), Some("origin/feature"));
        assert!(
            published
                .remotes
                .iter()
                .any(|remote| remote.name == "origin")
        );

        let output = Command::new("git")
            .arg("--git-dir")
            .arg(&remote)
            .args(["show-ref", "--verify", "--quiet", "refs/heads/feature"])
            .output()
            .expect("read published remote branch");
        assert!(
            output.status.success(),
            "remote feature branch should exist"
        );
        fs::remove_dir_all(parent).expect("remove publish fixture directory");
    }

    #[test]
    fn pushes_only_to_the_selected_remote() {
        let repository = TestRepository::new();
        repository.write("seed.txt", "seed\n");
        stage_all(&repository.path).expect("stage seed");
        commit(&repository.path, "Seed").expect("commit seed");

        let parent = std::env::temp_dir().join(format!(
            "git-khronos-selected-remote-{}-{}",
            std::process::id(),
            TEST_ID.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&parent).expect("create selected remote fixture directory");
        let origin = parent.join("origin.git");
        let upstream = parent.join("upstream.git");
        for remote in [&origin, &upstream] {
            let output = Command::new("git")
                .args(["init", "--bare"])
                .arg(remote)
                .output()
                .expect("create bare remote");
            assert!(output.status.success(), "create bare remote");
        }
        let origin_text = origin.to_string_lossy().into_owned();
        let upstream_text = upstream.to_string_lossy().into_owned();
        repository.git(&["remote", "add", "origin", &origin_text]);
        repository.git(&["remote", "add", "upstream", &upstream_text]);

        push_to_remote(&repository.path, "upstream", "main").expect("push selected remote");

        let has_branch = |remote: &Path| {
            Command::new("git")
                .arg("--git-dir")
                .arg(remote)
                .args(["show-ref", "--verify", "--quiet", "refs/heads/main"])
                .status()
                .expect("inspect remote branch")
                .success()
        };
        assert!(!has_branch(&origin), "origin must remain untouched");
        assert!(has_branch(&upstream), "selected remote must receive main");
        repository.git(&["branch", "--set-upstream-to=upstream/main", "main"]);
        let reviewed = repository.git_output(&["rev-parse", "HEAD"]);
        let reviewed = reviewed.trim();
        repository.write("next.txt", "next\n");
        stage_all(&repository.path).expect("stage next commit");
        commit(&repository.path, "Advance local branch").expect("commit local change");
        assert_eq!(
            snapshot(&repository.path)
                .expect("before push")
                .status
                .ahead,
            1
        );
        let refused = push_to_remote_at_head_cancellable(
            &repository.path,
            "upstream",
            "main",
            reviewed,
            &CancellationToken::default(),
        )
        .unwrap_err();
        assert_eq!(refused.kind, "stalePushHead");
        let remote_head = Command::new("git")
            .arg("--git-dir")
            .arg(&upstream)
            .args(["rev-parse", "refs/heads/main"])
            .output()
            .expect("read actual remote tip");
        assert!(remote_head.status.success());
        assert_eq!(
            String::from_utf8_lossy(&remote_head.stdout).trim(),
            reviewed
        );

        let current = repository.git_output(&["rev-parse", "HEAD"]);
        push_to_remote_at_head_cancellable(
            &repository.path,
            "upstream",
            "main",
            current.trim(),
            &CancellationToken::default(),
        )
        .expect("push next commit");
        let synchronized = snapshot_with_limits_fast(&repository.path, 50, 50)
            .expect("snapshot immediately after push");
        assert_eq!(synchronized.status.ahead, 0);
        assert_eq!(synchronized.status.behind, 0);
        let local = synchronized
            .branches
            .iter()
            .find(|branch| branch.current)
            .expect("local branch");
        let remote = synchronized
            .branches
            .iter()
            .find(|branch| branch.name == "upstream/main")
            .expect("remote branch");
        assert_eq!(local.oid, remote.oid);
        assert!(local.tracking.is_none());
        let tip = synchronized
            .commits
            .iter()
            .find(|commit| commit.oid == local.oid)
            .expect("tip commit");
        assert!(
            tip.decorations
                .iter()
                .any(|decoration| decoration == "upstream/main")
        );
        assert!(
            synchronized
                .commits
                .iter()
                .filter(|commit| commit.oid != local.oid)
                .all(|commit| !commit
                    .decorations
                    .iter()
                    .any(|decoration| decoration == "upstream/main"))
        );
        fs::remove_dir_all(parent).expect("remove selected remote fixture directory");
    }

    #[cfg(unix)]
    #[test]
    fn reviewed_push_keeps_its_source_when_head_moves_after_preflight() {
        use std::os::unix::fs::PermissionsExt;
        const FIXTURE: &str = "KHRONOS_REVIEWED_PUSH_FIXTURE";
        if let Some(path) = std::env::var_os(FIXTURE) {
            let path = PathBuf::from(path);
            let expected = std::env::var("KHRONOS_REVIEWED_PUSH_EXPECTED").unwrap();
            push_to_remote_at_head_cancellable(
                &path,
                "origin",
                "reviewed",
                &expected,
                &CancellationToken::default(),
            )
            .unwrap();
            return;
        }

        let repository = TestRepository::new();
        repository.write("review.txt", "reviewed\n");
        repository.git(&["add", "--", "review.txt"]);
        repository.git(&["commit", "-m", "Reviewed commit"]);
        let expected = repository.git_output(&["rev-parse", "HEAD"]);
        let expected = expected.trim();
        repository.write("review.txt", "not reviewed\n");
        repository.git(&["commit", "-am", "Later commit"]);
        let later = repository.git_output(&["rev-parse", "HEAD"]);
        let later = later.trim();
        repository.git(&["reset", "--hard", expected]);
        let remote = repository.path.join(".git").join("receiver.git");
        repository.git(&["init", "--bare", remote.to_str().unwrap()]);
        repository.git(&["remote", "add", "origin", remote.to_str().unwrap()]);
        let bin = repository.path.join(".git").join("git-shim");
        fs::create_dir(&bin).unwrap();
        let git = bin.join("git");
        fs::write(&git, r#"#!/bin/sh
if [ "$1" = -C ] && [ "$2" = "$KHRONOS_REVIEWED_PUSH_FIXTURE" ]; then
    for argument in "$@"; do
        if [ "$argument" = push ]; then
            "$KHRONOS_REVIEWED_PUSH_REAL_GIT" -C "$2" update-ref HEAD "$KHRONOS_REVIEWED_PUSH_LATER" "$KHRONOS_REVIEWED_PUSH_EXPECTED" || exit 1
            break
        fi
    done
fi
exec "$KHRONOS_REVIEWED_PUSH_REAL_GIT" "$@"
"#).unwrap();
        fs::set_permissions(git, fs::Permissions::from_mode(0o700)).unwrap();
        let real = Command::new("sh")
            .args(["-c", "command -v git"])
            .output()
            .unwrap();
        assert!(real.status.success());
        let search = std::env::join_paths(std::iter::once(bin).chain(std::env::split_paths(
            &std::env::var_os("PATH").unwrap_or_default(),
        )))
        .unwrap();
        let child = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "tests::reviewed_push_keeps_its_source_when_head_moves_after_preflight",
            ])
            .env("PATH", search)
            .env(FIXTURE, &repository.path)
            .env(
                "KHRONOS_REVIEWED_PUSH_REAL_GIT",
                String::from_utf8_lossy(&real.stdout).trim(),
            )
            .env("KHRONOS_REVIEWED_PUSH_EXPECTED", expected)
            .env("KHRONOS_REVIEWED_PUSH_LATER", later)
            .output()
            .unwrap();
        assert!(
            child.status.success(),
            "{}",
            String::from_utf8_lossy(&child.stdout)
        );
        let remote_head = repository.git_output(&[
            "--git-dir",
            remote.to_str().unwrap(),
            "rev-parse",
            "refs/heads/reviewed",
        ]);
        assert_eq!(
            repository.git_output(&["rev-parse", "HEAD"]).trim(),
            later,
            "the shim must really move HEAD before running push"
        );
        assert_eq!(remote_head.trim(), expected);
    }

    #[test]
    fn force_push_review_refuses_a_rebound_push_destination() {
        for mode in ["pushurl", "pushInsteadOf", "insteadOf"] {
            let repository = TestRepository::new();
            repository.write("story.txt", "reviewed remote base\n");
            stage_all(&repository.path).unwrap();
            commit(&repository.path, "Reviewed remote base").unwrap();
            let base = snapshot(&repository.path).unwrap().head_oid.unwrap();
            let remotes = repository.path.join(".git/owned-force-destinations");
            fs::create_dir_all(&remotes).unwrap();
            let first = remotes.join("first.git");
            let second = remotes.join("second.git");
            for remote in [&first, &second] {
                let output = run_git(
                    &repository.path,
                    &["init", "--bare", remote.to_str().unwrap()],
                )
                .unwrap();
                ensure_success("initialize owned bare fixture", &output).unwrap();
            }
            repository.git(&["remote", "add", "origin", first.to_str().unwrap()]);
            publish_branch(&repository.path, "origin", "main").unwrap();
            repository.git(&["push", second.to_str().unwrap(), "HEAD:refs/heads/main"]);
            if mode != "pushurl" {
                repository.git(&["config", "remote.origin.url", "owned-destination:"]);
                let key = format!("url.{}.{mode}", first.display());
                repository.git(&["config", &key, "owned-destination:"]);
            }
            assert_eq!(
                remote_url(&repository.path, "origin", true).unwrap(),
                first.to_str().unwrap()
            );
            let destination = review_push_destination(&repository.path, "origin")
                .unwrap()
                .state;
            repository.write("story.txt", "reviewed replacement commit\n");
            stage_all(&repository.path).unwrap();
            commit(&repository.path, "Reviewed replacement commit").unwrap();
            let head = snapshot(&repository.path).unwrap().head_oid.unwrap();
            // Both destinations have the reviewed object ID, so an OID lease alone
            // cannot identify the destination the user originally reviewed.
            if mode == "pushurl" {
                repository.git(&[
                    "remote",
                    "set-url",
                    "--push",
                    "origin",
                    second.to_str().unwrap(),
                ]);
            } else {
                repository.git(&[
                    "config",
                    "--unset",
                    &format!("url.{}.{mode}", first.display()),
                ]);
                repository.git(&[
                    "config",
                    &format!("url.{}.{mode}", second.display()),
                    "owned-destination:",
                ]);
            }
            let result = push_force_with_lease_to_remote(
                &repository.path,
                "origin",
                "main",
                &base,
                &head,
                &destination,
            );
            let tip = |remote: &Path| {
                let output = run_git(remote, &["rev-parse", "refs/heads/main"]).unwrap();
                ensure_success("inspect owned bare fixture", &output).unwrap();
                String::from_utf8(output.stdout).unwrap().trim().to_owned()
            };
            assert_eq!(tip(&first), base, "The original remote changed");
            assert_eq!(
                tip(&second),
                base,
                "The rebound remote was written without a new destination review"
            );
            assert!(result.is_err(), "Changed destination was accepted");
            let fresh = review_push_destination(&repository.path, "origin").unwrap();
            push_force_with_lease_to_remote(
                &repository.path,
                "origin",
                "main",
                &base,
                &head,
                &fresh.state,
            )
            .unwrap();
            assert_eq!(tip(&first), base);
            assert_eq!(tip(&second), head);
        }
    }

    #[test]
    fn force_push_review_covers_added_destinations_and_fresh_multi_url_push() {
        for suffix in ["pushurl", "url"] {
            let repository = TestRepository::new();
            repository.write("story.txt", "remote base\n");
            stage_all(&repository.path).unwrap();
            commit(&repository.path, "Remote base").unwrap();
            let base = snapshot(&repository.path).unwrap().head_oid.unwrap();
            let root = repository.path.join(".git/owned-multi-push");
            fs::create_dir_all(&root).unwrap();
            let first = root.join("first.git");
            let second = root.join("second.git");
            for remote in [&first, &second] {
                let output = run_git(
                    &repository.path,
                    &["init", "--bare", remote.to_str().unwrap()],
                )
                .unwrap();
                ensure_success("initialize owned multi-push fixture", &output).unwrap();
            }
            repository.git(&["remote", "add", "origin", first.to_str().unwrap()]);
            publish_branch(&repository.path, "origin", "main").unwrap();
            repository.git(&["push", second.to_str().unwrap(), "HEAD:refs/heads/main"]);
            repository.write("story.txt", "replacement\n");
            stage_all(&repository.path).unwrap();
            commit(&repository.path, "Replacement").unwrap();
            let head = snapshot(&repository.path).unwrap().head_oid.unwrap();
            let old = review_push_destination(&repository.path, "origin").unwrap();
            let key = format!("remote.origin.{suffix}");
            if suffix == "pushurl" {
                repository.git(&["config", "--add", &key, first.to_str().unwrap()]);
            }
            repository.git(&["config", "--add", &key, second.to_str().unwrap()]);
            let before = fs::read(repository.path.join(".git/index")).unwrap();
            let error = push_force_with_lease_to_remote(
                &repository.path,
                "origin",
                "main",
                &base,
                &head,
                &old.state,
            )
            .unwrap_err();
            assert_eq!(error.kind, "staleForcePush");
            for remote in [&first, &second] {
                let output = run_git(remote, &["rev-parse", "refs/heads/main"]).unwrap();
                assert_eq!(String::from_utf8(output.stdout).unwrap().trim(), base);
            }
            let fresh = review_push_destination(&repository.path, "origin").unwrap();
            assert_eq!(
                fresh.destinations,
                vec![first.to_str().unwrap(), second.to_str().unwrap()]
            );
            push_force_with_lease_to_remote(
                &repository.path,
                "origin",
                "main",
                &base,
                &head,
                &fresh.state,
            )
            .unwrap();
            for remote in [&first, &second] {
                let output = run_git(remote, &["rev-parse", "refs/heads/main"]).unwrap();
                assert_eq!(String::from_utf8(output.stdout).unwrap().trim(), head);
            }
            assert_eq!(
                fs::read(repository.path.join(".git/index")).unwrap(),
                before
            );
        }
    }

    #[test]
    fn force_push_destination_review_refuses_incomplete_or_ambiguous_configuration() {
        let repository = TestRepository::new();
        repository.git(&["remote", "add", "origin", "/owned/local-destination"]);
        review_push_destination(&repository.path, "origin").unwrap();
        repository.git(&["config", "remote.origin.url", "/owned/first\n/owned/second"]);
        assert_eq!(
            review_push_destination(&repository.path, "origin")
                .unwrap_err()
                .kind,
            "pushDestinationUnavailable"
        );
        repository.git(&["config", "remote.origin.url", "/owned/local-destination"]);
        let config = repository.path.join(".git/config");
        let mut contents = fs::read_to_string(&config).unwrap();
        contents.push_str(&format!(
            "\n[owned]\n  setting = {}\n",
            "x".repeat(256 * 1024)
        ));
        fs::write(&config, contents).unwrap();
        assert_eq!(
            review_push_destination(&repository.path, "origin")
                .unwrap_err()
                .kind,
            "pushDestinationUnavailable"
        );
    }

    #[test]
    fn force_push_with_lease_rejects_an_update_fetched_after_confirmation() {
        let repository = TestRepository::new();
        repository.write("story.txt", "first\n");
        stage_all(&repository.path).expect("stage first revision");
        commit(&repository.path, "First revision").expect("commit first revision");

        let parent = std::env::temp_dir().join(format!(
            "git-khronos-force-push-{}-{}",
            std::process::id(),
            TEST_ID.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&parent).expect("create force-push fixture directory");
        let remote = parent.join("origin.git");
        let output = Command::new("git")
            .args(["init", "--bare"])
            .arg(&remote)
            .output()
            .expect("create bare remote");
        assert!(output.status.success(), "create bare remote");
        let remote_text = remote.to_string_lossy().into_owned();
        repository.git(&["remote", "add", "origin", &remote_text]);
        publish_branch(&repository.path, "origin", "main").expect("publish main");
        let reviewed_remote_oid = snapshot(&repository.path)
            .expect("read reviewed remote base")
            .head_oid
            .expect("reviewed remote base oid");

        repository.write("story.txt", "second\n");
        stage_all(&repository.path).expect("stage second revision");
        commit(&repository.path, "Second revision").expect("commit second revision");
        let unseen_oid = snapshot(&repository.path)
            .expect("read second revision")
            .head_oid
            .expect("second revision oid");
        repository.git(&["push", "origin", "HEAD:refs/heads/unseen"]);
        let output = Command::new("git")
            .arg("--git-dir")
            .arg(&remote)
            .args(["update-ref", "refs/heads/main", &unseen_oid])
            .output()
            .expect("advance remote without updating the local tracking ref");
        assert!(output.status.success(), "advance remote main");
        repository.git(&["fetch", "origin"]);
        let fetched_oid = run_git(
            &repository.path,
            &["rev-parse", "--verify", "refs/remotes/origin/main"],
        )
        .expect("read fetched remote-tracking ref");
        ensure_success("read fetched remote-tracking ref", &fetched_oid)
            .expect("read fetched remote-tracking ref");
        assert_eq!(
            String::from_utf8_lossy(&fetched_oid.stdout).trim(),
            unseen_oid,
            "simulate a background fetch advancing the tracking ref"
        );

        repository.write("story.txt", "rewritten\n");
        stage_all(&repository.path).expect("stage rewritten revision");
        commit_with_options(
            &repository.path,
            "Rewritten revision",
            true,
            false,
            Some(false),
        )
        .expect("rewrite local revision");
        let expected_head_oid = snapshot(&repository.path)
            .expect("read reviewed local commit")
            .head_oid
            .expect("reviewed local commit oid");

        let error = push_force_with_lease_to_remote(
            &repository.path,
            "origin",
            "main",
            &reviewed_remote_oid,
            &expected_head_oid,
            &review_push_destination(&repository.path, "origin")
                .unwrap()
                .state,
        )
        .expect_err("the stale lease must reject the force push");
        assert_eq!(error.kind, "gitFailure");
        let remote_oid = Command::new("git")
            .arg("--git-dir")
            .arg(&remote)
            .args(["rev-parse", "refs/heads/main"])
            .output()
            .expect("read protected remote main");
        assert!(remote_oid.status.success(), "read protected remote main");
        assert_eq!(
            String::from_utf8_lossy(&remote_oid.stdout).trim(),
            unseen_oid
        );
        push_force_with_lease_to_remote(
            &repository.path,
            "origin",
            "main",
            &unseen_oid,
            &expected_head_oid,
            &review_push_destination(&repository.path, "origin")
                .unwrap()
                .state,
        )
        .expect("the lease should succeed when the reviewed remote commit still matches");
        let updated_remote_oid = Command::new("git")
            .arg("--git-dir")
            .arg(&remote)
            .args(["rev-parse", "refs/heads/main"])
            .output()
            .expect("read force-pushed remote main");
        assert!(
            updated_remote_oid.status.success(),
            "read force-pushed remote main"
        );
        assert_eq!(
            String::from_utf8_lossy(&updated_remote_oid.stdout).trim(),
            expected_head_oid
        );
        fs::remove_dir_all(parent).expect("remove force-push fixture directory");
    }

    #[test]
    fn force_push_with_lease_rejects_a_local_head_changed_after_confirmation() {
        let repository = TestRepository::new();
        repository.write("story.txt", "reviewed\n");
        stage_all(&repository.path).expect("stage reviewed revision");
        commit(&repository.path, "Reviewed revision").expect("commit reviewed revision");

        let parent = std::env::temp_dir().join(format!(
            "git-khronos-force-push-local-{}-{}",
            std::process::id(),
            TEST_ID.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&parent).expect("create force-push fixture directory");
        let remote = parent.join("origin.git");
        let output = Command::new("git")
            .args(["init", "--bare"])
            .arg(&remote)
            .output()
            .expect("create bare remote");
        assert!(output.status.success(), "create bare remote");
        let remote_text = remote.to_string_lossy().into_owned();
        repository.git(&["remote", "add", "origin", &remote_text]);
        publish_branch(&repository.path, "origin", "main").expect("publish main");
        let reviewed_oid = snapshot(&repository.path)
            .expect("read reviewed commit")
            .head_oid
            .expect("reviewed commit oid");

        repository.write("story.txt", "changed after review\n");
        stage_all(&repository.path).expect("stage changed revision");
        commit(&repository.path, "Changed after review").expect("commit changed revision");
        let current_oid = snapshot(&repository.path)
            .expect("read changed commit")
            .head_oid
            .expect("changed commit oid");

        let error = push_force_with_lease_to_remote(
            &repository.path,
            "origin",
            "main",
            &reviewed_oid,
            &reviewed_oid,
            &review_push_destination(&repository.path, "origin")
                .unwrap()
                .state,
        )
        .expect_err("the local head change must invalidate the review");
        assert_eq!(error.kind, "staleForcePush");
        assert_ne!(reviewed_oid, current_oid);

        let remote_oid = Command::new("git")
            .arg("--git-dir")
            .arg(&remote)
            .args(["rev-parse", "refs/heads/main"])
            .output()
            .expect("read protected remote main");
        assert!(remote_oid.status.success(), "read protected remote main");
        assert_eq!(
            String::from_utf8_lossy(&remote_oid.stdout).trim(),
            reviewed_oid
        );
        fs::remove_dir_all(parent).expect("remove force-push fixture directory");
    }

    #[test]
    fn adds_updates_and_removes_remote_configuration() {
        let repository = TestRepository::new();
        let first_url = "https://example.test/team/forest.git";
        let second_url = "ssh://git@example.test/team/forest.git";

        add_remote(&repository.path, "origin", first_url).expect("add remote");
        let added = snapshot(&repository.path).expect("read added remote");
        let origin = added
            .remotes
            .iter()
            .find(|remote| remote.name == "origin")
            .expect("find origin");
        assert_eq!(origin.fetch_url, first_url);
        assert_eq!(origin.push_url, first_url);

        set_remote_url(&repository.path, "origin", second_url).expect("update remote URL");
        let updated = snapshot(&repository.path).expect("read updated remote");
        let origin = updated
            .remotes
            .iter()
            .find(|remote| remote.name == "origin")
            .expect("find updated origin");
        assert_eq!(origin.fetch_url, second_url);
        assert_eq!(origin.push_url, second_url);

        remove_remote(&repository.path, "origin").expect("remove remote");
        assert!(
            snapshot(&repository.path)
                .expect("read removed remote")
                .remotes
                .is_empty()
        );

        repository.git(&[
            "config",
            "remote.broken.fetch",
            "+refs/heads/*:refs/remotes/broken/*",
        ]);
        let incomplete = snapshot(&repository.path).expect("read remote without URL");
        let broken = incomplete
            .remotes
            .iter()
            .find(|remote| remote.name == "broken")
            .expect("find remote without URL");
        assert_eq!(broken.fetch_url, "broken");
        assert_eq!(broken.push_url, "broken");
        set_remote_url(&repository.path, "broken", first_url).expect("repair remote URL");
        assert_eq!(
            snapshot(&repository.path)
                .expect("read repaired remote")
                .remotes
                .iter()
                .find(|remote| remote.name == "broken")
                .expect("find repaired remote")
                .fetch_url,
            first_url
        );

        let invalid = add_remote(&repository.path, "../escape", first_url)
            .expect_err("reject invalid remote name");
        assert_eq!(invalid.kind, "invalidRemoteName");
    }

    #[test]
    fn compares_commits_and_reads_the_selected_file_diff() {
        let repository = TestRepository::new();
        repository.write("forest.txt", "oak\n");
        stage_all(&repository.path).expect("stage base file");
        commit(&repository.path, "Plant oak").expect("commit base");
        let base = snapshot(&repository.path).expect("read base").commits[0]
            .oid
            .clone();

        repository.write("forest.txt", "oak\nbeech\n");
        repository.write("trail.txt", "north\n");
        stage_all(&repository.path).expect("stage target files");
        commit(&repository.path, "Add beech and trail").expect("commit target");
        let target = snapshot(&repository.path).expect("read target").commits[0]
            .oid
            .clone();

        let comparison =
            compare_commits(&repository.path, &base, &target).expect("compare revisions");
        assert_eq!(comparison.base_oid, base);
        assert_eq!(comparison.target_oid, target);
        assert!(!comparison.working_tree);
        assert!(!comparison.line_totals_partial);
        assert!(
            comparison
                .files
                .iter()
                .any(|file| file.path == "forest.txt" && file.status == "M")
        );
        assert!(
            comparison
                .files
                .iter()
                .any(|file| file.path == "trail.txt" && file.status == "A")
        );

        let diff = compare_commit_file(&repository.path, &base, &target, "forest.txt", None)
            .expect("compare file");
        assert!(diff.patch.contains("+beech"));
    }

    #[test]
    fn compares_a_commit_with_tracked_and_untracked_working_directory_files() {
        let repository = TestRepository::new();
        repository.write("forest.txt", "oak\n");
        stage_all(&repository.path).expect("stage base file");
        commit(&repository.path, "Plant oak").expect("commit base");
        let base = snapshot(&repository.path).expect("read base").commits[0]
            .oid
            .clone();

        repository.write("canopy.txt", "green\n");
        stage_all(&repository.path).expect("stage later committed file");
        commit(&repository.path, "Grow canopy").expect("commit later file");
        repository.write("forest.txt", "oak\nbeech\n");
        repository.write("trail.txt", "north\n");

        let comparison = compare_commit_with_working_tree(&repository.path, &base)
            .expect("compare commit with working directory");
        assert_eq!(comparison.base_oid, base);
        assert_eq!(comparison.target_oid, base);
        assert!(comparison.working_tree);
        assert!(!comparison.line_totals_partial);
        assert!(comparison.files.iter().any(|file| {
            file.path == "forest.txt"
                && file.status == "M"
                && file.additions == Some(1)
                && file.deletions == Some(0)
        }));
        assert!(comparison.files.iter().any(|file| {
            file.path == "trail.txt"
                && file.status == "A"
                && file.additions == Some(1)
                && file.deletions == Some(0)
        }));
        let canopy = comparison
            .files
            .iter()
            .find(|file| file.path == "canopy.txt")
            .unwrap_or_else(|| panic!("missing canopy.txt from {:#?}", comparison.files));
        assert_eq!(canopy.status, "A");

        let tracked =
            compare_commit_file_with_working_tree(&repository.path, &base, "forest.txt", None)
                .expect("compare tracked file with working directory");
        assert!(tracked.patch.contains("+beech"));

        let clean_since_head =
            compare_commit_file_with_working_tree(&repository.path, &base, "canopy.txt", None)
                .expect("compare file changed after the selected commit");
        assert!(clean_since_head.patch.contains("+green"));

        let untracked =
            compare_commit_file_with_working_tree(&repository.path, &base, "trail.txt", None)
                .expect("compare untracked file with working directory");
        assert!(untracked.patch.contains("+north"));
    }

    #[test]
    fn compares_working_directory_with_an_explicit_partial_line_count_on_large_untracked_files() {
        let repository = TestRepository::new();
        repository.git_output(&["commit", "--allow-empty", "-m", "Base"]);
        let base = repository.git_output(&["rev-parse", "HEAD"]);
        // Forced text without allocating or writing a large buffer. The first
        // file exceeds the aggregate budget; it must still be selectable and
        // must not prevent counting the later small file.
        repository.write(".gitattributes", "a-large.txt diff\n");
        fs::File::create(repository.path.join("a-large.txt"))
            .unwrap()
            .set_len(17 * 1024 * 1024)
            .unwrap();
        repository.write("z-small.txt", "one\ntwo\n");

        let comparison = compare_commit_with_working_tree(&repository.path, base.trim()).unwrap();
        assert!(comparison.line_totals_partial);
        let find = |path: &str| {
            comparison
                .files
                .iter()
                .find(|file| file.path == path)
                .unwrap()
        };
        assert_eq!(find("a-large.txt").additions, None);
        assert_eq!(find("z-small.txt").additions, Some(2));
        assert_eq!(find("z-small.txt").deletions, Some(0));
        assert_eq!(repository.git_output(&["rev-parse", "HEAD"]), base);
        assert_eq!(
            fs::metadata(repository.path.join("a-large.txt"))
                .unwrap()
                .len(),
            17 * 1024 * 1024,
        );
    }

    #[test]
    fn snapshots_and_mutates_a_real_repository() {
        let repository = TestRepository::new();
        repository.write("README.md", "# Sapling\n");

        let untracked = snapshot(&repository.path).expect("snapshot untracked repository");
        assert_eq!(untracked.status.untracked, 1);
        assert!(untracked.commits.is_empty());

        stage_all(&repository.path).expect("stage initial file");
        let staged = snapshot(&repository.path).expect("snapshot staged repository");
        assert_eq!(staged.status.staged, 1);

        commit(
            &repository.path,
            "Plant the first tree\n\nExplain why this sapling belongs in the forest.",
        )
        .expect("commit initial file");
        create_branch(&repository.path, "canopy").expect("create branch");
        let committed = snapshot(&repository.path).expect("snapshot committed repository");
        assert_eq!(committed.status.branch.as_deref(), Some("canopy"));
        assert_eq!(committed.commits.len(), 1);
        assert_eq!(committed.commits[0].subject, "Plant the first tree");
        assert_eq!(
            committed.commits[0].description,
            "Explain why this sapling belongs in the forest."
        );
        assert!(
            committed
                .branches
                .iter()
                .any(|branch| branch.current && branch.name == "canopy")
        );

        let oid = committed.commits[0].oid.clone();
        let details = commit_details(&repository.path, &oid).expect("read commit details");
        assert_eq!(
            details.message,
            "Plant the first tree\n\nExplain why this sapling belongs in the forest."
        );
        assert_eq!(details.files.len(), 1);
        assert_eq!(details.files[0].status, "A");
        assert_eq!(details.files[0].path, "README.md");
        let diff = commit_file_diff(&repository.path, &oid, "README.md", None)
            .expect("read committed file diff");
        assert!(!diff.truncated);
        assert!(diff.patch.contains("+# Sapling"));

        repository.write("README.md", "# Canopy\n");
        repository.write("new.txt", "new growth\n");
        let changed = snapshot(&repository.path).expect("snapshot changed repository");
        assert_eq!(changed.status.unstaged, 1);
        assert_eq!(changed.status.untracked, 1);
        let unstaged_diff = working_tree_file_diff(&repository.path, "README.md", false)
            .expect("read unstaged diff");
        assert!(unstaged_diff.patch.contains("+# Canopy"));
        let untracked_diff = working_tree_file_diff(&repository.path, "new.txt", false)
            .expect("read untracked diff");
        assert!(untracked_diff.patch.contains("+new growth"));

        stage_path(&repository.path, "README.md").expect("stage one path");
        let assert_preserved = || {
            assert_eq!(repository.git_output(&["rev-parse", "HEAD"]).trim(), oid);
            assert_eq!(
                fs::read(repository.path.join("README.md")).unwrap(),
                b"# Canopy\n"
            );
            assert_eq!(
                fs::read(repository.path.join("new.txt")).unwrap(),
                b"new growth\n"
            );
        };
        assert_preserved();
        assert_eq!(
            repository.git_output(&["diff", "--cached", "--name-only", "-z"]),
            "README.md\0"
        );
        assert_eq!(repository.git_output(&["show", ":README.md"]), "# Canopy\n");
        let partially_staged =
            snapshot(&repository.path).expect("snapshot partially staged repository");
        assert_eq!(partially_staged.status.staged, 1);
        assert_eq!(partially_staged.status.untracked, 1);
        let staged_diff =
            working_tree_file_diff(&repository.path, "README.md", true).expect("read staged diff");
        assert!(staged_diff.patch.contains("+# Canopy"));
        unstage_path(&repository.path, "README.md").expect("unstage one path");
        assert_preserved();
        repository.git(&["diff", "--cached", "--exit-code"]);
        assert_eq!(
            repository.git_output(&["show", ":README.md"]),
            "# Sapling\n"
        );
        let restored = snapshot(&repository.path).expect("snapshot unstaged repository");
        assert_eq!(restored.status.staged, 0);
        assert_eq!(restored.status.unstaged, 1);
        assert_eq!(restored.status.untracked, 1);
    }

    #[test]
    fn performs_repository_maintenance_through_git() {
        let repository = TestRepository::new();
        repository.write("README.md", "# Maintained repository\n");
        stage_all(&repository.path).expect("stage maintenance fixture");
        commit(&repository.path, "Create maintenance fixture").expect("commit maintenance fixture");

        perform_repository_maintenance(&repository.path).expect("perform repository maintenance");

        let snapshot = snapshot(&repository.path).expect("read maintained repository");
        assert_eq!(snapshot.commits.len(), 1);
    }

    #[test]
    fn fast_snapshot_defers_non_current_branch_divergence() {
        let repository = TestRepository::new();
        repository.write("README.md", "# Branch tracking\n");
        stage_all(&repository.path).expect("stage branch fixture");
        commit(&repository.path, "Create branch fixture").expect("commit branch fixture");
        let remote_path = repository.path.to_string_lossy().into_owned();
        repository.git(&["remote", "add", "origin", &remote_path]);
        repository.git(&["branch", "topic"]);
        repository.git(&["update-ref", "refs/remotes/origin/topic", "topic"]);
        repository.git(&["config", "branch.topic.remote", "origin"]);
        repository.git(&["config", "branch.topic.merge", "refs/heads/topic"]);
        repository.git(&["checkout", "topic"]);
        repository.write("README.md", "# Branch tracking\n\nAhead\n");
        stage_all(&repository.path).expect("stage topic change");
        commit(&repository.path, "Advance topic").expect("commit topic change");
        repository.git(&["checkout", "main"]);

        let full = snapshot_with_limits(&repository.path, 200, 1_000)
            .expect("read complete branch tracking");
        let full_topic = full
            .branches
            .iter()
            .find(|branch| branch.name == "topic")
            .expect("full topic branch");
        assert_eq!(full_topic.upstream.as_deref(), Some("origin/topic"));
        assert_eq!(full_topic.tracking.as_deref(), Some("ahead 1"));

        let fast = snapshot_with_limits_fast(&repository.path, 200, 1_000)
            .expect("read latency-sensitive branch tracking");
        let fast_topic = fast
            .branches
            .iter()
            .find(|branch| branch.name == "topic")
            .expect("fast topic branch");
        assert_eq!(fast_topic.upstream.as_deref(), Some("origin/topic"));
        assert_eq!(fast_topic.tracking, None);
    }

    #[test]
    fn initial_file_status_hydrates_untracked_entries_and_preserves_head() {
        let repo = TestRepository::new();
        repo.write("fixture.txt", "one\n");
        stage_all(&repo.path).unwrap();
        commit(&repo.path, "Fixture").unwrap();
        repo.write("fixture.txt", "two\n");
        repo.write("untracked.txt", "new\n");
        let startup = snapshot_with_limits_startup(&repo.path, 5, 20).unwrap();
        let initial = snapshot_with_initial_file_status(&repo.path, 5, 20, false).unwrap();
        assert_eq!(startup.status.files_unscanned, Some(true));
        assert_eq!(initial.status.files_unscanned, None);
        assert_eq!(initial.head_oid, startup.head_oid);
        assert_eq!(initial.status.branch, startup.status.branch);
        assert_eq!((initial.status.unstaged, initial.status.untracked), (1, 1));
        assert!(
            initial
                .status
                .entries
                .iter()
                .any(|entry| entry.path == "untracked.txt")
        );
    }

    #[test]
    fn early_status_and_metadata_require_the_exact_startup_checkout() {
        let repo = TestRepository::new();
        repo.write("fixture.txt", "one\n");
        stage_all(&repo.path).unwrap();
        commit(&repo.path, "Fixture").unwrap();
        repo.git(&["tag", "visible-after-hydration"]);
        repo.write("fixture.txt", "two\n");
        repo.write("untracked.txt", "new\n");
        let startup = snapshot_with_limits_startup(&repo.path, 5, 20).unwrap();
        let checkout = StartupCheckout {
            head_oid: startup.head_oid.unwrap(),
            branch: startup.status.branch,
        };
        let status = status_for_startup_checkout(&repo.path, 20, &checkout).unwrap();
        assert_eq!((status.unstaged, status.untracked), (1, 1));
        assert_eq!(status.files_unscanned, None);
        let hydrated = metadata_for_startup_checkout(&repo.path, 5, false, &checkout).unwrap();
        assert_eq!(hydrated.status.files_unscanned, Some(true));
        assert!(hydrated.status.entries.is_empty());
        assert_eq!(hydrated.tags[0].name, "visible-after-hydration");

        repo.git(&["switch", "-c", "same-tip"]);
        assert_eq!(
            status_for_startup_checkout(&repo.path, 20, &checkout)
                .unwrap_err()
                .kind,
            "checkoutChangedDuringRead"
        );
        assert_eq!(
            metadata_for_startup_checkout(&repo.path, 5, false, &checkout)
                .unwrap_err()
                .kind,
            "checkoutChangedDuringRead"
        );
    }

    #[test]
    fn snapshot_retries_mixed_worktree_and_status_reads_at_the_same_tip() {
        let repository = TestRepository::new();
        repository.write("fixture.txt", "one\n");
        stage_all(&repository.path).unwrap();
        commit(&repository.path, "Fixture").unwrap();
        let old = snapshot_with_limits_startup(&repository.path, 5, 20).unwrap();
        repository.git_output(&["switch", "-c", "parallel"]);
        let fresh = snapshot_with_limits_startup(&repository.path, 5, 20).unwrap();
        assert_eq!(fresh.head_oid, old.head_oid);
        assert_eq!(fresh.status.branch.as_deref(), Some("parallel"));
        assert!(snapshot_checkout_agrees(&old));
        assert!(snapshot_checkout_agrees(&fresh));

        let mixed = RepositoryData {
            status: old.status,
            ..fresh.clone()
        };
        let mut reads = [mixed.clone(), fresh.clone()].into_iter();
        let settled =
            snapshot_with_checkout_retry(|| Ok(reads.next().expect("at most two reads"))).unwrap();
        assert_eq!(settled.status.branch, fresh.status.branch);
        assert!(
            reads.next().is_none(),
            "the inconsistent first sample was accepted"
        );

        let mut attempts = 0;
        let refusal = snapshot_with_checkout_retry(|| {
            attempts += 1;
            Ok(mixed.clone())
        })
        .unwrap_err();
        assert_eq!(refusal.kind, "checkoutChangedDuringRead");
        assert_eq!(attempts, 2);
    }

    #[test]
    fn checkout_consistency_accepts_unborn_and_symbolic_branch_aliases() {
        let repository = TestRepository::new();
        let unborn = snapshot_with_limits_startup(&repository.path, 5, 20).unwrap();
        assert!(unborn.head_oid.is_none());
        assert!(snapshot_checkout_agrees(&unborn));
        repository.write("fixture.txt", "one\n");
        stage_all(&repository.path).unwrap();
        commit(&repository.path, "Fixture").unwrap();
        repository.git_output(&["symbolic-ref", "refs/heads/alias", "refs/heads/main"]);
        repository.git_output(&["symbolic-ref", "HEAD", "refs/heads/alias"]);
        let aliased = snapshot_with_limits_startup(&repository.path, 5, 20).unwrap();
        assert_eq!(aliased.status.branch.as_deref(), Some("main"));
        assert!(snapshot_checkout_agrees(&aliased));
        let oid = aliased.head_oid.unwrap();
        checkout_commit_reviewed(&repository.path, &oid, Some(&oid), Some("main")).unwrap();
        let detached = snapshot_with_limits_startup(&repository.path, 5, 20).unwrap();
        assert_eq!(detached.status.branch, None);
        assert_eq!(detached.head_oid.as_deref(), Some(oid.as_str()));
    }

    #[cfg(unix)]
    #[test]
    fn checkout_consistency_keeps_non_utf8_names_readable_without_authorizing_mutation() {
        use std::os::unix::ffi::OsStrExt;

        let repository = TestRepository::new();
        repository.git_output(&["commit", "--allow-empty", "-m", "Fixture"]);
        let switch = Command::new("git")
            .current_dir(&repository.path)
            .args(["checkout", "-qb"])
            .arg(std::ffi::OsStr::from_bytes(b"topic-\xff"))
            .output()
            .unwrap();
        assert!(switch.status.success(), "{:?}", switch.stderr);

        let first = snapshot_with_limits_startup(&repository.path, 5, 20).unwrap();
        let full = snapshot_with_limits_fast(&repository.path, 5, 20).unwrap();
        assert_eq!(first.status.branch.as_deref(), Some("topic-\u{fffd}"));
        assert_eq!(first.status.branch, full.status.branch);
        let oid = first.head_oid.as_deref().unwrap();
        let refusal = checkout_commit_reviewed(
            &repository.path,
            oid,
            Some(oid),
            first.status.branch.as_deref(),
        )
        .unwrap_err();
        assert_eq!(refusal.kind, "staleCheckout");
        assert_eq!(
            read_head_status(&repository.path).unwrap().branch,
            first.status.branch
        );
    }

    #[test]
    fn startup_snapshot_defers_the_working_tree_scan() {
        let repository = TestRepository::new();
        repository.write("README.md", "# Initial\n");
        stage_all(&repository.path).expect("stage startup fixture");
        commit(&repository.path, "Create startup fixture").expect("commit startup fixture");
        repository.git(&["tag", "startup-v1"]);
        repository.write("README.md", "# Changed\n");
        repository.write("untracked.txt", "not indexed\n");

        let startup = snapshot_with_limits_startup(&repository.path, 200, 1_000)
            .expect("read first-frame snapshot");
        assert_eq!(startup.status.branch.as_deref(), Some("main"));
        assert_eq!(startup.status.files_unscanned, Some(true));
        assert_eq!(startup.status.entry_count, 0);
        assert!(startup.status.entries.is_empty());
        assert!(startup.tags.is_empty());

        let refreshed_status =
            status_with_entry_limit_fast(&repository.path, 1_000).expect("refresh deferred status");
        assert_eq!(refreshed_status.unstaged, 1);
        assert_eq!(refreshed_status.untracked, 1);
        assert_eq!(refreshed_status.files_unscanned, None);

        let refreshed = snapshot_with_limits_fast(&repository.path, 200, 1_000)
            .expect("hydrate deferred repository metadata");
        assert_eq!(refreshed.status.unstaged, 1);
        assert_eq!(refreshed.status.files_unscanned, Some(true));
        assert_eq!(refreshed.tags.len(), 1);
    }

    #[test]
    fn blame_decoder_refuses_incomplete_metadata_and_invalid_line_order() {
        let oid = "a".repeat(40);
        let record = format!(
            "{oid} 1 1 1\nauthor Name\nauthor-mail <name@example.test>\nauthor-time 1767225600\nsummary Subject\nfilename file.txt\n\tline\n"
        );
        assert_eq!(parse_blame_porcelain(&record).unwrap().len(), 1);
        for invalid in [
            format!("{oid} 1 1 1\n"),
            record.replace("\tline\n", ""),
            record.replace("author-time 1767225600\n", ""),
            record.replace("1767225600", "not-a-time"),
            record.replace("filename file.txt\n", ""),
            record.replace(" 1 1 1\n", " 1 0 1\n"),
            format!("{record}{record}"),
        ] {
            assert!(
                parse_blame_porcelain(&invalid).is_err(),
                "Incomplete or inconsistent blame must not become valid lines"
            );
        }
    }

    #[test]
    fn blame_pages_preserve_unicode_paths_and_cover_exact_boundaries_and_empty_files() {
        let repository = TestRepository::new();
        repository.git(&["config", "user.name", "Élodie😀"]);
        let contents = (1..=205)
            .map(|number| format!("élève😀 line {number}\r\n"))
            .collect::<String>();
        repository.write("old.txt", &contents);
        repository.write("empty.txt", "");
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "élève😀 subject"]);
        let original = reference_tip(&repository.path, "HEAD").unwrap();
        repository.git(&["mv", "old.txt", "renamed.txt"]);
        repository.git(&["commit", "-m", "Rename only"]);
        let revision = reference_tip(&repository.path, "HEAD").unwrap();
        repository.git(&["config", "i18n.logOutputEncoding", "UTF-16"]);
        repository.git(&["config", "blame.blankBoundary", "true"]);
        repository.git(&["config", "blame.coloring", "highlightRecent"]);
        let mut all = Vec::new();
        for (first, length, next) in [(1, 100, Some(101)), (101, 100, Some(201)), (201, 5, None)] {
            let page = file_blame_page(&repository.path, &revision, "renamed.txt", first).unwrap();
            assert_eq!(page.lines.len(), length);
            assert_eq!(page.next_line, next);
            assert_eq!(page.lines[0].line_number, first);
            assert!(page.lines.iter().all(|line| line.oid == original
                && line.path.as_deref() == Some("old.txt")
                && line.author_name == "Élodie😀"));
            all.extend(page.lines);
        }
        assert_eq!(
            all.iter()
                .map(|line| format!("{}\n", line.text))
                .collect::<String>(),
            contents
        );
        assert!(
            file_blame_page(&repository.path, &revision, "empty.txt", 1)
                .unwrap()
                .lines
                .is_empty()
        );
        assert!(file_blame_page(&repository.path, &revision, "renamed.txt", 206).is_err());
        assert_eq!(
            file_blame_page(&repository.path, &revision, "renamed.txt", 0)
                .unwrap_err()
                .kind,
            "invalidBlameRange"
        );
    }

    #[test]
    fn blame_pages_bound_large_files_and_refuse_oversized_lines() {
        let repository = TestRepository::new();
        repository.write(
            "large.txt",
            &(1..=100_000)
                .map(|number| format!("line {number}\n"))
                .collect::<String>(),
        );
        repository.write("huge-line.txt", &"x".repeat(2 * 1024 * 1024));
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "Large blame fixtures"]);
        let revision = reference_tip(&repository.path, "HEAD").unwrap();
        let page = file_blame_page(&repository.path, &revision, "large.txt", 99_901).unwrap();
        assert_eq!(page.lines.len(), 100);
        assert!(page.next_line.is_none());
        assert_eq!(page.lines[99].text, "line 100000");
        assert_eq!(
            file_blame_page(&repository.path, &revision, "huge-line.txt", 1)
                .unwrap_err()
                .kind,
            "historyOutputLimit"
        );
    }

    #[test]
    #[cfg(unix)]
    fn blame_inspection_never_executes_configured_text_conversion() {
        use std::os::unix::fs::PermissionsExt;
        let repository = TestRepository::new();
        repository.write("file.txt", "raw owned source\n");
        repository.write(".gitattributes", "*.txt diff=owned\n");
        let helper = repository.path.join(".git/blame-textconv");
        fs::write(
            &helper,
            "#!/bin/sh\nprintf called > .git/blame-converter-called\nprintf converted\\n\n",
        )
        .unwrap();
        fs::set_permissions(&helper, fs::Permissions::from_mode(0o700)).unwrap();
        repository.git(&["config", "diff.owned.textconv", ".git/blame-textconv"]);
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "Owned raw source"]);
        let revision = reference_tip(&repository.path, "HEAD").unwrap();
        repository.git(&[
            "blame",
            "--textconv",
            "--line-porcelain",
            &revision,
            "--",
            "file.txt",
        ]);
        let marker = repository.path.join(".git/blame-converter-called");
        assert!(
            marker.exists(),
            "The fixture must prove the converter is executable"
        );
        fs::remove_file(&marker).unwrap();
        assert_eq!(
            file_blame(&repository.path, &revision, "file.txt").unwrap()[0].text,
            "raw owned source"
        );
        assert_eq!(
            file_blame_page(&repository.path, &revision, "file.txt", 1)
                .unwrap()
                .lines[0]
                .text,
            "raw owned source"
        );
        assert!(!marker.exists());
    }

    #[test]
    #[cfg(unix)]
    fn blame_pages_accept_literal_control_space_and_quoted_filenames() {
        let repository = TestRepository::new();
        let files = [
            "line\nname.txt",
            " tail ",
            "quote\"",
            "bell\u{7}.txt",
            "*.txt",
        ];
        for file in files {
            repository.write(file, "literal file\n");
        }
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "Literal filenames"]);
        let revision = reference_tip(&repository.path, "HEAD").unwrap();
        for file in files {
            let page = file_blame_page(&repository.path, &revision, file, 1).unwrap();
            assert_eq!(page.lines.len(), 1);
            assert_eq!(page.lines[0].path.as_deref(), Some(file));
            assert_eq!(page.lines[0].text, "literal file");
        }
        for file in ["", "../outside", "/absolute", "bad\0path"] {
            assert_eq!(
                file_blame_page(&repository.path, &revision, file, 1)
                    .unwrap_err()
                    .kind,
                "invalidPath"
            );
        }
    }

    #[test]
    fn reads_file_history_and_line_blame() {
        let repository = TestRepository::new();
        repository.write("forest.txt", "oak\nbirch\n");
        repository.write("trail.txt", "north\n");
        stage_all(&repository.path).expect("stage initial forest");
        commit(&repository.path, "Plant the forest").expect("commit initial forest");
        repository.write("forest.txt", "oak\nbeech\n");
        repository.write("trail.txt", "south\n");
        stage_all(&repository.path).expect("stage forest update");
        commit(&repository.path, "Replace birch with beech").expect("commit forest update");
        let revision = snapshot(&repository.path)
            .expect("read forest revision")
            .head_oid
            .expect("forest head");

        let history =
            file_history(&repository.path, &revision, "forest.txt").expect("read file history");
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].subject, "Replace birch with beech");
        assert_eq!(history[1].subject, "Plant the forest");

        let blame = file_blame(&repository.path, &revision, "forest.txt").expect("read file blame");
        assert_eq!(blame.len(), 2);
        assert_eq!(blame[0].text, "oak");
        assert_eq!(blame[0].summary, "Plant the forest");
        assert_eq!(blame[1].text, "beech");
        assert_eq!(blame[1].summary, "Replace birch with beech");

        restore_files_from_commit(
            &repository.path,
            &history[1].oid,
            &["forest.txt".into(), "trail.txt".into()],
        )
        .expect("restore files from initial commit");
        assert_eq!(
            fs::read_to_string(repository.path.join("forest.txt")).expect("read restored file"),
            "oak\nbirch\n"
        );
        assert_eq!(
            fs::read_to_string(repository.path.join("trail.txt")).expect("read restored trail"),
            "north\n"
        );
        assert_eq!(
            snapshot(&repository.path)
                .expect("read restored status")
                .status
                .staged,
            2
        );
    }

    #[test]
    fn discards_and_ignores_working_tree_files_safely() {
        let repository = TestRepository::new();
        repository.write("tracked.txt", "original\n");
        stage_all(&repository.path).expect("stage tracked file");
        commit(&repository.path, "Add tracked file").expect("commit tracked file");

        repository.write("tracked.txt", "changed\n");
        discard_path(&repository.path, "tracked.txt", false).expect("discard tracked change");
        assert_eq!(
            fs::read_to_string(repository.path.join("tracked.txt")).expect("read restored file"),
            "original\n"
        );

        repository.write("scratch.tmp", "temporary\n");
        discard_path(&repository.path, "scratch.tmp", true).expect("discard untracked file");
        assert!(!repository.path.join("scratch.tmp").exists());

        repository.write("secret.log", "private\n");
        ignore_path(&repository.path, "secret.log", "file", false).expect("ignore untracked file");
        let ignore_contents =
            fs::read_to_string(repository.path.join(".gitignore")).expect("read ignore file");
        assert!(ignore_contents.lines().any(|line| line == "/secret.log"));
        assert!(
            !snapshot(&repository.path)
                .expect("snapshot ignored file")
                .status
                .entries
                .iter()
                .any(|entry| entry.path == "secret.log")
        );

        repository.write("settings.toml", "enabled = true\n");
        stage_path(&repository.path, "settings.toml").expect("stage settings");
        commit(&repository.path, "Add settings").expect("commit settings");
        repository.write("settings.toml", "enabled = false\n");
        ignore_path(&repository.path, "settings.toml", "extension", true)
            .expect("ignore and stop tracking settings");
        let ignored = snapshot(&repository.path).expect("snapshot stopped tracking file");
        assert!(
            ignored
                .status
                .entries
                .iter()
                .any(|entry| { entry.path == "settings.toml" && entry.index_status == "D" })
        );
        assert!(repository.path.join("settings.toml").is_file());
        assert!(
            fs::read_to_string(repository.path.join(".gitignore"))
                .expect("read updated ignore file")
                .lines()
                .any(|line| line == "*.toml")
        );
    }

    #[test]
    fn ignore_extension_reapplies_an_existing_rule_after_a_later_negation() {
        let repository = TestRepository::new();
        repository.write(".gitignore", "*.log\n!important.log\n");
        repository.write("important.log", "selected\n");
        repository.write("unrelated.txt", "keep\n");
        let before = run_git(
            &repository.path,
            &[
                "check-ignore",
                "--no-index",
                "--quiet",
                "--",
                "important.log",
            ],
        )
        .unwrap();
        assert_eq!(before.status.code(), Some(1));

        ignore_path(&repository.path, "important.log", "extension", false).unwrap();

        let ignored = run_git(
            &repository.path,
            &[
                "check-ignore",
                "--no-index",
                "--quiet",
                "--",
                "important.log",
            ],
        )
        .unwrap();
        assert!(ignored.status.success());
        assert_eq!(
            fs::read(repository.path.join(".gitignore")).unwrap(),
            b"*.log\n!important.log\n*.log\n"
        );
        assert_eq!(
            fs::read(repository.path.join("important.log")).unwrap(),
            b"selected\n"
        );
        assert_eq!(
            fs::read(repository.path.join("unrelated.txt")).unwrap(),
            b"keep\n"
        );
    }

    #[test]
    fn ignore_extension_reapplies_a_rule_even_if_only_another_file_is_unignored() {
        let repository = TestRepository::new();
        repository.write(".gitignore", "*.log\n!keep.log\n");
        repository.write("chosen.log", "committed\n");
        repository.write("keep.log", "untracked\n");
        repository.git(&["add", ".gitignore"]);
        repository.git(&["add", "-f", "chosen.log"]);
        repository.git(&["commit", "-m", "Tracked file with exceptions"]);
        repository.write("chosen.log", "local edit\n");
        assert_eq!(
            run_git(
                &repository.path,
                &["check-ignore", "--no-index", "--quiet", "--", "keep.log"],
            )
            .unwrap()
            .status
            .code(),
            Some(1)
        );

        ignore_path(&repository.path, "chosen.log", "extension", true).unwrap();

        assert!(
            run_git(
                &repository.path,
                &["check-ignore", "--no-index", "--quiet", "--", "keep.log"],
            )
            .unwrap()
            .status
            .success()
        );
        assert_eq!(
            fs::read(repository.path.join(".gitignore")).unwrap(),
            b"*.log\n!keep.log\n*.log\n"
        );
        assert_eq!(
            fs::read(repository.path.join("chosen.log")).unwrap(),
            b"local edit\n"
        );
        assert_eq!(
            run_git(
                &repository.path,
                &["ls-files", "--error-unmatch", "--", "chosen.log"],
            )
            .unwrap()
            .status
            .code(),
            Some(1)
        );

        let before_ignore = fs::read(repository.path.join(".gitignore")).unwrap();
        let before_index = fs::read(repository.path.join(".git/index")).unwrap();
        fs::create_dir(repository.path.join("folder")).unwrap();
        repository.write("folder/.gitignore", "!important.log\n");
        repository.write("folder/important.log", "selected\n");
        let retry =
            ignore_path(&repository.path, "folder/important.log", "extension", true).unwrap_err();
        assert_eq!(retry.kind, "ignoreRuleIneffective");
        assert!(retry.message.contains("existing rule"));
        assert_eq!(
            fs::read(repository.path.join(".gitignore")).unwrap(),
            before_ignore
        );
        assert_eq!(
            fs::read(repository.path.join(".git/index")).unwrap(),
            before_index
        );
    }

    #[test]
    fn ignore_directory_uses_a_literal_root_relative_pattern() {
        let repository = TestRepository::new();
        #[cfg(not(target_os = "linux"))]
        repository.write(".gitignore", "");
        fs::create_dir(repository.path.join("logs [temp]")).unwrap();
        fs::create_dir(repository.path.join("logs t")).unwrap();
        repository.write("logs [temp]/selected.txt", "selected\n");
        repository.write("logs [temp]/other.bin", "other\n");
        repository.write("logs t/other.bin", "unrelated\n");

        ignore_path(
            &repository.path,
            "logs [temp]/selected.txt",
            "directory",
            false,
        )
        .unwrap();

        for (path, expected) in [
            ("logs [temp]/selected.txt", 0),
            ("logs [temp]/other.bin", 0),
            ("logs t/other.bin", 1),
        ] {
            assert_eq!(
                run_git(
                    &repository.path,
                    &["check-ignore", "--no-index", "--quiet", "--", path],
                )
                .unwrap()
                .status
                .code(),
                Some(expected),
                "{path}"
            );
        }
        assert_eq!(
            fs::read(repository.path.join(".gitignore")).unwrap(),
            b"/logs\\ \\[temp\\]/\n"
        );
    }

    #[test]
    fn ignore_extension_untracks_only_the_selected_file_and_preserves_other_changes() {
        let repository = TestRepository::new();
        #[cfg(not(target_os = "linux"))]
        fs::write(repository.path.join(".gitignore"), b"").unwrap();
        fs::create_dir(repository.path.join("nested")).unwrap();
        repository.write("nested/selected.[x]", "selected base\n");
        repository.write("nested/tracked.[x]", "tracked base\n");
        repository.git(&[
            "--literal-pathspecs",
            "add",
            "--",
            "nested/selected.[x]",
            "nested/tracked.[x]",
        ]);
        repository.git(&["commit", "-m", "Track extension fixtures"]);
        repository.write("nested/selected.[x]", "selected edit\n");
        repository.write("nested/tracked.[x]", "staged edit\n");
        repository.git(&["--literal-pathspecs", "add", "--", "nested/tracked.[x]"]);
        repository.write("nested/tracked.[x]", "unstaged edit\n");
        repository.write("match.[x]", "untracked match\n");
        repository.write("decoy.x", "untracked decoy\n");
        let tracked_before = run_git(
            &repository.path,
            &[
                "--literal-pathspecs",
                "ls-files",
                "--stage",
                "--",
                "nested/tracked.[x]",
            ],
        )
        .unwrap()
        .stdout;
        assert!(!tracked_before.is_empty());
        assert!(
            run_git(
                &repository.path,
                &[
                    "--literal-pathspecs",
                    "ls-files",
                    "--error-unmatch",
                    "--",
                    "nested/selected.[x]"
                ]
            )
            .unwrap()
            .status
            .success()
        );

        ignore_path(&repository.path, "nested/selected.[x]", "extension", true).unwrap();

        assert_eq!(
            fs::read(repository.path.join(".gitignore")).unwrap(),
            b"*.\\[x\\]\n"
        );
        assert_eq!(
            run_git(
                &repository.path,
                &[
                    "--literal-pathspecs",
                    "ls-files",
                    "--stage",
                    "--",
                    "nested/tracked.[x]"
                ]
            )
            .unwrap()
            .stdout,
            tracked_before
        );
        assert_eq!(
            run_git(
                &repository.path,
                &[
                    "--literal-pathspecs",
                    "ls-files",
                    "--error-unmatch",
                    "--",
                    "nested/selected.[x]"
                ]
            )
            .unwrap()
            .status
            .code(),
            Some(1)
        );
        for (file, expected) in [("match.[x]", 0), ("decoy.x", 1)] {
            assert_eq!(
                run_git(
                    &repository.path,
                    &["check-ignore", "--no-index", "--quiet", "--", file]
                )
                .unwrap()
                .status
                .code(),
                Some(expected),
                "{file}"
            );
        }
        assert_eq!(
            fs::read(repository.path.join("nested/selected.[x]")).unwrap(),
            b"selected edit\n"
        );
        assert_eq!(
            fs::read(repository.path.join("nested/tracked.[x]")).unwrap(),
            b"unstaged edit\n"
        );
    }

    #[test]
    fn broad_untracked_ignore_rules_preserve_the_index_and_working_files() {
        for (kind, rule, matching, decoy) in [
            ("extension", "*.log\n", "same.log", "folder/other.txt"),
            ("directory", "/folder/\n", "folder/other.txt", "same.log"),
        ] {
            let repository = TestRepository::new();
            fs::create_dir(repository.path.join("folder")).unwrap();
            repository.write(".gitignore", "# staged rules\n");
            repository.write("folder/tracked.log", "staged edit\n");
            repository.git(&["add", "--", ".gitignore", "folder/tracked.log"]);
            repository.write("folder/tracked.log", "working edit\n");
            repository.write("folder/selected.log", "selected\n");
            repository.write(matching, "match\n");
            repository.write(decoy, "decoy\n");
            let staged = repository.git_output(&["ls-files", "--stage"]);

            ignore_path(&repository.path, "folder/selected.log", kind, false).unwrap();

            assert_eq!(repository.git_output(&["ls-files", "--stage"]), staged);
            assert_eq!(
                fs::read_to_string(repository.path.join(".gitignore")).unwrap(),
                format!("# staged rules\n{rule}")
            );
            for (file, content, expected) in [
                ("folder/selected.log", "selected\n", 0),
                (matching, "match\n", 0),
                (decoy, "decoy\n", 1),
                ("folder/tracked.log", "working edit\n", 1),
            ] {
                assert_eq!(
                    fs::read_to_string(repository.path.join(file)).unwrap(),
                    content
                );
                assert_eq!(
                    run_git(&repository.path, &["check-ignore", "--quiet", "--", file])
                        .unwrap()
                        .status
                        .code(),
                    Some(expected),
                    "{kind} rule: {file}"
                );
            }
        }
    }

    #[test]
    fn ignore_directory_untracks_only_the_selected_file_and_preserves_other_changes() {
        let repository = TestRepository::new();
        #[cfg(not(target_os = "linux"))]
        fs::write(repository.path.join(".gitignore"), b"").unwrap();
        fs::create_dir_all(repository.path.join("folder/nested")).unwrap();
        repository.write("folder/selected.log", "selected base\n");
        repository.write("folder/tracked.log", "tracked base\n");
        repository.git(&["add", "--", "folder/selected.log", "folder/tracked.log"]);
        repository.git(&["commit", "-m", "Track directory fixtures"]);
        repository.write("folder/selected.log", "selected edit\n");
        repository.write("folder/tracked.log", "staged edit\n");
        repository.git(&["add", "--", "folder/tracked.log"]);
        repository.write("folder/tracked.log", "unstaged edit\n");
        repository.write("folder/nested/other.txt", "untracked match\n");
        repository.write("other.txt", "untracked decoy\n");
        let tracked_before = run_git(
            &repository.path,
            &["ls-files", "--stage", "--", "folder/tracked.log"],
        )
        .unwrap()
        .stdout;
        assert!(!tracked_before.is_empty());
        assert!(
            run_git(
                &repository.path,
                &["ls-files", "--error-unmatch", "--", "folder/selected.log"]
            )
            .unwrap()
            .status
            .success()
        );

        ignore_path(&repository.path, "folder/selected.log", "directory", true).unwrap();

        assert_eq!(
            fs::read(repository.path.join(".gitignore")).unwrap(),
            b"/folder/\n"
        );
        assert_eq!(
            run_git(
                &repository.path,
                &["ls-files", "--stage", "--", "folder/tracked.log"]
            )
            .unwrap()
            .stdout,
            tracked_before
        );
        assert_eq!(
            run_git(
                &repository.path,
                &["ls-files", "--error-unmatch", "--", "folder/selected.log"]
            )
            .unwrap()
            .status
            .code(),
            Some(1)
        );
        for (file, expected) in [("folder/nested/other.txt", 0), ("other.txt", 1)] {
            assert_eq!(
                run_git(
                    &repository.path,
                    &["check-ignore", "--no-index", "--quiet", "--", file]
                )
                .unwrap()
                .status
                .code(),
                Some(expected),
                "{file}"
            );
        }
        assert_eq!(
            fs::read(repository.path.join("folder/selected.log")).unwrap(),
            b"selected edit\n"
        );
        assert_eq!(
            fs::read(repository.path.join("folder/tracked.log")).unwrap(),
            b"unstaged edit\n"
        );
    }

    #[test]
    #[cfg(unix)]
    fn ignore_extension_treats_backslashes_as_literal_filename_bytes() {
        let repository = TestRepository::new();
        #[cfg(not(target_os = "linux"))]
        repository.write(".gitignore", "");
        repository.write("report.part\\suffix", "selected\n");
        repository.write("other.part\\suffix", "matching\n");
        repository.write("other.part", "decoy\n");

        ignore_path(&repository.path, "report.part\\suffix", "extension", false).unwrap();

        assert_eq!(
            fs::read(repository.path.join(".gitignore")).unwrap(),
            b"*.part\\\\suffix\n"
        );
        for (file, expected) in [
            ("report.part\\suffix", 0),
            ("other.part\\suffix", 0),
            ("other.part", 1),
        ] {
            assert_eq!(
                run_git(
                    &repository.path,
                    &["check-ignore", "--no-index", "--quiet", "--", file]
                )
                .unwrap()
                .status
                .code(),
                Some(expected),
                "{file}"
            );
        }
        assert_eq!(
            fs::read(repository.path.join("report.part\\suffix")).unwrap(),
            b"selected\n"
        );
    }

    #[test]
    #[cfg(unix)]
    fn ignore_directory_treats_backslashes_as_literal_filename_bytes() {
        let repository = TestRepository::new();
        repository.write("root\\file", "root\n");
        let error = ignore_path(&repository.path, "root\\file", "directory", false).unwrap_err();
        assert_eq!(error.kind, "missingParentDirectory");
        assert!(!repository.path.join(".gitignore").exists());
        #[cfg(not(target_os = "linux"))]
        repository.write(".gitignore", "");
        fs::create_dir(repository.path.join("folder\\literal")).unwrap();
        fs::create_dir_all(repository.path.join("folder/literal")).unwrap();
        repository.write("folder\\literal/selected.txt", "selected\n");
        repository.write("folder\\literal/other.txt", "matching\n");
        repository.write("folder/literal/other.txt", "decoy\n");

        ignore_path(
            &repository.path,
            "folder\\literal/selected.txt",
            "directory",
            false,
        )
        .unwrap();

        assert_eq!(
            fs::read(repository.path.join(".gitignore")).unwrap(),
            b"/folder\\\\literal/\n"
        );
        for (file, expected) in [
            ("folder\\literal/selected.txt", 0),
            ("folder\\literal/other.txt", 0),
            ("folder/literal/other.txt", 1),
        ] {
            assert_eq!(
                run_git(
                    &repository.path,
                    &["check-ignore", "--no-index", "--quiet", "--", file]
                )
                .unwrap()
                .status
                .code(),
                Some(expected),
                "{file}"
            );
        }
        assert_eq!(
            fs::read(repository.path.join("root\\file")).unwrap(),
            b"root\n"
        );
    }

    #[test]
    fn ignore_refuses_to_untrack_when_a_nested_rule_overrides_the_root_rule() {
        let repository = TestRepository::new();
        fs::create_dir(repository.path.join("folder")).unwrap();
        repository.write(".gitignore", "# existing\n");
        repository.write("folder/.gitignore", "!important.log\n");
        repository.write("folder/important.log", "committed\n");
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "Tracked file with nested rules"]);
        repository.write("folder/important.log", "local edit\n");
        let before_index = fs::read(repository.path.join(".git/index")).unwrap();

        let error =
            ignore_path(&repository.path, "folder/important.log", "extension", true).unwrap_err();

        assert_eq!(error.kind, "ignoreRuleIneffective");
        assert!(error.message.contains("added"));
        assert!(error.hint.unwrap().contains("index was not changed"));
        assert_eq!(
            fs::read(repository.path.join(".gitignore")).unwrap(),
            b"# existing\n*.log\n"
        );
        assert_eq!(
            fs::read(repository.path.join(".git/index")).unwrap(),
            before_index
        );
        assert_eq!(
            fs::read(repository.path.join("folder/important.log")).unwrap(),
            b"local edit\n"
        );
        assert_eq!(
            run_git(
                &repository.path,
                &[
                    "check-ignore",
                    "--no-index",
                    "--quiet",
                    "--",
                    "folder/important.log"
                ],
            )
            .unwrap()
            .status
            .code(),
            Some(1)
        );
    }

    #[test]
    fn ignore_preserves_existing_non_utf8_rules_and_line_endings() {
        let repository = TestRepository::new();
        repository.write("secret.log", "keep\n");
        let existing = b"# existing rules\r\n/old-\xff.log\r\n";
        fs::write(repository.path.join(".gitignore"), existing).unwrap();
        ignore_path(&repository.path, "secret.log", "file", false).unwrap();
        let updated = fs::read(repository.path.join(".gitignore")).unwrap();
        assert!(updated.starts_with(existing));
        assert!(updated.ends_with(b"/secret.log\n"));
        assert_eq!(
            fs::read(repository.path.join("secret.log")).unwrap(),
            b"keep\n"
        );
    }

    #[test]
    #[cfg(any(unix, windows))]
    fn ignore_refuses_existing_and_dangling_ignore_file_symlinks() {
        #[cfg(unix)]
        use std::os::unix::fs::symlink as symlink_file;
        #[cfg(windows)]
        use std::os::windows::fs::symlink_file;
        for existing in [false, true] {
            let repository = TestRepository::new();
            repository.write("secret.log", "keep\n");
            let target = repository.path.join(".git/outside-ignore");
            if existing {
                fs::write(&target, b"# preserve outside\n").unwrap();
            }
            let ignore = repository.path.join(".gitignore");
            symlink_file(&target, &ignore).unwrap();
            assert!(ignore_path(&repository.path, "secret.log", "file", false).is_err());
            assert!(fs::symlink_metadata(ignore).unwrap().is_symlink());
            if existing {
                assert_eq!(fs::read(target).unwrap(), b"# preserve outside\n");
            } else {
                assert!(!target.exists());
            }
            assert_eq!(
                fs::read(repository.path.join("secret.log")).unwrap(),
                b"keep\n"
            );
        }
    }

    #[test]
    #[cfg(any(unix, windows))]
    fn ignore_refuses_ignore_file_swapped_to_symlink_before_open() {
        #[cfg(unix)]
        use std::os::unix::fs::symlink as symlink_file;
        #[cfg(windows)]
        use std::os::windows::fs::symlink_file;

        let repository = TestRepository::new();
        repository.write("secret.log", "committed\n");
        repository.git(&["add", "secret.log"]);
        repository.git(&["commit", "-m", "Tracked file"]);
        repository.write("secret.log", "local edit\n");
        repository.write(".gitignore", "# original rules\n");
        let index = fs::read(repository.path.join(".git/index")).unwrap();
        let ignore = repository.path.join(".gitignore");
        let original = repository.path.join(".git/original-ignore");
        let outside_repository = TestRepository::new();
        let outside = outside_repository.path.join("outside-ignore");
        fs::write(&outside, b"# outside content must not be copied\n").unwrap();

        let result = ignore_rules::update_with_hook(
            &repository.path,
            "/secret.log",
            "secret.log",
            true,
            || {
                fs::rename(&ignore, &original).unwrap();
                symlink_file(&outside, &ignore).unwrap();
            },
        );
        let error = result.expect_err("a swapped ignore file must be refused");
        assert_eq!(error.kind, "invalidIgnoreFile");
        assert!(fs::symlink_metadata(&ignore).unwrap().is_symlink());
        assert_eq!(
            fs::read(&outside).unwrap(),
            b"# outside content must not be copied\n"
        );
        assert_eq!(fs::read(&original).unwrap(), b"# original rules\n");
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read(repository.path.join("secret.log")).unwrap(),
            b"local edit\n"
        );
        assert!(!repository.path.join(".gitignore.lock").exists());
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn ignore_refuses_new_ignore_file_created_before_publication() {
        use std::os::unix::fs::symlink as symlink_file;

        for create_link in [false, true] {
            let repository = TestRepository::new();
            repository.write("secret.log", "committed\n");
            repository.git(&["add", "secret.log"]);
            repository.git(&["commit", "-m", "Tracked file"]);
            repository.write("secret.log", "local edit\n");
            let index = fs::read(repository.path.join(".git/index")).unwrap();
            let ignore = repository.path.join(".gitignore");
            let outside_repository = TestRepository::new();
            let outside = outside_repository.path.join("outside-ignore");
            fs::write(&outside, b"# outside rules\n").unwrap();

            let error = ignore_rules::update_with_hooks(
                &repository.path,
                "/secret.log",
                "secret.log",
                true,
                || {},
                || {
                    if create_link {
                        symlink_file(&outside, &ignore).unwrap();
                    } else {
                        fs::write(&ignore, b"# concurrent rules\n").unwrap();
                    }
                },
            )
            .expect_err("a concurrently created ignore file must not be replaced");

            assert_eq!(error.kind, "ignoreFileChanged");
            if create_link {
                assert!(fs::symlink_metadata(&ignore).unwrap().is_symlink());
            } else {
                assert_eq!(fs::read(&ignore).unwrap(), b"# concurrent rules\n");
            }
            assert_eq!(fs::read(&outside).unwrap(), b"# outside rules\n");
            assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
            assert_eq!(
                fs::read(repository.path.join("secret.log")).unwrap(),
                b"local edit\n"
            );
            assert!(!repository.path.join(".gitignore.lock").exists());
        }
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn ignore_no_replace_refuses_entries_created_at_the_publication_call() {
        #[cfg(unix)]
        use std::os::unix::fs::symlink as symlink_file;
        #[cfg(windows)]
        use std::os::windows::fs::symlink_file;

        for entry in ["file", "symlink", "dangling symlink", "directory"] {
            let repository = TestRepository::new();
            repository.write("secret.log", "committed\n");
            repository.git(&["add", "secret.log"]);
            repository.git(&["commit", "-m", "Tracked file"]);
            repository.write("secret.log", "local edit\n");
            let index = fs::read(repository.path.join(".git/index")).unwrap();
            let ignore = repository.path.join(".gitignore");
            let outside_repository = TestRepository::new();
            let outside = outside_repository.path.join("outside-ignore");
            let missing = outside_repository.path.join("missing-ignore");
            fs::write(&outside, b"# outside rules\n").unwrap();

            let error = ignore_rules::update_with_publication_hook(
                &repository.path,
                "/secret.log",
                "secret.log",
                true,
                |staging, lock, destination| {
                    match entry {
                        "file" => fs::write(destination, b"# concurrent rules\n").unwrap(),
                        "symlink" => symlink_file(&outside, destination).unwrap(),
                        "dangling symlink" => symlink_file(&missing, destination).unwrap(),
                        "directory" => fs::create_dir(destination).unwrap(),
                        _ => unreachable!(),
                    }
                    ignore_rules::publish_new_ignore(staging, lock, destination)
                },
            )
            .unwrap_err();

            if cfg!(windows) && entry == "directory" {
                assert!(
                    matches!(
                        error.kind.as_str(),
                        "ignoreFileChanged" | "ignoreRulePublicationUncertain"
                    ),
                    "{entry}: {error:?}"
                );
            } else {
                assert_eq!(error.kind, "ignoreFileChanged", "{entry}");
            }
            match entry {
                "file" => assert_eq!(fs::read(&ignore).unwrap(), b"# concurrent rules\n"),
                "symlink" | "dangling symlink" => {
                    assert!(fs::symlink_metadata(&ignore).unwrap().is_symlink());
                }
                "directory" => assert!(ignore.is_dir()),
                _ => unreachable!(),
            }
            assert_eq!(fs::read(&outside).unwrap(), b"# outside rules\n");
            assert!(!missing.exists());
            assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
            assert_eq!(
                fs::read(repository.path.join("secret.log")).unwrap(),
                b"local edit\n"
            );
            assert!(!repository.path.join(".gitignore.lock").exists());
        }
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn ignore_new_publication_uses_the_open_staging_file_not_a_replaced_lock_name() {
        use std::io::Write;

        for keep_original_link in [false, true] {
            let repository = TestRepository::new();
            let lock = repository.path.join(".gitignore.lock");
            let saved = repository.path.join(".git/saved-ignore-lock");
            let destination = repository.path.join(".gitignore");
            let mut staging = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&lock)
                .unwrap();
            staging.write_all(b"/secret.log\n").unwrap();
            if keep_original_link {
                fs::rename(&lock, &saved).unwrap();
            } else {
                fs::remove_file(&lock).unwrap();
            }
            fs::write(&lock, b"# another writer\n").unwrap();

            let result = ignore_rules::publish_new_ignore(&staging, &lock, &destination);
            if keep_original_link {
                result.unwrap();
                assert_eq!(fs::read(&destination).unwrap(), b"/secret.log\n");
                assert_eq!(fs::read(&saved).unwrap(), b"/secret.log\n");
            } else {
                assert!(result.is_err());
                assert!(!destination.exists());
            }
            assert_eq!(fs::read(&lock).unwrap(), b"# another writer\n");
        }
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn ignore_reports_lock_replacement_during_new_rule_publication() {
        let repository = TestRepository::new();
        repository.write("secret.log", "committed\n");
        repository.git(&["add", "secret.log"]);
        repository.git(&["commit", "-m", "Tracked file"]);
        repository.write("secret.log", "local edit\n");
        let index = fs::read(repository.path.join(".git/index")).unwrap();
        let ignore = repository.path.join(".gitignore");
        let lock = repository.path.join(".gitignore.lock");
        let saved = repository.path.join(".git/saved-ignore-lock");

        let error = ignore_rules::update_with_publication_hook(
            &repository.path,
            "/secret.log",
            "secret.log",
            true,
            |staging, source, destination| {
                fs::rename(source, &saved).unwrap();
                fs::write(source, b"# another writer\n").unwrap();
                ignore_rules::publish_new_ignore(staging, source, destination)
            },
        )
        .unwrap_err();

        assert_eq!(error.kind, "ignoreRuleLockCleanupFailed");
        assert_eq!(fs::read(&ignore).unwrap(), b"/secret.log\n");
        assert_eq!(fs::read(&saved).unwrap(), b"/secret.log\n");
        assert_eq!(fs::read(&lock).unwrap(), b"# another writer\n");
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read(repository.path.join("secret.log")).unwrap(),
            b"local edit\n"
        );
    }

    #[test]
    #[cfg(all(not(target_os = "linux"), any(unix, windows)))]
    fn ignore_refuses_to_create_a_new_ignore_file_when_handle_publication_is_unavailable() {
        let repository = TestRepository::new();
        repository.write("secret.log", "committed\n");
        repository.git(&["add", "secret.log"]);
        repository.git(&["commit", "-m", "Tracked file"]);
        repository.write("secret.log", "local edit\n");
        let index = fs::read(repository.path.join(".git/index")).unwrap();

        let error =
            ignore_rules::update(&repository.path, "/secret.log", "secret.log", true).unwrap_err();

        assert_eq!(error.kind, "unsupportedPlatform");
        assert!(error.message.contains("cannot be published safely"));
        assert!(!repository.path.join(".gitignore").exists());
        assert!(!repository.path.join(".gitignore.lock").exists());
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read(repository.path.join("secret.log")).unwrap(),
            b"local edit\n"
        );
    }

    #[test]
    #[cfg(all(not(target_os = "linux"), any(unix, windows)))]
    fn ignore_refuses_new_rule_before_checking_untracking_on_unsupported_platform() {
        let repository = TestRepository::new();
        repository.write("secret.log", "committed\n");
        repository.git(&["add", "secret.log"]);
        repository.git(&["commit", "-m", "Tracked file"]);
        repository.write("secret.log", "staged\n");
        repository.git(&["add", "secret.log"]);
        repository.write("secret.log", "worktree\n");
        let index = fs::read(repository.path.join(".git/index")).unwrap();
        let dry_run = run_git(
            &repository.path,
            &[
                "--literal-pathspecs",
                "rm",
                "--cached",
                "--ignore-unmatch",
                "--dry-run",
                "--",
                "secret.log",
            ],
        )
        .unwrap();
        assert!(!dry_run.status.success());

        let error = ignore_rules::update_with_hook(
            &repository.path,
            "/secret.log",
            "secret.log",
            true,
            || panic!("unsupported publication must refuse before opening the rule"),
        )
        .unwrap_err();

        assert_eq!(error.kind, "unsupportedPlatform");
        assert!(!repository.path.join(".gitignore").exists());
        assert!(!repository.path.join(".gitignore.lock").exists());
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read(repository.path.join("secret.log")).unwrap(),
            b"worktree\n"
        );
    }

    #[test]
    #[cfg(all(not(target_os = "linux"), any(unix, windows)))]
    fn ignore_reports_unsupported_creation_when_lock_cleanup_fails() {
        let repository = TestRepository::new();
        repository.write("secret.log", "committed\n");
        repository.git(&["add", "secret.log"]);
        repository.git(&["commit", "-m", "Tracked file"]);
        let index = fs::read(repository.path.join(".git/index")).unwrap();

        let error = ignore_rules::update_with_test_hooks(
            &repository.path,
            "/secret.log",
            "secret.log",
            true,
            (
                || panic!("unsupported publication must refuse before opening the rule"),
                || {},
                || {},
                |_| Err(std::io::Error::other("injected removal failure")),
            ),
        )
        .unwrap_err();

        assert_eq!(error.kind, "ignoreLockCleanupFailed");
        assert!(error.message.contains("cannot be published safely"));
        assert!(error.message.contains("injected removal failure"));
        assert!(!repository.path.join(".gitignore").exists());
        assert!(repository.path.join(".gitignore.lock").exists());
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
    }

    #[test]
    #[cfg(any(unix, windows))]
    fn ignore_reports_a_replaced_lock_before_publication_without_removing_it() {
        #[cfg(unix)]
        use std::os::unix::fs::symlink as symlink_file;
        #[cfg(windows)]
        use std::os::windows::fs::symlink_file;

        for existing in [false, true] {
            if !existing && !cfg!(target_os = "linux") {
                continue;
            }
            for replacement in ["file", "symlink", "directory"] {
                let repository = TestRepository::new();
                repository.write("secret.log", "committed\n");
                repository.git(&["add", "secret.log"]);
                repository.git(&["commit", "-m", "Tracked file"]);
                repository.write("secret.log", "local edit\n");
                let ignore = repository.path.join(".gitignore");
                let lock = repository.path.join(".gitignore.lock");
                let saved = repository.path.join(".git/saved-ignore-lock");
                let outside_repository = TestRepository::new();
                let outside = outside_repository.path.join("outside-lock");
                fs::write(&outside, b"# outside lock\n").unwrap();
                if existing {
                    fs::write(&ignore, b"# original rules\n").unwrap();
                }
                let index = fs::read(repository.path.join(".git/index")).unwrap();

                let error = ignore_rules::update_with_hooks(
                    &repository.path,
                    "/secret.log",
                    "secret.log",
                    true,
                    || {},
                    || {
                        fs::rename(&lock, &saved).unwrap();
                        match replacement {
                            "file" => fs::write(&lock, b"# another writer\n").unwrap(),
                            "symlink" => symlink_file(&outside, &lock).unwrap(),
                            "directory" => fs::create_dir(&lock).unwrap(),
                            _ => unreachable!(),
                        }
                    },
                )
                .unwrap_err();

                assert_eq!(error.kind, "ignoreLockCleanupFailed");
                assert!(error.message.contains("ownership"));
                assert!(error.message.contains("could not be safely removed"));
                if existing {
                    assert_eq!(fs::read(&ignore).unwrap(), b"# original rules\n");
                    assert_eq!(
                        fs::read(&saved).unwrap(),
                        b"# original rules\n/secret.log\n"
                    );
                } else {
                    assert!(!ignore.exists());
                    assert_eq!(fs::read(&saved).unwrap(), b"/secret.log\n");
                }
                match replacement {
                    "file" => assert_eq!(fs::read(&lock).unwrap(), b"# another writer\n"),
                    "symlink" => assert!(fs::symlink_metadata(&lock).unwrap().is_symlink()),
                    "directory" => assert!(lock.is_dir()),
                    _ => unreachable!(),
                }
                assert_eq!(fs::read(&outside).unwrap(), b"# outside lock\n");
                assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
                assert_eq!(
                    fs::read(repository.path.join("secret.log")).unwrap(),
                    b"local edit\n"
                );
            }
        }
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn ignore_treats_an_existing_link_to_its_staging_file_as_uncertain() {
        let repository = TestRepository::new();
        repository.write("secret.log", "committed\n");
        repository.git(&["add", "secret.log"]);
        repository.git(&["commit", "-m", "Tracked file"]);
        repository.write("secret.log", "local edit\n");
        let index = fs::read(repository.path.join(".git/index")).unwrap();
        let ignore = repository.path.join(".gitignore");
        let lock = repository.path.join(".gitignore.lock");

        let error = ignore_rules::update_with_hooks(
            &repository.path,
            "/secret.log",
            "secret.log",
            true,
            || {},
            || fs::hard_link(&lock, &ignore).unwrap(),
        )
        .unwrap_err();

        assert_eq!(error.kind, "ignoreRulePublicationUncertain");
        assert!(error.hint.unwrap().contains("index was not changed"));
        assert_eq!(fs::read(&ignore).unwrap(), b"/secret.log\n");
        assert!(!lock.exists());
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read(repository.path.join("secret.log")).unwrap(),
            b"local edit\n"
        );
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn ignore_never_falls_back_to_replacing_after_uncertain_publication() {
        for link_before_error in [false, true] {
            let repository = TestRepository::new();
            repository.write("secret.log", "committed\n");
            repository.git(&["add", "secret.log"]);
            repository.git(&["commit", "-m", "Tracked file"]);
            repository.write("secret.log", "local edit\n");
            let index = fs::read(repository.path.join(".git/index")).unwrap();
            let ignore = repository.path.join(".gitignore");
            let lock = repository.path.join(".gitignore.lock");

            let error = ignore_rules::update_with_publication_hook(
                &repository.path,
                "/secret.log",
                "secret.log",
                true,
                |_, source, destination| {
                    if link_before_error {
                        fs::hard_link(source, destination).unwrap();
                    }
                    Err(std::io::Error::new(
                        std::io::ErrorKind::Unsupported,
                        "injected no-replace publication failure",
                    ))
                },
            )
            .unwrap_err();

            assert_eq!(error.kind, "ignoreRulePublicationUncertain");
            assert!(error.hint.unwrap().contains("No overwrite fallback"));
            if link_before_error {
                assert_eq!(fs::read(&ignore).unwrap(), b"/secret.log\n");
            } else {
                assert!(!ignore.exists());
            }
            assert!(!lock.exists());
            assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
            assert_eq!(
                fs::read(repository.path.join("secret.log")).unwrap(),
                b"local edit\n"
            );
        }
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn ignore_reports_a_changed_destination_after_new_rule_publication() {
        let repository = TestRepository::new();
        repository.write("secret.log", "committed\n");
        repository.git(&["add", "secret.log"]);
        repository.git(&["commit", "-m", "Tracked file"]);
        repository.write("secret.log", "local edit\n");
        let index = fs::read(repository.path.join(".git/index")).unwrap();
        let ignore = repository.path.join(".gitignore");
        let saved = repository.path.join(".git/published-ignore");

        let error = ignore_rules::update_with_test_hooks(
            &repository.path,
            "/secret.log",
            "secret.log",
            true,
            (
                || {},
                || {},
                || {
                    fs::rename(&ignore, &saved).unwrap();
                    fs::write(&ignore, b"# another writer\n").unwrap();
                },
                |path| fs::remove_file(path),
            ),
        )
        .unwrap_err();

        assert_eq!(error.kind, "ignoreRulePublicationUncertain");
        assert!(error.message.contains("not the staged ignore file"));
        assert_eq!(fs::read(&ignore).unwrap(), b"# another writer\n");
        assert_eq!(fs::read(&saved).unwrap(), b"/secret.log\n");
        assert!(!repository.path.join(".gitignore.lock").exists());
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read(repository.path.join("secret.log")).unwrap(),
            b"local edit\n"
        );
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn ignore_reports_new_rule_when_its_publication_lock_cannot_be_removed() {
        let repository = TestRepository::new();
        repository.write("secret.log", "committed\n");
        repository.git(&["add", "secret.log"]);
        repository.git(&["commit", "-m", "Tracked file"]);
        repository.write("secret.log", "local edit\n");
        let index = fs::read(repository.path.join(".git/index")).unwrap();

        let error = ignore_rules::update_with_test_hooks(
            &repository.path,
            "/secret.log",
            "secret.log",
            true,
            (
                || {},
                || {},
                || {},
                |_| Err(std::io::Error::other("injected removal failure")),
            ),
        )
        .unwrap_err();

        assert_eq!(error.kind, "ignoreRuleLockCleanupFailed");
        assert!(error.message.contains("published"));
        assert!(error.message.contains("injected removal failure"));
        assert!(error.hint.unwrap().contains("index was not changed"));
        assert_eq!(
            fs::read(repository.path.join(".gitignore")).unwrap(),
            b"/secret.log\n"
        );
        assert_eq!(
            fs::read(repository.path.join(".gitignore.lock")).unwrap(),
            b"/secret.log\n"
        );
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read(repository.path.join("secret.log")).unwrap(),
            b"local edit\n"
        );
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn ignore_reports_the_original_refusal_when_lock_cleanup_also_fails() {
        let repository = TestRepository::new();
        repository.write("secret.log", "committed\n");
        repository.git(&["add", "secret.log"]);
        repository.git(&["commit", "-m", "Tracked file"]);
        repository.write("secret.log", "local edit\n");
        let index = fs::read(repository.path.join(".git/index")).unwrap();
        let ignore = repository.path.join(".gitignore");

        let error = ignore_rules::update_with_test_hooks(
            &repository.path,
            "/secret.log",
            "secret.log",
            true,
            (
                || {},
                || fs::write(&ignore, b"# concurrent rules\n").unwrap(),
                || {},
                |_| Err(std::io::Error::other("injected removal failure")),
            ),
        )
        .unwrap_err();

        assert_eq!(error.kind, "ignoreLockCleanupFailed");
        assert!(error.message.contains("appeared before the rule"));
        assert!(error.message.contains("injected removal failure"));
        assert!(error.hint.unwrap().contains(".gitignore.lock"));
        assert_eq!(fs::read(&ignore).unwrap(), b"# concurrent rules\n");
        assert_eq!(
            fs::read(repository.path.join(".gitignore.lock")).unwrap(),
            b"/secret.log\n"
        );
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read(repository.path.join("secret.log")).unwrap(),
            b"local edit\n"
        );
    }

    #[test]
    #[cfg(any(unix, windows))]
    fn ignore_reports_completed_untracking_when_lock_cleanup_fails() {
        let repository = TestRepository::new();
        repository.write("secret.log", "committed\n");
        repository.git(&["add", "secret.log"]);
        repository.git(&["commit", "-m", "Tracked file"]);
        repository.write("secret.log", "local edit\n");
        repository.write(".gitignore", "/secret.log\n");
        let index = fs::read(repository.path.join(".git/index")).unwrap();

        let error = ignore_rules::update_with_test_hooks(
            &repository.path,
            "/secret.log",
            "secret.log",
            true,
            (
                || {},
                || {},
                || {},
                |_| Err(std::io::Error::other("injected removal failure")),
            ),
        )
        .unwrap_err();

        assert_eq!(error.kind, "ignoreLockCleanupFailed");
        assert!(error.message.contains("operation completed"));
        assert!(error.hint.unwrap().contains("index"));
        assert_eq!(
            fs::read(repository.path.join(".gitignore")).unwrap(),
            b"/secret.log\n"
        );
        assert!(repository.path.join(".gitignore.lock").exists());
        assert_ne!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert!(
            run_git(&repository.path, &["ls-files", "-z"])
                .unwrap()
                .stdout
                .is_empty()
        );
        assert_eq!(
            fs::read(repository.path.join("secret.log")).unwrap(),
            b"local edit\n"
        );
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn ignore_preserves_a_replaced_lock_after_new_rule_publication() {
        let repository = TestRepository::new();
        repository.write("secret.log", "committed\n");
        repository.git(&["add", "secret.log"]);
        repository.git(&["commit", "-m", "Tracked file"]);
        repository.write("secret.log", "local edit\n");
        let index = fs::read(repository.path.join(".git/index")).unwrap();
        let lock = repository.path.join(".gitignore.lock");
        let saved = repository.path.join(".git/saved-ignore-lock");

        let error = ignore_rules::update_with_test_hooks(
            &repository.path,
            "/secret.log",
            "secret.log",
            true,
            (
                || {},
                || {},
                || {
                    fs::rename(&lock, &saved).unwrap();
                    fs::write(&lock, b"# another writer\n").unwrap();
                },
                |path| fs::remove_file(path),
            ),
        )
        .unwrap_err();

        assert_eq!(error.kind, "ignoreRuleLockCleanupFailed");
        assert!(error.hint.unwrap().contains("index was not changed"));
        assert_eq!(
            fs::read(repository.path.join(".gitignore")).unwrap(),
            b"/secret.log\n"
        );
        assert_eq!(fs::read(&saved).unwrap(), b"/secret.log\n");
        assert_eq!(fs::read(&lock).unwrap(), b"# another writer\n");
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read(repository.path.join("secret.log")).unwrap(),
            b"local edit\n"
        );
    }

    #[test]
    #[cfg(any(unix, windows))]
    fn ignore_does_not_remove_a_new_lock_after_existing_file_publication() {
        let repository = TestRepository::new();
        repository.write("secret.log", "committed\n");
        repository.git(&["add", "secret.log"]);
        repository.git(&["commit", "-m", "Tracked file"]);
        repository.write("secret.log", "local edit\n");
        repository.write(".gitignore", "# original rules\n");
        let lock = repository.path.join(".gitignore.lock");

        ignore_rules::update_with_test_hooks(
            &repository.path,
            "/secret.log",
            "secret.log",
            true,
            (
                || {},
                || {},
                || fs::write(&lock, b"# another writer\n").unwrap(),
                |path| fs::remove_file(path),
            ),
        )
        .unwrap();

        assert_eq!(
            fs::read(repository.path.join(".gitignore")).unwrap(),
            b"# original rules\n/secret.log\n"
        );
        assert_eq!(fs::read(&lock).unwrap(), b"# another writer\n");
        assert!(
            run_git(&repository.path, &["ls-files", "-z"])
                .unwrap()
                .stdout
                .is_empty()
        );
        assert_eq!(
            fs::read(repository.path.join("secret.log")).unwrap(),
            b"local edit\n"
        );
    }

    #[test]
    #[cfg(unix)]
    fn ignore_refuses_ignore_file_swapped_to_fifo_without_blocking() {
        use std::os::unix::fs::FileTypeExt;
        use std::time::Duration;

        let repository = TestRepository::new();
        repository.write("secret.log", "committed\n");
        repository.git(&["add", "secret.log"]);
        repository.git(&["commit", "-m", "Tracked file"]);
        repository.write("secret.log", "local edit\n");
        repository.write(".gitignore", "# original rules\n");
        let index = fs::read(repository.path.join(".git/index")).unwrap();
        let root = repository.path.clone();
        let ignore = root.join(".gitignore");
        let original = root.join(".git/original-ignore");
        let (send, receive) = std::sync::mpsc::channel();
        let worker = std::thread::spawn(move || {
            let result =
                ignore_rules::update_with_hook(&root, "/secret.log", "secret.log", true, || {
                    fs::rename(&ignore, &original).unwrap();
                    crate::create_test_fifo(&ignore);
                });
            send.send(result).unwrap();
        });
        let error = receive
            .recv_timeout(Duration::from_secs(3))
            .expect("ignore action blocked on a replaced FIFO")
            .expect_err("a FIFO must be refused");
        worker.join().unwrap();
        assert_eq!(error.kind, "invalidIgnoreFile");
        assert!(
            fs::symlink_metadata(repository.path.join(".gitignore"))
                .unwrap()
                .file_type()
                .is_fifo()
        );
        assert_eq!(
            fs::read(repository.path.join(".git/original-ignore")).unwrap(),
            b"# original rules\n"
        );
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read(repository.path.join("secret.log")).unwrap(),
            b"local edit\n"
        );
        assert!(!repository.path.join(".gitignore.lock").exists());
    }

    #[test]
    #[cfg(unix)]
    fn ignore_and_stop_tracking_treats_pattern_looking_filenames_literally() {
        for file in ["*.log", ":(glob)*.log", "[ab].log"] {
            let repository = TestRepository::new();
            repository.write(file, "selected\n");
            repository.write("a.log", "unrelated\n");
            repository.git(&["add", "."]);
            repository.git(&["commit", "-m", "Literal paths"]);
            #[cfg(not(target_os = "linux"))]
            repository.write(".gitignore", "");
            repository.write(file, "selected edit\n");
            ignore_path(&repository.path, file, "file", true).unwrap();
            let retained = run_git(&repository.path, &["ls-files", "-z"])
                .unwrap()
                .stdout;
            assert_eq!(retained, b"a.log\0", "untracking {file}");
            assert_eq!(
                fs::read(repository.path.join(file)).unwrap(),
                b"selected edit\n"
            );
            assert_eq!(
                fs::read(repository.path.join("a.log")).unwrap(),
                b"unrelated\n"
            );
        }
    }

    #[test]
    fn ignore_honors_an_existing_ignore_file_lock_without_changing_rules_or_index() {
        let repository = TestRepository::new();
        repository.write("secret.log", "base\n");
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "Tracked file"]);
        repository.write("secret.log", "edit\n");
        repository.write(".gitignore", "# existing\n");
        repository.write(".gitignore.lock", "another writer\n");
        let index = fs::read(repository.path.join(".git/index")).unwrap();
        let error = ignore_path(&repository.path, "secret.log", "file", true).unwrap_err();
        assert_eq!(error.kind, "ignoreLockUnavailable");
        assert_eq!(
            fs::read(repository.path.join(".gitignore")).unwrap(),
            b"# existing\n"
        );
        assert_eq!(
            fs::read(repository.path.join(".gitignore.lock")).unwrap(),
            b"another writer\n"
        );
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
    }

    #[test]
    fn ignore_refuses_untracking_before_updating_rules_when_staged_contents_would_be_lost() {
        let repository = TestRepository::new();
        repository.write("secret.log", "base\n");
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "Tracked file"]);
        repository.write("secret.log", "staged\n");
        repository.git(&["add", "secret.log"]);
        repository.write("secret.log", "worktree\n");
        repository.write(".gitignore", "# existing\n");
        let index = fs::read(repository.path.join(".git/index")).unwrap();
        assert!(ignore_path(&repository.path, "secret.log", "file", true).is_err());
        assert_eq!(
            fs::read(repository.path.join(".gitignore")).unwrap(),
            b"# existing\n"
        );
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read(repository.path.join("secret.log")).unwrap(),
            b"worktree\n"
        );
    }

    #[test]
    fn ignore_preserves_duplicate_crlf_rules_and_refuses_directory_or_index_locks() {
        let repository = TestRepository::new();
        repository.write("secret.log", "base\n");
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "Tracked file"]);
        repository.write("secret.log", "edit\n");
        let ignore = repository.path.join(".gitignore");
        fs::create_dir(&ignore).unwrap();
        assert!(ignore_path(&repository.path, "secret.log", "file", true).is_err());
        assert!(ignore.is_dir());
        assert!(!repository.path.join(".gitignore.lock").exists());
        fs::remove_dir(&ignore).unwrap();
        let existing = b"# existing\r\n/secret.log\r\n";
        fs::write(&ignore, existing).unwrap();
        repository.write(".git/index.lock", "other Git writer\n");
        assert!(ignore_path(&repository.path, "secret.log", "file", true).is_err());
        assert_eq!(fs::read(&ignore).unwrap(), existing);
        assert_eq!(
            fs::read(repository.path.join(".git/index.lock")).unwrap(),
            b"other Git writer\n"
        );
        assert!(!repository.path.join(".gitignore.lock").exists());
        fs::remove_file(repository.path.join(".git/index.lock")).unwrap();
        ignore_path(&repository.path, "secret.log", "file", true).unwrap();
        assert_eq!(fs::read(&ignore).unwrap(), existing);
        assert_eq!(
            run_git(&repository.path, &["ls-files", "-z"])
                .unwrap()
                .stdout,
            b""
        );
        assert!(!repository.path.join(".gitignore.lock").exists());
    }

    #[test]
    #[cfg(unix)]
    fn ignore_replaces_only_the_owned_entry_preserving_permissions_and_other_hard_links() {
        use std::os::unix::fs::PermissionsExt;
        let repository = TestRepository::new();
        repository.write("secret.log", "keep\n");
        let external = repository.path.join(".git/shared-ignore");
        fs::write(&external, b"# no final newline").unwrap();
        fs::set_permissions(&external, fs::Permissions::from_mode(0o600)).unwrap();
        let ignore = repository.path.join(".gitignore");
        fs::hard_link(&external, &ignore).unwrap();
        ignore_path(&repository.path, "secret.log", "file", false).unwrap();
        assert_eq!(fs::read(&external).unwrap(), b"# no final newline");
        assert_eq!(
            fs::read(&ignore).unwrap(),
            b"# no final newline\n/secret.log\n"
        );
        assert_eq!(
            fs::metadata(&ignore).unwrap().permissions().mode() & 0o777,
            0o600
        );
        assert!(!repository.path.join(".gitignore.lock").exists());
    }

    #[test]
    fn restores_and_reapplies_discarded_tracked_and_untracked_files() {
        let repository = TestRepository::new();
        repository.write("tracked.txt", "original\n");
        stage_all(&repository.path).expect("stage tracked file");
        commit(&repository.path, "Add tracked file").expect("commit tracked file");

        repository.write("tracked.txt", "changed\n");
        let tracked_patch =
            working_tree_file_recovery_patch(&repository.path, "tracked.txt", false)
                .expect("capture tracked recovery");
        let tracked_patch_path = repository.path.join(".git/tracked-recovery.patch");
        fs::write(&tracked_patch_path, tracked_patch).expect("write tracked recovery");
        discard_path(&repository.path, "tracked.txt", false).expect("discard tracked change");
        apply_working_tree_recovery(&repository.path, &tracked_patch_path, false)
            .expect("restore tracked change");
        assert_eq!(
            fs::read_to_string(repository.path.join("tracked.txt")).expect("read changed file"),
            "changed\n"
        );
        apply_working_tree_recovery(&repository.path, &tracked_patch_path, true)
            .expect("discard tracked change again");
        assert_eq!(
            fs::read_to_string(repository.path.join("tracked.txt")).expect("read original file"),
            "original\n"
        );

        let binary = b"\0git-khronos\xff\n";
        fs::write(repository.path.join("scratch.bin"), binary).expect("write binary file");
        let untracked_patch =
            working_tree_file_recovery_patch(&repository.path, "scratch.bin", true)
                .expect("capture untracked recovery");
        let untracked_patch_path = repository.path.join(".git/untracked-recovery.patch");
        fs::write(&untracked_patch_path, untracked_patch).expect("write untracked recovery");
        discard_path(&repository.path, "scratch.bin", true).expect("discard untracked binary");
        apply_working_tree_recovery(&repository.path, &untracked_patch_path, false)
            .expect("restore untracked binary");
        assert_eq!(
            fs::read(repository.path.join("scratch.bin")).expect("read restored binary"),
            binary
        );
        apply_working_tree_recovery(&repository.path, &untracked_patch_path, true)
            .expect("discard untracked binary again");
        assert!(!repository.path.join("scratch.bin").exists());

        fs::write(repository.path.join("empty.txt"), []).expect("write empty file");
        let empty_patch = working_tree_file_recovery_patch(&repository.path, "empty.txt", true)
            .expect("capture empty-file recovery");
        let empty_patch_path = repository.path.join(".git/empty-recovery.patch");
        fs::write(&empty_patch_path, empty_patch).expect("write empty-file recovery");
        discard_path(&repository.path, "empty.txt", true).expect("discard empty file");
        apply_working_tree_recovery(&repository.path, &empty_patch_path, false)
            .expect("restore empty file");
        assert_eq!(
            fs::metadata(repository.path.join("empty.txt"))
                .expect("read empty file metadata")
                .len(),
            0
        );
    }

    #[test]
    fn stages_unstages_and_discards_individual_diff_hunks() {
        let repository = TestRepository::new();
        let original = (1..=16)
            .map(|line| format!("line {line}"))
            .collect::<Vec<_>>()
            .join("\n")
            + "\n";
        repository.write("forest.txt", &original);
        stage_all(&repository.path).expect("stage original file");
        commit(&repository.path, "Add forest").expect("commit original file");

        let changed = original
            .replace("line 2\n", "line two changed\n")
            .replace("line 15\n", "line fifteen changed\n");
        repository.write("forest.txt", &changed);
        let diff = working_tree_file_diff(&repository.path, "forest.txt", false)
            .expect("read two-hunk diff");
        assert_eq!(
            diff.patch
                .lines()
                .filter(|line| line.starts_with("@@ "))
                .count(),
            2,
            "{}",
            diff.patch
        );

        apply_working_tree_hunk(&repository.path, "forest.txt", false, 0, "stage")
            .expect("stage first hunk");
        let partial = snapshot(&repository.path).expect("snapshot partially staged file");
        assert_eq!(partial.status.staged, 1);
        assert_eq!(partial.status.unstaged, 1);
        let staged = working_tree_file_diff(&repository.path, "forest.txt", true)
            .expect("read staged first hunk");
        assert!(staged.patch.contains("line two changed"));
        assert!(!staged.patch.contains("line fifteen changed"));

        apply_working_tree_hunk(&repository.path, "forest.txt", true, 0, "unstage")
            .expect("unstage first hunk");
        assert_eq!(
            snapshot(&repository.path)
                .expect("snapshot unstaged hunks")
                .status
                .staged,
            0
        );

        apply_working_tree_hunk(&repository.path, "forest.txt", false, 0, "stage")
            .expect("restage first hunk");
        let recovery = working_tree_hunk_recovery_patch(&repository.path, "forest.txt", 0)
            .expect("capture second hunk recovery");
        let recovery_path = repository.path.join(".git/hunk-recovery.patch");
        fs::write(&recovery_path, recovery).expect("write hunk recovery");
        apply_working_tree_hunk(&repository.path, "forest.txt", false, 0, "discard")
            .expect("discard remaining hunk");
        let contents = fs::read_to_string(repository.path.join("forest.txt"))
            .expect("read partially restored file");
        assert!(contents.contains("line two changed"));
        assert!(contents.contains("line 15\n"));
        assert!(!contents.contains("line fifteen changed"));
        apply_working_tree_recovery(&repository.path, &recovery_path, false)
            .expect("restore discarded hunk");
        assert!(
            fs::read_to_string(repository.path.join("forest.txt"))
                .expect("read restored hunk")
                .contains("line fifteen changed")
        );
        apply_working_tree_recovery(&repository.path, &recovery_path, true)
            .expect("discard restored hunk again");
    }

    #[test]
    fn partially_stages_new_files_and_unstages_without_changing_working_bytes() {
        for committed in [false, true] {
            let repository = TestRepository::new();
            repository.write("other.txt", "keep this index entry\n");
            repository.git(&["add", "other.txt"]);
            if committed {
                repository.git(&["commit", "-m", "Base"]);
            }
            repository.write("new f.txt", "independent staged path\n");
            stage_path(&repository.path, "new f.txt").unwrap();
            let other = run_git(
                &repository.path,
                &["ls-files", "--stage", "--", "other.txt"],
            )
            .unwrap()
            .stdout;
            let file = "new [file].txt";
            let contents = "first\nsecond\nthird";
            repository.write(file, contents);
            repository.git(&["config", "diff.noprefix", "true"]);
            let preview = working_tree_file_diff(&repository.path, file, false).unwrap();
            apply_working_tree_lines_with_preview(
                &repository.path,
                file,
                false,
                0,
                &[0, 2],
                "stage",
                Some(&preview.patch),
            )
            .unwrap();
            assert_eq!(
                run_git(&repository.path, &["show", &format!(":{file}")])
                    .unwrap()
                    .stdout,
                b"first\nthird"
            );
            assert_eq!(
                fs::read(repository.path.join(file)).unwrap(),
                contents.as_bytes()
            );
            assert_eq!(
                run_git(
                    &repository.path,
                    &["ls-files", "--stage", "--", "other.txt"]
                )
                .unwrap()
                .stdout,
                other
            );
            apply_working_tree_lines(&repository.path, file, true, 0, &[0], "unstage").unwrap();
            assert_eq!(
                run_git(&repository.path, &["show", &format!(":{file}")])
                    .unwrap()
                    .stdout,
                b"third"
            );
            apply_working_tree_lines(&repository.path, file, true, 0, &[0], "unstage").unwrap();
            assert!(
                run_git(
                    &repository.path,
                    &["--literal-pathspecs", "ls-files", "--", file]
                )
                .unwrap()
                .stdout
                .is_empty()
            );
            assert_eq!(
                fs::read(repository.path.join(file)).unwrap(),
                contents.as_bytes()
            );
            apply_working_tree_hunk(&repository.path, file, false, 0, "stage").unwrap();
            assert_eq!(
                run_git(&repository.path, &["show", &format!(":{file}")])
                    .unwrap()
                    .stdout,
                contents.as_bytes()
            );
            unstage_path(&repository.path, file).unwrap();
            assert_eq!(
                run_git(&repository.path, &["show", ":new f.txt"])
                    .unwrap()
                    .stdout,
                b"independent staged path\n"
            );
            assert_eq!(
                fs::read(repository.path.join(file)).unwrap(),
                contents.as_bytes()
            );
        }
    }

    #[test]
    fn partial_new_file_unstage_keeps_quoted_path_headers_valid() {
        let repository = TestRepository::new();
        let file = "new \"quoted\".txt";
        repository.write(file, "first\nsecond\nthird\n");
        apply_working_tree_lines(&repository.path, file, false, 0, &[0, 2], "stage").unwrap();
        apply_working_tree_lines(&repository.path, file, true, 0, &[0], "unstage").unwrap();
        assert_eq!(
            run_git(&repository.path, &["show", &format!(":{file}")])
                .unwrap()
                .stdout,
            b"third\n"
        );
        assert_eq!(
            fs::read(repository.path.join(file)).unwrap(),
            b"first\nsecond\nthird\n"
        );
    }

    #[cfg(unix)]
    #[test]
    fn refuses_partial_new_symlink_targets_and_allows_whole_target_staging() {
        let repository = TestRepository::new();
        let target = "first\nsecond";
        std::os::unix::fs::symlink(target, repository.path.join("link")).unwrap();
        assert_eq!(
            apply_working_tree_lines(&repository.path, "link", false, 0, &[0], "stage")
                .unwrap_err()
                .kind,
            "partialSymlinkUnsupported"
        );
        assert!(
            run_git(&repository.path, &["ls-files", "--stage"])
                .unwrap()
                .stdout
                .is_empty()
        );
        apply_working_tree_hunk(&repository.path, "link", false, 0, "stage").unwrap();
        assert_eq!(
            run_git(&repository.path, &["show", ":link"])
                .unwrap()
                .stdout,
            target.as_bytes()
        );
        assert_eq!(
            fs::read_link(repository.path.join("link")).unwrap(),
            Path::new(target)
        );
    }

    #[test]
    fn new_file_line_staging_honors_crlf_attributes() {
        let repository = TestRepository::new();
        repository.write(".gitattributes", "*.txt text eol=lf\n");
        repository.write("new.txt", "first\r\nsecond\r\nthird\r\n");
        apply_working_tree_lines(&repository.path, "new.txt", false, 0, &[1], "stage").unwrap();
        assert_eq!(
            run_git(&repository.path, &["show", ":new.txt"])
                .unwrap()
                .stdout,
            b"second\n"
        );
        assert_eq!(
            fs::read(repository.path.join("new.txt")).unwrap(),
            b"first\r\nsecond\r\nthird\r\n"
        );
    }

    #[test]
    fn refuses_stale_new_file_selections_without_leaving_index_entries() {
        let repository = TestRepository::new();
        repository.write("new.txt", "first\nsecond\n");
        let preview = working_tree_file_diff(&repository.path, "new.txt", false).unwrap();
        repository.write("new.txt", "changed\nsecond\n");
        let error = apply_working_tree_lines_with_preview(
            &repository.path,
            "new.txt",
            false,
            0,
            &[0],
            "stage",
            Some(&preview.patch),
        )
        .unwrap_err();
        assert_eq!(error.kind, "staleDiffSelection");
        let error = apply_working_tree_hunk_with_preview(
            &repository.path,
            "new.txt",
            false,
            0,
            "stage",
            Some(&preview.patch),
        )
        .unwrap_err();
        assert_eq!(error.kind, "staleDiffSelection");
        assert!(
            run_git(&repository.path, &["ls-files", "--stage"])
                .unwrap()
                .stdout
                .is_empty()
        );
        assert_eq!(
            fs::read(repository.path.join("new.txt")).unwrap(),
            b"changed\nsecond\n"
        );
        stage_path(&repository.path, "new.txt").unwrap();
        let before = run_git(&repository.path, &["ls-files", "--stage"])
            .unwrap()
            .stdout;
        assert_eq!(
            apply_working_tree_lines_with_preview(
                &repository.path,
                "new.txt",
                false,
                0,
                &[0],
                "stage",
                Some(&preview.patch)
            )
            .unwrap_err()
            .kind,
            "staleDiffSelection",
        );
        assert_eq!(
            run_git(&repository.path, &["ls-files", "--stage"])
                .unwrap()
                .stdout,
            before
        );
    }

    #[test]
    fn refuses_nontext_and_invalid_new_file_selections_without_index_changes() {
        let repository = TestRepository::new();
        repository.write("new.txt", "first\nsecond\n");
        assert!(
            apply_working_tree_lines(&repository.path, "new.txt", false, 0, &[4], "stage").is_err()
        );
        assert!(
            apply_working_tree_lines(&repository.path, "new.txt", false, 0, &[0, 0], "stage")
                .is_err()
        );
        assert!(apply_working_tree_hunk(&repository.path, "new.txt", false, 0, "discard").is_err());
        fs::write(repository.path.join("binary"), b"\0binary\xff").unwrap();
        assert!(apply_working_tree_hunk(&repository.path, "binary", false, 0, "stage").is_err());
        fs::write(repository.path.join("invalid.txt"), b"line \xff\n").unwrap();
        assert_eq!(
            apply_working_tree_lines(&repository.path, "invalid.txt", false, 0, &[0], "stage")
                .unwrap_err()
                .kind,
            "unsupportedDiffEncoding"
        );
        assert!(
            run_git(&repository.path, &["ls-files", "--stage"])
                .unwrap()
                .stdout
                .is_empty()
        );
        assert_eq!(
            fs::read(repository.path.join("binary")).unwrap(),
            b"\0binary\xff"
        );
    }

    #[cfg(unix)]
    #[test]
    fn new_file_line_staging_preserves_executable_mode() {
        use std::os::unix::fs::PermissionsExt;
        let repository = TestRepository::new();
        repository.write("script.sh", "#!/bin/sh\necho first\necho second\n");
        fs::set_permissions(
            repository.path.join("script.sh"),
            fs::Permissions::from_mode(0o755),
        )
        .unwrap();
        apply_working_tree_lines(&repository.path, "script.sh", false, 0, &[0, 2], "stage")
            .unwrap();
        let entry = run_git(
            &repository.path,
            &["ls-files", "--stage", "--", "script.sh"],
        )
        .unwrap();
        assert!(entry.stdout.starts_with(b"100755 "));
        assert_eq!(
            run_git(&repository.path, &["show", ":script.sh"])
                .unwrap()
                .stdout,
            b"#!/bin/sh\necho second\n"
        );
        apply_working_tree_lines(&repository.path, "script.sh", true, 0, &[1], "unstage").unwrap();
        assert!(
            run_git(
                &repository.path,
                &["ls-files", "--stage", "--", "script.sh"]
            )
            .unwrap()
            .stdout
            .starts_with(b"100755 ")
        );
        unstage_path(&repository.path, "script.sh").unwrap();
        repository.git(&["config", "core.filemode", "false"]);
        apply_working_tree_lines(&repository.path, "script.sh", false, 0, &[0], "stage").unwrap();
        assert!(
            run_git(
                &repository.path,
                &["ls-files", "--stage", "--", "script.sh"]
            )
            .unwrap()
            .stdout
            .starts_with(b"100644 ")
        );
    }

    #[test]
    fn refuses_truncated_new_file_selections_without_staging_any_contents() {
        let repository = TestRepository::new();
        repository.write(
            "large.txt",
            &"long line of content\n".repeat(MAX_FILE_DIFF_BYTES / 10),
        );
        assert!(
            working_tree_file_diff(&repository.path, "large.txt", false)
                .unwrap()
                .truncated
        );
        assert_eq!(
            apply_working_tree_lines(&repository.path, "large.txt", false, 0, &[0], "stage")
                .unwrap_err()
                .kind,
            "diffSelectionTooLarge"
        );
        assert!(
            run_git(&repository.path, &["ls-files", "--stage"])
                .unwrap()
                .stdout
                .is_empty()
        );
    }

    #[test]
    fn stages_unstages_and_discards_selected_lines_within_one_hunk() {
        let repository = TestRepository::new();
        let original = (1..=10)
            .map(|line| format!("line {line}"))
            .collect::<Vec<_>>()
            .join("\n")
            + "\n";
        repository.write("forest.txt", &original);
        stage_all(&repository.path).expect("stage original file");
        commit(&repository.path, "Add forest").expect("commit original file");

        let changed = original
            .replace("line 2\n", "line two changed\n")
            .replace("line 5\n", "line five changed\n");
        repository.write("forest.txt", &changed);
        let diff = working_tree_file_diff(&repository.path, "forest.txt", false)
            .expect("read one-hunk diff");
        assert_eq!(
            diff.patch
                .lines()
                .filter(|line| line.starts_with("@@ "))
                .count(),
            1,
            "{}",
            diff.patch
        );

        apply_working_tree_lines(&repository.path, "forest.txt", false, 0, &[0, 1], "stage")
            .expect("stage first replacement");
        let partial = snapshot(&repository.path).expect("snapshot selected lines");
        assert_eq!(partial.status.staged, 1);
        assert_eq!(partial.status.unstaged, 1);
        let staged = working_tree_file_diff(&repository.path, "forest.txt", true)
            .expect("read staged lines");
        assert!(staged.patch.contains("line two changed"));
        assert!(!staged.patch.contains("line five changed"));

        apply_working_tree_lines(&repository.path, "forest.txt", true, 0, &[0, 1], "unstage")
            .expect("unstage first replacement");
        assert_eq!(
            snapshot(&repository.path)
                .expect("snapshot unstaged lines")
                .status
                .staged,
            0
        );

        apply_working_tree_lines(&repository.path, "forest.txt", false, 0, &[0, 1], "stage")
            .expect("restage first replacement");
        let recovery =
            working_tree_lines_recovery_patch(&repository.path, "forest.txt", 0, &[0, 1])
                .expect("capture second replacement recovery");
        let recovery_path = repository.path.join(".git/line-recovery.patch");
        fs::write(&recovery_path, recovery).expect("write line recovery");
        apply_working_tree_lines(&repository.path, "forest.txt", false, 0, &[0, 1], "discard")
            .expect("discard second replacement");
        let contents = fs::read_to_string(repository.path.join("forest.txt"))
            .expect("read partially restored file");
        assert!(contents.contains("line two changed"));
        assert!(contents.contains("line 5\n"));
        assert!(!contents.contains("line five changed"));
        apply_working_tree_recovery(&repository.path, &recovery_path, false)
            .expect("restore discarded replacement");
        assert!(
            fs::read_to_string(repository.path.join("forest.txt"))
                .expect("read restored replacement")
                .contains("line five changed")
        );
        apply_working_tree_recovery(&repository.path, &recovery_path, true)
            .expect("discard restored replacement again");
    }

    #[test]
    fn stages_and_unstages_a_replacement_when_both_lines_lack_a_final_newline() {
        let repository = TestRepository::new();
        repository.write("eof.txt", "old final line");
        repository.git(&["add", "--", "eof.txt"]);
        repository.git(&["commit", "-m", "Original unterminated line"]);
        repository.write("eof.txt", "new final line");
        let patch = |staged| {
            working_tree_file_diff(&repository.path, "eof.txt", staged)
                .unwrap()
                .patch
        };
        let unstaged = patch(false);
        assert_eq!(unstaged.matches("\\ No newline at end of file").count(), 2);
        let index_bytes = || {
            run_git(&repository.path, &["show", ":eof.txt"])
                .unwrap()
                .stdout
        };

        apply_working_tree_lines_with_preview(
            &repository.path,
            "eof.txt",
            false,
            0,
            &[1],
            "stage",
            Some(&unstaged),
        )
        .expect("stage the replacement using only its added side");
        assert_eq!(index_bytes(), b"new final line");

        apply_working_tree_lines_with_preview(
            &repository.path,
            "eof.txt",
            true,
            0,
            &[0],
            "unstage",
            Some(&patch(true)),
        )
        .expect("unstage the replacement using only its removed side");
        assert_eq!(index_bytes(), b"old final line");
        assert_eq!(
            fs::read(repository.path.join("eof.txt")).unwrap(),
            b"new final line"
        );
    }

    #[test]
    fn refuses_to_join_an_unterminated_context_line_with_a_later_selected_addition() {
        let repository = TestRepository::new();
        let original = "old last line";
        let changed = "first revised line\nsecond revised line";
        repository.write("tail.txt", original);
        repository.git(&["add", "--", "tail.txt"]);
        repository.git(&["commit", "-m", "Before expanding final line"]);
        repository.write("tail.txt", changed);
        let diff = working_tree_file_diff(&repository.path, "tail.txt", false).unwrap();
        let index = fs::read(repository.path.join(".git/index")).unwrap();

        let error = apply_working_tree_lines_with_preview(
            &repository.path,
            "tail.txt",
            false,
            0,
            &[2],
            "stage",
            Some(&diff.patch),
        )
        .expect_err("partial staging must not concatenate the old and added lines");
        assert_eq!(error.kind, "partialFinalNewline");
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read(repository.path.join("tail.txt")).unwrap(),
            changed.as_bytes()
        );

        apply_working_tree_lines_with_preview(
            &repository.path,
            "tail.txt",
            false,
            0,
            &[1, 2],
            "stage",
            Some(&diff.patch),
        )
        .expect("stage both selected final lines");
        let staged = run_git(&repository.path, &["show", ":tail.txt"]).unwrap();
        assert!(staged.status.success());
        assert_eq!(staged.stdout, changed.as_bytes());
    }

    #[test]
    fn stages_selected_tail_after_patch_like_text_inside_a_hunk() {
        let repository = TestRepository::new();
        let original = "-- old heading\nkeep one\nkeep two\nold tail\n";
        let changed = "++ new heading\nkeep one\nkeep two\nnew tail";
        repository.write("heading.txt", original);
        repository.git(&["add", "--", "heading.txt"]);
        repository.git(&["commit", "-m", "Before patch-like text"]);
        repository.write("heading.txt", changed);
        let preview = working_tree_file_diff(&repository.path, "heading.txt", false).unwrap();
        assert!(preview.patch.contains("--- old heading\n+++ new heading\n"));
        assert!(
            preview
                .patch
                .contains("+new tail\n\\ No newline at end of file")
        );

        apply_working_tree_lines_with_preview(
            &repository.path,
            "heading.txt",
            false,
            0,
            &[2, 3],
            "stage",
            Some(&preview.patch),
        )
        .expect("stage only the reviewed tail change");
        let staged = run_git(&repository.path, &["show", ":heading.txt"]).unwrap();
        assert!(staged.status.success());
        assert_eq!(
            staged.stdout,
            b"-- old heading\nkeep one\nkeep two\nnew tail"
        );
        assert_eq!(
            fs::read(repository.path.join("heading.txt")).unwrap(),
            changed.as_bytes()
        );
    }

    #[test]
    fn handles_independent_insertions_and_deletions_in_a_line_selection() {
        let repository = TestRepository::new();
        let original = (1..=10)
            .map(|line| format!("line {line}"))
            .collect::<Vec<_>>()
            .join("\n")
            + "\n";
        repository.write("forest.txt", &original);
        stage_all(&repository.path).expect("stage original file");
        commit(&repository.path, "Add forest").expect("commit original file");

        let changed = original
            .replace("line 2\n", "line 2\ninserted line\n")
            .replace("line 5\n", "");
        repository.write("forest.txt", &changed);

        apply_working_tree_lines(&repository.path, "forest.txt", false, 0, &[0], "stage")
            .expect("stage inserted line");
        let staged = working_tree_file_diff(&repository.path, "forest.txt", true)
            .expect("read staged insertion");
        assert!(staged.patch.contains("+inserted line"));
        assert!(!staged.patch.contains("-line 5"));

        apply_working_tree_lines(&repository.path, "forest.txt", false, 0, &[0], "discard")
            .expect("discard deleted line");
        let contents = fs::read_to_string(repository.path.join("forest.txt"))
            .expect("read partially restored file");
        assert!(contents.contains("inserted line"));
        assert!(contents.contains("line 5\n"));

        apply_working_tree_lines(&repository.path, "forest.txt", true, 0, &[0], "unstage")
            .expect("unstage inserted line");
        assert_eq!(
            snapshot(&repository.path)
                .expect("snapshot unstaged insertion")
                .status
                .staged,
            0
        );
    }

    #[test]
    fn unstages_an_unborn_repository() {
        let repository = TestRepository::new();
        repository.write("seed.txt", "seed\n");
        stage_all(&repository.path).expect("stage in unborn repository");
        unstage_all(&repository.path).expect("unstage in unborn repository");
        let status = snapshot(&repository.path)
            .expect("snapshot unborn repository")
            .status;
        assert_eq!(status.staged, 0);
        assert_eq!(status.untracked, 1);
    }

    #[test]
    fn inspects_a_renamed_file() {
        let repository = TestRepository::new();
        repository.write("old name.txt", "tree rings\n");
        stage_all(&repository.path).expect("stage original file");
        commit(&repository.path, "Add tree rings").expect("commit original file");
        fs::rename(
            repository.path.join("old name.txt"),
            repository.path.join("new name.txt"),
        )
        .expect("rename fixture file");
        stage_all(&repository.path).expect("stage rename");
        commit(&repository.path, "Rename tree rings").expect("commit rename");

        let latest = snapshot(&repository.path).expect("snapshot renamed repository");
        let oid = &latest.commits[0].oid;
        let details = commit_details(&repository.path, oid).expect("read renamed file details");
        assert_eq!(details.files.len(), 1);
        assert!(details.files[0].status.starts_with('R'));
        assert_eq!(
            details.files[0].previous_path.as_deref(),
            Some("old name.txt")
        );
        assert_eq!(details.files[0].path, "new name.txt");
        assert_eq!(details.files[0].additions, Some(0));
        assert_eq!(details.files[0].deletions, Some(0));

        let diff = commit_file_diff(&repository.path, oid, "new name.txt", Some("old name.txt"))
            .expect("read renamed file diff");
        assert!(diff.patch.contains("rename from old name.txt"));
        assert!(diff.patch.contains("rename to new name.txt"));
    }

    #[test]
    fn commit_directory_move_never_counts_exact_added_and_deleted_sides_twice() {
        let repo = TestRepository::new();
        fs::create_dir(repo.path.join("old")).unwrap();
        repo.write("old/settings.json", "{\"port\":443}\n");
        repo.write("old/readme.txt", "unrelated old bytes\n");
        stage_all(&repo.path).unwrap();
        commit(&repo.path, "Before").unwrap();
        fs::create_dir(repo.path.join("new")).unwrap();
        fs::rename(
            repo.path.join("old/settings.json"),
            repo.path.join("new/settings.json"),
        )
        .unwrap();
        fs::remove_file(repo.path.join("old/readme.txt")).unwrap();
        repo.write("new/readme.txt", "different file\n");
        stage_all(&repo.path).unwrap();
        commit(&repo.path, "Move settings").unwrap();
        let raw = run_git(
            &repo.path,
            &[
                "diff-tree",
                "-r",
                "-z",
                "--raw",
                "--no-abbrev",
                "--no-renames",
                "--no-commit-id",
                "HEAD",
            ],
        )
        .unwrap();
        let oid = snapshot(&repo.path).unwrap().head_oid.unwrap();
        for files in [
            commit_file_moves::committed_files(&raw.stdout, b"", true),
            commit_details(&repo.path, &oid).unwrap().files,
        ] {
            assert_eq!(files.len(), 3);
            let moved = files
                .iter()
                .find(|f| f.path == "new/settings.json")
                .unwrap();
            assert_eq!(moved.status, "R100");
            assert_eq!(moved.previous_path.as_deref(), Some("old/settings.json"));
            assert_eq!((moved.additions, moved.deletions), (Some(0), Some(0)));
            assert!(
                files
                    .iter()
                    .any(|f| f.path == "old/readme.txt" && f.status == "D")
            );
            assert!(
                files
                    .iter()
                    .any(|f| f.path == "new/readme.txt" && f.status == "A")
            );
            assert!(
                commit_file_diff(
                    &repo.path,
                    &oid,
                    &moved.path,
                    moved.previous_path.as_deref()
                )
                .unwrap()
                .patch
                .contains("rename from old/settings.json")
            );
        }
    }

    #[test]
    fn bounds_file_metadata_for_pathological_commits() {
        let repository = TestRepository::new();
        for index in 0..MAX_COMMIT_FILES + 5 {
            repository.write(&format!("generated-file-{index:04}.txt"), "content\n");
        }
        stage_all(&repository.path).expect("stage large commit fixture");
        commit(&repository.path, "Add many generated files").expect("commit large fixture");

        let oid = snapshot(&repository.path)
            .expect("snapshot large fixture")
            .head_oid
            .expect("large fixture oid");
        let details = commit_details(&repository.path, &oid).expect("read bounded details");

        assert_eq!(details.files.len(), MAX_COMMIT_FILES);
        assert!(details.files_truncated);
    }

    #[test]
    fn amends_the_head_commit() {
        let repository = TestRepository::new();
        repository.write("README.md", "first\n");
        stage_all(&repository.path).expect("stage initial file");
        commit(&repository.path, "Initial message").expect("create initial commit");
        let original_oid = snapshot(&repository.path)
            .expect("snapshot initial commit")
            .head_oid
            .expect("initial oid");

        repository.write("README.md", "amended\n");
        stage_all(&repository.path).expect("stage amendment");
        commit_with_options(&repository.path, "Amended message", true, false, None)
            .expect("amend commit");
        let amended = snapshot(&repository.path).expect("snapshot amended commit");
        assert_eq!(amended.commits.len(), 1);
        assert_eq!(amended.commits[0].subject, "Amended message");
        assert_ne!(amended.head_oid.as_deref(), Some(original_oid.as_str()));

        let recovery = operation_recoveries(&repository.path)
            .expect("list amendment recovery")
            .into_iter()
            .find(|record| record.label == "Before amended commit")
            .expect("protect the previous commit and staged changes");
        assert_eq!(recovery.head_oid, original_oid);
        assert!(recovery.snapshot_oid.is_some());
        restore_operation_branch(&repository.path, &recovery.id, "amend-recovery")
            .expect("restore the original commit and staged changes");
        assert_eq!(
            snapshot(&repository.path)
                .expect("snapshot recovered branch")
                .head_oid
                .as_deref(),
            Some(original_oid.as_str())
        );
        assert_eq!(
            read_status(&repository.path)
                .expect("read restored changes")
                .staged,
            1
        );
        assert_eq!(
            fs::read_to_string(repository.path.join("README.md")).expect("read restored file"),
            "amended\n"
        );
    }

    #[cfg(unix)]
    #[test]
    fn refused_amendment_retires_recovery_when_git_keeps_the_original_state() {
        let repository = TestRepository::new();
        repository.write("README.md", "before\n");
        stage_all(&repository.path).expect("stage initial file");
        commit(&repository.path, "Initial message").expect("create initial commit");
        let original_head = snapshot(&repository.path)
            .expect("snapshot original")
            .head_oid
            .expect("read original HEAD");
        repository.write("README.md", "staged amendment\n");
        stage_all(&repository.path).expect("stage amendment");

        let hooks = repository.path.join("amend-hooks");
        fs::create_dir(&hooks).expect("create isolated hooks directory");
        let hook = hooks.join("pre-commit");
        fs::write(&hook, "#!/bin/sh\necho refusal >&2\nexit 1\n").expect("write refusing hook");
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o700))
            .expect("make refusing hook executable");
        repository.git(&["config", "core.hooksPath", hooks.to_str().unwrap()]);

        let error = commit_with_options(&repository.path, "Refused amendment", true, false, None)
            .expect_err("hook should refuse amendment");
        assert_eq!(error.kind, "gitFailure");
        assert_eq!(
            snapshot(&repository.path)
                .expect("snapshot retained HEAD")
                .head_oid
                .as_deref(),
            Some(original_head.as_str())
        );
        assert_eq!(
            read_status(&repository.path)
                .expect("read retained staged state")
                .staged,
            1
        );
        assert!(
            operation_recoveries(&repository.path)
                .expect("list recoveries")
                .is_empty()
        );
    }

    #[cfg(unix)]
    #[test]
    fn verification_hook_refuses_commit_until_user_explicitly_skips_hooks() {
        let repository = TestRepository::new();
        repository.write("hooked.txt", "staged work\n");
        stage_all(&repository.path).expect("stage hook fixture");

        let hooks = repository.path.join("custom-hooks");
        fs::create_dir(&hooks).expect("create isolated hook directory");
        let marker = repository.path.join("hook-invocations");
        let hook = hooks.join("pre-commit");
        fs::write(
            &hook,
            format!(
                "#!/bin/sh\nprintf 'invoked\\n' >> '{}'\nprintf 'required verification failed\\n' >&2\nexit 1\n",
                marker.display()
            ),
        )
        .expect("write refusing verification hook");
        let mut permissions = fs::metadata(&hook)
            .expect("read hook permissions")
            .permissions();
        use std::os::unix::fs::PermissionsExt;
        permissions.set_mode(0o700);
        fs::set_permissions(&hook, permissions).expect("make verification hook executable");
        repository.git(&["config", "core.hooksPath", hooks.to_str().unwrap()]);

        let refused = commit_with_options(&repository.path, "Verified commit", false, false, None)
            .expect_err("Git verification hook must refuse the initial commit");
        assert_eq!(refused.kind, "gitFailure");
        assert!(
            snapshot(&repository.path)
                .expect("inspect refused commit")
                .head_oid
                .is_none()
        );
        assert_eq!(snapshot(&repository.path).unwrap().status.staged, 1);
        assert_eq!(fs::read_to_string(&marker).unwrap(), "invoked\n");

        commit_with_options(
            &repository.path,
            "Explicitly bypassed commit",
            false,
            true,
            None,
        )
        .expect("explicit skip-hooks choice should bypass Git verification hooks");
        assert_eq!(fs::read_to_string(&marker).unwrap(), "invoked\n");
        let committed = snapshot(&repository.path).expect("inspect explicit commit");
        assert_eq!(committed.commits[0].subject, "Explicitly bypassed commit");
        assert_eq!(committed.status.staged, 0);
    }

    #[test]
    fn creates_a_fixup_commit_only_for_the_reviewed_ancestor_and_staged_changes() {
        let repository = TestRepository::new();
        repository.write("target.txt", "target\n");
        stage_all(&repository.path).expect("stage target");
        commit(&repository.path, "Target commit").expect("create target");
        let before = snapshot(&repository.path).expect("snapshot target");
        let target_oid = before.head_oid.clone().expect("target oid");
        repository.write("fixup.txt", "correction\n");
        stage_all(&repository.path).expect("stage correction");

        create_fixup_commit(
            &repository.path,
            &CommitFixupTarget {
                oid: target_oid.clone(),
                expected_head_oid: target_oid.clone(),
                expected_branch: before.status.branch.clone(),
            },
            false,
            Some(false),
        )
        .expect("create fixup");

        let after = snapshot(&repository.path).expect("snapshot fixup");
        assert_ne!(after.head_oid.as_deref(), Some(target_oid.as_str()));
        assert_eq!(after.commits[0].subject, "fixup! Target commit");
        assert_eq!(after.commits[0].parents, vec![target_oid.clone()]);
        assert_eq!(
            fs::read_to_string(repository.path.join("fixup.txt")).unwrap(),
            "correction\n"
        );
        assert_eq!(after.status.staged, 0);
    }

    #[test]
    fn fixup_refuses_stale_checkout_or_missing_staged_changes_without_mutation() {
        let repository = TestRepository::new();
        repository.write("target.txt", "target\n");
        stage_all(&repository.path).expect("stage target");
        commit(&repository.path, "Target commit").expect("create target");
        let before = snapshot(&repository.path).expect("snapshot target");
        let target_oid = before.head_oid.clone().expect("target oid");
        let request = CommitFixupTarget {
            oid: target_oid.clone(),
            expected_head_oid: target_oid.clone(),
            expected_branch: before.status.branch.clone(),
        };
        let no_changes = create_fixup_commit(&repository.path, &request, false, Some(false))
            .expect_err("unstaged-only fixup must refuse");
        assert_eq!(no_changes.kind, "noStagedChanges");

        repository.git(&["commit", "--allow-empty", "-m", "Advance checkout"]);
        let head_after_advance = snapshot(&repository.path)
            .expect("read advanced head")
            .head_oid;
        repository.write("staged.txt", "staged\n");
        stage_all(&repository.path).expect("stage later work");
        let stale = create_fixup_commit(&repository.path, &request, false, Some(false))
            .expect_err("changed HEAD must refuse before committing");
        assert_eq!(stale.kind, "staleCommit");
        assert_eq!(
            snapshot(&repository.path)
                .expect("confirm preserved state")
                .head_oid,
            head_after_advance
        );
        assert_eq!(
            snapshot(&repository.path)
                .expect("confirm staged state")
                .status
                .staged,
            1
        );
    }

    #[test]
    fn requests_a_signature_when_commit_signing_is_enabled() {
        let repository = TestRepository::new();
        repository.write("signed.txt", "signed work\n");
        stage_all(&repository.path).expect("stage signed fixture");
        repository.git(&["config", "gpg.format", "openpgp"]);
        repository.git(&[
            "config",
            "gpg.program",
            "/definitely/missing/git-khronos-test-gpg",
        ]);

        let error = commit_with_options(
            &repository.path,
            "Require a signature",
            false,
            false,
            Some(true),
        )
        .expect_err("explicit signing must invoke the configured signer");

        assert_eq!(error.kind, "gitFailure");
        assert!(
            snapshot(&repository.path)
                .expect("read unsigned repository")
                .head_oid
                .is_none()
        );
    }

    #[test]
    fn explicitly_disables_repository_default_signing() {
        let repository = TestRepository::new();
        repository.write("unsigned.txt", "unsigned work\n");
        stage_all(&repository.path).expect("stage unsigned fixture");
        repository.git(&["config", "commit.gpgSign", "true"]);
        repository.git(&["config", "gpg.format", "openpgp"]);
        repository.git(&[
            "config",
            "gpg.program",
            "/definitely/missing/git-khronos-test-gpg",
        ]);

        commit_with_options(
            &repository.path,
            "Explicitly unsigned",
            false,
            false,
            Some(false),
        )
        .expect("explicit unsigned override should bypass the configured signer");

        assert!(
            snapshot(&repository.path)
                .expect("read explicitly unsigned repository")
                .head_oid
                .is_some()
        );
    }

    #[test]
    fn parses_verified_commit_signature_metadata() {
        let (signature, message) = parse_commit_signature(
            b"G\0Maya Chen <maya@example.test>\0A1B2C3D4\0FFEEDDCCBBAA\0ultimate\0Signed work\n",
        )
        .unwrap();

        assert_eq!(signature.status, "valid");
        assert_eq!(
            signature.signer.as_deref(),
            Some("Maya Chen <maya@example.test>")
        );
        assert_eq!(signature.key.as_deref(), Some("A1B2C3D4"));
        assert_eq!(signature.fingerprint.as_deref(), Some("FFEEDDCCBBAA"));
        assert_eq!(signature.trust.as_deref(), Some("ultimate"));
        assert_eq!(message, "Signed work");
    }

    #[test]
    fn incomplete_signature_metadata_cannot_establish_a_valid_or_unsigned_status() {
        for output in [
            b"".as_slice(),
            b"G",
            b"G\0Signer",
            b"G\0Signer\0Key\0Fingerprint\0Trust",
            b"N",
        ] {
            assert_eq!(
                parse_commit_signature(output).unwrap_err().kind,
                "invalidCommitSignatureOutput"
            );
        }
        assert!(parse_commit_signature(b"unexpected\0\0\0\0\0body").is_err());
        let (signature, message) = parse_commit_signature(b"N\0\0\0\0\0body\0literal NUL").unwrap();
        assert_eq!(signature.status, "unsigned");
        assert_eq!(message, "body\0literal NUL");
    }

    #[test]
    fn file_history_decoder_rejects_incomplete_duplicate_and_invalid_frames() {
        let oid = "a".repeat(40);
        let frame = format!("{oid}\0Name\0mail@example.test\02026-01-01T00:00:00Z\0Subject\0\n");
        assert_eq!(
            parse_file_history_records(frame.as_bytes()).unwrap().len(),
            1
        );
        for end in 1..frame.len() {
            assert!(parse_file_history_records(&frame.as_bytes()[..end]).is_err());
        }
        assert!(parse_file_history_records(format!("{frame}{frame}").as_bytes()).is_err());
        assert!(
            parse_file_history_records(frame.replacen(&oid, "not-an-oid", 1).as_bytes()).is_err()
        );
        let sha256 = frame.replacen(&oid, &"a".repeat(64), 1);
        assert_eq!(
            parse_file_history_records(sha256.as_bytes()).unwrap()[0]
                .oid
                .len(),
            64
        );
    }

    #[test]
    fn commit_details_preserve_unicode_message_and_unsigned_status_under_log_presentation_settings()
    {
        let repository = TestRepository::new();
        repository.write("file.txt", "base\n");
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "élève😀 summary\n\nUnicode élève😀 body"]);
        let oid = reference_tip(&repository.path, "HEAD").unwrap();
        repository.git(&["notes", "add", "-m", "Unexpected presentation note", &oid]);
        repository.git(&["config", "i18n.logOutputEncoding", "UTF-16"]);
        repository.git(&["config", "color.ui", "always"]);
        repository.git(&["config", "log.showNotes", "true"]);
        repository.git(&["config", "log.showSignature", "true"]);
        let details = commit_details(&repository.path, &oid).unwrap();
        assert_eq!(details.message, "élève😀 summary\n\nUnicode élève😀 body");
        assert_eq!(details.signature.status, "unsigned");
        assert!(details.signature.signer.is_none());
        assert!(details.signature.key.is_none());
    }

    #[test]
    fn file_history_preserves_unicode_and_separator_bytes_without_phantom_entries() {
        let repository = TestRepository::new();
        let name = "Élodie\x1ffield\x1erecord";
        repository.git(&["config", "user.name", name]);
        repository.write("file.txt", "base\n");
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "Root"]);
        let first = reference_tip(&repository.path, "HEAD").unwrap();
        repository.write("file.txt", "updated\n");
        repository.git(&["add", "."]);
        let subject = format!(
            "élève😀\x1ffield\x1erecord\x1e{}\x1fForged\x1ffake@example.test\x1f2020-01-01T00:00:00Z\x1fInjected",
            "f".repeat(40)
        );
        repository.git(&["commit", "-m", &subject]);
        let last = reference_tip(&repository.path, "HEAD").unwrap();
        for encoding in ["UTF-8", "UTF-16"] {
            repository.git(&["config", "i18n.logOutputEncoding", encoding]);
            let history = file_history(&repository.path, &last, "file.txt").unwrap();
            assert_eq!(history.len(), 2, "File history admitted a forged record");
            assert_eq!(history[0].oid, last);
            assert_eq!(history[1].oid, first);
            assert_eq!(history[0].subject, subject);
            assert_eq!(history[0].author_name, name);
        }
    }

    #[test]
    fn file_history_refuses_oversized_metadata_without_partial_results_or_repository_changes() {
        let repository = TestRepository::new();
        repository.write("file.txt", "owned contents\n");
        repository.git(&["add", "file.txt"]);
        fs::write(
            repository.path.join(".git/large-message"),
            "m".repeat(2 * 1024 * 1024 + 1),
        )
        .unwrap();
        repository.git(&["commit", "-F", ".git/large-message"]);
        let oid = reference_tip(&repository.path, "HEAD").unwrap();
        let index = fs::read(repository.path.join(".git/index")).unwrap();
        let result = file_history(&repository.path, &oid, "file.txt");
        assert!(
            matches!(result, Err(ref error) if error.kind == "historyOutputLimit"),
            "Oversized file-history metadata must fail instead of returning a large or partial result"
        );
        assert_eq!(reference_tip(&repository.path, "HEAD").unwrap(), oid);
        assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read(repository.path.join("file.txt")).unwrap(),
            b"owned contents\n"
        );
    }

    #[test]
    fn signature_presence_requires_complete_headers_and_not_message_or_mergetag_content() {
        assert!(
            commit_has_signature_header(b"tree abc\ngpgsig signature\n continuation\n\nmessage")
                .unwrap()
        );
        assert!(
            commit_has_signature_header(b"tree abc\ngpgsig-sha256 signature\n\nmessage").unwrap()
        );
        assert!(!commit_has_signature_header(b"tree abc\n\nmessage\ngpgsig not-a-header").unwrap());
        assert!(
            !commit_has_signature_header(
                b"tree abc\nmergetag signed tag\n gpgsig nested\n\nmessage"
            )
            .unwrap()
        );
        assert_eq!(
            commit_has_signature_header(b"tree abc\ngpgsig incomplete")
                .unwrap_err()
                .kind,
            "commitSignatureHeaderIncomplete"
        );
        assert_eq!(
            parse_commit_signature(b"?\0\0\0\0\0message")
                .unwrap_err()
                .kind,
            "invalidCommitSignatureOutput"
        );
        assert_eq!(
            parse_commit_signature(b"").unwrap_err().kind,
            "invalidCommitSignatureOutput"
        );
    }

    #[test]
    fn preserves_co_author_trailers_in_commit_history() {
        let repository = TestRepository::new();
        repository.write("pairing.txt", "paired work\n");
        stage_all(&repository.path).expect("stage paired work");
        commit(
            &repository.path,
            "Pair on commit panel\n\nKeep attribution visible.\n\nCo-authored-by: Pair Partner <pair@example.test>",
        )
        .expect("commit paired work");

        let data = snapshot(&repository.path).expect("snapshot co-authored commit");
        assert!(
            data.commits[0]
                .description
                .contains("Keep attribution visible.")
        );
        assert!(
            data.commits[0]
                .description
                .contains("Co-authored-by: Pair Partner <pair@example.test>")
        );
        let details = commit_details(&repository.path, &data.commits[0].oid)
            .expect("inspect co-authored commit");
        assert!(details.message.contains("Co-authored-by: Pair Partner"));
    }

    #[test]
    fn reads_the_configured_commit_template() {
        let repository = TestRepository::new();
        fs::create_dir_all(repository.path.join(".git/templates"))
            .expect("create template directory");
        fs::write(
            repository.path.join(".git/templates/commit.txt"),
            "Summary placeholder\n\nDescribe why this change is needed.\n# hidden guidance\n",
        )
        .expect("write commit template");
        repository.git(&["config", "commit.template", ".git/templates/commit.txt"]);

        let data = snapshot(&repository.path).expect("snapshot commit template");
        assert_eq!(
            data.commit_template.as_deref(),
            Some("Summary placeholder\n\nDescribe why this change is needed.\n")
        );
    }

    #[test]
    fn reads_identity_and_signing_configuration_together() {
        let repository = TestRepository::new();
        repository.git(&["config", "commit.gpgSign", "true"]);
        repository.git(&["config", "gpg.format", "ssh"]);
        repository.git(&["config", "user.signingKey", "~/.ssh/id_ed25519.pub"]);

        let data = snapshot(&repository.path).expect("snapshot signing configuration");

        assert_eq!(data.identity.name.as_deref(), Some("Khronos Tester"));
        assert_eq!(data.identity.email.as_deref(), Some("khronos@example.test"));
        assert!(data.signing.enabled);
        assert_eq!(data.signing.format, "ssh");
        assert_eq!(data.signing.key.as_deref(), Some("~/.ssh/id_ed25519.pub"));
    }

    #[test]
    fn updates_repository_local_identity() {
        let repository = TestRepository::new();

        set_repository_identity(&repository.path, "Morgan Lee", "morgan@example.test")
            .expect("update repository identity");

        let data = snapshot(&repository.path).expect("snapshot updated identity");
        assert_eq!(data.identity.name.as_deref(), Some("Morgan Lee"));
        assert_eq!(data.identity.email.as_deref(), Some("morgan@example.test"));
    }

    #[test]
    fn rejects_invalid_repository_identity_without_changing_configuration() {
        let repository = TestRepository::new();

        let error = set_repository_identity(
            &repository.path,
            "Khronos Tester\nAnother Author",
            "other@example.test",
        )
        .expect_err("reject multiline identity");

        assert_eq!(error.kind, "invalidIdentityName");
        let data = snapshot(&repository.path).expect("snapshot preserved identity");
        assert_eq!(data.identity.name.as_deref(), Some("Khronos Tester"));
        assert_eq!(data.identity.email.as_deref(), Some("khronos@example.test"));
    }

    #[test]
    fn reports_a_missing_configured_signer_without_invoking_it() {
        let repository = TestRepository::new();
        repository.git(&["config", "gpg.format", "openpgp"]);
        repository.git(&[
            "config",
            "gpg.program",
            "/definitely/missing/git-khronos-signing-diagnostic",
        ]);
        repository.git(&["config", "user.signingKey", "A1B2C3D4"]);

        let diagnostic = signing_diagnostic(&repository.path).expect("diagnose missing signer");

        assert!(!diagnostic.available);
        assert_eq!(
            diagnostic.program,
            "/definitely/missing/git-khronos-signing-diagnostic"
        );
        assert!(diagnostic.key_configured);
        assert!(diagnostic.message.contains("was not found"));
    }

    #[cfg(unix)]
    #[test]
    fn reports_an_available_configured_signer() {
        let repository = TestRepository::new();
        repository.git(&["config", "gpg.format", "openpgp"]);
        repository.git(&["config", "gpg.program", "/bin/sh"]);

        let diagnostic = signing_diagnostic(&repository.path).expect("diagnose available signer");

        assert!(diagnostic.available);
        assert_eq!(diagnostic.program, "/bin/sh");
        assert!(!diagnostic.key_configured);
        assert!(diagnostic.message.contains("default signing key"));
    }

    #[test]
    fn starts_advances_and_resets_a_bisect_session() {
        let repository = TestRepository::new();
        for index in 0..4 {
            repository.write("bisect.txt", &format!("revision {index}\n"));
            stage_all(&repository.path).expect("stage bisect revision");
            commit(&repository.path, &format!("Bisect revision {index}"))
                .expect("commit bisect revision");
        }
        let bad_oid = snapshot(&repository.path)
            .expect("snapshot bad revision")
            .head_oid
            .expect("bad revision oid");
        let good_output = run_git(&repository.path, &["rev-parse", "HEAD~3"])
            .expect("resolve known-good revision");
        let good_oid = String::from_utf8_lossy(&good_output.stdout)
            .trim()
            .to_owned();

        start_bisect(&repository.path, &bad_oid, &good_oid).expect("start bisect session");
        let progress = snapshot(&repository.path).expect("snapshot active bisect");
        assert!(progress.status.bisect_in_progress);
        let candidate = progress.status.bisect_candidate.expect("bisect candidate");
        mark_bisect(&repository.path, "good", &candidate).expect("mark current revision good");
        reset_bisect(&repository.path).expect("reset bisect session");
        let reset = snapshot(&repository.path).expect("snapshot reset bisect");
        assert!(!reset.status.bisect_in_progress);
        assert_eq!(reset.head_oid.as_deref(), Some(bad_oid.as_str()));
    }

    #[test]
    fn completed_bisect_reports_the_native_result_instead_of_accepting_another_vote() {
        for (opts, term) in [
            (&[][..], "bad"),
            (
                &["--no-checkout", "--term-old=fast", "--term-new=slow"][..],
                "slow",
            ),
            (
                &["--no-checkout", "--term-old=fast", "--term-new='slow'"][..],
                "'slow'",
            ),
        ] {
            let repo = TestRepository::new();
            let path = &repo.path;
            repo.write("test.txt", "old\n");
            stage_all(path).unwrap();
            commit(path, "Base").unwrap();
            let good = reference_tip(path, "HEAD").unwrap();
            repo.write("test.txt", "new\n");
            stage_all(path).unwrap();
            commit(path, "First changed commit").unwrap();
            let bad = reference_tip(path, "HEAD").unwrap();
            let mut args = vec!["bisect", "start"];
            args.extend(opts);
            args.extend([bad.as_str(), good.as_str()]);
            repo.git(&args);
            let status = read_head_status(path).unwrap();
            assert!(status.bisect_in_progress);
            assert!(status.bisect_candidate.is_none());
            assert_eq!(
                status.bisect_result,
                Some(BisectResult::Found {
                    oid: bad.clone(),
                    term: term.into()
                })
            );
            let log = fs::read(path.join(".git/BISECT_LOG")).unwrap();
            let vote = BisectCandidate {
                oid: bad,
                no_checkout: !opts.is_empty(),
                first_parent: false,
                terms: None,
            };
            assert_eq!(
                mark_bisect(path, "good", &vote).unwrap_err().kind,
                "bisectResultAlreadyFound"
            );
            assert_eq!(fs::read(path.join(".git/BISECT_LOG")).unwrap(), log);

            repo.git(&["update-ref", "refs/bisect/foreign", vote.oid.as_str()]);
            let foreign = format!("# first foreign commit: [{}] Wrong result term\n", vote.oid);
            fs::write(
                path.join(".git/BISECT_LOG"),
                [log.as_slice(), foreign.as_bytes()].concat(),
            )
            .unwrap();
            assert_eq!(
                mark_bisect(path, "good", &vote).unwrap_err().kind,
                "bisectResultUnverified"
            );
            repo.git(&["update-ref", "-d", "refs/bisect/foreign"]);

            let forged = format!("# first {term} commit: [{good}] Mismatched log record\n");
            fs::write(
                path.join(".git/BISECT_LOG"),
                [log.as_slice(), forged.as_bytes()].concat(),
            )
            .unwrap();
            let unverified = read_status(path).unwrap();
            assert!(
                unverified.bisect_in_progress
                    && unverified.bisect_result.is_none()
                    && unverified.bisect_candidate.is_none()
            );
            assert_eq!(
                mark_bisect(path, "good", &vote).unwrap_err().kind,
                "bisectResultUnverified"
            );
            #[cfg(unix)]
            {
                let entry = path.join(".git/BISECT_LOG");
                let elsewhere = path.join(".git/other-bisect-log");
                fs::remove_file(&entry).unwrap();
                fs::write(&elsewhere, &log).unwrap();
                std::os::unix::fs::symlink(&elsewhere, &entry).unwrap();
                assert_eq!(
                    mark_bisect(path, "good", &vote).unwrap_err().kind,
                    "bisectLogUnavailable"
                );
                fs::remove_file(entry).unwrap();
            }
            fs::write(path.join(".git/BISECT_LOG"), log).unwrap();
            reset_bisect(path).unwrap();
            assert!(read_head_status(path).unwrap().bisect_result.is_none());
        }
    }

    #[test]
    fn bisect_skip_records_an_inconclusive_result_and_keeps_reset_available() {
        for (options, term) in [
            (&[][..], "bad"),
            (&["--no-checkout"][..], "bad"),
            (
                &["--no-checkout", "--term-old=fast", "--term-new=slow"][..],
                "slow",
            ),
        ] {
            let repo = TestRepository::new();
            let path = &repo.path;
            let mut commits = Vec::new();
            for point in 1..=5 {
                repo.write("test.txt", &format!("Point {point}\n"));
                stage_all(path).unwrap();
                commit(path, &format!("Point {point}")).unwrap();
                commits.push(reference_tip(path, "HEAD").unwrap());
            }
            let mut args = vec!["bisect", "start"];
            args.extend(options);
            args.extend([commits[4].as_str(), commits[0].as_str()]);
            repo.git(&args);
            let mut skipped = HashSet::new();
            let mut last = None;
            for _ in 0..3 {
                let candidate = read_head_status(path).unwrap().bisect_candidate.unwrap();
                assert_eq!(candidate.no_checkout, !options.is_empty());
                mark_bisect(path, "skip", &candidate)
                    .expect("record skip even when Git ends bisect");
                assert!(
                    bisect_ref_matches(path, &format!("skip-{}", candidate.oid), &candidate.oid)
                        .unwrap()
                );
                assert!(skipped.insert(candidate.oid.clone()));
                last = Some(candidate);
            }

            let status = read_head_status(path).unwrap();
            assert!(status.bisect_in_progress && status.bisect_candidate.is_none());
            let Some(BisectResult::Ambiguous {
                possible_oids,
                term: observed,
            }) = status.bisect_result
            else {
                panic!("expected several possible commits");
            };
            assert_eq!(observed, term);
            assert_eq!(
                possible_oids.iter().collect::<HashSet<_>>(),
                commits[1..].iter().collect()
            );
            assert_eq!(
                read_status(path).unwrap().bisect_result,
                Some(BisectResult::Ambiguous {
                    possible_oids,
                    term: term.into()
                })
            );

            let log_path = path.join(".git/BISECT_LOG");
            let log = fs::read(&log_path).unwrap();
            let last = last.unwrap();
            assert_eq!(
                mark_bisect(path, "skip", &last).unwrap_err().kind,
                "bisectResultAmbiguous"
            );
            assert_eq!(fs::read(&log_path).unwrap(), log);

            // A complete-looking result that names an unrelated commit is not
            // accepted; no candidate should be invented from HEAD either.
            let forged = format!(
                "# possible first {term} commit: [{}] Unrelated\n",
                commits[0]
            );
            fs::write(&log_path, [log.as_slice(), forged.as_bytes()].concat()).unwrap();
            let unverified = read_status(path).unwrap();
            assert!(
                unverified.bisect_in_progress
                    && unverified.bisect_result.is_none()
                    && unverified.bisect_candidate.is_none()
            );
            assert_eq!(
                mark_bisect(path, "skip", &last).unwrap_err().kind,
                "bisectResultUnverified"
            );

            fs::write(&log_path, log).unwrap();
            reset_bisect(path).unwrap();
            assert_eq!(reference_tip(path, "HEAD").unwrap(), commits[4]);
            let reset = read_head_status(path).unwrap();
            assert!(!reset.bisect_in_progress && reset.bisect_result.is_none());
        }
    }

    #[test]
    fn a_good_bisect_vote_can_end_the_search_with_skipped_possibilities() {
        let repo = TestRepository::new();
        let path = &repo.path;
        let mut commits = Vec::new();
        for point in 1..=4 {
            repo.write("test.txt", &format!("Point {point}\n"));
            stage_all(path).unwrap();
            commit(path, &format!("Point {point}")).unwrap();
            commits.push(reference_tip(path, "HEAD").unwrap());
        }
        repo.git(&[
            "bisect",
            "start",
            "--no-checkout",
            "--term-old=fast",
            "--term-new=slow",
            &commits[3],
            &commits[0],
        ]);
        repo.git(&["bisect", "skip", &commits[2]]);
        let candidate = read_head_status(path).unwrap().bisect_candidate.unwrap();
        assert_eq!(candidate.oid, commits[1]);
        mark_bisect(path, "good", &candidate).expect("accept the recorded good vote");
        assert!(
            bisect_ref_matches(path, &format!("fast-{}", candidate.oid), &candidate.oid).unwrap()
        );
        let Some(BisectResult::Ambiguous {
            possible_oids,
            term,
        }) = read_head_status(path).unwrap().bisect_result
        else {
            panic!("expected the skipped commit and the bad boundary");
        };
        assert_eq!(term, "slow");
        assert_eq!(
            possible_oids.iter().collect::<HashSet<_>>(),
            commits[2..].iter().collect()
        );
    }

    #[test]
    fn bisect_votes_use_reviewed_native_terms_for_both_boundaries() {
        for (old, new) in [("old", "new"), ("fast/path", "slow"), ("--help", "fixed")] {
            let repo = TestRepository::new();
            let path = &repo.path;
            let mut commits = Vec::new();
            for point in 1..=7 {
                repo.write("test.txt", &format!("Point {point}\n"));
                stage_all(path).unwrap();
                commit(path, &format!("Point {point}")).unwrap();
                commits.push(reference_tip(path, "HEAD").unwrap());
            }
            let opts = [format!("--term-old={old}"), format!("--term-new={new}")];
            repo.git(&[
                "bisect",
                "start",
                "--no-checkout",
                &opts[0],
                &opts[1],
                &commits[6],
                &commits[0],
            ]);
            let terms = Some(BisectTerms {
                old: old.into(),
                new: new.into(),
            });
            let first = read_head_status(path).unwrap().bisect_candidate.unwrap();
            assert_eq!(first.terms, terms);
            if old.starts_with('-') && scripted_bisect(path).unwrap() {
                let log = fs::read(path.join(".git/BISECT_LOG")).unwrap();
                assert_eq!(
                    mark_bisect(path, "good", &first).unwrap_err().kind,
                    "bisectOptionTermUnsupported"
                );
                assert_eq!(read_status(path).unwrap().bisect_candidate, Some(first));
                assert_eq!(fs::read(path.join(".git/BISECT_LOG")).unwrap(), log);
                assert_eq!(reference_tip(path, "HEAD").unwrap(), commits[6]);
                continue;
            }
            mark_bisect(path, "good", &first).unwrap();
            assert!(bisect_ref_matches(path, &format!("{old}-{}", first.oid), &first.oid).unwrap());
            let second = read_status(path).unwrap().bisect_candidate.unwrap();
            assert_eq!(second.terms, terms);
            assert_ne!(first.oid, second.oid);
            mark_bisect(path, "bad", &second).unwrap();
            assert!(bisect_ref_matches(path, new, &second.oid).unwrap());
            assert_eq!(reference_tip(path, "HEAD").unwrap(), commits[6]);
        }
    }

    #[test]
    fn unchanged_bisect_candidate_cannot_use_replaced_or_unverified_terms() {
        let repo = TestRepository::new();
        let path = &repo.path;
        repo.git(&["commit", "--allow-empty", "-m", "Base"]);
        let good = reference_tip(path, "HEAD").unwrap();
        for step in 1..=5 {
            repo.git(&["commit", "--allow-empty", "-m", &format!("Point {step}")]);
        }
        let bad = reference_tip(path, "HEAD").unwrap();
        repo.git(&[
            "bisect",
            "start",
            "--no-checkout",
            "--term-old=fast",
            "--term-new=slow",
            &bad,
            &good,
        ]);
        let first = read_head_status(path).unwrap().bisect_candidate.unwrap();

        reset_bisect(path).unwrap();
        // Reuse both words, but reverse their meanings in Git's new session.
        repo.git(&[
            "bisect",
            "start",
            "--no-checkout",
            "--term-old=slow",
            "--term-new=fast",
            &bad,
            &good,
        ]);
        let current = read_head_status(path).unwrap().bisect_candidate.unwrap();
        assert_eq!(first.oid, current.oid);
        let log = fs::read(path.join(".git/BISECT_LOG")).unwrap();
        let refs = || {
            run_git(path, &["for-each-ref", "refs/bisect/"])
                .unwrap()
                .stdout
        };
        let reviewed_refs = refs();
        assert_eq!(
            mark_bisect(path, "good", &first).unwrap_err().kind,
            "staleBisectCandidate"
        );
        assert_eq!(refs(), reviewed_refs);

        // A damaged terms file must not dispatch a built-in bisect command.
        for terms in ["fast\nrun\n", "fast\nreset\n", "skip\nslow\n"] {
            fs::write(path.join(".git/BISECT_TERMS"), terms).unwrap();
            let damaged = read_head_status(path).unwrap();
            assert!(damaged.bisect_in_progress && damaged.bisect_candidate.is_none());
            assert_eq!(
                mark_bisect(path, "good", &current).unwrap_err().kind,
                "bisectTermsUnavailable"
            );
            assert_eq!(fs::read(path.join(".git/BISECT_LOG")).unwrap(), log);
            assert_eq!(refs(), reviewed_refs);
        }
    }

    #[test]
    fn bisect_rechecks_and_explicitly_votes_for_the_current_native_candidate() {
        for no_checkout in [false, true] {
            let repo = TestRepository::new();
            let path = &repo.path;
            for number in 0..12 {
                repo.write("test.txt", &format!("step {number}\n"));
                stage_all(path).unwrap();
                commit(path, "Step").unwrap();
            }
            let original = reference_tip(path, "HEAD").unwrap();
            let good = reference_tip(path, "HEAD~11").unwrap();
            let mut args = vec!["bisect", "start"];
            if no_checkout {
                args.push("--no-checkout");
            } else {
                repo.git(&["tag", "BISECT_HEAD", &good]);
            }
            args.extend([original.as_str(), good.as_str()]);
            repo.git(&args);
            let first = read_status(path).unwrap().bisect_candidate.unwrap();
            assert_eq!(first.no_checkout, no_checkout);
            let expected_ref = if no_checkout { "BISECT_HEAD" } else { "HEAD" };
            assert_eq!(
                reference_tip(path, expected_ref).as_deref(),
                Some(first.oid.as_str())
            );
            repo.git(&["bisect", "good", &first.oid]);
            let next = read_status(path).unwrap().bisect_candidate.unwrap();
            assert_ne!(next.oid, first.oid);
            let before_head = reference_tip(path, "HEAD");
            let index = fs::read(path.join(".git/index")).unwrap();
            let log = fs::read(path.join(".git/BISECT_LOG")).unwrap();
            assert_eq!(
                mark_bisect(path, "bad", &first).unwrap_err().kind,
                "staleBisectCandidate"
            );
            assert_eq!(fs::read(path.join(".git/BISECT_LOG")).unwrap(), log);
            assert_eq!(fs::read(path.join(".git/index")).unwrap(), index);
            assert_eq!(reference_tip(path, "HEAD"), before_head);
            assert_eq!(
                read_status(path).unwrap().bisect_candidate,
                Some(next.clone())
            );

            mark_bisect(path, "good", &next).unwrap();
            assert_eq!(
                reference_tip(path, &format!("refs/bisect/good-{}", next.oid)).as_deref(),
                Some(next.oid.as_str())
            );
            if no_checkout {
                assert_eq!(
                    reference_tip(path, "HEAD").as_deref(),
                    Some(original.as_str())
                );
                assert_eq!(fs::read(path.join(".git/index")).unwrap(), index);
            }
            reset_bisect(path).unwrap();
            assert!(read_status(path).unwrap().bisect_candidate.is_none());
        }
    }

    #[test]
    fn bisect_start_review_rechecks_both_branch_identity_and_bad_tip() {
        let repo = TestRepository::new();
        let path = &repo.path;
        repo.write("test.txt", "known good\n");
        stage_all(path).unwrap();
        commit(path, "Known good").unwrap();
        let good_oid = reference_tip(path, "HEAD").unwrap();
        for number in 0..4 {
            repo.write("test.txt", &format!("step {number}\n"));
            stage_all(path).unwrap();
            commit(path, "Step").unwrap();
        }
        let mut review = BisectStartReview {
            bad_oid: reference_tip(path, "HEAD").unwrap(),
            good_oid,
            branch: Some("main".into()),
            no_checkout: false,
            first_parent: false,
        };
        repo.git(&["switch", "-c", "same-tip"]);
        for moved_head in [false, true] {
            if moved_head {
                repo.git(&["switch", "main"]);
                repo.git(&["commit", "--allow-empty", "-m", "Moved HEAD"]);
            }
            let actual = reference_tip(path, "HEAD");
            let index = fs::read(path.join(".git/index")).unwrap();
            let error = start_reviewed_bisect(path, &review).unwrap_err();
            assert_eq!(error.kind, "staleBisectStart");
            assert_eq!(reference_tip(path, "HEAD"), actual);
            assert_eq!(fs::read(path.join(".git/index")).unwrap(), index);
            assert!(!path.join(".git/BISECT_START").exists());
            assert!(
                run_git(path, &["for-each-ref", "refs/bisect"])
                    .unwrap()
                    .stdout
                    .is_empty()
            );
        }
        review.bad_oid = reference_tip(path, "HEAD").unwrap();
        start_reviewed_bisect(path, &review).unwrap();
        assert!(repository_operation_state(path).unwrap().bisect);
        reset_bisect(path).unwrap();
        assert_eq!(
            reference_tip(path, "HEAD").as_deref(),
            Some(review.bad_oid.as_str())
        );
        assert_eq!(read_status(path).unwrap().branch.as_deref(), Some("main"));
    }

    #[test]
    fn reviewed_no_checkout_bisect_can_search_while_local_files_are_dirty() {
        let repo = TestRepository::new();
        let path = &repo.path;
        repo.write("test.txt", "0\n");
        stage_all(path).unwrap();
        commit(path, "Known good").unwrap();
        let good = reference_tip(path, "HEAD").unwrap();
        for step in 1..6 {
            repo.write("test.txt", &format!("{step}\n"));
            repo.write("candidate-settings.local", &format!("settings {step}\n"));
            stage_all(path).unwrap();
            commit(path, "Bisect step with tracked settings").unwrap();
        }
        repo.git(&["rm", "candidate-settings.local"]);
        commit(path, "Do not track local settings at the current tip").unwrap();

        repo.write("staged.txt", "index bytes\n");
        repo.git(&["add", "staged.txt"]);
        repo.write("staged.txt", "different working bytes\n");
        repo.write("untracked.txt", "local\n");
        repo.write(".git/info/exclude", "/candidate-settings.local\n");
        repo.write("candidate-settings.local", "only ignored copy\n");

        let bad = reference_tip(path, "HEAD").unwrap();
        let mut review = BisectStartReview {
            bad_oid: bad.clone(),
            good_oid: good,
            branch: Some("main".into()),
            no_checkout: false,
            first_parent: false,
        };
        let index = fs::read(path.join(".git/index")).unwrap();
        let assert_checkout_unchanged = || {
            assert_eq!(reference_tip(path, "HEAD").as_deref(), Some(bad.as_str()));
            assert_eq!(
                read_head_status(path).unwrap().branch.as_deref(),
                Some("main")
            );
            assert_eq!(fs::read(path.join(".git/index")).unwrap(), index);
            for (file, expected) in [
                ("staged.txt", "different working bytes\n"),
                ("untracked.txt", "local\n"),
                ("candidate-settings.local", "only ignored copy\n"),
                ("test.txt", "5\n"),
            ] {
                assert_eq!(fs::read_to_string(path.join(file)).unwrap(), expected);
            }
        };
        assert_eq!(
            start_reviewed_bisect(path, &review).unwrap_err().kind,
            "workingTreeNotClean"
        );
        assert!(!path.join(".git/BISECT_START").exists());
        assert_checkout_unchanged();

        review.no_checkout = true;
        review.branch = Some("same-tip".into());
        assert_eq!(
            start_reviewed_bisect(path, &review).unwrap_err().kind,
            "staleBisectStart"
        );
        assert!(!path.join(".git/BISECT_START").exists());
        review.branch = Some("main".into());
        start_reviewed_bisect(path, &review).unwrap();
        let candidate = read_head_status(path).unwrap().bisect_candidate.unwrap();
        assert!(candidate.no_checkout && candidate.oid != bad);
        let historical_file = format!("{}:candidate-settings.local", candidate.oid);
        assert!(
            run_git(path, &["cat-file", "-e", &historical_file])
                .unwrap()
                .status
                .success()
        );
        assert_checkout_unchanged();
        mark_bisect(path, "good", &candidate).unwrap();
        assert_checkout_unchanged();
        reset_bisect(path).unwrap();
        assert!(!path.join(".git/BISECT_START").exists());
        assert_checkout_unchanged();
    }

    #[test]
    fn bisect_start_preserves_ignored_paths_and_allows_no_checkout() {
        let repo = TestRepository::new();
        let path = &repo.path;
        let ignored = "settings[1].local";
        fs::create_dir(path.join("work")).unwrap();
        let mut commits = Vec::new();
        for point in 0..7 {
            repo.write("step", &format!("{point}\n"));
            repo.write("work/used.txt", "tracked sibling\n");
            if point == 0 {
                repo.write("before-good.local", "old tracked content\n");
            } else if point == 1 {
                fs::remove_file(path.join("before-good.local")).unwrap();
            } else if point == 3 {
                repo.write(ignored, "historical configuration\n");
            } else if point == 5 {
                fs::remove_file(path.join(ignored)).unwrap();
            }
            stage_all(path).unwrap();
            commit(path, &format!("Point {point}")).unwrap();
            commits.push(reference_tip(path, "HEAD").unwrap());
        }
        let good = &commits[1];
        let bad = &commits[6];
        repo.write(".git/info/exclude", "*.local\n");
        repo.write(ignored, "only ignored copy\n");
        repo.write("before-good.local", "outside the searched history\n");
        repo.write(
            "work/unrelated.local",
            "ignored sibling of a tracked file\n",
        );
        let index = fs::read(path.join(".git/index")).unwrap();
        let assert_preserved = || {
            assert_eq!(reference_tip(path, "HEAD").as_deref(), Some(bad.as_str()));
            assert_eq!(fs::read(path.join(".git/index")).unwrap(), index);
            assert_eq!(
                fs::read_to_string(path.join(ignored)).unwrap(),
                "only ignored copy\n"
            );
        };

        let error = start_bisect(path, bad, good).unwrap_err();
        assert_eq!(error.kind, "bisectStartLocalPathObstruction");
        assert!(error.message.contains(ignored));
        assert!(!path.join(".git/BISECT_START").exists());
        assert!(
            run_git(path, &["for-each-ref", "refs/bisect/"])
                .unwrap()
                .stdout
                .is_empty()
        );
        assert_preserved();

        start_reviewed_bisect(
            path,
            &BisectStartReview {
                bad_oid: bad.clone(),
                good_oid: good.clone(),
                branch: Some("main".into()),
                no_checkout: true,
                first_parent: false,
            },
        )
        .unwrap();
        assert!(
            read_head_status(path)
                .unwrap()
                .bisect_candidate
                .unwrap()
                .no_checkout
        );
        assert_preserved();
        reset_bisect(path).unwrap();
        fs::rename(path.join(ignored), path.join("saved.local")).unwrap();
        start_bisect(path, bad, good).unwrap();
        assert_ne!(reference_tip(path, "HEAD").as_deref(), Some(bad.as_str()));
        assert_eq!(
            fs::read_to_string(path.join("saved.local")).unwrap(),
            "only ignored copy\n"
        );
        reset_bisect(path).unwrap();
    }

    #[test]
    fn bisect_start_checks_merge_bases_outside_the_ordinary_range() {
        let repo = TestRepository::new();
        let path = &repo.path;
        repo.write("local-settings", "tracked at the merge base\n");
        stage_all(path).unwrap();
        commit(path, "Merge base").unwrap();
        repo.git(&["switch", "-c", "old-side"]);
        repo.git(&["commit", "--allow-empty", "-m", "Known good on other side"]);
        let good = reference_tip(path, "HEAD").unwrap();
        repo.git(&["switch", "main"]);
        repo.git(&["rm", "local-settings"]);
        commit(path, "Known bad on main").unwrap();
        let bad = reference_tip(path, "HEAD").unwrap();
        repo.write(".git/info/exclude", "/local-settings\n");
        repo.write("local-settings", "only ignored copy\n");

        assert_eq!(
            start_bisect(path, &bad, &good).unwrap_err().kind,
            "bisectStartLocalPathObstruction"
        );
        let first_parent = BisectStartReview {
            bad_oid: bad.clone(),
            good_oid: good,
            branch: Some("main".into()),
            no_checkout: false,
            first_parent: true,
        };
        assert_eq!(
            start_reviewed_bisect(path, &first_parent).unwrap_err().kind,
            "bisectStartLocalPathObstruction"
        );
        assert!(!path.join(".git/BISECT_START").exists());
        assert_eq!(reference_tip(path, "HEAD").as_deref(), Some(bad.as_str()));
        assert_eq!(
            fs::read_to_string(path.join("local-settings")).unwrap(),
            "only ignored copy\n"
        );
    }

    #[test]
    fn bisect_vote_refuses_an_ignored_obstruction_before_writing_the_custom_vote() {
        let repo = TestRepository::new();
        let path = &repo.path;
        let mut commits = Vec::new();
        for point in 0..7 {
            repo.write("step", &format!("{point}\n"));
            if point == 5 {
                fs::create_dir(path.join("settings")).unwrap();
                repo.write("settings/remote", "historical configuration\n");
            } else if point == 6 {
                fs::remove_file(path.join("settings/remote")).unwrap();
                fs::remove_dir(path.join("settings")).unwrap();
            }
            stage_all(path).unwrap();
            commit(path, &format!("Point {point}")).unwrap();
            commits.push(reference_tip(path, "HEAD").unwrap());
        }
        repo.git(&[
            "bisect",
            "start",
            "--term-old=fast",
            "--term-new=slow",
            &commits[6],
            &commits[0],
        ]);
        let candidate = read_head_status(path).unwrap().bisect_candidate.unwrap();
        assert!(!candidate.no_checkout && candidate.oid == commits[3]);
        repo.write(".git/info/exclude", "/settings\n/saved.local\n");
        repo.write(
            "settings",
            "ignored file in place of a candidate directory\n",
        );

        let log = fs::read(path.join(".git/BISECT_LOG")).unwrap();
        let index = fs::read(path.join(".git/index")).unwrap();
        let refs = || {
            run_git(path, &["for-each-ref", "refs/bisect/"])
                .unwrap()
                .stdout
        };
        let before = refs();
        let error = mark_bisect(path, "good", &candidate).unwrap_err();
        assert_eq!(error.kind, "bisectVoteLocalPathObstruction");
        assert!(error.message.contains("'settings'"));
        assert_eq!(refs(), before);
        assert_eq!(fs::read(path.join(".git/BISECT_LOG")).unwrap(), log);
        assert_eq!(fs::read(path.join(".git/index")).unwrap(), index);
        assert_eq!(
            reference_tip(path, "HEAD").as_deref(),
            Some(candidate.oid.as_str())
        );
        assert_eq!(
            fs::read_to_string(path.join("settings")).unwrap(),
            "ignored file in place of a candidate directory\n"
        );

        fs::rename(path.join("settings"), path.join("saved.local")).unwrap();
        mark_bisect(path, "good", &candidate).unwrap();
        assert!(
            bisect_ref_matches(path, &format!("fast-{}", candidate.oid), &candidate.oid).unwrap()
        );
        assert_ne!(
            reference_tip(path, "HEAD").as_deref(),
            Some(candidate.oid.as_str())
        );
        reset_bisect(path).unwrap();
    }

    #[test]
    fn bisect_over_the_tree_scan_limit_allows_unrelated_ignored_paths_but_checks_every_merge_parent()
     {
        let repo = TestRepository::new();
        let path = &repo.path;
        let mut history = String::new();
        for index in 0..1030 {
            history.push_str(&format!(
                "commit refs/heads/main\nmark :{}\ncommitter Test <test@example.test> 1700000000 +0000\ndata 4\nstep\n",
                index + 1,
            ));
            if index > 0 {
                history.push_str(&format!("from :{index}\n"));
            }
            history.push('\n');
        }
        run_git_with_input(
            path,
            &["fast-import", "--quiet"],
            history.as_bytes(),
            "create bounded bisect fixture",
        )
        .unwrap();
        let good = reference_tip(path, "HEAD~1029").unwrap();
        let obstacle = "settings[1].local";
        // Only a merge's non-first parent contains this path, as a Git link.
        // This detects history simplification or submodule diff settings
        // incorrectly turning an unsafe scan into an empty success.
        repo.git(&["switch", "-c", "old-side", &good]);
        repo.git(&[
            "update-index",
            "--add",
            "--cacheinfo",
            &format!("160000,{good},{obstacle}"),
        ]);
        commit(path, "Record a Git link on the side").unwrap();
        repo.git(&["switch", "main"]);
        repo.git(&[
            "merge",
            "--no-ff",
            "-s",
            "ours",
            "-m",
            "Keep the first-parent tree",
            "old-side",
        ]);
        repo.git(&["config", "diff.ignoreSubmodules", "all"]);
        let bad = reference_tip(path, "HEAD").unwrap();
        repo.write(".git/info/exclude", "*.local\n");
        repo.write("build[unused].local", "unrelated ignored contents\n");

        start_bisect(path, &bad, &good).unwrap();
        let candidate = read_head_status(path).unwrap().bisect_candidate.unwrap();
        assert!(!candidate.no_checkout);
        mark_bisect(path, "skip", &candidate).unwrap();
        reset_bisect(path).unwrap();
        assert_eq!(
            fs::read_to_string(path.join("build[unused].local")).unwrap(),
            "unrelated ignored contents\n"
        );

        repo.write(obstacle, "only ignored copy\n");
        let error = start_bisect(path, &bad, &good).unwrap_err();
        assert_eq!(error.kind, "bisectStartIgnoredPathsUnverified");
        assert!(!path.join(".git/BISECT_START").exists());

        // The same side-only path is irrelevant to an explicit mainline walk.
        start_reviewed_bisect(
            path,
            &BisectStartReview {
                bad_oid: bad.clone(),
                good_oid: good.clone(),
                branch: Some("main".into()),
                no_checkout: false,
                first_parent: true,
            },
        )
        .unwrap();
        let first_parent = read_head_status(path).unwrap().bisect_candidate.unwrap();
        assert!(first_parent.first_parent && !first_parent.no_checkout);
        mark_bisect(path, "skip", &first_parent).unwrap();
        reset_bisect(path).unwrap();
        assert_eq!(
            fs::read_to_string(path.join(obstacle)).unwrap(),
            "only ignored copy\n"
        );

        start_reviewed_bisect(
            path,
            &BisectStartReview {
                bad_oid: bad.clone(),
                good_oid: good,
                branch: Some("main".into()),
                no_checkout: true,
                first_parent: false,
            },
        )
        .unwrap();
        assert!(
            read_head_status(path)
                .unwrap()
                .bisect_candidate
                .unwrap()
                .no_checkout
        );
        reset_bisect(path).unwrap();
        assert_eq!(reference_tip(path, "HEAD").unwrap(), bad);
        assert_eq!(
            fs::read_to_string(path.join(obstacle)).unwrap(),
            "only ignored copy\n"
        );
    }

    #[test]
    fn bisect_first_parent_finds_the_merge_without_testing_ignored_side_paths() {
        let repo = TestRepository::new();
        let path = &repo.path;
        repo.git(&["commit", "--allow-empty", "-m", "Known good"]);
        let good = reference_tip(path, "HEAD").unwrap();
        repo.git(&["branch", "topic"]);
        repo.git(&["commit", "--allow-empty", "-m", "Main before integration"]);
        repo.git(&["switch", "topic"]);
        for point in 1..=5 {
            repo.write(
                "settings.local",
                &format!("Tracked on the side only: {point}\n"),
            );
            stage_all(path).unwrap();
            commit(path, "Side-branch commit").unwrap();
        }
        repo.git(&["switch", "main"]);
        repo.git(&[
            "merge",
            "--no-ff",
            "-s",
            "ours",
            "-m",
            "Integrate the branch",
            "topic",
        ]);
        let integration = reference_tip(path, "HEAD").unwrap();
        for _ in 0..3 {
            repo.git(&["commit", "--allow-empty", "-m", "Main after integration"]);
        }
        let bad = reference_tip(path, "HEAD").unwrap();
        repo.write(".git/info/exclude", "/settings.local\n");
        repo.write("settings.local", "only ignored copy\n");

        assert_eq!(
            start_bisect(path, &bad, &good).unwrap_err().kind,
            "bisectStartLocalPathObstruction"
        );
        assert!(!path.join(".git/BISECT_START").exists());
        let primary_line = run_git(path, &["rev-list", "--first-parent", &bad]).unwrap();
        assert!(primary_line.status.success());
        let primary_line = String::from_utf8(primary_line.stdout).unwrap();
        for no_checkout in [false, true] {
            start_reviewed_bisect(
                path,
                &BisectStartReview {
                    bad_oid: bad.clone(),
                    good_oid: good.clone(),
                    branch: Some("main".into()),
                    no_checkout,
                    first_parent: true,
                },
            )
            .unwrap();
            let status = read_head_status(path).unwrap();
            let marker = path.join(".git/BISECT_FIRST_PARENT");
            let log = path.join(".git/BISECT_LOG");
            let original_log = fs::read(&log).unwrap();
            let mut old_review = status.bisect_candidate.unwrap();
            assert!(old_review.first_parent && old_review.no_checkout == no_checkout);
            old_review.first_parent = false;
            assert_eq!(
                mark_bisect(path, "good", &old_review).unwrap_err().kind,
                "staleBisectCandidate"
            );
            assert_eq!(fs::read(&log).unwrap(), original_log);
            fs::write(&marker, b"invalid\n").unwrap();
            assert!(read_head_status(path).unwrap().bisect_candidate.is_none());
            assert_eq!(
                mark_bisect(path, "good", &old_review).unwrap_err().kind,
                "bisectCandidateUnavailable"
            );
            assert_eq!(fs::read(&log).unwrap(), original_log);
            fs::write(&marker, b"\n").unwrap();

            let mut result = None;
            for _ in 0..5 {
                let status = read_head_status(path).unwrap();
                if status.bisect_result.is_some() {
                    result = status.bisect_result;
                    break;
                }
                let candidate = status.bisect_candidate.unwrap();
                assert!(candidate.first_parent && candidate.no_checkout == no_checkout);
                assert!(primary_line.lines().any(|oid| oid == candidate.oid));
                let has_merge = run_git(
                    path,
                    &["merge-base", "--is-ancestor", &integration, &candidate.oid],
                )
                .unwrap()
                .status
                .success();
                mark_bisect(path, if has_merge { "bad" } else { "good" }, &candidate).unwrap();
            }
            assert_eq!(
                result,
                Some(BisectResult::Found {
                    oid: integration.clone(),
                    term: "bad".into()
                })
            );
            if no_checkout {
                assert_eq!(reference_tip(path, "HEAD").unwrap(), bad);
            }
            reset_bisect(path).unwrap();
            assert!(!marker.exists());
            assert_eq!(reference_tip(path, "HEAD").unwrap(), bad);
            assert_eq!(
                fs::read_to_string(path.join("settings.local")).unwrap(),
                "only ignored copy\n"
            );
        }
    }

    #[test]
    fn bisect_checkout_preflight_respects_an_earlier_deadline_or_cancellation() {
        let repo = TestRepository::new();
        let path = &repo.path;
        repo.git(&["commit", "--allow-empty", "-m", "Known good"]);
        let good = reference_tip(path, "HEAD").unwrap();
        repo.git(&["commit", "--allow-empty", "-m", "Known bad"]);
        let bad = reference_tip(path, "HEAD").unwrap();
        repo.write(".git/info/exclude", "/settings.local\n");
        repo.write("settings.local", "only ignored copy\n");
        let preflight = || {
            merge_checkout_guard::ensure_bisect_start_preserves_ignored_files(
                path, &bad, &good, false,
            )
        };
        let expired = git_cancellation::inspect(Duration::ZERO, preflight).unwrap_err();
        assert_eq!(expired.kind, "bisectStartIgnoredPathsUnverified");
        let cancelled = CancellationToken::default();
        cancelled.cancel();
        let cancelled = git_cancellation::with(Some(&cancelled), preflight).unwrap_err();
        assert_eq!(cancelled.kind, "operationCancelled");
        assert!(!path.join(".git/BISECT_START").exists());
        assert_eq!(reference_tip(path, "HEAD").unwrap(), bad);
        assert_eq!(
            fs::read_to_string(path.join("settings.local")).unwrap(),
            "only ignored copy\n",
        );
    }

    #[test]
    fn bisect_reset_preserves_ignored_files_for_a_branch_or_detached_start() {
        for detached in [false, true] {
            let repository = TestRepository::new();
            let path = &repository.path;
            repository.write("tested.txt", "original\n");
            stage_all(path).unwrap();
            commit(path, "Known good").unwrap();
            let good = reference_tip(path, "HEAD").unwrap();
            for index in 0..4 {
                repository.write("tested.txt", &format!("step {index}\n"));
                stage_all(path).unwrap();
                commit(path, &format!("Step {index}")).unwrap();
            }
            repository.write("settings.local", "Tracked at original HEAD\n");
            stage_all(path).unwrap();
            commit(path, "Track local settings").unwrap();
            let original = reference_tip(path, "HEAD").unwrap();
            if detached {
                repository.git(&["switch", "--detach", &original]);
            } else {
                // Checkout resolves the original local branch, not this tag.
                repository.git(&["tag", "main", &good]);
            }
            start_bisect(path, &original, &good).unwrap();
            let candidate = reference_tip(path, "HEAD").unwrap();
            assert_ne!(candidate, original);
            assert!(!path.join("settings.local").exists());
            fs::write(
                path.join(".git/info/exclude"),
                "/settings.local\n/saved-settings\n",
            )
            .unwrap();
            repository.write("settings.local", "Local test configuration\n");
            let index = fs::read(path.join(".git/index")).unwrap();
            let marker = path.join(".git/BISECT_START");
            let state = fs::read(&marker).unwrap();
            let refs = run_git(path, &["show-ref"]).unwrap().stdout;

            fs::write(&marker, "not a checkout target\n").unwrap();
            assert_eq!(
                reset_bisect(path).unwrap_err().kind,
                "bisectResetIgnoredPathsUnverified"
            );
            assert_eq!(reference_tip(path, "HEAD").unwrap(), candidate);
            assert_eq!(fs::read(path.join(".git/index")).unwrap(), index);
            fs::write(&marker, &state).unwrap();
            let error = reset_bisect(path).unwrap_err();
            assert_eq!(error.kind, "bisectResetLocalPathObstruction", "{error:?}");
            assert!(error.message.contains("settings.local"));
            assert_eq!(reference_tip(path, "HEAD").unwrap(), candidate);
            assert_eq!(run_git(path, &["show-ref"]).unwrap().stdout, refs);
            assert_eq!(fs::read(path.join(".git/index")).unwrap(), index);
            assert_eq!(fs::read(marker).unwrap(), state);
            assert_eq!(
                fs::read(path.join("settings.local")).unwrap(),
                b"Local test configuration\n"
            );

            fs::rename(path.join("settings.local"), path.join("saved-settings")).unwrap();
            reset_bisect(path).unwrap();
            assert!(!repository_operation_state(path).unwrap().bisect);
            assert_eq!(reference_tip(path, "HEAD").unwrap(), original);
            assert_eq!(
                read_status(path).unwrap().branch.as_deref(),
                (!detached).then_some("main")
            );
            assert_eq!(
                fs::read(path.join("settings.local")).unwrap(),
                b"Tracked at original HEAD\n"
            );
            assert_eq!(
                fs::read(path.join("saved-settings")).unwrap(),
                b"Local test configuration\n"
            );
        }
    }

    #[test]
    fn no_checkout_bisect_reset_still_leaves_index_and_files_alone() {
        let repository = TestRepository::new();
        let path = &repository.path;
        repository.write("tested.txt", "original\n");
        stage_all(path).unwrap();
        commit(path, "Known good").unwrap();
        let good = reference_tip(path, "HEAD").unwrap();
        repository.write("settings.local", "Tracked settings\n");
        stage_all(path).unwrap();
        commit(path, "Track settings").unwrap();
        let original = reference_tip(path, "HEAD").unwrap();
        repository.git(&["bisect", "start", "--no-checkout", &original, &good]);
        repository.git(&["rm", "--cached", "--", "settings.local"]);
        fs::write(path.join(".git/info/exclude"), "/settings.local\n").unwrap();
        repository.write("settings.local", "Local test configuration\n");
        let index = fs::read(path.join(".git/index")).unwrap();
        reset_bisect(path).unwrap();
        assert!(!repository_operation_state(path).unwrap().bisect);
        assert_eq!(reference_tip(path, "HEAD").unwrap(), original);
        assert_eq!(fs::read(path.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read(path.join("settings.local")).unwrap(),
            b"Local test configuration\n"
        );
    }

    #[test]
    fn reads_the_effective_repository_identity() {
        let repository = TestRepository::new();
        let data = snapshot(&repository.path).expect("snapshot repository identity");

        assert_eq!(data.identity.name.as_deref(), Some("Khronos Tester"));
        assert_eq!(data.identity.email.as_deref(), Some("khronos@example.test"));
    }

    #[test]
    fn updates_only_the_head_message_and_preserves_the_index() {
        let repository = TestRepository::new();
        repository.write("committed.txt", "committed\n");
        stage_all(&repository.path).expect("stage initial file");
        commit(&repository.path, "Original message").expect("commit initial file");
        let original = snapshot(&repository.path)
            .expect("snapshot original commit")
            .head_oid
            .expect("original oid");

        repository.write("staged.txt", "keep staged\n");
        stage_all(&repository.path).expect("stage unrelated file");
        update_head_message(
            &repository.path,
            &original,
            Some("main"),
            "Updated message\n\nOnly rewrite the message.",
            false,
        )
        .expect("update head message");

        let updated = snapshot(&repository.path).expect("snapshot updated message");
        assert_ne!(updated.head_oid.as_deref(), Some(original.as_str()));
        assert_eq!(updated.commits[0].subject, "Updated message");
        assert_eq!(updated.status.staged, 1);
        let details = commit_details(&repository.path, &updated.commits[0].oid)
            .expect("inspect updated commit");
        assert!(details.files.iter().all(|file| file.path != "staged.txt"));
        assert_eq!(
            update_head_message(&repository.path, &original, Some("main"), "Stale", false)
                .expect_err("reject stale head")
                .kind,
            "staleCommit"
        );
        let recovery = operation_recoveries(&repository.path)
            .expect("list message-amendment recovery")
            .into_iter()
            .find(|record| record.label == "Before commit-message amendment")
            .expect("preserve the previous HEAD and staged changes");
        assert_eq!(recovery.head_oid, original);
        assert!(recovery.snapshot_oid.is_some());
        assert_eq!(
            read_status(&repository.path)
                .expect("read staged state")
                .staged,
            1
        );
    }

    #[test]
    fn edits_the_head_author_and_keeps_the_author_date() {
        let repository = TestRepository::new();
        repository.write("a.txt", "a\n");
        stage_all(&repository.path).unwrap();
        commit(
            &repository.path,
            "Head\n\nCo-authored-by: Bob <bob@example.test>",
        )
        .unwrap();
        let head = snapshot(&repository.path).unwrap().head_oid.unwrap();
        let date = repository.git_output(&["log", "-1", "--format=%ad", "--date=raw"]);
        let author = CommitAuthorInput {
            name: "Grace".into(),
            email: "grace@example.test".into(),
        };
        edit_commit(
            &repository.path,
            &head,
            Some("main"),
            &head,
            "Head",
            &author,
            false,
        )
        .unwrap();
        assert_eq!(
            repository
                .git_output(&["log", "-1", "--format=%an <%ae>|%B"])
                .trim(),
            "Grace <grace@example.test>|Head"
        );
        assert_eq!(
            repository.git_output(&["log", "-1", "--format=%ad", "--date=raw"]),
            date
        );
    }

    #[test]
    fn reviewed_commit_edits_reject_a_different_checkout_at_the_same_oid() {
        let repository = TestRepository::new();
        repository.git(&["commit", "--allow-empty", "-m", "Root"]);
        let head = repository
            .git_output(&["rev-parse", "HEAD"])
            .trim()
            .to_owned();
        repository.git(&["switch", "-c", "other"]);
        let author = CommitAuthorInput {
            name: "Ada".into(),
            email: "ada@example.test".into(),
        };
        assert_eq!(
            update_head_message(&repository.path, &head, Some("main"), "Refuse", false)
                .unwrap_err()
                .kind,
            "staleCommit"
        );
        assert_eq!(
            edit_commit(
                &repository.path,
                &head,
                None,
                &head,
                "Refuse",
                &author,
                false
            )
            .unwrap_err()
            .kind,
            "staleCommit"
        );
        assert_eq!(
            repository.git_output(&["symbolic-ref", "HEAD"]).trim(),
            "refs/heads/other"
        );
        for branch in ["main", "other"] {
            assert_eq!(repository.git_output(&["rev-parse", branch]).trim(), head);
        }
    }

    #[cfg(unix)]
    #[test]
    fn reviewed_ancestor_edit_does_not_retarget_after_building_commits() {
        use std::os::unix::fs::PermissionsExt;

        const MARKER: &str = "GIT_KHRONOS_REWRITE_CHECKOUT_MARKER";
        const REAL: &str = "GIT_KHRONOS_REWRITE_CHECKOUT_GIT";
        if let Some(marker) = std::env::var_os(MARKER) {
            let repository = TestRepository::new();
            repository.write("file", "root\n");
            repository.git(&["add", "file"]);
            repository.git(&["commit", "-m", "Root"]);
            let target = repository
                .git_output(&["rev-parse", "HEAD"])
                .trim()
                .to_owned();
            repository.write("file", "next\n");
            repository.git(&["commit", "-am", "Next"]);
            let head = repository
                .git_output(&["rev-parse", "HEAD"])
                .trim()
                .to_owned();
            repository.git(&["branch", "other"]);
            repository.write("file", "staged\n");
            repository.git(&["add", "file"]);
            repository.write("file", "working\n");
            let index = fs::read(repository.path.join(".git/index")).unwrap();
            let author = CommitAuthorInput {
                name: "Ada".into(),
                email: "ada@example.test".into(),
            };
            let error = edit_commit(
                &repository.path,
                &head,
                Some("main"),
                &target,
                "Refuse",
                &author,
                false,
            )
            .expect_err("a different symbolic HEAD must not receive the reviewed rewrite");
            assert_eq!(error.kind, "staleCommit");
            assert!(
                Path::new(&marker).exists(),
                "checkout fixture must run during commit-tree"
            );
            assert_eq!(
                repository.git_output(&["symbolic-ref", "HEAD"]).trim(),
                "refs/heads/other"
            );
            for branch in ["main", "other", "HEAD"] {
                assert_eq!(repository.git_output(&["rev-parse", branch]).trim(), head);
            }
            assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
            assert_eq!(
                fs::read(repository.path.join("file")).unwrap(),
                b"working\n"
            );
            return;
        }

        let fixture = TestRepository::new();
        let helper = fixture.path.join("git");
        fs::write(
            &helper,
            r#"#!/bin/sh
if [ "$3" = commit-tree ] && [ ! -f "$GIT_KHRONOS_REWRITE_CHECKOUT_MARKER" ]; then
    "$GIT_KHRONOS_REWRITE_CHECKOUT_GIT" "$@" || exit
    "$GIT_KHRONOS_REWRITE_CHECKOUT_GIT" -C "$2" symbolic-ref HEAD refs/heads/other || exit
    printf 'switched\n' >"$GIT_KHRONOS_REWRITE_CHECKOUT_MARKER"
    exit
fi
exec "$GIT_KHRONOS_REWRITE_CHECKOUT_GIT" "$@"
"#,
        )
        .unwrap();
        fs::set_permissions(&helper, fs::Permissions::from_mode(0o700)).unwrap();
        let original_path = std::env::var_os("PATH").unwrap_or_default();
        let real_git = std::env::split_paths(&original_path)
            .map(|entry| entry.join("git"))
            .find(|candidate| candidate.is_absolute() && candidate.is_file())
            .expect("Git must be available on PATH");
        let path = std::env::join_paths(
            std::iter::once(fixture.path.clone()).chain(std::env::split_paths(&original_path)),
        )
        .unwrap();
        let result = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "tests::reviewed_ancestor_edit_does_not_retarget_after_building_commits",
                "--nocapture",
            ])
            .env("PATH", path)
            .env(MARKER, fixture.path.join("checkout-switched"))
            .env(REAL, real_git)
            .output()
            .unwrap();
        assert!(
            result.status.success(),
            "{}\n{}",
            String::from_utf8_lossy(&result.stdout),
            String::from_utf8_lossy(&result.stderr),
        );
    }

    #[test]
    fn removes_a_co_author_from_an_older_commit_and_preserves_later_history() {
        let repository = TestRepository::new();
        repository.write("a.txt", "a\n");
        stage_all(&repository.path).unwrap();
        commit(&repository.path, "Root").unwrap();
        repository.write("a.txt", "b\n");
        stage_all(&repository.path).unwrap();
        commit(
            &repository.path,
            "Target\n\nBody\n\nCo-authored-by: Bob <bob@example.test>",
        )
        .unwrap();
        let target = snapshot(&repository.path).unwrap().head_oid.unwrap();
        repository.git(&["switch", "-q", "-c", "side"]);
        repository.write("side.txt", "side\n");
        stage_all(&repository.path).unwrap();
        commit(&repository.path, "Side").unwrap();
        repository.git(&["switch", "-q", "-"]);
        repository.write("c.txt", "c\n");
        stage_all(&repository.path).unwrap();
        repository.git(&[
            "-c",
            "user.name=Later",
            "-c",
            "user.email=later@example.test",
            "commit",
            "-q",
            "-m",
            "Later\n\nKeep me",
        ]);
        repository.git(&["merge", "-q", "--no-ff", "-m", "Merge side", "side"]);
        // Rewriting changes committer timestamps. Compare by position in
        // the merge, not Git's time-dependent ordering of sibling commits.
        let history = || {
            assert_eq!(
                repository
                    .git_output(&["rev-list", "--count", "HEAD"])
                    .trim(),
                "5"
            );
            assert_eq!(
                repository.git_output(&["rev-parse", "HEAD^1^"]),
                repository.git_output(&["rev-parse", "HEAD^2^"])
            );
            repository.git_output(&[
                "log",
                "--no-walk=unsorted",
                "--format=%T %an %ad %s",
                "--date=raw",
                "HEAD",
                "HEAD^1",
                "HEAD^2",
                "HEAD~2",
                "HEAD~3",
            ])
        };
        let before_trees = history();
        let head = snapshot(&repository.path).unwrap().head_oid.unwrap();
        repository.write("dirty.txt", "untracked\n");
        repository.write("a.txt", "modified\n");
        repository.git(&["add", "a.txt"]);
        let status = repository.git_output(&["status", "--porcelain"]);
        let original = repository.git_output(&["log", "-1", "--format=%an|%ae", &target]);
        let (name, email) = original.trim().split_once('|').unwrap();
        let author = CommitAuthorInput {
            name: name.into(),
            email: email.into(),
        };

        edit_commit(
            &repository.path,
            &head,
            Some("main"),
            &target,
            "Target\n\nBody\n",
            &author,
            false,
        )
        .unwrap();

        let after_trees = history();
        assert_eq!(after_trees, before_trees);
        assert_eq!(
            repository
                .git_output(&["log", "-1", "--format=%B", "HEAD^2~1"])
                .trim(),
            "Target\n\nBody"
        );
        assert_eq!(
            repository
                .git_output(&["log", "-1", "--format=%B", "HEAD^1"])
                .trim(),
            "Later\n\nKeep me"
        );
        assert_eq!(
            repository
                .git_output(&["log", "-1", "--format=%an", "HEAD^1"])
                .trim(),
            "Later"
        );
        assert_ne!(
            repository.git_output(&["rev-parse", "side"]),
            repository.git_output(&["rev-parse", "HEAD^2"])
        );
        assert_eq!(repository.git_output(&["status", "--porcelain"]), status);
        assert!(
            repository
                .git_output(&["log", "--format=%B"])
                .find("Co-authored-by")
                .is_none()
        );
        assert_eq!(
            repository
                .git_output(&["rev-parse", "--abbrev-ref", "HEAD"])
                .trim(),
            "main"
        );
        assert_eq!(
            edit_commit(
                &repository.path,
                &head,
                Some("main"),
                &target,
                "Stale",
                &author,
                false
            )
            .unwrap_err()
            .kind,
            "staleCommit"
        );
    }

    #[test]
    fn edits_an_older_commit_on_a_detached_head_and_rejects_invalid_input() {
        let repository = TestRepository::new();
        for name in ["One", "Two", "Three"] {
            repository.write("a.txt", name);
            stage_all(&repository.path).unwrap();
            commit(&repository.path, name).unwrap();
        }
        repository.git(&["switch", "-q", "--detach"]);
        let head = snapshot(&repository.path).unwrap().head_oid.unwrap();
        let target = repository
            .git_output(&["rev-parse", "HEAD~2"])
            .trim()
            .to_owned();
        let valid = CommitAuthorInput {
            name: "Ada".into(),
            email: "ada@example.test".into(),
        };
        for (author, message, kind) in [
            (
                CommitAuthorInput {
                    name: "".into(),
                    email: "x@example.test".into(),
                },
                "One",
                "invalidAuthor",
            ),
            (
                CommitAuthorInput {
                    name: "A <b>".into(),
                    email: "x@example.test".into(),
                },
                "One",
                "invalidAuthor",
            ),
            (valid.clone(), " \n", "invalidCommitMessage"),
        ] {
            assert_eq!(
                edit_commit(
                    &repository.path,
                    &head,
                    None,
                    &target,
                    message,
                    &author,
                    false
                )
                .unwrap_err()
                .kind,
                kind
            );
        }
        let unrelated = repository
            .git_output(&["commit-tree", "HEAD^{tree}", "-m", "Elsewhere"])
            .trim()
            .to_owned();
        assert_eq!(
            edit_commit(
                &repository.path,
                &head,
                None,
                &unrelated,
                "x",
                &valid,
                false
            )
            .unwrap_err()
            .kind,
            "commitNotInHistory"
        );
        assert_eq!(repository.git_output(&["rev-parse", "HEAD"]).trim(), head);

        edit_commit(
            &repository.path,
            &head,
            None,
            &target,
            "Renamed one",
            &valid,
            false,
        )
        .unwrap();
        assert_eq!(
            repository
                .git_output(&["log", "--format=%s|%an", "HEAD"])
                .trim()
                .lines()
                .last()
                .unwrap(),
            "Renamed one|Ada"
        );
        assert_eq!(
            repository
                .git_output(&["log", "--format=%s", "-2", "HEAD"])
                .trim(),
            "Three\nTwo"
        );
        assert!(
            repository
                .git_output(&["symbolic-ref", "-q", "HEAD"])
                .is_empty()
        );
        assert_eq!(repository.git_output(&["rev-parse", "main"]).trim(), head);
    }

    #[test]
    fn reviewed_detach_rejects_same_tip_branch_change_and_preserves_both_refs() {
        let repo = TestRepository::new();
        repo.write("history.txt", "one\n");
        stage_all(&repo.path).unwrap();
        commit(&repo.path, "First").unwrap();
        let first = repo.git_output(&["rev-parse", "HEAD"]).trim().to_owned();
        repo.write("history.txt", "two\n");
        stage_all(&repo.path).unwrap();
        commit(&repo.path, "Second").unwrap();
        let second = repo.git_output(&["rev-parse", "HEAD"]).trim().to_owned();
        repo.git_output(&["switch", "-c", "same-tip"]);
        repo.git_output(&["tag", "same-tip"]);
        assert_eq!(
            read_head_status(&repo.path).unwrap().branch.as_deref(),
            Some("same-tip")
        );

        let refs = repo.git_output(&["show-ref"]);
        let rejected = checkout_commit_reviewed(&repo.path, &first, Some(&second), Some("main"))
            .expect_err("another branch at the same tip must retire review");
        assert_eq!(rejected.kind, "staleCheckout");
        assert_eq!(
            repo.git_output(&["symbolic-ref", "HEAD"]).trim(),
            "refs/heads/same-tip"
        );
        assert_eq!(
            checkout_commit_reviewed(&repo.path, &first, Some(&first), Some("same-tip"))
                .unwrap_err()
                .kind,
            "staleCheckout"
        );
        assert_eq!(repo.git_output(&["show-ref"]), refs);
        assert_eq!(
            std::fs::read_to_string(repo.path.join("history.txt")).unwrap(),
            "two\n"
        );

        checkout_commit_reviewed(&repo.path, &first, Some(&second), Some("same-tip")).unwrap();
        assert!(
            repo.git_output(&["symbolic-ref", "--quiet", "HEAD"])
                .is_empty()
        );
        assert_eq!(repo.git_output(&["rev-parse", "HEAD"]).trim(), first);
        assert_eq!(repo.git_output(&["show-ref"]), refs);
    }

    #[test]
    fn reviewed_detach_leaves_overlapping_dirty_files_to_git_and_supports_an_unborn_branch() {
        let repo = TestRepository::new();
        repo.write("history.txt", "one\n");
        stage_all(&repo.path).unwrap();
        commit(&repo.path, "First").unwrap();
        let first = repo.git_output(&["rev-parse", "HEAD"]).trim().to_owned();
        repo.write("history.txt", "two\n");
        stage_all(&repo.path).unwrap();
        commit(&repo.path, "Second").unwrap();
        let second = repo.git_output(&["rev-parse", "HEAD"]).trim().to_owned();
        repo.write("history.txt", "keep my edits\n");
        assert!(checkout_commit_reviewed(&repo.path, &first, Some(&second), Some("main")).is_err());
        assert_eq!(repo.git_output(&["rev-parse", "HEAD"]).trim(), second);
        assert_eq!(
            std::fs::read_to_string(repo.path.join("history.txt")).unwrap(),
            "keep my edits\n"
        );
        repo.git_output(&["restore", "--", "history.txt"]);
        repo.git_output(&["switch", "--orphan", "unborn"]);
        checkout_commit_reviewed(&repo.path, &first, None, Some("unborn")).unwrap();
        assert_eq!(repo.git_output(&["rev-parse", "HEAD"]).trim(), first);
        assert_eq!(repo.git_output(&["rev-parse", "main"]).trim(), second);
    }

    #[test]
    fn checks_out_a_commit_and_creates_a_branch_there() {
        let repository = TestRepository::new();
        repository.write("history.txt", "one\n");
        stage_all(&repository.path).expect("stage first version");
        commit(&repository.path, "First").expect("commit first version");
        let first_oid = snapshot(&repository.path)
            .expect("snapshot first version")
            .head_oid
            .expect("first oid");
        repository.write("history.txt", "two\n");
        stage_all(&repository.path).expect("stage second version");
        commit(&repository.path, "Second").expect("commit second version");

        checkout_commit(&repository.path, &first_oid).expect("detach at first commit");
        let detached = snapshot(&repository.path).expect("snapshot detached head");
        assert_eq!(detached.status.branch, None);
        assert_eq!(detached.head_oid.as_deref(), Some(first_oid.as_str()));

        create_branch_at(&repository.path, "from-first", &first_oid)
            .expect("create branch at first commit");
        let branched = snapshot(&repository.path).expect("snapshot created branch");
        assert_eq!(branched.status.branch.as_deref(), Some("from-first"));
        assert_eq!(branched.head_oid.as_deref(), Some(first_oid.as_str()));
    }

    #[test]
    fn stash_delete_rejects_a_shifted_selected_object_before_capture_or_mutation() {
        let repository = TestRepository::new();
        repository.write("file.txt", "base\n");
        repository.git(&["add", "file.txt"]);
        repository.git(&["commit", "-m", "Root"]);
        repository.write("file.txt", "selected\n");
        stash(&repository.path).unwrap();
        let selected = reference_tip(&repository.path, "refs/stash").unwrap();
        repository.write("file.txt", "newer\n");
        stash(&repository.path).unwrap();
        let before = read_stashes(&repository.path).unwrap();
        let error = drop_stash_checked(&repository.path, "stash@{0}", &selected).unwrap_err();
        assert_eq!(error.kind, "staleStash");
        assert!(operation_recoveries(&repository.path).unwrap().is_empty());
        assert_eq!(
            serde_json::to_value(read_stashes(&repository.path).unwrap()).unwrap(),
            serde_json::to_value(&before).unwrap()
        );
        assert_eq!(
            fs::read_to_string(repository.path.join("file.txt")).unwrap(),
            "base\n"
        );
        drop_stash_checked(&repository.path, "stash@{1}", &selected).unwrap();
        let after = read_stashes(&repository.path).unwrap();
        assert_eq!(after.len(), 1);
        assert_eq!(after[0].oid, before[0].oid);
    }

    #[test]
    fn selected_stash_apply_and_pop_reject_shifted_ordinals_and_restore_only_the_selected_object() {
        let repository = TestRepository::new();
        repository.write("file.txt", "base\n");
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "Root"]);
        repository.write("file.txt", "selected\n");
        stash(&repository.path).unwrap();
        let selected = reference_tip(&repository.path, "refs/stash").unwrap();
        repository.write("file.txt", "newer\n");
        stash(&repository.path).unwrap();
        let newer = reference_tip(&repository.path, "refs/stash").unwrap();
        let index = fs::read(repository.path.join(".git/index")).unwrap();
        for operation in [apply_stash_checked, pop_stash_checked] {
            assert_eq!(
                operation(&repository.path, "stash@{0}", &selected)
                    .unwrap_err()
                    .kind,
                "staleStash"
            );
            assert_eq!(fs::read(repository.path.join(".git/index")).unwrap(), index);
            assert_eq!(
                fs::read_to_string(repository.path.join("file.txt")).unwrap(),
                "base\n"
            );
            assert_eq!(read_stashes(&repository.path).unwrap().len(), 2);
            assert!(operation_recoveries(&repository.path).unwrap().is_empty());
        }
        apply_stash_checked(&repository.path, "stash@{1}", &selected).unwrap();
        assert_eq!(
            fs::read_to_string(repository.path.join("file.txt")).unwrap(),
            "selected\n"
        );
        assert_eq!(read_stashes(&repository.path).unwrap().len(), 2);
        repository.git(&["restore", "file.txt"]);
        pop_stash_checked(&repository.path, "stash@{1}", &selected).unwrap();
        assert_eq!(
            fs::read_to_string(repository.path.join("file.txt")).unwrap(),
            "selected\n"
        );
        let remaining = read_stashes(&repository.path).unwrap();
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].oid, newer);
    }

    #[test]
    fn stash_preview_is_utf8_and_excludes_presentation_notes_and_colour() {
        let repository = TestRepository::new();
        repository.write("file.txt", "base\n");
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "Root"]);
        repository.write("file.txt", "saved élève😀\n");
        repository.write("*.tmp", "untracked saved\n");
        stash_with_message(&repository.path, Some("élève😀 selected stash")).unwrap();
        let oid = reference_tip(&repository.path, "refs/stash").unwrap();
        let expected = run_git(
            &repository.path,
            &[
                "show",
                "-s",
                "--encoding=UTF-8",
                "--no-notes",
                "--no-show-signature",
                "--format=%B",
                &oid,
            ],
        )
        .unwrap();
        repository.git(&["notes", "add", "-m", "Unexpected preview note", &oid]);
        repository.git(&["config", "i18n.logOutputEncoding", "UTF-16"]);
        repository.git(&["config", "log.showNotes", "true"]);
        repository.git(&["config", "color.ui", "always"]);
        let details = stash_details(&repository.path, "stash@{0}").unwrap();
        assert_eq!(details.oid, oid);
        assert_eq!(
            details.message,
            String::from_utf8(expected.stdout).unwrap().trim_end()
        );
        assert!(!details.message.contains('\0'));
        assert!(details.files.iter().any(|file| file.path == "file.txt"));
        assert!(details.files.iter().any(|file| file.path == "*.tmp"));
        assert_eq!(details.files.len(), 2);
        let patch = stash_file_diff(&repository.path, "stash@{0}", "file.txt", None).unwrap();
        assert!(patch.patch.contains("saved élève😀"));
        assert!(!patch.patch.contains('\u{1b}'));
    }

    #[test]
    fn stash_previews_pin_message_files_stats_and_untracked_diffs_after_stack_renumbering() {
        let repository = TestRepository::new();
        repository.write("file.txt", "base\n");
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "Root"]);
        repository.write("file.txt", "selected\n");
        repository.write("*.tmp", "selected untracked\n");
        stash_with_message(&repository.path, Some("Selected stash")).unwrap();
        let selected = reference_tip(&repository.path, "refs/stash").unwrap();
        repository.write("other.txt", "newer unrelated\n");
        stash_with_message(&repository.path, Some("Newer stash")).unwrap();
        let details = stash_details_at_oid(&repository.path, &selected).unwrap();
        assert_eq!(details.oid, selected);
        assert!(details.message.contains("Selected stash"));
        assert_eq!(details.signature.status, "unsigned");
        assert_eq!(details.files.len(), 2);
        assert!(details.files.iter().all(|file| file.path != "other.txt"));
        for file in &details.files {
            let patch =
                stash_file_diff_at_oid(&repository.path, &selected, &file.path, None).unwrap();
            assert_eq!(patch.oid, selected);
            assert!(patch.patch.contains("selected"));
            assert!(!patch.patch.contains("newer unrelated"));
        }
        assert!(
            stash_details(&repository.path, "stash@{0}")
                .unwrap()
                .message
                .contains("Newer stash")
        );
        assert!(stash_details_at_oid(&repository.path, "--all").is_err());
        assert!(stash_file_diff_at_oid(&repository.path, "--all", "file.txt", None).is_err());
    }

    #[test]
    fn stash_preview_bounds_large_messages_and_refuses_an_incomplete_signature_header() {
        let repository = TestRepository::new();
        repository.write("file.txt", "base\n");
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "Root"]);
        repository.write("file.txt", "saved\n");
        stash(&repository.path).unwrap();
        let raw = run_git(&repository.path, &["cat-file", "commit", "refs/stash"]).unwrap();
        let raw = String::from_utf8(raw.stdout).unwrap();
        let (headers, _) = raw.split_once("\n\n").unwrap();
        for large_header in [false, true] {
            let payload = if large_header {
                format!(
                    "{headers}\ngpgsig signature\n {}\n\nSmall message\n",
                    "x".repeat(MAX_COMMIT_DETAILS_BYTES)
                )
            } else {
                format!("{headers}\n\n{}\n", "é".repeat(MAX_COMMIT_MESSAGE_BYTES))
            };
            let output = run_git_with_input_output(
                &repository.path,
                &["hash-object", "-t", "commit", "-w", "--stdin"],
                payload.as_bytes(),
            )
            .unwrap();
            ensure_success("create owned bounded preview fixture", &output).unwrap();
            let oid = String::from_utf8(output.stdout).unwrap().trim().to_owned();
            let result = stash_details_at_oid(&repository.path, &oid);
            if large_header {
                assert_eq!(result.unwrap_err().kind, "commitSignatureHeaderIncomplete");
            } else {
                let details = result.unwrap();
                assert!(details.message.ends_with("[Commit message truncated]"));
                assert!(details.message.len() < MAX_COMMIT_MESSAGE_BYTES + 100);
                assert_eq!(details.signature.status, "unsigned");
            }
        }
    }

    #[cfg(unix)]
    #[test]
    fn stash_preview_does_not_execute_signature_helpers_or_call_signed_objects_unsigned() {
        use std::os::unix::fs::PermissionsExt;
        let repository = TestRepository::new();
        repository.write("file.txt", "base\n");
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "Root"]);
        repository.write("file.txt", "saved\n");
        stash(&repository.path).unwrap();
        let raw = run_git(&repository.path, &["cat-file", "commit", "refs/stash"]).unwrap();
        let raw = String::from_utf8(raw.stdout).unwrap();
        let (headers, body) = raw.split_once("\n\n").unwrap();
        let signed = format!(
            "{headers}\ngpgsig -----BEGIN PGP SIGNATURE-----\n bogus\n -----END PGP SIGNATURE-----\n\n{body}"
        );
        let output = run_git_with_input_output(
            &repository.path,
            &["hash-object", "-t", "commit", "-w", "--stdin"],
            signed.as_bytes(),
        )
        .unwrap();
        ensure_success("create owned signed-looking stash", &output).unwrap();
        let oid = String::from_utf8(output.stdout).unwrap().trim().to_owned();
        repository.git(&["update-ref", "refs/stash", &oid]);
        repository.write(
            "signature-helper",
            "#!/bin/sh\nprintf invoked > \"${0%/*}/signature-helper-invoked\"\nexit 1\n",
        );
        let helper = repository.path.join("signature-helper");
        fs::set_permissions(&helper, fs::Permissions::from_mode(0o700)).unwrap();
        repository.git(&["config", "gpg.program", helper.to_str().unwrap()]);
        repository.git(&["config", "log.showSignature", "true"]);
        let baseline = run_git(
            &repository.path,
            &["show", "-s", "--show-signature", "--format=%B", &oid],
        )
        .unwrap();
        ensure_success("exercise owned signature helper", &baseline).unwrap();
        let marker = repository.path.join("signature-helper-invoked");
        assert!(marker.exists());
        fs::remove_file(&marker).unwrap();
        let details = stash_details(&repository.path, "stash@{0}").unwrap();
        assert!(
            !marker.exists(),
            "Stash preview executed a signature presentation helper"
        );
        assert_eq!(details.signature.status, "unverifiable");
        assert_eq!(details.files.len(), 1);
    }

    #[test]
    fn selected_pop_reports_applied_but_retained_when_only_removal_is_locked() {
        let repository = TestRepository::new();
        repository.write("file.txt", "base\n");
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "Root"]);
        let head = reference_tip(&repository.path, "HEAD");
        repository.write("file.txt", "saved\n");
        stash(&repository.path).unwrap();
        let selected = reference_tip(&repository.path, "refs/stash").unwrap();
        repository.write(".git/refs/stash.lock", "owned lock\n");
        let error = pop_stash_checked(&repository.path, "stash@{0}", &selected).unwrap_err();
        assert_eq!(error.kind, "stashAppliedButRetained");
        assert!(error.hint.unwrap().contains("Do not apply or pop"));
        assert_eq!(reference_tip(&repository.path, "HEAD"), head);
        assert_eq!(
            reference_tip(&repository.path, "refs/stash"),
            Some(selected.clone())
        );
        assert_eq!(
            fs::read_to_string(repository.path.join("file.txt")).unwrap(),
            "saved\n"
        );
        // Refused removal leaves the original stash reachable; the unused
        // deletion recovery capture is correctly discarded by its owner.
        assert!(operation_recoveries(&repository.path).unwrap().is_empty());
    }

    #[test]
    fn selected_stash_restore_refusal_does_not_report_nonexistent_conflicts() {
        let repository = TestRepository::new();
        repository.write("file.txt", "base\n");
        repository.git(&["add", "."]);
        repository.git(&["commit", "-m", "Root"]);
        repository.write("file.txt", "saved\n");
        stash(&repository.path).unwrap();
        let selected = reference_tip(&repository.path, "refs/stash").unwrap();
        repository.write(".git/index.lock", "owned lock\n");
        let error = apply_stash_checked(&repository.path, "stash@{0}", &selected).unwrap_err();
        assert_ne!(error.kind, "stashRestoreConflicts");
        assert_eq!(
            reference_tip(&repository.path, "refs/stash"),
            Some(selected)
        );
        assert_eq!(
            fs::read_to_string(repository.path.join("file.txt")).unwrap(),
            "base\n"
        );
    }

    #[test]
    fn selected_stash_restores_report_conflicts_without_dropping_the_stash() {
        for mode in ["pop", "apply", "options", "options-index"] {
            let repository = TestRepository::new();
            repository.write("file.txt", "base\n");
            repository.git(&["add", "."]);
            repository.git(&["commit", "-m", "Root"]);
            repository.write("file.txt", "saved\n");
            stash(&repository.path).unwrap();
            let selected = reference_tip(&repository.path, "refs/stash").unwrap();
            repository.write("file.txt", "changed upstream\n");
            repository.git(&["add", "."]);
            repository.git(&["commit", "-m", "Upstream"]);
            let error = match mode {
                "pop" => pop_stash_checked(&repository.path, "stash@{0}", &selected),
                "apply" => apply_stash_checked(&repository.path, "stash@{0}", &selected),
                _ => apply_stash_with_index(
                    &repository.path,
                    "stash@{0}",
                    &selected,
                    mode == "options-index",
                ),
            }
            .unwrap_err();
            assert_eq!(error.kind, "stashRestoreConflicts");
            assert!(error.hint.unwrap().contains("Open Conflicted Files"));
            assert!(!repository.path.join(".git/MERGE_HEAD").exists());
            assert_eq!(
                reference_tip(&repository.path, "refs/stash"),
                Some(selected)
            );
            assert!(
                !run_git(&repository.path, &["ls-files", "-u"])
                    .unwrap()
                    .stdout
                    .is_empty()
            );
            assert!(operation_recoveries(&repository.path).unwrap().is_empty());
        }
    }

    #[test]
    fn stash_tracked_additions_do_not_overwrite_ignored_local_files() {
        let actions = [
            apply_stash_checked,
            pop_stash_checked,
            |path: &Path, reference: &str, oid: &str| {
                apply_stash_with_index(path, reference, oid, true)
            },
        ];
        for (mode, action) in actions.into_iter().enumerate() {
            for diverged in [false, true] {
                let repository = TestRepository::new();
                let path = &repository.path;
                repository.write("neighbour.txt", "original\n");
                repository.git(&["add", "--", "neighbour.txt"]);
                repository.git(&["commit", "-m", "Base"]);
                repository.write("settings.local", "saved staged bytes\n");
                repository.git(&["add", "--", "settings.local"]);
                repository.write("settings.local", "saved working bytes\n");
                repository.git(&["stash", "push", "-m", "Save indexed addition"]);
                let saved = reference_tip(path, "refs/stash").unwrap();
                assert!(reference_tip(path, &format!("{saved}^3")).is_none());
                if diverged {
                    repository.write("neighbour.txt", "later receiver edit\n");
                    repository.git(&["commit", "-am", "Later receiver commit"]);
                }
                let head = reference_tip(path, "HEAD");
                fs::write(
                    path.join(".git/info/exclude"),
                    "/settings.local\n/moved-settings\n",
                )
                .unwrap();
                repository.write("settings.local", "only local bytes\n");
                let index = fs::read(path.join(".git/index")).unwrap();
                let error = action(path, "stash@{0}", &saved).unwrap_err();
                assert_eq!(error.kind, "stashTrackedPathObstruction", "{error:?}");
                assert!(error.message.contains("settings.local"), "{error:?}");
                assert_eq!(fs::read(path.join(".git/index")).unwrap(), index);
                assert_eq!(
                    fs::read(path.join("settings.local")).unwrap(),
                    b"only local bytes\n"
                );
                assert_eq!(reference_tip(path, "HEAD"), head);
                assert_eq!(
                    reference_tip(path, "refs/stash").as_deref(),
                    Some(saved.as_str())
                );

                fs::rename(path.join("settings.local"), path.join("moved-settings")).unwrap();
                action(path, "stash@{0}", &saved).unwrap();
                assert_eq!(
                    fs::read(path.join("settings.local")).unwrap(),
                    b"saved working bytes\n"
                );
                assert_eq!(
                    fs::read(path.join("moved-settings")).unwrap(),
                    b"only local bytes\n"
                );
                assert_eq!(reference_tip(path, "HEAD"), head);
                assert_eq!(reference_tip(path, "refs/stash").is_none(), mode == 1);
                let staged = run_git(path, &["show", ":settings.local"]).unwrap();
                assert_eq!(
                    staged.stdout,
                    if mode == 2 {
                        b"saved staged bytes\n".as_slice()
                    } else {
                        b"saved working bytes\n"
                    }
                );
            }
        }
    }

    #[test]
    fn saved_untracked_stash_collisions_refuse_before_restoring_any_tracked_changes() {
        let actions = [
            apply_stash_checked,
            pop_stash_checked,
            |path: &Path, reference: &str, oid: &str| {
                apply_stash_with_index(path, reference, oid, true)
            },
        ];
        for (mode, action) in actions.into_iter().enumerate() {
            for ignored in [false, true] {
                let repository = TestRepository::new();
                let path = &repository.path;
                repository.write("tracked.txt", "baseline\n");
                repository.git(&["add", "--", "tracked.txt"]);
                repository.git(&["commit", "-m", "Base"]);
                repository.write("tracked.txt", "saved staged edit\n");
                repository.git(&["add", "--", "tracked.txt"]);
                repository.write("tracked.txt", "saved working edit\n");
                repository.write("settings.local", "saved untracked\n");
                repository.git(&["stash", "push", "--include-untracked", "-m", "Saved"]);
                let saved = reference_tip(path, "refs/stash").unwrap();
                // The saved untracked tree uses literal names on any base.
                repository.git(&["commit", "--allow-empty", "-m", "Later HEAD"]);
                if ignored {
                    fs::write(path.join(".git/info/exclude"), "/settings.local\n").unwrap();
                }
                repository.write("settings.local", "existing local bytes\n");
                let index = fs::read(path.join(".git/index")).unwrap();
                let error = action(path, "stash@{0}", &saved).unwrap_err();
                assert_eq!(error.kind, "stashUntrackedPathObstruction", "{error:?}");
                assert!(error.message.contains("settings.local"), "{error:?}");
                assert_eq!(fs::read(path.join(".git/index")).unwrap(), index);
                assert_eq!(fs::read(path.join("tracked.txt")).unwrap(), b"baseline\n");
                assert_eq!(
                    fs::read(path.join("settings.local")).unwrap(),
                    b"existing local bytes\n"
                );
                assert_eq!(
                    reference_tip(path, "refs/stash").as_deref(),
                    Some(saved.as_str())
                );

                fs::rename(path.join("settings.local"), path.join("moved-settings")).unwrap();
                action(path, "stash@{0}", &saved).unwrap();
                assert_eq!(
                    fs::read(path.join("tracked.txt")).unwrap(),
                    b"saved working edit\n"
                );
                assert_eq!(
                    fs::read(path.join("settings.local")).unwrap(),
                    b"saved untracked\n"
                );
                assert_eq!(
                    fs::read(path.join("moved-settings")).unwrap(),
                    b"existing local bytes\n"
                );
                assert_eq!(reference_tip(path, "refs/stash").is_none(), mode == 1);
                let staged = run_git(path, &["show", ":tracked.txt"]).unwrap();
                assert_eq!(
                    staged.stdout,
                    if mode == 2 {
                        b"saved staged edit\n".as_slice()
                    } else {
                        b"baseline\n"
                    }
                );
            }
        }
    }

    #[test]
    fn selected_stash_actions_use_the_captured_object_when_a_merge_driver_renumbers_the_stack() {
        for pop in [false, true] {
            let repository = TestRepository::new();
            repository.write(".gitattributes", "file.txt merge=owned\n");
            repository.write("file.txt", "base\n");
            repository.git(&["add", "."]);
            repository.git(&["commit", "-m", "Root"]);
            repository.write("file.txt", "selected\n");
            stash(&repository.path).unwrap();
            let selected = reference_tip(&repository.path, "refs/stash").unwrap();
            repository.write("file.txt", "other saved contents\n");
            stash(&repository.path).unwrap();
            let newer = reference_tip(&repository.path, "refs/stash").unwrap();
            repository.git(&["stash", "drop", "stash@{0}"]);
            repository.write("file.txt", "upstream\n");
            repository.git(&["add", "."]);
            repository.git(&["commit", "-m", "Upstream"]);
            repository.git(&[
                "config",
                "merge.owned.driver",
                &format!("git stash store -m 'Concurrent owned stash' {newer} && cat '%B' > '%A'"),
            ]);
            let result = if pop {
                pop_stash_checked(&repository.path, "stash@{0}", &selected)
            } else {
                apply_stash_checked(&repository.path, "stash@{0}", &selected)
            };
            if pop {
                assert_eq!(result.unwrap_err().kind, "stashAppliedButRetained");
            } else {
                result.unwrap();
            }
            assert_eq!(
                fs::read_to_string(repository.path.join("file.txt")).unwrap(),
                "selected\n"
            );
            let stashes = read_stashes(&repository.path).unwrap();
            assert_eq!(stashes.len(), 2);
            assert_eq!(stashes[0].oid, newer);
            assert_eq!(stashes[1].oid, selected);
            assert!(operation_recoveries(&repository.path).unwrap().is_empty());
        }
    }

    #[test]
    fn deleting_long_external_stash_labels_preserves_the_complete_recovery_object() {
        let repository = TestRepository::new();
        repository.write("story.txt", "base\n");
        repository.git(&["add", "story.txt"]);
        repository.git(&["commit", "-m", "Root"]);
        repository.write("story.txt", "complete saved contents\n");
        let message = "élève😀".repeat(1000);
        repository.git(&["stash", "push", "-m", &message]);
        let oid = reference_tip(&repository.path, "refs/stash").unwrap();
        let original = run_git(&repository.path, &["cat-file", "commit", &oid])
            .unwrap()
            .stdout;
        repository.git(&["config", "i18n.logOutputEncoding", "UTF-16"]);
        drop_stash(&repository.path, "stash@{0}").unwrap();
        assert!(read_stashes(&repository.path).unwrap().is_empty());
        let capture = operation_recoveries(&repository.path)
            .unwrap()
            .into_iter()
            .find(|entry| entry.snapshot_oid.as_deref() == Some(oid.as_str()))
            .unwrap();
        assert!(capture.label.starts_with("Delete stash: "));
        assert!(capture.label.ends_with('…'));
        assert!(capture.label.len() < 4096);
        assert!(!capture.label.chars().any(char::is_control));
        assert_eq!(
            run_git(&repository.path, &["cat-file", "commit", &oid])
                .unwrap()
                .stdout,
            original
        );
        restore_operation_branch(&repository.path, &capture.id, "restored-stash").unwrap();
        assert_eq!(
            fs::read_to_string(repository.path.join("story.txt")).unwrap(),
            "complete saved contents\n"
        );
    }

    #[test]
    fn stash_record_decoder_preserves_duplicate_objects_but_rejects_malformed_frames() {
        let oid = "a".repeat(40);
        let record = |reference: &str, object: &str| {
            format!("{reference}\0{object}\0Message\u{1e}record\u{1f}field\0\n").into_bytes()
        };
        let first = record("stash@{0}", &oid);
        let second = record("stash@{1}", &oid);
        let entries = parse_stash_records(&[first.as_slice(), second.as_slice()].concat()).unwrap();
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].oid, entries[1].oid);
        assert_ne!(entries[0].reference, entries[1].reference);
        for end in 1..first.len() {
            assert!(
                parse_stash_records(&first[..end]).is_err(),
                "Accepted truncated stash prefix {end}"
            );
        }
        assert!(parse_stash_records(&[first.as_slice(), first.as_slice()].concat()).is_err());
        assert!(parse_stash_records(&record("stash@{999}", &oid)).is_err());
        assert!(parse_stash_records(&record("HEAD", &oid)).is_err());
        assert!(parse_stash_records(&record("stash@{0}", "invalid")).is_err());
        assert_eq!(
            parse_stash_records(&record("stash@{0}", &"b".repeat(64))).unwrap()[0]
                .oid
                .len(),
            64
        );
        assert!(parse_stash_records(b"").unwrap().is_empty());
    }

    #[test]
    fn clear_stashes_requires_exact_review_and_preserves_every_stash_object() {
        let repository = TestRepository::new();
        repository.write("tracked.txt", "base\n");
        repository.git(&["add", "tracked.txt"]);
        repository.git(&["commit", "-m", "Root"]);

        repository.write("tracked.txt", "older staged\n");
        repository.git(&["add", "tracked.txt"]);
        repository.write("tracked.txt", "older unstaged\n");
        repository.write("older-untracked.txt", "untracked payload\n");
        repository.git(&[
            "stash",
            "push",
            "--include-untracked",
            "-m",
            "Older complete stash",
        ]);
        let older = reference_tip(&repository.path, "refs/stash").unwrap();
        repository.write("tracked.txt", "newer stash\n");
        stash_with_message(&repository.path, Some("Newer stash")).unwrap();
        let newer = reference_tip(&repository.path, "refs/stash").unwrap();
        let expected = vec![newer.clone(), older.clone()];

        let stale =
            clear_stashes_checked(&repository.path, std::slice::from_ref(&older)).unwrap_err();
        assert_eq!(stale.kind, "staleStash");
        assert_eq!(
            reference_tip(&repository.path, "refs/stash").as_deref(),
            Some(newer.as_str())
        );
        assert!(
            operation_recovery::operation_recoveries(&repository.path)
                .unwrap()
                .is_empty()
        );

        clear_stashes_checked(&repository.path, &expected).unwrap();
        assert!(read_stashes(&repository.path).unwrap().is_empty());
        let recoveries = operation_recovery::operation_recoveries(&repository.path).unwrap();
        let recovered_oids = recoveries
            .iter()
            .filter_map(|recovery| recovery.snapshot_oid.as_deref())
            .collect::<Vec<_>>();
        assert!(recovered_oids.contains(&newer.as_str()));
        assert!(recovered_oids.contains(&older.as_str()));
        for oid in [&newer, &older] {
            assert!(
                run_git(
                    &repository.path,
                    &["cat-file", "-e", &format!("{oid}^{{commit}}")]
                )
                .is_ok()
            );
        }
    }

    #[test]
    fn stash_listing_preserves_control_characters_without_forged_entries() {
        let repository = TestRepository::new();
        repository.write("story.txt", "base\n");
        repository.git(&["add", "story.txt"]);
        repository.git(&["commit", "-m", "Root"]);
        let forged = "f".repeat(40);
        let messages = [
            format!(
                "Older élève\u{1f}field\u{1e}stash@{{999}}\u{1f}{forged}\u{1f}Forged stash\u{1e}After"
            ),
            "Newer élève\u{1e}record\u{1f}field".to_owned(),
        ];
        let mut oids = Vec::new();
        for (index, message) in messages.iter().enumerate() {
            repository.write("story.txt", &format!("saved {index}\n"));
            stash_with_message(&repository.path, Some(message)).unwrap();
            let output = run_git(&repository.path, &["rev-parse", "refs/stash"]).unwrap();
            oids.push(String::from_utf8(output.stdout).unwrap().trim().to_owned());
        }
        let expected = oids
            .iter()
            .rev()
            .enumerate()
            .map(|(index, oid)| {
                let reference = format!("stash@{{{index}}}");
                let output = run_git(
                    &repository.path,
                    &[
                        "log",
                        "-g",
                        "-1",
                        "--encoding=UTF-8",
                        "--format=%gs",
                        &reference,
                    ],
                )
                .unwrap();
                ensure_success("read owned stash label independently", &output).unwrap();
                StashEntry {
                    reference,
                    oid: oid.clone(),
                    message: String::from_utf8(output.stdout)
                        .unwrap()
                        .strip_suffix('\n')
                        .unwrap()
                        .to_owned(),
                }
            })
            .collect::<Vec<_>>();
        for encoding in ["UTF-8", "UTF-16"] {
            repository.git(&["config", "i18n.logOutputEncoding", encoding]);
            repository.git(&["config", "log.date", "iso-strict"]);
            let actual = read_stashes(&repository.path).unwrap();
            assert_eq!(
                serde_json::to_value(actual).unwrap(),
                serde_json::to_value(&expected).unwrap()
            );
        }
        repository.git(&["stash", "store", "-m", "Duplicate owned stash", &oids[0]]);
        let duplicate = read_stashes(&repository.path).unwrap();
        assert_eq!(
            duplicate.iter().map(|entry| &entry.oid).collect::<Vec<_>>(),
            vec![&oids[0], &oids[1], &oids[0]]
        );
        drop_stash(&repository.path, "stash@{0}").unwrap();
        let renamed = "Renamed élève\u{1f}field\u{1e}record";
        rename_stash(&repository.path, "stash@{1}", &oids[0], renamed).unwrap();
        assert_eq!(read_stashes(&repository.path).unwrap()[1].message, renamed);
        apply_stash(&repository.path, "stash@{1}").unwrap();
        assert_eq!(
            fs::read_to_string(repository.path.join("story.txt")).unwrap(),
            "saved 0\n"
        );
        repository.git(&["restore", "--", "story.txt"]);
        drop_stash(&repository.path, "stash@{0}").unwrap();
        let remaining = read_stashes(&repository.path).unwrap();
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].oid, oids[0]);
        pop_stash_entry(&repository.path, "stash@{0}").unwrap();
        assert!(read_stashes(&repository.path).unwrap().is_empty());
        assert_eq!(
            fs::read_to_string(repository.path.join("story.txt")).unwrap(),
            "saved 0\n"
        );
    }

    #[test]
    fn creates_a_recovery_branch_without_changing_head_or_working_files() {
        let repository = TestRepository::new();
        repository.write("history.txt", "one\n");
        stage_all(&repository.path).expect("stage first version");
        commit(&repository.path, "First").expect("commit first version");
        let first_oid = snapshot(&repository.path)
            .expect("snapshot first version")
            .head_oid
            .expect("first oid");
        repository.write("history.txt", "two\n");
        stage_all(&repository.path).expect("stage second version");
        commit(&repository.path, "Second").expect("commit second version");
        repository.write("staged.txt", "staged\n");
        repository.git(&["add", "--", "staged.txt"]);
        repository.write("history.txt", "unstaged\n");
        repository.write("untracked.txt", "untracked\n");
        let before = snapshot(&repository.path).expect("snapshot before recovery");
        let index_before = run_git(&repository.path, &["diff", "--cached", "--", "staged.txt"])
            .expect("read index before recovery")
            .stdout;

        create_branch_reference(&repository.path, "recovery/first", &first_oid)
            .expect("preserve first commit");
        let after = snapshot(&repository.path).expect("snapshot after recovery");
        let branch = after
            .branches
            .iter()
            .find(|branch| branch.name == "recovery/first")
            .expect("recovery branch exists");
        assert_eq!(branch.oid, first_oid);
        assert!(!branch.current);
        assert_eq!(after.status.branch, before.status.branch);
        assert_eq!(after.head_oid, before.head_oid);
        assert_eq!(
            run_git(&repository.path, &["diff", "--cached", "--", "staged.txt"])
                .expect("read index after recovery")
                .stdout,
            index_before
        );
        assert_eq!(
            (
                after.status.staged,
                after.status.unstaged,
                after.status.untracked
            ),
            (
                before.status.staged,
                before.status.unstaged,
                before.status.untracked
            )
        );
        assert_eq!(
            fs::read_to_string(repository.path.join("history.txt")).expect("read working file"),
            "unstaged\n"
        );
        assert_eq!(
            fs::read_to_string(repository.path.join("staged.txt")).expect("read staged file"),
            "staged\n"
        );
        assert_eq!(
            fs::read_to_string(repository.path.join("untracked.txt")).expect("read untracked file"),
            "untracked\n"
        );
        assert!(create_branch_reference(&repository.path, "recovery/first", &first_oid).is_err());
        assert!(create_branch_reference(&repository.path, "-invalid", &first_oid).is_err());
        assert!(
            create_branch_reference(&repository.path, "recovery/invalid", "not-an-oid").is_err()
        );
        assert!(
            create_branch_reference(&repository.path, "recovery/missing", &"0".repeat(40)).is_err()
        );
    }

    #[test]
    fn stashes_applies_and_pops_working_tree_changes() {
        let repository = TestRepository::new();
        repository.write("tracked.txt", "base\n");
        stage_all(&repository.path).expect("stage base file");
        commit(&repository.path, "Base").expect("commit base file");
        repository.write("tracked.txt", "changed\n");
        repository.write("untracked.txt", "new\n");

        stash_with_message(&repository.path, Some("Park the graph polish"))
            .expect("stash working tree with a name");
        let stashed = snapshot(&repository.path).expect("snapshot stash");
        assert!(stashed.status.entries.is_empty());
        assert_eq!(stashed.stashes.len(), 1);
        assert_eq!(stashed.stashes[0].reference, "stash@{0}");
        assert!(
            stashed.stashes[0]
                .message
                .ends_with("Park the graph polish")
        );
        rename_stash(
            &repository.path,
            "stash@{0}",
            &stashed.stashes[0].oid,
            "Rename the graph polish",
        )
        .expect("rename stash");
        let renamed = snapshot(&repository.path).expect("snapshot renamed stash");
        assert_eq!(renamed.stashes.len(), 1);
        assert!(
            renamed.stashes[0]
                .message
                .ends_with("Rename the graph polish")
        );
        assert_eq!(stashed.commits.len(), 2);
        let stash_commit = stashed
            .commits
            .iter()
            .find(|commit| commit.oid == stashed.stashes[0].oid)
            .expect("stash appears as one graph commit");
        assert_eq!(stash_commit.parents.len(), 1);
        let details = stash_details(&repository.path, "stash@{0}").expect("inspect stash");
        assert_eq!(details.files.len(), 2);
        assert!(details.files.iter().any(|file| file.path == "tracked.txt"));
        assert!(
            details
                .files
                .iter()
                .any(|file| file.path == "untracked.txt")
        );
        let tracked_diff = stash_file_diff(&repository.path, "stash@{0}", "tracked.txt", None)
            .expect("inspect stashed tracked file");
        assert!(tracked_diff.patch.contains("+changed"));
        let untracked_diff = stash_file_diff(&repository.path, "stash@{0}", "untracked.txt", None)
            .expect("inspect stashed untracked file");
        assert!(untracked_diff.patch.contains("+new"));

        apply_stash(&repository.path, "stash@{0}").expect("apply stash");
        let applied = snapshot(&repository.path).expect("snapshot applied stash");
        assert_eq!(applied.stashes.len(), 1);
        assert_eq!(applied.status.entries.len(), 2);

        repository.git(&["reset", "--hard", "HEAD"]);
        repository.git(&["clean", "-fd"]);
        pop_stash_entry(&repository.path, "stash@{0}").expect("pop selected stash");
        let popped = snapshot(&repository.path).expect("snapshot popped stash");
        assert!(popped.stashes.is_empty());
        assert_eq!(popped.status.entries.len(), 2);

        repository.git(&["reset", "--hard", "HEAD"]);
        repository.git(&["clean", "-fd"]);
        repository.write("tracked.txt", "drop me\n");
        stash(&repository.path).expect("create disposable stash");
        drop_stash(&repository.path, "stash@{0}").expect("drop selected stash");
        assert!(
            snapshot(&repository.path)
                .expect("snapshot dropped stash")
                .stashes
                .is_empty()
        );
    }

    #[test]
    fn renames_an_older_stash_without_reordering_the_stack() {
        let repository = TestRepository::new();
        repository.write("tracked.txt", "base\n");
        stage_all(&repository.path).expect("stage base file");
        commit(&repository.path, "Base").expect("commit base file");

        repository.write("tracked.txt", "first change\n");
        stash_with_message(&repository.path, Some("First parked change"))
            .expect("create first stash");
        repository.write("tracked.txt", "second change\n");
        stash_with_message(&repository.path, Some("Second parked change"))
            .expect("create second stash");
        let before = snapshot(&repository.path).expect("snapshot stash stack");

        let stale = rename_stash(
            &repository.path,
            "stash@{0}",
            &before.stashes[1].oid,
            "Must not rename the wrong stash",
        )
        .expect_err("reject a stale stash selection");
        assert_eq!(stale.kind, "staleStash");

        rename_stash(
            &repository.path,
            "stash@{1}",
            &before.stashes[1].oid,
            "Renamed first change",
        )
        .expect("rename older stash");
        let after = snapshot(&repository.path).expect("snapshot renamed stash stack");

        assert_eq!(after.stashes.len(), 2);
        assert_eq!(
            after
                .stashes
                .iter()
                .map(|stash| (&stash.reference, &stash.oid))
                .collect::<Vec<_>>(),
            before
                .stashes
                .iter()
                .map(|stash| (&stash.reference, &stash.oid))
                .collect::<Vec<_>>()
        );
        assert!(after.stashes[0].message.ends_with("Second parked change"));
        assert!(after.stashes[1].message.ends_with("Renamed first change"));
    }

    #[test]
    fn rejects_unsafe_stash_references() {
        let error = validate_stash_reference("--help").expect_err("reject option-like stash");
        assert_eq!(error.kind, "invalidStash");
        assert!(validate_stash_reference("stash@{12}").is_ok());
    }

    #[test]
    fn rejects_multiline_or_oversized_stash_messages() {
        let repository = TestRepository::new();
        assert_eq!(
            stash_with_message(&repository.path, Some("first\nsecond"))
                .expect_err("reject multiline message")
                .kind,
            "invalidStashMessage"
        );
        let oversized = "x".repeat(501);
        assert_eq!(
            stash_with_message(&repository.path, Some(&oversized))
                .expect_err("reject oversized message")
                .kind,
            "invalidStashMessage"
        );
    }

    #[test]
    fn creates_and_reads_a_tag_at_a_commit() {
        let repository = TestRepository::new();
        repository.write("release.txt", "v1\n");
        stage_all(&repository.path).expect("stage release file");
        commit(&repository.path, "Release").expect("commit release");
        let oid = snapshot(&repository.path)
            .expect("snapshot release")
            .head_oid
            .expect("release oid");

        create_tag(&repository.path, "v1.0.0", &oid, None).expect("create tag");
        let tagged = snapshot(&repository.path).expect("snapshot tag");
        assert_eq!(tagged.tags.len(), 1);
        assert_eq!(tagged.tags[0].name, "v1.0.0");
        assert_eq!(tagged.tags[0].oid, oid);
        let details = tag_details(&repository.path, "v1.0.0").expect("read lightweight tag");
        assert!(!details.annotated);
        assert_eq!(details.oid, oid);
        assert!(details.message.is_none());
    }

    #[test]
    fn tag_details_refuse_a_descendant_after_the_exact_tag_is_deleted() {
        let repository = TestRepository::new();
        repository.write("release.txt", "release\n");
        stage_all(&repository.path).unwrap();
        commit(&repository.path, "Release").unwrap();
        let oid = snapshot(&repository.path).unwrap().head_oid.unwrap();
        create_tag(&repository.path, "release", &oid, Some("Original")).unwrap();
        assert_eq!(
            tag_details(&repository.path, "release")
                .unwrap()
                .message
                .as_deref(),
            Some("Original")
        );

        repository.git(&["tag", "-d", "release"]);
        create_tag(
            &repository.path,
            "release/candidate",
            &oid,
            Some("Not the original"),
        )
        .unwrap();
        repository.git(&["pack-refs", "--all"]);
        assert_eq!(
            tag_details(&repository.path, "release").unwrap_err().kind,
            "tagNotFound"
        );
        let exact = tag_details(&repository.path, "release/candidate").unwrap();
        assert_eq!(exact.oid, oid);
        assert_eq!(exact.message.as_deref(), Some("Not the original"));
    }

    #[test]
    fn tag_names_remain_exact_when_a_branch_has_the_same_name() {
        let repository = TestRepository::new();
        repository.write("release.txt", "shared name\n");
        stage_all(&repository.path).unwrap();
        commit(&repository.path, "Release").unwrap();
        let oid = snapshot(&repository.path).unwrap().head_oid.unwrap();
        create_tag(&repository.path, "main", &oid, Some("Main release")).unwrap();

        for ambiguous in ["true", "false"] {
            repository.git(&["config", "core.warnAmbiguousRefs", ambiguous]);
            let tags = read_tags(&repository.path).unwrap();
            assert_eq!(tags.len(), 1);
            assert_eq!(tags[0].full_name, "refs/tags/main");
            assert_eq!(tags[0].name, "main");
            assert_eq!(tags[0].oid, oid);
            assert_eq!(
                tag_details(&repository.path, &tags[0].name).unwrap().oid,
                oid
            );
        }

        let tag = read_tags(&repository.path).unwrap().remove(0);
        delete_local_tag(&repository.path, &tag.name, &tag.oid).unwrap();
        assert!(read_tags(&repository.path).unwrap().is_empty());
        let after = snapshot(&repository.path).unwrap();
        assert_eq!(after.head_oid.as_deref(), Some(oid.as_str()));
        assert_eq!(
            run_git(&repository.path, &["symbolic-ref", "--short", "HEAD"])
                .unwrap()
                .stdout,
            b"main\n"
        );
        assert_eq!(
            fs::read(repository.path.join("release.txt")).unwrap(),
            b"shared name\n"
        );
    }

    #[test]
    fn branch_names_and_upstreams_remain_exact_when_tags_share_their_names() {
        let repository = TestRepository::new();
        repository.write("release.txt", "shared names\n");
        stage_all(&repository.path).unwrap();
        commit(&repository.path, "Release").unwrap();
        let oid = snapshot(&repository.path).unwrap().head_oid.unwrap();
        repository.git(&["remote", "add", "origin", "."]);
        repository.git(&["update-ref", "refs/remotes/origin/main", &oid]);
        repository.git(&[
            "branch",
            "--set-upstream-to=refs/remotes/origin/main",
            "main",
        ]);
        for name in ["main", "origin/main"] {
            create_tag(&repository.path, name, &oid, None).unwrap();
        }
        for ambiguous in ["true", "false"] {
            repository.git(&["config", "core.warnAmbiguousRefs", ambiguous]);
            let status = snapshot(&repository.path).unwrap().status;
            for tracking in [true, false] {
                let branches = read_branches(&repository.path, &status, tracking).unwrap();
                let local = branches
                    .iter()
                    .find(|b| b.full_name == "refs/heads/main")
                    .unwrap();
                assert_eq!(local.name, "main");
                assert!(local.current && !local.remote);
                assert_eq!(local.upstream.as_deref(), Some("origin/main"));
                let remote = branches
                    .iter()
                    .find(|b| b.full_name == "refs/remotes/origin/main")
                    .unwrap();
                assert_eq!(remote.name, "origin/main");
                assert!(remote.remote && !remote.current);
            }
        }
    }

    #[test]
    fn branch_snapshots_report_git_upstream_targets_without_parsing_tracking_names() {
        let repository = TestRepository::new();
        repository.write("tracked.txt", "base\n");
        stage_all(&repository.path).unwrap();
        commit(&repository.path, "Base").unwrap();
        let oid = snapshot(&repository.path).unwrap().head_oid.unwrap();
        repository.git(&["remote", "add", "team/source", "."]);
        // Manual configuration can have overlapping names even though
        // `remote add` rejects this combination for conventional refspecs.
        repository.git(&["config", "remote.team.url", "."]);
        repository.git(&[
            "config",
            "remote.team/source.fetch",
            "+refs/heads/*:refs/remotes/cache/*",
        ]);
        repository.git(&["update-ref", "refs/remotes/cache/review/topic", &oid]);
        repository.git(&["config", "branch.main.remote", "team/source"]);
        repository.git(&["config", "branch.main.merge", "refs/heads/review/topic"]);
        repository.git(&["branch", "team/source/local"]);

        let current = |full_tracking| {
            let status = snapshot(&repository.path).unwrap().status;
            read_branches(&repository.path, &status, full_tracking)
                .unwrap()
                .into_iter()
                .find(|branch| branch.current)
                .unwrap()
        };
        for full_tracking in [false, true] {
            let branch = current(full_tracking);
            assert_eq!(branch.upstream.as_deref(), Some("cache/review/topic"));
            let target = branch.upstream_target.unwrap();
            assert_eq!(target.remote, "team/source");
            assert_eq!(target.branch, "review/topic");
            assert_eq!(target.tracking_ref, "refs/remotes/cache/review/topic");
        }

        repository.git(&[
            "branch",
            "--set-upstream-to=refs/heads/team/source/local",
            "main",
        ]);
        for full_tracking in [false, true] {
            let branch = current(full_tracking);
            assert_eq!(branch.upstream.as_deref(), Some("team/source/local"));
            assert!(branch.upstream_target.is_none());
        }
    }

    #[test]
    fn explicit_pull_integrates_the_selected_branch_not_a_same_named_remote_tag() {
        let remote = TestRepository::new();
        remote.write("tracked.txt", "base\n");
        stage_all(&remote.path).unwrap();
        commit(&remote.path, "Base").unwrap();
        remote.git(&["branch", "-m", "review/topic"]);
        remote.git(&["tag", "review/topic"]);

        let local = TestRepository::new();
        local.git(&["remote", "add", "origin", remote.path.to_str().unwrap()]);
        pull_from_remote_with_strategy(
            &local.path,
            "ff-only",
            Some("origin"),
            Some("review/topic"),
        )
        .unwrap();
        let old_head = snapshot(&local.path).unwrap().head_oid.unwrap();

        remote.write("tracked.txt", "branch tip\n");
        stage_all(&remote.path).unwrap();
        commit(&remote.path, "Branch tip").unwrap();
        let expected = snapshot(&remote.path).unwrap().head_oid.unwrap();
        assert_ne!(old_head, expected);
        pull_from_remote_with_strategy(
            &local.path,
            "ff-only",
            Some("origin"),
            Some("review/topic"),
        )
        .unwrap();
        assert_eq!(
            snapshot(&local.path).unwrap().head_oid.as_deref(),
            Some(expected.as_str())
        );
        assert_eq!(
            fs::read(local.path.join("tracked.txt")).unwrap(),
            b"branch tip\n"
        );
    }

    #[test]
    fn reviewed_pull_refuses_a_different_branch_at_the_same_commit_before_fetching() {
        let local = TestRepository::new();
        let remote = TestRepository::new();
        remote.git(&["commit", "--allow-empty", "-m", "Base"]);
        local.git(&["remote", "add", "origin", remote.path.to_str().unwrap()]);
        let token = CancellationToken::default();
        let run = |checkout: &PullCheckout| {
            pull_for_checkout_cancellable(
                &local.path,
                "ff-only",
                Some("origin"),
                Some("main"),
                checkout,
                &token,
            )
        };
        run(&PullCheckout {
            branch: Some("main".into()),
            head_oid: None,
        })
        .unwrap();
        let base = local.git_output(&["rev-parse", "HEAD"]).trim().to_owned();
        let review = PullCheckout {
            branch: Some("main".into()),
            head_oid: Some(base.clone()),
        };
        let fetch_head = local.path.join(".git/FETCH_HEAD");
        let before_fetch = fs::read(&fetch_head).unwrap();
        remote.git(&["commit", "--allow-empty", "-m", "Upstream"]);
        let upstream = remote.git_output(&["rev-parse", "HEAD"]).trim().to_owned();

        local.git(&["switch", "-c", "other"]);
        assert_eq!(local.git_output(&["rev-parse", "HEAD"]).trim(), base);
        assert_eq!(run(&review).unwrap_err().kind, "stalePullCheckout");
        assert_eq!(local.git_output(&["rev-parse", "HEAD"]).trim(), base);
        local.git(&["switch", "main"]);
        local.git(&["commit", "--allow-empty", "-m", "Changed locally"]);
        assert_eq!(run(&review).unwrap_err().kind, "stalePullCheckout");
        assert_eq!(fs::read(&fetch_head).unwrap(), before_fetch);
        assert_eq!(
            local
                .git_output(&["rev-parse", "refs/remotes/origin/main"])
                .trim(),
            base
        );

        local.git(&["reset", "--hard", &base]);
        run(&review).unwrap();
        assert_eq!(local.git_output(&["rev-parse", "HEAD"]).trim(), upstream);
        assert_eq!(local.git_output(&["rev-parse", "other"]).trim(), base);
    }

    #[test]
    fn creates_an_annotated_tag_with_a_message() {
        let repository = TestRepository::new();
        repository.write("release.txt", "v2\n");
        stage_all(&repository.path).expect("stage release file");
        commit(&repository.path, "Release v2").expect("commit release");
        let oid = snapshot(&repository.path)
            .expect("snapshot release")
            .head_oid
            .expect("release oid");

        create_tag(
            &repository.path,
            "v2.0.0",
            &oid,
            Some("Git Khronos 2.0 release"),
        )
        .expect("create annotated tag");

        let object_type = run_git(&repository.path, &["cat-file", "-t", "v2.0.0"])
            .expect("read annotated tag object type");
        assert_eq!(String::from_utf8_lossy(&object_type.stdout).trim(), "tag");
        let message = run_git(
            &repository.path,
            &["for-each-ref", "--format=%(contents)", "refs/tags/v2.0.0"],
        )
        .expect("read annotated tag message");
        assert_eq!(
            String::from_utf8_lossy(&message.stdout).trim(),
            "Git Khronos 2.0 release"
        );
        let details = tag_details(&repository.path, "v2.0.0").expect("read annotated tag");
        assert!(details.annotated);
        assert_eq!(details.oid, oid);
        assert_eq!(details.message.as_deref(), Some("Git Khronos 2.0 release"));
        assert!(details.tagger_name.is_some());
        assert!(details.tagger_email.is_some());
        assert!(details.tagged_at.is_some());
    }

    #[test]
    fn snapshots_current_worktree_of_an_absorbed_submodule() {
        let dependency = TestRepository::new();
        dependency.write("engine.txt", "version one\n");
        stage_all(&dependency.path).unwrap();
        commit(&dependency.path, "Dependency").unwrap();
        let parent = TestRepository::new();
        add_submodule(&parent.path, &dependency.path.to_string_lossy(), "engine").unwrap();
        let checkout = parent.path.join("engine").canonicalize().unwrap();
        assert!(checkout.join(".git").is_file());
        fs::write(checkout.join("engine.txt"), "edited\n").unwrap();

        let data = snapshot_with_limits_fast(&checkout, 200, 1_000).unwrap();
        let current = data.worktrees.iter().find(|tree| tree.current).unwrap();
        assert_eq!(Path::new(&current.path), checkout);
        assert!(current.status_loaded);
        assert_eq!(current.changes, 1);

        let linked = parent.path.join("engine-linked");
        run_mutation(
            &checkout,
            &["worktree", "add", "--detach", linked.to_str().unwrap()],
            "create linked submodule checkout",
        )
        .unwrap();
        let data = snapshot_with_limits_fast(&linked, 200, 1_000).unwrap();
        let mut current = data.worktrees.iter().filter(|tree| tree.current);
        assert_eq!(Path::new(&current.next().unwrap().path), linked);
        assert!(current.next().is_none());
    }

    #[test]
    fn snapshots_linked_worktrees_for_agent_sessions_view() {
        let repository = TestRepository::new();
        repository.write("README.md", "# Worktrees\n");
        stage_all(&repository.path).expect("stage base file");
        commit(&repository.path, "Base worktree").expect("commit base");

        let linked_path = repository.path.join("agent-task");
        let linked_text = linked_path.to_string_lossy().into_owned();
        create_worktree(
            &repository.path,
            &repository.path,
            "agent-task",
            "agent/task",
            "main",
        )
        .expect("create agent session worktree");
        fs::write(
            linked_path.join("agent-notes.txt"),
            "uncommitted agent work\n",
        )
        .expect("write linked worktree change");
        let invalid_reason = set_worktree_locked_with_reason(
            &repository.path,
            &linked_text,
            true,
            Some(&"x".repeat(501)),
        )
        .expect_err("reject oversized worktree lock reason");
        assert_eq!(invalid_reason.kind, "invalidWorktreeLockReason");
        let reason_on_unlock = set_worktree_locked_with_reason(
            &repository.path,
            &linked_text,
            false,
            Some("not allowed"),
        )
        .expect_err("reject lock reason on unlock");
        assert_eq!(reason_on_unlock.kind, "invalidWorktreeLockReason");
        set_worktree_locked_with_reason(
            &repository.path,
            &linked_text,
            true,
            Some("portable\nbackup — offline"),
        )
        .expect("lock linked worktree with reason");

        let data = snapshot(&repository.path).expect("snapshot worktrees");
        assert_eq!(data.worktrees.len(), 2);
        let current = data
            .worktrees
            .iter()
            .find(|worktree| worktree.current)
            .expect("current worktree");
        assert_eq!(current.branch.as_deref(), Some("main"));
        let linked = data
            .worktrees
            .iter()
            .find(|worktree| worktree.branch.as_deref() == Some("agent/task"))
            .expect("linked agent worktree");
        assert_eq!(linked.path, linked_text);
        assert!(linked.status_loaded);
        assert_eq!(linked.changes, 1);
        assert!(linked.locked);
        assert_eq!(
            linked.lock_reason.as_deref(),
            Some("portable\nbackup — offline")
        );
        assert!(!linked.current);
        assert!(!linked.prunable);

        let fast = snapshot_with_limits_fast(&repository.path, 200, 1_000)
            .expect("snapshot without walking linked worktrees");
        let deferred = fast
            .worktrees
            .iter()
            .find(|worktree| worktree.branch.as_deref() == Some("agent/task"))
            .expect("deferred linked agent worktree");
        assert!(!deferred.status_loaded);
        assert_eq!(deferred.changes, 0);
        assert!(
            fast.worktrees
                .iter()
                .any(|worktree| worktree.current && worktree.status_loaded)
        );

        set_worktree_locked(&repository.path, &linked_text, false).expect("unlock linked worktree");
        let unlocked = snapshot(&repository.path).expect("snapshot unlocked worktree");
        let unlocked_worktree = unlocked
            .worktrees
            .iter()
            .find(|worktree| worktree.branch.as_deref() == Some("agent/task"))
            .expect("unlocked linked agent worktree");
        assert!(!unlocked_worktree.locked);
        assert_eq!(unlocked_worktree.lock_reason, None);
        set_worktree_locked(&repository.path, &linked_text, true).expect("lock without a reason");
        let reasonless = snapshot(&repository.path).expect("snapshot reasonless lock");
        let reasonless_worktree = reasonless
            .worktrees
            .iter()
            .find(|worktree| worktree.path == linked_text)
            .expect("linked worktree with reasonless lock");
        assert!(reasonless_worktree.locked);
        assert_eq!(reasonless_worktree.lock_reason, None);
        let locked_error = remove_worktree(&repository.path, &linked_text, true, true)
            .expect_err("a force removal must still refuse locked worktrees");
        assert_eq!(locked_error.kind, "lockedWorktree");
        assert!(Path::new(&linked_text).is_dir());
        set_worktree_locked(&repository.path, &linked_text, false).expect("unlock reasonless lock");
        let dirty_error = remove_worktree(&repository.path, &linked_text, false, false)
            .expect_err("protect dirty linked worktree");
        assert_eq!(dirty_error.kind, "gitFailure");
        remove_worktree(&repository.path, &linked_text, true, true)
            .expect("force remove linked worktree and branch");
        let removed = snapshot(&repository.path).expect("snapshot removed worktree");
        assert_eq!(removed.worktrees.len(), 1);
        assert!(
            removed
                .branches
                .iter()
                .all(|branch| branch.name != "agent/task")
        );

        repository.git(&["branch", "review", "main"]);
        create_worktree_for_branch(&repository.path, &repository.path, "review-task", "review")
            .expect("create worktree for existing branch");
        let existing_branch = snapshot(&repository.path).expect("snapshot branch worktree");
        let review = existing_branch
            .worktrees
            .iter()
            .find(|worktree| worktree.branch.as_deref() == Some("review"))
            .expect("review branch worktree");
        assert!(review.path.ends_with("review-task"));
        remove_worktree(&repository.path, &review.path, true, false)
            .expect("remove clean review worktree and branch");
    }

    #[cfg(unix)]
    #[test]
    fn snapshots_preserve_linked_checkout_paths_with_embedded_line_breaks() {
        let repository = TestRepository::new();
        repository.write("README.md", "# Worktree path\n");
        stage_all(&repository.path).unwrap();
        commit(&repository.path, "Base worktree").unwrap();

        let linked_path = repository
            .path
            .canonicalize()
            .unwrap()
            .join("Linéa \tfirst\nsecond ");
        let linked_text = linked_path.to_str().unwrap();
        run_mutation(
            &repository.path,
            &["worktree", "add", "-b", "review/topic", linked_text],
            "create isolated checkout with embedded whitespace",
        )
        .unwrap();
        fs::write(linked_path.join("note.txt"), "untracked linked work\n").unwrap();

        let main = snapshot(&repository.path).unwrap();
        let linked = main
            .worktrees
            .iter()
            .find(|worktree| worktree.branch.as_deref() == Some("review/topic"))
            .unwrap();
        assert_eq!(linked.path, linked_text);
        assert!(!linked.current);
        assert!(!linked.prunable);
        assert!(linked.status_loaded);
        assert_eq!(linked.changes, 1);

        let resolved = resolve_repository(Path::new(&linked.path)).unwrap();
        assert_eq!(resolved, linked_path.canonicalize().unwrap());
        let opened = snapshot(&resolved).unwrap();
        let current = opened.worktrees.iter().find(|tree| tree.current).unwrap();
        assert_eq!(current.branch.as_deref(), Some("review/topic"));
        assert_eq!(current.path, linked_text);
        assert_eq!(opened.status.untracked, 1);
    }

    #[test]
    fn submodule_remote_update_refuses_and_names_nested_untracked_checkout() {
        let leaf_source = TestRepository::new();
        leaf_source.write("file", "base\n");
        stage_all(&leaf_source.path).unwrap();
        commit(&leaf_source.path, "Leaf base").unwrap();

        let middle_source = TestRepository::new();
        add_submodule(
            &middle_source.path,
            leaf_source.path.to_str().unwrap(),
            "leaf",
        )
        .unwrap();
        commit(&middle_source.path, "Record leaf").unwrap();
        let root = TestRepository::new();
        add_submodule(&root.path, middle_source.path.to_str().unwrap(), "middle").unwrap();
        commit(&root.path, "Record middle").unwrap();
        initialize_submodule(&root.path, "middle").unwrap();
        let middle = root.path.join("middle");
        let leaf = middle.join("leaf");
        let current = |path: &Path| run_git(path, &["show-ref"]).unwrap().stdout;
        let before = (current(&root.path), current(&middle), current(&leaf));
        leaf_source.write("file", "incoming update\n");
        stage_all(&leaf_source.path).unwrap();
        commit(&leaf_source.path, "Incoming leaf").unwrap();
        fs::write(leaf.join("local note"), b"keep in leaf\n").unwrap();

        let single = update_submodule(&root.path, "middle").unwrap_err();
        let all = update_all_submodules_cancellable(&root.path, &CancellationToken::default())
            .unwrap_err();
        for error in [single, all] {
            assert_eq!(error.kind, "submoduleUpdateUnsafe");
            assert!(
                error.message.starts_with("middle/leaf "),
                "{}",
                error.message
            );
        }
        assert_eq!(
            (current(&root.path), current(&middle), current(&leaf)),
            before
        );
        assert_eq!(
            fs::read(leaf.join("local note")).unwrap(),
            b"keep in leaf\n"
        );
    }

    #[test]
    fn gitlink_range_observes_historical_and_working_pairs_without_moving_the_checkout() {
        let parent = TestRepository::new();
        let child = TestRepository::new();
        child.git(&["commit", "--allow-empty", "-m", "Shared"]);
        child.git(&["commit", "--allow-empty", "-m", "Outgoing"]);
        let old = child.git_output(&["rev-parse", "HEAD"]).trim().to_owned();
        child.git(&["switch", "-c", "incoming", "HEAD~1"]);
        child.git(&["commit", "--allow-empty", "-m", "Incoming"]);
        let new = child.git_output(&["rev-parse", "HEAD"]).trim().to_owned();
        let file = "nested module";
        let folder = parent.path.join(file);
        fs::rename(&child.path, &folder).unwrap();
        let record = |oid: &str| {
            parent.git(&["update-index", "--add", "--cacheinfo", "160000", oid, file]);
            parent.git(&["commit", "-m", "Record module"]);
            parent.git_output(&["rev-parse", "HEAD"]).trim().to_owned()
        };
        record(&old);
        let token = CancellationToken::default();
        let mut request = FileComparisonRequest {
            context: FileComparisonContext::WorkingTree { staged: false },
            path: file.into(),
            previous_path: None,
        };
        let media = read_file_media(&parent.path, &request, &token).unwrap();
        assert_eq!(media.before.oid.as_ref(), Some(&old));
        assert_eq!(media.after.oid.as_ref(), Some(&new));
        let page = inspect_gitlink_range(&parent.path, &request, &old, &new, 0, &token).unwrap();
        assert_eq!(page.commits.len(), 2);
        assert!(
            page.commits
                .iter()
                .any(|row| row.added && row.oid == new && row.subject == "Incoming")
        );
        assert!(
            page.commits
                .iter()
                .any(|row| !row.added && row.oid == old && row.subject == "Outgoing")
        );
        let target = record(&new);
        request.context = FileComparisonContext::Commit { oid: target };
        parent.git(&["-C", file, "checkout", "--detach", "HEAD~1"]);
        let head = fs::read(folder.join(".git/HEAD")).unwrap();
        let index = fs::read(folder.join(".git/index")).unwrap();
        let page = inspect_gitlink_range(&parent.path, &request, &old, &new, 0, &token).unwrap();
        assert_eq!(page.commits.len(), 2);
        assert!(!page.more && !page.shallow);
        assert!(inspect_gitlink_range(&parent.path, &request, &new, &old, 0, &token).is_err());
        let missing = "a".repeat(40);
        let target = record(&missing);
        request.context = FileComparisonContext::Commit { oid: target };
        let error =
            inspect_gitlink_range(&parent.path, &request, &new, &missing, 0, &token).unwrap_err();
        assert!(error.message.contains(&missing));
        assert_eq!(fs::read(folder.join(".git/HEAD")).unwrap(), head);
        assert_eq!(fs::read(folder.join(".git/index")).unwrap(), index);
    }

    #[test]
    fn adds_initializes_and_updates_submodules() {
        let dependency = TestRepository::new();
        dependency.write("engine.txt", "version one\n");
        stage_all(&dependency.path).expect("stage dependency");
        commit(&dependency.path, "Dependency v1").expect("commit dependency");

        let repository = TestRepository::new();
        repository.write("README.md", "# Parent\n");
        stage_all(&repository.path).expect("stage parent");
        commit(&repository.path, "Parent repository").expect("commit parent");
        let dependency_url = dependency.path.to_string_lossy().into_owned();
        add_submodule(&repository.path, &dependency_url, "vendor/engine")
            .expect("add local submodule");

        let added = snapshot(&repository.path).expect("snapshot added submodule");
        assert_eq!(added.submodules.len(), 1);
        assert_eq!(added.submodules[0].name, "vendor/engine");
        assert_eq!(added.submodules[0].path, "vendor/engine");
        assert!(added.submodules[0].initialized);
        assert!(!added.submodules[0].out_of_sync);
        assert_eq!(added.submodules[0].oid, added.submodules[0].head_oid);

        let branch = set_submodule_tracking_branch(
            &repository.path,
            &SubmoduleTrackingBranchChange {
                path: "vendor/engine".into(),
                expected_tracking_branch: None,
                tracking_branch: Some("main".into()),
            },
        )
        .expect("set submodule tracking branch");
        assert_eq!(branch.previous_tracking_branch, None);
        assert_eq!(branch.tracking_branch.as_deref(), Some("main"));
        assert_eq!(
            review_submodule_state(&repository.path)
                .expect("review configured branch")
                .entries[0]
                .tracking_branch
                .as_deref(),
            Some("main")
        );
        assert_eq!(
            set_submodule_tracking_branch(
                &repository.path,
                &SubmoduleTrackingBranchChange {
                    path: "vendor/engine".into(),
                    expected_tracking_branch: None,
                    tracking_branch: Some("release".into()),
                },
            )
            .unwrap_err()
            .kind,
            "submoduleTrackingBranchRefused"
        );
        set_submodule_tracking_branch(
            &repository.path,
            &SubmoduleTrackingBranchChange {
                path: "vendor/engine".into(),
                expected_tracking_branch: Some("main".into()),
                tracking_branch: Some(".".into()),
            },
        )
        .expect("track the parent branch name");
        set_submodule_tracking_branch(
            &repository.path,
            &SubmoduleTrackingBranchChange {
                path: "vendor/engine".into(),
                expected_tracking_branch: Some(".".into()),
                tracking_branch: None,
            },
        )
        .expect("restore remote default branch");
        assert_eq!(
            set_submodule_tracking_branch(
                &repository.path,
                &SubmoduleTrackingBranchChange {
                    path: "vendor/engine".into(),
                    expected_tracking_branch: None,
                    tracking_branch: Some("bad branch".into()),
                },
            )
            .unwrap_err()
            .kind,
            "invalidSubmoduleTrackingBranch"
        );

        repository.git(&["submodule", "deinit", "-f", "--", "vendor/engine"]);
        let deinitialized = snapshot(&repository.path).expect("snapshot deinitialized submodule");
        assert!(!deinitialized.submodules[0].initialized);
        assert_eq!(
            update_all_submodules_cancellable(&repository.path, &CancellationToken::default())
                .unwrap_err()
                .kind,
            "submodulesNotInitialized"
        );
        initialize_all_submodules(&repository.path).expect("initialize all submodules");
        assert!(
            snapshot(&repository.path)
                .expect("snapshot bulk initialized submodule")
                .submodules[0]
                .initialized
        );
        repository.git(&["submodule", "deinit", "-f", "--", "vendor/engine"]);
        initialize_submodule(&repository.path, "vendor/engine").expect("initialize submodule");
        assert!(
            snapshot(&repository.path)
                .expect("snapshot initialized submodule")
                .submodules[0]
                .initialized
        );

        dependency.write("engine.txt", "version two\n");
        stage_all(&dependency.path).expect("stage dependency update");
        commit(&dependency.path, "Dependency v2").expect("commit dependency update");
        update_submodule(&repository.path, "vendor/engine").expect("update submodule");
        let updated = snapshot(&repository.path).expect("snapshot updated submodule");
        assert!(updated.submodules[0].out_of_sync);
        assert_ne!(updated.submodules[0].oid, updated.submodules[0].head_oid);

        dependency.write("engine.txt", "version three\n");
        stage_all(&dependency.path).expect("stage second dependency update");
        commit(&dependency.path, "Dependency v3").expect("commit second dependency update");
        repository.write("vendor/engine/engine.txt", "local edit\n");
        let checkout = repository.path.join("vendor/engine");
        let remote_before = run_git(&checkout, &["rev-parse", "refs/remotes/origin/HEAD"])
            .expect("read the submodule's remote tip before the review");
        assert!(remote_before.status.success());
        assert_eq!(
            update_submodule(&repository.path, "vendor/engine")
                .unwrap_err()
                .kind,
            "submoduleUpdateUnsafe"
        );
        assert_eq!(
            fs::read_to_string(checkout.join("engine.txt")).unwrap(),
            "local edit\n"
        );
        assert_eq!(
            update_all_submodules_cancellable(&repository.path, &CancellationToken::default())
                .unwrap_err()
                .kind,
            "submoduleUpdateUnsafe"
        );
        repository.git(&["-C", "vendor/engine", "restore", "--", "engine.txt"]);
        repository.write("vendor/engine/local note.txt", "untracked\n");
        assert_eq!(
            update_submodule(&repository.path, "vendor/engine")
                .unwrap_err()
                .kind,
            "submoduleUpdateUnsafe"
        );
        assert_eq!(
            run_git(&checkout, &["rev-parse", "refs/remotes/origin/HEAD"])
                .expect("read the submodule's remote tip after both refusals")
                .stdout,
            remote_before.stdout,
            "dirty refusals must happen before fetching"
        );
        assert_eq!(
            fs::read_to_string(checkout.join("local note.txt")).unwrap(),
            "untracked\n"
        );
        fs::remove_file(checkout.join("local note.txt")).unwrap();
        update_all_submodules_cancellable(&repository.path, &CancellationToken::default())
            .expect("update all submodules");
        let bulk_updated = snapshot(&repository.path).expect("snapshot bulk updated submodule");
        assert!(bulk_updated.submodules[0].out_of_sync);
        assert_ne!(
            bulk_updated.submodules[0].head_oid,
            updated.submodules[0].head_oid
        );

        add_submodule(&repository.path, &dependency_url, "vendor/sibling")
            .expect("add a second owned submodule");
        repository.write("vendor/sibling/engine.txt", "sibling edit\n");
        let sibling = repository.path.join("vendor/sibling");
        let sibling_head = run_git(&sibling, &["rev-parse", "HEAD"]).unwrap().stdout;
        let parent_index = run_git(&repository.path, &["ls-files", "--stage", "-z"])
            .unwrap()
            .stdout;
        dependency.write("engine.txt", "version four\n");
        stage_all(&dependency.path).unwrap();
        commit(&dependency.path, "Dependency v4").unwrap();
        let child_tips = |path| {
            ["HEAD", "refs/remotes/origin/HEAD"].map(|reference| {
                let result = run_git(path, &["rev-parse", reference]).unwrap();
                assert!(result.status.success());
                result.stdout
            })
        };
        let before_bulk = [child_tips(&checkout), child_tips(&sibling)];
        assert_eq!(
            update_all_submodules_cancellable(&repository.path, &CancellationToken::default())
                .unwrap_err()
                .kind,
            "submoduleUpdateUnsafe"
        );
        assert_eq!(
            [child_tips(&checkout), child_tips(&sibling)],
            before_bulk,
            "a dirty sibling must block bulk updating before any checkout or fetch"
        );
        update_submodule(&repository.path, "vendor/engine")
            .expect("an unrelated dirty sibling must not block the selected update");
        assert_eq!(
            run_git(&checkout, &["rev-parse", "HEAD"]).unwrap().stdout,
            run_git(&dependency.path, &["rev-parse", "HEAD"])
                .unwrap()
                .stdout
        );
        assert_eq!(
            run_git(&sibling, &["rev-parse", "HEAD"]).unwrap().stdout,
            sibling_head
        );
        assert_eq!(
            fs::read_to_string(sibling.join("engine.txt")).unwrap(),
            "sibling edit\n"
        );
        assert_eq!(
            run_git(&repository.path, &["ls-files", "--stage", "-z"])
                .unwrap()
                .stdout,
            parent_index
        );
        repository.git(&["-C", "vendor/sibling", "restore", "--", "engine.txt"]);
        update_all_submodules_cancellable(&repository.path, &CancellationToken::default())
            .expect("update both submodules after cleaning the sibling");
        assert_eq!(child_tips(&checkout), child_tips(&sibling));
        assert_eq!(
            run_git(&repository.path, &["ls-files", "--stage", "-z"])
                .unwrap()
                .stdout,
            parent_index,
            "bulk updating must leave the new gitlinks unstaged"
        );
    }

    #[test]
    fn cherry_picks_reverts_and_resets_commits() {
        let repository = TestRepository::new();
        repository.write("history.txt", "one\n");
        stage_all(&repository.path).expect("stage first state");
        commit(&repository.path, "First state").expect("commit first state");
        let first_oid = snapshot(&repository.path)
            .expect("snapshot first state")
            .head_oid
            .expect("first oid");
        repository.write("history.txt", "two\n");
        stage_all(&repository.path).expect("stage second state");
        commit(&repository.path, "Second state").expect("commit second state");
        let second_oid = snapshot(&repository.path)
            .expect("snapshot second state")
            .head_oid
            .expect("second oid");

        create_branch_at(&repository.path, "replay", &first_oid).expect("return to first state");
        cherry_pick(&repository.path, &second_oid).expect("cherry-pick second state");
        assert_eq!(
            fs::read_to_string(repository.path.join("history.txt")).expect("read picked file"),
            "two\n"
        );
        revert_commit(
            &repository.path,
            &snapshot(&repository.path)
                .expect("snapshot pick")
                .head_oid
                .expect("picked oid"),
        )
        .expect("revert picked commit");
        assert_eq!(
            fs::read_to_string(repository.path.join("history.txt")).expect("read reverted file"),
            "one\n"
        );

        reset_to_commit(&repository.path, &first_oid, "hard").expect("hard reset to first state");
        assert_eq!(
            snapshot(&repository.path)
                .expect("snapshot reset")
                .head_oid
                .as_deref(),
            Some(first_oid.as_str())
        );
        assert_eq!(
            reset_to_commit(&repository.path, &first_oid, "invalid")
                .expect_err("reject reset mode")
                .kind,
            "invalidResetMode"
        );
    }

    #[test]
    fn recovers_an_interrupted_cherry_pick_with_abort_and_continue() {
        let repository = TestRepository::new();
        repository.write("shared.txt", "root\n");
        stage_all(&repository.path).expect("stage root");
        commit(&repository.path, "Root").expect("commit root");
        create_branch(&repository.path, "feature").expect("create feature");
        repository.write("shared.txt", "feature\n");
        stage_all(&repository.path).expect("stage feature");
        commit(&repository.path, "Feature").expect("commit feature");
        let source_oid = snapshot(&repository.path)
            .expect("read source commit")
            .head_oid
            .expect("source oid");
        checkout_branch(&repository.path, "main").expect("checkout main");
        repository.write("shared.txt", "main\n");
        stage_all(&repository.path).expect("stage main");
        commit(&repository.path, "Main").expect("commit main");
        let original_head = snapshot(&repository.path)
            .expect("read original head")
            .head_oid;

        cherry_pick(&repository.path, &source_oid).expect_err("create cherry-pick conflict");
        assert_eq!(
            snapshot(&repository.path)
                .expect("read interrupted cherry-pick")
                .status
                .history_operation
                .as_deref(),
            Some("cherry-pick")
        );
        control_history_operation(&repository.path, "cherry-pick", "abort")
            .expect("abort cherry-pick");
        assert_eq!(
            snapshot(&repository.path)
                .expect("read aborted cherry-pick")
                .head_oid,
            original_head
        );

        cherry_pick(&repository.path, &source_oid).expect_err("repeat cherry-pick conflict");
        resolve_conflict(&repository.path, "shared.txt", "output", Some("resolved\n"))
            .expect("resolve cherry-pick conflict");
        control_history_operation(&repository.path, "cherry-pick", "continue")
            .expect("continue cherry-pick");
        let completed = snapshot(&repository.path).expect("read completed cherry-pick");
        assert_eq!(completed.status.history_operation, None);
        assert_eq!(completed.status.conflicted, 0);
        assert_eq!(
            fs::read_to_string(repository.path.join("shared.txt")).expect("read resolution"),
            "resolved\n"
        );
    }

    #[test]
    fn detects_and_aborts_an_interrupted_revert() {
        let repository = TestRepository::new();
        repository.write("shared.txt", "root\n");
        stage_all(&repository.path).expect("stage root");
        commit(&repository.path, "Root").expect("commit root");
        repository.write("shared.txt", "change\n");
        stage_all(&repository.path).expect("stage change");
        commit(&repository.path, "Change").expect("commit change");
        let reverted_oid = snapshot(&repository.path)
            .expect("read changed commit")
            .head_oid
            .expect("changed oid");
        repository.write("shared.txt", "later\n");
        stage_all(&repository.path).expect("stage later change");
        commit(&repository.path, "Later").expect("commit later change");
        let original_head = snapshot(&repository.path)
            .expect("read pre-revert head")
            .head_oid;

        revert_commit(&repository.path, &reverted_oid).expect_err("create revert conflict");
        assert_eq!(
            snapshot(&repository.path)
                .expect("read interrupted revert")
                .status
                .history_operation
                .as_deref(),
            Some("revert")
        );
        control_history_operation(&repository.path, "revert", "abort").expect("abort revert");
        let restored = snapshot(&repository.path).expect("read aborted revert");
        assert_eq!(restored.status.history_operation, None);
        assert_eq!(restored.head_oid, original_head);
        assert_eq!(
            fs::read_to_string(repository.path.join("shared.txt")).expect("read restored file"),
            "later\n"
        );
    }

    #[test]
    fn cherry_picks_multiple_commits_in_the_requested_order() {
        let repository = TestRepository::new();
        repository.write("base.txt", "base\n");
        stage_all(&repository.path).expect("stage base");
        commit(&repository.path, "Base").expect("commit base");
        let base_oid = snapshot(&repository.path)
            .expect("snapshot base")
            .head_oid
            .expect("base oid");

        repository.write("first.txt", "first\n");
        stage_all(&repository.path).expect("stage first source change");
        commit(&repository.path, "First selected commit").expect("commit first source change");
        let first_oid = snapshot(&repository.path)
            .expect("snapshot first source commit")
            .head_oid
            .expect("first source oid");

        repository.write("second.txt", "second\n");
        stage_all(&repository.path).expect("stage second source change");
        commit(&repository.path, "Second selected commit").expect("commit second source change");
        let second_oid = snapshot(&repository.path)
            .expect("snapshot second source commit")
            .head_oid
            .expect("second source oid");

        create_branch_at(&repository.path, "replay-many", &base_oid)
            .expect("create replay branch at base");
        cherry_pick_commits(&repository.path, &[first_oid, second_oid])
            .expect("cherry-pick selected commits");

        let log = run_git(
            &repository.path,
            &[
                "log",
                "--format=%s",
                "--reverse",
                &format!("{base_oid}..replay-many"),
            ],
        )
        .expect("read replayed history");
        assert!(log.status.success());
        assert_eq!(
            String::from_utf8_lossy(&log.stdout)
                .lines()
                .collect::<Vec<_>>(),
            vec!["First selected commit", "Second selected commit"]
        );
        assert_eq!(
            fs::read_to_string(repository.path.join("first.txt")).expect("read first file"),
            "first\n"
        );
        assert_eq!(
            fs::read_to_string(repository.path.join("second.txt")).expect("read second file"),
            "second\n"
        );
    }
}
