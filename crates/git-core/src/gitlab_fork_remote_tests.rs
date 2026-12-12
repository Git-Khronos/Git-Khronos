use super::*;
use serde_json::{Value, json};

const FETCH: &str = "https://git.example.test:9443/owned-reader/fork.git";
const PUSH: &str = "ssh://git@ssh.example.test:2222/owned-reader/fork.git";
const SOURCE: &str = "https://git.example.test:9443/team/upstream.git";

struct Fixture {
    repo: PathBuf,
    account: GitLabAccount,
    provider: Provider,
}

struct Provider {
    instance: GitLabInstance,
    reads: Vec<String>,
    source: Value,
    fork: Value,
}

impl GitLabReadTransport for Provider {
    fn get(
        &mut self,
        instance: &GitLabInstance,
        endpoint: &str,
        _: &CancellationToken,
    ) -> Result<Value, AppError> {
        assert_eq!(instance, &self.instance);
        self.reads.push(endpoint.to_owned());
        Ok(match endpoint {
            "user" => json!({"id":7,"username":"owned-reader"}),
            "projects/10" => self.source.clone(),
            "projects/20" => self.fork.clone(),
            _ => panic!("unexpected provider request: {endpoint}"),
        })
    }
}

impl Fixture {
    fn new() -> Self {
        let mut nonce = [0; 12];
        getrandom::fill(&mut nonce).unwrap();
        let suffix: String = nonce.iter().map(|b| format!("{b:02x}")).collect();
        let repo = std::env::temp_dir().join(format!("khronos-gitlab-fork-config-{suffix}"));
        fs::create_dir(&repo).unwrap();
        let instance = GitLabInstance::parse("https://gitlab.example.test:8443").unwrap();
        let account = GitLabAccount {
            origin: instance.origin().into(),
            id: "7".into(),
            login: "owned-reader".into(),
        };
        let project = |id, path: &str, https: &str, ssh: &str| {
            json!({
                "id":id,"name":"Owned fixture","path_with_namespace":path,
                "web_url":format!("{}/{path}",instance.origin()),"description":null,
                "default_branch":"main","visibility":"private","archived":false,
                "http_url_to_repo":https, "ssh_url_to_repo":ssh,
                "private_token":"fixture-private-marker",
            })
        };
        let source = project(
            10,
            "team/upstream",
            SOURCE,
            "git@git.example.test:team/upstream.git",
        );
        let mut fork = project(20, "owned-reader/fork", FETCH, PUSH);
        fork["forked_from_project"] = json!({"id":10,"path_with_namespace":"team/upstream"});
        fork["namespace"] = json!({"id":91,"name":"Owned reader","kind":"user","full_path":"owned-reader","path":"owned-reader"});
        fork["import_status"] = json!("finished");
        let fixture = Self {
            repo,
            account,
            provider: Provider {
                instance,
                source,
                fork,
                reads: vec![],
            },
        };
        fixture.git(&["init", "--initial-branch=main"]);
        fixture.git(&["config", "user.name", "Owned fixture"]);
        fixture.git(&["config", "user.email", "owned@example.test"]);
        fixture.git(&["config", "commit.gpgsign", "false"]);
        fixture.git(&["config", "core.hooksPath", "/dev/null"]);
        fs::write(fixture.repo.join("file"), b"tracked\n").unwrap();
        fixture.git(&["add", "--", "file"]);
        fixture.git(&["commit", "-qm", "Initial"]);
        fs::write(fixture.repo.join("file"), b"tracked\nmodified\n").unwrap();
        fixture.git(&["remote", "add", "origin", SOURCE]);
        fixture.git(&[
            "remote",
            "add",
            "protected",
            "https://example.test/unchanged.git",
        ]);
        fixture
    }

    fn git(&self, args: &[&str]) -> String {
        let result = run_git(&self.repo, args).unwrap();
        assert!(
            result.status.success(),
            "{args:?}: {}",
            String::from_utf8_lossy(&result.stderr)
        );
        String::from_utf8(result.stdout).unwrap().trim().into()
    }

