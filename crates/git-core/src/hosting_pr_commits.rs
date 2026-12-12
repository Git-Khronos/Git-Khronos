//! GitHub's PR commit connection, anchored to the inspected comparison.
use super::*;
use serde_json::{Value, json};

const PAGE_SIZE: usize = 25;
const COMMITS_QUERY: &str = r#"
query KhronosPullCommits($owner: String!, $name: String!, $number: Int!, $first: Int!, $after: String) {
  viewer { id login }
  repository(owner: $owner, name: $name) {
    id nameWithOwner
    pullRequest(number: $number) {
      id number baseRefOid headRefOid
      commits(first: $first, after: $after) {
        totalCount pageInfo { endCursor hasNextPage }
        nodes { commit { oid messageHeadline committedDate author { name } } }
      }
    }
  }
}"#;

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedCommitRevision {
    pub repository: String,
    pub repository_node_id: String,
    pub pull_node_id: String,
    pub number: u32,
    pub base_oid: String,
    pub head_oid: String,
}

#[derive(Clone, Debug, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedPullCommitQuery {
    pub revision: HostedCommitRevision,
    pub cursor: Option<String>,
    pub expected_account_id: Option<String>,
    pub expected_total: Option<u32>,
}

#[derive(Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedPullCommitPage {
    pub revision: HostedCommitRevision,
    pub account: String,
    pub account_id: String,
    pub commits: Vec<HostedPullCommit>,
    pub total: u32,
    pub next_cursor: Option<String>,
}

#[derive(Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedPullCommit {
    pub oid: String,
    pub headline: String,
    pub author: Option<String>,
    pub committed_at: String,
    pub url: String,
}

fn stale() -> AppError {
    AppError::new(
        "staleHostedPullRevision",
        "This pull-request revision, repository or GitHub account changed. Reload the pull request before viewing commits.",
        None,
    )
}

fn invalid_response() -> AppError {
    AppError::new(
        "hostingResponse",
        "GitHub did not return a complete commit page.",
        None,
    )
}

fn opaque(value: &Value) -> Option<&str> {
    value
        .as_str()
        .filter(|value| hosting_threads::valid_node_id(value))
}

fn full_oid(value: &Value) -> Option<&str> {
    value
        .as_str()
        .filter(|oid| validate_commit_oid(oid).is_ok())
}

pub(super) fn capture_revision(
    repository: &str,
    number: u32,
    pull: &Value,
) -> Option<HostedCommitRevision> {
    let base = &pull["base"];
    let repo = &base["repo"];
    if pull["number"].as_u64() != Some(u64::from(number))
        || !repo["full_name"]
            .as_str()
            .is_some_and(|name| name.eq_ignore_ascii_case(repository))
    {
        return None;
    }
    Some(HostedCommitRevision {
        repository: repository.into(),
        repository_node_id: opaque(&repo["node_id"])?.into(),
        pull_node_id: opaque(&pull["node_id"])?.into(),
        number,
        base_oid: full_oid(&base["sha"])?.into(),
        head_oid: full_oid(&pull["head"]["sha"])?.into(),
    })
}

fn payload(repository: &str, query: &HostedPullCommitQuery) -> Result<Value, AppError> {
    let scope = &query.revision;
    let (owner, name) = repository.split_once('/').ok_or_else(stale)?;
    let valid_cursor = |value: &str| {
        !value.is_empty() && value.len() <= 512 && value.bytes().all(|byte| byte.is_ascii_graphic())
    };
    if !scope.repository.eq_ignore_ascii_case(repository)
        || scope.number == 0
        || scope.number > i32::MAX as u32
        || !hosting_threads::valid_node_id(&scope.repository_node_id)
        || !hosting_threads::valid_node_id(&scope.pull_node_id)
        || query
            .expected_account_id
            .as_deref()
            .is_some_and(|id| !hosting_threads::valid_node_id(id))
        || query.cursor.as_deref().is_some_and(|cursor| {
            !valid_cursor(cursor)
                || query.expected_account_id.is_none()
                || query.expected_total.is_none()
        })
    {
        return Err(stale());
    }
    validate_commit_oid(&scope.base_oid)?;
    validate_commit_oid(&scope.head_oid)?;
    Ok(json!({"query": COMMITS_QUERY, "variables": {
        "owner": owner, "name": name, "number": scope.number, "first": PAGE_SIZE, "after": query.cursor
    }}))
}

fn bounded_text(value: &Value, bytes: usize) -> Option<String> {
    let value = value.as_str()?;
    let end = value.floor_char_boundary(value.len().min(bytes));
    Some(value[..end].chars().filter(|ch| !ch.is_control()).collect())
}

