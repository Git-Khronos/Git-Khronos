//! Read-only GitHub data from the documented REST API through the user's gh CLI.
//! No credentials are returned to the renderer or written by this module.
#[path = "github_read_response.rs"]
mod github_read_response;
use super::*;
use serde_json::Value;
use std::collections::BTreeSet;

pub(super) const LIMIT: usize = 50;
pub(crate) const MAX_CHANGED_FILE_PAGE: u32 = 3000 / LIMIT as u32;
const OUTPUT_LIMIT: usize = 2 * 1024 * 1024;
const MAX_RUN_ATTEMPT: u64 = 10_000;
const MAX_JOB_PAGE: u32 = 10_000;
const MAX_STEPS_PER_JOB: usize = 100;
const MAX_NAME_CHARS: usize = 200;
#[derive(Debug, Clone, Copy, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum HostingSection {
    PullRequests,
    Issues,
}
#[derive(Debug, Clone, Copy)]
pub(crate) enum RecordSection {
    PullRequests,
    Issues,
    Workflows,
}
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum HostingState {
    #[default]
    Open,
    Closed,
    All,
}
#[derive(Debug, Clone, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct HostingQuery {
    pub page: u32,
    pub state: HostingState,
    /// Workflow runs only: restrict the list to one branch name.
    pub branch: Option<String>,
}
impl Default for HostingQuery {
    fn default() -> Self {
        Self {
            page: 1,
            state: HostingState::Open,
            branch: None,
        }
    }
}
#[derive(Debug, Clone, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct HostedReviewQuery {
    pub files_page: u32,
    pub reviews_page: u32,
    pub checks_page: u32,
    pub statuses_page: u32,
}
impl Default for HostedReviewQuery {
    fn default() -> Self {
        Self {
            files_page: 1,
            reviews_page: 1,
            checks_page: 1,
            statuses_page: 1,
        }
    }
}
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedReviewDecision {
    pub name: String,
    pub state: String,
    pub commit_oid: String,
    pub submitted_at: String,
}
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedReviewHistoryEntry {
    pub name: String,
    pub state: String,
    pub body: String,
    pub commit_oid: String,
}
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedReviewSections {
    pub files: bool,
    pub reviews: bool,
    pub checks: bool,
    pub statuses: bool,
}
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedEntry {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub issue_id: Option<String>,
    pub number: String,
    pub title: String,
    pub state: String,
    pub author: String,
    pub url: String,
    pub branch: String,
    pub commit_oid: String,
    pub body: String,
    /// Workflow rows only: GitHub's positive attempt number, when reported.
    pub run_attempt: Option<u32>,
}
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostingPage {
    pub repository: String,
    pub entries: Vec<HostedEntry>,
    /// This API page was full; additional records may exist.
    pub may_have_more: bool,
    pub page: u32,
    pub next_page: Option<u32>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedReviewFile {
    pub path: String,
    pub state: String,
    pub additions: u32,
    pub deletions: u32,
    pub patch: Option<String>,
    pub comment_blob_oid: Option<String>,
    pub comment_lines: Vec<HostedCommentLine>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedCommentLine {
    pub line: u32,
    pub side: HostedCommentSide,
    pub range_start: u32,
    pub excerpt: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "UPPERCASE")]
pub enum HostedCommentSide {
    Left,
    Right,
}

impl HostedCommentSide {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Left => "LEFT",
            Self::Right => "RIGHT",
        }
    }
}

pub(crate) fn changed_file_endpoint(repository: &str, number: u32, page: u32) -> String {
    format!("repos/{repository}/pulls/{number}/files?per_page={LIMIT}&page={page}")
}

pub(crate) fn file_comment_path_valid(path: &str) -> bool {
    path.len() <= 4096
        && !path.chars().any(char::is_control)
        && path.split('/').all(|part| !matches!(part, "" | "." | ".."))
}

pub(crate) fn comment_blob_oid(file: &Value) -> Option<&str> {
    if !matches!(
        file["status"].as_str(),
        Some("added" | "modified" | "renamed" | "copied" | "changed" | "removed")
    ) || !file["filename"]
        .as_str()
        .is_some_and(file_comment_path_valid)
    {
        return None;
    }
    file["sha"]
        .as_str()
        .filter(|oid| crate::validate_commit_oid(oid).is_ok())
}
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedReviewStatus {
    pub name: String,
    pub state: String,
    pub body: String,
}
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedReview {
    /// Only stable, explicitly unmerged reviews offer a state transition.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state_action: Option<HostedPullStateAction>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cleanup_branch: Option<String>,
    pub head_oid: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub commit_revision: Option<HostedCommitRevision>,
    pub base_branch: String,
    pub head_branch: String,
    pub files: Vec<HostedReviewFile>,
    pub reviews: Vec<HostedReviewHistoryEntry>,
    pub checks: Vec<HostedReviewStatus>,
    pub files_may_have_more: bool,
    pub reviews_may_have_more: bool,
    pub checks_may_have_more: bool,
    pub statuses_may_have_more: bool,
    pub legacy_state: Option<String>,
    pub legacy_statuses: Vec<HostedReviewStatus>,
    pub current_reviews: Vec<HostedReviewDecision>,
    pub query: HostedReviewQuery,
    pub sections: HostedReviewSections,
    pub warnings: Vec<String>,
}