    fn request(action: GitLabForkRemoteAction) -> GitLabForkRemoteRequest {
        GitLabForkRemoteRequest {
            selection: GitLabForkSelection {
                source_project_id: "10".into(),
                source_full_path: "team/upstream".into(),
                fork_project_id: "20".into(),
                fork_full_path: "owned-reader/fork".into(),
            },
            source_remote: "origin".into(),
            remote_name: "fork".into(),
            matching: action,
            fetch_transport: HostedCloneTransport::Https,
            push_transport: HostedCloneTransport::Ssh,
        }
    }

    fn prepare(
        &mut self,
        action: GitLabForkRemoteAction,
    ) -> Result<GitLabForkRemotePlan, AppError> {
        let instance = self.provider.instance.clone();
        prepare_gitlab_fork_remote(
            &self.repo,
            Self::request(action),
            &mut self.provider,
            &instance,
            &self.account,
            &CancellationToken::default(),
        )
    }

    fn verify(
        &mut self,
        plan: GitLabForkRemotePlan,
    ) -> Result<RevalidatedGitLabForkRemote, AppError> {
        let instance = self.provider.instance.clone();
        revalidate_gitlab_fork_remote(
            &self.repo,
            plan,
            &mut self.provider,
            &instance,
            &self.account,
            &CancellationToken::default(),
        )
    }

    fn config(&self) -> Vec<u8> {
        fs::read(self.repo.join(".git/config")).unwrap()
    }

    fn footprint(&self) -> (String, Vec<u8>, Vec<u8>) {
        (
            self.git(&["show-ref"]),
            fs::read(self.repo.join(".git/index")).unwrap(),
            fs::read(self.repo.join("file")).unwrap(),
        )
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.repo).ok();
    }
}

#[test]
fn gitlab_fork_remote_add_writes_only_the_reviewed_split_urls_and_fetch_rule() {
    let mut f = Fixture::new();
    let before = f.config();
    let footprint = f.footprint();
    let plan = f.prepare(GitLabForkRemoteAction::Add).unwrap();
    assert_eq!(
        (
            plan.review.fetch_url.as_str(),
            plan.review.push_url.as_str()
        ),
        (FETCH, PUSH)
    );
    assert_eq!(before, f.config());
    let json = serde_json::to_string(&plan.review).unwrap();
    assert!(!json.contains("fixture-private-marker"));
    let checked = f.verify(plan).unwrap();
    apply_revalidated_gitlab_fork_remote(&f.repo, checked, &CancellationToken::default()).unwrap();
    assert!(f.config().starts_with(&before));
    assert_eq!(f.git(&["remote", "get-url", "fork"]), FETCH);
    assert_eq!(f.git(&["remote", "get-url", "--push", "fork"]), PUSH);
    assert_eq!(
        f.git(&["config", "--get", "remote.fork.fetch"]),
        "+refs/heads/*:refs/remotes/fork/*"
    );
    assert_eq!(f.footprint(), footprint);
    assert_eq!(
        f.provider.reads,
        [
            "user",
            "projects/10",
            "projects/20",
            "user",
            "user",
            "projects/10",
            "projects/20",
            "user"
        ],
    );
}

#[test]
fn gitlab_fork_remote_replace_preserves_the_other_remotes_refspec_and_branch() {
    let mut f = Fixture::new();
    f.git(&["remote", "add", "fork", "https://example.test/previous.git"]);
    f.git(&[
        "config",
        "remote.fork.fetch",
        "+refs/heads/feature:refs/remotes/fork/only",
    ]);
    f.git(&["config", "branch.main.remote", "protected"]);
    let footprint = f.footprint();
    let before = f.config();
    assert!(f.prepare(GitLabForkRemoteAction::Add).is_err());
    let plan = f.prepare(GitLabForkRemoteAction::Replace).unwrap();
    assert_eq!(f.config(), before);
    let checked = f.verify(plan).unwrap();
    apply_revalidated_gitlab_fork_remote(&f.repo, checked, &CancellationToken::default()).unwrap();
    assert_eq!(f.git(&["remote", "get-url", "fork"]), FETCH);
    assert_eq!(f.git(&["remote", "get-url", "--push", "fork"]), PUSH);
    assert_eq!(
        f.git(&["remote", "get-url", "protected"]),
        "https://example.test/unchanged.git"
    );
    assert_eq!(
        f.git(&["config", "--get", "remote.fork.fetch"]),
        "+refs/heads/feature:refs/remotes/fork/only"
    );
    assert_eq!(
        f.git(&["config", "--get", "branch.main.remote"]),
        "protected"
    );
    assert_eq!(f.footprint(), footprint);
}

