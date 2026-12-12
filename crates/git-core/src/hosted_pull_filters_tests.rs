use super::*;
use serde_json::json;
use std::collections::BTreeMap;

const REPO: &str = "owned/fixture";
const ID: u64 = 9007199254740993;

struct Fixture {
    account: u64,
    repo_id: u64,
    rows: BTreeMap<u32, Value>,
    called: Vec<String>,
}

impl Fixture {
    fn new() -> Self {
        Self {
            account: ID + 1,
            repo_id: ID,
            rows: BTreeMap::new(),
            called: Vec::new(),
        }
    }
}

impl Transport for Fixture {
    fn get(&mut self, route: &str) -> Result<Value, AppError> {
        self.called.push(route.to_owned());
        if route == "user" {
            return Ok(json!({"login": "owned-reader", "id":self.account}));
        }
        if route == "repos/owned/fixture" {
            return Ok(json!({"full_name":"Owned/Fixture","id":self.repo_id}));
        }
        let page = route.strip_prefix("repos/owned/fixture/pulls?state=open&sort=created&direction=desc&per_page=25&page=")
            .or_else(|| route.strip_prefix("repos/owned/fixture/pulls?state=closed&sort=created&direction=desc&per_page=25&page="))
            .and_then(|page| page.parse().ok()).unwrap_or_else(|| panic!("unexpected GET {route}"));
        Ok(self.rows.get(&page).cloned().unwrap_or_else(|| json!([])))
    }

    fn write(&mut self, method: &'static str, route: &str, _: &Value) -> Result<Value, AppError> {
        panic!("filtered pull requests must not dispatch {method} {route}")
    }
}

fn row(number: u32, author: &str, head: &str, base: &str, state: &str, body: &str) -> Value {
    json!({
        "number":number, "user":{"login":author}, "head":{"ref":head,"sha":"a".repeat(40)},
        "base":{"ref":base,"repo":{"id":ID,"full_name":"Owned/Fixture"}},
        "title":"An owned pull request", "state":state, "body":body,
        "html_url":"https://unrelated.invalid/"
    })
}

fn rule(value: &str, exclude: bool) -> Option<HostedPullMatch> {
    Some(HostedPullMatch {
        value: value.into(),
        exclude,
    })
}

fn filters() -> HostedPullFilters {
    HostedPullFilters {
        text: "réSuMé".into(),
        author: rule("bot-service[bot]", false),
        head: rule("feature/review", true),
        base: rule("release/base", false),
    }
}

fn query(
    page: u32,
    state: HostingState,
    scope: Option<HostedPullFilterScope>,
) -> HostedPullFilterQuery {
    HostedPullFilterQuery {
        page,
        state,
        scope,
        filters: filters(),
    }
}

#[test]
fn hosted_pull_filters_bind_scope_and_continue_after_an_empty_candidates_page() {
    let mut fixture = Fixture::new();
    fixture.rows.insert(
        1,
        Value::Array(
            (1..=25)
                .map(|id| {
                    row(
                        id,
                        "bot-service[bot]",
                        "feature/review",
                        "release/base",
                        "open",
                        "RÉSUMÉ",
                    )
                })
                .collect(),
        ),
    );
    fixture.rows.insert(
        2,
        json!([
            row(
                26,
                "Bot-Service[bot]",
                "feature/review-extra",
                "release/base",
                "open",
                "RÉSUMÉ"
            ),
            row(
                27,
                "Bot-Service[bot]",
                "feature/review",
                "release/base",
                "open",
                "RÉSUMÉ"
            ),
            row(
                28,
                "Bot-Service[bot]",
                "feature/review-extra",
                "Release/base",
                "open",
                "RÉSUMÉ"
            ),
            row(
                29,
                "Bot-Service[bot]",
                "feature/review-extra",
                "release/base",
                "closed",
                "RÉSUMÉ"
            ),
            row(
                30,
                "Bot-Service[bot]",
                "feature/review-extra",
                "release/base",
                "open",
                "other"
            ),
            row(
                31,
                "Bot-Service-extra[bot]",
                "feature/review-extra",
                "release/base",
                "open",
                "RÉSUMÉ"
            ),
        ]),
    );
    let first = load_with(REPO, query(1, HostingState::Open, None), &mut fixture).unwrap();
    assert!(first.page.entries.is_empty() && first.page.may_have_more);
    assert_eq!(first.page.next_page, Some(2));
    assert_eq!(first.account, "owned-reader");
    assert_eq!(first.scope.account_id, (ID + 1).to_string());
    let second = load_with(
        REPO,
        query(2, HostingState::Open, Some(first.scope)),
        &mut fixture,
    )
    .unwrap();
    assert_eq!(second.page.page, 2);
    assert_eq!(second.page.next_page, None);
    assert_eq!(second.page.entries.len(), 1);
    assert_eq!(second.page.entries[0].number, "26");
    assert_eq!(
        second.page.entries[0].url,
        "https://github.com/owned/fixture/pull/26"
    );
    assert_eq!(fixture.called.len(), 6);
}