fn parse_page(
    query: &HostedPullCommitQuery,
    value: &Value,
) -> Result<HostedPullCommitPage, AppError> {
    let data = hosting_threads::graphql_data(value).map_err(|_| invalid_response())?;
    let scope = &query.revision;
    let account_id = opaque(&data["viewer"]["id"]).ok_or_else(invalid_response)?;
    let account = bounded_text(&data["viewer"]["login"], 100)
        .filter(|login| !login.is_empty())
        .ok_or_else(invalid_response)?;
    let repo = &data["repository"];
    let pull = &repo["pullRequest"];
    if opaque(&repo["id"]) != Some(&scope.repository_node_id)
        || !repo["nameWithOwner"]
            .as_str()
            .is_some_and(|name| name.eq_ignore_ascii_case(&scope.repository))
        || opaque(&pull["id"]) != Some(&scope.pull_node_id)
        || pull["number"].as_u64() != Some(u64::from(scope.number))
        || query
            .expected_account_id
            .as_deref()
            .is_some_and(|expected| expected != account_id)
    {
        return Err(stale());
    }

    for (field, expected, message) in [
        (
            "headRefOid",
            &scope.head_oid,
            "The pull request head changed. Reload the pull request to view its new commits.",
        ),
        (
            "baseRefOid",
            &scope.base_oid,
            "The pull request base changed. Reload the pull request before viewing commits.",
        ),
    ] {
        if full_oid(&pull[field]) != Some(expected) {
            return Err(AppError::new("staleHostedPullRevision", message, None));
        }
    }
    let connection = &pull["commits"];
    let total = connection["totalCount"]
        .as_u64()
        .and_then(|value| u32::try_from(value).ok())
        .ok_or_else(invalid_response)?;
    if query
        .expected_total
        .is_some_and(|expected| expected != total)
    {
        return Err(stale());
    }
    let rows = connection["nodes"]
        .as_array()
        .filter(|rows| rows.len() <= PAGE_SIZE && rows.len() <= total as usize)
        .ok_or_else(invalid_response)?;
    let continuation = connection["pageInfo"]["hasNextPage"]
        .as_bool()
        .ok_or_else(invalid_response)?;
    if (continuation && (rows.is_empty() || total as usize <= rows.len()))
        || (query.cursor.is_none() && !continuation && total as usize != rows.len())
        || (query.cursor.is_some() && rows.is_empty())
    {
        return Err(invalid_response());
    }
    let next_cursor = if continuation {
        let cursor = connection["pageInfo"]["endCursor"]
            .as_str()
            .filter(|cursor| {
                !cursor.is_empty()
                    && cursor.len() <= 512
                    && cursor.bytes().all(|byte| byte.is_ascii_graphic())
                    && Some(*cursor) != query.cursor.as_deref()
            })
            .ok_or_else(invalid_response)?;
        Some(cursor.into())
    } else {
        None
    };
    let mut distinct = HashSet::new();
    let commits = rows
        .iter()
        .map(|row| {
            let commit = &row["commit"];
            let oid = full_oid(&commit["oid"])
                .ok_or_else(invalid_response)?
                .to_ascii_lowercase();
            if !distinct.insert(oid.clone()) {
                return Err(invalid_response());
            }
            let headline =
                bounded_text(&commit["messageHeadline"], 512).ok_or_else(invalid_response)?;
            let committed_at =
                bounded_text(&commit["committedDate"], 64).ok_or_else(invalid_response)?;
            Ok(HostedPullCommit {
                url: format!("https://github.com/{}/commit/{oid}", scope.repository),
                oid,
                headline,
                committed_at,
                author: bounded_text(&commit["author"]["name"], 128),
            })
        })
        .collect::<Result<_, AppError>>()?;
    Ok(HostedPullCommitPage {
        revision: scope.clone(),
        account,
        account_id: account_id.into(),
        commits,
        total,
        next_cursor,
    })
}

pub fn load_hosted_pull_commits(
    path: &Path,
    remote: &str,
    query: &HostedPullCommitQuery,
    cancellation: &CancellationToken,
) -> Result<HostedPullCommitPage, AppError> {
    let repository = hosting::repository_for_remote(path, remote)?;
    let request = payload(&repository, query)?;
    let result = git_cancellation::inspect_within(Duration::from_secs(25), || {
        hosting_writes::CliTransport::new(cancellation)?.read_graphql(&request)
    })?;
    if hosting::repository_for_remote(path, remote)? != repository {
        return Err(stale());
    }
    parse_page(query, &result)
}

