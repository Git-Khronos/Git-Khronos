//! Read an exact issue and viewer together. Never use a list excerpt as an edit baseline.
use super::*;
use serde_json::{Value, json};

const QUERY: &str = r#"
query KhronosIssueDraft($id: ID!) {
  viewer { id login }
  node(id: $id) {
    ... on Issue {
      id number title body updatedAt viewerCanUpdate
      repository { id nameWithOwner }
    }
  }
}"#;

#[derive(Clone, Debug, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedIssueTarget {
    pub repository: String,
    pub number: u32,
    pub issue_id: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedIssueSnapshot {
    pub repository: String,
    pub repository_id: String,
    pub issue_id: String,
    pub number: u32,
    pub account_id: String,
    pub account: String,
    pub updated_at: String,
    pub title: String,
    pub body: String,
}

fn stale() -> AppError {
    AppError::new(
        "hostingIssueUnavailable",
        "The original issue could not be verified for editing. Check the GitHub account, permissions and repository, then reload the list.",
        None,
    )
}

fn snapshot(target: &HostedIssueTarget, value: &Value) -> Result<HostedIssueSnapshot, AppError> {
    let data = hosting_threads::graphql_data(value).map_err(|_| stale())?;
    let issue = &data["node"];
    let repo = &issue["repository"];
    let field = |value: &Value, limit: usize| {
        value
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= limit && !s.chars().any(char::is_control))
            .map(str::to_owned)
            .ok_or_else(stale)
    };
    let id = |value: &Value| {
        value
            .as_str()
            .filter(|s| hosting_threads::valid_node_id(s))
            .map(str::to_owned)
            .ok_or_else(stale)
    };
    if issue["viewerCanUpdate"] != true
        || id(&issue["id"])? != target.issue_id
        || issue["number"].as_u64() != Some(u64::from(target.number))
        || !field(&repo["nameWithOwner"], 256)?.eq_ignore_ascii_case(&target.repository)
    {
        return Err(stale());
    }
    Ok(HostedIssueSnapshot {
        repository: target.repository.clone(),
        repository_id: id(&repo["id"])?,
        issue_id: target.issue_id.clone(),
        number: target.number,
        account_id: id(&data["viewer"]["id"])?,
        account: field(&data["viewer"]["login"], 100)?,
        updated_at: field(&issue["updatedAt"], 64)?,
        title: field(&issue["title"], 4096)?,
        body: issue["body"]
            .as_str()
            .filter(|s| s.len() <= 262144 && !s.contains('\0'))
            .ok_or_else(stale)?
            .to_owned(),
    })
}

pub fn load_hosted_issue(
    path: &Path,
    remote: &str,
    target: &HostedIssueTarget,
    cancellation: &CancellationToken,
) -> Result<HostedIssueSnapshot, AppError> {
    if target.number == 0
        || !hosting_threads::valid_node_id(&target.issue_id)
        || hosting::repository_for_remote(path, remote)? != target.repository
    {
        return Err(stale());
    }
    let payload = json!({"query":QUERY,"variables":{"id":target.issue_id}});
    let response = git_cancellation::inspect_within(Duration::from_secs(25), || {
        hosting_writes::CliTransport::new(cancellation)?.read_graphql(&payload)
    })?;
    if hosting::repository_for_remote(path, remote)? != target.repository {
        return Err(stale());
    }
    snapshot(target, &response)
}

const UPDATE: &str = r#"
mutation KhronosEditIssue($input: UpdateIssueInput!) {
  updateIssue(input: $input) {
    issue { id number title body repository { id nameWithOwner } }
  }
}"#;

#[derive(Clone, Debug, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedIssueEdit {
    pub original: HostedIssueSnapshot,
    pub title: String,
    pub body: String,
}

fn conflict() -> AppError {
    AppError::new(
        "hostingIssueConflict",
        "The issue, repository or GitHub account changed. Compare the latest version with your draft.",
        None,
    )
}

fn uncertain() -> AppError {
    AppError::new(
        "hostingIssueUncertain",
        "The issue update could not be confirmed. Inspect the issue on GitHub before making another edit. Nothing was retried.",
        None,
    )
}

