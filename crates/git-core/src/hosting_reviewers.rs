//! Repository-scoped GitHub review requests. The provider owns reviewer
//! eligibility; the app never searches across organizations or adds access.
use super::*;
use hosting_writes::{CliTransport, Transport, positive_id};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

const PAGE_SIZE: usize = 30;
const MAX_PAGE: u32 = 20;
const MAX_RECIPIENTS: usize = 15;
const MAX_REQUESTED: usize = 500;

#[derive(
    Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Deserialize, Serialize, specta::Type,
)]
#[serde(rename_all = "camelCase")]
pub enum HostedReviewerKind {
    User,
    Team,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedReviewerSelection {
    pub kind: HostedReviewerKind,
    pub id: String,
    /// Provider login for users and slug for teams. Never used as an API path.
    pub name: String,
    pub page: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedReviewerQuery {
    pub number: u32,
    pub expected_head_oid: String,
    pub expected_account_id: Option<String>,
    pub expected_repository: String,
    pub expected_repository_id: Option<String>,
    pub kind: HostedReviewerKind,
    pub page: u32,
}

#[derive(Clone, Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedReviewerPage {
    pub repository: String,
    pub repository_id: String,
    pub account: String,
    pub account_id: String,
    pub number: u32,
    pub head_oid: String,
    pub candidates: Vec<HostedReviewerSelection>,
    pub next_page: Option<u32>,
    pub truncated: bool,
}

#[derive(Clone, Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedReviewerOutcome {
    pub requested: Vec<HostedReviewerSelection>,
    pub not_confirmed: Vec<HostedReviewerSelection>,
    pub acknowledged: bool,
}

fn refused(reason: &str) -> AppError {
    AppError::new("hostingWriteRefused", reason, None)
}

fn listing_changed() -> AppError {
    refused(
        "The account, pull request or eligible reviewers changed. Reload before preparing another request.",
    )
}

fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 100
        && name.as_bytes()[0].is_ascii_alphanumeric()
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'[' | b']'))
}

fn provider_id(record: &Value) -> Option<String> {
    record["id"]
        .as_u64()
        .filter(|id| *id != 0)
        .map(|id| id.to_string())
}

fn name_key(kind: HostedReviewerKind) -> &'static str {
    match kind {
        HostedReviewerKind::User => "login",
        HostedReviewerKind::Team => "slug",
    }
}

fn reviewer(
    record: &Value,
    kind: HostedReviewerKind,
    page: u32,
) -> Option<HostedReviewerSelection> {
    let name = record[name_key(kind)]
        .as_str()
        .filter(|name| valid_name(name))?;
    Some(HostedReviewerSelection {
        kind,
        id: provider_id(record)?,
        name: name.into(),
        page,
    })
}

fn write_access(record: &Value, kind: HostedReviewerKind) -> bool {
    match kind {
        HostedReviewerKind::User => ["push", "maintain", "admin"]
            .iter()
            .any(|key| record["permissions"][*key].as_bool() == Some(true)),
        HostedReviewerKind::Team => matches!(
            record["permission"].as_str(),
            Some("push" | "maintain" | "admin")
        ),
    }
}

fn candidates(
    transport: &mut impl Transport,
    repository: &str,
    kind: HostedReviewerKind,
    page: u32,
) -> Result<(usize, Vec<HostedReviewerSelection>), AppError> {
    let resource = match kind {
        HostedReviewerKind::User => "collaborators",
        HostedReviewerKind::Team => "teams",
    };
    let value = transport.get(&format!(
        "repos/{repository}/{resource}?per_page={PAGE_SIZE}&page={page}"
    ))?;
    let records = value
        .as_array()
        .filter(|records| records.len() <= PAGE_SIZE)
        .ok_or_else(|| refused("GitHub did not return a bounded reviewer list."))?;
    let mut ids = BTreeSet::new();
    let mut eligible = Vec::new();
    for record in records.iter().filter(|record| write_access(record, kind)) {
        let candidate = reviewer(record, kind, page).ok_or_else(listing_changed)?;
        if !ids.insert(candidate.id.clone()) {
            return Err(listing_changed());
        }
        eligible.push(candidate);
    }
    Ok((records.len(), eligible))
}