#[cfg(test)]
mod tests {
    use super::*;
    const BASE: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const HEAD: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const OID: &str = "cccccccccccccccccccccccccccccccccccccccc";

    fn query() -> HostedPullCommitQuery {
        HostedPullCommitQuery {
            revision: HostedCommitRevision {
                repository: "team/project".into(),
                repository_node_id: "R_owned".into(),
                pull_node_id: "PR_owned".into(),
                number: 9,
                base_oid: BASE.into(),
                head_oid: HEAD.into(),
            },
            cursor: None,
            expected_account_id: None,
            expected_total: None,
        }
    }

    fn result() -> Value {
        json!({"data":{"viewer":{"id":"U_owned","login":"account"},
            "repository":{"id":"R_owned","nameWithOwner":"Team/Project","pullRequest":{
                "id":"PR_owned","number":9,"baseRefOid":BASE,"headRefOid":HEAD,
                "commits":{"totalCount":2,"pageInfo":{"hasNextPage":true,"endCursor":"owned-next"},
                    "nodes":[{"commit":{"oid":OID,"messageHeadline":"Owned change","committedDate":"2026-01-02T03:04:05Z",
                        "author":{"name":"Fixture"},"url":"https://untrusted.invalid/elsewhere"}}]}}}}})
    }

    #[test]
    fn exact_pr_commit_page_uses_provider_cursor_and_oid_links() {
        let q = query();
        let value = result();
        let page = parse_page(&q, &value).unwrap();
        assert_eq!(page.total, 2);
        assert_eq!(page.next_cursor.as_deref(), Some("owned-next"));
        assert_eq!(
            page.commits[0].url,
            format!("https://github.com/team/project/commit/{OID}")
        );
        let mut next = query();
        next.expected_account_id = Some(page.account_id);
        next.expected_total = Some(page.total);
        next.cursor = page.next_cursor;
        let mut value = value;
        let commits = &mut value["data"]["repository"]["pullRequest"]["commits"];
        commits["pageInfo"]["hasNextPage"] = json!(false);
        commits["nodes"][0]["commit"]["oid"] = json!(HEAD);
        assert_eq!(
            payload("team/project", &next).unwrap()["variables"]["after"],
            "owned-next"
        );
        assert_eq!(parse_page(&next, &value).unwrap().commits[0].oid, HEAD);
    }

    #[test]
    fn never_returns_page_for_moved_base_head_or_repository_identity() {
        let q = query();
        for pointer in [
            "/data/repository/id",
            "/data/repository/pullRequest/id",
            "/data/repository/pullRequest/baseRefOid",
            "/data/repository/pullRequest/headRefOid",
        ] {
            let mut value = result();
            *value.pointer_mut(pointer).unwrap() = json!("d".repeat(40));
            assert_eq!(
                parse_page(&q, &value).unwrap_err().kind,
                "staleHostedPullRevision",
                "{pointer}"
            );
        }
        let mut wrong_account = query();
        wrong_account.expected_account_id = Some("U_other".into());
        assert_eq!(
            parse_page(&wrong_account, &result()).unwrap_err().kind,
            "staleHostedPullRevision"
        );
    }

    #[test]
    fn rejects_partial_results_duplicate_oids_and_continuation_without_owners() {
        let q = query();
        let mut partial = result();
        partial["errors"] = json!([{"message":"Owned failure"}]);
        assert!(parse_page(&q, &partial).is_err());
        let mut duplicate = result();
        duplicate["data"]["repository"]["pullRequest"]["commits"]["totalCount"] = json!(3);
        let nodes = duplicate["data"]["repository"]["pullRequest"]["commits"]["nodes"]
            .as_array_mut()
            .unwrap();
        nodes.push(nodes[0].clone());
        assert!(parse_page(&q, &duplicate).is_err());
        let mut without_owner = query();
        without_owner.cursor = Some("owned-next".into());
        assert!(payload("team/project", &without_owner).is_err());
    }

    #[test]
    fn captures_revision_only_when_rest_identifies_the_selected_pull_and_repository() {
        let value = json!({"number":9,"node_id":"PR_owned","head":{"sha":HEAD},"base":{"sha":BASE,
            "repo":{"node_id":"R_owned","full_name":"Team/Project"}}});
        assert_eq!(
            capture_revision("team/project", 9, &value).unwrap(),
            query().revision
        );
        assert!(capture_revision("team/other", 9, &value).is_none());
        assert!(capture_revision("team/project", 10, &value).is_none());
    }
}
