use super::*;
use git_khronos_git_core::{HostedAccount, WorkspaceReviewRemote, WorkspaceReviewSummary};
use std::sync::atomic::AtomicUsize;

const MAX_CONCURRENT: usize = 2;
static IN_FLIGHT: AtomicUsize = AtomicUsize::new(0);

pub(super) struct ReviewPermit;

pub(super) fn admit() -> Result<ReviewPermit, AppError> {
    IN_FLIGHT
        .try_update(Ordering::AcqRel, Ordering::Acquire, |current| {
            (current < MAX_CONCURRENT).then_some(current + 1)
        })
        .map(|_| ReviewPermit)
        .map_err(|_| AppError {
            kind: "workspaceHostedReviewBusy".into(),
            message: "Two workspace review reads are already in progress.".into(),
            hint: Some("Wait for them to finish before starting another batch.".into()),
        })
}

impl Drop for ReviewPermit {
    fn drop(&mut self) {
        IN_FLIGHT.fetch_sub(1, Ordering::AcqRel);
    }
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn workspace_github_review_account(
    operation_id: String,
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<HostedAccount, AppError> {
    gitlab_commands::main_label(window.label())?;
    let permit = admit()?;
    let (cancellation, active) = register_active_operation(&app, operation_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (_permit, _active) = (permit, active);
        git_khronos_git_core::selected_workspace_github_account(&cancellation)
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn workspace_github_reviews(
    repo_id: String,
    remote: WorkspaceReviewRemote,
    expected_account: HostedAccount,
    operation_id: String,
    window: tauri::WebviewWindow,
    app: AppHandle,
) -> Result<WorkspaceReviewSummary, AppError> {
    gitlab_commands::main_label(window.label())?;
    let permit = admit()?;
    let (cancellation, active) = register_active_operation(&app, operation_id)?;
    with_repository_background_read(repo_id, app, move |path| {
        let (_permit, _active) = (permit, active);
        git_khronos_git_core::workspace_github_reviews(
            path,
            &remote,
            &expected_account,
            &cancellation,
        )
    })
    .await
}