fn requested(
    transport: &mut impl Transport,
    endpoint: &str,
) -> Result<BTreeSet<(HostedReviewerKind, String, String)>, AppError> {
    let result = transport.get(endpoint)?;
    let mut keys = BTreeSet::new();
    for (field, kind) in [
        ("users", HostedReviewerKind::User),
        ("teams", HostedReviewerKind::Team),
    ] {
        let records = result[field]
            .as_array()
            .filter(|records| records.len() <= MAX_REQUESTED)
            .ok_or_else(|| refused("GitHub did not return a bounded requested-reviewer list."))?;
        for record in records {
            let item = reviewer(record, kind, 0).ok_or_else(listing_changed)?;
            if !keys.insert(key(&item)) {
                return Err(listing_changed());
            }
        }
    }
    Ok(keys)
}

fn key(candidate: &HostedReviewerSelection) -> (HostedReviewerKind, String, String) {
    (
        candidate.kind,
        candidate.id.clone(),
        candidate.name.to_ascii_lowercase(),
    )
}

fn validate_pull(
    value: &Value,
    repository: &str,
    number: u32,
    head: &str,
) -> Result<String, AppError> {
    if value["number"].as_u64() != Some(u64::from(number))
        || value["state"].as_str() != Some("open")
        || value["merged"].as_bool() == Some(true)
        || value["head"]["sha"].as_str() != Some(head)
        || !value["base"]["repo"]["full_name"]
            .as_str()
            .is_some_and(|name| name.eq_ignore_ascii_case(repository))
    {
        return Err(listing_changed());
    }
    provider_id(&value["user"]).ok_or_else(listing_changed)
}

pub(super) fn validate_scope(
    number: u32,
    head: &str,
    expected_account: Option<&str>,
) -> Result<(), AppError> {
    if number == 0 || expected_account.is_some_and(|id| !positive_id(id)) {
        return Err(listing_changed());
    }
    validate_commit_oid(head)
}

pub(super) fn validate_selection(selection: &[HostedReviewerSelection]) -> Result<(), AppError> {
    let mut ids = BTreeSet::new();
    let mut names = BTreeSet::new();
    if selection.is_empty()
        || selection.len() > MAX_RECIPIENTS
        || selection.iter().any(|item| {
            !(1..=MAX_PAGE).contains(&item.page)
                || !positive_id(&item.id)
                || !valid_name(&item.name)
                || !ids.insert((item.kind, &item.id))
                || !names.insert((item.kind, item.name.to_ascii_lowercase()))
        })
    {
        return Err(refused(
            "Select between one and fifteen distinct repository reviewers.",
        ));
    }
    Ok(())
}

pub fn load_hosted_reviewer_page(
    path: &Path,
    remote: &str,
    query: HostedReviewerQuery,
    cancellation: &CancellationToken,
) -> Result<HostedReviewerPage, AppError> {
    validate_scope(
        query.number,
        &query.expected_head_oid,
        query.expected_account_id.as_deref(),
    )?;
    if !(1..=MAX_PAGE).contains(&query.page)
        || (query.page > 1
            && (query.expected_account_id.is_none() || query.expected_repository_id.is_none()))
        || query
            .expected_repository_id
            .as_deref()
            .is_some_and(|id| !positive_id(id))
    {
        return Err(listing_changed());
    }
    let repository = hosting::repository_for_remote(path, remote)?;
    if !repository.eq_ignore_ascii_case(&query.expected_repository) {
        return Err(listing_changed());
    }
    let result = load_page_with(&repository, query, &mut CliTransport::new(cancellation)?)?;
    if hosting::repository_for_remote(path, remote)? != repository {
        return Err(listing_changed());
    }
    Ok(result)
}

