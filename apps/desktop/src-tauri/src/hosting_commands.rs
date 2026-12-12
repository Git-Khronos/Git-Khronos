use super::*;
use git_khronos_git_core::{
    HostedSuggestionPlan, HostedSuggestionReceipt, HostedSuggestionReview,
    HostedSuggestionSelection, HostedWritePlan, HostedWriteReceipt, HostedWriteRequest,
};
use std::time::{Duration, Instant};

const PLAN_LIFETIME: Duration = Duration::from_secs(15 * 60);

pub(super) struct CachedPlan<T = HostedWritePlan> {
    repo_id: String,
    remote: String,
    plan: T,
    created: Instant,
}

#[derive(Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PreparedHostedWrite {
    token: String,
    plan: HostedWritePlan,
}

fn take_plan<T>(
    plans: &mut HashMap<String, CachedPlan<T>>,
    repo_id: &str,
    token: &str,
) -> Result<CachedPlan<T>, AppError> {
    if !plans
        .get(token)
        .is_some_and(|plan| plan.repo_id == repo_id && plan.created.elapsed() < PLAN_LIFETIME)
    {
        return Err(AppError {
            kind: "staleHostedWritePlan".into(),
            message: "That hosted submission preview expired or was already used.".into(),
            hint: Some(
                "Reload the provider state and prepare a fresh preview before submitting.".into(),
            ),
        });
    }
    Ok(plans.remove(token).expect("validated hosted write plan"))
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn load_hosted_filtered_pull_page(
    repo_id: String,
    remote: String,
    query: git_khronos_git_core::HostedPullFilterQuery,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::HostedFilteredPullPage, AppError> {
    let (cancellation, _operation) = register_active_operation(&app, operation_id)?;
    let completed = cancellation.clone();
    let page = with_repository_background_read(repo_id, app, move |path| {
        git_khronos_git_core::load_hosted_filtered_pull_page(path, &remote, query, &cancellation)
    })
    .await?;
    if completed.is_cancelled() {
        return Err(AppError {
            kind: "operationCancelled".into(),
            message: "Pull-request filtering was cancelled.".into(),
            hint: None,
        });
    }
    Ok(page)
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn load_hosted_pull_templates(
    repo_id: String,
    remote: String,
    query: git_khronos_git_core::HostedPullTemplateQuery,
    operation_id: String,
    app: AppHandle,
) -> Result<git_khronos_git_core::HostedPullTemplateResult, AppError> {
    let (cancellation, _operation) = register_active_operation(&app, operation_id)?;
    let completed = cancellation.clone();
    let result = with_repository_background_read(repo_id, app, move |path| {
        git_khronos_git_core::load_hosted_pull_templates(path, &remote, query, &cancellation)
    })
    .await?;
    if completed.is_cancelled() {
        return Err(AppError {
            kind: "operationCancelled".into(),
            message: "Repository template inspection was cancelled.".into(),
            hint: None,
        });
    }
    Ok(result)
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn prepare_hosted_write(
    repo_id: String,
    remote: String,
    request: HostedWriteRequest,
    operation_id: String,
    app: AppHandle,
) -> Result<PreparedHostedWrite, AppError> {
    let (cancellation, _operation) = register_active_operation(&app, operation_id)?;
    let completed_cancellation = cancellation.clone();
    // Provider requests never mutate Git files or refs. Core revalidates local
    // bindings; do not hold a Git operation lock across remote HTTP requests.
    let selected_remote = remote.clone();
    let plan = with_repository_background_read(repo_id.clone(), app.clone(), move |path| {
        git_khronos_git_core::prepare_hosted_write(path, &selected_remote, request, &cancellation)
    })
    .await?;
    if completed_cancellation.is_cancelled() {
        return Err(AppError {
            kind: "operationCancelled".into(),
            message: "Hosted request preparation was cancelled.".into(),
            hint: None,
        });
    }
    let state = app.state::<AppState>();
    let token = format!("hosted-{}", state.next_id.fetch_add(1, Ordering::Relaxed));
    let mut plans = state.hosted_write_plans.lock().map_err(state_error)?;
    plans.retain(|_, cached| cached.repo_id != repo_id && cached.created.elapsed() < PLAN_LIFETIME);
    plans.insert(
        token.clone(),
        CachedPlan {
            repo_id,
            remote,
            plan: plan.clone(),
            created: Instant::now(),
        },
    );
    Ok(PreparedHostedWrite { token, plan })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn execute_hosted_write(
    repo_id: String,
    token: String,
    operation_id: String,
    app: AppHandle,
) -> Result<HostedWriteReceipt, AppError> {
    let (cancellation, _operation) = register_active_operation(&app, operation_id)?;
    // Consume the immutable server-side plan before resolving the repository
    // or starting any process. Success, cancellation and uncertain outcomes
    // all require a fresh, explicit preparation for another submission.
    let cached = {
        let state = app.state::<AppState>();
        let mut plans = state.hosted_write_plans.lock().map_err(state_error)?;
        take_plan(&mut plans, &repo_id, &token)?
    };
    let mutates_refs = matches!(
        cached.plan.request,
        HostedWriteRequest::CleanupBranch { .. }
    );
    let execute = move |path: &std::path::Path| {
        git_khronos_git_core::execute_hosted_write(
            path,
            &cached.remote,
            &cached.plan,
            &cancellation,
        )
    };
    if mutates_refs {
        with_repository_background(repo_id, app, execute).await
    } else {
        with_repository_background_read(repo_id, app, execute).await
    }
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub fn discard_hosted_write_plan(
    repo_id: String,
    token: String,
    state: tauri::State<'_, AppState>,
) -> Result<bool, AppError> {
    let mut plans = state.hosted_write_plans.lock().map_err(state_error)?;
    if plans
        .get(&token)
        .is_some_and(|cached| cached.repo_id == repo_id)
    {
        plans.remove(&token);
        Ok(true)
    } else {
        Ok(false)
    }
}

use git_khronos_git_core::hosting_issue::{HostedIssueEdit, HostedIssueSnapshot};

#[derive(Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PreparedIssueEdit {
    token: String,
    edit: HostedIssueEdit,
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn prepare_issue_edit(
    repo_id: String,
    remote: String,
    edit: HostedIssueEdit,
    operation_id: String,
    app: AppHandle,
) -> Result<PreparedIssueEdit, AppError> {
    let (cancellation, _operation) = register_active_operation(&app, operation_id)?;
    let checked = with_repository_background_read(repo_id.clone(), app.clone(), move |path| {
        edit.prepare(path, &remote, &cancellation)?;
        Ok(CachedPlan {
            repo_id,
            remote,
            plan: edit,
            created: Instant::now(),
        })
    })
    .await?;
    let state = app.state::<AppState>();
    let token = format!("issue-{}", state.next_id.fetch_add(1, Ordering::Relaxed));
    let mut plans = state.issue_edit_plans.lock().map_err(state_error)?;
    plans.retain(|_, cached| {
        cached.repo_id != checked.repo_id && cached.created.elapsed() < PLAN_LIFETIME
    });
    let edit = checked.plan.clone();
    plans.insert(token.clone(), checked);
    Ok(PreparedIssueEdit { token, edit })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn submit_issue_edit(
    repo_id: String,
    token: String,
    operation_id: String,
    app: AppHandle,
) -> Result<HostedIssueSnapshot, AppError> {
    let (cancellation, _operation) = register_active_operation(&app, operation_id)?;
    let cached = {
        let state = app.state::<AppState>();
        let mut plans = state.issue_edit_plans.lock().map_err(state_error)?;
        take_plan(&mut plans, &repo_id, &token)?
    };
    with_repository_background_read(repo_id, app, move |path| {
        cached.plan.submit(path, &cached.remote, &cancellation)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub fn discard_issue_edit(
    repo_id: String,
    token: String,
    state: tauri::State<'_, AppState>,
) -> Result<bool, AppError> {
    let mut plans = state.issue_edit_plans.lock().map_err(state_error)?;
    Ok(take_plan(&mut plans, &repo_id, &token).is_ok())
}

pub(super) struct CachedSuggestion {
    repo_id: String,
    plan: HostedSuggestionPlan,
    created: Instant,
}

#[derive(Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PreparedLocalHostedSuggestion {
    token: String,
    review: HostedSuggestionReview,
}

fn suggestion_unavailable() -> AppError {
    AppError {
        kind: "staleHostedSuggestion".into(),
        message: "The local suggestion review is no longer available.".into(),
        hint: Some("Check the working file before preparing another review.".into()),
    }
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn prepare_local_hosted_suggestion(
    repo_id: String,
    remote: String,
    selection: HostedSuggestionSelection,
    operation_id: String,
    app: AppHandle,
) -> Result<PreparedLocalHostedSuggestion, AppError> {
    let (cancellation, _operation) = register_active_operation(&app, operation_id)?;
    let read = cancellation.clone();
    let plan = with_repository_background_read(repo_id.clone(), app.clone(), move |path| {
        git_khronos_git_core::prepare_hosted_suggestion(path, &remote, selection, &read)
    })
    .await?;
    let mut random = [0_u8; 16];
    getrandom::fill(&mut random).map_err(|_| suggestion_unavailable())?;
    let token: String = random.iter().map(|byte| format!("{byte:02x}")).collect();
    let state = app.state::<AppState>();
    let mut plans = state.hosted_suggestion_plans.lock().map_err(state_error)?;
    plans.retain(|_, cached| cached.repo_id != repo_id && cached.created.elapsed() < PLAN_LIFETIME);
    if cancellation.is_cancelled() || plans.len() >= 8 || plans.contains_key(&token) {
        return Err(suggestion_unavailable());
    }
    let review = plan.review.clone();
    plans.insert(
        token.clone(),
        CachedSuggestion {
            repo_id,
            plan,
            created: Instant::now(),
        },
    );
    Ok(PreparedLocalHostedSuggestion { token, review })
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn apply_local_hosted_suggestion(
    repo_id: String,
    token: String,
    operation_id: String,
    app: AppHandle,
) -> Result<HostedSuggestionReceipt, AppError> {
    let (cancellation, operation) = register_active_operation(&app, operation_id)?;
    let cached = {
        let state = app.state::<AppState>();
        let mut plans = state.hosted_suggestion_plans.lock().map_err(state_error)?;
        if !plans.get(&token).is_some_and(|cached| {
            cached.repo_id == repo_id && cached.created.elapsed() < PLAN_LIFETIME
        }) {
            return Err(suggestion_unavailable());
        }
        plans.remove(&token).ok_or_else(suggestion_unavailable)?
    };
    tauri::async_runtime::spawn_blocking(move || {
        let _operation = operation;
        let state = app.state::<AppState>();
        let session = repository_session(&repo_id, &state)?;
        let verified = session.with_read_policy(|| {
            cached
                .plan
                .revalidate_provider(&session.path, &cancellation)
        })?;
        let _repository = session.operation.lock().map_err(state_error)?;
        session.with_read_policy(|| verified.apply_local(&session.path, &cancellation))
    })
    .await
    .map_err(background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub fn discard_local_hosted_suggestion(
    repo_id: String,
    token: String,
    state: tauri::State<'_, AppState>,
) -> Result<bool, AppError> {
    let mut plans = state.hosted_suggestion_plans.lock().map_err(state_error)?;
    if plans
        .get(&token)
        .is_some_and(|cached| cached.repo_id == repo_id)
    {
        plans.remove(&token);
        Ok(true)
    } else {
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn cached() -> CachedPlan {
        CachedPlan {
            repo_id: "owned-repo".into(),
            remote: "origin".into(),
            created: Instant::now(),
            plan: HostedWritePlan {
                repository: "team/owned".into(),
                actor: "owned-author".into(),
                actor_id: "501".into(),
                source_repository: None,
                head_oid: "a".repeat(40),
                base_oid: "b".repeat(40),
                base_branch: "main".into(),
                reply_target: None,
                thread_target: None,
                line_excerpt: None,
                line_patch_fingerprint: None,
                cleanup_destination_state: None,
                request: HostedWriteRequest::Review {
                    number: 1,
                    expected_head_oid: "a".repeat(40),
                    event: git_khronos_git_core::HostedReviewEvent::Comment,
                    body: "Owned text".into(),
                },
            },
        }
    }
    #[test]
    fn a_submission_token_is_repository_bound_and_consumed_exactly_once() {
        let mut plans = HashMap::from([("owned-token".into(), cached())]);
        assert!(take_plan(&mut plans, "other-repo", "owned-token").is_err());
        assert_eq!(plans.len(), 1);
        let plan = take_plan(&mut plans, "owned-repo", "owned-token").unwrap();
        assert_eq!(plan.remote, "origin");
        assert!(plans.is_empty());
        assert!(take_plan(&mut plans, "owned-repo", "owned-token").is_err());
    }
    #[test]
    fn expired_or_unknown_tokens_cannot_dispatch_a_submission() {
        let mut expired = cached();
        expired.created = Instant::now() - PLAN_LIFETIME;
        let mut plans = HashMap::from([("expired".into(), expired)]);
        assert!(take_plan(&mut plans, "owned-repo", "expired").is_err());
        assert!(take_plan(&mut plans, "owned-repo", "unknown").is_err());
    }
}