#[test]
fn gitlab_fork_remote_refuses_unrelated_or_unowned_forks_and_provider_drift() {
    let mut f = Fixture::new();
    let before = f.config();
    let original = f.provider.fork.clone();
    f.provider.fork["forked_from_project"]["id"] = json!(30);
    assert!(f.prepare(GitLabForkRemoteAction::Add).is_err());
    f.provider.fork = original.clone();
    f.provider.fork["namespace"]["kind"] = json!("group");
    assert!(f.prepare(GitLabForkRemoteAction::Add).is_err());
    f.provider.fork = original;
    let plan = f.prepare(GitLabForkRemoteAction::Add).unwrap();
    f.provider.fork["http_url_to_repo"] =
        json!("https://changed.example.test/owned-reader/fork.git");
    assert!(f.verify(plan).is_err());
    assert_eq!(f.config(), before);
}

#[test]
fn gitlab_fork_remote_checks_exclusive_lock_cancellation_and_drift_before_publication() {
    let mut f = Fixture::new();
    let before = f.config();
    let plan = f.prepare(GitLabForkRemoteAction::Add).unwrap();
    let checked = f.verify(plan).unwrap();
    let lock = f.repo.join(".git/config.lock");
    fs::write(&lock, "external Git writer").unwrap();
    assert!(
        apply_revalidated_gitlab_fork_remote(&f.repo, checked, &CancellationToken::default())
            .is_err()
    );
    assert_eq!(fs::read_to_string(&lock).unwrap(), "external Git writer");
    fs::remove_file(lock).unwrap();
    assert_eq!(f.config(), before);
    let plan = f.prepare(GitLabForkRemoteAction::Add).unwrap();
    let checked = f.verify(plan).unwrap();
    let cancel = CancellationToken::default();
    cancel.cancel();
    assert_eq!(
        apply_revalidated_gitlab_fork_remote(&f.repo, checked, &cancel)
            .unwrap_err()
            .kind,
        "operationCancelled"
    );
    assert_eq!(f.config(), before);
    let plan = f.prepare(GitLabForkRemoteAction::Add).unwrap();
    let checked = f.verify(plan).unwrap();
    f.git(&["config", "branch.main.remote", "protected"]);
    let changed = f.config();
    assert!(
        apply_revalidated_gitlab_fork_remote(&f.repo, checked, &CancellationToken::default())
            .is_err()
    );
    assert_eq!(f.config(), changed);
}

#[test]
fn gitlab_fork_remote_group_forks_require_confirmed_owner_at_review_and_execution() {
    let mut f = Fixture::new();
    f.provider.fork["namespace"]["kind"] = json!("group");
    f.provider.fork["permissions"] = json!({"group_access":{"access_level":40}});
    assert!(f.prepare(GitLabForkRemoteAction::Add).is_err());
    f.provider.fork["permissions"]["group_access"]["access_level"] = json!(50);
    let review = f.prepare(GitLabForkRemoteAction::Add).unwrap();
    assert_eq!(review.review.namespace.kind, GitLabNamespaceKind::Group);
    f.provider.fork["permissions"]["group_access"]["access_level"] = json!(40);
    assert!(f.verify(review).is_err());
    assert!(!f.git(&["remote"]).lines().any(|name| name == "fork"));
}