fn load_page_with(
    repository: &str,
    query: HostedReviewerQuery,
    transport: &mut impl Transport,
) -> Result<HostedReviewerPage, AppError> {
    let actor = transport.get("user")?;
    let account_id = provider_id(&actor).ok_or_else(listing_changed)?;
    let account = actor["login"]
        .as_str()
        .filter(|name| valid_name(name))
        .ok_or_else(listing_changed)?
        .to_owned();
    if query
        .expected_account_id
        .as_ref()
        .is_some_and(|expected| expected != &account_id)
    {
        return Err(listing_changed());
    }
    let pull_endpoint = format!("repos/{repository}/pulls/{}", query.number);
    let pull = transport.get(&pull_endpoint)?;
    let author = validate_pull(&pull, repository, query.number, &query.expected_head_oid)?;
    let repository_id = provider_id(&pull["base"]["repo"]).ok_or_else(listing_changed)?;
    if query
        .expected_repository_id
        .as_ref()
        .is_some_and(|id| id != &repository_id)
    {
        return Err(listing_changed());
    }
    let (size, mut candidates) = candidates(transport, repository, query.kind, query.page)?;
    let already = requested(transport, &format!("{pull_endpoint}/requested_reviewers"))?;
    candidates.retain(|candidate| {
        (candidate.kind != HostedReviewerKind::User
            || (candidate.id != author && candidate.id != account_id))
            && !already.contains(&key(candidate))
    });
    let final_pull = transport.get(&pull_endpoint)?;
    if validate_pull(
        &final_pull,
        repository,
        query.number,
        &query.expected_head_oid,
    )? != author
        || provider_id(&final_pull["base"]["repo"]).as_ref() != Some(&repository_id)
    {
        return Err(listing_changed());
    }
    Ok(HostedReviewerPage {
        repository: repository.into(),
        repository_id,
        account,
        account_id,
        number: query.number,
        head_oid: query.expected_head_oid,
        candidates,
        next_page: (size == PAGE_SIZE && query.page < MAX_PAGE).then_some(query.page + 1),
        truncated: size == PAGE_SIZE && query.page == MAX_PAGE,
    })
}

pub(super) struct ReviewerTarget<'a> {
    pub repository: &'a str,
    pub repository_id: &'a str,
    pub number: u32,
    pub head: &'a str,
}

pub(super) fn check_selected(
    transport: &mut impl Transport,
    target: ReviewerTarget<'_>,
    actor: &str,
    pull: &Value,
    selection: &[HostedReviewerSelection],
) -> Result<(), AppError> {
    let ReviewerTarget {
        repository,
        repository_id,
        number,
        head,
    } = target;
    let author = validate_pull(pull, repository, number, head)?;
    if provider_id(&pull["base"]["repo"]).as_deref() != Some(repository_id) {
        return Err(listing_changed());
    }
    let mut pages = BTreeMap::new();
    for item in selection {
        if item.kind == HostedReviewerKind::User && (item.id == actor || item.id == author) {
            return Err(listing_changed());
        }
        let page = (item.kind, item.page);
        if let std::collections::btree_map::Entry::Vacant(slot) = pages.entry(page) {
            slot.insert(candidates(transport, repository, item.kind, item.page)?.1);
        }
        if !pages[&page]
            .iter()
            .any(|candidate| key(candidate) == key(item))
        {
            return Err(listing_changed());
        }
    }
    let already = requested(
        transport,
        &format!("repos/{repository}/pulls/{number}/requested_reviewers"),
    )?;
    if selection.iter().any(|item| already.contains(&key(item))) {
        return Err(listing_changed());
    }
    let final_pull = transport.get(&format!("repos/{repository}/pulls/{number}"))?;
    if validate_pull(&final_pull, repository, number, head)? != author
        || provider_id(&final_pull["base"]["repo"]).as_deref() != Some(repository_id)
    {
        return Err(listing_changed());
    }
    Ok(())
}

