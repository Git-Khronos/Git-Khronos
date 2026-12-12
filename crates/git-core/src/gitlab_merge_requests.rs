//! Read-only GitLab merge requests bound to the selected account and project.

use super::{
    AppError, CancellationToken, GitLabAccount, GitLabInstance, GitLabProject, GitLabProjectQuery,
    GitLabReadTransport, gitlab_projects, hosted_repositories, load_gitlab_account_with,
    operation_cancelled,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;

const PAGE_SIZE: usize = 20;
const MAX_PAGE: u32 = 1000;
const MAX_DESCRIPTION: usize = 64 * 1024;

#[derive(Clone, Debug, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GitLabMergeRequestProject {
    pub id: String,
    pub full_path: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct GitLabMergeRequestSummary {
    pub iid: String,
    pub title: String,
    pub state: String,
    pub draft: Option<bool>,
    pub source_branch: String,
    pub target_branch: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct GitLabMergeRequestPage {
    pub account: GitLabAccount,
    pub project: GitLabProject,
    pub page: u32,
    pub entries: Vec<GitLabMergeRequestSummary>,
    pub next_page: Option<u32>,
    // A full page permits a further read. It does not prove another page exists.
    pub page_limit_reached: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct GitLabMergeRequestDetails {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub global_id: Option<String>,
    pub account: GitLabAccount,
    pub project: GitLabProject,
    pub entry: GitLabMergeRequestSummary,
    pub description: Option<String>,
    pub description_truncated: bool,
}

fn refusal(message: &str) -> AppError {
    AppError::new("gitlabMergeRequestReadRefused", message, None)
}

fn invalid_response() -> AppError {
    refusal("GitLab returned incomplete or inconsistent merge request metadata.")
}

fn is_numeric_id(value: &str) -> bool {
    value
        .parse::<u64>()
        .is_ok_and(|id| id > 0 && id.to_string() == value)
}

fn check(cancellation: &CancellationToken) -> Result<(), AppError> {
    if cancellation.is_cancelled() {
        Err(operation_cancelled())
    } else {
        Ok(())
    }
}

fn read(
    transport: &mut (impl GitLabReadTransport + ?Sized),
    instance: &GitLabInstance,
    endpoint: &str,
    cancellation: &CancellationToken,
) -> Result<Value, AppError> {
    check(cancellation)?;
    let value = transport.get(instance, endpoint, cancellation)?;
    check(cancellation)?;
    Ok(value)
}

fn account(
    transport: &mut (impl GitLabReadTransport + ?Sized),
    instance: &GitLabInstance,
    expected: &GitLabAccount,
    cancellation: &CancellationToken,
) -> Result<GitLabAccount, AppError> {
    let actual = load_gitlab_account_with(transport, instance, cancellation)?;
    if actual.origin != expected.origin || actual.id != expected.id {
        return Err(refusal(
            "The GitLab account changed. Connect the selected account again.",
        ));
    }
    Ok(actual)
}

fn project(
    transport: &mut (impl GitLabReadTransport + ?Sized),
    instance: &GitLabInstance,
    expected: &GitLabAccount,
    selected: &GitLabMergeRequestProject,
    cancellation: &CancellationToken,
) -> Result<GitLabProject, AppError> {
    gitlab_projects::validate_query(
        instance,
        &GitLabProjectQuery {
            expected_account: Some(expected.clone()),
            ..GitLabProjectQuery::default()
        },
    )?;
    if !is_numeric_id(&selected.id)
        || selected.full_path.len() > 4096
        || !selected.full_path.contains('/')
        || selected.full_path.trim() != selected.full_path
        || selected.full_path.chars().any(char::is_control)
        || selected
            .full_path
            .split('/')
            .any(|p| p.is_empty() || matches!(p, "." | "..") || p.contains('\\'))
    {
        return Err(refusal("Select a valid GitLab project."));
    }
    account(transport, instance, expected, cancellation)?;
    let raw = read(
        transport,
        instance,
        &format!("projects/{}", selected.id),
        cancellation,
    )?;
    let project = gitlab_projects::project(instance, &raw)?;
    if project.id != selected.id || project.full_path != selected.full_path {
        return Err(refusal(
            "The selected GitLab project changed. Reload the project catalogue.",
        ));
    }
    Ok(project)
}

fn summary(project_id: &str, data: &Value) -> Result<GitLabMergeRequestSummary, AppError> {
    let identifier = |key| hosted_repositories::id(&data[key]).map_err(|_| invalid_response());
    if identifier("project_id")? != project_id || identifier("target_project_id")? != project_id {
        return Err(invalid_response());
    }
    let text = |key, limit| {
        data[key]
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= limit && !s.chars().any(char::is_control))
            .map(str::to_owned)
            .ok_or_else(invalid_response)
    };
    let iid = identifier("iid")?;
    if !is_numeric_id(&iid) {
        return Err(invalid_response());
    }
    let draft = match data.get("draft").or_else(|| data.get("work_in_progress")) {
        None | Some(Value::Null) => None,
        Some(Value::Bool(value)) => Some(*value),
        Some(_) => return Err(invalid_response()),
    };
    Ok(GitLabMergeRequestSummary {
        iid,
        title: text("title", 4096)?,
        state: text("state", 32)?,
        draft,
        source_branch: text("source_branch", 4096)?,
        target_branch: text("target_branch", 4096)?,
    })
}

pub fn load_gitlab_merge_request_page_with(
    transport: &mut (impl GitLabReadTransport + ?Sized),
    instance: &GitLabInstance,
    expected: &GitLabAccount,
    selected: &GitLabMergeRequestProject,
    page: u32,
    cancellation: &CancellationToken,
) -> Result<GitLabMergeRequestPage, AppError> {
    if !(1..=MAX_PAGE).contains(&page) {
        return Err(refusal("Choose a merge request page from 1 through 1000."));
    }
    let project = project(transport, instance, expected, selected, cancellation)?;
    let records = read(
        transport,
        instance,
        &format!(
            "projects/{}/merge_requests?per_page={PAGE_SIZE}&page={page}&scope=all&order_by=created_at&sort=desc",
            project.id
        ),
        cancellation,
    )?;
    let records = records
        .as_array()
        .filter(|rows| rows.len() <= PAGE_SIZE)
        .ok_or_else(invalid_response)?;
    let mut ids = HashSet::new();
    let mut entries = Vec::with_capacity(records.len());
    for row in records {
        let entry = summary(&project.id, row)?;
        if !ids.insert(entry.iid.clone()) {
            return Err(invalid_response());
        }
        entries.push(entry);
    }
    let account = account(transport, instance, expected, cancellation)?;
    Ok(GitLabMergeRequestPage {
        account,
        project,
        page,
        next_page: (entries.len() == PAGE_SIZE && page < MAX_PAGE).then_some(page + 1),
        page_limit_reached: entries.len() == PAGE_SIZE && page == MAX_PAGE,
        entries,
    })
}

pub fn load_gitlab_merge_request_details_with(
    transport: &mut (impl GitLabReadTransport + ?Sized),
    instance: &GitLabInstance,
    expected: &GitLabAccount,
    selected: &GitLabMergeRequestProject,
    iid: &str,
    cancellation: &CancellationToken,
) -> Result<GitLabMergeRequestDetails, AppError> {
    if !is_numeric_id(iid) {
        return Err(refusal("Select a valid merge request."));
    }
    let project = project(transport, instance, expected, selected, cancellation)?;
    let data = read(
        transport,
        instance,
        &format!("projects/{}/merge_requests/{iid}", project.id),
        cancellation,
    )?;
    let entry = summary(&project.id, &data)?;
    if entry.iid != iid {
        return Err(invalid_response());
    }
    let (description, description_truncated) = match data.get("description") {
        None | Some(Value::Null) => (None, false),
        Some(Value::String(value)) if !value.contains('\0') => {
            let end = value.floor_char_boundary(value.len().min(MAX_DESCRIPTION));
            (Some(value[..end].to_owned()), end < value.len())
        }
        Some(_) => return Err(invalid_response()),
    };
    let account = account(transport, instance, expected, cancellation)?;
    Ok(GitLabMergeRequestDetails {
        global_id: hosted_repositories::id(&data["id"]).ok(),
        account,
        project,
        entry,
        description,
        description_truncated,
    })
}

#[cfg(test)]
#[path = "gitlab_merge_requests_tests.rs"]
mod tests;
