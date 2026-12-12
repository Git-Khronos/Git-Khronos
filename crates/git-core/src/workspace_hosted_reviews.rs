//! Opt-in, bounded review summaries for one selected checkout and account.
use super::*;
use hosting_writes::{CliTransport, Transport};
use serde_json::Value;

const CARD_LIMIT: usize = 5;
const PAGE_SIZE: usize = CARD_LIMIT + 1;
pub(crate) const GITLAB_SUMMARY_QUERY: &str =
    "state=opened&scope=all&order_by=updated_at&sort=desc&per_page=6&page=1";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum WorkspaceReviewProvider {
    GitHub,
    GitLab,
}

#[derive(Clone, Debug, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WorkspaceReviewRemote {
    pub name: String,
    /// Rechecked locally; never used as a transport destination or echoed.
    pub expected_fetch_url: String,
}

#[derive(Clone, Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceReviewCard {
    pub number: String,
    pub title: String,
    pub source_branch: String,
    pub target_branch: String,
    pub draft: Option<bool>,
    pub url: String,
}

#[derive(Clone, Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceReviewSummary {
    pub provider: WorkspaceReviewProvider,
    pub origin: String,
    pub repository: String,
    pub repository_id: String,
    pub account: String,
    pub account_id: String,
    pub entries: Vec<WorkspaceReviewCard>,
    pub more: bool,
}

fn refuse(message: &str) -> AppError {
    AppError::new("workspaceHostedReviewRefused", message, None)
}

fn identity_changed() -> AppError {
    refuse("The selected remote, account or hosted repository changed. Reselect it and load again.")
}

fn incomplete() -> AppError {
    refuse("The provider did not return a complete open-review summary.")
}

fn selected_fetch(path: &Path, selection: &WorkspaceReviewRemote) -> Result<String, AppError> {
    if selection.name.is_empty()
        || selection.name.len() > 255
        || selection.name.starts_with('-')
        || selection.name.chars().any(char::is_control)
        || selection.expected_fetch_url.is_empty()
        || selection.expected_fetch_url.len() > 4096
        || selection.expected_fetch_url.chars().any(char::is_control)
    {
        return Err(identity_changed());
    }
    let endpoint = without_lazy_fetch(|| remote_url(path, &selection.name, false))?;
    if endpoint != selection.expected_fetch_url {
        return Err(identity_changed());
    }
    Ok(endpoint)
}

fn positive_number(value: &Value) -> Result<String, AppError> {
    value
        .as_u64()
        .filter(|n| *n != 0)
        .map(|n| n.to_string())
        .ok_or_else(incomplete)
}

fn text(value: &Value, length: usize) -> Result<String, AppError> {
    value
        .as_str()
        .filter(|text| !text.trim().is_empty() && text.len() <= length)
        .map(|text| text.chars().filter(|ch| !ch.is_control()).collect())
        .filter(|text: &String| !text.is_empty())
        .ok_or_else(incomplete)
}

fn flag(value: &Value) -> Result<Option<bool>, AppError> {
    match value {
        Value::Bool(value) => Ok(Some(*value)),
        Value::Null => Ok(None),
        _ => Err(incomplete()),
    }
}

fn cards(
    value: &Value,
    mut parse: impl FnMut(&Value) -> Result<WorkspaceReviewCard, AppError>,
) -> Result<(Vec<WorkspaceReviewCard>, bool), AppError> {
    let rows = value
        .as_array()
        .filter(|rows| rows.len() <= PAGE_SIZE)
        .ok_or_else(incomplete)?;
    let mut ids = HashSet::new();
    let mut entries = Vec::new();
    for row in rows {
        let card = parse(row)?;
        if !ids.insert(card.number.clone()) {
            return Err(incomplete());
        }
        entries.push(card);
    }
    let more = entries.len() > CARD_LIMIT;
    entries.truncate(CARD_LIMIT);
    Ok((entries, more))
}

pub fn selected_workspace_github_account(
    cancellation: &CancellationToken,
) -> Result<HostedAccount, AppError> {
    git_cancellation::inspect_within(Duration::from_secs(15), || {
        hosted_repositories::account(&mut CliTransport::new(cancellation)?)
    })
}

