use super::*;
use serde_json::json;
use std::collections::VecDeque;

struct Fixture {
    steps: VecDeque<(String, Result<Value, AppError>)>,
    reads: usize,
}

impl Fixture {
    fn new(steps: Vec<(&str, Value)>) -> Self {
        Self {
            steps: steps
                .into_iter()
                .map(|(endpoint, value)| (endpoint.into(), Ok(value)))
                .collect(),
            reads: 0,
        }
    }
}

impl GitLabReadTransport for Fixture {
    fn get(
        &mut self,
        instance: &GitLabInstance,
        endpoint: &str,
        _: &CancellationToken,
    ) -> Result<Value, AppError> {
        assert_eq!(instance.origin(), "https://gitlab.example.test");
        let (expected, result) = self.steps.pop_front().expect("unexpected GET");
        assert_eq!(endpoint, expected);
        self.reads += 1;
        result
    }
}

fn instance() -> GitLabInstance {
    GitLabInstance::parse("https://gitlab.example.test").unwrap()
}
fn account_id() -> GitLabAccount {
    GitLabAccount {
        origin: instance().origin().into(),
        id: "77".into(),
        login: "reader".into(),
    }
}
fn user() -> Value {
    json!({"id":77,"username":"reader"})
}
fn project_id() -> GitLabMergeRequestProject {
    GitLabMergeRequestProject {
        id: "9007199254740993".into(),
        full_path: "team/checkout".into(),
    }
}
fn project_data() -> Value {
    json!({"id":9007199254740993_u64,"name":"Checkout","web_url":"https://gitlab.example.test/team/checkout",
        "path_with_namespace":"team/checkout","visibility":"internal","archived":false})
}
fn row(iid: u64) -> Value {
    json!({"iid":iid,"project_id":9007199254740993_u64,"target_project_id":9007199254740993_u64,
        "source_project_id":76,"source_branch":"topic","target_branch":"main",
        "title":"From a fork","state":"opened","work_in_progress":true,"description":"not in the list"})
}
fn page(fixture: &mut Fixture, page: u32) -> Result<GitLabMergeRequestPage, AppError> {
    load_gitlab_merge_request_page_with(
        fixture,
        &instance(),
        &account_id(),
        &project_id(),
        page,
        &CancellationToken::default(),
    )
}
fn inspect(fixture: &mut Fixture, iid: &str) -> Result<GitLabMergeRequestDetails, AppError> {
    load_gitlab_merge_request_details_with(
        fixture,
        &instance(),
        &account_id(),
        &project_id(),
        iid,
        &CancellationToken::default(),
    )
}
const PROJECT: &str = "projects/9007199254740993";
const FIRST: &str = "projects/9007199254740993/merge_requests?per_page=20&page=1&scope=all&order_by=created_at&sort=desc";
const SECOND: &str = "projects/9007199254740993/merge_requests?per_page=20&page=2&scope=all&order_by=created_at&sort=desc";
const DETAIL: &str = "projects/9007199254740993/merge_requests/11";

#[test]
fn listed_pages_are_bounded_and_keep_project_identity_without_list_descriptions() {
    let full = Value::Array((1..=20).map(row).collect());
    let mut fixture = Fixture::new(vec![
        ("user", user()),
        (PROJECT, project_data()),
        (FIRST, full),
        ("user", user()),
        ("user", user()),
        (PROJECT, project_data()),
        (SECOND, json!([])),
        ("user", user()),
    ]);
    let first = page(&mut fixture, 1).unwrap();
    assert_eq!(first.project.id, "9007199254740993");
    assert_eq!(first.entries.len(), 20);
    assert_eq!(first.entries[10].iid, "11");
    assert_eq!(first.entries[10].draft, Some(true));
    assert_eq!(first.next_page, Some(2));
    assert!(
        !serde_json::to_string(&first)
            .unwrap()
            .contains("not in the list")
    );
    assert_eq!(page(&mut fixture, 2).unwrap().next_page, None);
    assert!(fixture.steps.is_empty());
}