pub(super) fn request_once(
    transport: &mut impl Transport,
    repository: &str,
    number: u32,
    head: &str,
    repository_id: &str,
    selection: &[HostedReviewerSelection],
) -> Result<HostedReviewerOutcome, AppError> {
    let pull = format!("repos/{repository}/pulls/{number}");
    let endpoint = format!("{pull}/requested_reviewers");
    let names = |kind| {
        selection
            .iter()
            .filter(|item| item.kind == kind)
            .map(|item| item.name.as_str())
            .collect::<Vec<_>>()
    };
    let payload = json!({"reviewers": names(HostedReviewerKind::User), "team_reviewers": names(HostedReviewerKind::Team)});
    // Even an ambiguous or negative response can leave the provider changed.
    // Reconcile exactly once under the same token; never repeat the POST.
    let acknowledged = transport.write("POST", &endpoint, &payload).is_ok();
    let observed = requested(transport, &endpoint).map_err(|_| outcome_unknown())?;
    let final_pull = transport.get(&pull).map_err(|_| outcome_unknown())?;
    validate_pull(&final_pull, repository, number, head).map_err(|_| outcome_unknown())?;
    if provider_id(&final_pull["base"]["repo"]).as_deref() != Some(repository_id) {
        return Err(outcome_unknown());
    }
    let (requested, not_confirmed) = selection
        .iter()
        .cloned()
        .partition(|item| observed.contains(&key(item)));
    Ok(HostedReviewerOutcome {
        requested,
        not_confirmed,
        acknowledged,
    })
}

