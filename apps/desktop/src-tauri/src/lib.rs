#![cfg_attr(test, allow(clippy::unwrap_used))]

use git_khronos_git_core::{
    AppError, BranchIntegrationReview, CancellationToken, CommitAuthorInput, CommitComparison,
    CommitDetails, CommitFileDiff, CommitHistoryCursor, CommitHistoryPage, ConflictDetails,
    ConflictReuseSettings, FetchOptions, FileBlameLine, FileHistoryEntry, InteractiveRebasePlan,
    InteractiveRebaseStep, MINIMUM_GIT_VERSION, PullCheckout, ReflogPage, RepositoryData,
    RepositoryStatus, SigningDiagnostic, TagDetails, TrackedFileSearch, WorkingTreeFileDiff,
    abort_merge as git_abort_merge, abort_rebase as git_abort_rebase, add_remote as git_add_remote,
    add_submodule as git_add_submodule, apply_stash_checked as git_apply_stash,
    apply_working_tree_hunk_with_preview as git_apply_working_tree_hunk,
    apply_working_tree_lines_with_preview as git_apply_working_tree_lines,
    begin_rebase_split as git_begin_rebase_split, checkout_branch as git_checkout_branch,
    checkout_branch_for_integration as git_checkout_branch_for_integration,
    checkout_commit_reviewed as git_checkout_commit_reviewed,
    checkout_remote_branch as git_checkout_remote_branch,
    cherry_pick_commits_with_options as git_cherry_pick_commits,
    clear_stashes_checked as git_clear_stashes_checked,
    clone_repository_with_options as git_clone_repository,
    commit_details_against_parent as git_commit_details,
    commit_file_diff_against_parent as git_commit_file_diff,
    compare_commit_file as git_compare_commit_file,
    compare_commit_file_with_working_tree as git_compare_commit_file_with_working_tree,
    compare_commit_with_working_tree as git_compare_commit_with_working_tree,
    compare_commits as git_compare_commits, conflict_details as git_conflict_details,
    conflict_reuse_settings as git_conflict_reuse_settings, continue_merge as git_continue_merge,
    continue_rebase_with_comparison as git_continue_rebase,
    control_history_operation as git_control_history_operation, create_branch as git_create_branch,
    create_branch_at as git_create_branch_at,
    create_branch_reference as git_create_branch_reference, create_tag as git_create_tag,
    create_worktree as git_create_worktree,
    create_worktree_for_branch as git_create_worktree_for_branch,
    delete_branch_with_review as git_delete_branch,
    delete_checkpoint_reference as git_delete_checkpoint_reference,
    delete_original_reference as git_delete_original_reference, detect_git,
    disable_sparse_checkout as git_disable_sparse_checkout, drop_stash_checked as git_drop_stash,
    edit_commit as git_edit_commit,
    execute_reviewed_interactive_rebase as git_execute_interactive_rebase,
    fetch_cancellable as git_fetch_cancellable, fetch_if_needed as git_fetch_if_needed,
    fetch_remote_cancellable as git_fetch_remote_cancellable,
    fetch_with_options as git_fetch_with_options, file_blame as git_file_blame,
    file_history as git_file_history, ignore_path as git_ignore_path,
    initialize_all_submodules_cancellable as git_initialize_all_submodules_cancellable,
    initialize_lfs as git_initialize_lfs, initialize_repository as git_initialize_repository,
    initialize_submodule as git_initialize_submodule,
    integrate_branch_with_review as git_integrate_branch, mark_bisect as git_mark_bisect,
    move_head_if_current as git_move_head,
    perform_repository_maintenance as git_perform_repository_maintenance,
    pop_stash_checked as git_pop_stash_entry,
    prepare_interactive_rebase_with_options as git_prepare_interactive_rebase,
    prune_lfs_cancellable as git_prune_lfs_cancellable,
    publish_branch_cancellable as git_publish_branch_cancellable,
    pull_for_checkout_cancellable as git_pull_for_checkout_cancellable,
    pull_lfs_cancellable as git_pull_lfs_cancellable, push_cancellable as git_push_cancellable,
    push_force_with_lease_to_remote_cancellable as git_push_force_to_remote_cancellable,
    push_to_remote_at_head_cancellable as git_push_to_remote_at_head_cancellable,
    push_to_remote_cancellable as git_push_to_remote_cancellable,
    reapply_sparse_checkout as git_reapply_sparse_checkout, reflog_entries as git_reflog_entries,
    remove_remote as git_remove_remote, remove_worktree as git_remove_worktree,
    rename_branch as git_rename_branch, rename_stash as git_rename_stash, repository_watch_paths,
    reset_bisect as git_reset_bisect, reset_to_commit as git_reset_to_commit,
    resolve_conflict_with_preview as git_resolve_conflict, resolve_repository,
    restore_files_from_commit as git_restore_files_from_commit,
    revert_commit_with_options as git_revert_commit,
    revert_commits_with_options as git_revert_commits,
    search_tracked_files as git_search_tracked_files,
    set_branch_upstream as git_set_branch_upstream, set_remote_url as git_set_remote_url,
    set_repository_identity as git_set_repository_identity,
    set_sparse_checkout as git_set_sparse_checkout,
    set_worktree_locked_with_reason as git_set_worktree_locked,
    signing_diagnostic as git_signing_diagnostic, skip_rebase as git_skip_rebase,
    snapshot_with_initial_file_status, snapshot_with_limits_fast_and_checkpoint_visibility,
    snapshot_with_limits_startup_and_checkpoint_visibility, stage_all as git_stage_all,
    stage_path as git_stage_path, start_reviewed_bisect as git_start_bisect,
    stash_details_at_oid as git_stash_details, stash_file_diff_at_oid as git_stash_file_diff,
    stash_with_message as git_stash, status_with_entry_limit, status_with_entry_limit_fast,
    tag_details as git_tag_details, track_lfs_pattern as git_track_lfs_pattern,
    unstage_all as git_unstage_all, unstage_path as git_unstage_path,
    update_all_submodules_cancellable as git_update_all_submodules_cancellable,
    update_head_message as git_update_head_message,
    update_submodule_cancellable as git_update_submodule_cancellable,
    working_tree_file_diff as git_working_tree_file_diff,
};
use git_khronos_git_core::{
    DiscardPlan, DiscardPreview, DiscardRecoveryInfo, delete_discard_recovery_reviewed,
    discard_plan_fingerprint, discarded_change_recoveries, execute_discard, prepare_discard,
    prepare_partial_discard_with_preview, recover_discarded_changes_reviewed,
};
use notify::{EventKind, RecursiveMode};
#[cfg(all(test, unix))]
mod checkpoint_visibility_tests;
#[cfg(test)]
mod discard_recovery_tests;
#[cfg(test)]
mod ignore_outcome_tests;
mod reference_commands;
mod stash_commands;
mod terminal_directory;
mod terminal_history;
mod terminal_io;
#[cfg(test)]
mod terminal_lifecycle_tests;
mod terminal_live;
mod terminal_output;
use portable_pty::{Child, CommandBuilder, MasterPty, NativePtySystem, PtySize, PtySystem};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
#[cfg(any(target_os = "macos", target_os = "windows"))]
use std::process::Command;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use tauri::{AppHandle, Manager};
use tauri_specta::Event;

mod application_update_model;
mod application_updates;
#[cfg(target_os = "linux")]
mod update_authorization_terminal;
#[cfg(target_os = "linux")]
#[doc(hidden)]
pub use update_authorization_terminal::helper_entry as update_authorization_terminal_entry;
mod authentication;
mod branch_workflow_commands;
mod display_environment;
mod external_terminal;
mod file_tool_commands;
#[cfg(any(target_os = "linux", test))]
mod file_tool_reviews;
mod fork_commands;
mod fork_remote_commands;
mod gitlab_clone_commands;
mod gitlab_commands;
mod gitlab_fork_commands;
mod gitlab_fork_recovery;
mod gitlab_fork_reviews;
mod gitlab_fork_submission;
mod hosted_repository_commands;
mod hosting_commands;
mod incoming_repository_links;
mod recovery_commands;
#[cfg(any(target_os = "linux", test))]
mod renderer_recovery;
mod repository_file_commands;
mod repository_link_commands;
mod repository_watcher;
mod startup_window;
mod terminal_profile_commands;
#[cfg(target_os = "linux")]
mod window_recovery;
mod windows_launcher;
mod working_file_commands;
mod workspace_review_commands;
#[cfg(target_os = "linux")]
mod wsl_accessibility;

#[derive(Default)]
struct AppState {
    incoming_links: incoming_repository_links::IncomingRepositoryLinks,
    repositories: Mutex<HashMap<String, Arc<RepositorySession>>>,
    repository_watchers: Mutex<HashMap<String, repository_watcher::RepositoryWatcher>>,
    discard_recoveries: Mutex<HashMap<String, DiscardRecovery>>,
    discard_plans: Mutex<HashMap<String, (String, DiscardPlan)>>,
    reset_plans: Mutex<HashMap<String, (String, git_khronos_git_core::ResetPlan)>>,
    issue_edit_plans: Mutex<
        HashMap<
            String,
            hosting_commands::CachedPlan<git_khronos_git_core::hosting_issue::HostedIssueEdit>,
        >,
    >,
    hosted_write_plans: Mutex<HashMap<String, hosting_commands::CachedPlan>>,
    hosted_suggestion_plans: Mutex<HashMap<String, hosting_commands::CachedSuggestion>>,
    hosted_fork_reviews: Mutex<HashMap<String, fork_commands::CachedReview>>,
    hosted_fork_remote_plans: Mutex<
        HashMap<String, fork_remote_commands::Cached<git_khronos_git_core::HostedForkRemotePlan>>,
    >,
    gitlab_fork_remote_plans: Mutex<
        HashMap<
            String,
            fork_remote_commands::Cached<(String, git_khronos_git_core::GitLabForkRemotePlan)>,
        >,
    >,
    hosted_clone_plans: Mutex<HashMap<String, hosted_repository_commands::CachedClone>>,
    branch_workflow_plans: Mutex<HashMap<String, branch_workflow_commands::CachedPlan>>,
    rasters: Arc<Mutex<HashMap<String, RasterTransfer>>>,
    active_operations: Arc<Mutex<HashMap<String, CancellationToken>>>,
    streams: Mutex<HashMap<String, Arc<terminal_output::Stream>>>,
    terminals: Mutex<HashMap<String, TerminalSession>>,
    next_id: AtomicU64,
    next_terminal_id: AtomicU64,
}

struct ActiveOperationGuard {
    registry: Arc<Mutex<HashMap<String, CancellationToken>>>,
    operation_id: String,
}

impl Drop for ActiveOperationGuard {
    fn drop(&mut self) {
        if let Ok(mut operations) = self.registry.lock() {
            operations.remove(&self.operation_id);
        }
    }
}

struct DiscardRecovery {
    id: String,
    undone: bool,
    content_sha256: String,
}

#[derive(Clone, Serialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
struct RepositoryChanged {
    repository_id: String,
}

struct RepositorySession {
    incoming_link_guard: Arc<std::sync::atomic::AtomicBool>,
    no_lazy_reads: std::sync::atomic::AtomicBool,
    pause_auto_sync: std::sync::atomic::AtomicBool,
    path: PathBuf,
    operation: Mutex<()>,
    history_cursor: Mutex<CommitHistoryCursor>,
    history_limit: AtomicUsize,
    status_limit: AtomicUsize,
    show_checkpoints: AtomicBool,
}

impl RepositorySession {
    fn with_read_policy<T>(&self, action: impl FnOnce() -> T) -> T {
        if self.no_lazy_reads.load(Ordering::Acquire)
            || self.incoming_link_guard.load(Ordering::Acquire)
        {
            git_khronos_git_core::without_lazy_fetch(action)
        } else {
            action()
        }
    }
}

const INITIAL_HISTORY_LIMIT: usize = 40;
const HISTORY_PAGE_SIZE: usize = 160;
const INITIAL_STATUS_LIMIT: usize = 1_000;
const STATUS_PAGE_SIZE: usize = 1_000;

#[derive(Clone)]
struct LiveClient {
    repo_id: String,
    root: PathBuf,
    pin_id: String,
}

struct TerminalSession {
    live: Option<LiveClient>,
    #[cfg(target_os = "linux")]
    directory: Option<Arc<terminal_directory::Tracker>>,
    master: Box<dyn MasterPty + Send>,
    writer: Arc<tauri::async_runtime::Mutex<Box<dyn Write + Send>>>,
    cancelled: Arc<std::sync::atomic::AtomicBool>,
    child: Arc<Mutex<Box<dyn Child + Send + Sync>>>,
    lifecycle: Arc<Mutex<TerminalLifecycle>>,
}

#[derive(Default)]
struct TerminalLifecycle {
    binary: bool,
    request_id: Option<String>,
    reader_finished: bool,
    reaped: bool,
    announced: bool,
}

impl TerminalLifecycle {
    fn claim_exit(&mut self) -> bool {
        if !self.reader_finished || !self.reaped || self.announced {
            return false;
        }
        self.announced = true;
        true
    }
}

#[derive(Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
struct TerminalInfo {
    id: String,
    label: String,
    cwd: String,
}

#[derive(Clone, Serialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
struct TerminalOutput {
    session_id: String,
    request_id: Option<String>,
    data: Vec<u8>,
}

#[derive(Clone, Serialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
struct TerminalExit {
    session_id: String,
    request_id: Option<String>,
}

#[derive(Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
struct SystemInfo {
    app_version: &'static str,
    git_version: Option<String>,
    git_supported: bool,
    minimum_git_version: &'static str,
    windows_subsystem_for_linux: bool,
    windows_interop_available: bool,
    repository_file_creation_available: bool,
    repository_file_move_available: bool,
    working_file_edit_available: bool,
    stash_hunk_available: bool,
    hosted_suggestion_local_available: bool,
    experimental_early_status: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    commit_cancellation_available: Option<bool>,
}

#[derive(Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
struct RepositorySnapshot {
    id: String,
    show_checkpoints: bool,
    #[serde(flatten)]
    data: RepositoryData,
}

#[derive(Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
struct RemoteCheckoutResult {
    snapshot: RepositorySnapshot,
    outcome: git_khronos_git_core::RemoteCheckoutOutcome,
}

#[derive(Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
struct RebaseContinueResult {
    snapshot: RepositorySnapshot,
    rebase_comparison: Option<git_khronos_git_core::RebaseComparison>,
}

#[tauri::command]
#[specta::specta]
async fn system_info() -> Result<SystemInfo, AppError> {
    // Git discovery waits for a child process and WSL interop probes the
    // filesystem. Neither belongs on the window thread or an async executor.
    tauri::async_runtime::spawn_blocking(collect_system_info)
        .await
        .map_err(background_task_error)
}