#[test]
fn wrong_mr_project_or_iid_is_never_published() {
    let mut foreign = row(11);
    foreign["target_project_id"] = json!(101);
    let mut fixture = Fixture::new(vec![
        ("user", user()),
        (PROJECT, project_data()),
        (FIRST, json!([foreign])),
    ]);
    assert!(page(&mut fixture, 1).is_err());
    let mut fixture = Fixture::new(vec![
        ("user", user()),
        (PROJECT, project_data()),
        (DETAIL, row(12)),
    ]);
    assert!(inspect(&mut fixture, "11").is_err());
}

#[test]
fn validates_before_io_and_rechecks_account_before_publication() {
    let mut fixture = Fixture::new(vec![]);
    let mut foreign_account = account_id();
    foreign_account.origin = "https://elsewhere.example.test".into();
    assert!(
        load_gitlab_merge_request_page_with(
            &mut fixture,
            &instance(),
            &foreign_account,
            &project_id(),
            1,
            &CancellationToken::default()
        )
        .is_err()
    );
    assert!(inspect(&mut fixture, "011").is_err());
    assert!(page(&mut fixture, 0).is_err());
    assert_eq!(fixture.reads, 0);
    let mut fixture = Fixture::new(vec![
        ("user", user()),
        (PROJECT, project_data()),
        (DETAIL, row(11)),
        ("user", json!({"id":78,"username":"other"})),
    ]);
    assert!(
        inspect(&mut fixture, "11")
            .unwrap_err()
            .message
            .contains("account changed")
    );
}

#[test]
fn detail_returns_only_bounded_plain_text_and_preserves_a_provider_refusal() {
    let mut entry = row(11);
    entry["description"] = json!(format!(
        "<b>plain text</b>\n{}é",
        "x".repeat(MAX_DESCRIPTION - 19)
    ));
    let mut fixture = Fixture::new(vec![
        ("user", user()),
        (PROJECT, project_data()),
        (DETAIL, entry),
        ("user", user()),
    ]);
    let result = inspect(&mut fixture, "11").unwrap();
    assert!(result.description_truncated);
    let description = result.description.unwrap();
    assert!(description.starts_with("<b>plain text</b>\n"));
    assert!(description.len() <= MAX_DESCRIPTION);
    assert_eq!(result.entry.state, "opened");

    let mut fixture = Fixture::new(vec![("user", user()), (PROJECT, project_data())]);
    fixture.steps.push_back((
        DETAIL.into(),
        Err(AppError::new(
            "gitlabForbidden",
            "GitLab denied this read.",
            None,
        )),
    ));
    assert_eq!(
        inspect(&mut fixture, "11").unwrap_err().kind,
        "gitlabForbidden"
    );
}

#[test]
fn notes_bind_exact_comment_author_and_merge_request_and_reject_quick_actions() {
    use crate::gitlab_note::{confirmation, validate_note};
    let mut mr = row(7);
    mr["id"] = json!(99);
    let mut fixture = Fixture::new(vec![
        ("user", user()),
        ("projects/9007199254740993", project_data()),
        ("projects/9007199254740993/merge_requests/7", mr),
        ("user", user()),
    ]);
    let details = inspect(&mut fixture, "7").unwrap();
    let body = "Owned note\n第二行";
    validate_note(&details, body).unwrap();
    for invalid in [
        "",
        "  ",
        "text\n  /close",
        "/merge",
        "one\r/two",
        "a\0b",
        &"x".repeat(65537),
    ] {
        assert!(validate_note(&details, invalid).is_err());
    }
    let note = json!({"id":9007199254740995_u64,"noteable_type":"MergeRequest","noteable_id":99,"noteable_iid":7,"project_id":9007199254740993_u64,"system":false,"author":{"id":77},"body":body});
    assert_eq!(
        confirmation(&note, &details, body).unwrap(),
        "9007199254740995"
    );
    for pointer in [
        "/noteable_type",
        "/noteable_id",
        "/noteable_iid",
        "/project_id",
        "/body",
        "/author/id",
        "/system",
        "/id",
    ] {
        let mut changed = note.clone();
        *changed.pointer_mut(pointer).unwrap() = Value::Null;
        assert_eq!(
            confirmation(&changed, &details, body).unwrap_err().kind,
            "gitlabNoteUncertain"
        );
    }
}
