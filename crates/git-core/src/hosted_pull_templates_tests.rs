use super::*;
use serde_json::json;
use std::collections::BTreeMap;

const REPO: &str = "owned/upstream";
const ROOT: &str = "1111111111111111111111111111111111111111";
const GITHUB: &str = "2222222222222222222222222222222222222222";
const DOCS: &str = "3333333333333333333333333333333333333333";
const MANY: &str = "4444444444444444444444444444444444444444";
const REV: &str = "5555555555555555555555555555555555555555";
const BODY: &str = "## Owned template\n<!-- inert provider text -->\n";

struct Provider {
    responses: BTreeMap<String, Value>,
    called: Vec<String>,
    blob: String,
}

impl Transport for Provider {
    fn get(&mut self, route: &str) -> Result<Value, AppError> {
        self.called.push(route.to_owned());
        Ok(self
            .responses
            .get(route)
            .unwrap_or_else(|| panic!("unexpected GET {route}"))
            .clone())
    }
    fn write(&mut self, method: &'static str, route: &str, _: &Value) -> Result<Value, AppError> {
        panic!("template inspection dispatched {method} {route}")
    }
}

fn file(path: &str, oid: &str, mode: &str, size: u64) -> Value {
    json!({"path": path, "sha": oid, "type":"blob", "mode":mode, "size": size,
           "url":"https://not-used.example/owned"})
}

fn directory(path: &str, oid: &str) -> Value {
    json!({"path": path, "sha": oid, "type":"tree", "mode":"040000"})
}

fn response(sha: &str, entries: Vec<Value>) -> Value {
    json!({"sha":sha, "truncated":false, "tree":entries})
}

fn fixture() -> Provider {
    let blob = gix::objs::compute_hash(
        gix::hash::Kind::Sha1,
        gix::objs::Kind::Blob,
        BODY.as_bytes(),
    )
    .unwrap()
    .to_hex()
    .to_string();
    let regular = |name| file(name, &blob, "100644", BODY.len() as u64);
    let mut responses = BTreeMap::new();
    responses.insert("user".into(), json!({"id":9007199254740993_u64}));
    responses.insert(
        format!("repos/{REPO}"),
        json!({"id":42, "default_branch":"release/current", "full_name":"Owned/Upstream"}),
    );
    responses.insert(
        format!("repos/{REPO}/branches/release%2Fcurrent"),
        json!({"name":"release/current","commit":{"sha":REV,"commit":{"tree":{"sha":ROOT}}}}),
    );
    responses.insert(
        format!("repos/{REPO}/git/trees/{ROOT}"),
        response(
            ROOT,
            vec![
                regular(SINGLE),
                directory(".github", GITHUB),
                directory("docs", DOCS),
                directory("ignored", MANY),
                file(MULTIPLE, &blob, "120000", 5),
            ],
        ),
    );
    responses.insert(
        format!("repos/{REPO}/git/trees/{GITHUB}"),
        response(
            GITHUB,
            vec![
                regular("PULL_REQUEST_TEMPLATE.md"),
                directory(MULTIPLE, MANY),
            ],
        ),
    );
    responses.insert(
        format!("repos/{REPO}/git/trees/{DOCS}"),
        response(DOCS, vec![regular(SINGLE), directory(MULTIPLE, MANY)]),
    );
    responses.insert(
        format!("repos/{REPO}/git/trees/{MANY}"),
        response(
            MANY,
            vec![
                regular("Optional α.md"),
                regular("not-a-template.txt"),
                regular("nested/no.md"),
                file("symlink.md", &blob, "120000", 5),
                file("too-large.md", &blob, "100644", MAX_BYTES + 1),
            ],
        ),
    );
    responses.insert(format!("repos/{REPO}/git/blobs/{blob}"), json!({
        "sha":blob, "size":BODY.len(), "encoding":"base64",
        "content": STANDARD.encode(BODY).as_bytes().chunks(12).map(|p| std::str::from_utf8(p).unwrap()).collect::<Vec<_>>().join("\n"),
    }));
    Provider {
        responses,
        called: Vec::new(),
        blob,
    }
}

fn catalog(provider: &mut Provider) -> (HostedPullTemplateSource, Vec<String>) {
    match load_with(REPO, HostedPullTemplateQuery::List, provider).unwrap() {
        HostedPullTemplateResult::List { source, paths } => (source, paths),
        _ => panic!("expected list"),
    }
}