pub fn workspace_github_reviews(
    path: &Path,
    remote: &WorkspaceReviewRemote,
    expected: &HostedAccount,
    cancellation: &CancellationToken,
) -> Result<WorkspaceReviewSummary, AppError> {
    let endpoint = selected_fetch(path, remote)?;
    let repository = hosting::github_repository(&endpoint)
        .ok_or_else(|| refuse("The selected fetch remote is not hosted on github.com."))?;
    let result = git_cancellation::inspect_within(Duration::from_secs(20), || {
        github_summary(&repository, expected, &mut CliTransport::new(cancellation)?)
    })?;
    selected_fetch(path, remote)?;
    Ok(result)
}

fn github_summary(
    repository: &str,
    expected: &HostedAccount,
    transport: &mut impl Transport,
) -> Result<WorkspaceReviewSummary, AppError> {
    let account = hosted_repositories::account(transport)?;
    if account.id != expected.id || account.host != expected.host {
        return Err(identity_changed());
    }
    let prefix = format!("repos/{repository}");
    let info = transport.get(&prefix)?;
    if !info["full_name"]
        .as_str()
        .is_some_and(|name| name.eq_ignore_ascii_case(repository))
    {
        return Err(identity_changed());
    }
    let id = positive_number(&info["id"])?;
    let page = transport.get(&format!(
        "{prefix}/pulls?state=open&sort=updated&direction=desc&per_page={PAGE_SIZE}&page=1"
    ))?;
    let (entries, more) = cards(&page, |row| {
        if row["state"] != "open"
            || positive_number(&row["base"]["repo"]["id"])? != id
            || !row["base"]["repo"]["full_name"]
                .as_str()
                .is_some_and(|name| name.eq_ignore_ascii_case(repository))
        {
            return Err(incomplete());
        }
        let number = positive_number(&row["number"])?;
        Ok(WorkspaceReviewCard {
            url: format!("https://github.com/{repository}/pull/{number}"),
            number,
            title: text(&row["title"], 1024)?,
            source_branch: text(&row["head"]["ref"], 4096)?,
            target_branch: text(&row["base"]["ref"], 4096)?,
            draft: flag(&row["draft"])?,
        })
    })?;
    let final_info = transport.get(&prefix)?;
    if positive_number(&final_info["id"])? != id
        || !final_info["full_name"]
            .as_str()
            .is_some_and(|name| name.eq_ignore_ascii_case(repository))
    {
        return Err(identity_changed());
    }
    Ok(WorkspaceReviewSummary {
        provider: WorkspaceReviewProvider::GitHub,
        origin: "https://github.com".into(),
        repository: repository.into(),
        repository_id: id,
        account: account.login,
        account_id: account.id,
        entries,
        more,
    })
}

fn gitlab_project_path(endpoint: &str, instance: &GitLabInstance) -> Result<String, AppError> {
    let refusal = || {
        refuse(
            "Select a fetch remote on the connected GitLab instance. Use its HTTPS clone URL for custom ports.",
        )
    };
    if endpoint.contains(['\\', '%', '?', '#'])
        || endpoint.split('/').any(|part| matches!(part, "." | ".."))
    {
        return Err(refusal());
    }
    let input = if let Some(scp) = endpoint.strip_prefix("git@") {
        let (host, project) = scp.split_once(':').ok_or_else(refusal)?;
        if host.is_empty() || host.contains(['/', '@']) || project.starts_with('/') {
            return Err(refusal());
        }
        format!("ssh://git@{host}/{project}")
    } else {
        endpoint.into()
    };
    let url = url::Url::parse(&input).map_err(|_| refusal())?;
    let origin = url::Url::parse(instance.origin()).map_err(|_| refusal())?;
    let allowed = (url.scheme() == "https"
        && url.username().is_empty()
        && url.origin().ascii_serialization() == instance.origin())
        || (url.scheme() == "ssh"
            && url.username() == "git"
            && url.host_str() == origin.host_str()
            && url.port().is_none_or(|port| port == 22)
            && origin.port_or_known_default() == Some(443));
    if !allowed || url.password().is_some() {
        return Err(refusal());
    }
    let path = url
        .path()
        .strip_prefix('/')
        .ok_or_else(refusal)?
        .strip_suffix(".git")
        .unwrap_or(&url.path()[1..]);
    if !path.contains('/')
        || path.len() > 1024
        || path.split('/').any(|part| {
            part.is_empty()
                || matches!(part, "." | "..")
                || !part
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
        })
    {
        return Err(refusal());
    }
    Ok(path.into())
}

