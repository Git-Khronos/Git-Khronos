//! Exact filters over one bounded, destination-scoped GitHub pull-request page.
use super::hosting::{HostingPage, HostingState, RecordSection, parse_page, repository_for_remote};
use super::hosting_writes::{CliTransport, Transport};
use super::*;
use serde_json::Value;

const PAGE_SIZE: usize = 25;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedPullMatch {
    pub value: String,
    pub exclude: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedPullFilters {
    pub text: String,
    pub author: Option<HostedPullMatch>,
    pub head: Option<HostedPullMatch>,
    pub base: Option<HostedPullMatch>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedPullFilterScope {
    pub account_id: String,
    pub repository: String,
    pub repository_id: String,
    pub state: HostingState,
    pub filters: HostedPullFilters,
}

#[derive(Debug, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedPullFilterQuery {
    pub page: u32,
    pub state: HostingState,
    pub filters: HostedPullFilters,
    pub scope: Option<HostedPullFilterScope>,
}

#[derive(Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedFilteredPullPage {
    pub scope: HostedPullFilterScope,
    pub account: String,
    pub page: HostingPage,
}

fn invalid() -> AppError {
    AppError::new(
        "hostingRequest",
        "Choose valid filters and load their first page.",
        None,
    )
}

fn stale() -> AppError {
    AppError::new(
        "hostingStale",
        "This filtered list belongs to a different GitHub account, repository, state or filter.",
        Some("Load page one again to start a new list."),
    )
}

fn response_error() -> AppError {
    AppError::new(
        "hostingResponse",
        "GitHub returned an unverifiable pull-request page.",
        None,
    )
}

fn usable(value: &str, max_bytes: usize) -> bool {
    !value.is_empty() && value.len() <= max_bytes && !value.chars().any(char::is_control)
}

fn valid_author(value: &str) -> bool {
    if !usable(value, 96) {
        return false;
    }
    let login = value.strip_suffix("[bot]").unwrap_or(value);
    !login.is_empty()
        && login
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

fn validate(query: &HostedPullFilterQuery) -> Result<(), AppError> {
    let filters = &query.filters;
    if query.page == 0
        || query.page > 1 && query.scope.is_none()
        || !filters.text.is_empty() && !usable(&filters.text, 256)
        || filters
            .author
            .as_ref()
            .is_some_and(|rule| !valid_author(&rule.value))
        || [filters.head.as_ref(), filters.base.as_ref()]
            .into_iter()
            .flatten()
            .any(|rule| !usable(&rule.value, 1024) || rule.value.chars().any(char::is_whitespace))
        || filters.text.is_empty()
            && filters.author.is_none()
            && filters.head.is_none()
            && filters.base.is_none()
    {
        return Err(invalid());
    }
    if query
        .scope
        .as_ref()
        .is_some_and(|scope| scope.state != query.state || scope.filters != query.filters)
    {
        return Err(stale());
    }
    Ok(())
}

fn id(value: &Value) -> Result<String, AppError> {
    value
        .as_u64()
        .filter(|id| *id != 0)
        .map(|id| id.to_string())
        .ok_or_else(response_error)
}

fn matches_rule(rule: Option<&HostedPullMatch>, field: &Value, fold: bool) -> bool {
    rule.is_none_or(|rule| {
        let equal = field.as_str().is_some_and(|value| {
            if fold {
                value.eq_ignore_ascii_case(&rule.value)
            } else {
                value == rule.value
            }
        });
        equal != rule.exclude
    })
}

fn load_with(
    repository: &str,
    query: HostedPullFilterQuery,
    transport: &mut impl Transport,
) -> Result<HostedFilteredPullPage, AppError> {
    validate(&query)?;
    if query
        .scope
        .as_ref()
        .is_some_and(|scope| scope.repository != repository)
    {
        return Err(stale());
    }
    let viewer = transport.get("user")?;
    let account_id = id(&viewer["id"])?;
    if query
        .scope
        .as_ref()
        .is_some_and(|scope| scope.account_id != account_id)
    {
        return Err(stale());
    }
    let account = viewer["login"]
        .as_str()
        .filter(|value| valid_author(value))
        .ok_or_else(response_error)?;
    let target = transport.get(&format!("repos/{repository}"))?;
    if !target["full_name"]
        .as_str()
        .is_some_and(|name| name.eq_ignore_ascii_case(repository))
    {
        return Err(stale());
    }
    let repository_id = id(&target["id"])?;
    let scope = HostedPullFilterScope {
        account_id,
        repository: repository.to_owned(),
        repository_id,
        state: query.state,
        filters: query.filters,
    };
    if query
        .scope
        .as_ref()
        .is_some_and(|previous| previous != &scope)
    {
        return Err(stale());
    }
    let state = match query.state {
        HostingState::Open => "open",
        HostingState::Closed => "closed",
        HostingState::All => "all",
    };
    let endpoint = format!(
        "repos/{repository}/pulls?state={state}&sort=created&direction=desc&per_page={PAGE_SIZE}&page={}",
        query.page,
    );
    let Value::Array(rows) = transport.get(&endpoint)? else {
        return Err(response_error());
    };
    if rows.len() > PAGE_SIZE {
        return Err(response_error());
    }
    let more = rows.len() == PAGE_SIZE && query.page < u32::MAX;
    let search = scope.filters.text.to_lowercase();
    let mut matched = Vec::new();
    for row in rows {
        let base_repo = &row["base"]["repo"];
        if id(&base_repo["id"])? != scope.repository_id
            || !base_repo["full_name"]
                .as_str()
                .is_some_and(|name| name.eq_ignore_ascii_case(repository))
            || !matches!(row["state"].as_str(), Some("open" | "closed"))
        {
            return Err(response_error());
        }
        let filters = &scope.filters;
        if (state == "all" || row["state"] == state)
            && matches_rule(filters.author.as_ref(), &row["user"]["login"], true)
            && matches_rule(filters.head.as_ref(), &row["head"]["ref"], false)
            && matches_rule(filters.base.as_ref(), &row["base"]["ref"], false)
            && (search.is_empty()
                || ["title", "body"].into_iter().any(|key| {
                    row[key]
                        .as_str()
                        .is_some_and(|text| text.to_lowercase().contains(&search))
                }))
        {
            matched.push(row);
        }
    }

    let mut page = parse_page(
        repository,
        RecordSection::PullRequests,
        Value::Array(matched),
    )?;
    page.page = query.page;
    page.may_have_more = more;
    page.next_page = if more {
        query.page.checked_add(1)
    } else {
        None
    };
    Ok(HostedFilteredPullPage {
        scope,
        account: account.to_owned(),
        page,
    })
}

pub fn load_hosted_filtered_pull_page(
    path: &Path,
    remote: &str,
    query: HostedPullFilterQuery,
    cancellation: &CancellationToken,
) -> Result<HostedFilteredPullPage, AppError> {
    validate(&query)?;
    let repository = repository_for_remote(path, remote)?;
    let result = load_with(&repository, query, &mut CliTransport::new(cancellation)?)?;
    if repository_for_remote(path, remote)? != repository {
        return Err(stale());
    }
    Ok(result)
}

#[cfg(test)]
#[path = "hosted_pull_filters_tests.rs"]
mod tests;