#[test]
fn hosted_pull_filters_inclusions_are_exact_and_exclusions_do_not_remove_prefix_matches() {
    let mut fixture = Fixture::new();
    fixture.rows.insert(
        1,
        json!([
            row(1, "Bot-Service[bot]", "topic", "base", "closed", "x"),
            row(
                2,
                "Bot-Service[bot]-extra",
                "topic",
                "base-alternate",
                "closed",
                "x"
            ),
            row(
                3,
                "somebody",
                "topic-extra",
                "base-alternate",
                "closed",
                "x"
            ),
            row(4, "somebody", "topic", "base-alternate", "open", "x"),
            row(5, "somebody", "topic", "base-alternate", "closed", "x"),
        ]),
    );
    let mut request = query(1, HostingState::Closed, None);
    request.filters = HostedPullFilters {
        text: String::new(),
        author: rule("bot-service[bot]", true),
        head: rule("topic", false),
        base: rule("base", true),
    };
    let found = load_with(REPO, request, &mut fixture).unwrap();
    assert_eq!(
        found
            .page
            .entries
            .into_iter()
            .map(|item| item.number)
            .collect::<Vec<_>>(),
        ["2", "5"]
    );
}

#[test]
fn hosted_pull_filters_refuse_cross_scope_paging_before_loading_records() {
    let mut fixture = Fixture::new();
    let first = load_with(REPO, query(1, HostingState::Open, None), &mut fixture).unwrap();
    fixture.called.clear();
    assert_eq!(
        load_with(REPO, query(2, HostingState::Open, None), &mut fixture)
            .unwrap_err()
            .kind,
        "hostingRequest"
    );
    assert_eq!(
        load_with(
            REPO,
            query(2, HostingState::Closed, Some(first.scope.clone())),
            &mut fixture
        )
        .unwrap_err()
        .kind,
        "hostingStale"
    );
    assert_eq!(
        load_with(
            "other/fixture",
            query(2, HostingState::Open, Some(first.scope.clone())),
            &mut fixture
        )
        .unwrap_err()
        .kind,
        "hostingStale"
    );
    let mut changed_filter = query(2, HostingState::Open, Some(first.scope.clone()));
    changed_filter.filters.head = rule("topic", false);
    assert_eq!(
        load_with(REPO, changed_filter, &mut fixture)
            .unwrap_err()
            .kind,
        "hostingStale"
    );
    assert!(fixture.called.is_empty());
    fixture.account += 1;
    assert_eq!(
        load_with(
            REPO,
            query(2, HostingState::Open, Some(first.scope.clone())),
            &mut fixture
        )
        .unwrap_err()
        .kind,
        "hostingStale"
    );
    assert_eq!(fixture.called, ["user"]);
    fixture.account -= 1;
    fixture.repo_id += 1;
    fixture.called.clear();
    assert_eq!(
        load_with(
            REPO,
            query(2, HostingState::Open, Some(first.scope)),
            &mut fixture
        )
        .unwrap_err()
        .kind,
        "hostingStale"
    );
    assert_eq!(fixture.called, ["user", "repos/owned/fixture"]);
}

#[test]
fn hosted_pull_filters_validate_provider_row_repository_and_never_report_invalid_rows() {
    let mut fixture = Fixture::new();
    let mut item = row(1, "owned-reader", "head", "base", "open", "RÉSUMÉ");
    item["base"]["repo"]["id"] = json!(ID + 1);
    fixture.rows.insert(1, json!([item]));
    assert_eq!(
        load_with(REPO, query(1, HostingState::Open, None), &mut fixture)
            .unwrap_err()
            .kind,
        "hostingResponse"
    );
}