#[test]
fn hosted_pull_templates_catalog_is_scoped_and_never_fetches_blobs() {
    let mut provider = fixture();
    let (source, paths) = catalog(&mut provider);
    assert_eq!(source.repository, REPO);
    assert_eq!(source.account_id, "9007199254740993");
    assert_eq!(source.branch, "release/current");
    assert_eq!(source.revision, REV);
    assert_eq!(
        paths,
        [
            ".github/PULL_REQUEST_TEMPLATE.md",
            ".github/PULL_REQUEST_TEMPLATE/Optional α.md",
            "docs/PULL_REQUEST_TEMPLATE/Optional α.md",
            "docs/pull_request_template.md",
            "pull_request_template.md",
        ]
    );
    assert!(
        provider
            .called
            .iter()
            .all(|route| !route.contains("git/blobs"))
    );
}

#[test]
fn hosted_pull_templates_preview_reads_only_the_selected_literal_blob() {
    let mut provider = fixture();
    let (source, _) = catalog(&mut provider);
    provider.called.clear();
    let path = ".github/PULL_REQUEST_TEMPLATE/Optional α.md".to_owned();
    match load_with(
        REPO,
        HostedPullTemplateQuery::Preview {
            source: source.clone(),
            path: path.clone(),
        },
        &mut provider,
    )
    .unwrap()
    {
        HostedPullTemplateResult::Preview {
            source: actual,
            path: file,
            body,
        } => {
            assert_eq!(source, actual);
            assert_eq!(path, file);
            assert_eq!(body, BODY);
        }
        _ => panic!("expected preview"),
    }
    assert_eq!(
        provider.called,
        [
            "user".to_owned(),
            format!("repos/{REPO}"),
            format!("repos/{REPO}/branches/release%2Fcurrent"),
            format!("repos/{REPO}/git/trees/{ROOT}"),
            format!("repos/{REPO}/git/trees/{GITHUB}"),
            format!("repos/{REPO}/git/trees/{MANY}"),
            format!("repos/{REPO}/git/blobs/{}", provider.blob),
        ]
    );
}

#[test]
fn hosted_pull_templates_wrong_scope_or_revision_never_reaches_a_tree() {
    let mut provider = fixture();
    let (source, _) = catalog(&mut provider);
    for (repository, path) in [
        ("owned/fork", SINGLE),
        (REPO, "private.md"),
        (REPO, ".github/PULL_REQUEST_TEMPLATE/../secret.md"),
    ] {
        provider.called.clear();
        let err = load_with(
            repository,
            HostedPullTemplateQuery::Preview {
                source: source.clone(),
                path: path.into(),
            },
            &mut provider,
        )
        .unwrap_err();
        assert_eq!(err.kind, "staleHostedPullTemplates");
        assert!(provider.called.is_empty());
    }
    for (route, key, value) in [
        ("user".into(), "id", json!(7)),
        (format!("repos/{REPO}"), "id", json!(43)),
    ] {
        let mut provider = fixture();
        provider.responses.get_mut(&route).unwrap()[key] = value;
        let err = load_with(
            REPO,
            HostedPullTemplateQuery::Preview {
                source: source.clone(),
                path: SINGLE.into(),
            },
            &mut provider,
        )
        .unwrap_err();
        assert_eq!(err.kind, "staleHostedPullTemplates");
        assert!(provider.called.iter().all(|route| !route.contains("/git/")));
    }
}

#[test]
fn hosted_pull_templates_partial_tree_or_wrong_blob_never_becomes_a_preview() {
    let mut provider = fixture();
    let (source, _) = catalog(&mut provider);
    provider
        .responses
        .get_mut(&format!("repos/{REPO}/git/trees/{ROOT}"))
        .unwrap()["truncated"] = json!(true);
    assert_eq!(
        load_with(REPO, HostedPullTemplateQuery::List, &mut provider)
            .unwrap_err()
            .kind,
        "hostingLimit"
    );

    let mut provider = fixture();
    let route = format!("repos/{REPO}/git/blobs/{}", provider.blob);
    provider.responses.get_mut(&route).unwrap()["content"] =
        json!(STANDARD.encode(vec![b'x'; BODY.len()]));
    assert_eq!(
        load_with(
            REPO,
            HostedPullTemplateQuery::Preview {
                source,
                path: SINGLE.into()
            },
            &mut provider
        )
        .unwrap_err()
        .kind,
        "hostedPullTemplateUnavailable"
    );
}