fn collect_system_info() -> SystemInfo {
    let git = detect_git();
    SystemInfo {
        app_version: env!("CARGO_PKG_VERSION"),
        git_version: git.version,
        git_supported: git.supported,
        minimum_git_version: MINIMUM_GIT_VERSION,
        windows_subsystem_for_linux: display_environment::running_under_wsl(),
        windows_interop_available: windows_launcher::interop_available(),
        repository_file_creation_available: cfg!(windows),
        repository_file_move_available: git_khronos_git_core::file_move::AVAILABLE,
        working_file_edit_available: git_khronos_git_core::WORKING_FILE_EDIT_AVAILABLE,
        stash_hunk_available: cfg!(all(target_os = "linux", target_arch = "x86_64")),
        hosted_suggestion_local_available: cfg!(target_os = "linux"),
        experimental_early_status: std::env::var_os("GIT_KHRONOS_EXPERIMENT_EARLY_STATUS")
            .is_some_and(|value| value == "1"),
        commit_cancellation_available: git_khronos_git_core::COMMIT_CANCELLATION_AVAILABLE
            .then_some(true),
    }
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn set_window_chrome_scale(percent: u32, app: AppHandle) {
    #[cfg(target_os = "linux")]
    {
        if display_environment::running_under_wsl()
            && let Ok(directory) = app.path().app_config_dir()
        {
            display_environment::remember_window_chrome(&directory, Some(percent), None);
        }
        let _ =
            app.run_on_main_thread(move || display_environment::apply_window_chrome_scale(percent));
    }
    #[cfg(not(target_os = "linux"))]
    let _ = (percent, app);
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn set_window_chrome_colors(
    background: String,
    foreground: String,
    border: String,
    page: String,
    app: AppHandle,
) {
    #[cfg(target_os = "linux")]
    if let Some(colors) =
        display_environment::ChromeColors::parse(&background, &foreground, &border, &page)
    {
        if display_environment::running_under_wsl()
            && let Ok(directory) = app.path().app_config_dir()
        {
            display_environment::remember_window_chrome(&directory, None, Some(colors.clone()));
        }
        paint_window_background(&app, &colors);
        let _ =
            app.run_on_main_thread(move || display_environment::apply_window_chrome_colors(colors));
    }
    #[cfg(not(target_os = "linux"))]
    let _ = (background, foreground, border, page, app);
}

/// Colors the surface behind the web view so no default-gray gap shows before
/// the page has painted or while the window is being resized.
#[cfg(target_os = "linux")]
fn paint_window_background(app: &AppHandle, colors: &display_environment::ChromeColors) {
    let (red, green, blue, alpha) = colors.page_rgba();
    for window in app.webview_windows().values() {
        let _ = window.set_background_color(Some(tauri::window::Color(red, green, blue, alpha)));
    }
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn cancel_git_operation(
    operation_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<bool, AppError> {
    // Serialize cancellation with publication after extraction.
    let mut transfers = state.rasters.lock().map_err(state_error)?;
    if transfers.remove(&operation_id).is_some() {
        return Ok(true);
    }
    let operations = state.active_operations.lock().map_err(state_error)?;
    let Some(cancellation) = operations.get(&operation_id) else {
        return Ok(false);
    };
    cancellation.cancel();
    Ok(true)
}

#[tauri::command]
#[specta::specta]
async fn open_repository(
    path: String,
    defer_lfs_availability: Option<bool>,
    defer_for_history_repo_ids: Option<Vec<String>>,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    let trace =
        std::env::var_os("GIT_KHRONOS_TRACE_STARTUP_STATUS").is_some_and(|value| value == "1");
    if trace {
        trace_startup_native_open_phase("command-start");
    }
    let result = tauri::async_runtime::spawn_blocking(move || {
        if trace {
            trace_startup_native_open_phase("worker-start");
        }
        let root = resolve_repository(Path::new(&path))?;
        let state = app.state::<AppState>();
        let result = register_repository_with_options(
            root,
            &state,
            &app,
            RepositoryOpenOptions {
                defer_lfs_availability: defer_lfs_availability.unwrap_or(false),
                defer_for_history_repo_ids: defer_for_history_repo_ids.unwrap_or_default(),
                ..RepositoryOpenOptions::default()
            },
        );
        if trace && result.is_ok() {
            trace_startup_native_open_phase("worker-ready");
        }
        result
    })
    .await
    .map_err(background_task_error)?;
    if trace && result.is_ok() {
        trace_startup_native_open_phase("command-ready");
    }
    result
}

// Keep this opt-in and payload-free. The PID bounds correlation to the
// restored app, even when the WebDriver log spans process cold starts.
fn trace_startup_native_open_phase(phase: &str) {
    if let Ok(since_epoch) = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH) {
        use std::io::Write;
        let _ = writeln!(
            std::io::stderr().lock(),
            "gk:startup:native-open {phase} {} {}",
            since_epoch.as_micros(),
            std::process::id()
        );
    }
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn resolve_workspace_layout_path(
    path: String,
    operation_id: String,
    app: AppHandle,
) -> Result<String, AppError> {
    let (cancellation, lease) = register_active_operation(&app, operation_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _lease = lease;
        let root = git_khronos_git_core::resolve_workspace_layout_checkout(
            Path::new(&path),
            &cancellation,
        )?;
        root.into_os_string().into_string().map_err(|_| AppError {
            kind: "workspaceLayoutFolder".into(),
            message: "The local checkout path cannot be represented in the workspace.".into(),
            hint: None,
        })
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_saved_checkout_status(
    path: String,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::SavedCheckoutStatus, AppError> {
    let (cancellation, lease) = register_active_operation(&app, operation_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _lease = lease;
        git_khronos_git_core::inspect_saved_checkout_status(Path::new(&path), &cancellation)
    })
    .await
    .map_err(background_task_error)?
}

#[allow(clippy::too_many_arguments)]
#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn clone_repository(
    remote: String,
    parent_path: String,
    folder: String,
    branch: Option<String>,
    depth: Option<u32>,
    recurse_submodules: Option<bool>,
    sparse_directories: Option<Vec<String>>,
    defer_blobs: Option<bool>,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    let (cancellation, _active_operation) = register_active_operation(&app, operation_id.clone())?;
    tauri::async_runtime::spawn_blocking(move || {
        let root = authentication::run(&app, &operation_id, None, &cancellation, true, || {
            git_clone_repository(
                &remote,
                Path::new(&parent_path),
                &folder,
                &git_khronos_git_core::CloneOptions {
                    branch: branch.as_deref(),
                    depth,
                    recurse_submodules: recurse_submodules.unwrap_or(false),
                    sparse_directories: sparse_directories.as_deref(),
                    defer_blobs: defer_blobs.unwrap_or(false),
                },
            )
        })?;
        let state = app.state::<AppState>();
        register_repository(root, &state, &app)
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn initialize_repository(
    parent_path: String,
    folder: String,
    initial_branch: String,
    create_readme: bool,
    state: tauri::State<'_, AppState>,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    let root = git_initialize_repository(
        Path::new(&parent_path),
        &folder,
        &initial_branch,
        create_readme,
    )?;
    register_repository(root, &state, &app)
}

fn register_repository(
    root: PathBuf,
    state: &tauri::State<'_, AppState>,
    app: &AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    register_repository_with_read_policy(root, state, app, false)
}

fn register_repository_with_read_policy(
    root: PathBuf,
    state: &tauri::State<'_, AppState>,
    app: &AppHandle,
    no_lazy_reads: bool,
) -> Result<RepositorySnapshot, AppError> {
    register_repository_with_options(
        root,
        state,
        app,
        RepositoryOpenOptions {
            no_lazy_reads,
            ..RepositoryOpenOptions::default()
        },
    )
}

#[derive(Default)]
struct RepositoryOpenOptions {
    no_lazy_reads: bool,
    defer_lfs_availability: bool,
    defer_for_history_repo_ids: Vec<String>,
}

fn registered_repository_id_for_open(
    repositories: &HashMap<String, Arc<RepositorySession>>,
    root: &Path,
    defer_for_history_repo_ids: &[String],
) -> Result<Option<String>, AppError> {
    // The registry stores Git's canonical checkout paths, not the renderer's
    // requested paths. A symlink or subdirectory can name the same cursor.
    let existing = repositories
        .iter()
        .find_map(|(id, session)| (session.path == root).then_some(id));
    if existing.is_some_and(|id| defer_for_history_repo_ids.contains(id)) {
        return Err(AppError {
            kind: "repositoryOpenHistoryPending".into(),
            message: "A history page is still pending for this repository.".into(),
            hint: None,
        });
    }
    Ok(existing.cloned())
}

fn register_repository_with_options(
    root: PathBuf,
    state: &tauri::State<'_, AppState>,
    app: &AppHandle,
    options: RepositoryOpenOptions,
) -> Result<RepositorySnapshot, AppError> {
    let RepositoryOpenOptions {
        no_lazy_reads,
        defer_lfs_availability,
        defer_for_history_repo_ids,
    } = options;
    let mut repositories = state.repositories.lock().map_err(state_error)?;
    let existing =
        registered_repository_id_for_open(&repositories, &root, &defer_for_history_repo_ids)?;
    let id = existing.unwrap_or_else(|| {
        let id = format!("repo-{}", state.next_id.fetch_add(1, Ordering::Relaxed));
        repositories.insert(
            id.clone(),
            Arc::new(RepositorySession {
                incoming_link_guard: state.incoming_links.guard(),
                no_lazy_reads: std::sync::atomic::AtomicBool::new(no_lazy_reads),
                pause_auto_sync: std::sync::atomic::AtomicBool::new(no_lazy_reads),
                path: root.clone(),
                operation: Mutex::new(()),
                history_cursor: Mutex::new(CommitHistoryCursor::default()),
                history_limit: AtomicUsize::new(INITIAL_HISTORY_LIMIT),
                status_limit: AtomicUsize::new(INITIAL_STATUS_LIMIT),
                show_checkpoints: AtomicBool::new(false),
            }),
        );
        id
    });
    drop(repositories);
    if no_lazy_reads {
        let session = repository_session(&id, state)?;
        session.no_lazy_reads.store(true, Ordering::Release);
        session.pause_auto_sync.store(true, Ordering::Release);
    }
    let snapshot = startup_snapshot_for_id(&id, state, defer_lfs_availability)?;
    install_repository_watcher(&id, &root, state, app);
    Ok(snapshot)
}

fn install_repository_watcher(
    repository_id: &str,
    root: &Path,
    state: &tauri::State<'_, AppState>,
    app: &AppHandle,
) {
    // Reopen can reveal a new worktrees or reftable directory. Resolve outside
    // the registry lock; the existing watcher skips paths already attached.
    let metadata = repository_watch_paths(root);
    let mut paths = vec![(root.to_owned(), RecursiveMode::NonRecursive)];
    if let Ok(metadata) = metadata {
        paths.extend(
            metadata
                .non_recursive
                .into_iter()
                .map(|path| (path, RecursiveMode::NonRecursive)),
        );
        paths.extend(
            metadata
                .recursive
                .into_iter()
                .map(|path| (path, RecursiveMode::Recursive)),
        );
    }
    let Ok(mut watchers) = state.repository_watchers.lock() else {
        return;
    };
    let watcher = match watchers.entry(repository_id.to_owned()) {
        std::collections::hash_map::Entry::Occupied(entry) => entry.into_mut(),
        std::collections::hash_map::Entry::Vacant(entry) => {
            let event_repository_id = repository_id.to_owned();
            let event_app = app.clone();
            let Ok(backend) =
                notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
                    let Ok(event) = result else { return };
                    if matches!(event.kind, EventKind::Access(_)) {
                        return;
                    }
                    let _ = RepositoryChanged {
                        repository_id: event_repository_id.clone(),
                    }
                    .emit(&event_app);
                })
            else {
                return;
            };
            entry.insert(repository_watcher::RepositoryWatcher::new(backend))
        }
    };
    watcher.attach(paths);
}

// Opt-in timestamps for comparing the native snapshot boundary with WebView
// performance.timeOrigin. Never include a repository path or request payload.
fn trace_initial_status_phase(phase: &str) {
    if let Ok(since_epoch) = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH) {
        use std::io::Write;
        let _ = writeln!(
            std::io::stderr().lock(),
            "gk:startup:native-status {phase} {}",
            since_epoch.as_micros()
        );
    }
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn refresh_repository(
    repo_id: String,
    include_initial_file_status: Option<bool>,
    startup_checkout: Option<git_khronos_git_core::StartupCheckout>,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    let initial = include_initial_file_status.unwrap_or(false);
    let trace = initial
        && std::env::var_os("GIT_KHRONOS_TRACE_STARTUP_STATUS").is_some_and(|value| value == "1");
    if trace {
        trace_initial_status_phase("command-start");
    }
    let result = tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let result = snapshot_for_id(&repo_id, &state, initial, startup_checkout.as_ref());
        if trace && result.is_ok() {
            trace_initial_status_phase("snapshot-ready");
        }
        result
    })
    .await
    .map_err(background_task_error)?;
    if trace && result.is_ok() {
        trace_initial_status_phase("command-ready");
    }
    result
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn refresh_repository_status(
    repo_id: String,
    startup_checkout: Option<git_khronos_git_core::StartupCheckout>,
    app: AppHandle,
) -> Result<RepositoryStatus, AppError> {
    let trace = startup_checkout.is_some()
        && std::env::var_os("GIT_KHRONOS_TRACE_STARTUP_STATUS").is_some_and(|value| value == "1");
    if trace {
        trace_initial_status_phase("anchored-status-start");
        trace_initial_status_phase("command-start");
    }
    let result = tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let result = session.with_read_policy(|| {
            let limit = session.status_limit.load(Ordering::Relaxed);
            match startup_checkout {
                Some(checkout) => git_khronos_git_core::status_for_startup_checkout(
                    &session.path,
                    limit,
                    &checkout,
                ),
                None => status_with_entry_limit_fast(&session.path, limit),
            }
        });
        if trace && result.is_ok() {
            trace_initial_status_phase("snapshot-ready");
        }
        result
    })
    .await
    .map_err(background_task_error)?;
    if trace && result.is_ok() {
        trace_initial_status_phase("command-ready");
    }
    result
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn diagnose_signing(repo_id: String, app: AppHandle) -> Result<SigningDiagnostic, AppError> {
    with_repository_background_read(repo_id, app, git_signing_diagnostic).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn set_checkpoint_visibility(
    repo_id: String,
    show: bool,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let _operation = session.operation.lock().map_err(state_error)?;
        set_session_checkpoint_visibility(repo_id, &session, show)
    })
    .await
    .map_err(background_task_error)?
}

fn reset_snapshot_cursor(
    cursor: &mut CommitHistoryCursor,
    path: &Path,
    data: &RepositoryData,
    show_checkpoints: bool,
) -> Result<(), AppError> {
    if data.history_truncated {
        cursor.reset_from_snapshot(path, data, show_checkpoints)?;
    } else {
        // The snapshot already proved there is no older page. A new ref
        // becomes visible through the next snapshot, not an exhausted cursor.
        *cursor = CommitHistoryCursor::default();
    }
    Ok(())
}

fn set_session_checkpoint_visibility(
    repo_id: String,
    session: &RepositorySession,
    show: bool,
) -> Result<RepositorySnapshot, AppError> {
    session.with_read_policy(|| {
        let data = snapshot_with_limits_fast_and_checkpoint_visibility(
            &session.path,
            session.history_limit.load(Ordering::Relaxed),
            session.status_limit.load(Ordering::Relaxed),
            show,
        )?;
        let mut cursor = CommitHistoryCursor::default();
        reset_snapshot_cursor(&mut cursor, &session.path, &data, show)?;
        *session.history_cursor.lock().map_err(state_error)? = cursor;
        session.show_checkpoints.store(show, Ordering::Relaxed);
        Ok(RepositorySnapshot {
            id: repo_id,
            show_checkpoints: show,
            data,
        })
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn load_more_commits(repo_id: String, app: AppHandle) -> Result<CommitHistoryPage, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        // Snapshot refreshes reset the cursor. Keep the page and its retained
        // snapshot limit in the same repository operation as that reset.
        let _operation = session.operation.lock().map_err(state_error)?;
        let page = session.with_read_policy(|| {
            session
                .history_cursor
                .lock()
                .map_err(state_error)?
                .next_page(&session.path, HISTORY_PAGE_SIZE)
        })?;
        let limit = session.history_limit.load(Ordering::Relaxed);
        session
            .history_limit
            .store(limit.saturating_add(page.commits.len()), Ordering::Relaxed);
        Ok(page)
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn review_commit_note(
    repo_id: String,
    oid: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::commit_notes::CommitNoteReview, AppError> {
    with_repository_background_read(repo_id, app, move |path| {
        git_khronos_git_core::commit_notes::review(path, &oid)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn save_commit_note(
    repo_id: String,
    review: git_khronos_git_core::commit_notes::CommitNoteReview,
    text: Option<String>,
    app: AppHandle,
) -> Result<(), AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::commit_notes::save(path, &review, text.as_deref())
    })
    .await
}

#[tauri::command]
#[specta::specta]
async fn list_scalar_registrations() -> Result<Vec<String>, AppError> {
    tauri::async_runtime::spawn_blocking(
        git_khronos_git_core::porcelain_reports::scalar_registrations,
    )
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn preview_history_drop(
    repo_id: String,
    tip: String,
    oid: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::porcelain_reports::HistoryDropPreview, AppError> {
    with_repository_background_read(repo_id, app, move |path| {
        git_khronos_git_core::porcelain_reports::preview_history_drop(path, &tip, &oid)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn describe_commit(
    repo_id: String,
    oid: String,
    app: AppHandle,
) -> Result<Option<String>, AppError> {
    with_repository_background_read(repo_id, app, move |path| {
        git_khronos_git_core::revision_reports::version_description(path, &oid)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn summarize_contributors(
    repo_id: String,
    tip: String,
    base: Option<String>,
    app: AppHandle,
) -> Result<git_khronos_git_core::revision_reports::ContributorSummary, AppError> {
    with_repository_background_read(repo_id, app, move |path| {
        git_khronos_git_core::revision_reports::contributor_summary(path, &tip, base.as_deref())
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn search_repository_content(
    repo_id: String,
    query: String,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::content_search::ContentSearchPage, AppError> {
    let (cancel, lease) = register_active_operation(&app, operation_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _lease = lease;
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        git_khronos_git_core::without_lazy_fetch_cancellable(&cancel, || {
            git_khronos_git_core::content_search::search(&session.path, &query)
        })
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn search_tracked_files(
    repo_id: String,
    query: String,
    limit: usize,
    operation_id: Option<String>,
    app: AppHandle,
) -> Result<TrackedFileSearch, AppError> {
    let registered = operation_id
        .map(|id| register_active_operation(&app, id))
        .transpose()?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let search = || git_search_tracked_files(&session.path, &query, limit);
        match registered {
            Some((cancellation, _lease)) => {
                git_khronos_git_core::without_lazy_fetch_cancellable(&cancellation, search)
            }
            None => session.with_read_policy(search),
        }
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_previous_local_branch(
    repo_id: String,
    app: AppHandle,
) -> Result<Option<String>, AppError> {
    with_repository_background_read(repo_id, app, git_khronos_git_core::previous_local_branch).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn load_reflog(repo_id: String, app: AppHandle) -> Result<ReflogPage, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        session.with_read_policy(|| git_reflog_entries(&session.path, 250))
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn load_more_changes(repo_id: String, app: AppHandle) -> Result<RepositoryStatus, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let _operation = session.operation.lock().map_err(state_error)?;
        let current = session.status_limit.load(Ordering::Relaxed);
        let next = current.saturating_add(STATUS_PAGE_SIZE);
        let status = session.with_read_policy(|| status_with_entry_limit(&session.path, next))?;
        session.status_limit.store(next, Ordering::Relaxed);
        Ok(status)
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn open_repository_in_file_manager(
    repo_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), AppError> {
    let session = repository_session(&repo_id, &state)?;
    open_path_in_file_manager(&session.path).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn reveal_working_file(
    repo_id: String,
    path: String,
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<(), AppError> {
    if window.label() != "main" {
        return Err(AppError {
            kind: "fileRevealWindowUnavailable".into(),
            message: "Working file selection is available in the main window.".into(),
            hint: None,
        });
    }
    let path = with_repository_background_read(repo_id, app, move |root| {
        git_khronos_git_core::resolve_working_file_for_reveal(root, &path)
    })
    .await?;
    reveal_in_file_manager(&path).await
}

async fn reveal_in_file_manager(path: &Path) -> Result<(), AppError> {
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    {
        let unavailable = || AppError {
            kind: "fileRevealUnavailable".into(),
            message: "The system file manager could not select the working file.".into(),
            hint: Some(
                "Check that the file manager supports selecting files and try again.".into(),
            ),
        };
        #[cfg(target_os = "linux")]
        let mut command = {
            let uri = tauri::Url::from_file_path(path).map_err(|_| unavailable())?;
            // dbus-send uses commas as array separators. Quote embedded
            // commas as URI data, so a literal name remains one item.
            let item = format!("array:string:{}", uri.as_str().replace(',', "%2C"));
            let mut command =
                tokio::process::Command::from(git_khronos_git_core::host_command("dbus-send"));
            command.args([
                "--session",
                "--type=method_call",
                "--print-reply",
                "--reply-timeout=2000",
                "--dest=org.freedesktop.FileManager1",
                "/org/freedesktop/FileManager1",
                "org.freedesktop.FileManager1.ShowItems",
                &item,
                "string:",
            ]);
            command
        };
        #[cfg(target_os = "macos")]
        let mut command = {
            let mut command = tokio::process::Command::new("/usr/bin/open");
            command.arg("-R").arg(path);
            command
        };
        command
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .kill_on_drop(true);
        // Do not turn an unknown or failed selection into a successful
        // directory open. The user asked for this exact file.
        match tokio::time::timeout(std::time::Duration::from_secs(3), command.status()).await {
            Ok(Ok(status)) if status.success() => Ok(()),
            _ => Err(unavailable()),
        }
    }
    #[cfg(windows)]
    {
        let path = path.to_owned();
        tauri::async_runtime::spawn_blocking(move || select_in_windows_explorer(&path))
            .await
            .map_err(background_task_error)?
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    {
        let _ = path;
        Err(AppError {
            kind: "fileRevealUnsupported".into(),
            message: "Selecting working files in the system file manager is not supported on this platform.".into(),
            hint: None,
        })
    }
}

#[cfg(windows)]
#[allow(unsafe_code)]
fn select_in_windows_explorer(path: &Path) -> Result<(), AppError> {
    use std::{os::windows::ffi::OsStrExt, ptr};
    use windows_sys::Win32::{
        System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx, CoTaskMemFree, CoUninitialize},
        UI::Shell::{SHOpenFolderAndSelectItems, SHParseDisplayName},
    };
    let unavailable = || AppError {
        kind: "fileRevealUnavailable".into(),
        message: "Windows Explorer could not select the working file.".into(),
        hint: None,
    };
    let mut name: Vec<u16> = path.as_os_str().encode_wide().collect();
    if name.contains(&0) {
        return Err(unavailable());
    }
    name.push(0);
    // SAFETY: This synchronous call runs on a blocking worker, uses a
    // null reserved argument, and balances successful COM initialization.
    if unsafe { CoInitializeEx(ptr::null(), COINIT_APARTMENTTHREADED as u32) } < 0 {
        return Err(unavailable());
    }
    let mut item = ptr::null_mut();
    // SAFETY: The zero-terminated path and output pointer are live. We
    // select the returned absolute item ID (count zero), never execute it.
    let result = unsafe {
        let parsed = SHParseDisplayName(
            name.as_ptr(),
            ptr::null_mut(),
            &mut item,
            0,
            ptr::null_mut(),
        );
        let selected = parsed >= 0
            && !item.is_null()
            && SHOpenFolderAndSelectItems(item, 0, ptr::null(), 0) >= 0;
        if !item.is_null() {
            CoTaskMemFree(item.cast());
        }
        CoUninitialize();
        selected
    };
    if result { Ok(()) } else { Err(unavailable()) }
}

#[tauri::command]
#[specta::specta]
async fn open_external_url(url: String) -> Result<(), AppError> {
    validate_external_url(&url)?;

    #[cfg(target_os = "linux")]
    {
        open_with_linux_desktop(&url).await
    }
    #[cfg(target_os = "macos")]
    {
        let child = tokio::process::Command::new("open").arg(&url).spawn();
        await_desktop_opener(
            child,
            std::time::Duration::from_millis(500),
            browser_unavailable,
        )
        .await
    }
    #[cfg(target_os = "windows")]
    {
        let child = tokio::process::Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", &url])
            .spawn();
        await_desktop_opener(
            child,
            std::time::Duration::from_millis(500),
            browser_unavailable,
        )
        .await
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    {
        Err(AppError {
            kind: "externalUrlUnsupported".into(),
            message: "Opening external links is not supported on this platform.".into(),
            hint: None,
        })
    }
}

/// Determined once during startup so link opening never re-probes the host.
#[cfg(target_os = "linux")]
static WSL_HOST: std::sync::OnceLock<bool> = std::sync::OnceLock::new();

#[cfg(target_os = "linux")]
fn running_under_wsl() -> bool {
    *WSL_HOST.get_or_init(display_environment::running_under_wsl)
}

#[cfg(target_os = "linux")]
async fn open_with_linux_desktop(url: &str) -> Result<(), AppError> {
    let linux_browser = || {
        await_desktop_opener(
            tokio::process::Command::from(git_khronos_git_core::host_command("xdg-open"))
                .arg(url)
                .spawn(),
            std::time::Duration::from_millis(500),
            browser_unavailable,
        )
    };
    if !running_under_wsl() {
        return linux_browser().await;
    }
    // Under WSL the user's browser lives on the Windows host; a Linux opener
    // is only a fallback.
    if let Some(powershell) = windows_powershell() {
        // The link travels in an environment variable, never in command text.
        let wsl_env = match std::env::var("WSLENV") {
            Ok(existing) if !existing.is_empty() => format!("{existing}:GK_OPEN_URL"),
            _ => "GK_OPEN_URL".to_owned(),
        };
        let script = "Start-Process -FilePath $env:GK_OPEN_URL";
        // Some WSL installs lose the binary-format handler for Windows
        // programs, but the interop launcher still runs them.
        for through_init in [true, false] {
            let mut command = if through_init {
                let mut command = tokio::process::Command::new("/init");
                command.arg(&powershell);
                command
            } else {
                tokio::process::Command::new(&powershell)
            };
            let opened = await_desktop_opener(
                command
                    .args(["-NoProfile", "-NonInteractive", "-Command", script])
                    .env("GK_OPEN_URL", url)
                    .env("WSLENV", &wsl_env)
                    .spawn(),
                std::time::Duration::from_millis(3_000),
                browser_unavailable,
            )
            .await;
            if opened.is_ok() {
                return opened;
            }
        }
    }
    linux_browser().await
}

/// Locates the Windows host's PowerShell from the inherited PATH, which WSL
/// populates with the host's system directories.
#[cfg(target_os = "linux")]
fn windows_powershell() -> Option<std::path::PathBuf> {
    let path = std::env::var_os("PATH")?;
    let found = std::env::split_paths(&path)
        .filter(|entry| {
            entry
                .to_string_lossy()
                .to_ascii_lowercase()
                .trim_end_matches('/')
                .ends_with("/windows/system32/windowspowershell/v1.0")
        })
        .map(|entry| entry.join("powershell.exe"))
        .find(|candidate| candidate.is_file());
    found.or_else(|| {
        let fallback = std::path::PathBuf::from(
            "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe",
        );
        fallback.is_file().then_some(fallback)
    })
}

#[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
fn browser_unavailable() -> AppError {
    AppError {
        kind: "externalUrlUnavailable".into(),
        message: "The link could not be opened.".into(),
        hint: Some("Check that a default web browser is installed and available.".into()),
    }
}

#[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
async fn await_desktop_opener(
    child: std::io::Result<tokio::process::Child>,
    deadline: std::time::Duration,
    unavailable: fn() -> AppError,
) -> Result<(), AppError> {
    let mut child = child.map_err(|_| unavailable())?;
    match tokio::time::timeout(deadline, child.wait()).await {
        Ok(Ok(status)) if status.success() => Ok(()),
        Ok(_) => Err(unavailable()),
        Err(_) => {
            // Some launchers remain attached to the desktop app. Stop
            // waiting on the UI, but reap the helper when it eventually exits.
            tokio::spawn(async move {
                let _ = child.wait().await;
            });
            Ok(())
        }
    }
}

fn validate_external_url(url: &str) -> Result<(), AppError> {
    if url.len() <= 2_048 && url.starts_with("https://") && !url.chars().any(char::is_control) {
        return Ok(());
    }
    Err(AppError {
        kind: "invalidExternalUrl".into(),
        message: "Only secure HTTPS links can be opened.".into(),
        hint: None,
    })
}

#[tauri::command]
#[specta::specta]
fn toggle_fullscreen(window: tauri::Window) -> Result<bool, AppError> {
    let fullscreen = window.is_fullscreen().map_err(|_| AppError {
        kind: "windowStateUnavailable".into(),
        message: "The window state could not be read.".into(),
        hint: Some("Try the fullscreen shortcut again.".into()),
    })?;
    window.set_fullscreen(!fullscreen).map_err(|_| AppError {
        kind: "fullscreenUnavailable".into(),
        message: "Fullscreen mode could not be changed.".into(),
        hint: Some("The current desktop environment may not support this window operation.".into()),
    })?;
    Ok(!fullscreen)
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn stage_all(repo_id: String, app: AppHandle) -> Result<RepositoryStatus, AppError> {
    mutate_working_tree_background(repo_id, app, git_stage_all).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn unstage_all(repo_id: String, app: AppHandle) -> Result<RepositoryStatus, AppError> {
    mutate_working_tree_background(repo_id, app, git_unstage_all).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn stage_path(
    repo_id: String,
    path: String,
    app: AppHandle,
) -> Result<RepositoryStatus, AppError> {
    mutate_working_tree_background(repo_id, app, move |repository| {
        git_stage_path(repository, &path)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn unstage_path(
    repo_id: String,
    path: String,
    app: AppHandle,
) -> Result<RepositoryStatus, AppError> {
    mutate_working_tree_background(repo_id, app, move |repository| {
        git_unstage_path(repository, &path)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn stage_worktree_rename(
    repo_id: String,
    source: String,
    destination: String,
    app: AppHandle,
) -> Result<RepositoryStatus, AppError> {
    mutate_working_tree_background(repo_id, app, move |repository| {
        git_khronos_git_core::stage_worktree_rename(repository, &source, &destination)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn unstage_index_rename(
    repo_id: String,
    source: String,
    destination: String,
    app: AppHandle,
) -> Result<RepositoryStatus, AppError> {
    mutate_working_tree_background(repo_id, app, move |repository| {
        git_khronos_git_core::unstage_index_rename(repository, &source, &destination)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn discard_path(
    repo_id: String,
    path: String,
    untracked: bool,
    app: AppHandle,
) -> Result<RepositoryStatus, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        mutate_with_discard_recovery(
            &repo_id,
            &state,
            |repository| {
                let plan = prepare_discard(repository, Some(vec![path.clone()]))?;
                if untracked != (plan.preview.untracked > 0) {
                    return Err(AppError {
                        kind: "staleWorkingTreeFile".into(),
                        message: "That file's status changed before discarding.".into(),
                        hint: Some("Refresh and review a new discard preview.".into()),
                    });
                }
                Ok(plan)
            },
            working_tree_status,
        )
    })
    .await
    .map_err(background_task_error)?
}

#[derive(Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
struct PreparedDiscard {
    token: String,
    #[serde(flatten)]
    preview: DiscardPreview,
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn preview_discard(
    repo_id: String,
    paths: Option<Vec<String>>,
    app: AppHandle,
) -> Result<PreparedDiscard, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let _operation = session.operation.lock().map_err(state_error)?;
        let plan = prepare_discard(&session.path, paths)?;
        let token = state.next_id.fetch_add(1, Ordering::Relaxed).to_string();
        let preview = plan.preview.clone();
        let mut plans = state.discard_plans.lock().map_err(state_error)?;
        plans.retain(|_, (repository, _)| repository != &repo_id);
        plans.insert(token.clone(), (repo_id, plan));
        Ok(PreparedDiscard { token, preview })
    })
    .await
    .map_err(background_task_error)?
}

fn remove_discard_plan(
    state: &AppState,
    repo_id: &str,
    token: &str,
) -> Result<Option<DiscardPlan>, AppError> {
    let mut plans = state.discard_plans.lock().map_err(state_error)?;
    if !plans
        .get(token)
        .is_some_and(|(repository, _)| repository == repo_id)
    {
        return Ok(None);
    }
    Ok(plans.remove(token).map(|(_, plan)| plan))
}

fn take_discard_plan(
    state: &AppState,
    repo_id: &str,
    token: &str,
) -> Result<DiscardPlan, AppError> {
    remove_discard_plan(state, repo_id, token)?.ok_or_else(|| AppError {
        kind: "staleDiscard".into(),
        message: "That discard preview expired.".into(),
        hint: Some("Review a new preview before discarding.".into()),
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn release_discard_preview(
    repo_id: String,
    token: String,
    app: AppHandle,
) -> Result<(), AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        drop(remove_discard_plan(
            &app.state::<AppState>(),
            &repo_id,
            &token,
        )?);
        Ok(())
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn discard_changes(
    repo_id: String,
    token: String,
    app: AppHandle,
) -> Result<DiscardResult, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let _operation = session.operation.lock().map_err(state_error)?;
        let plan = take_discard_plan(&state, &repo_id, &token)?;
        let id = execute_prepared_discard_with_recovery(&repo_id, &state, &session, &plan)?;
        Ok(DiscardResult {
            id,
            status: working_tree_status(repo_id, &session).map_err(discard_refresh_error)?,
        })
    })
    .await
    .map_err(background_task_error)?
}

#[derive(Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
struct DiscardResult {
    id: String,
    status: RepositoryStatus,
}

#[derive(Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
struct AppliedDiscardRecovery {
    status: RepositoryStatus,
    affected_toolbar: bool,
}

#[derive(Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
struct DiscardRecoveryActionError {
    #[serde(flatten)]
    error: AppError,
    affected_toolbar: bool,
}

impl From<AppError> for DiscardRecoveryActionError {
    fn from(error: AppError) -> Self {
        Self {
            error,
            affected_toolbar: false,
        }
    }
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn load_discard_recoveries(
    repo_id: String,
    app: AppHandle,
) -> Result<Vec<DiscardRecoveryInfo>, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let _operation = session.operation.lock().map_err(state_error)?;
        discarded_change_recoveries(&session.path)
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn apply_saved_discard(
    repo_id: String,
    id: String,
    reverse: bool,
    expected_sha256: Option<String>,
    app: AppHandle,
) -> Result<AppliedDiscardRecovery, DiscardRecoveryActionError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let _operation = session.operation.lock().map_err(state_error)?;
        let affected_toolbar = apply_discard_recovery_record_reviewed(
            &repo_id,
            &state,
            &session,
            Some(&id),
            reverse,
            expected_sha256.as_deref(),
        )?;
        let status =
            working_tree_status(repo_id, &session).map_err(|error| DiscardRecoveryActionError {
                error: discard_recovery_refresh_error(error, reverse),
                affected_toolbar,
            })?;
        Ok(AppliedDiscardRecovery {
            status,
            affected_toolbar,
        })
    })
    .await
    .map_err(|error| DiscardRecoveryActionError::from(background_task_error(error)))?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn forget_saved_discard(
    repo_id: String,
    id: String,
    expected_sha256: Option<String>,
    app: AppHandle,
) -> Result<bool, DiscardRecoveryActionError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let _operation = session.operation.lock().map_err(state_error)?;
        forget_discard_recovery_record_reviewed(
            &repo_id,
            &state,
            &session,
            &id,
            expected_sha256.as_deref(),
        )
    })
    .await
    .map_err(|error| DiscardRecoveryActionError::from(background_task_error(error)))?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn ignore_path(
    repo_id: String,
    path: String,
    pattern_kind: String,
    stop_tracking: bool,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let _operation = session.operation.lock().map_err(state_error)?;
        execute_ignore_with_refresh(&session.path, &path, &pattern_kind, stop_tracking, || {
            build_snapshot(repo_id, &session)
        })
    })
    .await
    .map_err(background_task_error)?
}

fn execute_ignore_with_refresh<T>(
    repository: &Path,
    path: &str,
    pattern_kind: &str,
    stop_tracking: bool,
    refresh: impl FnOnce() -> Result<T, AppError>,
) -> Result<T, AppError> {
    git_ignore_path(repository, path, pattern_kind, stop_tracking)?;
    refresh().map_err(|error| {
        let guidance = "Refresh the repository and inspect .gitignore and the index before retrying.";
        let hint = error
            .hint
            .map(|detail| format!("{guidance} Refresh details: {detail}"))
            .unwrap_or_else(|| guidance.into());
        AppError {
            kind: "ignoreRuleRefreshFailed".into(),
            message: format!(
                "The ignore operation completed, but the repository view could not be refreshed: {}",
                error.message
            ),
            hint: Some(hint),
        }
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
#[allow(clippy::too_many_arguments)]
async fn commit_changes(
    repo_id: String,
    message: String,
    amend: bool,
    skip_hooks: bool,
    sign: bool,
    policy: Option<git_khronos_git_core::CommitPolicy>,
    fixup_target: Option<git_khronos_git_core::CommitFixupTarget>,
    operation_id: Option<String>,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    if let Some(operation_id) = operation_id {
        if amend || fixup_target.is_some() {
            return Err(AppError {
                kind: "commitCancellationUnavailable".into(),
                message: "Only an ordinary commit can be canceled.".into(),
                hint: None,
            });
        }
        let (cancellation, operation) = register_active_operation(&app, operation_id)?;
        return tauri::async_runtime::spawn_blocking(move || {
            let _active = operation;
            let state = app.state::<AppState>();
            mutate_and_refresh(&repo_id, &state, move |path| {
                git_khronos_git_core::commit_with_cancellation(
                    path,
                    &message,
                    skip_hooks,
                    Some(sign),
                    &policy.unwrap_or_default(),
                    &cancellation,
                )
            })
        })
        .await
        .map_err(background_task_error)?;
    }
    mutate_and_refresh_background(repo_id, app, move |path| {
        if let Some(target) = fixup_target {
            let policy = policy.unwrap_or_default();
            if amend || policy.sign_off || policy.allow_empty || policy.author.is_some() || policy.committer.is_some() {
                return Err(AppError {
                    kind: "invalidFixupPolicy".to_owned(),
                    message: "Fixup commits use Git's generated fixup message and cannot amend or override commit identity.".to_owned(),
                    hint: Some("Return to ordinary commit mode before changing commit identity, sign-off or empty-commit policy.".to_owned()),
                });
            }
            git_khronos_git_core::create_fixup_commit(path, &target, skip_hooks, Some(sign))
        } else {
            git_khronos_git_core::commit_with_policy(
                path,
                &message,
                amend,
                skip_hooks,
                Some(sign),
                &policy.unwrap_or_default(),
            )
        }
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn update_head_message(
    repo_id: String,
    checkout: git_khronos_git_core::CommitRewriteCheckout,
    message: String,
    skip_hooks: bool,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_update_head_message(
            path,
            &checkout.head_oid,
            checkout.branch.as_deref(),
            &message,
            skip_hooks,
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn edit_commit(
    repo_id: String,
    checkout: git_khronos_git_core::CommitRewriteCheckout,
    target_oid: String,
    message: String,
    author: CommitAuthorInput,
    skip_hooks: bool,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_edit_commit(
            path,
            &checkout.head_oid,
            checkout.branch.as_deref(),
            &target_oid,
            &message,
            &author,
            skip_hooks,
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn checkout_branch(
    repo_id: String,
    name: String,
    review: Option<BranchIntegrationReview>,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| match review.as_ref() {
        Some(review) => git_checkout_branch_for_integration(path, &name, review),
        None => git_checkout_branch(path, &name),
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn checkout_remote_branch(
    repo_id: String,
    name: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_checkout_remote_branch(path, &name)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn sync_checkout_remote_branch(
    repo_id: String,
    name: String,
    operation_id: String,
    app: AppHandle,
) -> Result<RemoteCheckoutResult, AppError> {
    let (cancellation, _active_operation) = register_active_operation(&app, operation_id.clone())?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let _operation = session.operation.lock().map_err(state_error)?;
        let outcome = authentication::run(
            &app,
            &operation_id,
            Some(&repo_id),
            &cancellation,
            true,
            || {
                git_khronos_git_core::sync_checkout_remote_branch(
                    &session.path,
                    &name,
                    &cancellation,
                )
            },
        )?;
        let snapshot = build_snapshot(repo_id, &session).map_err(|error| AppError {
            kind: "remoteCheckoutRefreshFailed".into(),
            message: format!(
                "The remote checkout completed, but the repository could not refresh: {}",
                error.message
            ),
            hint: Some("Refresh the repository and inspect the branch before retrying.".into()),
        })?;
        Ok(RemoteCheckoutResult { snapshot, outcome })
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn delete_checkpoint_reference(
    repo_id: String,
    reference: String,
    expected_oid: String,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    let session = repository_session(&repo_id, &state)?;
    let _operation = session.operation.lock().map_err(state_error)?;
    git_delete_checkpoint_reference(&session.path, &reference, &expected_oid)?;
    build_snapshot(repo_id, &session).map_err(|error| AppError {
        kind: "checkpointDeletedRefreshFailed".into(),
        message: format!(
            "The checkpoint reference was deleted, but the repository could not refresh: {}",
            error.message
        ),
        hint: Some("Refresh the repository to update its history.".into()),
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn delete_original_reference(
    repo_id: String,
    reference: String,
    expected_oid: String,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    let session = repository_session(&repo_id, &state)?;
    let _operation = session.operation.lock().map_err(state_error)?;
    git_delete_original_reference(&session.path, &reference, &expected_oid)?;
    build_snapshot(repo_id, &session).map_err(|error| AppError {
        kind: "originalReferenceDeletedRefreshFailed".into(),
        message: format!(
            "The original reference was deleted, but history could not refresh: {}",
            error.message
        ),
        hint: Some(
            "Refresh the repository to update its history. Do not repeat the deletion.".into(),
        ),
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn create_branch(
    repo_id: String,
    name: String,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |path| git_create_branch(path, &name))
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn create_branch_at(
    repo_id: String,
    name: String,
    oid: String,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |path| {
        git_create_branch_at(path, &name, &oid)
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn create_branch_reference(
    repo_id: String,
    name: String,
    oid: String,
    review: Option<git_khronos_git_core::IssueBranchReview>,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |path| match review {
        Some(review) => {
            git_khronos_git_core::create_reviewed_issue_branch(path, &name, &oid, &review)
        }
        None => git_create_branch_reference(path, &name, &oid),
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn fast_forward_local_branch(
    repo_id: String,
    branch: String,
    expected_branch_oid: String,
    current_branch: String,
    expected_head_oid: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_khronos_git_core::fast_forward_local_branch(
            path,
            &branch,
            &expected_branch_oid,
            &current_branch,
            &expected_head_oid,
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn create_worktree(
    repo_id: String,
    parent_path: String,
    folder: String,
    branch: String,
    base: String,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |path| {
        git_create_worktree(path, Path::new(&parent_path), &folder, &branch, &base)
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn create_worktree_for_branch(
    repo_id: String,
    parent_path: String,
    folder: String,
    branch: String,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |path| {
        git_create_worktree_for_branch(path, Path::new(&parent_path), &folder, &branch)
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn set_worktree_locked(
    repo_id: String,
    path: String,
    locked: bool,
    reason: Option<String>,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |repository| {
        git_set_worktree_locked(repository, &path, locked, reason.as_deref())
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn remove_worktree(
    repo_id: String,
    path: String,
    delete_branch: bool,
    force: bool,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    let target = PathBuf::from(&path);
    let is_open = state
        .repositories
        .lock()
        .map_err(state_error)?
        .values()
        .any(|session| session.path == target);
    if is_open {
        return Err(AppError {
            kind: "openWorktree".into(),
            message: "Close that worktree's repository tab before removing it.".into(),
            hint: None,
        });
    }
    mutate_and_refresh(&repo_id, &state, |repository| {
        git_remove_worktree(repository, &path, delete_branch, force)
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn move_worktree(
    repo_id: String,
    request: git_khronos_git_core::WorktreeMove,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let target = std::fs::canonicalize(&request.path).map_err(|error| AppError {
            kind: "worktreeMoveUnavailable".into(),
            message: format!("Could not inspect the selected worktree: {error}"),
            hint: Some("Refresh and review its path before retrying.".into()),
        })?;
        let is_open = state
            .repositories
            .lock()
            .map_err(state_error)?
            .values()
            .any(|session| std::fs::canonicalize(&session.path).is_ok_and(|path| path == target));
        if is_open {
            return Err(AppError {
                kind: "openWorktree".into(),
                message: "Close that worktree's repository tab before moving it.".into(),
                hint: None,
            });
        }
        mutate_and_refresh(&repo_id, &state, |path| {
            git_khronos_git_core::move_worktree(path, &request)
        })
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn repair_worktree(
    repo_id: String,
    request: git_khronos_git_core::WorktreeRepair,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let actual = std::fs::canonicalize(&request.actual_path).map_err(|error| AppError {
            kind: "worktreeRepairUnavailable".into(),
            message: format!("Could not inspect the actual worktree: {error}"),
            hint: Some("Choose its existing directory and retry.".into()),
        })?;
        let sessions = state.repositories.lock().map_err(state_error)?;
        if sessions.values().any(|session| {
            session.path == Path::new(&request.path)
                || std::fs::canonicalize(&session.path).is_ok_and(|path| path == actual)
        }) {
            return Err(AppError {
                kind: "openWorktree".into(),
                message:
                    "Close the old and actual worktree tabs before repairing its registration."
                        .into(),
                hint: None,
            });
        }
        drop(sessions);
        mutate_and_refresh(&repo_id, &state, |path| {
            git_khronos_git_core::repair_worktree(path, &request)
        })
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn worktree_registration_review(
    repo_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::WorktreeRegistrationReview, AppError> {
    with_repository_background(
        repo_id,
        app,
        git_khronos_git_core::review_worktree_registrations,
    )
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn submodule_state_review(
    repo_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::SubmoduleStateReview, AppError> {
    with_repository_background(repo_id, app, git_khronos_git_core::review_submodule_state).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn sync_submodule_url(
    repo_id: String,
    request: git_khronos_git_core::SubmoduleUrlSync,
    app: AppHandle,
) -> Result<git_khronos_git_core::SubmoduleUrlSyncResult, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::sync_submodule_url(path, &request)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn set_submodule_tracking_branch(
    repo_id: String,
    request: git_khronos_git_core::SubmoduleTrackingBranchChange,
    app: AppHandle,
) -> Result<git_khronos_git_core::SubmoduleTrackingBranchResult, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::set_submodule_tracking_branch(path, &request)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn checkout_recorded_submodule_commit(
    repo_id: String,
    request: git_khronos_git_core::SubmoduleRecordedCheckout,
    app: AppHandle,
) -> Result<git_khronos_git_core::SubmoduleRecordedCheckoutResult, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::checkout_recorded_submodule_commit(path, &request)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn deinit_submodule(
    repo_id: String,
    request: git_khronos_git_core::SubmoduleDeinit,
    app: AppHandle,
) -> Result<git_khronos_git_core::SubmoduleDeinitResult, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::deinit_submodule(path, &request)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn remove_submodule(
    repo_id: String,
    request: git_khronos_git_core::SubmoduleRemoval,
    app: AppHandle,
) -> Result<git_khronos_git_core::SubmoduleRemovalResult, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::remove_submodule(path, &request)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn prune_worktree_registration(
    repo_id: String,
    request: git_khronos_git_core::WorktreeRegistrationPrune,
    app: AppHandle,
) -> Result<git_khronos_git_core::WorktreeRegistrationPruneResult, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::prune_worktree_registration(path, &request)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_repository_integrity(
    repo_id: String,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::IntegrityReport, AppError> {
    let (cancellation, _operation) = register_active_operation(&app, operation_id)?;
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::inspect_integrity(path, &cancellation)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn add_submodule(
    repo_id: String,
    url: String,
    path: String,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_cancellable_background(repo_id, operation_id, app, move |repository, _| {
        git_add_submodule(repository, &url, &path)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn initialize_submodule(
    repo_id: String,
    path: String,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_cancellable_background(repo_id, operation_id, app, move |repository, _| {
        git_initialize_submodule(repository, &path)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn initialize_all_submodules(
    repo_id: String,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_cancellable_background(
        repo_id,
        operation_id,
        app,
        move |repository, cancellation| {
            git_initialize_all_submodules_cancellable(repository, cancellation)
        },
    )
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn update_submodule(
    repo_id: String,
    path: String,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_cancellable_background(
        repo_id,
        operation_id,
        app,
        move |repository, cancellation| {
            git_update_submodule_cancellable(repository, &path, cancellation)
        },
    )
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn update_all_submodules(
    repo_id: String,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_cancellable_background(
        repo_id,
        operation_id,
        app,
        move |repository, cancellation| {
            git_update_all_submodules_cancellable(repository, cancellation)
        },
    )
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn checkout_commit(
    repo_id: String,
    oid: String,
    expected_head_oid: Option<String>,
    expected_branch: Option<String>,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_checkout_commit_reviewed(
            path,
            &oid,
            expected_head_oid.as_deref(),
            expected_branch.as_deref(),
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn rename_branch(
    repo_id: String,
    old_name: String,
    new_name: String,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |path| {
        git_rename_branch(path, &old_name, &new_name)
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn set_branch_upstream(
    repo_id: String,
    branch: String,
    upstream: Option<String>,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |path| {
        git_set_branch_upstream(path, &branch, upstream.as_deref())
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn delete_branch(
    repo_id: String,
    name: String,
    force: bool,
    expected_oid: String,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |path| {
        git_delete_branch(path, &name, force, &expected_oid)
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn integrate_branch(
    repo_id: String,
    name: String,
    strategy: String,
    review: Option<BranchIntegrationReview>,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_integrate_branch(path, &name, &strategy, review.as_ref())
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn continue_merge(repo_id: String, app: AppHandle) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, git_continue_merge).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn abort_merge(repo_id: String, app: AppHandle) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, git_abort_merge).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn prepare_interactive_rebase(
    repo_id: String,
    source: String,
    target: String,
    selection_oids: Option<Vec<String>>,
    root: Option<bool>,
    app: AppHandle,
) -> Result<InteractiveRebasePlan, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_prepare_interactive_rebase(
            path,
            &source,
            &target,
            selection_oids.as_deref(),
            root.unwrap_or(false),
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
#[allow(clippy::too_many_arguments)]
async fn execute_interactive_rebase(
    repo_id: String,
    source: String,
    target: String,
    steps: Vec<InteractiveRebaseStep>,
    selection_oids: Option<Vec<String>>,
    root: Option<bool>,
    onto_oid: Option<String>,
    reviewed_tips: git_khronos_git_core::InteractiveRebaseTips,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_execute_interactive_rebase(
            path,
            &source,
            &target,
            &steps,
            selection_oids.as_deref(),
            root.unwrap_or(false),
            onto_oid.as_deref(),
            &reviewed_tips,
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn begin_rebase_split(
    repo_id: String,
    expected_head: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_begin_rebase_split(path, &expected_head)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn load_hosted_review(
    repo_id: String,
    remote: String,
    pull_number: u32,
    expected_head_oid: String,
    query: Option<git_khronos_git_core::HostedReviewQuery>,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::HostedReview, AppError> {
    let (cancellation, _operation) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |path| {
        git_khronos_git_core::load_hosted_review(
            path,
            &remote,
            pull_number,
            &expected_head_oid,
            &query.unwrap_or_default(),
            &cancellation,
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn load_hosted_inline_comments(
    repo_id: String,
    remote: String,
    query: git_khronos_git_core::HostedInlineCommentQuery,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::HostedInlineCommentPage, AppError> {
    let (cancellation, lease) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |path| {
        let _lease = lease;
        git_khronos_git_core::load_hosted_inline_comments(path, &remote, &query, &cancellation)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn load_hosted_reviewer_page(
    repo_id: String,
    remote: String,
    query: git_khronos_git_core::HostedReviewerQuery,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::HostedReviewerPage, AppError> {
    let (cancellation, _operation) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |path| {
        git_khronos_git_core::load_hosted_reviewer_page(path, &remote, query, &cancellation)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn load_hosted_issue(
    repo_id: String,
    remote: String,
    query: git_khronos_git_core::hosting_issue::HostedIssueTarget,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::hosting_issue::HostedIssueSnapshot, AppError> {
    let (cancellation, lease) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |path| {
        let _lease = lease;
        git_khronos_git_core::hosting_issue::load_hosted_issue(path, &remote, &query, &cancellation)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn load_hosted_pull_commits(
    repo_id: String,
    remote: String,
    query: git_khronos_git_core::HostedPullCommitQuery,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::HostedPullCommitPage, AppError> {
    let (cancellation, lease) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |path| {
        let _lease = lease;
        git_khronos_git_core::load_hosted_pull_commits(path, &remote, &query, &cancellation)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn load_hosted_threads(
    repo_id: String,
    remote: String,
    query: git_khronos_git_core::HostedThreadQuery,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::HostedThreadPage, AppError> {
    let (cancellation, lease) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |path| {
        let _lease = lease;
        git_khronos_git_core::load_hosted_threads(path, &remote, &query, &cancellation)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn list_ci_providers(
    repo_id: String,
    remote: String,
    app: AppHandle,
) -> Result<Vec<git_khronos_git_core::CiProviderInfo>, AppError> {
    with_repository_background_read(repo_id, app, move |path| {
        git_khronos_git_core::list_ci_providers(path, &remote)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn load_ci_runs(
    repo_id: String,
    remote: String,
    provider: git_khronos_git_core::CiProviderId,
    query: Option<git_khronos_git_core::CiRunsQuery>,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::CiRunsPage, AppError> {
    let (cancellation, _operation) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |path| {
        git_khronos_git_core::load_ci_runs(
            path,
            &remote,
            provider,
            &query.unwrap_or_default(),
            &cancellation,
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn load_ci_run_details(
    repo_id: String,
    remote: String,
    provider: git_khronos_git_core::CiProviderId,
    selection: git_khronos_git_core::CiRunSelection,
    page: u32,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::CiRunDetails, AppError> {
    let (cancellation, _operation) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |path| {
        git_khronos_git_core::load_ci_run_details(
            path,
            &remote,
            provider,
            &selection,
            page,
            &cancellation,
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
// Keep named IPC fields stable; Tauri injects the additional AppHandle.
#[allow(clippy::too_many_arguments)]
async fn load_ci_job_log(
    repo_id: String,
    remote: String,
    provider: git_khronos_git_core::CiProviderId,
    selection: git_khronos_git_core::CiRunSelection,
    page: u32,
    job: String,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::CiJobLogPreview, AppError> {
    let (cancellation, lease) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |path| {
        let _lease = lease;
        match provider {
            git_khronos_git_core::CiProviderId::GithubActions => {
                git_khronos_git_core::load_ci_job_log(
                    path,
                    &remote,
                    &selection,
                    page,
                    &job,
                    &cancellation,
                )
            }
        }
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn load_hosting_page(
    repo_id: String,
    remote: String,
    section: git_khronos_git_core::HostingSection,
    query: Option<git_khronos_git_core::HostingQuery>,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::HostingPage, AppError> {
    let (cancellation, _operation) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |path| {
        git_khronos_git_core::load_hosting_page(
            path,
            &remote,
            section,
            &query.unwrap_or_default(),
            &cancellation,
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn preview_merge(
    repo_id: String,
    request: git_khronos_git_core::MergePreviewRequest,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::MergePreview, AppError> {
    let (cancellation, _operation) = register_active_operation(&app, operation_id)?;
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::preview_merge(path, &request, &cancellation)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn compare_branches(
    repo_id: String,
    target: String,
    source: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::BranchComparison, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::compare_branches(path, &target, &source)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn prepare_merge_rebase(
    repo_id: String,
    source: String,
    target: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::MergeRebasePlan, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::prepare_merge_rebase(path, &source, &target)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn execute_merge_rebase(
    repo_id: String,
    request: git_khronos_git_core::MergeRebaseRequest,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_khronos_git_core::execute_merge_rebase(path, &request)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn export_diff_patch(
    repo_id: String,
    staged: bool,
    paths: Vec<String>,
    destination: String,
    app: AppHandle,
) -> Result<usize, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::export_patch(path, staged, &paths, std::path::Path::new(&destination))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn review_diff_patch(
    repo_id: String,
    file: String,
    target: git_khronos_git_core::PatchTarget,
    app: AppHandle,
) -> Result<git_khronos_git_core::PatchReview, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::review_patch(path, std::path::Path::new(&file), target)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn import_diff_patch(
    repo_id: String,
    request: git_khronos_git_core::PatchRequest,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_khronos_git_core::import_patch(path, &request)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn export_revision_patch(
    repo_id: String,
    base_oid: String,
    target_oid: String,
    destination: String,
    operation_id: String,
    app: AppHandle,
) -> Result<usize, AppError> {
    let (cancellation, lease) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |path| {
        let _lease = lease;
        git_khronos_git_core::export_revision_patch(
            path,
            &base_oid,
            &target_oid,
            std::path::Path::new(&destination),
            &cancellation,
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn export_commit_source_zip(
    repo_id: String,
    oid: String,
    destination: String,
    operation_id: String,
    app: AppHandle,
) -> Result<usize, AppError> {
    let (cancellation, lease) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |path| {
        let _lease = lease;
        git_khronos_git_core::export_source_zip(
            path,
            &oid,
            std::path::Path::new(&destination),
            &cancellation,
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn review_subtree_split(
    repo_id: String,
    head_oid: String,
    head_ref: String,
    prefix: String,
    branch: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::SubtreeSplitReview, AppError> {
    with_repository_background_read(repo_id, app, move |path| {
        git_khronos_git_core::review_subtree_split(path, &head_oid, &head_ref, &prefix, &branch)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn split_subtree(
    repo_id: String,
    review: git_khronos_git_core::SubtreeSplitReview,
    operation_id: String,
    app: AppHandle,
) -> Result<String, AppError> {
    let (cancellation, lease) = register_active_operation(&app, operation_id)?;
    with_repository_background(repo_id, app, move |path| {
        let _lease = lease;
        git_khronos_git_core::split_subtree(path, &review, &cancellation)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn review_git_bundle_export_range(
    repo_id: String,
    branch: String,
    expected_oid: String,
    base_oid: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::BundleExportRange, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::review_bundle_export_range(path, &branch, &expected_oid, &base_oid)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn export_git_bundle(
    repo_id: String,
    branch: String,
    expected_oid: String,
    base_oid: Option<String>,
    destination: String,
    app: AppHandle,
) -> Result<usize, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::export_bundle_with_base(
            path,
            &branch,
            &expected_oid,
            base_oid.as_deref(),
            std::path::Path::new(&destination),
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn review_git_bundle(
    repo_id: String,
    file: String,
    state: tauri::State<'_, AppState>,
) -> Result<git_khronos_git_core::BundleReview, AppError> {
    with_repository(&repo_id, &state, |path| {
        git_khronos_git_core::review_bundle(path, std::path::Path::new(&file))
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn import_git_bundle(
    repo_id: String,
    request: git_khronos_git_core::BundleRequest,
    tip: git_khronos_git_core::BundleTip,
    state: tauri::State<'_, AppState>,
) -> Result<String, AppError> {
    with_repository(&repo_id, &state, |path| {
        git_khronos_git_core::import_bundle(path, &request, &tip)
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
#[allow(clippy::too_many_arguments)]
async fn review_mail_patch_export(
    repo_id: String,
    oids: Vec<String>,
    submission_version: Option<u32>,
    cover_letter: Option<String>,
    recipients: Option<git_khronos_git_core::MailPatchRecipients>,
    in_reply_to: Option<String>,
    request_for_comments: Option<bool>,
    revision_notes: Option<String>,
    app: AppHandle,
) -> Result<git_khronos_git_core::MailPatchReview, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::review_mail_patch_submission_with_notes(
            path,
            &oids,
            submission_version,
            cover_letter,
            recipients,
            in_reply_to,
            request_for_comments.unwrap_or_default(),
            revision_notes,
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn review_mail_delivery_envelope(
    repo_id: String,
    request: git_khronos_git_core::MailPatchRequest,
    sender: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::MailDeliveryEnvelope, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::review_mail_delivery_envelope(path, &request, &sender)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn dry_run_mail_delivery(
    repo_id: String,
    request: git_khronos_git_core::MailPatchRequest,
    sender: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::MailDeliveryEnvelope, AppError> {
    with_repository_background(repo_id, app, move |path| {
        #[cfg(unix)]
        {
            git_khronos_git_core::dry_run_mail_delivery(path, &request, &sender)
        }
        #[cfg(not(unix))]
        {
            let _ = (path, request, sender);
            Err(AppError {
                kind: "mailDeliveryUnavailable".into(),
                message: "In-app git send-email dry runs are not supported on this platform."
                    .into(),
                hint: None,
            })
        }
    })
    .await
}

#[derive(Default)]
struct MailDeliveryReviewState {
    #[cfg(unix)]
    pending: std::sync::Mutex<Option<PendingMailDelivery>>,
}

#[cfg(unix)]
struct PendingMailDelivery {
    token: String,
    repo_id: String,
    path: std::path::PathBuf,
    expires: std::time::Instant,
    request: git_khronos_git_core::MailPatchRequest,
    prepared: git_khronos_git_core::PreparedMailDelivery,
    smtp: Option<git_khronos_git_core::MailSmtpTransport>,
}

#[derive(serde::Serialize, specta::Type)]
struct SystemMailDeliveryReview {
    token: String,
    envelope: git_khronos_git_core::MailDeliveryEnvelope,
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn prepare_system_mail_delivery(
    repo_id: String,
    request: git_khronos_git_core::MailPatchRequest,
    sender: String,
    smtp: Option<git_khronos_git_core::MailSmtpTransport>,
    app: AppHandle,
) -> Result<SystemMailDeliveryReview, AppError> {
    #[cfg(unix)]
    {
        use git_khronos_git_core::PreparedMailDelivery;
        let review_state = app.clone();
        let expiry_state = app.clone();
        let review_repo = repo_id.clone();
        let review = with_repository_background(repo_id, app, move |path| {
            if let Some(smtp) = &smtp {
                smtp.validate()?;
            } else {
                PreparedMailDelivery::require_system_transport()?;
            }
            let prepared = git_khronos_git_core::prepare_mail_delivery(path, &request, &sender)?;
            let mut random = [0u8; 16];
            getrandom::fill(&mut random).map_err(|_| mail_delivery_refused())?;
            let token: String = random.iter().map(|byte| format!("{byte:02x}")).collect();
            let envelope = prepared.envelope().clone();
            let state = review_state.state::<MailDeliveryReviewState>();
            *state.pending.lock().map_err(state_error)? = Some(PendingMailDelivery {
                token: token.clone(),
                repo_id: review_repo,
                path: path.to_path_buf(),
                expires: std::time::Instant::now() + std::time::Duration::from_secs(300),
                request,
                prepared,
                smtp,
            });
            Ok(SystemMailDeliveryReview { token, envelope })
        })
        .await?;
        let token = review.token.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(300)).await;
            let state = expiry_state.state::<MailDeliveryReviewState>();
            if let Ok(mut pending) = state.pending.lock()
                && pending.as_ref().is_some_and(|item| item.token == token)
            {
                pending.take();
            }
        });
        Ok(review)
    }
    #[cfg(not(unix))]
    {
        let _ = (repo_id, request, sender, smtp, app);
        Err(mail_delivery_refused())
    }
}

fn mail_delivery_refused() -> AppError {
    AppError {
        kind: "mailDeliveryRefused".into(),
        message: "The system mail review is unavailable, expired, or already used. No new delivery was attempted.".into(),
        hint: Some("Prepare a fresh review only after checking whether any earlier send was accepted.".into()),
    }
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn discard_mail_delivery_review(
    repo_id: String,
    token: String,
    app: AppHandle,
) -> Result<bool, AppError> {
    #[cfg(unix)]
    {
        let state = app.state::<MailDeliveryReviewState>();
        let retired = {
            let mut pending = state.pending.lock().map_err(state_error)?;
            if pending
                .as_ref()
                .is_some_and(|review| review.repo_id == repo_id && review.token == token)
            {
                pending.take()
            } else {
                None
            }
        };
        Ok(retired.is_some())
    }
    #[cfg(not(unix))]
    {
        let _ = (repo_id, token, app);
        Ok(false)
    }
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn confirm_system_mail_delivery(
    repo_id: String,
    token: String,
    operation_id: Option<String>,
    app: AppHandle,
) -> Result<usize, AppError> {
    #[cfg(unix)]
    {
        let review_state = app.clone();
        let review_repo = repo_id.clone();
        let active = operation_id
            .as_ref()
            .map(|id| register_active_operation(&app, id.clone()))
            .transpose()?;
        with_repository_background(repo_id, app, move |path| {
            let state = review_state.state::<MailDeliveryReviewState>();
            let review = {
                let mut pending = state.pending.lock().map_err(state_error)?;
                if !pending.as_ref().is_some_and(|item| {
                    item.token == token && item.repo_id == review_repo && item.path == path
                }) {
                    return Err(mail_delivery_refused());
                }
                pending.take().ok_or_else(mail_delivery_refused)?
            };
            if review.expires <= std::time::Instant::now() {
                return Err(mail_delivery_refused());
            }
            review.prepared.recheck(path, &review.request)?;
            if let Some(smtp) = review.smtp {
                let (Some(operation_id), Some((cancellation, _guard))) = (operation_id, active)
                else {
                    return Err(mail_delivery_refused());
                };
                if cancellation.is_cancelled() {
                    return Err(mail_delivery_refused());
                }
                authentication::run(
                    &review_state,
                    &operation_id,
                    Some(&review_repo),
                    &cancellation,
                    true,
                    || review.prepared.deliver_smtp(&smtp),
                )
            } else {
                review.prepared.deliver()
            }
        })
        .await
    }
    #[cfg(not(unix))]
    {
        let _ = (repo_id, token, operation_id, app);
        Err(mail_delivery_refused())
    }
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn preview_mail_patch_message(
    repo_id: String,
    request: git_khronos_git_core::MailPatchRequest,
    message_index: u32,
    app: AppHandle,
) -> Result<git_khronos_git_core::MailPatchMessagePreview, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::preview_mail_patch_message(path, &request, message_index)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn export_mail_patch(
    repo_id: String,
    request: git_khronos_git_core::MailPatchRequest,
    destination: String,
    app: AppHandle,
) -> Result<usize, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::export_mail_patch(path, &request, std::path::Path::new(&destination))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn suggest_kernel_mail_recipients(
    repo_id: String,
    request: git_khronos_git_core::MailPatchRequest,
    trust_checkout: bool,
    app: AppHandle,
) -> Result<git_khronos_git_core::KernelMailRecipientSuggestions, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::suggest_kernel_mail_recipients(path, &request, trust_checkout)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn check_kernel_mail_patches(
    repo_id: String,
    request: git_khronos_git_core::MailPatchRequest,
    trust_checkout: bool,
    app: AppHandle,
) -> Result<git_khronos_git_core::MailPatchWhitespaceReport, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::check_kernel_mail_patches(path, &request, trust_checkout)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn compare_mail_patch_revisions(
    repo_id: String,
    request: git_khronos_git_core::MailPatchRequest,
    previous_base: String,
    previous_tip: String,
    app: AppHandle,
) -> Result<String, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::compare_mail_patch_revisions(
            path,
            &request,
            &previous_base,
            &previous_tip,
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn compare_rebase_revisions(
    repo_id: String,
    comparison: git_khronos_git_core::RebaseComparison,
    app: AppHandle,
) -> Result<String, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::compare_rebase_revisions(path, &comparison)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn check_mail_patch_whitespace(
    repo_id: String,
    request: git_khronos_git_core::MailPatchRequest,
    app: AppHandle,
) -> Result<git_khronos_git_core::MailPatchWhitespaceReport, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::check_mail_patch_whitespace(path, &request)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn export_mail_patch_files(
    repo_id: String,
    request: git_khronos_git_core::MailPatchRequest,
    destination: String,
    app: AppHandle,
) -> Result<usize, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::export_mail_patch_files(
            path,
            &request,
            std::path::Path::new(&destination),
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn review_mail_patch_import(
    repo_id: String,
    file: String,
    state: tauri::State<'_, AppState>,
) -> Result<git_khronos_git_core::MailPatchImportReview, AppError> {
    with_repository(&repo_id, &state, |path| {
        git_khronos_git_core::review_mail_patch_import(path, std::path::Path::new(&file))
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn import_mail_patch(
    repo_id: String,
    request: git_khronos_git_core::MailPatchImportRequest,
    state: tauri::State<'_, AppState>,
) -> Result<git_khronos_git_core::MailPatchProgress, AppError> {
    with_repository(&repo_id, &state, |path| {
        git_khronos_git_core::import_mail_patch(path, &request)
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn control_mail_patch(
    repo_id: String,
    action: git_khronos_git_core::MailPatchAction,
    state: tauri::State<'_, AppState>,
) -> Result<git_khronos_git_core::MailPatchProgress, AppError> {
    with_repository(&repo_id, &state, |path| {
        git_khronos_git_core::control_mail_patch(path, action)
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn continue_rebase(
    repo_id: String,
    app: AppHandle,
) -> Result<RebaseContinueResult, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let _operation = session.operation.lock().map_err(state_error)?;
        let comparison = git_continue_rebase(&session.path)?;
        let snapshot = build_snapshot(repo_id, &session)?;
        let rebase_comparison = comparison.and_then(|(branch, comparison)| {
            (snapshot.data.status.branch.as_deref() == Some(branch.as_str())
                && snapshot.data.head_oid.as_deref() == Some(comparison.current_tip.as_str())
                && !snapshot.data.status.rebase_in_progress)
                .then_some(comparison)
        });
        Ok(RebaseContinueResult {
            snapshot,
            rebase_comparison,
        })
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn skip_rebase(repo_id: String, app: AppHandle) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, git_skip_rebase).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn abort_rebase(repo_id: String, app: AppHandle) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, git_abort_rebase).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn fetch_repository(
    repo_id: String,
    remote: Option<String>,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_cancellable_background(
        repo_id,
        operation_id,
        app,
        move |path, cancellation| match remote.as_deref() {
            Some(remote) => git_fetch_remote_cancellable(path, remote, cancellation),
            None => git_fetch_cancellable(path, cancellation),
        },
    )
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn fetch_branches(
    repo_id: String,
    options: FetchOptions,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_cancellable_background(
        repo_id,
        operation_id,
        app,
        move |path, cancellation| git_fetch_with_options(path, &options, cancellation),
    )
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn shallow_history_state(
    repo_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::ShallowHistoryState, AppError> {
    with_repository_background(repo_id, app, git_khronos_git_core::shallow_history_state).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn review_backfill(
    repo_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::backfill::BackfillReview, AppError> {
    with_repository_background_read(repo_id, app, git_khronos_git_core::backfill::review).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn download_promised_objects(
    repo_id: String,
    review: git_khronos_git_core::backfill::BackfillReview,
    operation_id: String,
    app: AppHandle,
) -> Result<(), AppError> {
    let (cancellation, lease) = register_active_operation(&app, operation_id.clone())?;
    tauri::async_runtime::spawn_blocking(move || {
        let _lease = lease;
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let _operation = session.operation.lock().map_err(state_error)?;
        authentication::run(
            &app,
            &operation_id,
            Some(&repo_id),
            &cancellation,
            true,
            || git_khronos_git_core::backfill::execute(&session.path, &review, &cancellation),
        )
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn collect_repository_objects(
    repo_id: String,
    reviewed_path: String,
    app: AppHandle,
) -> Result<(), AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::collect_without_pruning(path, Path::new(&reviewed_path))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn perform_repository_maintenance(repo_id: String, app: AppHandle) -> Result<(), AppError> {
    with_repository_background(repo_id, app, git_perform_repository_maintenance).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn sync_repository(
    repo_id: String,
    app: AppHandle,
) -> Result<Option<RepositorySnapshot>, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let _operation = session.operation.lock().map_err(state_error)?;
        if session.pause_auto_sync.load(Ordering::Acquire)
            || session.incoming_link_guard.load(Ordering::Acquire)
        {
            return Ok(None);
        }
        let fetched = authentication::run(
            &app,
            "background-fetch",
            Some(&repo_id),
            &CancellationToken::default(),
            false,
            || git_fetch_if_needed(&session.path),
        )?;
        if !fetched {
            return Ok(None);
        }
        build_snapshot(repo_id, &session).map(Some)
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn lfs_pull(
    repo_id: String,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_cancellable_background(repo_id, operation_id, app, |path, cancellation| {
        git_pull_lfs_cancellable(path, cancellation)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn lfs_prune(
    repo_id: String,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_cancellable_background(repo_id, operation_id, app, |path, cancellation| {
        git_prune_lfs_cancellable(path, cancellation)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn lfs_prune_preview(
    repo_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::LfsPrunePreview, AppError> {
    with_repository_background(repo_id, app, |path| {
        git_khronos_git_core::preview_lfs_prune(
            path,
            &git_khronos_git_core::CancellationToken::default(),
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn lfs_prune_objects(
    repo_id: String,
    preview: git_khronos_git_core::LfsPrunePreview,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_cancellable_background(
        repo_id,
        operation_id,
        app,
        move |path, cancellation| {
            git_khronos_git_core::prune_lfs_objects(path, &preview, cancellation)
        },
    )
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn lfs_initialize(repo_id: String, app: AppHandle) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, git_initialize_lfs).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn lfs_track_pattern(
    repo_id: String,
    pattern: String,
    lockable: bool,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_track_lfs_pattern(path, &pattern, lockable)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn lfs_tracking_rules(
    repo_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::LfsTrackingRules, AppError> {
    with_repository_background(repo_id, app, git_khronos_git_core::lfs_tracking_rules).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn lfs_file_attributes(
    repo_id: String,
    file: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::LfsFileAttributes, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::lfs_file_attributes(path, &file)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn lfs_objects(
    repo_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::LfsObjects, AppError> {
    with_repository_background(repo_id, app, git_khronos_git_core::lfs_objects).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn lfs_fetch_preview(
    repo_id: String,
    file: String,
    remote: String,
    expected_oid: String,
    expected_size: u64,
    app: AppHandle,
) -> Result<git_khronos_git_core::LfsFetchPreview, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::preview_lfs_fetch(path, &file, &remote, &expected_oid, expected_size)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn lfs_fetch_object(
    repo_id: String,
    preview: git_khronos_git_core::LfsFetchPreview,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_cancellable_background(
        repo_id,
        operation_id,
        app,
        move |path, cancellation| {
            git_khronos_git_core::fetch_lfs_object(path, &preview, cancellation)
        },
    )
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn lfs_checkout_preview(
    repo_id: String,
    file: String,
    expected_oid: String,
    expected_size: u64,
    app: AppHandle,
) -> Result<git_khronos_git_core::LfsCheckoutPreview, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::preview_lfs_checkout(path, &file, &expected_oid, expected_size)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn lfs_checkout_object(
    repo_id: String,
    preview: git_khronos_git_core::LfsCheckoutPreview,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_cancellable_background(
        repo_id,
        operation_id,
        app,
        move |path, cancellation| {
            git_khronos_git_core::checkout_lfs_object(path, &preview, cancellation)
        },
    )
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn lfs_locks(
    repo_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::LfsLocks, AppError> {
    with_repository_background(repo_id, app, git_khronos_git_core::lfs_locks).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn lfs_lock_file(
    repo_id: String,
    file: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_khronos_git_core::lock_lfs_file(path, &file)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn lfs_unlock_file(
    repo_id: String,
    lock: git_khronos_git_core::LfsLock,
    force: bool,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_khronos_git_core::unlock_lfs_file(path, &lock, force)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn lfs_untrack_pattern(
    repo_id: String,
    pattern: String,
    expected_state: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_khronos_git_core::untrack_lfs_pattern(path, &pattern, &expected_state)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn sparse_checkout_set(
    repo_id: String,
    paths: Vec<String>,
    sparse_index: bool,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_set_sparse_checkout(path, &paths, sparse_index)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn sparse_checkout_reapply(
    repo_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, git_reapply_sparse_checkout).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn sparse_checkout_disable(
    repo_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, git_disable_sparse_checkout).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn pull_repository(
    repo_id: String,
    strategy: String,
    remote: Option<String>,
    branch: Option<String>,
    checkout: PullCheckout,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_cancellable_background(
        repo_id,
        operation_id,
        app,
        move |path, cancellation| {
            git_pull_for_checkout_cancellable(
                path,
                &strategy,
                remote.as_deref(),
                branch.as_deref(),
                &checkout,
                cancellation,
            )
        },
    )
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn push_repository(
    repo_id: String,
    remote: Option<String>,
    branch: Option<String>,
    expected_head_oid: Option<String>,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_cancellable_background(
        repo_id,
        operation_id,
        app,
        move |path, cancellation| match (
            remote.as_deref(),
            branch.as_deref(),
            expected_head_oid.as_deref(),
        ) {
            (Some(remote), Some(branch), Some(oid)) => {
                git_push_to_remote_at_head_cancellable(path, remote, branch, oid, cancellation)
            }
            (Some(remote), Some(branch), None) => {
                git_push_to_remote_cancellable(path, remote, branch, cancellation)
            }
            (None, None, None) => git_push_cancellable(path, cancellation),
            _ => Err(AppError {
                kind: "invalidRemoteTarget".into(),
                message: "Push needs both a remote and a branch.".into(),
                hint: Some("Select a remote and try again.".into()),
            }),
        },
    )
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn review_push_destination(
    repo_id: String,
    remote: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::PushDestinationReview, AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::review_push_destination(path, &remote)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
#[allow(clippy::too_many_arguments)]
async fn force_push_repository(
    repo_id: String,
    remote: String,
    branch: String,
    expected_remote_oid: String,
    expected_head_oid: String,
    expected_destination_state: String,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_cancellable_background(
        repo_id,
        operation_id,
        app,
        move |path, cancellation| {
            git_push_force_to_remote_cancellable(
                path,
                &remote,
                &branch,
                &expected_remote_oid,
                &expected_head_oid,
                &expected_destination_state,
                cancellation,
            )
        },
    )
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn publish_branch(
    repo_id: String,
    remote: String,
    branch: String,
    expected_branch_oid: String,
    expected_push_url: String,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_cancellable_background(
        repo_id,
        operation_id,
        app,
        move |path, cancellation| {
            git_publish_branch_cancellable(
                path,
                &remote,
                &branch,
                &expected_branch_oid,
                &expected_push_url,
                cancellation,
            )
        },
    )
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn add_remote(
    repo_id: String,
    name: String,
    url: String,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |path| git_add_remote(path, &name, &url))
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn set_remote_url(
    repo_id: String,
    name: String,
    url: String,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |path| {
        git_set_remote_url(path, &name, &url)
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn preview_identity_scope(
    repo_id: String,
    scope: git_khronos_git_core::IdentityWriteScope,
    name: String,
    email: String,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::IdentityScopeReview, AppError> {
    let (cancellation, lease) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |path| {
        let _lease = lease;
        git_khronos_git_core::prepare_identity_scope_review(
            path,
            scope,
            &name,
            &email,
            &cancellation,
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn apply_identity_scope(
    repo_id: String,
    review: git_khronos_git_core::IdentityScopeReview,
    operation_id: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_cancellable_background(
        repo_id,
        operation_id,
        app,
        move |path, cancellation| {
            git_khronos_git_core::apply_identity_scope_review(path, &review, cancellation)
        },
    )
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn set_repository_identity(
    repo_id: String,
    name: String,
    email: String,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |path| {
        git_set_repository_identity(path, &name, &email)
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn remove_remote(
    repo_id: String,
    name: String,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |path| git_remove_remote(path, &name))
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn stash_changes(
    repo_id: String,
    message: Option<String>,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_stash(path, message.as_deref())
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn pop_stash(
    repo_id: String,
    expected_oid: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_pop_stash_entry(path, "stash@{0}", &expected_oid)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn apply_stash(
    repo_id: String,
    reference: String,
    expected_oid: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_apply_stash(path, &reference, &expected_oid)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn pop_stash_entry(
    repo_id: String,
    reference: String,
    expected_oid: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_pop_stash_entry(path, &reference, &expected_oid)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn drop_stash(
    repo_id: String,
    reference: String,
    expected_oid: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_drop_stash(path, &reference, &expected_oid)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn clear_stashes(
    repo_id: String,
    expected_oids: Vec<String>,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_clear_stashes_checked(path, &expected_oids)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn rename_stash(
    repo_id: String,
    reference: String,
    expected_oid: String,
    message: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_rename_stash(path, &reference, &expected_oid, &message)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn create_tag(
    repo_id: String,
    name: String,
    oid: String,
    message: Option<String>,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |path| {
        git_create_tag(path, &name, &oid, message.as_deref())
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn cherry_pick_commits(
    repo_id: String,
    oids: Vec<String>,
    mainline: Option<u32>,
    no_commit: Option<bool>,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_cherry_pick_commits(path, &oids, mainline, no_commit.unwrap_or(false))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn revert_commit(
    repo_id: String,
    oid: String,
    mainline: Option<u32>,
    oids: Option<Vec<String>>,
    no_commit: Option<bool>,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        if let Some(oids) = &oids {
            if mainline.is_some() || oids.first() != Some(&oid) {
                return Err(AppError {
                    kind: "invalidRevertRange".into(),
                    message: "The revert selection does not match the reviewed first commit or includes a shared mainline.".into(),
                    hint: None,
                });
            }
            git_revert_commits(path, oids, no_commit.unwrap_or(false))
        } else {
            git_revert_commit(path, &oid, mainline, no_commit.unwrap_or(false))
        }
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn reset_to_commit(
    repo_id: String,
    oid: String,
    mode: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_reset_to_commit(path, &oid, &mode)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn control_history_operation(
    repo_id: String,
    operation: String,
    action: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh_background(repo_id, app, move |path| {
        git_control_history_operation(path, &operation, &action)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn start_bisect(
    repo_id: String,
    review: git_khronos_git_core::BisectStartReview,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |path| git_start_bisect(path, &review))
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn mark_bisect(
    repo_id: String,
    verdict: String,
    candidate: git_khronos_git_core::BisectCandidate,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |path| {
        git_mark_bisect(path, &verdict, &candidate)
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn reset_bisect(
    repo_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, git_reset_bisect)
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn move_head(
    repo_id: String,
    expected_oid: String,
    target_oid: String,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |path| {
        git_move_head(path, &expected_oid, &target_oid)
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_commit(
    repo_id: String,
    oid: String,
    parent_oid: Option<String>,
    app: AppHandle,
) -> Result<CommitDetails, AppError> {
    with_repository_background_read(repo_id, app, move |path| {
        git_commit_details(path, &oid, parent_oid.as_deref())
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_tag(
    repo_id: String,
    name: String,
    app: AppHandle,
) -> Result<TagDetails, AppError> {
    with_repository_background_read(repo_id, app, move |path| git_tag_details(path, &name)).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_gitlink_range(
    repo_id: String,
    request: git_khronos_git_core::FileComparisonRequest,
    before_oid: String,
    after_oid: String,
    page: u32,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::GitlinkRangePage, AppError> {
    let (cancellation, operation) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |repository| {
        let _operation = operation;
        git_khronos_git_core::inspect_gitlink_range(
            repository,
            &request,
            &before_oid,
            &after_oid,
            page,
            &cancellation,
        )
    })
    .await
}

// The binding generator maps this non-JSON IPC response to ArrayBuffer.
#[derive(specta::Type)]
struct BinaryBody(Vec<u8>);

impl tauri::ipc::IpcResponse for BinaryBody {
    fn body(self) -> tauri::Result<tauri::ipc::InvokeResponseBody> {
        Ok(self.0.into())
    }
}

struct RasterTransfer {
    _operation: ActiveOperationGuard,
    repo_id: String,
    request: git_khronos_git_core::FileComparisonRequest,
    images: [Vec<u8>; 2],
    lease: Arc<()>,
}

fn transfer_error() -> AppError {
    AppError {
        kind: "transferUnavailable".into(),
        message: "Binary transfer unavailable or expired.".into(),
        hint: None,
    }
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn read_raster(
    repo_id: String,
    request: git_khronos_git_core::FileComparisonRequest,
    operation_id: String,
    after: bool,
    state: tauri::State<'_, AppState>,
) -> Result<BinaryBody, AppError> {
    let mut transfers = state.rasters.lock().map_err(state_error)?;
    let transfer = transfers
        .get_mut(&operation_id)
        .filter(|t| t.repo_id == repo_id && t.request == request)
        .ok_or_else(transfer_error)?;
    let bytes = std::mem::take(&mut transfer.images[usize::from(after)]);
    if bytes.is_empty() {
        return Err(transfer_error());
    }
    if transfer.images.iter().all(Vec::is_empty) {
        transfers.remove(&operation_id);
    }
    Ok(BinaryBody(bytes))
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_file_media(
    repo_id: String,
    request: git_khronos_git_core::FileComparisonRequest,
    operation_id: String,
    binary: Option<bool>,
    app: AppHandle,
) -> Result<git_khronos_git_core::FileMediaComparison, AppError> {
    let (cancellation, operation) = register_active_operation(&app, operation_id.clone())?;
    let registry = app.state::<AppState>().rasters.clone();
    with_repository_background_read(repo_id.clone(), app, move |repository| {
        if binary != Some(true) {
            let _operation = operation;
            return git_khronos_git_core::read_file_media(repository, &request, &cancellation);
        }
        let (comparison, images) = git_khronos_git_core::read_file_media_with_rasters(
            repository,
            &request,
            &cancellation,
        )?;
        if images.iter().any(|side| !side.is_empty()) {
            let lease = Arc::new(());
            let mut transfers = registry.lock().map_err(state_error)?;
            if cancellation.is_cancelled() || transfers.len() >= 16 {
                return Err(transfer_error());
            }
            transfers.insert(
                operation_id.clone(),
                RasterTransfer {
                    _operation: operation,
                    repo_id,
                    request,
                    images,
                    lease: lease.clone(),
                },
            );
            drop(transfers);
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_secs(15)).await;
                if let Ok(mut transfers) = registry.lock()
                    && transfers
                        .get(&operation_id)
                        .is_some_and(|t| Arc::ptr_eq(&lease, &t.lease))
                {
                    transfers.remove(&operation_id);
                }
            });
        }
        Ok(comparison)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_commit_file(
    repo_id: String,
    oid: String,
    path: String,
    previous_path: Option<String>,
    parent_oid: Option<String>,
    app: AppHandle,
) -> Result<CommitFileDiff, AppError> {
    with_repository_background_read(repo_id, app, move |repository| {
        git_commit_file_diff(
            repository,
            &oid,
            &path,
            previous_path.as_deref(),
            parent_oid.as_deref(),
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_stash(
    repo_id: String,
    oid: String,
    app: AppHandle,
) -> Result<CommitDetails, AppError> {
    with_repository_background(repo_id, app, move |path| git_stash_details(path, &oid)).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_stash_file(
    repo_id: String,
    oid: String,
    path: String,
    previous_path: Option<String>,
    app: AppHandle,
) -> Result<CommitFileDiff, AppError> {
    with_repository_background(repo_id, app, move |repository| {
        git_stash_file_diff(repository, &oid, &path, previous_path.as_deref())
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn compare_commits(
    repo_id: String,
    base_oid: String,
    target_oid: String,
    app: AppHandle,
) -> Result<CommitComparison, AppError> {
    with_repository_background(repo_id, app, move |repository| {
        git_compare_commits(repository, &base_oid, &target_oid)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn compare_commit_file(
    repo_id: String,
    base_oid: String,
    target_oid: String,
    path: String,
    previous_path: Option<String>,
    app: AppHandle,
) -> Result<CommitFileDiff, AppError> {
    with_repository_background(repo_id, app, move |repository| {
        git_compare_commit_file(
            repository,
            &base_oid,
            &target_oid,
            &path,
            previous_path.as_deref(),
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn compare_commit_with_working_tree(
    repo_id: String,
    base_oid: String,
    app: AppHandle,
) -> Result<CommitComparison, AppError> {
    with_repository_background(repo_id, app, move |repository| {
        git_compare_commit_with_working_tree(repository, &base_oid)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn compare_commit_file_with_working_tree(
    repo_id: String,
    base_oid: String,
    path: String,
    previous_path: Option<String>,
    app: AppHandle,
) -> Result<CommitFileDiff, AppError> {
    with_repository_background(repo_id, app, move |repository| {
        git_compare_commit_file_with_working_tree(
            repository,
            &base_oid,
            &path,
            previous_path.as_deref(),
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn working_tree_change_summary(
    repo_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::WorkingTreeSummaries, AppError> {
    with_repository_background_read(repo_id, app, git_khronos_git_core::working_tree_summaries)
        .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_working_tree_file(
    repo_id: String,
    path: String,
    staged: bool,
    previous_path: Option<String>,
    app: AppHandle,
) -> Result<WorkingTreeFileDiff, AppError> {
    with_repository_background(repo_id, app, move |repository| match previous_path {
        Some(source) => {
            git_khronos_git_core::working_tree_rename_diff(repository, &source, &path, staged)
        }
        None => git_working_tree_file_diff(repository, &path, staged),
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_file_history(
    repo_id: String,
    revision: String,
    path: String,
    app: AppHandle,
) -> Result<Vec<FileHistoryEntry>, AppError> {
    with_repository_background_read(repo_id, app, move |repository| {
        git_file_history(repository, &revision, &path)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn search_repository_history(
    repo_id: String,
    query: git_khronos_git_core::history_search::HistoryQuery,
    cursor: Option<git_khronos_git_core::history_search::HistoryCursor>,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::history_search::HistorySearchPage, AppError> {
    let (token, guard) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |path| {
        let _guard = guard;
        git_khronos_git_core::history_search::search_history(path, query, cursor, &token)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn locate_history_diff_match(
    repo_id: String,
    oid: String,
    path: Option<String>,
    diff_text: String,
    operation_id: String,
    app: AppHandle,
) -> Result<Option<git_khronos_git_core::history_search::HistoryDiffLocation>, AppError> {
    let (token, guard) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |repository| {
        let _guard = guard;
        git_khronos_git_core::history_search::locate_diff_match(
            repository,
            &oid,
            path.as_deref(),
            &diff_text,
            &token,
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_file_history_page(
    repo_id: String,
    revision: String,
    path: String,
    cursor: Option<git_khronos_git_core::history_search::FileHistoryCursor>,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::history_search::FileHistoryPage, AppError> {
    let (token, guard) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |repository| {
        let _guard = guard;
        git_khronos_git_core::history_search::file_history_page(
            repository, &revision, &path, cursor, &token,
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_file_history_parents(
    repo_id: String,
    oid: String,
    path: String,
    operation_id: String,
    app: AppHandle,
) -> Result<Vec<git_khronos_git_core::history_search::HistoricalFileParent>, AppError> {
    let (token, guard) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |repository| {
        let _guard = guard;
        git_khronos_git_core::history_search::file_history_parents(repository, &oid, &path, &token)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_blame_navigation(
    repo_id: String,
    oid: String,
    path: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::history_search::BlameNavigation, AppError> {
    with_repository_background_read(repo_id, app, move |repository| {
        git_khronos_git_core::history_search::blame_navigation(
            repository,
            &oid,
            &path,
            &CancellationToken::default(),
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_history_commit(
    repo_id: String,
    oid: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::CommitSummary, AppError> {
    with_repository_background_read(repo_id, app, move |repository| {
        git_khronos_git_core::history_search::history_commit(
            repository,
            &oid,
            &CancellationToken::default(),
        )
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn compare_history_revisions(
    repo_id: String,
    base: String,
    target: String,
    mode: String,
    app: AppHandle,
) -> Result<CommitComparison, AppError> {
    with_repository_background_read(repo_id, app, move |repository| {
        let token = CancellationToken::default();
        let (base, target) = git_khronos_git_core::history_search::comparison_endpoints(
            repository, &base, &target, &mode, &token,
        )?;
        git_compare_commits(repository, &base, &target)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_file_blame(
    repo_id: String,
    revision: String,
    path: String,
    app: AppHandle,
) -> Result<Vec<FileBlameLine>, AppError> {
    with_repository_background_read(repo_id, app, move |repository| {
        git_file_blame(repository, &revision, &path)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_file_blame_page(
    repo_id: String,
    revision: String,
    path: String,
    first_line: usize,
    app: AppHandle,
) -> Result<git_khronos_git_core::FileBlamePage, AppError> {
    with_repository_background_read(repo_id, app, move |repository| {
        git_khronos_git_core::file_blame_page(repository, &revision, &path, first_line)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn restore_files_from_commit(
    repo_id: String,
    oid: String,
    paths: Vec<String>,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |repository| {
        git_restore_files_from_commit(repository, &oid, &paths)
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn inspect_conflict(
    repo_id: String,
    path: String,
    state: tauri::State<'_, AppState>,
) -> Result<ConflictDetails, AppError> {
    with_repository(&repo_id, &state, |repository| {
        git_conflict_details(repository, &path)
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn inspect_conflict_reuse_settings(
    repo_id: String,
    app: AppHandle,
) -> Result<ConflictReuseSettings, AppError> {
    with_repository_background_read(repo_id, app, git_conflict_reuse_settings).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn review_conflict_reuse_change(
    repo_id: String,
    change: git_khronos_git_core::ConflictReuseChange,
    app: AppHandle,
) -> Result<git_khronos_git_core::ConflictReuseReview, AppError> {
    with_repository_background_read(repo_id, app, move |path| {
        git_khronos_git_core::review_conflict_reuse_change(path, change)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn apply_conflict_reuse_change(
    repo_id: String,
    review: git_khronos_git_core::ConflictReuseReview,
    app: AppHandle,
) -> Result<(), AppError> {
    with_repository_background(repo_id, app, move |path| {
        git_khronos_git_core::apply_conflict_reuse_change(path, &review)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn resolve_conflict(
    repo_id: String,
    path: String,
    resolution: String,
    output: Option<String>,
    expected_state: Option<String>,
    state: tauri::State<'_, AppState>,
) -> Result<RepositorySnapshot, AppError> {
    mutate_and_refresh(&repo_id, &state, |repository| {
        git_resolve_conflict(
            repository,
            &path,
            &resolution,
            output.as_deref(),
            expected_state.as_deref(),
        )
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn apply_working_tree_hunk(
    repo_id: String,
    path: String,
    staged: bool,
    hunk_index: usize,
    action: String,
    expected_patch: Option<String>,
    app: AppHandle,
) -> Result<RepositoryStatus, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        if action == "discard" {
            if staged {
                return Err(AppError {
                    kind: "invalidHunkAction".into(),
                    message: "Staged changes cannot be discarded from this diff.".into(),
                    hint: None,
                });
            }
            return mutate_with_discard_recovery(
                &repo_id,
                &state,
                |repository| {
                    prepare_partial_discard_with_preview(
                        repository,
                        &path,
                        hunk_index,
                        None,
                        expected_patch.as_deref(),
                    )
                },
                working_tree_status,
            );
        }
        mutate_working_tree(&repo_id, &state, |repository| {
            git_apply_working_tree_hunk(
                repository,
                &path,
                staged,
                hunk_index,
                &action,
                expected_patch.as_deref(),
            )
        })
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
#[allow(clippy::too_many_arguments)]
async fn apply_working_tree_lines(
    repo_id: String,
    path: String,
    staged: bool,
    hunk_index: usize,
    line_indices: Vec<usize>,
    action: String,
    expected_patch: Option<String>,
    app: AppHandle,
) -> Result<RepositoryStatus, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let apply = |repository: &Path| {
            git_apply_working_tree_lines(
                repository,
                &path,
                staged,
                hunk_index,
                &line_indices,
                &action,
                expected_patch.as_deref(),
            )
        };
        if action == "discard" {
            if staged {
                return Err(AppError {
                    kind: "invalidLineAction".into(),
                    message: "Staged changes cannot be discarded from this diff.".into(),
                    hint: None,
                });
            }
            return mutate_with_discard_recovery(
                &repo_id,
                &state,
                |repository| {
                    prepare_partial_discard_with_preview(
                        repository,
                        &path,
                        hunk_index,
                        Some(&line_indices),
                        expected_patch.as_deref(),
                    )
                },
                working_tree_status,
            );
        }
        mutate_working_tree(&repo_id, &state, apply)
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn undo_discard(repo_id: String, app: AppHandle) -> Result<RepositorySnapshot, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        apply_discard_recovery(&repo_id, &state, false)
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn redo_discard(repo_id: String, app: AppHandle) -> Result<RepositorySnapshot, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        apply_discard_recovery(&repo_id, &state, true)
    })
    .await
    .map_err(background_task_error)?
}

fn mutate_with_discard_recovery<T>(
    repo_id: &str,
    state: &tauri::State<'_, AppState>,
    prepare: impl FnOnce(&Path) -> Result<DiscardPlan, AppError>,
    finish: impl FnOnce(String, &RepositorySession) -> Result<T, AppError>,
) -> Result<T, AppError> {
    let session = repository_session(repo_id, state)?;
    let _operation = session.operation.lock().map_err(state_error)?;
    execute_discard_with_recovery(repo_id, state, &session, prepare, finish)
}

fn execute_discard_with_recovery<T>(
    repo_id: &str,
    state: &AppState,
    session: &RepositorySession,
    prepare: impl FnOnce(&Path) -> Result<DiscardPlan, AppError>,
    finish: impl FnOnce(String, &RepositorySession) -> Result<T, AppError>,
) -> Result<T, AppError> {
    let plan = prepare(&session.path)?;
    execute_prepared_discard_with_recovery(repo_id, state, session, &plan)?;
    finish(repo_id.to_owned(), session).map_err(discard_refresh_error)
}

fn execute_prepared_discard_with_recovery(
    repo_id: &str,
    state: &AppState,
    session: &RepositorySession,
    plan: &DiscardPlan,
) -> Result<String, AppError> {
    let content_sha256 = discard_plan_fingerprint(plan)?;
    // Keep recovery bookkeeping available until the filesystem mutation completes.
    let mut recoveries = state.discard_recoveries.lock().map_err(state_error)?;
    let id = execute_discard(&session.path, plan)?;
    recoveries.insert(
        repo_id.to_owned(),
        DiscardRecovery {
            id: id.clone(),
            undone: false,
            content_sha256,
        },
    );
    Ok(id)
}

fn discard_refresh_error(error: AppError) -> AppError {
    AppError {
        kind: "discardRefreshFailed".into(),
        message: format!(
            "Changes were discarded and a recovery was saved, but the repository view could not be refreshed: {}",
            error.message
        ),
        hint: Some(
            "Do not repeat this action. Refresh the repository and review discarded-change recovery."
                .into(),
        ),
    }
}

fn apply_discard_recovery(
    repo_id: &str,
    state: &tauri::State<'_, AppState>,
    reverse: bool,
) -> Result<RepositorySnapshot, AppError> {
    let session = repository_session(repo_id, state)?;
    let _operation = session.operation.lock().map_err(state_error)?;
    apply_discard_recovery_record(repo_id, state, &session, None, reverse)
        .map_err(|error| error.error)?;
    build_snapshot(repo_id.to_owned(), &session)
        .map_err(|error| discard_recovery_refresh_error(error, reverse))
}

fn apply_discard_recovery_record(
    repo_id: &str,
    state: &AppState,
    session: &RepositorySession,
    saved_id: Option<&str>,
    reverse: bool,
) -> Result<bool, DiscardRecoveryActionError> {
    apply_discard_recovery_record_reviewed(repo_id, state, session, saved_id, reverse, None)
}

fn discard_recovery_fingerprint<'a>(
    reviewed: Option<&'a str>,
    toolbar: Option<&'a str>,
) -> Result<Option<&'a str>, AppError> {
    if let (Some(reviewed), Some(toolbar)) = (reviewed, toolbar)
        && reviewed.len() == 64
        && reviewed
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        && reviewed != toolbar
    {
        return Err(AppError {
            kind: "discardRecoveryChanged".into(),
            message: "The saved capture no longer matches the original discarded changes.".into(),
            hint: Some(
                "Nothing was changed. Refresh discarded-change recovery and review it again."
                    .into(),
            ),
        });
    }
    Ok(reviewed.or(toolbar))
}

fn apply_discard_recovery_record_reviewed(
    repo_id: &str,
    state: &AppState,
    session: &RepositorySession,
    saved_id: Option<&str>,
    reverse: bool,
    expected_sha256: Option<&str>,
) -> Result<bool, DiscardRecoveryActionError> {
    let mut recoveries = state.discard_recoveries.lock().map_err(state_error)?;
    let id = match saved_id {
        Some(id) => id.to_owned(),
        None => {
            let recovery = recoveries.get(repo_id).ok_or_else(|| AppError {
                kind: "discardToolbarRecoveryUnavailable".into(),
                message: "There are no discarded changes to recover.".into(),
                hint: None,
            })?;
            if recovery.undone != reverse {
                return Err(AppError {
                    kind: "discardRecoveryStateChanged".into(),
                    message: "That discard recovery has already been applied.".into(),
                    hint: Some(
                        "Refresh the repository and try the available toolbar action.".into(),
                    ),
                }
                .into());
            }
            recovery.id.clone()
        }
    };
    let affected_toolbar = recoveries
        .get(repo_id)
        .is_some_and(|recovery| recovery.id == id);
    let toolbar_fingerprint = recoveries
        .get(repo_id)
        .filter(|recovery| recovery.id == id)
        .map(|recovery| recovery.content_sha256.clone());
    let fingerprint =
        match discard_recovery_fingerprint(expected_sha256, toolbar_fingerprint.as_deref()) {
            Ok(fingerprint) => fingerprint,
            Err(error) => {
                if affected_toolbar {
                    recoveries.remove(repo_id);
                }
                return Err(DiscardRecoveryActionError {
                    error,
                    affected_toolbar,
                });
            }
        };
    if let Err(error) = recover_discarded_changes_reviewed(&session.path, &id, reverse, fingerprint)
    {
        if matches!(
            error.kind.as_str(),
            "discardRecoveryRecordFailed"
                | "discardRecoveryFailedWithRecovery"
                | "discardRecoveryStateChanged"
                | "discardRecoveryMissing"
                | "discardRecoveryChanged"
        ) && affected_toolbar
        {
            recoveries.remove(repo_id);
        }
        return Err(DiscardRecoveryActionError {
            error,
            affected_toolbar,
        });
    }
    if let Some(recovery) = recoveries
        .get_mut(repo_id)
        .filter(|recovery| recovery.id == id)
    {
        recovery.undone = !reverse;
    }
    Ok(affected_toolbar)
}

fn discard_recovery_refresh_error(error: AppError, reverse: bool) -> AppError {
    let action = if reverse {
        "Recovered changes were discarded again"
    } else {
        "Discarded changes were restored"
    };
    AppError {
        kind: "discardRecoveryRefreshFailed".into(),
        message: format!(
            "{action}, but the repository view could not be refreshed: {}",
            error.message
        ),
        hint: Some(
            "Do not repeat this action. Refresh the repository and review the working files."
                .into(),
        ),
    }
}

#[cfg(test)]
fn forget_discard_recovery_record(
    repo_id: &str,
    state: &AppState,
    session: &RepositorySession,
    id: &str,
) -> Result<bool, DiscardRecoveryActionError> {
    forget_discard_recovery_record_reviewed(repo_id, state, session, id, None)
}

fn forget_discard_recovery_record_reviewed(
    repo_id: &str,
    state: &AppState,
    session: &RepositorySession,
    id: &str,
    expected_sha256: Option<&str>,
) -> Result<bool, DiscardRecoveryActionError> {
    let mut recoveries = state.discard_recoveries.lock().map_err(state_error)?;
    let affected_toolbar = recoveries
        .get(repo_id)
        .is_some_and(|recovery| recovery.id == id);
    let toolbar_fingerprint = recoveries
        .get(repo_id)
        .filter(|recovery| recovery.id == id)
        .map(|recovery| recovery.content_sha256.clone());
    let fingerprint =
        match discard_recovery_fingerprint(expected_sha256, toolbar_fingerprint.as_deref()) {
            Ok(fingerprint) => fingerprint,
            Err(error) => {
                if affected_toolbar {
                    recoveries.remove(repo_id);
                }
                return Err(DiscardRecoveryActionError {
                    error,
                    affected_toolbar,
                });
            }
        };
    let result = delete_discard_recovery_reviewed(&session.path, id, fingerprint);
    if (result.is_ok()
        || result.as_ref().is_err_and(|error| {
            matches!(
                error.kind.as_str(),
                "discardRecoveryCaptureRemoved"
                    | "discardRecoveryMissing"
                    | "discardRecoveryChanged"
            )
        }))
        && affected_toolbar
    {
        recoveries.remove(repo_id);
    }
    result
        .map(|()| affected_toolbar)
        .map_err(|error| DiscardRecoveryActionError {
            error,
            affected_toolbar,
        })
}

fn mutate_and_refresh(
    repo_id: &str,
    state: &tauri::State<'_, AppState>,
    mutation: impl FnOnce(&Path) -> Result<(), AppError>,
) -> Result<RepositorySnapshot, AppError> {
    let session = repository_session(repo_id, state)?;
    let _operation = session.operation.lock().map_err(state_error)?;
    mutation(&session.path)?;
    build_snapshot(repo_id.to_owned(), &session)
}

/// Applies an index or working-tree change and returns only the refreshed
/// status. Staging, unstaging and discarding never move references or
/// history, so rebuilding the full snapshot would only add latency.
fn mutate_working_tree(
    repo_id: &str,
    state: &tauri::State<'_, AppState>,
    mutation: impl FnOnce(&Path) -> Result<(), AppError>,
) -> Result<RepositoryStatus, AppError> {
    let session = repository_session(repo_id, state)?;
    let _operation = session.operation.lock().map_err(state_error)?;
    mutation(&session.path)?;
    working_tree_status(repo_id.to_owned(), &session)
}

fn working_tree_status(
    _repo_id: String,
    session: &RepositorySession,
) -> Result<RepositoryStatus, AppError> {
    session.with_read_policy(|| {
        status_with_entry_limit_fast(&session.path, session.status_limit.load(Ordering::Relaxed))
    })
}

async fn mutate_working_tree_background<F>(
    repo_id: String,
    app: AppHandle,
    mutation: F,
) -> Result<RepositoryStatus, AppError>
where
    F: FnOnce(&Path) -> Result<(), AppError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        mutate_working_tree(&repo_id, &state, mutation)
    })
    .await
    .map_err(background_task_error)?
}

fn snapshot_for_id(
    repo_id: &str,
    state: &tauri::State<'_, AppState>,
    include_initial_file_status: bool,
    startup_checkout: Option<&git_khronos_git_core::StartupCheckout>,
) -> Result<RepositorySnapshot, AppError> {
    let session = repository_session(repo_id, state)?;
    let _operation = session.operation.lock().map_err(state_error)?;
    if let Some(checkout) = startup_checkout {
        return session.with_read_policy(|| {
            let show_checkpoints = session.show_checkpoints.load(Ordering::Relaxed);
            let data = git_khronos_git_core::metadata_for_startup_checkout(
                &session.path,
                session.history_limit.load(Ordering::Relaxed),
                show_checkpoints,
                checkout,
            )?;
            let mut cursor = session.history_cursor.lock().map_err(state_error)?;
            reset_snapshot_cursor(&mut cursor, &session.path, &data, show_checkpoints)?;
            Ok(RepositorySnapshot {
                id: repo_id.to_owned(),
                show_checkpoints,
                data,
            })
        });
    }
    build_snapshot_with_status(repo_id.to_owned(), &session, include_initial_file_status)
}

fn startup_snapshot_for_id(
    repo_id: &str,
    state: &tauri::State<'_, AppState>,
    defer_lfs_availability: bool,
) -> Result<RepositorySnapshot, AppError> {
    let session = repository_session(repo_id, state)?;
    let _operation = session.operation.lock().map_err(state_error)?;
    session.with_read_policy(|| {
        let show_checkpoints = session.show_checkpoints.load(Ordering::Relaxed);
        let snapshot = RepositorySnapshot {
            id: repo_id.to_owned(),
            show_checkpoints,
            data: snapshot_with_limits_startup_and_checkpoint_visibility(
                &session.path,
                session.history_limit.load(Ordering::Relaxed),
                session.status_limit.load(Ordering::Relaxed),
                show_checkpoints,
                defer_lfs_availability,
            )?,
        };
        let mut cursor = session.history_cursor.lock().map_err(state_error)?;
        reset_snapshot_cursor(&mut cursor, &session.path, &snapshot.data, show_checkpoints)?;
        Ok(snapshot)
    })
}

fn build_snapshot(id: String, session: &RepositorySession) -> Result<RepositorySnapshot, AppError> {
    build_snapshot_with_status(id, session, false)
}

fn build_snapshot_with_status(
    id: String,
    session: &RepositorySession,
    include_initial_file_status: bool,
) -> Result<RepositorySnapshot, AppError> {
    session.with_read_policy(|| {
        let show_checkpoints = session.show_checkpoints.load(Ordering::Relaxed);
        let read = if include_initial_file_status {
            snapshot_with_initial_file_status
        } else {
            snapshot_with_limits_fast_and_checkpoint_visibility
        };
        let snapshot = RepositorySnapshot {
            id,
            show_checkpoints,
            data: read(
                &session.path,
                session.history_limit.load(Ordering::Relaxed),
                session.status_limit.load(Ordering::Relaxed),
                show_checkpoints,
            )?,
        };
        let mut cursor = session.history_cursor.lock().map_err(state_error)?;
        reset_snapshot_cursor(&mut cursor, &session.path, &snapshot.data, show_checkpoints)?;
        Ok(snapshot)
    })
}

fn repository_session(
    repo_id: &str,
    state: &tauri::State<'_, AppState>,
) -> Result<Arc<RepositorySession>, AppError> {
    state
        .repositories
        .lock()
        .map_err(state_error)?
        .get(repo_id)
        .cloned()
        .ok_or_else(|| AppError {
            kind: "unknownRepository".into(),
            message: "This repository session has expired.".into(),
            hint: Some("Open the repository again.".into()),
        })
}

fn with_repository<T>(
    repo_id: &str,
    state: &tauri::State<'_, AppState>,
    action: impl FnOnce(&Path) -> Result<T, AppError>,
) -> Result<T, AppError> {
    let session = repository_session(repo_id, state)?;
    let _operation = session.operation.lock().map_err(state_error)?;
    session.with_read_policy(|| action(&session.path))
}

async fn with_repository_background<T, F>(
    repo_id: String,
    app: AppHandle,
    action: F,
) -> Result<T, AppError>
where
    T: Send + 'static,
    F: FnOnce(&Path) -> Result<T, AppError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        with_repository(&repo_id, &state, action)
    })
    .await
    .map_err(background_task_error)?
}

async fn with_repository_background_read<T, F>(
    repo_id: String,
    app: AppHandle,
    action: F,
) -> Result<T, AppError>
where
    T: Send + 'static,
    F: FnOnce(&Path) -> Result<T, AppError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        session.with_read_policy(|| action(&session.path))
    })
    .await
    .map_err(background_task_error)?
}

async fn mutate_and_refresh_background<F>(
    repo_id: String,
    app: AppHandle,
    action: F,
) -> Result<RepositorySnapshot, AppError>
where
    F: FnOnce(&Path) -> Result<(), AppError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        mutate_and_refresh(&repo_id, &state, action)
    })
    .await
    .map_err(background_task_error)?
}

fn register_active_operation(
    app: &AppHandle,
    operation_id: String,
) -> Result<(CancellationToken, ActiveOperationGuard), AppError> {
    if operation_id.is_empty() || operation_id.len() > 128 {
        return Err(AppError {
            kind: "invalidOperationId".into(),
            message: "Git Khronos received an invalid operation identifier.".into(),
            hint: None,
        });
    }
    let registry = app.state::<AppState>().active_operations.clone();
    let cancellation = CancellationToken::default();
    let mut operations = registry.lock().map_err(state_error)?;
    if operations.contains_key(&operation_id) {
        return Err(AppError {
            kind: "duplicateOperationId".into(),
            message: "Git Khronos already has an operation with that identifier.".into(),
            hint: Some("Retry the operation.".into()),
        });
    }
    operations.insert(operation_id.clone(), cancellation.clone());
    drop(operations);
    Ok((
        cancellation,
        ActiveOperationGuard {
            registry,
            operation_id,
        },
    ))
}

async fn mutate_and_refresh_cancellable_background<F>(
    repo_id: String,
    operation_id: String,
    app: AppHandle,
    action: F,
) -> Result<RepositorySnapshot, AppError>
where
    F: FnOnce(&Path, &CancellationToken) -> Result<(), AppError> + Send + 'static,
{
    let (cancellation, _active_operation) = register_active_operation(&app, operation_id.clone())?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let _operation = session.operation.lock().map_err(state_error)?;
        authentication::run(
            &app,
            &operation_id,
            Some(&repo_id),
            &cancellation,
            true,
            || action(&session.path, &cancellation),
        )?;
        build_snapshot(repo_id, &session)
    })
    .await
    .map_err(background_task_error)?
}

fn state_error<T>(_: std::sync::PoisonError<T>) -> AppError {
    AppError {
        kind: "internalState".into(),
        message: "Git Khronos could not access its repository registry.".into(),
        hint: Some("Restart the application and open the repository again.".into()),
    }
}

fn background_task_error(error: impl std::fmt::Display) -> AppError {
    AppError {
        kind: "backgroundTaskFailure".into(),
        message: format!("Git Khronos could not complete a repository task: {error}"),
        hint: Some("Try the operation again or reopen the repository.".into()),
    }
}

fn terminal_error(action: &str, error: impl std::fmt::Display) -> AppError {
    AppError {
        kind: "terminalFailure".into(),
        message: format!("Git Khronos could not {action}: {error}"),
        hint: Some("Close this terminal tab and open a new one.".into()),
    }
}

fn configure_terminal_command(command: &mut CommandBuilder, repository: &Path) {
    command.cwd(repository);
    for (name, value) in git_khronos_git_core::host_environment_overrides() {
        match value {
            Some(value) => command.env(name, value),
            None => command.env_remove(name),
        }
    }
    for variable in git_khronos_git_core::GIT_CONTEXT_ENVIRONMENT_VARIABLES {
        command.env_remove(variable);
    }
    command.env("TERM", "xterm-256color");
    command.env("COLORTERM", "truecolor");
}

fn stop_terminal_child(child: &mut (dyn Child + Send + Sync)) -> Result<(), AppError> {
    if child
        .try_wait()
        .map_err(|error| terminal_error("check the terminal process", error))?
        .is_some()
    {
        return Ok(());
    }
    if let Err(error) = child.kill() {
        // The shell may exit between the status check and the signal.
        if child.try_wait().ok().flatten().is_none() {
            return Err(terminal_error("stop the terminal", error));
        }
    }
    child
        .wait()
        .map_err(|error| terminal_error("reap the terminal process", error))?;
    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn open_terminal(
    binary: Option<bool>,
    repo_id: String,
    rows: u16,
    cols: u16,
    request_id: Option<String>,
    cwd: Option<String>,
    app: tauri::AppHandle,
) -> Result<TerminalInfo, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        open_terminal_program(
            repo_id,
            rows,
            cols,
            request_id,
            cwd,
            TerminalLaunch::Default,
            binary.unwrap_or(false),
            app,
        )
    })
    .await
    .map_err(crate::background_task_error)?
}

enum TerminalLaunch {
    Default,
    Configured(git_khronos_git_core::ToolProfile),
}

struct TerminalLaunchSpec {
    executable: String,
    arguments: Vec<String>,
    label: String,
}

fn terminal_launch_spec(
    program: TerminalLaunch,
    repository: &Path,
) -> Result<TerminalLaunchSpec, AppError> {
    use git_khronos_git_core::{ToolArgumentContext, ToolRole};
    if let TerminalLaunch::Configured(profile) = program {
        if profile.role != ToolRole::Terminal {
            return Err(AppError {
                kind: "invalidTerminalToolRole".into(),
                message: "Choose a terminal profile for a terminal session.".into(),
                hint: Some("No program was started.".into()),
            });
        }
        let arguments = profile.expanded_arguments(&ToolArgumentContext {
            repository: repository.to_owned(),
            ..Default::default()
        })?;
        return Ok(TerminalLaunchSpec {
            executable: profile.executable,
            arguments,
            label: profile.name,
        });
    }
    let executable = match program {
        TerminalLaunch::Default => default_shell(),
        TerminalLaunch::Configured(_) => unreachable!(),
    };
    let label = Path::new(&executable)
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| executable.clone());
    Ok(TerminalLaunchSpec {
        executable,
        arguments: Vec::new(),
        label,
    })
}

#[allow(clippy::too_many_arguments)]
fn open_terminal_program(
    repo_id: String,
    rows: u16,
    cols: u16,
    request_id: Option<String>,
    cwd: Option<String>,
    program: TerminalLaunch,
    binary: bool,
    app: tauri::AppHandle,
) -> Result<TerminalInfo, AppError> {
    if request_id.as_ref().is_some_and(|id| id.len() > 64) {
        return Err(AppError {
            kind: "invalidTerminalRequest".into(),
            message: "Terminal request identifier is too long.".into(),
            hint: None,
        });
    }
    let repository = repository_session(&repo_id, &app.state())?;
    let launch = terminal_launch_spec(program, &repository.path)?;
    let directory = terminal_directory::resolve(&repository.path, cwd.as_deref())?;
    open_terminal_pty(
        repo_id, rows, cols, request_id, launch, directory, None, binary, app,
    )
}

#[allow(clippy::too_many_arguments)]
fn open_terminal_pty(
    repo_id: String,
    rows: u16,
    cols: u16,
    request_id: Option<String>,
    launch: TerminalLaunchSpec,
    directory: PathBuf,
    pin_id: Option<String>,
    binary: bool,
    app: tauri::AppHandle,
) -> Result<TerminalInfo, AppError> {
    let state = app.state::<AppState>();
    let repository = repository_session(&repo_id, &state)?;
    let live = pin_id.map(|pin_id| LiveClient {
        repo_id: repo_id.clone(),
        root: repository.path.clone(),
        pin_id,
    });
    let label = launch.label;
    let pair = NativePtySystem::default()
        .openpty(PtySize {
            rows: rows.max(2),
            cols: cols.max(2),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|error| terminal_error("open a pseudo-terminal", error))?;
    let mut command = CommandBuilder::new(&launch.executable);
    command.args(&launch.arguments);
    configure_terminal_command(&mut command, &directory);
    if live.is_some() {
        command.env_remove("TMUX");
        command.env_remove("TMUX_PANE");
    }
    let terminal_io::Endpoints {
        mut reader,
        writer,
        cancelled,
    } = terminal_io::connect(pair.master.as_ref())
        .map_err(|error| terminal_error("connect terminal I/O", error))?;
    // Finish fallible I/O setup and acquire registry ownership before spawning.
    // Otherwise an early return can leave an unregistered shell running.
    let mut terminals = state.terminals.lock().map_err(state_error)?;
    if let Some(client) = &live
        && terminals
            .values()
            .filter_map(|tab| tab.live.as_ref())
            .any(|other| other.root == client.root && other.pin_id == client.pin_id)
    {
        return Err(AppError {
            kind: "terminalAlreadyAttached".into(),
            message: "This background terminal already has a client in this checkout.".into(),
            hint: None,
        });
    }
    let mut streams = state.streams.lock().map_err(state_error)?;
    let child = pair.slave.spawn_command(command).map_err(|error| {
        terminal_error(
            &format!("start {label}; install and authenticate this program separately if needed"),
            error,
        )
    })?;
    drop(pair.slave);
    let id = format!(
        "terminal-{}",
        state.next_terminal_id.fetch_add(1, Ordering::Relaxed) + 1
    );
    let output = binary.then(|| {
        let (tx, stream) = terminal_output::Stream::new(request_id.clone());
        streams.insert(id.clone(), stream);
        terminal_output::expire(app.clone(), id.clone());
        tx
    });
    drop(streams);
    let lifecycle = Arc::new(Mutex::new(TerminalLifecycle {
        binary,
        request_id: request_id.clone(),
        ..Default::default()
    }));
    terminals.insert(
        id.clone(),
        TerminalSession {
            live,
            #[cfg(target_os = "linux")]
            directory: terminal_directory::Tracker::new(
                child.process_id(),
                repo_id,
                repository.path.clone(),
            )
            .map(Arc::new),
            master: pair.master,
            writer: Arc::new(tauri::async_runtime::Mutex::new(writer)),
            cancelled,
            child: Arc::new(Mutex::new(child)),
            lifecycle: lifecycle.clone(),
        },
    );
    drop(terminals);
    let output_id = id.clone();
    std::thread::spawn(move || {
        use terminal_output::Frame;
        let mut failed = false;
        let mut buffer = vec![0_u8; terminal_output::CHUNK];
        loop {
            match reader.read(&mut buffer) {
                Ok(0) => break,
                Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => {
                    failed = true;
                    break;
                }
                Ok(length) => {
                    if let Some(tx) = &output {
                        if tx
                            .blocking_send(Frame::Bytes(buffer[..length].to_vec()))
                            .is_err()
                        {
                            break;
                        }
                        continue;
                    }
                    let _ = TerminalOutput {
                        session_id: output_id.clone(),
                        request_id: request_id.clone(),
                        data: buffer[..length].to_vec(),
                    }
                    .emit(&app);
                }
            }
        }
        if let Err(error) = close_terminal_session(&app.state::<AppState>(), &output_id) {
            if binary {
                failed = true;
            } else {
                // EOF is not proof that the process was reaped. Retain the
                // handle for an explicit close retry and do not announce exit.
                let _ = TerminalOutput {
                    session_id: output_id.clone(),
                    request_id,
                    data: format!(
                        "\r\nTerminal cleanup failed: {} Close this tab to retry.\r\n",
                        error.message,
                    )
                    .into_bytes(),
                }
                .emit(&app);
            }
        }
        if let Ok(mut lifecycle) = lifecycle.lock() {
            lifecycle.reader_finished = true;
        }
        if let Some(tx) = output {
            let _ = tx.blocking_send(if failed {
                Frame::Interrupted
            } else {
                Frame::Exit
            });
        } else {
            announce_terminal_exit(&app, &output_id, &lifecycle);
        }
    });
    Ok(TerminalInfo {
        id,
        label,
        cwd: directory.to_string_lossy().into_owned(),
    })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn write_terminal(
    session_id: String,
    data: Vec<u8>,
    state: tauri::State<'_, AppState>,
) -> Result<(), AppError> {
    write_terminal_data(&state, &session_id, data).await
}

async fn write_terminal_data(
    state: &AppState,
    session_id: &str,
    data: Vec<u8>,
) -> Result<(), AppError> {
    let writer = state
        .terminals
        .lock()
        .map_err(state_error)?
        .get(session_id)
        .map(|terminal| terminal.writer.clone())
        .ok_or_else(|| AppError {
            kind: "unknownTerminal".into(),
            message: "That terminal session has ended.".into(),
            hint: Some("Open a new terminal tab.".into()),
        })?;
    // Only writes to the same PTY are serialized. Waiting for a busy writer is
    // asynchronous and never holds the registry or a blocking-pool thread.
    let mut writer = writer.lock_owned().await;
    tauri::async_runtime::spawn_blocking(move || {
        writer
            .write_all(&data)
            .and_then(|_| writer.flush())
            .map_err(|error| terminal_error("write to the terminal", error))
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
fn resize_terminal(
    session_id: String,
    rows: u16,
    cols: u16,
    state: tauri::State<'_, AppState>,
) -> Result<(), AppError> {
    let terminals = state.terminals.lock().map_err(state_error)?;
    let terminal = terminals.get(&session_id).ok_or_else(|| AppError {
        kind: "unknownTerminal".into(),
        message: "That terminal session has ended.".into(),
        hint: Some("Open a new terminal tab.".into()),
    })?;
    terminal
        .master
        .resize(PtySize {
            rows: rows.max(2),
            cols: cols.max(2),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|error| terminal_error("resize the terminal", error))
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
async fn close_terminal(session_id: String, app: tauri::AppHandle) -> Result<(), AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<AppState>()
            .streams
            .lock()
            .map_err(state_error)?
            .remove(&session_id);
        if let Some(lifecycle) = close_terminal_session(&app.state::<AppState>(), &session_id)? {
            announce_terminal_exit(&app, &session_id, &lifecycle);
        }
        Ok(())
    })
    .await
    .map_err(background_task_error)?
}

fn announce_terminal_exit(
    app: &tauri::AppHandle,
    session_id: &str,
    lifecycle: &Mutex<TerminalLifecycle>,
) {
    let event = lifecycle.lock().ok().and_then(|mut lifecycle| {
        (!lifecycle.binary && lifecycle.claim_exit()).then(|| TerminalExit {
            session_id: session_id.to_owned(),
            request_id: lifecycle.request_id.clone(),
        })
    });
    if let Some(event) = event {
        let _ = event.emit(app);
    }
}

fn close_terminal_session(
    state: &AppState,
    session_id: &str,
) -> Result<Option<Arc<Mutex<TerminalLifecycle>>>, AppError> {
    let Some((child, cancelled, lifecycle)) = state
        .terminals
        .lock()
        .map_err(state_error)?
        .get(session_id)
        .map(|terminal| {
            (
                terminal.child.clone(),
                terminal.cancelled.clone(),
                terminal.lifecycle.clone(),
            )
        })
    else {
        return Ok(None);
    };
    cancelled.store(true, Ordering::Release);
    // Never hold the global registry while signalling or waiting. EOF cleanup
    // and explicit close may race; only this session's process is serialized.
    stop_terminal_child(child.lock().map_err(state_error)?.as_mut())?;
    lifecycle.lock().map_err(state_error)?.reaped = true;
    let mut terminals = state.terminals.lock().map_err(state_error)?;
    let owns_entry = terminals
        .get(session_id)
        .is_some_and(|terminal| Arc::ptr_eq(&terminal.child, &child));
    if owns_entry {
        terminals.remove(session_id);
    }
    Ok(Some(lifecycle))
}

#[cfg(unix)]
fn default_shell() -> String {
    std::env::var("SHELL")
        .ok()
        .filter(|shell| Path::new(shell).is_file())
        .unwrap_or_else(|| "/bin/sh".into())
}

async fn open_path_in_file_manager(path: &Path) -> Result<(), AppError> {
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    let unavailable = || AppError {
        kind: "fileManagerUnavailable".into(),
        message: "The repository folder could not be opened.".into(),
        hint: Some("Check that a system file manager is installed and available.".into()),
    };
    #[cfg(target_os = "linux")]
    {
        let child = tokio::process::Command::from(git_khronos_git_core::host_command("xdg-open"))
            .arg(path)
            .spawn();
        await_desktop_opener(child, std::time::Duration::from_millis(500), unavailable).await
    }
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        #[cfg(target_os = "macos")]
        let command = "open";
        #[cfg(target_os = "windows")]
        let command = "explorer.exe";
        Command::new(command)
            .arg(path)
            .spawn()
            .map(|_| ())
            .map_err(|_| unavailable())
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    return Err(AppError {
        kind: "fileManagerUnsupported".into(),
        message: "Opening the system file manager is not supported on this platform.".into(),
        hint: None,
    });
}

#[cfg(windows)]
fn default_shell() -> String {
    std::env::var("COMSPEC").unwrap_or_else(|_| "powershell.exe".into())
}

#[cfg(target_os = "linux")]
fn effective_uid() -> u32 {
    // SAFETY: geteuid takes no arguments and has no memory preconditions.
    #[expect(unsafe_code)]
    unsafe {
        libc::geteuid()
    }
}

pub fn run_with_context(
    context: fn() -> tauri::Context<tauri::Wry>,
    publisher_key: &'static str,
    build_input_id: Option<&'static str>,
) {
    #[cfg(target_os = "linux")]
    wsl_accessibility::route_before_gtk(display_environment::running_under_wsl());
    let bindings = ipc_events();
    let state = AppState::default();
    // Capture before saved tabs can restore, so their reads remain guarded.
    for argument in std::env::args_os().skip(1) {
        if let Some(raw) = argument.to_str() {
            let _ = state.incoming_links.receive(raw);
        }
    }
    let builder = tauri::Builder::default();
    #[cfg(target_os = "linux")]
    let builder = builder.manage(window_recovery::Recovery::new());
    #[cfg(any(target_os = "linux", target_os = "windows", target_os = "macos"))]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            #[cfg(target_os = "linux")]
            window_recovery::activate(app, &args);
            // Windows/Linux deliver raw URI arguments. macOS uses the SDK's
            // native URL event below; using one route avoids duplicate delivery.
            #[cfg(any(target_os = "linux", target_os = "windows"))]
            incoming_repository_links::receive_arguments(app, args);
            #[cfg(target_os = "macos")]
            let _ = args;
            #[cfg(not(target_os = "linux"))]
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(
            tauri_plugin_updater::Builder::new()
                .pubkey(publisher_key)
                .build(),
        );
    // The generic font stack is a measured startup optimization, but
    // regresses Changed Files → Diff with default WebKit compositing.
    #[cfg(target_os = "linux")]
    let software_composition =
        std::env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").is_some_and(|value| value == "1");
    #[cfg(target_os = "linux")]
    let builder = if software_composition {
        builder.plugin(
            tauri::plugin::Builder::<tauri::Wry, ()>::new("compatibility-fonts")
                // Choose the final font stack before WebKit resolves the initial
                // stylesheet. Fall back to the renderer if the root isn't ready.
                .js_init_script(
                    "if (document.documentElement) {
                        document.documentElement.classList.add('linux-compatibility-fonts');
                    } else {
                        Object.defineProperty(window, '__gkCompatibilityFonts', { value: true });
                    }",
                )
                .build(),
        )
    } else {
        builder
    };
    // Under WSL the saved theme is applied at document start, so the first
    // paint uses the saved theme instead of the default one.
    #[cfg(target_os = "linux")]
    let builder = if display_environment::running_under_wsl() {
        builder.plugin(
            tauri::plugin::Builder::<tauri::Wry, ()>::new("startup-theme")
                .js_init_script(display_environment::STARTUP_THEME_SCRIPT.to_string())
                .build(),
        )
    } else {
        builder
    };
    let context = context();
    #[cfg(target_os = "linux")]
    let (context, software_main) = {
        let mut context = context;
        let main = if running_under_wsl() && software_composition {
            startup_window::software::take_main(&mut context.config_mut().app.windows)
        } else {
            None
        };
        (context, main)
    };
    let app = builder
        .manage(application_updates::ApplicationUpdates::new(
            publisher_key,
            build_input_id,
        ))
        .manage(MailDeliveryReviewState::default())
        .manage(authentication::AuthenticationState::default())
        .manage(working_file_commands::EditorState::default())
        .manage(working_file_commands::recovery::RecoveryState::default())
        .manage(gitlab_commands::GitLabAccounts::default())
        .manage(gitlab_fork_submission::GitLabForkReviews::default())
        .manage(gitlab_clone_commands::GitLabClonePlans::default())
        .manage(file_tool_commands::FileToolState::default())
        .plugin(tauri_plugin_dialog::init())
        .manage(state)
        .invoke_handler(runtime_ipc_handler())
        .setup(move |app| {
            #[cfg(target_os = "linux")]
            {
                let chrome = app
                    .path()
                    .app_config_dir()
                    .ok()
                    .filter(|_| running_under_wsl())
                    .map(|dir| display_environment::ChromeSnapshot::load(&dir));
                let configured_background = software_main.is_some();
                if let Some(mut spec) = software_main {
                    if let Some(snapshot) = &chrome {
                        let (r, g, b, a) = snapshot.colors.page_rgba();
                        spec.background_color = Some(tauri::window::Color(r, g, b, a));
                    }
                    startup_window::software::build(app.handle(), spec)?;
                }
                renderer_recovery::install(app.handle());
                display_environment::show_wsl_window_buttons();
                if let Some(snapshot) = &chrome {
                    display_environment::apply_saved_window_chrome(snapshot);
                    // The software builder already set both surface colors.
                    if !configured_background {
                        paint_window_background(app.handle(), &snapshot.colors);
                    }
                }
            }
            bindings.mount_events(app);
            application_updates::start(app.handle().clone());
            app.state::<gitlab_commands::GitLabAccounts>()
                .start_cleanup();
            incoming_repository_links::install_listener(app.handle())?;
            startup_window::show_main_window(app.handle())?;
            Ok(())
        })
        .build(context)
        .expect("Git Khronos could not start");
    #[cfg(target_os = "linux")]
    window_recovery::run(app);
    #[cfg(not(target_os = "linux"))]
    app.run(|_, _| {});
}

/// Selects WebKit's non-composited path by default under WSL, where cold-start
/// measurements show substantially faster first paint and scrolling. Keep a
/// process-level opt-out for hosts whose graphics stack works better with the
/// default compositor.
#[cfg(target_os = "linux")]
pub fn should_disable_wsl_compositing() -> bool {
    display_environment::running_under_wsl()
        && std::env::var_os("GIT_KHRONOS_WEBKIT_COMPOSITING").is_none_or(|value| value != "1")
        && std::env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").is_none()
}

fn ipc_events() -> tauri_specta::Builder<tauri::Wry> {
    tauri_specta::Builder::new()
        .error_handling(tauri_specta::ErrorHandlingMode::Throw)
        .events(tauri_specta::collect_events![
            RepositoryChanged,
            application_updates::ApplicationUpdateChanged,
            incoming_repository_links::IncomingRepositoryLinksChanged,
            TerminalOutput,
            TerminalExit,
            authentication::GitAuthenticationPrompt,
            authentication::GitAuthenticationDismissed
        ])
}

// Keep dispatch and TypeScript export in lockstep without collecting command
// type metadata in the shipped application.
macro_rules! desktop_commands {
    ($module:ident::$handler:ident) => {
        $module::$handler![
            authentication::answer_authentication,
            authentication::pending_authentication,
            working_file_commands::open_working_file_editor,
            working_file_commands::save_working_file_editor,
            working_file_commands::stage_saved_working_file_editor,
            working_file_commands::close_working_file_editor,
            working_file_commands::recovery::snapshot_editor_draft,
            working_file_commands::recovery::inspect_editor_drafts,
            working_file_commands::recovery::load_editor_draft_entry,
            working_file_commands::recovery::review_editor_draft,
            working_file_commands::recovery::discard_editor_draft,
            working_file_commands::recovery::discard_editor_draft_entry,
            gitlab_clone_commands::inspect_gitlab_project,
            gitlab_clone_commands::prepare_gitlab_clone,
            gitlab_clone_commands::execute_gitlab_clone,
            gitlab_clone_commands::discard_gitlab_clone_plan,
            gitlab_fork_commands::load_gitlab_namespaces,
            gitlab_fork_commands::inspect_gitlab_namespace,
            gitlab_fork_commands::load_gitlab_forks,
            gitlab_fork_commands::inspect_gitlab_fork,
            gitlab_commands::connect_gitlab_account,
            gitlab_commands::connect_gitlab_fork_account,
            gitlab_commands::notes::connect_gitlab_note_account,
            gitlab_commands::notes::prepare_gitlab_note,
            gitlab_commands::notes::discard_gitlab_note,
            gitlab_commands::notes::submit_gitlab_note,
            gitlab_fork_submission::prepare_gitlab_fork,
            gitlab_fork_submission::discard_gitlab_fork,
            gitlab_fork_submission::execute_gitlab_fork,
            gitlab_fork_recovery::list_gitlab_fork_records,
            gitlab_fork_recovery::reconcile_gitlab_fork_record,
            gitlab_fork_recovery::retire_gitlab_fork_record,
            gitlab_commands::gitlab_connections,
            gitlab_commands::load_gitlab_projects,
            gitlab_commands::load_gitlab_merge_requests,
            gitlab_commands::workspace_gitlab_reviews,
            workspace_review_commands::workspace_github_review_account,
            workspace_review_commands::workspace_github_reviews,
            gitlab_commands::load_gitlab_merge_request_details,
            gitlab_commands::disconnect_gitlab_account,
            terminal_profile_commands::validate_tool_profile,
            terminal_profile_commands::open_configured_terminal,
            file_tool_commands::prepare_file_tool_launch,
            file_tool_commands::launch_reviewed_file_tool,
            file_tool_commands::list_file_tool_sessions,
            file_tool_commands::stop_file_tool_command,
            file_tool_commands::review_file_tool_result,
            file_tool_commands::save_reviewed_file_tool_result,
            file_tool_commands::review_file_tool_staging,
            file_tool_commands::stage_reviewed_file_tool_result,
            file_tool_commands::review_file_tool_cleanup,
            file_tool_commands::discard_reviewed_file_tool_session,
            file_tool_commands::discard_file_tool_review,
            system_info,
            windows_launcher::inspect_windows_launcher,
            windows_launcher::repair_windows_shortcut,
            set_window_chrome_scale,
            set_window_chrome_colors,
            incoming_repository_links::incoming_repository_links,
            incoming_repository_links::acknowledge_incoming_repository_link,
            incoming_repository_links::dismiss_incoming_repository_link_overflow,
            cancel_git_operation,
            open_repository,
            inspect_saved_checkout_status,
            resolve_workspace_layout_path,
            clone_repository,
            initialize_repository,
            refresh_repository,
            refresh_repository_status,
            diagnose_signing,
            load_more_commits,
            set_checkpoint_visibility,
            search_tracked_files,
            search_repository_content,
            describe_commit,
            preview_history_drop,
            list_scalar_registrations,
            review_commit_note,
            save_commit_note,
            summarize_contributors,
            repository_file_commands::list_repository_files,
            repository_file_commands::review_repository_file_move,
            repository_file_commands::move_repository_file,
            repository_file_commands::create_repository_file,
            repository_file_commands::delete_repository_file,
            repository_file_commands::delete_untracked_repository_file,
            repository_file_commands::read_repository_file_text,
            load_reflog,
            inspect_previous_local_branch,
            load_more_changes,
            open_repository_in_file_manager,
            reveal_working_file,
            external_terminal::open_external_terminal,
            open_external_url,
            toggle_fullscreen,
            stage_all,
            unstage_all,
            stage_path,
            unstage_path,
            stage_worktree_rename,
            unstage_index_rename,
            discard_path,
            reference_commands::manage_reference,
            reference_commands::configure_remote,
            reference_commands::transport_reference,
            reference_commands::rename_reference,
            reference_commands::preview_remote_tag,
            stash_commands::stash_selected,
            stash_commands::stash_hunk,
            stash_commands::stash_hunks,
            stash_commands::review_stash_overlap,
            stash_commands::apply_stash_options,
            stash_commands::apply_stashed_file,
            stash_commands::branch_from_stash,
            stash_commands::stash_checkout,
            preview_discard,
            release_discard_preview,
            discard_changes,
            load_discard_recoveries,
            apply_saved_discard,
            forget_saved_discard,
            ignore_path,
            commit_changes,
            update_head_message,
            edit_commit,
            checkout_branch,
            checkout_remote_branch,
            sync_checkout_remote_branch,
            create_branch,
            create_branch_at,
            create_branch_reference,
            fast_forward_local_branch,
            create_worktree,
            create_worktree_for_branch,
            set_worktree_locked,
            remove_worktree,
            move_worktree,
            repair_worktree,
            worktree_registration_review,
            prune_worktree_registration,
            submodule_state_review,
            sync_submodule_url,
            set_submodule_tracking_branch,
            checkout_recorded_submodule_commit,
            deinit_submodule,
            remove_submodule,
            inspect_repository_integrity,
            add_submodule,
            initialize_submodule,
            initialize_all_submodules,
            update_submodule,
            update_all_submodules,
            checkout_commit,
            rename_branch,
            set_branch_upstream,
            delete_branch,
            delete_checkpoint_reference,
            delete_original_reference,
            integrate_branch,
            continue_merge,
            abort_merge,
            prepare_interactive_rebase,
            execute_interactive_rebase,
            continue_rebase,
            begin_rebase_split,
            preview_merge,
            compare_branches,
            load_hosting_page,
            load_hosted_review,
            load_hosted_inline_comments,
            load_hosted_threads,
            load_hosted_reviewer_page,
            load_hosted_issue,
            hosting_commands::prepare_issue_edit,
            hosting_commands::submit_issue_edit,
            hosting_commands::discard_issue_edit,
            load_hosted_pull_commits,
            list_ci_providers,
            load_ci_runs,
            load_ci_run_details,
            load_ci_job_log,
            branch_workflow_commands::load_branch_workflow,
            branch_workflow_commands::prepare_branch_workflow,
            branch_workflow_commands::execute_branch_workflow,
            branch_workflow_commands::discard_branch_workflow_plan,
            branch_workflow_commands::control_branch_workflow_finish,
            hosted_repository_commands::load_hosted_repositories,
            hosted_repository_commands::inspect_hosted_repository,
            hosted_repository_commands::prepare_hosted_clone,
            hosted_repository_commands::execute_hosted_clone,
            hosted_repository_commands::discard_hosted_clone_plan,
            hosting_commands::load_hosted_filtered_pull_page,
            hosting_commands::load_hosted_pull_templates,
            hosting_commands::prepare_hosted_write,
            fork_commands::load_hosted_forks,
            fork_commands::inspect_hosted_fork,
            fork_commands::prepare_hosted_fork,
            fork_commands::execute_hosted_fork,
            fork_commands::list_hosted_fork_requests,
            fork_commands::load_hosted_fork_request,
            fork_commands::reconcile_hosted_fork,
            fork_commands::prepare_hosted_fork_acknowledgement,
            fork_commands::execute_hosted_fork_acknowledgement,
            fork_commands::discard_hosted_fork_review,
            fork_remote_commands::prepare_hosted_fork_remote,
            fork_remote_commands::execute_hosted_fork_remote,
            fork_remote_commands::discard_hosted_fork_remote,
            fork_remote_commands::prepare_gitlab_fork_remote,
            fork_remote_commands::execute_gitlab_fork_remote,
            fork_remote_commands::discard_gitlab_fork_remote,
            hosting_commands::execute_hosted_write,
            hosting_commands::discard_hosted_write_plan,
            hosting_commands::prepare_local_hosted_suggestion,
            hosting_commands::apply_local_hosted_suggestion,
            hosting_commands::discard_local_hosted_suggestion,
            prepare_merge_rebase,
            execute_merge_rebase,
            export_diff_patch,
            review_diff_patch,
            import_diff_patch,
            export_revision_patch,
            export_commit_source_zip,
            review_subtree_split,
            split_subtree,
            review_git_bundle_export_range,
            export_git_bundle,
            review_git_bundle,
            import_git_bundle,
            review_mail_patch_export,
            preview_mail_patch_message,
            review_mail_delivery_envelope,
            dry_run_mail_delivery,
            prepare_system_mail_delivery,
            confirm_system_mail_delivery,
            discard_mail_delivery_review,
            compare_mail_patch_revisions,
            compare_rebase_revisions,
            check_mail_patch_whitespace,
            check_kernel_mail_patches,
            suggest_kernel_mail_recipients,
            export_mail_patch,
            export_mail_patch_files,
            review_mail_patch_import,
            import_mail_patch,
            control_mail_patch,
            skip_rebase,
            abort_rebase,
            fetch_repository,
            fetch_branches,
            shallow_history_state,
            perform_repository_maintenance,
            collect_repository_objects,
            review_backfill,
            download_promised_objects,
            sync_repository,
            lfs_pull,
            lfs_prune,
            lfs_prune_preview,
            lfs_prune_objects,
            lfs_initialize,
            lfs_track_pattern,
            lfs_tracking_rules,
            lfs_file_attributes,
            lfs_objects,
            lfs_locks,
            lfs_lock_file,
            lfs_unlock_file,
            lfs_fetch_preview,
            lfs_fetch_object,
            lfs_checkout_preview,
            lfs_checkout_object,
            lfs_untrack_pattern,
            sparse_checkout_set,
            sparse_checkout_reapply,
            sparse_checkout_disable,
            pull_repository,
            push_repository,
            review_push_destination,
            force_push_repository,
            publish_branch,
            add_remote,
            set_remote_url,
            set_repository_identity,
            preview_identity_scope,
            apply_identity_scope,
            remove_remote,
            stash_changes,
            pop_stash,
            apply_stash,
            pop_stash_entry,
            drop_stash,
            clear_stashes,
            rename_stash,
            create_tag,
            cherry_pick_commits,
            revert_commit,
            control_history_operation,
            reset_to_commit,
            recovery_commands::preview_reset,
            recovery_commands::execute_prepared_reset,
            recovery_commands::load_operation_recoveries,
            recovery_commands::restore_operation_recovery,
            recovery_commands::forget_operation_recovery,
            start_bisect,
            mark_bisect,
            reset_bisect,
            move_head,
            inspect_commit,
            inspect_tag,
            inspect_commit_file,
            inspect_gitlink_range,
            inspect_file_media,
            read_raster,
            repository_link_commands::parse_repository_link,
            repository_link_commands::create_repository_link,
            repository_link_commands::discover_repository_link,
            repository_link_commands::open_repository_link,
            repository_link_commands::repository_link_read_policy,
            repository_link_commands::repository_link_read_policies,
            repository_link_commands::resume_repository_link_auto_fetch,
            inspect_stash,
            inspect_stash_file,
            compare_commits,
            compare_commit_file,
            compare_commit_with_working_tree,
            compare_commit_file_with_working_tree,
            inspect_working_tree_file,
            working_tree_change_summary,
            application_updates::application_update_status,
            application_updates::set_automatic_application_updates,
            application_updates::check_application_update,
            application_updates::download_application_update,
            application_updates::install_application_update,
            application_updates::inspect_application_update,
            inspect_file_history,
            search_repository_history,
            locate_history_diff_match,
            inspect_file_history_page,
            inspect_file_history_parents,
            inspect_blame_navigation,
            inspect_history_commit,
            compare_history_revisions,
            inspect_file_blame,
            inspect_file_blame_page,
            restore_files_from_commit,
            inspect_conflict,
            inspect_conflict_reuse_settings,
            review_conflict_reuse_change,
            apply_conflict_reuse_change,
            resolve_conflict,
            apply_working_tree_hunk,
            apply_working_tree_lines,
            undo_discard,
            redo_discard,
            open_terminal,
            terminal_live::live_terminal_state,
            terminal_live::open_live_terminal,
            terminal_live::end_live_terminal,
            terminal_live::set_live_terminal_pinned,
            terminal_directory::terminal_working_directory,
            terminal_history::read_terminal_history,
            terminal_history::enable_terminal_history,
            terminal_history::write_terminal_history,
            terminal_history::clear_terminal_history,
            terminal_output::read_terminal_output,
            write_terminal,
            resize_terminal,
            close_terminal,
        ]
    };
}

fn runtime_ipc_handler() -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static
{
    desktop_commands!(tauri::generate_handler)
}

#[cfg(feature = "export-ipc")]
pub fn ipc_registry() -> tauri_specta::Builder<tauri::Wry> {
    ipc_events().commands(desktop_commands!(tauri_specta::collect_commands))
}

#[cfg(all(test, unix))]
mod tests {
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    use super::{await_desktop_opener, browser_unavailable};
    use super::{repository_watch_paths, validate_external_url};
    use notify::{EventKind, RecursiveMode, Watcher};
    use portable_pty::{CommandBuilder, NativePtySystem, PtySize, PtySystem};
    use std::fs;
    use std::io::Read;
    use std::path::Path;
    use std::process::Command;
    use std::sync::mpsc;
    use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

    #[test]
    fn pending_history_page_blocks_canonical_checkout_alias_but_not_another_checkout() {
        let fixture = tempfile::tempdir().expect("create owned history-page fixture");
        let init = |name| {
            let path = fixture.path().join(name);
            fs::create_dir(&path).unwrap();
            let output = Command::new("git")
                .env_clear()
                .env("PATH", std::env::var_os("PATH").unwrap_or_default())
                .arg("-C")
                .arg(&path)
                .args(["init", "--quiet", "--template="])
                .output()
                .unwrap();
            assert!(output.status.success(), "{:?}", output.stderr);
            path
        };
        let source = init("source");
        let other = init("other");
        fs::create_dir(source.join("subdirectory")).unwrap();
        let alias = fixture.path().join("source-alias");
        std::os::unix::fs::symlink(&source, &alias).unwrap();

        let session = |path| {
            std::sync::Arc::new(super::RepositorySession {
                path,
                incoming_link_guard: Default::default(),
                no_lazy_reads: Default::default(),
                pause_auto_sync: Default::default(),
                operation: Default::default(),
                history_cursor: Default::default(),
                history_limit: super::INITIAL_HISTORY_LIMIT.into(),
                status_limit: super::INITIAL_STATUS_LIMIT.into(),
                show_checkpoints: Default::default(),
            })
        };
        let source_root = super::resolve_repository(&source).unwrap();
        let other_root = super::resolve_repository(&other).unwrap();
        let repositories = std::collections::HashMap::from([
            ("repo-source".into(), session(source_root.clone())),
            ("repo-other".into(), session(other_root.clone())),
        ]);
        let alias_root = super::resolve_repository(&alias.join("subdirectory")).unwrap();
        assert_eq!(alias_root, source_root);
        let pending = ["repo-source".to_owned()];
        assert_eq!(
            super::registered_repository_id_for_open(&repositories, &alias_root, &pending)
                .unwrap_err()
                .kind,
            "repositoryOpenHistoryPending"
        );
        assert_eq!(
            super::registered_repository_id_for_open(&repositories, &other_root, &pending)
                .unwrap()
                .as_deref(),
            Some("repo-other")
        );
        assert_eq!(
            super::registered_repository_id_for_open(&repositories, &alias_root, &[])
                .unwrap()
                .as_deref(),
            Some("repo-source")
        );
    }

    #[test]
    fn external_links_require_bounded_https_urls() {
        assert!(validate_external_url("https://github.com/example/git-khronos/pulls").is_ok());
        for invalid in [
            "http://github.com/example/git-khronos/pulls",
            "file:///tmp/git-khronos",
            "javascript:alert(1)",
            "https://github.com/example\n/git-khronos",
        ] {
            assert_eq!(
                validate_external_url(invalid)
                    .expect_err("reject unsafe external URL")
                    .kind,
                "invalidExternalUrl"
            );
        }
        assert!(
            validate_external_url(&format!("https://example.test/{}", "a".repeat(2_049))).is_err()
        );
    }

    #[cfg(any(target_os = "linux", target_os = "macos"))]
    #[test]
    fn external_opener_reports_refusal_and_leaves_long_lived_browser_running() {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        runtime.block_on(async {
            let directory = tempfile::tempdir().unwrap();
            let missing = tokio::process::Command::new(directory.path().join("absent")).spawn();
            assert_eq!(
                await_desktop_opener(missing, Duration::from_secs(1), browser_unavailable)
                    .await
                    .unwrap_err()
                    .kind,
                "externalUrlUnavailable"
            );
            for (code, succeeds) in [("0", true), ("7", false)] {
                let child = tokio::process::Command::new("sh")
                    .args(["-c", "exit \"$1\"", "opener-fixture", code])
                    .spawn();
                assert_eq!(
                    await_desktop_opener(child, Duration::from_secs(2), browser_unavailable)
                        .await
                        .is_ok(),
                    succeeds
                );
            }
            let child = tokio::process::Command::new("sh")
                .args([
                    "-c",
                    "i=0; while [ ! -f allow-exit ] && [ \"$i\" -lt 80 ]; do sleep 0.05; i=$((i+1)); done; test -f allow-exit && : > completed",
                ])
                .current_dir(directory.path())
                .spawn();
            await_desktop_opener(child, Duration::from_millis(50), browser_unavailable)
                .await
                .expect("a browser still running past the deadline is not a refusal");
            fs::write(directory.path().join("allow-exit"), "").unwrap();
            tokio::time::timeout(Duration::from_secs(3), async {
                while !directory.path().join("completed").is_file() {
                    tokio::time::sleep(Duration::from_millis(10)).await;
                }
            })
            .await
            .expect("the launcher must remain alive past the deadline");
        });
    }

    #[test]
    fn pseudo_terminal_starts_in_the_requested_repository() {
        let expected = Path::new(env!("CARGO_MANIFEST_DIR"));
        let pair = NativePtySystem::default()
            .openpty(PtySize {
                rows: 24,
                cols: 80,
                pixel_width: 0,
                pixel_height: 0,
            })
            .expect("open test pseudo-terminal");
        let mut command = CommandBuilder::new("/bin/sh");
        command.args(["-c", "printf '%s\\n' \"$PWD\""]);
        super::configure_terminal_command(&mut command, expected);
        let mut child = pair
            .slave
            .spawn_command(command)
            .expect("spawn shell in test pseudo-terminal");
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().expect("clone PTY reader");
        let mut output = Vec::new();
        let mut buffer = [0_u8; 256];
        loop {
            match reader.read(&mut buffer) {
                Ok(0) | Err(_) => break,
                Ok(length) => output.extend_from_slice(&buffer[..length]),
            }
        }
        child.wait().expect("wait for test shell");
        assert!(
            String::from_utf8_lossy(&output).contains(&expected.to_string_lossy().to_string()),
            "PTY output did not contain its requested cwd: {}",
            String::from_utf8_lossy(&output),
        );
    }

    #[test]
    fn terminal_context_clears_git_overrides_but_preserves_user_configuration() {
        let mut command = CommandBuilder::new("/bin/sh");
        for variable in git_khronos_git_core::GIT_CONTEXT_ENVIRONMENT_VARIABLES {
            command.env(variable, "inherited override");
        }
        for (variable, value) in [
            ("PATH", "/owned/test/bin"),
            ("SSH_AUTH_SOCK", "/owned/test/agent"),
            ("GIT_CONFIG_GLOBAL", "/owned/test/gitconfig"),
        ] {
            command.env(variable, value);
        }
        super::configure_terminal_command(&mut command, Path::new(env!("CARGO_MANIFEST_DIR")));
        for variable in git_khronos_git_core::GIT_CONTEXT_ENVIRONMENT_VARIABLES {
            assert!(
                command.get_env(variable).is_none(),
                "Inherited {variable} survived terminal startup"
            );
        }
        for (variable, value) in [
            ("PATH", "/owned/test/bin"),
            ("SSH_AUTH_SOCK", "/owned/test/agent"),
            ("GIT_CONFIG_GLOBAL", "/owned/test/gitconfig"),
            ("TERM", "xterm-256color"),
            ("COLORTERM", "truecolor"),
        ] {
            assert_eq!(command.get_env(variable), Some(std::ffi::OsStr::new(value)));
        }
    }

    #[test]
    fn stopping_a_terminal_reaps_the_owned_child_and_is_idempotent() {
        let mut child = Command::new("/bin/sh")
            .args(["-c", "exec sleep 30"])
            .spawn()
            .expect("spawn owned terminal process");
        let pid = child.id();
        super::stop_terminal_child(&mut child).expect("terminate and reap owned child");
        assert!(child.try_wait().unwrap().is_some());
        super::stop_terminal_child(&mut child).expect("already exited child is harmless");
        #[cfg(target_os = "linux")]
        assert!(
            !Path::new(&format!("/proc/{pid}/stat")).exists(),
            "Terminal process was not reaped"
        );
        #[cfg(not(target_os = "linux"))]
        let _ = pid;
    }

    #[test]
    fn blocked_terminal_input_does_not_hold_the_shared_registry() {
        use std::io::Write;
        use std::sync::{Arc, Condvar, Mutex};
        struct BlockedWriter {
            entered: mpsc::Sender<()>,
            release: Arc<(Mutex<bool>, Condvar)>,
        }
        impl Write for BlockedWriter {
            fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
                self.entered.send(()).unwrap();
                let (lock, ready) = &*self.release;
                let mut released = lock.lock().unwrap();
                while !*released {
                    released = ready.wait(released).unwrap();
                }
                Ok(bytes.len())
            }
            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }
        let state = Arc::new(super::AppState::default());
        let pair = NativePtySystem::default()
            .openpty(PtySize {
                rows: 24,
                cols: 80,
                pixel_width: 0,
                pixel_height: 0,
            })
            .unwrap();
        let mut command = CommandBuilder::new("/bin/sh");
        command.args(["-c", "exec sleep 30"]);
        let child = pair.slave.spawn_command(command).unwrap();
        drop(pair.slave);
        let release = Arc::new((Mutex::new(false), Condvar::new()));
        let (entered, observed) = mpsc::channel();
        state.terminals.lock().unwrap().insert(
            "blocked".into(),
            super::TerminalSession {
                live: None,
                #[cfg(target_os = "linux")]
                directory: None,
                master: pair.master,
                child: Arc::new(Mutex::new(child)),
                lifecycle: Arc::default(),
                cancelled: Arc::new(std::sync::atomic::AtomicBool::new(false)),
                writer: Arc::new(tauri::async_runtime::Mutex::new(Box::new(BlockedWriter {
                    entered,
                    release: release.clone(),
                }))),
            },
        );
        let writer_state = state.clone();
        let worker = std::thread::spawn(move || {
            tauri::async_runtime::block_on(super::write_terminal_data(
                &writer_state,
                "blocked",
                b"paste".to_vec(),
            ))
        });
        let started = observed.recv_timeout(Duration::from_secs(5)).is_ok();
        let controls_available = state.terminals.try_lock().is_ok();
        // Release and reap the owned fixture before asserting, including on red.
        *release.0.lock().unwrap() = true;
        release.1.notify_all();
        let written = worker.join().unwrap();
        let terminal = state.terminals.lock().unwrap().remove("blocked").unwrap();
        super::stop_terminal_child(terminal.child.lock().unwrap().as_mut()).unwrap();
        assert!(
            started,
            "Owned writer did not reach its controlled blocking point"
        );
        written.unwrap();
        assert!(
            controls_available,
            "Blocked input held the shared terminal registry"
        );
    }

    #[test]
    fn metadata_watcher_observes_a_reftable_only_branch_update() {
        let fixture = tempfile::tempdir().expect("create owned watcher fixture");
        let root = fixture.path();
        let git = |args: &[&str]| {
            Command::new("git")
                .arg("-C")
                .arg(root)
                .args(args)
                .output()
                .unwrap()
        };
        let init = git(&["init", "-q", "-b", "main", "--ref-format=reftable"]);
        if !init.status.success()
            && String::from_utf8_lossy(&init.stderr).contains("unknown option")
        {
            return; // This Git only supports traditional reference storage.
        }
        assert!(init.status.success(), "{:?}", init.stderr);
        let commit = git(&[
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
        ]);
        assert!(commit.status.success(), "{:?}", commit.stderr);
        let root = root.canonicalize().unwrap();
        let head_file = fs::read(root.join(".git/HEAD")).unwrap();
        let list_path = root.join(".git/reftable/tables.list");
        let list = fs::read(&list_path).unwrap();
        let paths = repository_watch_paths(&root).expect("locate watched metadata");
        let (sender, receiver) = mpsc::channel();
        let mut watcher = notify::recommended_watcher(sender).expect("create metadata watcher");
        for path in &paths.non_recursive {
            watcher.watch(path, RecursiveMode::NonRecursive).unwrap();
        }
        for path in &paths.recursive {
            watcher.watch(path, RecursiveMode::Recursive).unwrap();
        }
        assert!(
            git(&["update-ref", "refs/heads/reftable-probe", "HEAD"])
                .status
                .success()
        );
        assert_eq!(fs::read(root.join(".git/HEAD")).unwrap(), head_file);
        assert_ne!(fs::read(&list_path).unwrap(), list);
        let deadline = Instant::now() + Duration::from_secs(3);
        let observed = loop {
            match receiver.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
                Ok(Ok(event))
                    if !matches!(event.kind, EventKind::Access(_))
                        && event.paths.contains(&list_path) =>
                {
                    break true;
                }
                Ok(_) if Instant::now() < deadline => continue,
                _ => break false,
            }
        };
        assert!(
            observed,
            "a branch update did not notify on the replaced reftable stack"
        );
    }

    #[test]
    fn metadata_watcher_observes_git_updates() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("read clock")
            .as_nanos();
        let root =
            std::env::temp_dir().join(format!("git-khronos-watch-{}-{unique}", std::process::id()));
        fs::create_dir_all(&root).expect("create watcher fixture");
        let initialized = Command::new("git")
            .arg("-C")
            .arg(&root)
            .args(["init", "-b", "main"])
            .output()
            .expect("initialize watcher repository");
        assert!(initialized.status.success());

        let metadata_paths = repository_watch_paths(&root).expect("locate watcher metadata");
        assert!(
            metadata_paths
                .recursive
                .iter()
                .all(|path| path.file_name().is_none_or(|name| name != "objects")),
            "object databases must never be watched recursively"
        );
        let (sender, receiver) = mpsc::channel();
        let mut watcher = notify::recommended_watcher(sender).expect("create metadata watcher");
        for path in &metadata_paths.non_recursive {
            watcher
                .watch(path, RecursiveMode::NonRecursive)
                .expect("watch metadata root");
        }
        for path in &metadata_paths.recursive {
            watcher
                .watch(path, RecursiveMode::Recursive)
                .expect("watch mutable metadata tree");
        }

        let configured = Command::new("git")
            .arg("-C")
            .arg(&root)
            .args(["config", "git-khronos.watcher-test", "changed"])
            .output()
            .expect("change Git metadata");
        assert!(configured.status.success());

        let deadline = Instant::now() + Duration::from_secs(5);
        let observed = loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                break false;
            }
            match receiver.recv_timeout(remaining) {
                Ok(Ok(event))
                    if !matches!(event.kind, EventKind::Access(_))
                        && event.paths.iter().any(|path| {
                            metadata_paths
                                .non_recursive
                                .iter()
                                .chain(metadata_paths.recursive.iter())
                                .any(|metadata| path.starts_with(metadata))
                        }) =>
                {
                    break true;
                }
                Ok(_) => continue,
                Err(_) => break false,
            }
        };
        assert!(observed, "Git metadata change should emit a watcher event");

        drop(watcher);
        fs::remove_dir_all(root).expect("remove watcher fixture");
    }
}
