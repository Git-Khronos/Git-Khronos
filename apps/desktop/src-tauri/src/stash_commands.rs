use super::*;
use git_khronos_git_core::{StashOptions, StashOverlapReview};

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn review_stash_overlap(
    repo_id: String,
    reference: String,
    expected_oid: String,
    app: AppHandle,
) -> Result<StashOverlapReview, AppError> {
    with_repository_background_read(repo_id, app, move |path| {
        git_khronos_git_core::review_stash_overlap(path, &reference, &expected_oid)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn stash_selected(
    repo_id: String,
    options: StashOptions,
    expected_head_oid: Option<String>,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        mutate_and_refresh(&repo_id, &state, |path| {
            match expected_head_oid.as_deref() {
                Some(head) => {
                    git_khronos_git_core::stash_with_options_reviewed(path, &options, head)
                }
                None => git_khronos_git_core::stash_with_options(path, &options),
            }
        })
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn stash_hunk(
    repo_id: String,
    path: String,
    hunk_index: usize,
    expected_patch: String,
    expected_head_oid: String,
    expected_branch: Option<String>,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let _operation = session.operation.lock().map_err(state_error)?;
        git_khronos_git_core::stash_reviewed_hunk(
            &session.path,
            &path,
            hunk_index,
            &expected_patch,
            &expected_head_oid,
            expected_branch.as_deref(),
        )?;
        build_snapshot(repo_id, &session).map_err(|error| AppError {
            kind: "stashHunkRefreshFailed".into(),
            message: format!(
                "The hunk was stashed, but the repository view could not refresh: {}",
                error.message
            ),
            hint: Some("Refresh the repository and inspect Stashes before retrying.".into()),
        })
    })
    .await
    .map_err(background_task_error)?
}

#[derive(serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StashHunkBatchEntry {
    path: String,
    hunk_indices: Vec<usize>,
    expected_patch: String,
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn stash_hunks(
    repo_id: String,
    selections: Vec<StashHunkBatchEntry>,
    expected_head_oid: String,
    expected_branch: Option<String>,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let _operation = session.operation.lock().map_err(state_error)?;
        let selections = selections
            .iter()
            .map(|entry| git_khronos_git_core::StashHunkSelection {
                file: &entry.path,
                hunk_indices: &entry.hunk_indices,
                expected_patch: &entry.expected_patch,
            })
            .collect::<Vec<_>>();
        git_khronos_git_core::stash_reviewed_hunks(
            &session.path,
            &selections,
            &expected_head_oid,
            expected_branch.as_deref(),
        )?;
        build_snapshot(repo_id, &session).map_err(|error| AppError {
            kind: "stashHunkRefreshFailed".into(),
            message: format!(
                "The selected hunks were stashed, but the repository view could not refresh: {}",
                error.message
            ),
            hint: Some("Refresh the repository and inspect Stashes before retrying.".into()),
        })
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn apply_stash_options(
    repo_id: String,
    reference: String,
    expected_oid: String,
    restore_index: bool,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        mutate_and_refresh(&repo_id, &state, |path| {
            git_khronos_git_core::apply_stash_with_index(
                path,
                &reference,
                &expected_oid,
                restore_index,
            )
        })
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn apply_stashed_file(
    repo_id: String,
    reference: String,
    expected_oid: String,
    path: String,
    previous_path: Option<String>,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        mutate_and_refresh(&repo_id, &state, |repository| {
            git_khronos_git_core::apply_stashed_file(
                repository,
                &reference,
                &expected_oid,
                &path,
                previous_path.as_deref(),
            )
        })
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn branch_from_stash(
    repo_id: String,
    reference: String,
    expected_oid: String,
    name: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        mutate_and_refresh(&repo_id, &state, |path| {
            git_khronos_git_core::create_branch_from_stash(path, &reference, &expected_oid, &name)
        })
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn stash_checkout(
    repo_id: String,
    name: String,
    expected_head: String,
    expected_target: String,
    message: String,
    app: AppHandle,
) -> Result<RepositorySnapshot, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        mutate_and_refresh(&repo_id, &state, |path| {
            git_khronos_git_core::stash_and_checkout(
                path,
                &name,
                &expected_head,
                &expected_target,
                &message,
            )
        })
    })
    .await
    .map_err(background_task_error)?
}
