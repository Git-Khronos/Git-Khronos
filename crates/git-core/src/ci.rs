//! Provider-neutral read-only CI/CD access.
//!
//! Each provider validates its own requests and URLs; callers only name a
//! provider id and pass neutral queries.

use super::*;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum CiProviderId {
    GithubActions,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CiProviderInfo {
    pub id: CiProviderId,
    pub label: String,
    pub available: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum CiRunStatus {
    Queued,
    Running,
    Success,
    Failure,
    Cancelled,
    Unknown,
}

#[derive(Debug, Clone, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct CiRunsQuery {
    pub page: u32,
    pub branch: Option<String>,
}

impl Default for CiRunsQuery {
    fn default() -> Self {
        Self {
            page: 1,
            branch: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CiRun {
    pub id: String,
    pub name: String,
    pub status: CiRunStatus,
    /// Provider wording for the state, for display only.
    pub status_text: String,
    pub branch: String,
    pub commit_oid: String,
    pub author: String,
    pub url: String,
    pub attempt: Option<u32>,
    pub has_details: bool,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CiRunsPage {
    pub provider: CiProviderId,
    pub repository: String,
    pub runs: Vec<CiRun>,
    pub may_have_more: bool,
    pub page: u32,
    pub next_page: Option<u32>,
}

/// Maps GitHub's `status · conclusion` wording to the neutral status.
fn github_status(state: &str) -> CiRunStatus {
    let mut parts = state.split(" · ");
    let status = parts.next().unwrap_or("");
    match (status, parts.next()) {
        ("queued" | "waiting" | "pending" | "requested", _) => CiRunStatus::Queued,
        ("in_progress", _) => CiRunStatus::Running,
        ("completed", Some("success")) => CiRunStatus::Success,
        ("completed", Some("failure" | "timed_out" | "startup_failure" | "action_required")) => {
            CiRunStatus::Failure
        }
        ("completed", Some("cancelled" | "skipped" | "neutral" | "stale")) => {
            CiRunStatus::Cancelled
        }
        _ => CiRunStatus::Unknown,
    }
}

trait CiProvider: Sync {
    fn info(&self, path: &Path, remote: &str) -> CiProviderInfo;
    fn runs(
        &self,
        path: &Path,
        remote: &str,
        query: &CiRunsQuery,
        cancellation: &CancellationToken,
    ) -> Result<CiRunsPage, AppError>;
    fn details(
        &self,
        path: &Path,
        remote: &str,
        selection: &CiRunSelection,
        page: u32,
        cancellation: &CancellationToken,
    ) -> Result<CiRunDetails, AppError>;
}

struct GithubActions;

impl CiProviderId {
    fn adapter(self) -> &'static dyn CiProvider {
        match self {
            Self::GithubActions => &GithubActions,
        }
    }
}

pub fn list_ci_providers(path: &Path, remote: &str) -> Result<Vec<CiProviderInfo>, AppError> {
    Ok(vec![
        CiProviderId::GithubActions.adapter().info(path, remote),
    ])
}

pub fn load_ci_runs(
    path: &Path,
    remote: &str,
    provider: CiProviderId,
    query: &CiRunsQuery,
    cancellation: &CancellationToken,
) -> Result<CiRunsPage, AppError> {
    provider.adapter().runs(path, remote, query, cancellation)
}

impl CiProvider for GithubActions {
    fn info(&self, path: &Path, remote: &str) -> CiProviderInfo {
        CiProviderInfo {
            id: CiProviderId::GithubActions,
            label: "GitHub Actions".into(),
            available: hosting::repository_for_remote(path, remote).is_ok(),
        }
    }

    fn runs(
        &self,
        path: &Path,
        remote: &str,
        query: &CiRunsQuery,
        cancellation: &CancellationToken,
    ) -> Result<CiRunsPage, AppError> {
        let page = hosting::load_hosting_records(
            path,
            remote,
            hosting::RecordSection::Workflows,
            &HostingQuery {
                page: query.page,
                state: HostingState::All,
                branch: query.branch.clone(),
            },
            cancellation,
        )?;
        Ok(CiRunsPage {
            provider: CiProviderId::GithubActions,
            repository: page.repository,
            runs: page
                .entries
                .into_iter()
                .map(|entry| CiRun {
                    status: github_status(&entry.state),
                    status_text: entry.state,
                    id: entry.number,
                    name: entry.title,
                    branch: entry.branch,
                    commit_oid: entry.commit_oid,
                    author: entry.author,
                    url: entry.url,
                    has_details: entry.run_attempt.is_some(),
                    attempt: entry.run_attempt,
                })
                .collect(),
            may_have_more: page.may_have_more,
            page: page.page,
            next_page: page.next_page,
        })
    }
    fn details(
        &self,
        path: &Path,
        remote: &str,
        selection: &CiRunSelection,
        page: u32,
        cancellation: &CancellationToken,
    ) -> Result<CiRunDetails, AppError> {
        load_hosted_workflow_jobs(path, remote, selection, page, cancellation)
    }
}

pub fn load_ci_run_details(
    path: &Path,
    remote: &str,
    provider: CiProviderId,
    selection: &CiRunSelection,
    page: u32,
    cancellation: &CancellationToken,
) -> Result<CiRunDetails, AppError> {
    provider
        .adapter()
        .details(path, remote, selection, page, cancellation)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn github_states_map_to_neutral_statuses() {
        assert_eq!(github_status("queued"), CiRunStatus::Queued);
        assert_eq!(github_status("in_progress"), CiRunStatus::Running);
        assert_eq!(github_status("completed · success"), CiRunStatus::Success);
        assert_eq!(github_status("completed · timed_out"), CiRunStatus::Failure);
        assert_eq!(
            github_status("completed · cancelled"),
            CiRunStatus::Cancelled
        );
        assert_eq!(github_status("completed"), CiRunStatus::Unknown);
        assert_eq!(github_status("something new"), CiRunStatus::Unknown);
    }

    #[test]
    fn provider_ids_reject_unknown_values() {
        assert!(serde_json::from_str::<CiProviderId>("\"jenkins\"").is_err());
        assert_eq!(
            serde_json::from_str::<CiProviderId>("\"githubActions\"").unwrap(),
            CiProviderId::GithubActions
        );
    }
}