pub(crate) fn comment_lines(file: &Value) -> Option<Vec<HostedCommentLine>> {
    const MAX_PATCH_BYTES: usize = 128 * 1024;
    const MAX_LINES_PER_SIDE: u64 = 100;
    const NO_NEWLINE: &str = "\\ No newline at end of file";

    fn range(text: &str) -> Option<(u32, u32)> {
        let (start, count) = text.split_once(',').unwrap_or((text, "1"));
        let start = start.parse::<u32>().ok()?;
        let count = count.parse::<u32>().ok()?;
        (count == 0 || start > 0).then_some((start, count))
    }

    let patch = file["patch"]
        .as_str()
        .filter(|patch| patch.len() <= MAX_PATCH_BYTES)?;
    let mut records = patch.split_terminator('\n').peekable();
    let (mut previous_old_end, mut previous_new_end) = (0, 0);
    let (mut additions, mut deletions) = (0u64, 0u64);
    let mut options = Vec::new();
    while let Some(header) = records.next() {
        let (ranges, context) = header.strip_prefix("@@ -")?.split_once(" @@")?;
        if !context.is_empty() && !context.starts_with([' ', '\t']) {
            return None;
        }
        let (old, new) = ranges.split_once(" +")?;
        let (mut old_line, mut old_left) = range(old)?;
        let (mut new_line, mut new_left) = range(new)?;
        if old_line < previous_old_end
            || new_line < previous_new_end
            || (old_left == 0 && new_left == 0)
        {
            return None;
        }
        previous_old_end = old_line.checked_add(old_left)?;
        previous_new_end = new_line.checked_add(new_left)?;
        let mut run = None;
        while old_left != 0 || new_left != 0 {
            let record = records.next()?;
            let (prefix, content) = record.split_at_checked(1)?;
            let target = match prefix {
                " " => {
                    old_left = old_left.checked_sub(1)?;
                    new_left = new_left.checked_sub(1)?;
                    old_line += 1;
                    new_line += 1;
                    None
                }
                "-" => {
                    old_left = old_left.checked_sub(1)?;
                    deletions += 1;
                    let line = old_line;
                    old_line += 1;
                    (deletions <= MAX_LINES_PER_SIDE).then_some((line, HostedCommentSide::Left))
                }
                "+" => {
                    new_left = new_left.checked_sub(1)?;
                    additions += 1;
                    let line = new_line;
                    new_line += 1;
                    (additions <= MAX_LINES_PER_SIDE).then_some((line, HostedCommentSide::Right))
                }
                _ => return None,
            };
            if let Some((line, side)) = target {
                let range_start = match run {
                    Some((previous, start)) if previous == side => start,
                    _ => line,
                };
                run = Some((side, range_start));
                options.push(HostedCommentLine {
                    line,
                    side,
                    range_start,
                    excerpt: content.trim().chars().take(80).collect(),
                });
            } else {
                run = None;
            }
            if records.peek() == Some(&NO_NEWLINE) {
                records.next();
            }
        }
    }
    (file["additions"].as_u64() == Some(additions)
        && file["deletions"].as_u64() == Some(deletions)
        && !(file["status"].as_str() == Some("removed") && additions > 0)
        && !(file["status"].as_str() == Some("added") && deletions > 0))
        .then_some(options)
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedInlineComment {
    pub id: String,
    pub author: String,
    pub path: String,
    pub body: String,
    pub body_truncated: bool,
    pub line: Option<u32>,
    pub side: Option<String>,
    pub file_comment: bool,
    pub reply_to: Option<String>,
    pub suggestion: Option<HostedInlineSuggestion>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedInlineSuggestion {
    pub start_line: u32,
    pub end_line: u32,
    pub replacement: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedInlineCommentPage {
    pub account: String,
    pub account_id: String,
    pub comments: Vec<HostedInlineComment>,
    pub page: u32,
    pub may_have_more: bool,
}

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedInlineCommentQuery {
    pub pull_number: u32,
    pub head_oid: String,
    pub page: u32,
    pub expected_account_id: Option<String>,
}

pub fn load_hosted_inline_comments(
    path: &Path,
    remote: &str,
    query: &HostedInlineCommentQuery,
    cancellation: &CancellationToken,
) -> Result<HostedInlineCommentPage, AppError> {
    let repository = repository_for_remote(path, remote)?;
    let page = git_cancellation::inspect_within(Duration::from_secs(25), || {
        inline_comments_from(&repository, query, |endpoint| {
            request(endpoint, cancellation)
        })
    })?;
    if repository_for_remote(path, remote)? != repository {
        return Err(AppError::new(
            "hostingStale",
            "The selected remote changed while loading comments.",
            None,
        ));
    }
    Ok(page)
}

pub(super) fn inline_suggestion(
    row: &Value,
    body: &str,
    line: u32,
    url: impl FnOnce() -> String,
) -> Option<HostedInlineSuggestion> {
    use super::hosting_writes::{SUGGESTION_PREFIX, SUGGESTION_SUFFIX, suggestion_valid};
    let start_line = match (&row["start_line"], &row["start_side"]) {
        (Value::Null, Value::Null) => line,
        (start, side) if side.as_str() == Some("RIGHT") => {
            let start = u32::try_from(start.as_u64()?).ok()?;
            if start == 0 || start >= line {
                return None;
            }
            start
        }
        _ => return None,
    };
    let body = body.strip_suffix('\n').unwrap_or(body);
    let replacement = body
        .strip_prefix(SUGGESTION_PREFIX)?
        .strip_suffix(SUGGESTION_SUFFIX)?;
    suggestion_valid(replacement).then(|| HostedInlineSuggestion {
        start_line,
        end_line: line,
        replacement: replacement.into(),
        url: url(),
    })
}

fn inline_comments_from(
    repository: &str,
    query: &HostedInlineCommentQuery,
    mut fetch: impl FnMut(&str) -> Result<Value, AppError>,
) -> Result<HostedInlineCommentPage, AppError> {
    const PAGE_SIZE: usize = 20;
    const BODY_LIMIT: usize = 4096;
    if query.pull_number == 0
        || !valid_oid(&query.head_oid)
        || query.page == 0
        || query.page > 1000
        || (query.page != 1 && query.expected_account_id.is_none())
    {
        return Err(AppError::new(
            "hostingRequest",
            "Choose a valid pull request and comment page.",
            None,
        ));
    }
    let account = |value: &Value| {
        let login = value["login"]
            .as_str()
            .filter(|login| {
                !login.is_empty()
                    && login.len() <= 100
                    && login
                        .bytes()
                        .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
            })
            .map(str::to_owned)
            .ok_or_else(|| {
                AppError::new(
                    "hostingResponse",
                    "GitHub did not report the authenticated account.",
                    None,
                )
            })?;
        Ok::<_, AppError>((number(value, "id")?, login))
    };
    let stale = || {
        AppError::new(
            "hostingStale",
            "The pull request head or GitHub account changed. Reload the pull request and its comments.",
            None,
        )
    };
    let prefix = format!("repos/{repository}/pulls/{}", query.pull_number);
    let (account_id, _) = account(&fetch("user")?)?;
    if query
        .expected_account_id
        .as_ref()
        .is_some_and(|expected| expected != &account_id)
        || fetch(&prefix)?["head"]["sha"].as_str() != Some(&query.head_oid)
    {
        return Err(stale());
    }
    let response = fetch(&format!(
        "{prefix}/comments?sort=created&direction=asc&per_page={PAGE_SIZE}&page={}",
        query.page,
    ))?;
    let rows = records(&response)?;
    if rows.len() > PAGE_SIZE {
        return Err(AppError::new(
            "hostingLimit",
            "The comment page exceeded the preview limit.",
            None,
        ));
    }
    let mut ids = BTreeSet::new();
    let comments = rows
        .iter()
        .map(|row| {
            let id = number(row, "id")?;
            let path = row["path"]
                .as_str()
                .filter(|path| !path.is_empty() && path.len() <= 4096);
            let Some(path) = path.filter(|_| ids.insert(id.clone())) else {
                return Err(AppError::new(
                    "hostingResponse",
                    "GitHub returned an invalid comment path or duplicate identifier.",
                    None,
                ));
            };
            let file_comment = row["subject_type"].as_str() == Some("file");
            let current = row["commit_id"].as_str() == Some(&query.head_oid);
            let side = row["side"]
                .as_str()
                .filter(|side| matches!(*side, "LEFT" | "RIGHT"));
            let line = row["line"]
                .as_u64()
                .and_then(|line| u32::try_from(line).ok())
                .filter(|line| *line > 0 && current && !file_comment && side.is_some());
            let body = row["body"].as_str().unwrap_or_default();
            let end = body.floor_char_boundary(body.len().min(BODY_LIMIT));
            let reply_to = row["in_reply_to_id"]
                .as_u64()
                .filter(|id| *id != 0)
                .map(|id| id.to_string());
            let suggestion = line
                .filter(|_| {
                    side == Some("RIGHT") && end == body.len() && row["in_reply_to_id"].is_null()
                })
                .and_then(|line| {
                    inline_suggestion(row, body, line, || {
                        format!(
                            "https://github.com/{repository}/pull/{}#discussion_r{id}",
                            query.pull_number
                        )
                    })
                });
            Ok(HostedInlineComment {
                id,
                author: bounded_text(&row["user"], "login"),
                path: path.into(),
                body: body[..end].into(),
                body_truncated: end != body.len(),
                line,
                side: line.and(side).map(str::to_owned),
                file_comment,
                reply_to,
                suggestion,
            })
        })
        .collect::<Result<Vec<_>, _>>()?;
    let head = fetch(&prefix)?;
    let (final_account_id, login) = account(&fetch("user")?)?;
    if head["head"]["sha"].as_str() != Some(&query.head_oid) || account_id != final_account_id {
        return Err(stale());
    }
    Ok(HostedInlineCommentPage {
        account: login,
        account_id,
        comments,
        page: query.page,
        may_have_more: rows.len() == PAGE_SIZE && query.page < 1000,
    })
}
pub(crate) fn repository_for_remote(path: &Path, remote: &str) -> Result<String, AppError> {
    let remotes = read_remotes(path)?;
    let selected = remotes
        .iter()
        .find(|candidate| candidate.name == remote)
        .ok_or_else(unsupported)?;
    github_repository(&selected.fetch_url).ok_or_else(unsupported)
}
fn records(value: &Value) -> Result<&Vec<Value>, AppError> {
    value.as_array().ok_or_else(|| {
        AppError::new(
            "hostingResponse",
            "GitHub returned an unexpected list response.",
            None,
        )
    })
}
fn valid_oid(oid: &str) -> bool {
    (oid.len() == 40 || oid.len() == 64) && oid.bytes().all(|byte| byte.is_ascii_hexdigit())
}

pub fn load_hosted_review(
    path: &Path,
    remote: &str,
    pull_number: u32,
    expected_head_oid: &str,
    query: &HostedReviewQuery,
    cancellation: &CancellationToken,
) -> Result<HostedReview, AppError> {
    if pull_number == 0
        || !valid_oid(expected_head_oid)
        || [
            query.files_page,
            query.reviews_page,
            query.checks_page,
            query.statuses_page,
        ]
        .contains(&0)
    {
        return Err(AppError::new(
            "hostingRequest",
            "Select a pull request with a valid commit ID.",
            None,
        ));
    }
    let repository = repository_for_remote(path, remote)?;
    let mut result = load_review_from(
        &repository,
        pull_number,
        expected_head_oid,
        query,
        |endpoint| request(endpoint, cancellation),
    )?;
    if let (Some(branch), Some(revision)) = (&result.cleanup_branch, &result.commit_revision)
        && hosting_cleanup::available(path, remote, revision, branch, |endpoint| {
            request(endpoint, cancellation)
        })
        .is_err()
    {
        if cancellation.is_cancelled() {
            return Err(operation_cancelled());
        }
        result.cleanup_branch = None;
    }
    if repository_for_remote(path, remote)? != repository {
        return Err(AppError::new(
            "hostingStale",
            "The selected remote changed while loading. Refresh and reload.",
            None,
        ));
    }
    Ok(result)
}
fn review_section<T>(
    result: Result<T, AppError>,
    name: &str,
    warnings: &mut Vec<String>,
) -> Result<Option<T>, AppError> {
    match result {
        Ok(value) => Ok(Some(value)),
        Err(error)
            if matches!(
                error.kind.as_str(),
                "operationCancelled" | "githubRateLimit" | "githubSso"
            ) =>
        {
            Err(error)
        }
        Err(error) if error.kind == "hostingCommitMismatch" => {
            warnings.push(format!(
                "{name} hidden: GitHub did not confirm the inspected head commit. Reload the pull request."
            ));
            Ok(None)
        }
        Err(_) => {
            warnings.push(format!("{name} could not be loaded. Check provider permissions and rate limits, then reload."));
            Ok(None)
        }
    }
}

fn require_review_commit(sha: &Value, head: &str) -> Result<(), AppError> {
    if sha.as_str().is_some_and(|id| id.eq_ignore_ascii_case(head)) {
        Ok(())
    } else {
        Err(AppError::new(
            "hostingCommitMismatch",
            "The provider result does not identify the inspected commit.",
            None,
        ))
    }
}

// GitHub can return multiple suites with conflicting results for the same
// name and head even with filter=latest. Keep the provider's run identities.
fn check_run_details(check: &Value) -> String {
    let mut details = Vec::new();
    if let Some(id) = check["id"].as_u64().filter(|id| *id > 0) {
        details.push(format!("Check #{id}"));
    }
    if let Some(id) = check["check_suite"]["id"].as_u64().filter(|id| *id > 0) {
        details.push(format!("Suite #{id}"));
    }
    if let Some(started) = check["started_at"].as_str().filter(|s| !s.is_empty()) {
        details.push(format!("Started {started}"));
    }
    details.join(" · ")
}

fn paged_records(value: Value, key: Option<&str>) -> Result<Vec<Value>, AppError> {
    let value = key
        .map_or(Some(&value), |key| value.get(key))
        .ok_or_else(|| {
            AppError::new("hostingResponse", "GitHub returned no list records.", None)
        })?;
    Ok(records(value)?.clone())
}

fn review_commit_oid(review: &Value) -> String {
    review["commit_id"]
        .as_str()
        .filter(|oid| valid_oid(oid))
        .unwrap_or_default()
        .to_ascii_lowercase()
}

fn review_history(
    repository: &str,
    pull_number: u32,
    selected_page: u32,
    fetch: &mut impl FnMut(&str) -> Result<Value, AppError>,
) -> Result<(Vec<Value>, Vec<HostedReviewDecision>), AppError> {
    let mut current = std::collections::BTreeMap::new();
    let mut selected = Vec::new();
    let mut page = 1_u32;
    loop {
        let values = paged_records(
            fetch(&format!(
                "repos/{repository}/pulls/{pull_number}/reviews?per_page={LIMIT}&page={page}"
            ))?,
            None,
        )?;
        for review in &values {
            let name = review
                .get("user")
                .map(|user| text(user, "login"))
                .unwrap_or_default();
            let state = text(review, "state");
            // A comment-only review does not revoke an earlier decision. A
            // dismissed decision must remain distinguishable from approval.
            if !name.is_empty()
                && ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].contains(&state.as_str())
            {
                current.insert(
                    name.to_ascii_lowercase(),
                    HostedReviewDecision {
                        name,
                        state,
                        commit_oid: review_commit_oid(review),
                        submitted_at: text(review, "submitted_at"),
                    },
                );
            }
        }
        let more = values.len() >= LIMIT;
        if page == selected_page {
            selected = values;
        }
        if !more {
            break;
        }
        page = page.checked_add(1).ok_or_else(|| {
            AppError::new(
                "hostingLimit",
                "The provider review page limit was reached.",
                None,
            )
        })?;
    }
    Ok((selected, current.into_values().collect()))
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum HostedPullStateAction {
    Close,
    Reopen,
}

pub(super) fn pull_action(pull: &Value) -> Option<HostedPullStateAction> {
    if pull["merged"].as_bool() != Some(false) {
        return None;
    }
    match pull["state"].as_str()? {
        "open" => Some(HostedPullStateAction::Close),
        "closed" => Some(HostedPullStateAction::Reopen),
        _ => None,
    }
}

fn load_review_from(
    repository: &str,
    pull_number: u32,
    expected_head_oid: &str,
    query: &HostedReviewQuery,
    mut fetch: impl FnMut(&str) -> Result<Value, AppError>,
) -> Result<HostedReview, AppError> {
    let prefix = format!("repos/{repository}/pulls/{pull_number}");
    let pull = fetch(&prefix)?;
    let head = pull.get("head").ok_or_else(|| {
        AppError::new(
            "hostingResponse",
            "The pull request has no head commit.",
            None,
        )
    })?;
    let head_oid = text(head, "sha");
    if head_oid != expected_head_oid {
        return Err(AppError::new(
            "hostingStale",
            "The pull request changed. Reload its list before reviewing.",
            None,
        ));
    }
    let mut warnings = Vec::new();
    let files = review_section(
        fetch(&changed_file_endpoint(
            repository,
            pull_number,
            query.files_page,
        ))
        .and_then(|value| paged_records(value, None)),
        "Changed files",
        &mut warnings,
    )?;
    let reviews = review_section(
        review_history(repository, pull_number, query.reviews_page, &mut fetch),
        "Review history and latest decisions",
        &mut warnings,
    )?;
    let checks = review_section(
        fetch(&format!(
            "repos/{repository}/commits/{head_oid}/check-runs?filter=latest&per_page={LIMIT}&page={}",
            query.checks_page
        ))
        .and_then(|value| paged_records(value, Some("check_runs")))
        .and_then(|runs| {
            // Dropping individual mismatches could leave an all-green subset.
            for run in &runs {
                require_review_commit(&run["head_sha"], &head_oid)?;
            }
            Ok(runs)
        }),
        "Check runs",
        &mut warnings,
    )?;
    let statuses = review_section(
        fetch(&format!(
            "repos/{repository}/commits/{head_oid}/status?per_page={LIMIT}&page={}",
            query.statuses_page
        ))
        .and_then(|value| {
            require_review_commit(&value["sha"], &head_oid)?;
            let state = text(&value, "state");
            if !["success", "failure", "pending", "error"].contains(&state.as_str()) {
                return Err(AppError::new(
                    "hostingResponse",
                    "GitHub returned an unknown commit status.",
                    None,
                ));
            }
            Ok((state, paged_records(value, Some("statuses"))?))
        }),
        "Commit status contexts",
        &mut warnings,
    )?;
    let sections = HostedReviewSections {
        files: files.is_some(),
        reviews: reviews.is_some(),
        checks: checks.is_some(),
        statuses: statuses.is_some(),
    };
    let files = files.unwrap_or_default();
    let (reviews, current_reviews) = reviews.unwrap_or_default();
    let checks = checks.unwrap_or_default();
    let (legacy_state, statuses) = statuses
        .map(|(state, items)| (Some(state), items))
        .unwrap_or_default();
    let revision = hosting_pr_commits::capture_revision(repository, pull_number, &pull);
    let mut result = HostedReview {
        state_action: None,
        cleanup_branch: None,
        commit_revision: None,
        head_oid: head_oid.clone(),
        head_branch: text(head, "ref"),
        base_branch: pull
            .get("base")
            .map(|base| text(base, "ref"))
            .unwrap_or_default(),
        query: query.clone(),
        sections,
        warnings,
        current_reviews,
        legacy_state,
        files_may_have_more: pull
            .get("changed_files")
            .and_then(Value::as_u64)
            .map_or(files.len() >= LIMIT, |count| {
                count > u64::from(query.files_page - 1) * LIMIT as u64 + files.len() as u64
            }),
        reviews_may_have_more: reviews.len() >= LIMIT,
        checks_may_have_more: checks.len() >= LIMIT,
        statuses_may_have_more: statuses.len() >= LIMIT,
        files: files
            .iter()
            .take(LIMIT)
            .map(|file| {
                let comment_blob_oid = if query.files_page <= MAX_CHANGED_FILE_PAGE {
                    comment_blob_oid(file).map(str::to_owned)
                } else {
                    None
                };
                let comment_lines = if comment_blob_oid.is_some() {
                    comment_lines(file).unwrap_or_default()
                } else {
                    Vec::new()
                };
                HostedReviewFile {
                    path: text(file, "filename"),
                    state: text(file, "status"),
                    additions: file["additions"].as_u64().unwrap_or(0).min(u32::MAX as u64) as u32,
                    deletions: file["deletions"].as_u64().unwrap_or(0).min(u32::MAX as u64) as u32,
                    patch: file["patch"].as_str().map(str::to_owned),
                    comment_blob_oid,
                    comment_lines,
                }
            })
            .collect(),
        reviews: reviews
            .iter()
            .take(LIMIT)
            .map(|review| HostedReviewHistoryEntry {
                commit_oid: review_commit_oid(review),
                name: review
                    .get("user")
                    .map(|user| text(user, "login"))
                    .unwrap_or_default(),
                state: text(review, "state"),
                body: text(review, "body"),
            })
            .collect(),
        checks: checks
            .iter()
            .take(LIMIT)
            .map(|check| HostedReviewStatus {
                name: text(check, "name"),
                state: {
                    let conclusion = text(check, "conclusion");
                    if conclusion.is_empty() {
                        text(check, "status")
                    } else {
                        format!("{} · {conclusion}", text(check, "status"))
                    }
                },
                body: check_run_details(check),
            })
            .collect(),
        legacy_statuses: statuses
            .iter()
            .take(LIMIT)
            .map(|status| HostedReviewStatus {
                name: text(status, "context"),
                state: text(status, "state"),
                body: text(status, "description"),
            })
            .collect(),
    };
    let latest = fetch(&prefix)?;
    if latest.get("head").map(|head| text(head, "sha")).as_deref() != Some(head_oid.as_str()) {
        return Err(AppError::new(
            "hostingStale",
            "The pull request changed while loading. Reload before reviewing.",
            None,
        ));
    }
    let final_revision = hosting_pr_commits::capture_revision(repository, pull_number, &latest);
    if revision.is_some() && revision == final_revision {
        if let Some(rev) = &revision
            && let Some(branch) = hosting_cleanup::source(&pull, rev)
            && hosting_cleanup::source(&latest, rev) == Some(branch)
        {
            result.cleanup_branch = Some(branch.to_owned());
        }
        result.commit_revision = revision;
        if pull_action(&pull) == pull_action(&latest) {
            result.state_action = pull_action(&pull);
        }
    }
    Ok(result)
}

fn unsupported() -> AppError {
    AppError::new(
        "hostingUnsupported",
        "Select a remote hosted on github.com.",
        Some("Other hosts remain available through their browser review links."),
    )
}
pub(super) fn github_repository(url: &str) -> Option<String> {
    let url = url.trim();
    let path = url
        .strip_prefix("https://github.com/")
        .or_else(|| url.strip_prefix("git@github.com:"))
        .or_else(|| url.strip_prefix("ssh://git@github.com/"))?;
    let path = path
        .trim_end_matches('/')
        .strip_suffix(".git")
        .unwrap_or(path.trim_end_matches('/'));
    let parts = path.split('/').collect::<Vec<_>>();
    if parts.len() != 2
        || parts.iter().any(|part| {
            part.is_empty()
                || *part == "."
                || *part == ".."
                || part.len() > 100
                || !part
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        })
    {
        return None;
    }
    Some(path.to_owned())
}
fn api_command(endpoint: &str) -> Command {
    api_command_for_method(endpoint, "GET")
}
pub(crate) fn api_command_for_method(endpoint: &str, method: &str) -> Command {
    let mut command = github_cli_command();
    command.args([
        "api",
        "--hostname",
        "github.com",
        "--method",
        method,
        "-H",
        "Accept: application/vnd.github+json",
        endpoint,
    ]);
    if method == "GET" {
        command.arg("--include");
    }
    command
}
pub(super) fn github_cli_command() -> Command {
    let mut command = crate::host_command("gh");
    command
        .current_dir(std::env::temp_dir())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    for variable in GIT_CONTEXT_ENVIRONMENT_VARIABLES {
        command.env_remove(variable);
    }
    for variable in ["GH_DEBUG", "DEBUG", "GH_REPO", "GH_HOST", "GH_FORCE_TTY"] {
        command.env_remove(variable);
    }
    command
        .env("GH_PROMPT_DISABLED", "1")
        .env("GH_PAGER", "cat")
        .env("NO_COLOR", "1");
    configure_process_tree(&mut command);
    command
}
fn request(endpoint: &str, cancellation: &CancellationToken) -> Result<Value, AppError> {
    request_command(api_command(endpoint), cancellation)
}
pub(crate) fn request_command(
    command: Command,
    cancellation: &CancellationToken,
) -> Result<Value, AppError> {
    let headers = command.get_args().any(|arg| arg == "--include");
    let (output, truncated) = run_cancellable_command_with_stdout_limit(
        command,
        cancellation,
        Some(OUTPUT_LIMIT),
    )
    .map_err(|error| {
        if error.kind == "operationCancelled" {
            error
        } else {
            AppError::new(
                "hostingUnavailable",
                "Could not start the GitHub CLI request.",
                Some("Install gh and authenticate separately with gh auth login, then retry."),
            )
        }
    })?;
    let payload = if headers && !truncated {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default();
        github_read_response::body(&output.stdout, output.status.success(), now.as_secs())?
    } else {
        &output.stdout
    };
    if !output.status.success() {
        // CLI diagnostics may contain URLs or credentials. Do not forward raw stderr.
        return Err(AppError::new(
            "hostingUnavailable",
            "GitHub data could not be loaded.",
            Some(
                "Check gh authentication, repository access, network connectivity and API rate limits, then retry.",
            ),
        ));
    }
    if truncated {
        return Err(AppError::new(
            "hostingLimit",
            "The response exceeded the preview limit.",
            Some("Open the repository on GitHub to inspect the complete result."),
        ));
    }
    serde_json::from_slice(payload).map_err(|_| {
        AppError::new(
            "hostingResponse",
            "GitHub returned an unreadable response.",
            None,
        )
    })
}
fn text(value: &Value, key: &str) -> String {
    value
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned()
}
fn number(value: &Value, key: &str) -> Result<String, AppError> {
    value
        .get(key)
        .and_then(Value::as_u64)
        .filter(|number| *number > 0)
        .map(|number| number.to_string())
        .ok_or_else(|| {
            AppError::new(
                "hostingResponse",
                "GitHub returned an invalid item identifier.",
                None,
            )
        })
}
pub(crate) fn parse_page(
    repository: &str,
    section: RecordSection,
    value: Value,
) -> Result<HostingPage, AppError> {
    let records = if matches!(section, RecordSection::Workflows) {
        value.get("workflow_runs")
    } else {
        Some(&value)
    }
    .and_then(Value::as_array)
    .ok_or_else(|| {
        AppError::new(
            "hostingResponse",
            "GitHub returned an unexpected list response.",
            None,
        )
    })?;
    let mut entries = Vec::new();
    for item in records.iter().take(LIMIT) {
        if matches!(section, RecordSection::Issues) && item.get("pull_request").is_some() {
            continue;
        }
        let workflow = matches!(section, RecordSection::Workflows);
        let number = number(item, if workflow { "id" } else { "number" })?;
        let route = match section {
            RecordSection::PullRequests => "pull",
            RecordSection::Issues => "issues",
            RecordSection::Workflows => "actions/runs",
        };
        let title = if workflow {
            let title = text(item, "display_title");
            if title.is_empty() {
                text(item, "name")
            } else {
                title
            }
        } else {
            text(item, "title")
        };
        let status = text(item, if workflow { "status" } else { "state" });
        let conclusion = text(item, "conclusion");
        let draft = item.get("draft").and_then(Value::as_bool).unwrap_or(false);
        entries.push(HostedEntry {
            issue_id: if matches!(section, RecordSection::Issues) {
                item["node_id"]
                    .as_str()
                    .filter(|id| hosting_threads::valid_node_id(id))
                    .map(str::to_owned)
            } else {
                None
            },
            url: format!("https://github.com/{repository}/{route}/{number}"),
            number,
            title,
            state: if !conclusion.is_empty() {
                format!("{status} · {conclusion}")
            } else if draft {
                format!("{status} · draft")
            } else {
                status
            },
            author: item
                .get(if workflow { "actor" } else { "user" })
                .map(|user| text(user, "login"))
                .unwrap_or_default(),
            branch: if workflow {
                text(item, "head_branch")
            } else {
                item.get("head")
                    .map(|head| text(head, "ref"))
                    .unwrap_or_default()
            },
            commit_oid: if workflow {
                text(item, "head_sha")
            } else {
                item.get("head")
                    .map(|head| text(head, "sha"))
                    .unwrap_or_default()
            },
            body: text(item, "body"),
            run_attempt: if workflow {
                item.get("run_attempt")
                    .and_then(Value::as_u64)
                    .filter(|attempt| (1..=MAX_RUN_ATTEMPT).contains(attempt))
                    .map(|attempt| attempt as u32)
            } else {
                None
            },
        });
    }
    Ok(HostingPage {
        repository: repository.to_owned(),
        entries,
        may_have_more: records.len() >= LIMIT,
        page: 1,
        next_page: if records.len() >= LIMIT {
            Some(2)
        } else {
            None
        },
    })
}

fn list_endpoint(
    repository: &str,
    section: RecordSection,
    query: &HostingQuery,
) -> Result<String, AppError> {
    if query.page == 0 {
        return Err(AppError::new(
            "hostingRequest",
            "API page numbers start at one.",
            None,
        ));
    }
    let branch = match (&query.branch, section) {
        (None, _) => String::new(),
        (Some(name), RecordSection::Workflows) => {
            format!(
                "&branch={}",
                encode_branch(name).ok_or_else(invalid_branch)?
            )
        }
        (Some(_), _) => return Err(invalid_branch()),
    };
    let state = match query.state {
        HostingState::Open => "open",
        HostingState::Closed => "closed",
        HostingState::All => "all",
    };
    Ok(match section {
        RecordSection::PullRequests => format!(
            "repos/{repository}/pulls?state={state}&sort=updated&direction=desc&per_page={LIMIT}&page={}",
            query.page
        ),
        RecordSection::Issues => format!(
            "repos/{repository}/issues?state={state}&sort=updated&direction=desc&per_page={LIMIT}&page={}",
            query.page
        ),
        RecordSection::Workflows => format!(
            "repos/{repository}/actions/runs?per_page={LIMIT}&page={}{branch}",
            query.page
        ),
    })
}
fn invalid_branch() -> AppError {
    AppError::new(
        "hostingRequest",
        "Workflow runs can be filtered only by a valid branch name.",
        None,
    )
}
fn encode_branch(name: &str) -> Option<String> {
    if name.is_empty() || name.len() > 255 || name.chars().any(char::is_control) {
        return None;
    }
    let mut encoded = String::with_capacity(name.len());
    for byte in name.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            encoded.push(char::from(byte));
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    Some(encoded)
}
/// Pull requests and issues. Workflow runs are read through the CI/CD module.
pub fn load_hosting_page(
    path: &Path,
    remote: &str,
    section: HostingSection,
    query: &HostingQuery,
    cancellation: &CancellationToken,
) -> Result<HostingPage, AppError> {
    let section = match section {
        HostingSection::PullRequests => RecordSection::PullRequests,
        HostingSection::Issues => RecordSection::Issues,
    };
    load_hosting_records(path, remote, section, query, cancellation)
}

pub(crate) fn load_hosting_records(
    path: &Path,
    remote: &str,
    section: RecordSection,
    query: &HostingQuery,
    cancellation: &CancellationToken,
) -> Result<HostingPage, AppError> {
    if query.page == 0 {
        return Err(AppError::new(
            "hostingRequest",
            "API page numbers start at one.",
            None,
        ));
    }
    let repository = repository_for_remote(path, remote)?;
    let mut result = parse_page(
        &repository,
        section,
        request(&list_endpoint(&repository, section, query)?, cancellation)?,
    )?;
    if repository_for_remote(path, remote)? != repository {
        return Err(AppError::new(
            "hostingStale",
            "The selected remote changed while loading. Refresh and reload.",
            None,
        ));
    }
    result.page = query.page;
    result.next_page = if result.may_have_more {
        query.page.checked_add(1)
    } else {
        None
    };
    Ok(result)
}

/// The workflow run attempt captured from an explicitly loaded run list.
#[derive(Debug, Clone, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CiRunSelection {
    pub repository: String,
    /// Positive canonical decimal GitHub run ID (not the displayed run number).
    pub run_id: String,
    pub run_attempt: u32,
    pub head_oid: String,
}
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CiStep {
    pub number: u32,
    pub name: String,
    /// Normalized: queued, in_progress, completed, pending, waiting or unknown.
    pub status: String,
    /// Absent until GitHub reports one; otherwise a known conclusion or unknown.
    pub conclusion: Option<String>,
}
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CiJob {
    pub id: String,
    pub name: String,
    pub status: String,
    pub conclusion: Option<String>,
    /// GitHub supplied a step list for this job (it may be empty).
    pub has_step_data: bool,
    pub steps: Vec<CiStep>,
    pub steps_truncated: bool,
    /// Validated GitHub job-log page; not a failed-step permalink.
    pub url: Option<String>,
}
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CiRunDetails {
    pub repository: String,
    pub run_id: String,
    pub run_attempt: u32,
    pub head_oid: String,
    pub workflow_name: String,
    pub run_status: String,
    pub run_conclusion: Option<String>,
    pub run_url: String,
    pub page: u32,
    pub next_page: Option<u32>,
    pub may_have_more: bool,
    pub jobs: Vec<CiJob>,
}

fn canonical_id(value: &str) -> Option<u64> {
    let id = value.parse::<u64>().ok()?;
    (id > 0 && id.to_string() == value).then_some(id)
}
fn bounded_text(value: &Value, key: &str) -> String {
    text(value, key)
        .chars()
        .filter(|character| !character.is_control())
        .take(MAX_NAME_CHARS)
        .collect()
}
fn normalized_status(value: &Value) -> String {
    let status = value
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or_default();
    if [
        "queued",
        "in_progress",
        "completed",
        "pending",
        "waiting",
        "requested",
    ]
    .contains(&status)
    {
        status.to_owned()
    } else {
        "unknown".to_owned()
    }
}
fn normalized_conclusion(value: &Value) -> Option<String> {
    let conclusion = value.get("conclusion")?.as_str()?;
    Some(
        if [
            "success",
            "failure",
            "cancelled",
            "skipped",
            "neutral",
            "timed_out",
            "action_required",
            "stale",
            "startup_failure",
        ]
        .contains(&conclusion)
        {
            conclusion
        } else {
            "unknown"
        }
        .to_owned(),
    )
}
fn job_failed(job: &CiJob) -> bool {
    matches!(
        job.conclusion.as_deref(),
        Some("failure" | "timed_out" | "startup_failure")
    )
}
fn response_error(message: &str) -> AppError {
    AppError::new("hostingResponse", message, None)
}
/// Accepts only a github.com job route for this repository, run and job.
fn job_url(repository: &str, run_id: u64, job_id: u64, provided: &str) -> Option<String> {
    let rest = provided.strip_prefix("https://github.com/")?;
    let (owner_repo, route) = rest.split_once("/actions/runs/")?;
    if !owner_repo.eq_ignore_ascii_case(repository) {
        return None;
    }
    let mut parts = route.split('/');
    let (run, kind, job) = (parts.next()?, parts.next()?, parts.next()?);
    if parts.next().is_some()
        || !["job", "jobs"].contains(&kind)
        || canonical_id(run) != Some(run_id)
        || canonical_id(job) != Some(job_id)
    {
        return None;
    }
    Some(format!(
        "https://github.com/{repository}/actions/runs/{run_id}/job/{job_id}"
    ))
}
fn parse_steps(job: &Value) -> Result<(bool, Vec<CiStep>, bool), AppError> {
    let Some(raw) = job.get("steps").filter(|steps| !steps.is_null()) else {
        return Ok((false, Vec::new(), false));
    };
    let raw = raw
        .as_array()
        .ok_or_else(|| response_error("GitHub returned invalid step data."))?;
    let mut steps = Vec::new();
    for step in raw.iter().take(MAX_STEPS_PER_JOB) {
        let number = step
            .get("number")
            .and_then(Value::as_u64)
            .filter(|number| (1..=u64::from(u32::MAX)).contains(number))
            .ok_or_else(|| response_error("GitHub returned invalid step data."))?;
        steps.push(CiStep {
            number: number as u32,
            name: bounded_text(step, "name"),
            status: normalized_status(step),
            conclusion: normalized_conclusion(step),
        });
    }
    steps.sort_by_key(|step| step.number);
    Ok((true, steps, raw.len() > MAX_STEPS_PER_JOB))
}

pub(super) fn load_workflow_jobs_from(
    repository: &str,
    selection: &CiRunSelection,
    page: u32,
    mut fetch: impl FnMut(&str) -> Result<Value, AppError>,
) -> Result<CiRunDetails, AppError> {
    let run_id = canonical_id(&selection.run_id).ok_or_else(invalid_workflow_selection)?;
    let attempt = selection.run_attempt;
    let prefix = format!("repos/{repository}/actions/runs/{run_id}/attempts/{attempt}");
    let run = fetch(&prefix)?;
    if run.get("id").and_then(Value::as_u64) != Some(run_id)
        || run.get("run_attempt").and_then(Value::as_u64) != Some(u64::from(attempt))
        || !run
            .get("head_sha")
            .and_then(Value::as_str)
            .is_some_and(|sha| sha.eq_ignore_ascii_case(&selection.head_oid))
    {
        return Err(AppError::new(
            "hostingStale",
            "GitHub reported a different workflow run attempt. Reload the run list.",
            None,
        ));
    }
    let response = fetch(&format!("{prefix}/jobs?per_page={LIMIT}&page={page}"))?;
    let raw_jobs = response
        .get("jobs")
        .and_then(Value::as_array)
        .ok_or_else(|| response_error("GitHub returned an unexpected job list."))?;
    let mut jobs = Vec::new();
    for raw in raw_jobs.iter().take(LIMIT) {
        let id = raw
            .get("id")
            .and_then(Value::as_u64)
            .filter(|id| *id > 0)
            .ok_or_else(|| response_error("GitHub returned an invalid job identifier."))?;
        let identity_matches = raw
            .get("run_id")
            .is_none_or(|value| value.as_u64() == Some(run_id))
            && raw
                .get("run_attempt")
                .is_none_or(|value| value.as_u64() == Some(u64::from(attempt)))
            && raw.get("head_sha").is_none_or(|value| {
                value
                    .as_str()
                    .is_some_and(|sha| sha.eq_ignore_ascii_case(&selection.head_oid))
            });
        if !identity_matches {
            return Err(AppError::new(
                "hostingStale",
                "GitHub returned a job from a different run attempt. Reload the run list.",
                None,
            ));
        }
        let (has_step_data, steps, steps_truncated) = parse_steps(raw)?;
        jobs.push(CiJob {
            id: id.to_string(),
            name: bounded_text(raw, "name"),
            status: normalized_status(raw),
            conclusion: normalized_conclusion(raw),
            has_step_data,
            steps,
            steps_truncated,
            url: raw
                .get("html_url")
                .and_then(Value::as_str)
                .and_then(|url| job_url(repository, run_id, id, url)),
        });
    }
    // Stable: failed jobs lead this page without reordering the others.
    jobs.sort_by_key(|job| !job_failed(job));
    let consumed = u64::from(page - 1) * LIMIT as u64 + raw_jobs.len() as u64;
    let may_have_more = response
        .get("total_count")
        .and_then(Value::as_u64)
        .map_or(raw_jobs.len() >= LIMIT, |total| total > consumed);
    Ok(CiRunDetails {
        repository: repository.to_owned(),
        run_id: run_id.to_string(),
        run_attempt: attempt,
        head_oid: run
            .get("head_sha")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_ascii_lowercase(),
        workflow_name: bounded_text(&run, "name"),
        run_status: normalized_status(&run),
        run_conclusion: normalized_conclusion(&run),
        run_url: format!(
            "https://github.com/{repository}/actions/runs/{run_id}/attempts/{attempt}"
        ),
        page,
        next_page: if may_have_more && page < MAX_JOB_PAGE {
            page.checked_add(1)
        } else {
            None
        },
        may_have_more,
        jobs,
    })
}
fn invalid_workflow_selection() -> AppError {
    AppError::new(
        "hostingRequest",
        "Select a workflow run with a valid run ID, attempt and commit ID.",
        None,
    )
}
pub fn load_hosted_workflow_jobs(
    path: &Path,
    remote: &str,
    selection: &CiRunSelection,
    page: u32,
    cancellation: &CancellationToken,
) -> Result<CiRunDetails, AppError> {
    load_workflow_jobs_for_remote(path, remote, selection, page, |endpoint| {
        request(endpoint, cancellation)
    })
}
fn load_workflow_jobs_for_remote(
    path: &Path,
    remote: &str,
    selection: &CiRunSelection,
    page: u32,
    fetch: impl FnMut(&str) -> Result<Value, AppError>,
) -> Result<CiRunDetails, AppError> {
    validate_workflow_selection(selection, page)?;
    let repository = repository_for_remote(path, remote)?;
    let stale = || {
        AppError::new(
            "hostingStale",
            "The selected remote changed while loading. Refresh and reload.",
            None,
        )
    };
    if !repository.eq_ignore_ascii_case(&selection.repository) {
        return Err(stale());
    }
    let result = load_workflow_jobs_from(&repository, selection, page, fetch)?;
    if repository_for_remote(path, remote)? != repository {
        return Err(stale());
    }
    Ok(result)
}

pub(super) fn validate_workflow_selection(
    selection: &CiRunSelection,
    page: u32,
) -> Result<(), AppError> {
    if canonical_id(&selection.run_id).is_none()
        || !(1..=MAX_RUN_ATTEMPT as u32).contains(&selection.run_attempt)
        || !valid_oid(&selection.head_oid)
        || !(1..=MAX_JOB_PAGE).contains(&page)
    {
        return Err(invalid_workflow_selection());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn inline_comments_keep_literal_text_and_only_locate_the_inspected_commit() {
        let head = "a".repeat(40);
        let query = HostedInlineCommentQuery {
            pull_number: 12,
            head_oid: head.clone(),
            page: 2,
            expected_account_id: Some("45".into()),
        };
        let mut endpoints = Vec::new();
        let result = inline_comments_from("team/project", &query, |endpoint| {
            endpoints.push(endpoint.to_owned());
            Ok(match endpoint {
                "user" => json!({"login": "tester", "id": 45}),
                "repos/team/project/pulls/12" => json!({"head": {"sha": head}}),
                "repos/team/project/pulls/12/comments?sort=created&direction=asc&per_page=20&page=2" => json!([
                    {"id": 100, "path": "dir/file.rs", "commit_id": head, "line": 7, "side": "LEFT", "body": "<b>literal</b>"},
                    {"id": 101, "path": "old.rs", "commit_id": "b".repeat(40), "line": 2, "original_line": 1, "side": "RIGHT", "in_reply_to_id": 100, "body": "é".repeat(2500)},
                    {"id": 102, "path": "file.rs", "commit_id": head, "line": 1, "side": "RIGHT", "subject_type": "file"}
                ]),
                _ => panic!("unexpected endpoint {endpoint}"),
            })
        }).unwrap();
        assert_eq!(endpoints.len(), 5);
        assert_eq!(result.account, "tester");
        assert_eq!(result.page, 2);
        assert_eq!(result.comments[0].line, Some(7));
        assert_eq!(result.comments[0].side.as_deref(), Some("LEFT"));
        assert_eq!(result.comments[0].body, "<b>literal</b>");
        assert_eq!(result.comments[1].line, None);
        assert_eq!(result.comments[1].reply_to.as_deref(), Some("100"));
        assert!(result.comments[1].body_truncated);
        assert_eq!(result.comments[2].line, None);
        assert!(result.comments[2].file_comment);
    }

    #[test]
    fn incoming_suggestions_require_a_complete_current_head_top_level_range() {
        let head = "a".repeat(40);
        let query = HostedInlineCommentQuery {
            pull_number: 12,
            head_oid: head.clone(),
            page: 1,
            expected_account_id: None,
        };
        let mut valid = json!({
            "id": 9007199254740993_u64, "path": "src/file.rs", "commit_id": head,
            "line": 8, "side": "RIGHT", "start_line": 6, "start_side": "RIGHT",
            "body": "```suggestion\n  first\n\t<b>literal</b>\n```",
            "html_url": "https://not-github.example"
        });
        let mut rows = vec![valid.clone()];
        let variants = [
            ("commit_id", json!("b".repeat(40))),
            ("in_reply_to_id", json!(1)),
            ("side", json!("LEFT")),
            ("start_side", json!("LEFT")),
            ("start_line", json!(8)),
            ("subject_type", json!("file")),
            (
                "body",
                json!("```suggestion\nx\n```\n```suggestion\ny\n```"),
            ),
            (
                "body",
                json!(format!("```suggestion\n{}\n```", "x".repeat(4096))),
            ),
        ];
        for (index, (key, value)) in variants.into_iter().enumerate() {
            let mut row = valid.clone();
            row["id"] = json!(index + 1);
            row[key] = value;
            rows.push(row);
        }
        valid["id"] = json!(99);
        valid["start_line"] = Value::Null;
        valid["start_side"] = Value::Null;
        valid["body"] = json!("```suggestion\n\n```\n");
        rows.push(valid);
        let result = inline_comments_from("team/project", &query, |endpoint| {
            Ok(match endpoint {
                "user" => json!({"login": "tester", "id": 45}),
                "repos/team/project/pulls/12" => json!({"head": {"sha": head}}),
                _ => json!(rows),
            })
        })
        .unwrap();
        let suggestion = result.comments[0].suggestion.as_ref().unwrap();
        assert_eq!((suggestion.start_line, suggestion.end_line), (6, 8));
        assert_eq!(suggestion.replacement, "  first\n\t<b>literal</b>");
        assert_eq!(
            suggestion.url,
            "https://github.com/team/project/pull/12#discussion_r9007199254740993"
        );
        assert!(
            result.comments[1..result.comments.len() - 1]
                .iter()
                .all(|row| row.suggestion.is_none())
        );
        let empty = result.comments.last().unwrap().suggestion.as_ref().unwrap();
        assert_eq!((empty.start_line, empty.end_line), (8, 8));
        assert!(empty.replacement.is_empty());
    }

    #[test]
    fn inline_comments_refuse_changed_account_or_head_without_returning_the_page() {
        let query = HostedInlineCommentQuery {
            pull_number: 12,
            head_oid: "a".repeat(40),
            page: 2,
            expected_account_id: Some("45".into()),
        };
        for (initial_account, final_account, final_head, expected_loads) in
            [(46, 46, "a", 0), (45, 46, "a", 1), (45, 45, "b", 1)]
        {
            let mut loads = 0;
            let error = inline_comments_from("team/project", &query, |endpoint| {
                Ok(match endpoint {
                    "user" => json!({"login": "tester", "id": if loads == 0 { initial_account } else { final_account }}),
                    "repos/team/project/pulls/12" => json!({"head": {"sha": if loads == 0 { "a" } else { final_head }.repeat(40)}}),
                    _ if endpoint.contains("/comments?") => { loads += 1; json!([]) }
                    _ => panic!("unexpected endpoint {endpoint}"),
                })
            }).unwrap_err();
            assert_eq!(error.kind, "hostingStale");
            assert_eq!(loads, expected_loads);
        }
    }
    #[test]
    fn only_explicit_public_github_remotes_can_select_an_api_repository() {
        for url in [
            "https://github.com/team/repo.git",
            "git@github.com:team/repo.git",
            "ssh://git@github.com/team/repo",
        ] {
            assert_eq!(github_repository(url).as_deref(), Some("team/repo"));
        }
        for url in [
            "https://github.com.evil/team/repo",
            "https://user:token@github.com/team/repo",
            "https://github.com/team/../secrets",
            "https://github.com/team/repo?x=1",
            "-x",
            "https://gitlab.com/team/repo",
            "https://github.com/./repo",
            "https://github.com/team/repo#x",
        ] {
            assert!(github_repository(url).is_none(), "{url}");
        }
    }
    #[test]
    fn public_api_lists_preserve_states_filter_pull_requests_from_issues_and_build_safe_urls() {
        let data = json!([{"number": 12,"title":"Fix <script>","state":"open","draft":true,"head":{"sha":"a".repeat(40),"ref":"feature"},"user":{"login":"author"},"body":"Original description", "html_url":"javascript:bad"}]);
        let page = parse_page("team/repo", RecordSection::PullRequests, data).unwrap();
        assert_eq!(page.entries[0].url, "https://github.com/team/repo/pull/12");
        assert_eq!(page.entries[0].state, "open · draft");
        assert_eq!(page.entries[0].body, "Original description");
        let issues =
            json!([{"number":1,"pull_request":{}},{"number":2,"title":"Issue","state":"open"}]);
        assert_eq!(
            parse_page("team/repo", RecordSection::Issues, issues)
                .unwrap()
                .entries
                .len(),
            1
        );
        let runs = json!({"workflow_runs":[{"id":99,"display_title":"CI","status":"completed","conclusion":"failure","head_sha":"b".repeat(40),"head_branch":"dev"}]});
        let page = parse_page("team/repo", RecordSection::Workflows, runs).unwrap();
        assert_eq!(page.entries[0].state, "completed · failure");
        assert_eq!(page.entries[0].commit_oid, "b".repeat(40));
        assert!(parse_page("team/repo", RecordSection::Issues, json!({})).is_err());
        assert!(
            parse_page(
                "team/repo",
                RecordSection::Issues,
                json!([{"number":"unsafe"}])
            )
            .is_err()
        );
    }
    fn selection() -> CiRunSelection {
        CiRunSelection {
            repository: "team/repo".into(),
            run_id: "77".into(),
            run_attempt: 2,
            head_oid: "c".repeat(40),
        }
    }
    fn run_json() -> Value {
        json!({"id":77,"run_attempt":2,"head_sha":"c".repeat(40),"name":"CI","status":"completed","conclusion":"cancelled"})
    }
    #[test]
    fn workflow_jobs_pin_the_attempt_surface_failed_steps_and_validate_links() {
        let jobs = json!({"total_count":120,"jobs":[
            {"id":1,"name":"ok","status":"completed","conclusion":"success","run_id":77,"run_attempt":2,"html_url":"https://github.com/team/repo/actions/runs/77/job/1","steps":[]},
            {"id":2,"name":"renderer","status":"completed","conclusion":"failure","head_sha":"c".repeat(40),"html_url":"https://github.com/Team/Repo/actions/runs/77/jobs/2","steps":[
                {"number":2,"name":"test","status":"completed","conclusion":"failure"},
                {"number":1,"name":"setup","status":"completed","conclusion":"success"}]},
            {"id":3,"name":"no steps","status":"completed","conclusion":"timed_out","html_url":"https://evil.example/team/repo/actions/runs/77/job/3"},
            {"id":4,"name":"later","status":"weird","conclusion":"odd","html_url":"https://github.com/team/repo/actions/runs/78/job/4?x=1"}]});
        let mut endpoints = Vec::new();
        let result = load_workflow_jobs_from("team/repo", &selection(), 2, |endpoint| {
            endpoints.push(endpoint.to_owned());
            Ok(if endpoints.len() == 1 {
                run_json()
            } else {
                jobs.clone()
            })
        })
        .unwrap();
        assert_eq!(
            endpoints,
            [
                "repos/team/repo/actions/runs/77/attempts/2",
                "repos/team/repo/actions/runs/77/attempts/2/jobs?per_page=50&page=2",
            ]
        );
        assert_eq!(result.run_conclusion.as_deref(), Some("cancelled"));
        assert_eq!(
            result
                .jobs
                .iter()
                .map(|job| job.id.as_str())
                .collect::<Vec<_>>(),
            ["2", "3", "1", "4"]
        );
        assert_eq!(result.jobs[0].steps[0].name, "setup");
        assert_eq!(
            result.jobs[0].url.as_deref(),
            Some("https://github.com/team/repo/actions/runs/77/job/2")
        );
        assert!(!result.jobs[1].has_step_data);
        assert!(result.jobs[1].url.is_none() && result.jobs[3].url.is_none());
        assert_eq!(result.jobs[3].status, "unknown");
        assert_eq!(result.jobs[3].conclusion.as_deref(), Some("unknown"));
        assert!(result.may_have_more && result.next_page == Some(3));
    }
    #[test]
    fn workflow_jobs_reject_mismatched_identity_and_malformed_data() {
        let fetch_with = |run: Value, jobs: Value| {
            let mut calls = 0;
            load_workflow_jobs_from("team/repo", &selection(), 1, move |_| {
                calls += 1;
                Ok(if calls == 1 {
                    run.clone()
                } else {
                    jobs.clone()
                })
            })
        };
        let empty = json!({"jobs":[]});
        let mut wrong = run_json();
        wrong["run_attempt"] = json!(1);
        assert_eq!(
            fetch_with(wrong, empty.clone()).unwrap_err().kind,
            "hostingStale"
        );
        let mut wrong = run_json();
        wrong["head_sha"] = json!("d".repeat(40));
        assert_eq!(
            fetch_with(wrong, empty.clone()).unwrap_err().kind,
            "hostingStale"
        );
        let page = fetch_with(run_json(), empty.clone()).unwrap();
        assert!(page.jobs.is_empty() && !page.may_have_more);
        for job in [
            json!({"id":1,"run_attempt":1}),
            json!({"id":1,"run_id":78}),
            json!({"id":1,"head_sha":"d".repeat(40)}),
        ] {
            assert_eq!(
                fetch_with(run_json(), json!({"jobs":[job]}))
                    .unwrap_err()
                    .kind,
                "hostingStale"
            );
        }
        for job in [
            json!({"id":"1"}),
            json!({"id":1,"steps":{}}),
            json!({"id":1,"steps":[{"name":"x"}]}),
        ] {
            assert_eq!(
                fetch_with(run_json(), json!({"jobs":[job]}))
                    .unwrap_err()
                    .kind,
                "hostingResponse"
            );
        }
        assert!(fetch_with(run_json(), json!({})).is_err());
    }
    #[test]
    fn workflow_jobs_bound_steps_and_reject_non_canonical_ids() {
        let steps = (1..=150)
            .map(|n| json!({"number":n,"name":"s".repeat(500)}))
            .collect::<Vec<_>>();
        let mut calls = 0;
        let result = load_workflow_jobs_from("team/repo", &selection(), 1, |_| {
            calls += 1;
            Ok(if calls == 1 {
                run_json()
            } else {
                json!({"jobs":[{"id":1,"steps":steps}]})
            })
        })
        .unwrap();
        assert_eq!(result.jobs[0].steps.len(), MAX_STEPS_PER_JOB);
        assert!(result.jobs[0].steps_truncated);
        assert_eq!(result.jobs[0].steps[0].name.chars().count(), MAX_NAME_CHARS);
        for id in ["0", "01", "+1", "1.0", "18446744073709551616", " 1", ""] {
            let mut bad = selection();
            bad.run_id = id.into();
            assert!(
                load_workflow_jobs_from("team/repo", &bad, 1, |_| panic!("no request")).is_err(),
                "{id}"
            );
        }
        assert_eq!(canonical_id("18446744073709551615"), Some(u64::MAX));
    }
    #[test]
    fn workflow_rows_report_a_valid_attempt_only() {
        let runs = json!({"workflow_runs":[
            {"id":1,"status":"completed","run_attempt":3},
            {"id":2,"status":"completed","run_attempt":0},
            {"id":3,"status":"completed"}]});
        let page = parse_page("team/repo", RecordSection::Workflows, runs).unwrap();
        assert_eq!(
            page.entries
                .iter()
                .map(|entry| entry.run_attempt)
                .collect::<Vec<_>>(),
            [Some(3), None, None]
        );
    }
    #[test]
    fn pagination_is_explicit_even_when_issues_filter_out_pull_requests() {
        let items = (1..=50)
            .map(|n| json!({"number":n,"pull_request":{}}))
            .collect::<Vec<_>>();
        let page = parse_page("team/repo", RecordSection::Issues, json!(items)).unwrap();
        assert!(page.may_have_more);
        assert!(page.entries.is_empty());
    }
    #[test]
    fn requests_are_get_only_fixed_host_and_never_run_in_the_repository() {
        let command = api_command("repos/team/repo/pulls?per_page=50");
        let args = command
            .get_args()
            .map(|arg| arg.to_str().unwrap())
            .collect::<Vec<_>>();
        assert_eq!(
            args,
            [
                "api",
                "--hostname",
                "github.com",
                "--method",
                "GET",
                "-H",
                "Accept: application/vnd.github+json",
                "repos/team/repo/pulls?per_page=50",
                "--include"
            ]
        );
        assert_eq!(
            command.get_current_dir(),
            Some(std::env::temp_dir().as_path())
        );
        assert!(
            command
                .get_envs()
                .any(|(key, value)| key == "GH_DEBUG" && value.is_none())
        );
    }
    #[test]
    fn line_targets_require_complete_hunks_and_keep_each_side_separate() {
        use HostedCommentSide::{Left, Right};
        let patch = "@@ -4,3 +4,4 @@ context\n keep\n-old\n+new\n+\n tail\n@@ -12 +13 @@\n-away\n+next\n\\ No newline at end of file";
        let mut file = json!({"patch": patch, "additions": 3, "deletions": 2});
        let targets = comment_lines(&file).unwrap();
        assert_eq!(
            targets
                .iter()
                .map(|line| (line.side, line.line, line.excerpt.as_str()))
                .collect::<Vec<_>>(),
            [
                (Left, 5, "old"),
                (Right, 5, "new"),
                (Right, 6, ""),
                (Left, 12, "away"),
                (Right, 13, "next")
            ]
        );
        for invalid in [
            patch.split("\n@@ -12").next().unwrap(),
            "@@ -4,3 +4,4 @@\n keep\n-old\n+new",
            "@@ -4,2 +4,2 @@\n-old\n+new\n more\n@@ -4 +4,2 @@\n-away\n+next\n+next",
        ] {
            file["patch"] = json!(invalid);
            assert!(comment_lines(&file).is_none());
        }
    }

    #[test]
    fn a_deletion_block_does_not_consume_the_added_line_budget() {
        let patch = format!("@@ -1,101 +1 @@\n{}+new", "-old\n".repeat(101));
        let lines =
            comment_lines(&json!({"patch": patch, "additions": 1, "deletions": 101})).unwrap();
        assert_eq!(lines.len(), 101);
        assert_eq!(lines[99].line, 100);
        assert_eq!(lines[100].side, HostedCommentSide::Right);
        assert_eq!(lines[100].line, 1);
    }

    #[test]
    fn review_inspection_withholds_only_results_not_bound_to_the_inspected_head() {
        let oid = "a".repeat(40);
        for unexpected in [json!("b".repeat(40)), Value::Null] {
            for wrong_check in [true, false] {
                let result = load_review_from(
                    "team/repo", 12, &oid, &HostedReviewQuery::default(), |endpoint| {
                        Ok(if endpoint.contains("/check-runs?") {
                            let mut check = json!({"status":"completed","conclusion":"success"});
                            if !wrong_check {
                                check["head_sha"] = json!(oid);
                            } else if !unexpected.is_null() {
                                check["head_sha"] = unexpected.clone();
                            }
                            json!({"check_runs":[{"head_sha":oid,"name":"first"},check]})
                        } else if endpoint.contains("/status?") {
                            let mut status = json!({"state":"success","statuses":[{"context":"build","state":"success"}]});
                            if wrong_check {
                                status["sha"] = json!(oid);
                            } else if !unexpected.is_null() {
                                status["sha"] = unexpected.clone();
                            }
                            status
                        } else if endpoint.contains('?') {
                            json!([])
                        } else {
                            json!({"head":{"sha":oid}})
                        })
                    },
                ).unwrap();
                assert_eq!(result.sections.checks, !wrong_check);
                assert_eq!(result.sections.statuses, wrong_check);
                assert_eq!(result.checks.is_empty(), wrong_check);
                assert_eq!(result.legacy_state.is_some(), wrong_check);
                assert_eq!(result.legacy_statuses.is_empty(), !wrong_check);
                assert!(result.sections.files && result.sections.reviews);
                assert_eq!(result.warnings.len(), 1);
                assert!(result.warnings[0].contains("head commit"));
            }
        }
    }

    #[test]
    fn matching_check_names_do_not_collapse_conflicting_suites_on_one_head() {
        let oid = "a".repeat(40);
        let review = load_review_from(
            "team/repo", 12, &oid, &HostedReviewQuery::default(), |endpoint| {
                Ok(if endpoint.contains("/check-runs?") {
                    json!({"check_runs": [
                        {"id": 42, "check_suite": {"id": 8}, "name": "build", "head_sha": oid,
                         "status": "completed", "conclusion": "failure", "started_at": "2026-11-30T12:00:00Z"},
                        {"id": 41, "check_suite": {"id": 7}, "name": "build", "head_sha": oid,
                         "status": "completed", "conclusion": "success"},
                        {"id": null, "check_suite": null, "name": "build", "head_sha": oid, "status": "queued"}
                    ]})
                } else if endpoint.contains("/status?") {
                    json!({"sha": oid, "state": "pending", "statuses": []})
                } else if endpoint.contains('?') {
                    json!([])
                } else {
                    json!({"head": {"sha": oid}})
                })
            },
        ).unwrap();
        assert_eq!(review.checks.len(), 3);
        assert_eq!(review.checks[0].state, "completed · failure");
        assert_eq!(
            review.checks[0].body,
            "Check #42 · Suite #8 · Started 2026-11-30T12:00:00Z"
        );
        assert_eq!(review.checks[1].state, "completed · success");
        assert_eq!(review.checks[1].body, "Check #41 · Suite #7");
        assert!(review.checks[2].body.is_empty());
    }

    #[test]
    fn review_inspection_captures_commit_scoped_checks_and_marks_incomplete_provider_patches() {
        let oid = "a".repeat(40);
        let mut endpoints = Vec::new();
        let review = load_review_from("team/repo", 12, &oid, &HostedReviewQuery::default(), |endpoint| {
            endpoints.push(endpoint.to_owned());
            Ok(if endpoint.contains("/files?") { json!([{"filename":"unsafe/../name","status":"modified","additions":1,"deletions":2}]) }
            else if endpoint.contains("/reviews?") { json!([
                {"user":{"login":"reviewer"},"state":"CHANGES_REQUESTED","body":"Please test this","commit_id":"B".repeat(40)},
                {"user":{"login":"other"},"state":"APPROVED","commit_id":"not a commit"},
                {"user":{"login":"reviewer"},"state":"COMMENTED"}
            ]) }
            else if endpoint.contains("/check-runs?") { json!({"check_runs":[{"name":"test","head_sha":oid,"status":"completed","conclusion":"failure"}]}) }
            else { json!({"head":{"sha":oid,"ref":"feature"},"base":{"ref":"main"},"changed_files":60}) })
        }).unwrap();
        assert_eq!(review.head_oid, oid);
        assert_eq!(review.head_branch, "feature");
        assert_eq!(review.base_branch, "main");
        assert!(review.files_may_have_more);
        assert!(review.files[0].patch.is_none());
        assert_eq!(review.reviews[0].state, "CHANGES_REQUESTED");
        assert_eq!(review.reviews[0].commit_oid, "b".repeat(40));
        assert!(review.reviews[1].commit_oid.is_empty());
        assert!(review.reviews[2].commit_oid.is_empty());
        assert!(review.current_reviews[0].commit_oid.is_empty());
        assert_eq!(review.current_reviews[1].commit_oid, "b".repeat(40));
        assert_eq!(review.checks[0].state, "completed · failure");
        assert_eq!(endpoints.len(), 6);
        assert!(endpoints[3].contains(&format!("commits/{oid}/check-runs")));
        assert!(
            load_review_from(
                "team/repo",
                12,
                &oid,
                &HostedReviewQuery::default(),
                |_| Ok(json!({"head":{"sha":"b".repeat(40)}}))
            )
            .is_err()
        );
        let mut calls = 0;
        assert!(
            load_review_from("team/repo", 12, &oid, &HostedReviewQuery::default(), |endpoint| {
                calls += 1;
                Ok(if endpoint.contains("check-runs") {
                    json!({"check_runs":[]})
                } else if endpoint.contains('?') {
                    json!([])
                } else {
                    json!({"head":{"sha":if calls == 6 { "b".repeat(40) } else { oid.clone() }}})
                })
            })
            .is_err()
        );
    }

    #[cfg(unix)]
    #[test]
    fn owned_cli_responses_reject_failures_truncation_and_cancellation_without_leaking_diagnostics()
    {
        fn owned(script: &str) -> Command {
            let mut command = Command::new("/bin/sh");
            command
                .args(["-c", script])
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
            configure_process_tree(&mut command);
            command
        }
        let token = CancellationToken::default();
        assert_eq!(
            request_command(owned("printf '[]'"), &token).unwrap(),
            json!([])
        );
        let error =
            request_command(owned("printf 'secret-token' >&2; exit 1"), &token).unwrap_err();
        assert_eq!(error.kind, "hostingUnavailable");
        assert!(!error.message.contains("secret-token"));
        assert!(request_command(owned("printf 'invalid-json'"), &token).is_err());
        let large = format!("head -c {} /dev/zero", OUTPUT_LIMIT + 1);
        assert_eq!(
            request_command(owned(&large), &token).unwrap_err().kind,
            "hostingLimit"
        );
        token.cancel();
        assert_eq!(
            request_command(owned("sleep 30"), &token).unwrap_err().kind,
            "operationCancelled"
        );
    }
    #[test]
    fn paging_and_state_are_explicit_and_invalid_pages_refuse_before_repository_or_network_access()
    {
        let query = HostingQuery {
            page: 2,
            state: HostingState::Closed,
            branch: None,
        };
        let endpoint = list_endpoint("team/repo", RecordSection::PullRequests, &query).unwrap();
        assert!(endpoint.contains("state=closed") && endpoint.ends_with("page=2"));
        let query = HostingQuery {
            page: 3,
            state: HostingState::All,
            branch: None,
        };
        assert!(
            list_endpoint("team/repo", RecordSection::Issues, &query)
                .unwrap()
                .contains("state=all")
        );
        assert!(
            list_endpoint("team/repo", RecordSection::Workflows, &query)
                .unwrap()
                .ends_with("page=3")
        );
        let token = CancellationToken::default();
        let path = Path::new("/not-an-open-repository");
        assert_eq!(
            load_hosting_page(
                path,
                "origin",
                HostingSection::Issues,
                &HostingQuery {
                    page: 0,
                    state: HostingState::Open,
                    branch: None,
                },
                &token
            )
            .unwrap_err()
            .kind,
            "hostingRequest"
        );
        assert_eq!(
            load_hosted_review(
                path,
                "origin",
                1,
                &"a".repeat(40),
                &HostedReviewQuery {
                    files_page: 0,
                    ..HostedReviewQuery::default()
                },
                &token
            )
            .unwrap_err()
            .kind,
            "hostingRequest"
        );
        let defaults: HostingQuery = serde_json::from_value(json!({})).unwrap();
        assert_eq!(defaults.page, 1);
        assert!(serde_json::from_value::<HostingQuery>(json!({"state":"private"})).is_err());
        assert!(
            serde_json::from_value::<HostedReviewQuery>(json!({"execute":"unexpected"})).is_err()
        );
    }

    #[test]
    fn latest_decisions_read_all_pages_without_treating_comments_or_pending_reviews_as_decisions() {
        let oid = "a".repeat(40);
        let mut first = (0..47)
            .map(|n| json!({"user":{"login":format!("commenter-{n}")},"state":"COMMENTED"}))
            .collect::<Vec<_>>();
        first.extend([json!({"user":{"login":"Alice"},"state":"CHANGES_REQUESTED","commit_id":"b".repeat(40)}),json!({"user":{"login":"bob"},"state":"APPROVED","commit_id":oid}),json!({"user":{"login":"carol"},"state":"APPROVED","commit_id":oid})]);
        let second = json!([{"user":{"login":"alice"},"state":"APPROVED","commit_id":oid,"submitted_at":"2026-10-31T00:00:00Z"},{"user":{"login":"bob"},"state":"COMMENTED"},{"user":{"login":"carol"},"state":"DISMISSED"},{"user":{"login":"pending-only"},"state":"PENDING"}]);
        let query = HostedReviewQuery {
            reviews_page: 2,
            files_page: 2,
            ..HostedReviewQuery::default()
        };
        let mut review_pages = Vec::new();
        let result=load_review_from("team/repo",12,&oid,&query,|endpoint| {
            Ok(if endpoint.contains("/reviews?") { review_pages.push(endpoint.to_owned()); if endpoint.ends_with("page=1") { json!(first) } else { second.clone() } }
            else if endpoint.contains("/files?") { assert!(endpoint.ends_with("page=2")); json!([{"filename":"second-page.txt","status":"added"}]) }
            else if endpoint.contains("/check-runs?") { json!({"check_runs":[]}) }
            else if endpoint.contains("/status?") { json!({"sha":oid,"state":"failure","statuses":[{"context":"external-ci","state":"failure","description":"Build failed"}]}) }
            else { json!({"head":{"sha":oid,"ref":"feature"},"base":{"ref":"main"},"changed_files":51}) })
        }).unwrap();
        assert_eq!(review_pages.len(), 2);
        assert_eq!(result.reviews.len(), 4);
        assert_eq!(result.current_reviews.len(), 3);
        assert_eq!(
            result
                .current_reviews
                .iter()
                .map(|r| (r.name.as_str(), r.state.as_str()))
                .collect::<Vec<_>>(),
            [
                ("alice", "APPROVED"),
                ("bob", "APPROVED"),
                ("carol", "DISMISSED")
            ]
        );
        assert_eq!(result.current_reviews[0].commit_oid, oid);
        assert_eq!(result.reviews[0].commit_oid, oid);
        assert_eq!(result.legacy_state.as_deref(), Some("failure"));
        assert_eq!(result.legacy_statuses[0].name, "external-ci");
        assert_eq!(result.files[0].path, "second-page.txt");
        assert!(!result.files_may_have_more);
        assert!(
            result.sections.files
                && result.sections.reviews
                && result.sections.checks
                && result.sections.statuses
        );
        assert!(result.warnings.is_empty());
    }

    #[test]
    fn unavailable_check_sections_remain_unknown_without_discarding_accessible_review_files() {
        let oid = "a".repeat(40);
        let result = load_review_from(
            "team/repo",
            12,
            &oid,
            &HostedReviewQuery::default(),
            |endpoint| {
                if endpoint.contains("/check-runs?") || endpoint.contains("/status?") {
                    return Err(AppError::new(
                        "hostingUnavailable",
                        "sensitive diagnostic",
                        None,
                    ));
                }
                Ok(if endpoint.contains("/files?") {
                    json!([{"filename":"available.txt"}])
                } else if endpoint.contains("/reviews?") {
                    json!([])
                } else {
                    json!({"head":{"sha":oid}})
                })
            },
        )
        .unwrap();
        assert!(result.sections.files && result.sections.reviews);
        assert!(!result.sections.checks && !result.sections.statuses);
        assert!(result.legacy_state.is_none());
        assert!(result.checks.is_empty());
        assert_eq!(result.warnings.len(), 2);
        assert!(!result.warnings.join(" ").contains("sensitive"));
        let cancelled = load_review_from(
            "team/repo",
            12,
            &oid,
            &HostedReviewQuery::default(),
            |endpoint| {
                if endpoint.contains("/reviews?") {
                    return Err(AppError::new("operationCancelled", "cancelled", None));
                }
                Ok(if endpoint.contains("/files?") {
                    json!([])
                } else {
                    json!({"head":{"sha":oid}})
                })
            },
        )
        .unwrap_err();
        assert_eq!(cancelled.kind, "operationCancelled");
    }

    fn scratch_repository(url: &str) -> std::path::PathBuf {
        static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let path = std::env::temp_dir().join(format!(
            "git-khronos-jobs-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        ));
        let git = |args: &[&str]| {
            let output = Command::new("git")
                .arg("-C")
                .arg(&path)
                .args(args)
                .output()
                .unwrap();
            assert!(output.status.success(), "{args:?}");
        };
        std::fs::create_dir_all(&path).unwrap();
        git(&["init", "-q"]);
        git(&["remote", "add", "origin", url]);
        path
    }
    #[test]
    fn workflow_branch_filter_is_encoded_and_refused_outside_workflows() {
        let query = |branch: &str| HostingQuery {
            branch: Some(branch.into()),
            ..HostingQuery::default()
        };
        let endpoint = list_endpoint(
            "team/repo",
            RecordSection::Workflows,
            &query("feat/a b&x=1#é"),
        )
        .unwrap();
        assert!(
            endpoint.ends_with("&branch=feat%2Fa%20b%26x%3D1%23%C3%A9"),
            "{endpoint}"
        );
        assert!(
            list_endpoint(
                "team/repo",
                RecordSection::Workflows,
                &HostingQuery::default()
            )
            .unwrap()
            .ends_with("page=1")
        );
        for bad in ["", "a\nb", &"x".repeat(256)] {
            assert!(list_endpoint("team/repo", RecordSection::Workflows, &query(bad)).is_err());
        }
        assert!(list_endpoint("team/repo", RecordSection::Issues, &query("main")).is_err());
    }
    #[test]
    fn the_hosting_page_command_refuses_workflow_runs() {
        assert!(serde_json::from_str::<HostingSection>("\"workflows\"").is_err());
    }
    #[test]
    fn workflow_jobs_refuse_invalid_requests_before_repository_or_network_access() {
        let path = Path::new("/not-an-open-repository");
        let token = CancellationToken::default();
        let mut cases = Vec::new();
        for page in [0, MAX_JOB_PAGE + 1] {
            cases.push((selection(), page));
        }
        for attempt in [0, MAX_RUN_ATTEMPT as u32 + 1] {
            cases.push((
                CiRunSelection {
                    run_attempt: attempt,
                    ..selection()
                },
                1,
            ));
        }
        for oid in ["", "xyz", &"c".repeat(39)] {
            cases.push((
                CiRunSelection {
                    head_oid: oid.into(),
                    ..selection()
                },
                1,
            ));
        }
        for (selected, page) in cases {
            assert_eq!(
                load_hosted_workflow_jobs(path, "origin", &selected, page, &token)
                    .unwrap_err()
                    .kind,
                "hostingRequest"
            );
        }
    }
    #[test]
    fn workflow_jobs_detect_a_remote_that_differs_or_changes_during_the_read() {
        let repository = scratch_repository("https://github.com/team/repo.git");
        let mut calls = 0;
        let ok = load_workflow_jobs_for_remote(&repository, "origin", &selection(), 1, |_| {
            calls += 1;
            Ok(if calls == 1 {
                run_json()
            } else {
                json!({"jobs":[]})
            })
        });
        assert!(ok.is_ok());
        let mut selected = selection();
        selected.repository = "other/repo".into();
        let mut requested = false;
        let error = load_workflow_jobs_for_remote(&repository, "origin", &selected, 1, |_| {
            requested = true;
            Ok(json!({}))
        })
        .unwrap_err();
        assert!(error.kind == "hostingStale" && !requested);
        let mut calls = 0;
        let error = load_workflow_jobs_for_remote(&repository, "origin", &selection(), 1, |_| {
            calls += 1;
            if calls == 2 {
                let output = Command::new("git")
                    .arg("-C")
                    .arg(&repository)
                    .args([
                        "remote",
                        "set-url",
                        "origin",
                        "https://github.com/other/project.git",
                    ])
                    .output()
                    .unwrap();
                assert!(output.status.success());
            }
            Ok(if calls == 1 {
                run_json()
            } else {
                json!({"jobs":[]})
            })
        })
        .unwrap_err();
        assert_eq!(error.kind, "hostingStale");
        let _ = std::fs::remove_dir_all(&repository);
    }
    #[test]
    fn workflow_jobs_cap_a_page_and_keep_attempts_and_reads_separate() {
        let many = (1..=60)
            .map(|id| json!({"id":id,"name":"job","status":"completed","conclusion":"success"}))
            .collect::<Vec<_>>();
        let mut calls = 0;
        let result = load_workflow_jobs_from("team/repo", &selection(), 1, |_| {
            calls += 1;
            Ok(if calls == 1 {
                run_json()
            } else {
                json!({"jobs":many})
            })
        })
        .unwrap();
        assert_eq!(result.jobs.len(), LIMIT);
        assert!(result.may_have_more && result.next_page == Some(2));
        let mut endpoints = Vec::new();
        for attempt in [1_u32, 2] {
            let selected = CiRunSelection {
                run_attempt: attempt,
                ..selection()
            };
            let mut run = run_json();
            run["run_attempt"] = json!(attempt);
            run["conclusion"] = json!(if attempt == 1 { "failure" } else { "cancelled" });
            let mut calls = 0;
            let loaded = load_workflow_jobs_from("team/repo", &selected, 1, |endpoint| {
                endpoints.push(endpoint.to_owned());
                calls += 1;
                Ok(if calls == 1 {
                    run.clone()
                } else {
                    json!({"jobs":[{"id":attempt,"name":format!("attempt-{attempt}")}]})
                })
            })
            .unwrap();
            assert_eq!(loaded.run_attempt, attempt);
            assert_eq!(loaded.jobs[0].name, format!("attempt-{attempt}"));
            assert_eq!(
                loaded.run_conclusion.as_deref(),
                Some(if attempt == 1 { "failure" } else { "cancelled" })
            );
        }
        assert!(endpoints.iter().all(|endpoint| {
            endpoint.starts_with("repos/team/repo/actions/runs/77/attempts/")
                && !endpoint.contains("logs")
                && !endpoint.contains("rerun")
                && !endpoint.contains("cancel")
        }));
        let cancelled = load_workflow_jobs_from("team/repo", &selection(), 1, |_| {
            Err(AppError::new("operationCancelled", "cancelled", None))
        })
        .unwrap_err();
        assert_eq!(cancelled.kind, "operationCancelled");
    }
}