impl HostedIssueEdit {
    fn target(&self) -> HostedIssueTarget {
        HostedIssueTarget {
            repository: self.original.repository.clone(),
            number: self.original.number,
            issue_id: self.original.issue_id.clone(),
        }
    }

    fn payload(&self) -> Result<Value, AppError> {
        let mut input = json!({"id":self.original.issue_id});
        if self.title != self.original.title {
            if self.title.trim().is_empty()
                || self.title.len() > 4096
                || self.title.chars().any(char::is_control)
            {
                return Err(stale());
            }
            input["title"] = json!(self.title);
        }
        if self.body != self.original.body {
            if self.body.contains('\0') || self.body.len() > 262144 {
                return Err(stale());
            }
            input["body"] = json!(self.body);
        } else if self.title == self.original.title {
            return Err(stale());
        }
        Ok(json!({"query":UPDATE,"variables":{"input":input}}))
    }

    pub fn prepare(
        &self,
        path: &Path,
        remote: &str,
        cancellation: &CancellationToken,
    ) -> Result<(), AppError> {
        self.payload()?;
        if load_hosted_issue(path, remote, &self.target(), cancellation)? != self.original {
            return Err(conflict());
        }
        Ok(())
    }

    pub fn submit(
        &self,
        path: &Path,
        remote: &str,
        cancellation: &CancellationToken,
    ) -> Result<HostedIssueSnapshot, AppError> {
        let mut transport = hosting_writes::CliTransport::new(cancellation)?;
        self.submit_with(&mut transport, || {
            if hosting::repository_for_remote(path, remote)? != self.original.repository {
                return Err(conflict());
            }
            if cancellation.is_cancelled() {
                return Err(operation_cancelled());
            }
            Ok(())
        })
    }