fn outcome_unknown() -> AppError {
    AppError::new(
        "hostingWriteUncertain",
        "The requested reviewers could not be reconciled. GitHub may have changed the request.",
        Some(
            "Inspect the current reviewers on GitHub before preparing another request. Nothing is retried automatically.",
        ),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::VecDeque;

    const REPO: &str = "owned/project";
    const PULL: &str = "repos/owned/project/pulls/9";
    const REVIEWERS: &str = "repos/owned/project/pulls/9/requested_reviewers";
    const COLLABORATORS: &str = "repos/owned/project/collaborators?per_page=30&page=1";
    const TEAMS: &str = "repos/owned/project/teams?per_page=30&page=1";
    const HEAD: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

    struct Mock {
        reads: VecDeque<(&'static str, Value)>,
        writes: Vec<(String, Value)>,
        accepted: bool,
    }

    impl Transport for Mock {
        fn get(&mut self, endpoint: &str) -> Result<Value, AppError> {
            let (expected, value) = self.reads.pop_front().expect("only explicit scoped reads");
            assert_eq!(expected, endpoint);
            Ok(value)
        }
        fn write(
            &mut self,
            method: &'static str,
            endpoint: &str,
            payload: &Value,
        ) -> Result<Value, AppError> {
            assert_eq!(method, "POST");
            self.writes.push((endpoint.into(), payload.clone()));
            if self.accepted {
                Ok(json!({}))
            } else {
                Err(outcome_unknown())
            }
        }
    }

    fn mock(reads: Vec<(&'static str, Value)>) -> Mock {
        Mock {
            reads: reads.into(),
            writes: vec![],
            accepted: false,
        }
    }

    fn pull() -> Value {
        json!({"number":9, "state":"open", "head":{"sha":HEAD}, "user":{"id":12},
          "base":{"repo":{"full_name":REPO,"id":191}}})
    }

    fn alice() -> HostedReviewerSelection {
        HostedReviewerSelection {
            kind: HostedReviewerKind::User,
            id: "14".into(),
            name: "alice".into(),
            page: 1,
        }
    }

    fn team() -> HostedReviewerSelection {
        HostedReviewerSelection {
            kind: HostedReviewerKind::Team,
            id: "12".into(),
            name: "desktop-team".into(),
            page: 1,
        }
    }

    #[test]
    fn reviewer_page_uses_only_write_capable_unrequested_recipients_in_the_same_pr() {
        let mut transport = mock(vec![
            ("user", json!({"login":"owned","id":11})),
            (PULL, pull()),
            (
                COLLABORATORS,
                json!([
                    {"login":"owned","id":11,"permissions":{"push":true}},
                    {"login":"author","id":12,"permissions":{"push":true}},
                    {"login":"read-only","id":13,"permissions":{"pull":true}},
                    {"login":"alice","id":14,"permissions":{"push":true}},
                    {"login":"requested","id":15,"permissions":{"maintain":true}},
                ]),
            ),
            (
                REVIEWERS,
                json!({"users":[{"login":"requested","id":15}],"teams":[]}),
            ),
            (PULL, pull()),
        ]);
        let page = load_page_with(
            REPO,
            HostedReviewerQuery {
                number: 9,
                expected_head_oid: HEAD.into(),
                expected_account_id: Some("11".into()),
                expected_repository: REPO.into(),
                expected_repository_id: Some("191".into()),
                kind: HostedReviewerKind::User,
                page: 1,
            },
            &mut transport,
        )
        .unwrap();
        assert_eq!(page.account_id, "11");
        assert_eq!(page.candidates, vec![alice()]);
        assert!(transport.writes.is_empty() && transport.reads.is_empty());

        let mut account_changed = mock(vec![("user", json!({"login":"other","id":98}))]);
        assert!(
            load_page_with(
                REPO,
                HostedReviewerQuery {
                    number: 9,
                    expected_head_oid: HEAD.into(),
                    expected_account_id: Some("11".into()),
                    expected_repository: REPO.into(),
                    expected_repository_id: Some("191".into()),
                    kind: HostedReviewerKind::Team,
                    page: 1
                },
                &mut account_changed
            )
            .is_err()
        );
    }

    #[test]
    fn reviewer_selection_refuses_replaced_ids_or_existing_requests_before_transport() {
        let mut transport = mock(vec![(
            TEAMS,
            json!([{"id":99,"slug":"desktop-team","permission":"push"}]),
        )]);
        assert!(
            check_selected(
                &mut transport,
                ReviewerTarget {
                    repository: REPO,
                    repository_id: "191",
                    number: 9,
                    head: HEAD,
                },
                "11",
                &pull(),
                &[team()]
            )
            .is_err()
        );
        assert!(transport.writes.is_empty());

        let mut transport = mock(vec![
            (
                TEAMS,
                json!([{"id":12,"slug":"desktop-team","permission":"push"}]),
            ),
            (
                REVIEWERS,
                json!({"users":[],"teams":[{"id":12,"slug":"Desktop-Team"}]}),
            ),
        ]);
        assert!(
            check_selected(
                &mut transport,
                ReviewerTarget {
                    repository: REPO,
                    repository_id: "191",
                    number: 9,
                    head: HEAD,
                },
                "11",
                &pull(),
                &[team()]
            )
            .is_err()
        );
        assert!(transport.writes.is_empty() && transport.reads.is_empty());
    }

    #[test]
    fn reviewer_request_reconciles_partial_effect_after_unacknowledged_send_without_retrying() {
        let mut transport = mock(vec![
            (
                REVIEWERS,
                json!({"users":[{"login":"Alice","id":14},{"login":"other","id":77}],"teams":[]}),
            ),
            (PULL, pull()),
        ]);
        let outcome =
            request_once(&mut transport, REPO, 9, HEAD, "191", &[alice(), team()]).unwrap();
        assert_eq!(outcome.requested, vec![alice()]);
        assert_eq!(outcome.not_confirmed, vec![team()]);
        assert!(!outcome.acknowledged);
        assert!(transport.reads.is_empty());
        assert_eq!(
            transport.writes,
            vec![(
                REVIEWERS.into(),
                json!({"reviewers":["alice"],"team_reviewers":["desktop-team"]})
            )]
        );
    }

    #[test]
    fn reviewer_receipt_does_not_confirm_a_replaced_revision_or_guess_an_unreadable_state() {
        let mut newer = pull();
        newer["head"]["sha"] = json!("b".repeat(40));
        let mut moved = mock(vec![
            (
                REVIEWERS,
                json!({"users":[{"login":"alice","id":14}],"teams":[]}),
            ),
            (PULL, newer),
        ]);
        assert_eq!(
            request_once(&mut moved, REPO, 9, HEAD, "191", &[alice()])
                .unwrap_err()
                .kind,
            "hostingWriteUncertain"
        );
        assert_eq!(moved.writes.len(), 1);
        let mut malformed = mock(vec![(REVIEWERS, json!({}))]);
        assert_eq!(
            request_once(&mut malformed, REPO, 9, HEAD, "191", &[alice()])
                .unwrap_err()
                .kind,
            "hostingWriteUncertain"
        );
        assert_eq!(malformed.writes.len(), 1);
    }
}