pub fn workspace_gitlab_reviews_with(
    path: &Path,
    remote: &WorkspaceReviewRemote,
    instance: &GitLabInstance,
    expected: &GitLabAccount,
    transport: &mut (impl GitLabReadTransport + ?Sized),
    cancellation: &CancellationToken,
) -> Result<WorkspaceReviewSummary, AppError> {
    let endpoint = selected_fetch(path, remote)?;
    let name = gitlab_project_path(&endpoint, instance)?;
    let result = gitlab_summary(&name, instance, expected, transport, cancellation)?;
    selected_fetch(path, remote)?;
    Ok(result)
}

fn gitlab_summary(
    name: &str,
    instance: &GitLabInstance,
    expected: &GitLabAccount,
    transport: &mut (impl GitLabReadTransport + ?Sized),
    cancellation: &CancellationToken,
) -> Result<WorkspaceReviewSummary, AppError> {
    let account = load_gitlab_account_with(transport, instance, cancellation)?;
    if account.origin != expected.origin || account.id != expected.id {
        return Err(identity_changed());
    }
    let lookup = gitlab_project_locator::project_path_endpoint(name)?;
    let project =
        gitlab_projects::project(instance, &transport.get(instance, &lookup, cancellation)?)?;
    if project.full_path != name {
        return Err(identity_changed());
    }
    let page = transport.get(
        instance,
        &format!(
            "projects/{}/merge_requests?{GITLAB_SUMMARY_QUERY}",
            project.id
        ),
        cancellation,
    )?;
    let (entries, more) = cards(&page, |row| {
        if row["state"] != "opened"
            || positive_number(&row["project_id"])? != project.id
            || positive_number(&row["target_project_id"])? != project.id
        {
            return Err(incomplete());
        }
        let number = positive_number(&row["iid"])?;
        Ok(WorkspaceReviewCard {
            url: format!(
                "{}/-/merge_requests/{number}",
                project.url.trim_end_matches('/')
            ),
            number,
            title: text(&row["title"], 1024)?,
            source_branch: text(&row["source_branch"], 4096)?,
            target_branch: text(&row["target_branch"], 4096)?,
            draft: flag(row.get("draft").unwrap_or(&row["work_in_progress"]))?,
        })
    })?;
    let final_project =
        gitlab_projects::project(instance, &transport.get(instance, &lookup, cancellation)?)?;
    if final_project.id != project.id
        || final_project.full_path != project.full_path
        || final_project.url != project.url
    {
        return Err(identity_changed());
    }
    Ok(WorkspaceReviewSummary {
        provider: WorkspaceReviewProvider::GitLab,
        origin: account.origin,
        repository: project.full_path,
        repository_id: project.id,
        account: account.login,
        account_id: account.id,
        entries,
        more,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::collections::VecDeque;

    struct OwnedReads(VecDeque<(String, Value)>);
    impl OwnedReads {
        fn new(reads: Vec<(&str, Value)>) -> Self {
            Self(
                reads
                    .into_iter()
                    .map(|(key, value)| (key.to_owned(), value))
                    .collect(),
            )
        }
        fn exact(&mut self, where_: &str) -> Value {
            let (path, value) = self.0.pop_front().expect("only selected hosted reads");
            assert_eq!(path, where_);
            value
        }
    }
    impl Transport for OwnedReads {
        fn get(&mut self, endpoint: &str) -> Result<Value, AppError> {
            Ok(self.exact(endpoint))
        }
        fn write(&mut self, _: &'static str, _: &str, _: &Value) -> Result<Value, AppError> {
            panic!("workspace overview must never write")
        }
    }
    impl GitLabReadTransport for OwnedReads {
        fn get(
            &mut self,
            instance: &GitLabInstance,
            endpoint: &str,
            _: &CancellationToken,
        ) -> Result<Value, AppError> {
            assert_eq!(instance.origin(), "https://gitlab.example.test");
            Ok(self.exact(endpoint))
        }
    }

    #[test]
    fn workspace_hosted_github_rechecks_selected_actor_and_bounds_same_repository_rows() {
        let expected = HostedAccount {
            host: "github.com".into(),
            id: "501".into(),
            login: "owner".into(),
        };
        let user = json!({"id":501,"login":"owner"});
        let repo = json!({"id":602,"full_name":"Team/Repo"});
        let prefix = "repos/team/repo";
        let reviews =
            "repos/team/repo/pulls?state=open&sort=updated&direction=desc&per_page=6&page=1";
        let item = |n| {
            json!({"number":n,"title":"Owned change","state":"open","draft":true,
            "head":{"ref":"feature"}, "base":{"ref":"main","repo":repo},
            "html_url":"https://unrelated.invalid/never-used"})
        };
        let mut scheduled = OwnedReads::new(vec![
            ("user", user.clone()),
            (prefix, repo.clone()),
            (reviews, json!((1..=6).map(item).collect::<Vec<_>>())),
            (prefix, repo.clone()),
        ]);
        let result = github_summary("team/repo", &expected, &mut scheduled).unwrap();
        assert_eq!(result.entries.len(), 5);
        assert!(result.more && scheduled.0.is_empty());
        assert_eq!(result.entries[0].url, "https://github.com/team/repo/pull/1");

        let mut other = OwnedReads::new(vec![("user", json!({"id":900,"login":"other"}))]);
        assert!(github_summary("team/repo", &expected, &mut other).is_err());
        assert!(other.0.is_empty());
        let mut foreign = item(1);
        foreign["base"]["repo"]["id"] = json!(999);
        let mut scheduled = OwnedReads::new(vec![
            ("user", user),
            (prefix, repo),
            (reviews, json!([foreign])),
        ]);
        assert!(github_summary("team/repo", &expected, &mut scheduled).is_err());
    }

    #[test]
    fn workspace_hosted_gitlab_reads_only_exact_project_and_account() {
        let instance = GitLabInstance::parse("https://gitlab.example.test").unwrap();
        let account = GitLabAccount {
            id: "501".into(),
            origin: instance.origin().into(),
            login: "owner".into(),
        };
        let project = json!({"id":602,"name":"Repo","path_with_namespace":"group/sub/repo",
            "web_url":"https://gitlab.example.test/group/sub/repo","visibility":"private","archived":false});
        let lookup = "projects/group%2Fsub%2Frepo";
        let reviews = "projects/602/merge_requests?state=opened&scope=all&order_by=updated_at&sort=desc&per_page=6&page=1";
        let row = json!({"iid":4,"title":"Owned MR","state":"opened","source_branch":"feat","target_branch":"main",
            "draft":false,"project_id":602, "target_project_id":602,"web_url":"https://unrelated.invalid"});
        let mut scheduled = OwnedReads::new(vec![
            ("user", json!({"id":501,"username":"owner"})),
            (lookup, project.clone()),
            (reviews, json!([row])),
            (lookup, project),
        ]);
        let result = gitlab_summary(
            "group/sub/repo",
            &instance,
            &account,
            &mut scheduled,
            &CancellationToken::default(),
        )
        .unwrap();
        assert!(scheduled.0.is_empty());
        assert_eq!(
            result.entries[0].url,
            "https://gitlab.example.test/group/sub/repo/-/merge_requests/4"
        );
        assert!(!result.more);
    }

    #[test]
    fn workspace_hosted_gitlab_origins_are_not_taken_from_remote_or_userinfo() {
        let instance = GitLabInstance::parse("https://gitlab.example.test").unwrap();
        for endpoint in [
            "https://gitlab.example.test/group/sub/repo.git",
            "git@gitlab.example.test:group/sub/repo.git",
            "ssh://git@gitlab.example.test:22/group/sub/repo.git",
        ] {
            assert_eq!(
                gitlab_project_path(endpoint, &instance).unwrap(),
                "group/sub/repo"
            );
        }
        for endpoint in [
            "https://elsewhere.test/group/repo.git",
            "https://user:fixture@gitlab.example.test/group/repo.git",
            "https://gitlab.example.test:8443/group/repo.git",
            "https://gitlab.example.test/group/../repo.git",
            "ssh://git@elsewhere.test:22/group/repo.git",
            "git@gitlab.example.test:/group/repo.git",
            "https://gitlab.example.test/group/%2E%2E/repo.git",
        ] {
            assert!(
                gitlab_project_path(endpoint, &instance).is_err(),
                "{endpoint}"
            );
        }
    }
}