    fn submit_with(
        &self,
        transport: &mut impl hosting_writes::Transport,
        check: impl Fn() -> Result<(), AppError>,
    ) -> Result<HostedIssueSnapshot, AppError> {
        let target = self.target();
        let payload = self.payload()?;
        let read = json!({"query":QUERY,"variables":{"id":target.issue_id}});
        check()?;
        let current = snapshot(&target, &transport.query_graphql(&read)?)?;
        if current != self.original {
            return Err(conflict());
        }
        check()?;
        // GitHub has no compare-and-set on updateIssue. Submit only the changed
        // fields to the node itself, never a repository/name lookup or a retry.
        let result = transport
            .write("POST", "graphql", &payload)
            .map_err(|_| uncertain())?;
        let data = hosting_threads::graphql_data(&result).map_err(|_| uncertain())?;
        let issue = &data["updateIssue"]["issue"];
        if issue["id"] != target.issue_id
            || issue["number"] != target.number
            || issue["repository"]["id"] != self.original.repository_id
            || !issue["repository"]["nameWithOwner"]
                .as_str()
                .is_some_and(|s| s.eq_ignore_ascii_case(&target.repository))
            || issue["title"] != self.title
            || issue["body"] != self.body
        {
            return Err(uncertain());
        }
        let observed = snapshot(
            &target,
            &transport.query_graphql(&read).map_err(|_| uncertain())?,
        )
        .map_err(|_| uncertain())?;
        let mut expected = self.original.clone();
        expected.title.clone_from(&self.title);
        expected.body.clone_from(&self.body);
        expected.updated_at.clone_from(&observed.updated_at);
        if observed != expected || check().is_err() {
            return Err(uncertain());
        }
        Ok(observed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_issue_preserves_full_text_and_detects_conflicting_snapshots() {
        let target = HostedIssueTarget {
            repository: "owned/example".into(),
            number: 4,
            issue_id: "I_4".into(),
        };
        let mut reply = json!({"data":{"viewer":{"id":"U_1","login":"owned"},"node":{
        "id":"I_4","number":4,"title":"Exact title","body":" \r\ntext\n","updatedAt":"2026-01-02T03:04:05Z","viewerCanUpdate":true,
        "repository":{"id":"R_1","nameWithOwner":"owned/example"}}}});
        let original = snapshot(&target, &reply).unwrap();
        assert_eq!(original.body, " \r\ntext\n");
        for (ptr, new) in [
            ("/data/node/number", json!(5)),
            ("/data/node/id", json!("I_new")),
            ("/data/node/viewerCanUpdate", json!(false)),
            (
                "/data/node/repository/nameWithOwner",
                json!("other/example"),
            ),
            ("/data/node/body", Value::Null),
        ] {
            let mut changed = reply.clone();
            *changed.pointer_mut(ptr).unwrap() = new;
            assert!(snapshot(&target, &changed).is_err());
        }
        for ptr in [
            "/data/viewer/id",
            "/data/node/repository/id",
            "/data/node/updatedAt",
            "/data/node/title",
            "/data/node/body",
        ] {
            let mut changed = reply.clone();
            *changed.pointer_mut(ptr).unwrap() = json!("changed");
            assert_ne!(original, snapshot(&target, &changed).unwrap());
        }
        reply["errors"] = json!([{"message":"partial"}]);
        assert!(snapshot(&target, &reply).is_err());
    }
    struct Provider {
        reply: Value,
        writes: Vec<Value>,
        lost: bool,
    }
    impl hosting_writes::Transport for Provider {
        fn get(&mut self, _: &str) -> Result<Value, AppError> {
            panic!("unexpected REST call")
        }
        fn query_graphql(&mut self, payload: &Value) -> Result<Value, AppError> {
            assert_eq!(payload["variables"], json!({"id":"I_4"}));
            Ok(self.reply.clone())
        }
        fn write(
            &mut self,
            method: &'static str,
            endpoint: &str,
            payload: &Value,
        ) -> Result<Value, AppError> {
            assert_eq!((method, endpoint), ("POST", "graphql"));
            let input = &payload["variables"]["input"];
            self.writes.push(input.clone());
            let issue = &mut self.reply["data"]["node"];
            for field in ["title", "body"] {
                if let Some(value) = input.get(field) {
                    issue[field] = value.clone();
                }
            }
            if self.lost {
                return Err(uncertain());
            }
            Ok(json!({"data":{"updateIssue":{"issue":issue}}}))
        }
    }

    #[test]
    fn exact_issue_writes_only_reviewed_changes_and_never_retries() {
        let target = HostedIssueTarget {
            repository: "owned/example".into(),
            number: 4,
            issue_id: "I_4".into(),
        };
        let reply = json!({"data":{"viewer":{"id":"U_1","login":"owned"},"node":{
        "id":"I_4","number":4,"title":"Exact title","body":"original","updatedAt":"2026-01-02T03:04:05Z","viewerCanUpdate":true,
        "repository":{"id":"R_1","nameWithOwner":"owned/example"}}}});
        let original = snapshot(&target, &reply).unwrap();
        let mut provider = Provider {
            reply: reply.clone(),
            writes: vec![],
            lost: false,
        };
        let edit = HostedIssueEdit {
            original,
            title: "Revised".into(),
            body: "original".into(),
        };
        for pointer in [
            "/data/viewer/id",
            "/data/node/title",
            "/data/node/body",
            "/data/node/repository/id",
            "/data/node/updatedAt",
        ] {
            *provider.reply.pointer_mut(pointer).unwrap() = json!("changed");
            assert_eq!(
                edit.submit_with(&mut provider, || Ok(())).unwrap_err().kind,
                "hostingIssueConflict"
            );
            provider.reply = reply.clone();
        }
        assert!(provider.writes.is_empty());
        let latest = edit.submit_with(&mut provider, || Ok(())).unwrap();
        assert_eq!(provider.writes, vec![json!({"id":"I_4","title":"Revised"})]);
        provider.lost = true;
        let clear = HostedIssueEdit {
            original: latest,
            body: String::new(),
            ..edit
        };
        assert_eq!(
            clear
                .submit_with(&mut provider, || Ok(()))
                .unwrap_err()
                .kind,
            "hostingIssueUncertain"
        );
        assert_eq!(provider.writes.len(), 2);
        assert_eq!(provider.writes[1], json!({"id":"I_4","body":""}));
    }
}
