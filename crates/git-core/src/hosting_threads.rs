use super::*;
use serde_json::{Value, json};

const PAGE_SIZE: usize = 20;
const THREADS_QUERY: &str = r#"
query KhronosReviewThreads($owner: String!, $name: String!, $number: Int!, $first: Int!, $after: String) {
  viewer { id login }
  repository(owner: $owner, name: $name) {
    nameWithOwner
    pullRequest(number: $number) {
      number headRefOid
      reviewThreads(first: $first, after: $after) {
        pageInfo { endCursor hasNextPage }
        nodes {
          id path line isResolved isOutdated viewerCanResolve viewerCanUnresolve
          comments(first: 1) { nodes { fullDatabaseId author { login } } }
        }
      }
    }
  }
}"#;
pub(crate) const THREAD_TARGET_QUERY: &str = r#"
query KhronosReviewThread($id: ID!) {
  viewer { id }
  node(id: $id) {
    ... on PullRequestReviewThread {
      id path line isResolved isOutdated viewerCanResolve viewerCanUnresolve
      pullRequest { number headRefOid baseRefOid baseRefName repository { nameWithOwner } }
      comments(first: 1) { nodes { fullDatabaseId author { login } } }
    }
  }
}"#;
const RESOLVE_THREAD: &str = r#"
mutation KhronosResolveThread($id: ID!) {
  resolveReviewThread(input: {threadId: $id}) { thread { id isResolved } }
}"#;
const REOPEN_THREAD: &str = r#"
mutation KhronosReopenThread($id: ID!) {
  unresolveReviewThread(input: {threadId: $id}) { thread { id isResolved } }
}"#;

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedThreadQuery {
    pub pull_number: u32,
    pub head_oid: String,
    pub cursor: Option<String>,
    pub expected_account_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedThreadPage {
    pub account: String,
    pub account_id: String,
    pub threads: Vec<HostedThreadSummary>,
    pub next_cursor: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedThreadSummary {
    pub id: String,
    pub path: String,
    pub line: Option<u32>,
    pub resolved: bool,
    pub outdated: bool,
    pub can_change_state: bool,
    pub author: Option<String>,
    pub url: Option<String>,
}

pub(crate) fn valid_node_id(value: &str) -> bool {
    opaque(value, 256)
}

fn opaque(value: &str, max_bytes: usize) -> bool {
    !value.is_empty()
        && value.len() <= max_bytes
        && value.bytes().all(|byte| byte.is_ascii_graphic())
}

fn login(value: &Value) -> Option<&str> {
    value.as_str().filter(|name| {
        let account = name.strip_suffix("[bot]").unwrap_or(name);
        !account.is_empty()
            && account.len() <= 100
            && account
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
    })
}

pub(crate) fn graphql_data(value: &Value) -> Result<&Value, AppError> {
    if !(value["errors"].is_null() || value["errors"].as_array().is_some_and(Vec::is_empty)) {
        return Err(response_error());
    }
    value
        .get("data")
        .filter(|data| data.is_object())
        .ok_or_else(response_error)
}

pub(crate) fn change_payload(id: &str, resolve: bool) -> Value {
    json!({"query": if resolve { RESOLVE_THREAD } else { REOPEN_THREAD }, "variables": {"id": id}})
}

pub(crate) fn confirms_change(value: &Value, id: &str, resolve: bool) -> bool {
    graphql_data(value).is_ok_and(|data| {
        let thread = &data[if resolve {
            "resolveReviewThread"
        } else {
            "unresolveReviewThread"
        }]["thread"];
        thread["id"].as_str() == Some(id) && thread["isResolved"].as_bool() == Some(resolve)
    })
}

fn response_error() -> AppError {
    AppError::new(
        "hostingResponse",
        "GitHub did not return a complete conversation page.",
        None,
    )
}

fn stale() -> AppError {
    AppError::new(
        "hostingStale",
        "The pull request, remote or GitHub account changed. Reload the pull request and its conversations.",
        None,
    )
}

fn request_payload(repository: &str, query: &HostedThreadQuery) -> Result<Value, AppError> {
    let (owner, name) = repository.split_once('/').ok_or_else(response_error)?;
    if query.pull_number == 0
        || query.pull_number > i32::MAX as u32
        || query
            .cursor
            .as_deref()
            .is_some_and(|cursor| !opaque(cursor, 512) || query.expected_account_id.is_none())
        || query
            .expected_account_id
            .as_deref()
            .is_some_and(|id| !valid_node_id(id))
    {
        return Err(AppError::new(
            "hostingRequest",
            "Choose a valid pull request and conversation page.",
            None,
        ));
    }
    validate_commit_oid(&query.head_oid)?;
    Ok(json!({"query": THREADS_QUERY, "variables": {
        "owner": owner, "name": name, "number": query.pull_number, "first": PAGE_SIZE, "after": query.cursor,
    }}))
}

fn parse_thread_page(
    repository: &str,
    query: &HostedThreadQuery,
    value: &Value,
) -> Result<HostedThreadPage, AppError> {
    let data = graphql_data(value)?;
    let account = login(&data["viewer"]["login"]).ok_or_else(response_error)?;
    let account_id = data["viewer"]["id"]
        .as_str()
        .filter(|id| valid_node_id(id))
        .ok_or_else(response_error)?;
    let provider_repo = &data["repository"];
    let pull = &provider_repo["pullRequest"];
    if !provider_repo["nameWithOwner"]
        .as_str()
        .is_some_and(|name| name.eq_ignore_ascii_case(repository))
        || pull["number"].as_u64() != Some(u64::from(query.pull_number))
        || pull["headRefOid"].as_str() != Some(&query.head_oid)
        || query
            .expected_account_id
            .as_deref()
            .is_some_and(|id| id != account_id)
    {
        return Err(stale());
    }
    let connection = &pull["reviewThreads"];
    let nodes = connection["nodes"]
        .as_array()
        .filter(|nodes| nodes.len() <= PAGE_SIZE)
        .ok_or_else(response_error)?;
    let next_cursor = match connection["pageInfo"]["hasNextPage"].as_bool() {
        Some(false) => None,
        Some(true) if !nodes.is_empty() => Some(
            connection["pageInfo"]["endCursor"]
                .as_str()
                .filter(|cursor| opaque(cursor, 512) && Some(*cursor) != query.cursor.as_deref())
                .ok_or_else(response_error)?
                .to_owned(),
        ),
        _ => return Err(response_error()),
    };
    let mut ids = std::collections::BTreeSet::new();
    let threads = nodes
        .iter()
        .map(|node| {
            let summary = thread_summary(repository, query.pull_number, node)?;
            if !ids.insert(summary.id.clone()) {
                return Err(response_error());
            }
            Ok(summary)
        })
        .collect::<Result<_, AppError>>()?;
    Ok(HostedThreadPage {
        account: account.into(),
        account_id: account_id.into(),
        threads,
        next_cursor,
    })
}

pub(crate) fn thread_summary(
    repository: &str,
    number: u32,
    node: &Value,
) -> Result<HostedThreadSummary, AppError> {
    let id = node["id"]
        .as_str()
        .filter(|id| valid_node_id(id))
        .ok_or_else(response_error)?;
    let path = node["path"]
        .as_str()
        .filter(|path| hosting::file_comment_path_valid(path))
        .ok_or_else(response_error)?;
    let resolved = node["isResolved"].as_bool().ok_or_else(response_error)?;
    let outdated = node["isOutdated"].as_bool().ok_or_else(response_error)?;
    let can_change_state = node[if resolved {
        "viewerCanUnresolve"
    } else {
        "viewerCanResolve"
    }]
    .as_bool()
    .ok_or_else(response_error)?;
    let line = node["line"]
        .as_u64()
        .and_then(|line| u32::try_from(line).ok())
        .filter(|line| !outdated && *line > 0);
    let first = &node["comments"]["nodes"][0];
    let root_id = &first["fullDatabaseId"];
    let id_number = root_id
        .as_u64()
        .or_else(|| root_id.as_str().and_then(|id| id.parse().ok()))
        .filter(|id| *id != 0);
    Ok(HostedThreadSummary {
        id: id.into(),
        path: path.into(),
        line,
        resolved,
        outdated,
        can_change_state,
        author: login(&first["author"]["login"]).map(str::to_owned),
        url: id_number
            .map(|id| format!("https://github.com/{repository}/pull/{number}#discussion_r{id}")),
    })
}

pub fn load_hosted_threads(
    path: &Path,
    remote: &str,
    query: &HostedThreadQuery,
    cancellation: &CancellationToken,
) -> Result<HostedThreadPage, AppError> {
    let repository = hosting::repository_for_remote(path, remote)?;
    let payload = request_payload(&repository, query)?;
    let result = git_cancellation::inspect_within(Duration::from_secs(25), || {
        hosting_writes::CliTransport::new(cancellation)?.read_graphql(&payload)
    })?;
    if hosting::repository_for_remote(path, remote)? != repository {
        return Err(stale());
    }
    parse_thread_page(&repository, query, &result)
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEAD: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

    fn query() -> HostedThreadQuery {
        HostedThreadQuery {
            pull_number: 12,
            head_oid: HEAD.into(),
            cursor: Some("cursor-1".into()),
            expected_account_id: Some("U_reader".into()),
        }
    }

    fn response() -> Value {
        json!({"data": {
            "viewer": {"id": "U_reader", "login": "fixture-reader"},
            "repository": {"nameWithOwner": "Team/Repo", "pullRequest": {
                "number": 12, "headRefOid": HEAD, "reviewThreads": {
                    "pageInfo": {"hasNextPage": true, "endCursor": "cursor-2"},
                    "nodes": [
                        {"id": "PRRT_open", "path": "notes.md", "line": 7, "isResolved": false, "viewerCanResolve": true,
                         "isOutdated": false, "comments": {"nodes": []}},
                        {"id": "PRRT_closed", "path": "notes.md", "line": 7, "isResolved": true, "viewerCanUnresolve": false,
                         "isOutdated": true, "comments": {"nodes": [
                             {"fullDatabaseId": "9007199254740993", "author": {"login": "reviewer[bot]"}}
                         ]}}
                    ]
                }
            }}
        }})
    }

    #[test]
    fn retains_distinct_threads_on_the_same_path_and_line() {
        let query = query();
        let payload = request_payload("team/repo", &query).unwrap();
        assert_eq!(payload["variables"]["after"], "cursor-1");
        let page = parse_thread_page("team/repo", &query, &response()).unwrap();
        assert_eq!(page.next_cursor.as_deref(), Some("cursor-2"));
        assert_eq!(page.threads.len(), 2);
        assert!(!page.threads[0].resolved);
        assert_eq!(page.threads[0].line, Some(7));
        assert_eq!(page.threads[0].url, None);
        assert!(page.threads[1].resolved && page.threads[1].outdated);
        assert_eq!(page.threads[1].line, None);
        assert_eq!(
            page.threads[1].url.as_deref(),
            Some("https://github.com/team/repo/pull/12#discussion_r9007199254740993")
        );
    }

    #[test]
    fn rejects_partial_graphql_pages_and_invalid_pagination() {
        let query = query();
        let mut partial = response();
        partial["errors"] = json!([{"message": "private provider detail"}]);
        let error = parse_thread_page("team/repo", &query, &partial).unwrap_err();
        assert_eq!(error.kind, "hostingResponse");
        assert!(!error.message.contains("private provider detail"));
        let mut repeated = response();
        repeated["data"]["repository"]["pullRequest"]["reviewThreads"]["pageInfo"]["endCursor"] =
            json!("cursor-1");
        assert!(parse_thread_page("team/repo", &query, &repeated).is_err());
        let mut unbound = query;
        unbound.expected_account_id = None;
        assert!(request_payload("team/repo", &unbound).is_err());
    }

    #[test]
    fn refuses_pages_from_a_different_pull_head_account_or_remote() {
        let mut query = query();
        assert_eq!(
            parse_thread_page("team/other", &query, &response())
                .unwrap_err()
                .kind,
            "hostingStale"
        );
        query.pull_number = 13;
        assert!(parse_thread_page("team/repo", &query, &response()).is_err());
        query.pull_number = 12;
        query.head_oid = "b".repeat(40);
        assert!(parse_thread_page("team/repo", &query, &response()).is_err());
        query.head_oid = HEAD.into();
        query.expected_account_id = Some("different-account".into());
        assert!(parse_thread_page("team/repo", &query, &response()).is_err());
    }
}
