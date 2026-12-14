//! Independently implemented, explicitly reviewed GitHub mutations.
//! Only documented REST endpoints are used. Never retry a dispatched write.
use super::*;
use serde_json::{Value, json};
use std::borrow::Cow;
use std::io::{Seek, SeekFrom};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum HostedReviewEvent {
    Approve,
    RequestChanges,
    Comment,
}
impl HostedReviewEvent {
    fn api(self) -> &'static str {
        match self {
            Self::Approve => "APPROVE",
            Self::RequestChanges => "REQUEST_CHANGES",
            Self::Comment => "COMMENT",
        }
    }
    fn state(self) -> &'static str {
        match self {
            Self::Approve => "APPROVED",
            Self::RequestChanges => "CHANGES_REQUESTED",
            Self::Comment => "COMMENTED",
        }
    }
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum HostedMergeMethod {
    Merge,
    Squash,
    Rebase,
}
impl HostedMergeMethod {
    fn api(self) -> &'static str {
        match self {
            Self::Merge => "merge",
            Self::Squash => "squash",
            Self::Rebase => "rebase",
        }
    }
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedCommentAnchor {
    pub line: u32,
    pub side: hosting::HostedCommentSide,
    pub start_line: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum HostedWriteRequest {
    CreatePull {
        #[serde(rename = "headRemote")]
        head_remote: String,
        #[serde(rename = "headBranch")]
        head_branch: String,
        #[serde(rename = "baseBranch")]
        base_branch: String,
        title: String,
        body: String,
        draft: bool,
    },
    RequestReviewers {
        number: u32,
        #[serde(rename = "expectedHeadOid")]
        expected_head_oid: String,
        #[serde(rename = "expectedAccountId")]
        expected_account_id: String,
        #[serde(rename = "expectedRepository")]
        expected_repository: String,
        #[serde(rename = "expectedRepositoryId")]
        expected_repository_id: String,
        selection: Vec<HostedReviewerSelection>,
    },
    Review {
        number: u32,
        #[serde(rename = "expectedHeadOid")]
        expected_head_oid: String,
        event: HostedReviewEvent,
        body: String,
    },
    Reply {
        number: u32,
        #[serde(rename = "expectedHeadOid")]
        expected_head_oid: String,
        #[serde(rename = "expectedAccountId")]
        expected_account_id: String,
        #[serde(rename = "commentId")]
        comment_id: String,
        body: String,
    },
    ThreadState {
        number: u32,
        #[serde(rename = "expectedHeadOid")]
        expected_head_oid: String,
        #[serde(rename = "viewerId")]
        viewer_id: String,
        #[serde(rename = "threadId")]
        thread_id: String,
        resolve: bool,
    },
    FileComment {
        number: u32,
        #[serde(rename = "expectedHeadOid")]
        expected_head_oid: String,
        #[serde(rename = "filesPage")]
        files_page: u32,
        path: String,
        #[serde(rename = "expectedBlobOid")]
        expected_blob_oid: String,
        line: Option<HostedCommentAnchor>,
        #[serde(default)]
        suggestion: bool,
        body: String,
    },
    CleanupBranch {
        revision: HostedCommitRevision,
        branch: String,
    },
    PullState {
        revision: HostedCommitRevision,
        action: hosting::HostedPullStateAction,
    },
    Merge {
        number: u32,
        #[serde(rename = "expectedHeadOid")]
        expected_head_oid: String,
        method: HostedMergeMethod,
        title: String,
        body: String,
    },
}
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedWritePlan {
    pub repository: String,
    pub actor: String,
    pub actor_id: String,
    pub source_repository: Option<String>,
    pub head_oid: String,
    pub base_oid: String,
    pub base_branch: String,
    pub reply_target: Option<HostedReplyTarget>,
    pub thread_target: Option<hosting_threads::HostedThreadSummary>,
    pub line_excerpt: Option<String>,
    #[serde(skip)]
    #[specta(skip)]
    pub line_patch_fingerprint: Option<String>,
    #[serde(skip)]
    #[specta(skip)]
    pub cleanup_destination_state: Option<String>,
    pub request: HostedWriteRequest,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedReplyTarget {
    pub author: String,
    pub path: String,
    pub body: String,
    pub updated_at: String,
}
#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedWriteReceipt {
    pub repository: String,
    pub number: u32,
    pub url: String,
    pub actor: String,
    pub commit_oid: String,
    pub notice: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reviewer_outcome: Option<HostedReviewerOutcome>,
}

fn refused(message: &str) -> AppError {
    AppError::new("hostingWriteRefused", message, None)
}
fn stale() -> AppError {
    refused("The account, remote or commits changed. Prepare and review a fresh request.")
}
pub(super) fn uncertain() -> AppError {
    AppError::new(
        "hostingWriteUncertain",
        "The provider write could not be confirmed. It may already have been applied.",
        Some(
            "Inspect the pull request on GitHub and reload its current state before preparing another submission. Do not retry this request automatically.",
        ),
    )
}

pub(super) fn positive_id(value: &str) -> bool {
    value
        .parse::<u64>()
        .is_ok_and(|id| id > 0 && id.to_string() == value)
}

pub(super) fn matches_comment_pull(value: &Value, repository: &str, number: u32) -> bool {
    value["pull_request_url"].as_str().is_some_and(|url| {
        url.eq_ignore_ascii_case(&format!(
            "https://api.github.com/repos/{repository}/pulls/{number}"
        ))
    })
}
fn oid(value: &Value) -> Result<String, AppError> {
    let oid = value.as_str().unwrap_or_default();
    validate_commit_oid(oid)
        .map_err(|_| refused("The provider did not return a valid commit ID."))?;
    Ok(oid.to_owned())
}
fn text(value: &Value, key: &str) -> String {
    value
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned()
}
fn body_valid(body: &str) -> bool {
    body.chars().count() <= 65_536 && !body.contains('\0')
}
pub(super) const SUGGESTION_PREFIX: &str = "```suggestion\n";
pub(super) const SUGGESTION_SUFFIX: &str = "\n```";

fn file_comment_body(body: &str, suggestion: bool) -> Cow<'_, str> {
    if suggestion {
        Cow::Owned(format!("{SUGGESTION_PREFIX}{body}{SUGGESTION_SUFFIX}"))
    } else {
        Cow::Borrowed(body)
    }
}

pub(super) fn suggestion_valid(body: &str) -> bool {
    body.chars().count() <= 65_536 - SUGGESTION_PREFIX.len() - SUGGESTION_SUFFIX.len()
        && !body
            .chars()
            .any(|ch| ch.is_control() && !matches!(ch, '\n' | '\t'))
        && !body
            .lines()
            .any(|line| line.trim_start_matches([' ', '\t']).starts_with("```"))
}

fn title_valid(title: &str, required: bool) -> bool {
    (!required || !title.trim().is_empty())
        && title.chars().count() <= 256
        && !title.contains(['\0', '\n', '\r'])
}
fn validate(path: &Path, request: &HostedWriteRequest) -> Result<(), AppError> {
    match request {
        HostedWriteRequest::CreatePull {
            head_remote,
            head_branch,
            base_branch,
            title,
            body,
            ..
        } => {
            if head_remote.is_empty() || !title_valid(title, true) || !body_valid(body) {
                return Err(refused(
                    "Enter a title of at most 256 characters and a description of at most 65536 characters.",
                ));
            }
            for branch in [head_branch, base_branch] {
                validate_branch_name(path, branch)?;
                let output = run_git(path, &["check-ref-format", &format!("refs/heads/{branch}")])?;
                ensure_success("validate the pull-request branch", &output)?;
            }
        }
        HostedWriteRequest::RequestReviewers {
            number,
            expected_head_oid,
            expected_account_id,
            expected_repository_id,
            selection,
            ..
        } => {
            if !positive_id(expected_repository_id) {
                return Err(stale());
            }
            hosting_reviewers::validate_scope(
                *number,
                expected_head_oid,
                Some(expected_account_id),
            )?;
            hosting_reviewers::validate_selection(selection)?;
        }
        HostedWriteRequest::Review {
            number,
            expected_head_oid,
            event,
            body,
        } => {
            if *number == 0
                || !body_valid(body)
                || (*event != HostedReviewEvent::Approve && body.trim().is_empty())
            {
                return Err(refused(
                    "Select a pull request and enter review text for a comment or change request.",
                ));
            }
            validate_commit_oid(expected_head_oid)?;
        }
        HostedWriteRequest::Reply {
            number,
            expected_head_oid,
            expected_account_id,
            comment_id,
            body,
        } => {
            if *number == 0
                || !positive_id(expected_account_id)
                || !positive_id(comment_id)
                || !body_valid(body)
                || body.trim().is_empty()
            {
                return Err(refused(
                    "Select a top-level review comment and enter reply text.",
                ));
            }
            validate_commit_oid(expected_head_oid)?;
        }
        HostedWriteRequest::FileComment {
            number,
            expected_head_oid,
            files_page,
            path,
            expected_blob_oid,
            line,
            suggestion,
            body,
        } => {
            if *number == 0
                || !(1..=hosting::MAX_CHANGED_FILE_PAGE).contains(files_page)
                || !hosting::file_comment_path_valid(path)
                || line.is_some_and(|anchor| {
                    anchor.line == 0
                        || anchor.start_line.is_some_and(|start| {
                            start == 0 || start >= anchor.line || anchor.line - start >= 100
                        })
                })
                || !body_valid(body)
                || body.trim().is_empty()
            {
                return Err(refused("Select a changed file and enter comment text."));
            }
            validate_commit_oid(expected_head_oid)?;
            validate_commit_oid(expected_blob_oid)?;
            if *suggestion
                && (!line.is_some_and(|anchor| anchor.side == hosting::HostedCommentSide::Right)
                    || !suggestion_valid(body))
            {
                return Err(refused(
                    "Suggestions require added lines and replacement text without a Markdown fence.",
                ));
            }
        }
        HostedWriteRequest::ThreadState {
            number,
            expected_head_oid,
            viewer_id,
            thread_id,
            ..
        } => {
            if *number == 0
                || *number > i32::MAX as u32
                || !hosting_threads::valid_node_id(viewer_id)
                || !hosting_threads::valid_node_id(thread_id)
            {
                return Err(refused("Select a valid GitHub conversation."));
            }
            validate_commit_oid(expected_head_oid)?;
        }
        HostedWriteRequest::CleanupBranch { revision, .. }
        | HostedWriteRequest::PullState { revision, .. } => {
            if revision.number == 0
                || !hosting_threads::valid_node_id(&revision.repository_node_id)
                || !hosting_threads::valid_node_id(&revision.pull_node_id)
            {
                return Err(stale());
            }
            validate_commit_oid(&revision.base_oid)?;
            validate_commit_oid(&revision.head_oid)?;
        }
        HostedWriteRequest::Merge {
            number,
            expected_head_oid,
            title,
            body,
            ..
        } => {
            if *number == 0 || !title_valid(title, false) || !body_valid(body) {
                return Err(refused("Select a pull request and valid merge text."));
            }
            validate_commit_oid(expected_head_oid)?;
        }
    }
    Ok(())
}
pub(crate) fn encode_segment(value: &str) -> String {
    let mut encoded = String::new();
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || b"-._~".contains(&byte) {
            encoded.push(char::from(byte));
        } else {
            use std::fmt::Write;
            write!(encoded, "%{byte:02X}").expect("write to String");
        }
    }
    encoded
}
pub(crate) trait Transport {
    fn cancellation(&self) -> CancellationToken {
        CancellationToken::default()
    }
    fn get(&mut self, endpoint: &str) -> Result<Value, AppError>;
    fn query_graphql(&mut self, _payload: &Value) -> Result<Value, AppError> {
        Err(refused("GitHub conversation queries are unavailable."))
    }
    fn write(
        &mut self,
        method: &'static str,
        endpoint: &str,
        payload: &Value,
    ) -> Result<Value, AppError>;
}

// A token snapshot binds every request in one preparation/execution to the same
// account even if the user switches gh's active account in another process.
pub(crate) struct CliTransport<'a> {
    token: String,
    cancellation: &'a CancellationToken,
}
impl<'a> CliTransport<'a> {
    pub(crate) fn new(cancellation: &'a CancellationToken) -> Result<Self, AppError> {
        let mut command = crate::host_command("gh");
        command
            .args(["auth", "token", "--hostname", "github.com"])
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
            .env("GH_PAGER", "cat");
        configure_process_tree(&mut command);
        let unavailable = || {
            AppError::new(
                "hostingAuthentication",
                "Could not obtain the selected GitHub CLI account.",
                Some("Authenticate with gh separately, then prepare a new request."),
            )
        };
        let (output, truncated) =
            run_cancellable_command_with_stdout_limit(command, cancellation, Some(8192)).map_err(
                |e| {
                    if e.kind == "operationCancelled" {
                        e
                    } else {
                        unavailable()
                    }
                },
            )?;
        if !output.status.success() || truncated {
            return Err(unavailable());
        }
        let token = std::str::from_utf8(&output.stdout)
            .map_err(|_| unavailable())?
            .trim()
            .to_owned();
        if token.is_empty() || !token.bytes().all(|b| b.is_ascii_graphic()) {
            return Err(unavailable());
        }
        Ok(Self {
            token,
            cancellation,
        })
    }
    fn command(&self, method: &str, endpoint: &str) -> Command {
        let mut command = hosting::api_command_for_method(endpoint, method);
        command
            .env("GH_TOKEN", &self.token)
            .env_remove("GITHUB_TOKEN");
        command
    }

    pub(crate) fn read_graphql(&self, payload: &Value) -> Result<Value, AppError> {
        let mut input = PrivatePayload::new(payload)?;
        let mut command = self.command("POST", "graphql");
        command
            .args(["--input", "-"])
            .stdin(Stdio::from(input.reader()?));
        hosting::request_command(command, self.cancellation)
    }
}
impl Transport for CliTransport<'_> {
    fn cancellation(&self) -> CancellationToken {
        self.cancellation.clone()
    }
    fn get(&mut self, endpoint: &str) -> Result<Value, AppError> {
        hosting::request_command(self.command("GET", endpoint), self.cancellation)
    }
    fn query_graphql(&mut self, payload: &Value) -> Result<Value, AppError> {
        self.read_graphql(payload)
    }
    fn write(
        &mut self,
        method: &'static str,
        endpoint: &str,
        payload: &Value,
    ) -> Result<Value, AppError> {
        let mut input = PrivatePayload::new(payload)?;
        let mut command = self.command(method, endpoint);
        command
            .args(["--input", "-"])
            .stdin(Stdio::from(input.reader()?));
        dispatch(command, self.cancellation)
    }
}

// The JSON is stdin, never command-line text. A private, create-new file avoids
// blocking a pipe writer before the cancellable process runner takes ownership.
struct PrivatePayload {
    directory: PathBuf,
    file: Option<fs::File>,
}
impl PrivatePayload {
    fn new(value: &Value) -> Result<Self, AppError> {
        let bytes =
            serde_json::to_vec(value).map_err(|_| refused("The request could not be encoded."))?;
        if bytes.len() > 1024 * 1024 {
            return Err(refused("The request exceeds the submission limit."));
        }
        let mut random = [0; 16];
        getrandom::fill(&mut random)
            .map_err(|_| refused("Could not allocate private request storage."))?;
        let suffix: String = random.iter().map(|b| format!("{b:02x}")).collect();
        let directory = std::env::temp_dir().join(format!("git-khronos-hosted-write-{suffix}"));
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        builder
            .create(&directory)
            .map_err(|_| refused("Could not allocate private request storage."))?;
        let result = (|| {
            let mut options = fs::OpenOptions::new();
            options.read(true).write(true).create_new(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            let mut file = options.open(directory.join("body.json"))?;
            file.write_all(&bytes)?;
            file.seek(SeekFrom::Start(0))?;
            Ok::<_, std::io::Error>(file)
        })();
        match result {
            Ok(file) => Ok(Self {
                directory,
                file: Some(file),
            }),
            Err(_) => {
                let _ = fs::remove_dir_all(directory);
                Err(refused("Could not prepare private request storage."))
            }
        }
    }
    fn reader(&mut self) -> Result<fs::File, AppError> {
        let file = self
            .file
            .as_mut()
            .expect("private payload retains its file until drop");
        file.seek(SeekFrom::Start(0))
            .and_then(|_| file.try_clone())
            .map_err(|_| refused("Could not read private request storage."))
    }
}
impl Drop for PrivatePayload {
    fn drop(&mut self) {
        // Close before removal on Windows as well as Unix.
        drop(self.file.take());
        let _ = fs::remove_file(self.directory.join("body.json"));
        let _ = fs::remove_dir(&self.directory);
    }
}
fn dispatch(command: Command, cancellation: &CancellationToken) -> Result<Value, AppError> {
    if cancellation.is_cancelled() {
        return Err(operation_cancelled());
    }
    let (output, truncated) =
        run_cancellable_command_with_stdout_limit(command, cancellation, Some(2 * 1024 * 1024))
            .map_err(|error| {
                if error.kind == "gitUnavailable" {
                    refused("The GitHub CLI could not be started. No request was submitted.")
                } else {
                    uncertain()
                }
            })?;
    if !output.status.success() || truncated {
        return Err(uncertain());
    }
    serde_json::from_slice(&output.stdout).map_err(|_| uncertain())
}
fn branch_oid(
    transport: &mut impl Transport,
    repository: &str,
    branch: &str,
) -> Result<String, AppError> {
    let value = transport.get(&format!(
        "repos/{repository}/branches/{}",
        encode_segment(branch)
    ))?;
    if text(&value, "name") != branch {
        return Err(stale());
    }
    oid(&value["commit"]["sha"])
}
fn local_branch_oid(path: &Path, branch: &str) -> Result<String, AppError> {
    let local = run_git(
        path,
        &[
            "show-ref",
            "--verify",
            "--hash",
            &format!("refs/heads/{branch}"),
        ],
    )?;
    ensure_success("inspect the local pull-request branch", &local)?;
    let local = String::from_utf8_lossy(&local.stdout).trim().to_owned();
    validate_commit_oid(&local)?;
    Ok(local)
}
fn verify_local_bindings(
    path: &Path,
    remote: &str,
    plan: &HostedWritePlan,
) -> Result<(), AppError> {
    if hosting::repository_for_remote(path, remote)? != plan.repository {
        return Err(stale());
    }
    if let HostedWriteRequest::CreatePull {
        head_remote,
        head_branch,
        ..
    } = &plan.request
        && (Some(hosting::repository_for_remote(path, head_remote)?) != plan.source_repository
            || local_branch_oid(path, head_branch)? != plan.head_oid)
    {
        return Err(stale());
    }
    Ok(())
}
fn prepare_with(
    path: &Path,
    remote: &str,
    request: HostedWriteRequest,
    transport: &mut impl Transport,
) -> Result<HostedWritePlan, AppError> {
    validate(path, &request)?;
    let repository = hosting::repository_for_remote(path, remote)?;
    if let HostedWriteRequest::RequestReviewers {
        expected_repository,
        ..
    } = &request
        && !repository.eq_ignore_ascii_case(expected_repository)
    {
        return Err(stale());
    }
    let account = transport.get("user")?;
    let actor = text(&account, "login");
    let actor_id = account["id"]
        .as_u64()
        .filter(|id| *id > 0)
        .map(|id| id.to_string())
        .ok_or_else(|| refused("The authenticated GitHub account ID could not be identified."))?;
    if actor.is_empty() || actor.len() > 256 || actor.chars().any(char::is_control) {
        return Err(refused(
            "The authenticated GitHub account could not be identified.",
        ));
    }
    let mut reply_target = None;
    let mut thread_target = None;
    let mut line_excerpt = None;
    let mut line_patch_fingerprint = None;
    let mut cleanup_destination_state = None;
    let (source_repository, head_oid, base_oid, base_branch) = match &request {
        HostedWriteRequest::CreatePull {
            head_remote,
            head_branch,
            base_branch,
            ..
        } => {
            let source = hosting::repository_for_remote(path, head_remote)?;
            if source.eq_ignore_ascii_case(&repository) && head_branch == base_branch {
                return Err(refused("Choose different source and destination branches."));
            }
            let local = local_branch_oid(path, head_branch)?;
            let head = branch_oid(transport, &source, head_branch)?;
            if head != local {
                return Err(refused(
                    "The remote source branch differs from the local branch. Push the intended commit, then prepare again.",
                ));
            }
            let base = branch_oid(transport, &repository, base_branch)?;
            (Some(source), head, base, base_branch.clone())
        }
        HostedWriteRequest::CleanupBranch { revision, branch } => {
            if repository != revision.repository {
                return Err(stale());
            }
            let pull = transport.get(&format!("repos/{repository}/pulls/{}", revision.number))?;
            if hosting_cleanup::source(&pull, revision) != Some(branch.as_str()) {
                return Err(stale());
            }
            cleanup_destination_state = Some(hosting_cleanup::available(
                path,
                remote,
                revision,
                branch,
                |endpoint| transport.get(endpoint),
            )?);
            (
                None,
                revision.head_oid.clone(),
                revision.base_oid.clone(),
                text(&pull["base"], "ref"),
            )
        }
        HostedWriteRequest::PullState { revision, action } => {
            if repository != revision.repository {
                return Err(stale());
            }
            let pull = transport.get(&format!("repos/{repository}/pulls/{}", revision.number))?;
            let base_branch = text(&pull["base"], "ref");
            if hosting_pr_commits::capture_revision(&repository, revision.number, &pull).as_ref()
                != Some(revision)
                || hosting::pull_action(&pull) != Some(*action)
                || base_branch.is_empty()
                || base_branch.chars().any(char::is_control)
            {
                return Err(refused(
                    "The pull request, revision or state changed. Reload before preparing a new action.",
                ));
            }
            (
                None,
                revision.head_oid.clone(),
                revision.base_oid.clone(),
                base_branch,
            )
        }
        HostedWriteRequest::ThreadState {
            number,
            expected_head_oid,
            viewer_id,
            thread_id,
            resolve,
        } => {
            let payload = json!({"query": hosting_threads::THREAD_TARGET_QUERY, "variables": {"id": thread_id}});
            let value = transport.query_graphql(&payload).map_err(|error| {
                if error.kind == "operationCancelled" { error } else {
                    refused("The conversation could not be verified. Reload it before preparing another request.")
                }
            })?;
            let data = hosting_threads::graphql_data(&value).map_err(|_| stale())?;
            let node = &data["node"];
            let pull = &node["pullRequest"];
            if data["viewer"]["id"].as_str() != Some(viewer_id)
                || node["id"].as_str() != Some(thread_id)
                || pull["number"].as_u64() != Some(u64::from(*number))
                || pull["headRefOid"].as_str() != Some(expected_head_oid)
                || !text(&pull["repository"], "nameWithOwner").eq_ignore_ascii_case(&repository)
            {
                return Err(refused(
                    "The account, pull request or conversation changed. Reload the conversation.",
                ));
            }
            let target =
                hosting_threads::thread_summary(&repository, *number, node).map_err(|_| stale())?;
            if target.resolved == *resolve || !target.can_change_state {
                return Err(refused(
                    "The conversation state or your permission changed. Reload the conversation.",
                ));
            }
            let base_branch = text(pull, "baseRefName");
            if base_branch.is_empty()
                || base_branch.len() > 1024
                || base_branch.chars().any(char::is_control)
            {
                return Err(stale());
            }
            thread_target = Some(target);
            (
                None,
                expected_head_oid.clone(),
                oid(&pull["baseRefOid"])?,
                base_branch,
            )
        }
        HostedWriteRequest::Review {
            number,
            expected_head_oid,
            ..
        }
        | HostedWriteRequest::Reply {
            number,
            expected_head_oid,
            ..
        }
        | HostedWriteRequest::FileComment {
            number,
            expected_head_oid,
            ..
        }
        | HostedWriteRequest::RequestReviewers {
            number,
            expected_head_oid,
            ..
        }
        | HostedWriteRequest::Merge {
            number,
            expected_head_oid,
            ..
        } => {
            let pull_endpoint = format!("repos/{repository}/pulls/{number}");
            let pull = transport.get(&pull_endpoint)?;
            if text(&pull, "state") != "open" || pull["merged"].as_bool() == Some(true) {
                return Err(refused("This pull request is no longer open."));
            }
            if !text(&pull["base"]["repo"], "full_name").eq_ignore_ascii_case(&repository) {
                return Err(stale());
            }
            let head = oid(&pull["head"]["sha"])?;
            if &head != expected_head_oid {
                return Err(stale());
            }
            if let HostedWriteRequest::FileComment {
                files_page,
                path,
                expected_blob_oid,
                line,
                ..
            } = &request
            {
                let files = transport.get(&hosting::changed_file_endpoint(
                    &repository,
                    *number,
                    *files_page,
                ))?;
                let mut matching = files
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|file| file["filename"].as_str() == Some(path.as_str()));
                let file = matching.next();
                if file.and_then(hosting::comment_blob_oid) != Some(expected_blob_oid.as_str())
                    || matching.next().is_some()
                    || (line.is_none() && file.is_some_and(|file| file["status"] == "removed"))
                {
                    return Err(refused(
                        "The changed file no longer matches the inspected page. Reload the pull request before commenting.",
                    ));
                }
                if let Some(anchor) = line {
                    let (excerpt, fingerprint) = file
                        .and_then(|file| reviewed_line_anchor(file, *anchor))
                        .ok_or_else(|| refused(
                            "The selected line or range is no longer verifiable in this patch. Reload the pull request before commenting.",
                        ))?;
                    line_excerpt = Some(excerpt);
                    line_patch_fingerprint = Some(fingerprint);
                }
                let after = transport.get(&pull_endpoint)?;
                if after["state"] != pull["state"]
                    || after["merged"] != pull["merged"]
                    || after["head"]["sha"] != pull["head"]["sha"]
                    || after["base"]["sha"] != pull["base"]["sha"]
                    || after["base"]["ref"] != pull["base"]["ref"]
                    || after["base"]["repo"]["full_name"] != pull["base"]["repo"]["full_name"]
                {
                    return Err(stale());
                }
            }
            if let HostedWriteRequest::Reply {
                expected_account_id,
                comment_id,
                ..
            } = &request
            {
                if expected_account_id != &actor_id {
                    return Err(stale());
                }
                let comment =
                    transport.get(&format!("repos/{repository}/pulls/comments/{comment_id}"))?;
                if comment["id"].as_u64().map(|id| id.to_string()).as_ref() != Some(comment_id)
                    || !matches_comment_pull(&comment, &repository, *number)
                    || !comment["in_reply_to_id"].is_null()
                {
                    return Err(refused(
                        "This top-level review comment no longer matches the selected pull request.",
                    ));
                }
                let path = text(&comment, "path");
                let body = comment["body"]
                    .as_str()
                    .filter(|body| body_valid(body))
                    .ok_or_else(|| {
                        refused("The provider did not return reviewable comment text.")
                    })?;
                let updated_at = text(&comment, "updated_at");
                if path.is_empty()
                    || path.len() > 4096
                    || path.contains('\0')
                    || updated_at.is_empty()
                    || updated_at.len() > 64
                {
                    return Err(refused(
                        "The provider did not identify this review comment.",
                    ));
                }
                reply_target = Some(HostedReplyTarget {
                    author: text(&comment["user"], "login"),
                    path,
                    body: body.to_owned(),
                    updated_at,
                });
            }
            if let HostedWriteRequest::RequestReviewers {
                expected_repository_id,
                expected_account_id,
                selection,
                ..
            } = &request
            {
                if expected_account_id != &actor_id {
                    return Err(stale());
                }
                hosting_reviewers::check_selected(
                    transport,
                    hosting_reviewers::ReviewerTarget {
                        repository: &repository,
                        repository_id: expected_repository_id,
                        number: *number,
                        head: &head,
                    },
                    &actor_id,
                    &pull,
                    selection,
                )?;
            }
            if matches!(request, HostedWriteRequest::Merge { .. })
                && (pull["draft"].as_bool() != Some(false)
                    || pull["mergeable"].as_bool() != Some(true))
            {
                return Err(refused(
                    "The provider has not confirmed that this open, non-draft pull request can merge. Reload its current state.",
                ));
            }
            let base_branch = text(&pull["base"], "ref");
            if base_branch.is_empty() {
                return Err(refused(
                    "The provider did not identify the destination branch.",
                ));
            }
            (None, head, oid(&pull["base"]["sha"])?, base_branch)
        }
    };
    if hosting::repository_for_remote(path, remote)? != repository {
        return Err(stale());
    }
    let plan = HostedWritePlan {
        repository,
        actor,
        actor_id,
        source_repository,
        head_oid,
        base_oid,
        base_branch,
        reply_target,
        thread_target,
        line_excerpt,
        line_patch_fingerprint,
        cleanup_destination_state,
        request,
    };
    verify_local_bindings(path, remote, &plan)?;
    Ok(plan)
}

fn reviewed_line_anchor(file: &Value, anchor: HostedCommentAnchor) -> Option<(String, String)> {
    let lines = hosting::comment_lines(file)?;
    let matches_side = |line: &&hosting::HostedCommentLine| line.side == anchor.side;
    let end = lines
        .iter()
        .filter(matches_side)
        .find(|line| line.line == anchor.line)?;
    let excerpt = if let Some(start) = anchor.start_line {
        let selected = lines
            .iter()
            .filter(matches_side)
            .filter(|line| (start..=end.line).contains(&line.line));
        if start < end.range_start || selected.clone().count() != (end.line - start + 1) as usize {
            return None;
        }
        selected
            .map(|line| {
                format!(
                    "{}: {}",
                    line.line,
                    if line.excerpt.is_empty() {
                        "Blank line"
                    } else {
                        &line.excerpt
                    }
                )
            })
            .collect::<Vec<_>>()
            .join("\n")
    } else {
        end.excerpt.clone()
    };
    let mut hash = gix::hash::hasher(gix::hash::Kind::Sha256);
    hash.update(file["patch"].as_str()?.as_bytes());
    Some((excerpt, hash.try_finalize().ok()?.to_string()))
}

pub fn prepare_hosted_write(
    path: &Path,
    remote: &str,
    request: HostedWriteRequest,
    cancellation: &CancellationToken,
) -> Result<HostedWritePlan, AppError> {
    validate(path, &request)?;
    prepare_with(path, remote, request, &mut CliTransport::new(cancellation)?)
}
fn execute_with(
    path: &Path,
    remote: &str,
    plan: &HostedWritePlan,
    transport: &mut impl Transport,
) -> Result<HostedWriteReceipt, AppError> {
    verify_local_bindings(path, remote, plan)?;
    let current = prepare_with(path, remote, plan.request.clone(), transport)?;
    if current.reply_target != plan.reply_target {
        return Err(refused(
            "The parent comment changed. Prepare and review a fresh reply.",
        ));
    }
    if current != *plan {
        return Err(stale());
    }
    if let HostedWriteRequest::CleanupBranch { revision, branch } = &plan.request {
        hosting_cleanup::remove(
            path,
            remote,
            plan.cleanup_destination_state
                .as_deref()
                .ok_or_else(stale)?,
            branch,
            &plan.head_oid,
            &transport.cancellation(),
        )?;
        return Ok(HostedWriteReceipt {
            repository: plan.repository.clone(),
            number: revision.number,
            url: format!(
                "https://github.com/{}/pull/{}",
                plan.repository, revision.number
            ),
            actor: plan.actor.clone(),
            commit_oid: plan.head_oid.clone(),
            notice: Some(format!(
                "Git confirmed deletion of refs/heads/{branch} on {remote}. Local branches were not deleted."
            )),
            reviewer_outcome: None,
        });
    }
    if let HostedWriteRequest::RequestReviewers {
        number,
        expected_repository_id,
        selection,
        ..
    } = &plan.request
    {
        let outcome = hosting_reviewers::request_once(
            transport,
            &plan.repository,
            *number,
            &plan.head_oid,
            expected_repository_id,
            selection,
        )?;
        return Ok(HostedWriteReceipt {
            repository: plan.repository.clone(),
            number: *number,
            url: format!("https://github.com/{}/pull/{number}", plan.repository),
            actor: plan.actor.clone(),
            commit_oid: plan.head_oid.clone(),
            notice: None,
            reviewer_outcome: Some(outcome),
        });
    }
    let prefix = format!("repos/{}/pulls", plan.repository);
    if let HostedWriteRequest::PullState { revision, action } = &plan.request {
        use hosting::HostedPullStateAction::{Close, Reopen};
        let endpoint = format!("{prefix}/{}", revision.number);
        let (desired, next_action) = match action {
            Close => ("closed", Reopen),
            Reopen => ("open", Close),
        };
        let confirms = |pull: &Value| {
            hosting_pr_commits::capture_revision(&plan.repository, revision.number, pull).as_ref()
                == Some(revision)
                && hosting::pull_action(pull) == Some(next_action)
                && text(&pull["base"], "ref") == plan.base_branch
        };
        verify_local_bindings(path, remote, plan)?;
        let reply = transport.write("PATCH", &endpoint, &json!({"state":desired}));
        // PATCH has no expected-head condition. Require the exact response
        // and a fresh observation. A matching GET alone cannot prove who acted.
        let confirmed = match reply {
            Ok(pull) => confirms(&pull),
            Err(error) if error.kind == "hostingWriteUncertain" => false,
            Err(error) => return Err(error),
        };
        let observed = transport.get(&endpoint).map_err(|_| uncertain())?;
        if !confirmed || !confirms(&observed) {
            return Err(uncertain());
        }
        return Ok(HostedWriteReceipt {
            repository: plan.repository.clone(),
            number: revision.number,
            url: format!(
                "https://github.com/{}/pull/{}",
                plan.repository, revision.number
            ),
            actor: plan.actor.clone(),
            commit_oid: plan.head_oid.clone(),
            notice: Some(format!(
                "GitHub confirmed the pull request is {desired}. No branch was deleted."
            )),
            reviewer_outcome: None,
        });
    }
    let (method, endpoint, payload, number) = match &plan.request {
        HostedWriteRequest::CleanupBranch { .. }
        | HostedWriteRequest::RequestReviewers { .. }
        | HostedWriteRequest::PullState { .. } => {
            unreachable!("reconciled above")
        }
        HostedWriteRequest::CreatePull {
            head_branch,
            base_branch,
            title,
            body,
            draft,
            ..
        } => {
            let (owner, name) = plan
                .source_repository
                .as_ref()
                .and_then(|r| r.split_once('/'))
                .ok_or_else(stale)?;
            (
                "POST",
                prefix,
                json!({"head":format!("{owner}:{head_branch}"),"head_repo":name,"base":base_branch,"title":title,"body":body,"draft":draft}),
                None,
            )
        }
        HostedWriteRequest::Review {
            number,
            event,
            body,
            ..
        } => (
            "POST",
            format!("{prefix}/{number}/reviews"),
            json!({"commit_id":plan.head_oid,"event":event.api(),"body":body}),
            Some(*number),
        ),
        HostedWriteRequest::Reply {
            number,
            comment_id,
            body,
            ..
        } => (
            "POST",
            format!("{prefix}/{number}/comments/{comment_id}/replies"),
            json!({"body":body}),
            Some(*number),
        ),
        HostedWriteRequest::ThreadState {
            number,
            thread_id,
            resolve,
            ..
        } => (
            "POST",
            "graphql".into(),
            hosting_threads::change_payload(thread_id, *resolve),
            Some(*number),
        ),
        HostedWriteRequest::FileComment {
            number,
            path,
            line,
            suggestion,
            body,
            ..
        } => {
            let mut payload = json!({"body":file_comment_body(body, *suggestion),"path":path,"commit_id":plan.head_oid,
                "subject_type":if line.is_some() { "line" } else { "file" }});
            if let Some(anchor) = line {
                payload["line"] = json!(anchor.line);
                payload["side"] = json!(anchor.side.as_str());
                if let Some(start) = anchor.start_line {
                    payload["start_line"] = json!(start);
                    payload["start_side"] = json!(anchor.side.as_str());
                }
            }
            (
                "POST",
                format!("{prefix}/{number}/comments"),
                payload,
                Some(*number),
            )
        }
        HostedWriteRequest::Merge {
            number,
            method,
            title,
            body,
            ..
        } => {
            let mut payload = json!({"sha":plan.head_oid,"merge_method":method.api()});
            if !title.is_empty() {
                payload["commit_title"] = json!(title);
            }
            if !body.is_empty() {
                payload["commit_message"] = json!(body);
            }
            (
                "PUT",
                format!("{prefix}/{number}/merge"),
                payload,
                Some(*number),
            )
        }
    };
    verify_local_bindings(path, remote, plan)?;
    let value = transport.write(method, &endpoint, &payload)?;
    let number = number
        .or_else(|| {
            value["number"]
                .as_u64()
                .and_then(|n| u32::try_from(n).ok())
                .filter(|n| *n > 0)
        })
        .ok_or_else(uncertain)?;
    let mut notice = None;
    let mut anchor = String::new();
    let (actor, actor_id, commit_oid) = match &plan.request {
        HostedWriteRequest::CleanupBranch { .. }
        | HostedWriteRequest::RequestReviewers { .. }
        | HostedWriteRequest::PullState { .. } => {
            unreachable!("reconciled above")
        }
        HostedWriteRequest::CreatePull {
            head_branch,
            base_branch,
            ..
        } => {
            if text(&value["head"], "ref") != *head_branch
                || text(&value["base"], "ref") != *base_branch
                || !text(&value["base"]["repo"], "full_name").eq_ignore_ascii_case(&plan.repository)
                || !plan.source_repository.as_ref().is_some_and(|source| {
                    text(&value["head"]["repo"], "full_name").eq_ignore_ascii_case(source)
                })
            {
                return Err(uncertain());
            }
            let actual = oid(&value["head"]["sha"]).map_err(|_| uncertain())?;
            if actual != plan.head_oid {
                notice = Some("The pull request was created, but its source moved during submission. Review the current change before continuing.".into());
            }
            let actual_base = oid(&value["base"]["sha"]).map_err(|_| uncertain())?;
            if actual_base != plan.base_oid {
                let message = "The destination advanced during creation. Review the current comparison before continuing.";
                notice = Some(
                    notice.map_or_else(|| message.to_owned(), |prior| format!("{prior} {message}")),
                );
            }
            (
                text(&value["user"], "login"),
                value["user"]["id"]
                    .as_u64()
                    .map(|id| id.to_string())
                    .unwrap_or_default(),
                actual,
            )
        }
        HostedWriteRequest::Review { event, .. } => {
            if value["id"].as_u64().is_none_or(|id| id == 0)
                || text(&value, "state") != event.state()
                || text(&value, "commit_id") != plan.head_oid
            {
                return Err(uncertain());
            }
            (
                text(&value["user"], "login"),
                value["user"]["id"]
                    .as_u64()
                    .map(|id| id.to_string())
                    .unwrap_or_default(),
                plan.head_oid.clone(),
            )
        }
        HostedWriteRequest::Reply {
            comment_id, body, ..
        } => {
            let id = value["id"]
                .as_u64()
                .filter(|id| *id > 0)
                .ok_or_else(uncertain)?;
            if id.to_string() == *comment_id
                || value["in_reply_to_id"]
                    .as_u64()
                    .map(|id| id.to_string())
                    .as_ref()
                    != Some(comment_id)
                || !matches_comment_pull(&value, &plan.repository, number)
                || value["body"].as_str() != Some(body.as_str())
            {
                return Err(uncertain());
            }
            anchor = format!("#discussion_r{id}");
            (
                text(&value["user"], "login"),
                value["user"]["id"]
                    .as_u64()
                    .map(|id| id.to_string())
                    .unwrap_or_default(),
                plan.head_oid.clone(),
            )
        }
        HostedWriteRequest::FileComment {
            path,
            line,
            suggestion,
            body,
            ..
        } => {
            let id = value["id"]
                .as_u64()
                .filter(|id| *id > 0)
                .ok_or_else(uncertain)?;
            let scope_matches = if let Some(anchor) = line {
                let start_matches = if let Some(start) = anchor.start_line {
                    value["original_start_line"].as_u64() == Some(u64::from(start))
                        && value["start_side"].as_str() == Some(anchor.side.as_str())
                } else {
                    value["original_start_line"].is_null() && value["start_line"].is_null()
                };
                value["original_line"].as_u64() == Some(u64::from(anchor.line))
                    && value["side"].as_str() == Some(anchor.side.as_str())
                    && start_matches
                    && (value["subject_type"].is_null()
                        || value["subject_type"].as_str() == Some("line"))
            } else {
                value["subject_type"].as_str() == Some("file")
            };
            if !matches_comment_pull(&value, &plan.repository, number)
                || value["body"].as_str() != Some(file_comment_body(body, *suggestion).as_ref())
                || value["path"].as_str() != Some(path.as_str())
                || value["original_commit_id"].as_str() != Some(plan.head_oid.as_str())
                || !scope_matches
                || !value["in_reply_to_id"].is_null()
            {
                return Err(uncertain());
            }
            anchor = format!("#discussion_r{id}");
            (
                text(&value["user"], "login"),
                value["user"]["id"]
                    .as_u64()
                    .map(|id| id.to_string())
                    .unwrap_or_default(),
                plan.head_oid.clone(),
            )
        }
        HostedWriteRequest::Merge { .. } => {
            if value["merged"].as_bool() != Some(true) {
                return Err(uncertain());
            }
            (
                plan.actor.clone(),
                plan.actor_id.clone(),
                oid(&value["sha"]).map_err(|_| uncertain())?,
            )
        }
        HostedWriteRequest::ThreadState {
            thread_id, resolve, ..
        } => {
            if !hosting_threads::confirms_change(&value, thread_id, *resolve) {
                return Err(uncertain());
            }
            (
                plan.actor.clone(),
                plan.actor_id.clone(),
                plan.head_oid.clone(),
            )
        }
    };
    if actor_id != plan.actor_id || !actor.eq_ignore_ascii_case(&plan.actor) {
        let message = "The provider reported a different or unavailable submitting identity. Inspect the result before taking another action.";
        notice =
            Some(notice.map_or_else(|| message.to_owned(), |prior| format!("{prior} {message}")));
    }
    Ok(HostedWriteReceipt {
        repository: plan.repository.clone(),
        number,
        url: plan
            .thread_target
            .as_ref()
            .and_then(|target| target.url.clone())
            .unwrap_or_else(|| {
                format!(
                    "https://github.com/{}/pull/{number}{anchor}",
                    plan.repository
                )
            }),
        actor,
        commit_oid,
        notice,
        reviewer_outcome: None,
    })
}
pub fn execute_hosted_write(
    path: &Path,
    remote: &str,
    plan: &HostedWritePlan,
    cancellation: &CancellationToken,
) -> Result<HostedWriteReceipt, AppError> {
    validate(path, &plan.request)?;
    execute_with(path, remote, plan, &mut CliTransport::new(cancellation)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    const BRANCH: &str = "feature/slash+percent%";
    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let mut bytes = [0; 16];
            getrandom::fill(&mut bytes).unwrap();
            let name: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
            let fixture = Self(std::env::temp_dir().join(format!("khronos-hosted-fixture-{name}")));
            fs::create_dir(&fixture.0).unwrap();
            fixture.git(&["init", "--template=", "-q", "-b", "main"]);
            fs::create_dir(fixture.0.join("owned-hooks")).unwrap();
            fixture.git(&[
                "config",
                "core.hooksPath",
                fixture.0.join("owned-hooks").to_str().unwrap(),
            ]);
            fixture.git(&["config", "core.fsmonitor", "false"]);
            fixture.git(&["config", "user.name", "Owned fixture"]);
            fixture.git(&["config", "user.email", "owned@example.test"]);
            fixture.git(&["config", "commit.gpgsign", "false"]);
            fs::write(fixture.0.join("file.txt"), "base\n").unwrap();
            fixture.git(&["add", "file.txt"]);
            fixture.git(&["commit", "-qm", "Owned base"]);
            fixture.git(&["branch", BRANCH]);
            fixture.git(&[
                "remote",
                "add",
                "origin",
                "https://github.com/team/upstream.git",
            ]);
            fixture.git(&["remote", "add", "fork", "git@github.com:person/fork.git"]);
            fixture
        }
        fn git(&self, args: &[&str]) -> String {
            let output = run_git(&self.0, args).unwrap();
            assert!(
                output.status.success(),
                "Git fixture failed: {}",
                String::from_utf8_lossy(&output.stderr)
            );
            String::from_utf8(output.stdout).unwrap().trim().to_owned()
        }
        fn transport(&self) -> OwnedTransport {
            OwnedTransport {
                actor: "owned-author".into(),
                actor_id: 501,
                head: self.git(&["rev-parse", "HEAD"]),
                base: "b".repeat(40),
                reads: Vec::new(),
                writes: Vec::new(),
                response: json!({}),
                state: "open".into(),
                draft: json!(false),
                mergeable: json!(true),
                comment: json!({"id":31,"pull_request_url":"https://api.github.com/repos/team/upstream/pulls/7",
                    "path":"file.txt","body":"Original parent","updated_at":"2026-01-01T00:00:00Z","user":{"login":"parent-author"}}),
                files: json!([{"sha":"d".repeat(40),"filename":"dir/file.txt","status":"renamed"}]),
                thread: Value::Null,
                move_base_on_file_read: false,
                alter_source_after_read: None,
            }
        }
        fn state(&self) -> (String, Vec<u8>, Vec<u8>) {
            (
                self.git(&["show-ref"]),
                fs::read(self.0.join(".git/index")).unwrap(),
                fs::read(self.0.join("file.txt")).unwrap(),
            )
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    struct OwnedTransport {
        actor: String,
        actor_id: u64,
        head: String,
        base: String,
        reads: Vec<String>,
        writes: Vec<(String, String, Value)>,
        response: Value,
        state: String,
        draft: Value,
        mergeable: Value,
        comment: Value,
        files: Value,
        thread: Value,
        move_base_on_file_read: bool,
        alter_source_after_read: Option<PathBuf>,
    }
    impl OwnedTransport {
        fn created(&self) -> Value {
            json!({"number":17,"user":{"login":self.actor,"id":self.actor_id},"head":{"sha":self.head,"ref":BRANCH,"repo":{"full_name":"person/fork"}},"base":{"ref":"main","sha":self.base,"repo":{"full_name":"team/upstream"}},"html_url":"https://untrusted.example/never-open"})
        }
    }
    impl Transport for OwnedTransport {
        fn query_graphql(&mut self, payload: &Value) -> Result<Value, AppError> {
            assert_eq!(payload["query"], hosting_threads::THREAD_TARGET_QUERY);
            assert_eq!(payload["variables"], json!({"id":"PRRT_owned"}));
            self.reads.push("graphql query".into());
            Ok(self.thread.clone())
        }
        fn get(&mut self, endpoint: &str) -> Result<Value, AppError> {
            self.reads.push(endpoint.to_owned());
            match endpoint {
                "user" => Ok(json!({"login":self.actor,"id":self.actor_id})),
                "repos/person/fork/branches/feature%2Fslash%2Bpercent%25" => {
                    Ok(json!({"name":BRANCH,"commit":{"sha":self.head}}))
                }
                "repos/team/upstream/branches/main" => {
                    if let Some(path) = self.alter_source_after_read.take() {
                        run_mutation(
                            &path,
                            &[
                                "remote",
                                "set-url",
                                "fork",
                                "https://github.com/other/changed.git",
                            ],
                            "change owned fixture remote",
                        )
                        .unwrap();
                    }
                    Ok(json!({"name":"main","commit":{"sha":self.base}}))
                }
                "repos/team/upstream/pulls/7" => Ok(
                    json!({"number":7,"node_id":"PR_owned","state":self.state,"merged":false,"draft":self.draft,"mergeable":self.mergeable,"head":{"sha":self.head},"base":{"sha":self.base,"ref":"main","repo":{"full_name":"team/upstream","node_id":"R_owned"}}}),
                ),
                "repos/team/upstream/pulls/comments/31" => Ok(self.comment.clone()),
                "repos/team/upstream/pulls/7/files?per_page=50&page=2" => {
                    if self.move_base_on_file_read {
                        self.base = "e".repeat(40);
                    }
                    Ok(self.files.clone())
                }
                _ => panic!("Unowned fixture endpoint: {endpoint}"),
            }
        }
        fn write(
            &mut self,
            method: &'static str,
            endpoint: &str,
            payload: &Value,
        ) -> Result<Value, AppError> {
            self.writes
                .push((method.into(), endpoint.into(), payload.clone()));
            if method == "PATCH" {
                assert_eq!(endpoint, "repos/team/upstream/pulls/7");
                self.state = payload["state"].as_str().unwrap().into();
                if self.response.is_null() {
                    return Err(uncertain());
                }
                return self.get(endpoint);
            }
            Ok(self.response.clone())
        }
    }
    #[test]
    fn merged_source_cleanup_keeps_moved_and_local_refs() {
        let f = Fixture::new();
        f.git(&["init", "--bare", "--template=", "-q", "destination.git"]);
        f.git(&["remote", "add", "owned", "./destination.git"]);
        f.git(&["push", "owned", "main", BRANCH]);
        let original = f.git(&["rev-parse", "HEAD"]);
        let state = review_push_destination(&f.0, "owned").unwrap().state;
        let delete = |oid: &str| {
            hosting_cleanup::remove(
                &f.0,
                "owned",
                &state,
                BRANCH,
                oid,
                &CancellationToken::default(),
            )
        };
        f.git(&["commit", "--allow-empty", "-qm", "Moved source"]);
        f.git(&["push", "owned", &format!("HEAD:refs/heads/{BRANCH}")]);
        let moved = f.git(&["rev-parse", "HEAD"]);
        let before = f.state();
        let refs = || f.git(&["ls-remote", "--heads", "owned"]);
        let advertised = refs();
        assert!(delete(&original).is_err());
        assert_eq!(advertised, refs());
        assert_eq!(before, f.state());
        delete(&moved).unwrap();
        assert_eq!(refs(), format!("{original}\trefs/heads/main"));
        assert_eq!(f.git(&["rev-parse", BRANCH]), original);
        assert_eq!(f.git(&["rev-parse", "HEAD"]), moved);
        assert_eq!(f.state().1, before.1);
        assert_eq!(f.state().2, before.2);
    }

    #[test]
    fn merged_source_cleanup_requires_exact_unprotected_same_repository_tip() {
        let f = Fixture::new();
        let mut provider = f.transport();
        let mut pull = provider.get("repos/team/upstream/pulls/7").unwrap();
        pull["merged"] = json!(true);
        pull["state"] = json!("closed");
        pull["head"]["ref"] = json!(BRANCH);
        pull["head"]["repo"] =
            json!({"node_id":"R_owned","full_name":"team/upstream","default_branch":"main"});
        let revision = hosting_pr_commits::capture_revision("team/upstream", 7, &pull).unwrap();
        assert_eq!(hosting_cleanup::source(&pull, &revision), Some(BRANCH));
        for (pointer, value) in [
            ("/merged", json!(false)),
            ("/state", json!("open")),
            ("/head/repo/node_id", json!("R_fork")),
            ("/head/repo/full_name", json!("other/upstream")),
            ("/head/repo/default_branch", json!(BRANCH)),
            ("/base/ref", json!(BRANCH)),
            ("/head/sha", json!("c".repeat(40))),
        ] {
            let mut changed = pull.clone();
            *changed.pointer_mut(pointer).unwrap() = value;
            assert!(hosting_cleanup::source(&changed, &revision).is_none());
        }
        let check = |protected: bool, oid: &str| {
            hosting_cleanup::available(&f.0, "origin", &revision, BRANCH, |endpoint| {
                assert_eq!(
                    endpoint,
                    "repos/team/upstream/branches/feature%2Fslash%2Bpercent%25"
                );
                Ok(json!({"name":BRANCH,"protected":protected,"commit":{"sha":oid}}))
            })
        };
        assert!(check(false, &provider.head).is_ok());
        assert!(check(true, &provider.head).is_err());
        assert!(check(false, &provider.base).is_err());
        f.git(&[
            "remote",
            "set-url",
            "--push",
            "origin",
            "https://github.com/other/upstream.git",
        ]);
        assert!(check(false, &provider.head).is_err());
        assert!(provider.writes.is_empty());
    }
    #[test]
    fn reviewed_pull_state_checks_identity_and_reconciles_without_replaying() {
        use hosting::HostedPullStateAction::{Close, Reopen};
        let fixture = Fixture::new();
        let before = fixture.state();
        let mut provider = fixture.transport();
        let endpoint = "repos/team/upstream/pulls/7";
        let revision = hosting_pr_commits::capture_revision(
            "team/upstream",
            7,
            &provider.get(endpoint).unwrap(),
        )
        .unwrap();
        for (action, state) in [(Close, "closed"), (Reopen, "open")] {
            let request = HostedWriteRequest::PullState {
                revision: revision.clone(),
                action,
            };
            let plan = prepare_with(&fixture.0, "origin", request.clone(), &mut provider).unwrap();
            let writes = provider.writes.len();
            provider.actor_id += 1;
            assert!(execute_with(&fixture.0, "origin", &plan, &mut provider).is_err());
            provider.actor_id -= 1;
            let original = std::mem::replace(&mut provider.head, "c".repeat(40));
            assert!(execute_with(&fixture.0, "origin", &plan, &mut provider).is_err());
            provider.head = original;
            assert_eq!(provider.writes.len(), writes);
            let receipt = execute_with(&fixture.0, "origin", &plan, &mut provider).unwrap();
            assert!(receipt.notice.unwrap().contains(state));
            assert_eq!(
                provider.writes[writes],
                ("PATCH".into(), endpoint.into(), json!({"state":state}))
            );
            assert!(prepare_with(&fixture.0, "origin", request, &mut provider).is_err());
        }
        let plan = prepare_with(
            &fixture.0,
            "origin",
            HostedWriteRequest::PullState {
                revision,
                action: Close,
            },
            &mut provider,
        )
        .unwrap();
        provider.response = Value::Null;
        assert_eq!(
            execute_with(&fixture.0, "origin", &plan, &mut provider)
                .unwrap_err()
                .kind,
            "hostingWriteUncertain"
        );
        assert_eq!(provider.state, "closed");
        assert_eq!(provider.reads.last().unwrap(), endpoint);
        assert_eq!(provider.writes.len(), 3);
        assert_eq!(fixture.state(), before);
    }

    fn create() -> HostedWriteRequest {
        HostedWriteRequest::CreatePull {
            head_remote: "fork".into(),
            head_branch: BRANCH.into(),
            base_branch: "main".into(),
            title: "Literal $(do-not-run)".into(),
            body: "Original fixture\nsecond line".into(),
            draft: true,
        }
    }
    fn review(head: &str, event: HostedReviewEvent) -> HostedWriteRequest {
        HostedWriteRequest::Review {
            number: 7,
            expected_head_oid: head.into(),
            event,
            body: "Owned review text".into(),
        }
    }
    fn merge(head: &str, method: HostedMergeMethod) -> HostedWriteRequest {
        HostedWriteRequest::Merge {
            number: 7,
            expected_head_oid: head.into(),
            method,
            title: String::new(),
            body: String::new(),
        }
    }

    fn thread_state(head: &str, resolve: bool) -> HostedWriteRequest {
        HostedWriteRequest::ThreadState {
            number: 7,
            expected_head_oid: head.into(),
            viewer_id: "U_owned".into(),
            thread_id: "PRRT_owned".into(),
            resolve,
        }
    }

    fn thread_target(transport: &OwnedTransport, resolved: bool) -> Value {
        json!({"data":{"viewer":{"id":"U_owned"},"node":{
            "id":"PRRT_owned","path":"file.txt","line":7,"isResolved":resolved,"isOutdated":false,
            "viewerCanResolve":!resolved,"viewerCanUnresolve":resolved,
            "pullRequest":{"number":7,"headRefOid":transport.head,"baseRefOid":transport.base,
                "baseRefName":"main","repository":{"nameWithOwner":"team/upstream"}},
            "comments":{"nodes":[{"fullDatabaseId":"31","author":{"login":"parent-author"}}]}
        }}})
    }

    #[test]
    fn resolving_and_reopening_use_one_exact_provider_mutation_without_touching_git() {
        let fixture = Fixture::new();
        let before = fixture.state();
        for (resolve, operation) in [
            (true, "resolveReviewThread"),
            (false, "unresolveReviewThread"),
        ] {
            let mut transport = fixture.transport();
            transport.thread = thread_target(&transport, !resolve);
            let request = thread_state(&transport.head, resolve);
            let plan = prepare_with(&fixture.0, "origin", request, &mut transport).unwrap();
            assert_eq!(plan.thread_target.as_ref().unwrap().resolved, !resolve);
            assert!(transport.writes.is_empty());
            transport.response =
                json!({"data":{operation:{"thread":{"id":"PRRT_owned","isResolved":resolve}}}});
            let receipt = execute_with(&fixture.0, "origin", &plan, &mut transport).unwrap();
            assert!(receipt.url.ends_with("/pull/7#discussion_r31"));
            assert_eq!(transport.writes.len(), 1);
            let (method, endpoint, payload) = &transport.writes[0];
            assert_eq!((method.as_str(), endpoint.as_str()), ("POST", "graphql"));
            assert_eq!(payload["variables"], json!({"id":"PRRT_owned"}));
            assert!(
                payload["query"]
                    .as_str()
                    .unwrap()
                    .contains(&format!("{operation}(input: {{threadId: $id}})"))
            );
        }
        assert_eq!(fixture.state(), before);
    }

    #[test]
    fn conversation_write_refuses_stale_binding_and_never_replays_an_unclear_receipt() {
        let fixture = Fixture::new();
        let mut transport = fixture.transport();
        let initial = thread_target(&transport, false);
        transport.thread = initial.clone();
        let plan = prepare_with(
            &fixture.0,
            "origin",
            thread_state(&transport.head, true),
            &mut transport,
        )
        .unwrap();
        for (pointer, replacement) in [
            ("/data/node/isResolved", json!(true)),
            ("/data/node/viewerCanResolve", json!(false)),
            ("/data/node/pullRequest/number", json!(8)),
            ("/data/node/pullRequest/headRefOid", json!("b".repeat(40))),
            (
                "/data/node/pullRequest/repository/nameWithOwner",
                json!("other/upstream"),
            ),
            ("/data/viewer/id", json!("U_other")),
        ] {
            transport.thread = initial.clone();
            *transport.thread.pointer_mut(pointer).unwrap() = replacement;
            assert_eq!(
                execute_with(&fixture.0, "origin", &plan, &mut transport)
                    .unwrap_err()
                    .kind,
                "hostingWriteRefused",
                "{pointer}"
            );
            assert!(transport.writes.is_empty());
        }
        transport.thread = initial;
        transport.response = json!({"data":{"resolveReviewThread":{"thread":{"id":"PRRT_owned","isResolved":true}}},
            "errors":[{"message":"opaque provider detail"}]});
        assert_eq!(
            execute_with(&fixture.0, "origin", &plan, &mut transport)
                .unwrap_err()
                .kind,
            "hostingWriteUncertain"
        );
        assert_eq!(transport.writes.len(), 1);
    }

    #[test]
    fn reply_checks_the_parent_account_and_head_and_only_posts_the_reviewed_body() {
        let fixture = Fixture::new();
        let mut transport = fixture.transport();
        let before = fixture.state();
        let request = HostedWriteRequest::Reply {
            number: 7,
            expected_head_oid: transport.head.clone(),
            expected_account_id: "501".into(),
            comment_id: "31".into(),
            body: "Reviewed <reply>\nsecond line".into(),
        };
        let prepare = |transport: &mut OwnedTransport| {
            prepare_with(&fixture.0, "origin", request.clone(), transport)
        };
        let plan = prepare(&mut transport).unwrap();
        assert_eq!(plan.reply_target.as_ref().unwrap().body, "Original parent");
        assert!(transport.writes.is_empty());
        let execute =
            |transport: &mut OwnedTransport| execute_with(&fixture.0, "origin", &plan, transport);

        transport.actor_id = 502;
        assert!(execute(&mut transport).is_err());
        transport.actor_id = 501;
        transport.comment["body"] = json!("Edited parent");
        assert!(execute(&mut transport).is_err());
        transport.comment["body"] = json!("Original parent");
        transport.comment["in_reply_to_id"] = json!(30);
        assert!(execute(&mut transport).is_err());
        transport.comment["in_reply_to_id"] = Value::Null;
        transport.comment["pull_request_url"] =
            json!("https://api.github.com/repos/team/upstream/pulls/8");
        assert!(execute(&mut transport).is_err());
        transport.comment["pull_request_url"] =
            json!("https://api.github.com/repos/team/upstream/pulls/7");
        let head = std::mem::replace(&mut transport.head, "c".repeat(40));
        assert!(execute(&mut transport).is_err());
        transport.head = head;
        assert!(transport.writes.is_empty());

        transport.response = json!({"id":32,"in_reply_to_id":31,"body":"Reviewed <reply>\nsecond line",
            "user":{"login":transport.actor,"id":transport.actor_id},"pull_request_url":transport.comment["pull_request_url"]});
        let receipt = execute(&mut transport).unwrap();
        assert_eq!(
            receipt.url,
            "https://github.com/team/upstream/pull/7#discussion_r32"
        );
        assert_eq!(
            transport.writes,
            [(
                "POST".into(),
                "repos/team/upstream/pulls/7/comments/31/replies".into(),
                json!({"body":"Reviewed <reply>\nsecond line"})
            )]
        );
        assert_eq!(fixture.state(), before);
    }

    #[test]
    fn reply_with_a_mismatched_response_is_uncertain_without_a_second_post() {
        let fixture = Fixture::new();
        let mut transport = fixture.transport();
        let plan = prepare_with(
            &fixture.0,
            "origin",
            HostedWriteRequest::Reply {
                number: 7,
                expected_head_oid: transport.head.clone(),
                expected_account_id: "501".into(),
                comment_id: "31".into(),
                body: "Owned reply".into(),
            },
            &mut transport,
        )
        .unwrap();
        transport.response = json!({"id":32,"in_reply_to_id":30,"body":"Owned reply",
            "user":{"login":transport.actor,"id":transport.actor_id},"pull_request_url":transport.comment["pull_request_url"]});
        let error = execute_with(&fixture.0, "origin", &plan, &mut transport).unwrap_err();
        assert_eq!(error.kind, "hostingWriteUncertain");
        assert_eq!(transport.writes.len(), 1);
    }

    #[test]
    fn file_comment_requires_a_unique_unchanged_file_and_publishes_only_at_file_scope() {
        let fixture = Fixture::new();
        let before = fixture.state();
        let mut transport = fixture.transport();
        let request = HostedWriteRequest::FileComment {
            number: 7,
            expected_head_oid: transport.head.clone(),
            files_page: 2,
            path: "dir/file.txt".into(),
            expected_blob_oid: "d".repeat(40),
            line: None,
            suggestion: false,
            body: "Whole file <comment>".into(),
        };
        let prepare = |transport: &mut OwnedTransport| {
            prepare_with(&fixture.0, "origin", request.clone(), transport)
        };
        transport.move_base_on_file_read = true;
        assert!(prepare(&mut transport).is_err());
        transport.move_base_on_file_read = false;
        let plan = prepare(&mut transport).unwrap();
        let execute =
            |transport: &mut OwnedTransport| execute_with(&fixture.0, "origin", &plan, transport);
        let files = transport.files.clone();
        transport.files[0]["status"] = json!("removed");
        assert!(execute(&mut transport).is_err());
        transport.files[0]["status"] = json!("renamed");
        transport.files[0]["sha"] = json!("f".repeat(40));
        assert!(execute(&mut transport).is_err());
        transport.files = json!([files[0], files[0]]);
        assert!(execute(&mut transport).is_err());
        transport.files = files;
        assert!(transport.writes.is_empty());
        transport.response = json!({"id":33,"original_commit_id":transport.head,"path":"dir/file.txt","subject_type":"file",
            "body":"Whole file <comment>","user":{"login":transport.actor,"id":transport.actor_id},
            "pull_request_url":"https://api.github.com/repos/team/upstream/pulls/7"});
        let receipt = execute(&mut transport).unwrap();
        assert_eq!(
            receipt.url,
            "https://github.com/team/upstream/pull/7#discussion_r33"
        );
        assert_eq!(
            transport.writes,
            [(
                "POST".into(),
                "repos/team/upstream/pulls/7/comments".into(),
                json!({"body":"Whole file <comment>","path":"dir/file.txt","commit_id":transport.head,"subject_type":"file"})
            )]
        );
        assert_eq!(fixture.state(), before);
    }

    #[test]
    fn line_comment_revalidates_the_added_line_and_sends_only_one_right_side_anchor() {
        let fixture = Fixture::new();
        let mut transport = fixture.transport();
        let file = &mut transport.files[0];
        file["patch"] = json!("@@ -6,2 +6,2 @@\n keep\n-old\n+added");
        file["additions"] = json!(1);
        file["deletions"] = json!(1);
        let request = |line| HostedWriteRequest::FileComment {
            number: 7,
            expected_head_oid: fixture.git(&["rev-parse", "HEAD"]),
            files_page: 2,
            path: "dir/file.txt".into(),
            expected_blob_oid: "d".repeat(40),
            line: Some(HostedCommentAnchor {
                line,
                side: hosting::HostedCommentSide::Right,
                start_line: None,
            }),
            suggestion: false,
            body: "Line review".into(),
        };
        assert!(prepare_with(&fixture.0, "origin", request(6), &mut transport).is_err());
        let plan = prepare_with(&fixture.0, "origin", request(7), &mut transport).unwrap();
        assert_eq!(plan.line_excerpt.as_deref(), Some("added"));
        let patch = std::mem::replace(
            &mut transport.files[0]["patch"],
            json!("@@ -6,2 +6,2 @@\n keep\n-old"),
        );
        assert!(execute_with(&fixture.0, "origin", &plan, &mut transport).is_err());
        assert!(transport.writes.is_empty());
        transport.files[0]["patch"] = patch;
        transport.response = json!({"id":33,"original_commit_id":transport.head,"path":"dir/file.txt","subject_type":"line",
            "body":"Line review","user":{"login":transport.actor,"id":transport.actor_id},"original_line":7,"side":"RIGHT",
            "pull_request_url":"https://api.github.com/repos/team/upstream/pulls/7"});
        let receipt = execute_with(&fixture.0, "origin", &plan, &mut transport).unwrap();
        assert_eq!(
            receipt.url,
            "https://github.com/team/upstream/pull/7#discussion_r33"
        );
        assert_eq!(
            transport.writes,
            [(
                "POST".into(),
                "repos/team/upstream/pulls/7/comments".into(),
                json!({"body":"Line review","path":"dir/file.txt","commit_id":transport.head,"subject_type":"line","line":7,"side":"RIGHT"})
            )]
        );
    }

    #[test]
    fn removed_file_comment_checks_the_old_side_and_rejects_mismatched_receipts() {
        use hosting::HostedCommentSide::{Left, Right};
        let fixture = Fixture::new();
        let before = fixture.state();
        let mut transport = fixture.transport();
        let file = &mut transport.files[0];
        file["status"] = json!("removed");
        file["patch"] = json!("@@ -1,2 +0,0 @@\n-first\n-removed");
        file["additions"] = json!(0);
        file["deletions"] = json!(2);
        let request = |side| HostedWriteRequest::FileComment {
            number: 7,
            expected_head_oid: fixture.git(&["rev-parse", "HEAD"]),
            files_page: 2,
            path: "dir/file.txt".into(),
            expected_blob_oid: "d".repeat(40),
            line: Some(HostedCommentAnchor {
                line: 2,
                side,
                start_line: None,
            }),
            suggestion: false,
            body: "Review removal".into(),
        };
        assert!(prepare_with(&fixture.0, "origin", request(Right), &mut transport).is_err());
        let plan = prepare_with(&fixture.0, "origin", request(Left), &mut transport).unwrap();
        assert_eq!(plan.line_excerpt.as_deref(), Some("removed"));
        transport.files[0]["patch"] = json!("@@ -1,2 +0,0 @@\n-first\n-different");
        assert!(execute_with(&fixture.0, "origin", &plan, &mut transport).is_err());
        assert!(transport.writes.is_empty());
        transport.files[0]["patch"] = json!("@@ -1,2 +0,0 @@\n-first\n-removed");
        transport.response = json!({"id":33,"original_commit_id":transport.head,"path":"dir/file.txt","subject_type":"line",
            "body":"Review removal","user":{"login":transport.actor,"id":transport.actor_id},"original_line":2,"side":"RIGHT",
            "pull_request_url":"https://api.github.com/repos/team/upstream/pulls/7"});
        let err = execute_with(&fixture.0, "origin", &plan, &mut transport).unwrap_err();
        assert_eq!(err.kind, uncertain().kind);
        assert_eq!(transport.writes.len(), 1);
        assert_eq!(
            transport.writes[0].2,
            json!({"body":"Review removal","path":"dir/file.txt","commit_id":transport.head,"subject_type":"line","line":2,"side":"LEFT"})
        );
        assert_eq!(fixture.state(), before);
    }

    #[test]
    fn line_range_revalidates_the_complete_patch_and_its_receipt_endpoints() {
        use hosting::HostedCommentSide::{Left, Right};
        let fixture = Fixture::new();
        let mut transport = fixture.transport();
        let patch = format!(
            "@@ -6,3 +6,6 @@\n-old\n+one\n+{}suffix\n+three\n keep\n+isolated\n tail",
            "x".repeat(80)
        );
        let file = &mut transport.files[0];
        file["patch"] = json!(patch);
        file["additions"] = json!(4);
        file["deletions"] = json!(1);
        let request = |start, end, side| HostedWriteRequest::FileComment {
            number: 7,
            expected_head_oid: fixture.git(&["rev-parse", "HEAD"]),
            files_page: 2,
            path: "dir/file.txt".into(),
            expected_blob_oid: "d".repeat(40),
            line: Some(HostedCommentAnchor {
                line: end,
                side,
                start_line: Some(start),
            }),
            suggestion: false,
            body: "Review these lines".into(),
        };
        for invalid in [
            request(6, 6, Right),
            request(6, 10, Right),
            request(6, 8, Left),
        ] {
            assert!(prepare_with(&fixture.0, "origin", invalid, &mut transport).is_err());
        }
        let plan =
            prepare_with(&fixture.0, "origin", request(6, 8, Right), &mut transport).unwrap();
        assert_eq!(
            plan.line_excerpt,
            Some(format!("6: one\n7: {}\n8: three", "x".repeat(80)))
        );
        transport.files[0]["patch"] = json!(patch.replace("suffix", "changed after the excerpt"));
        assert!(execute_with(&fixture.0, "origin", &plan, &mut transport).is_err());
        assert!(transport.writes.is_empty());
        transport.files[0]["patch"] = json!(patch);
        transport.response = json!({"id":33,"original_commit_id":transport.head,"path":"dir/file.txt","subject_type":"line",
            "body":"Review these lines","user":{"login":transport.actor,"id":transport.actor_id},"original_line":8,"side":"RIGHT",
            "original_start_line":6,"start_side":"LEFT","pull_request_url":"https://api.github.com/repos/team/upstream/pulls/7"});
        let err = execute_with(&fixture.0, "origin", &plan, &mut transport).unwrap_err();
        assert_eq!(err.kind, uncertain().kind);
        assert_eq!(transport.writes.len(), 1);
        assert_eq!(
            transport.writes[0].2,
            json!({"body":"Review these lines","path":"dir/file.txt","commit_id":transport.head,"subject_type":"line",
                "line":8,"side":"RIGHT","start_line":6,"start_side":"RIGHT"})
        );
    }

    #[test]
    fn suggestions_are_right_side_only_and_send_one_exact_fenced_replacement() {
        use hosting::HostedCommentSide::{Left, Right};
        let fixture = Fixture::new();
        let before = fixture.state();
        let mut transport = fixture.transport();
        transport.files[0]["patch"] = json!("@@ -7 +7,2 @@\n-old\n+one\n+two");
        transport.files[0]["additions"] = json!(2);
        transport.files[0]["deletions"] = json!(1);
        let request = |side: Option<hosting::HostedCommentSide>, body: &str| {
            HostedWriteRequest::FileComment {
                number: 7,
                expected_head_oid: fixture.git(&["rev-parse", "HEAD"]),
                files_page: 2,
                path: "dir/file.txt".into(),
                expected_blob_oid: "d".repeat(40),
                line: side.map(|side| HostedCommentAnchor {
                    line: 8,
                    side,
                    start_line: Some(7),
                }),
                suggestion: true,
                body: body.into(),
            }
        };
        for invalid in [
            request(None, "text"),
            request(Some(Left), "text"),
            request(Some(Right), "text\n  ```\n@mention"),
        ] {
            assert!(prepare_with(&fixture.0, "origin", invalid, &mut transport).is_err());
        }
        assert!(transport.reads.is_empty());
        let replacement = "  <strong>Owned</strong>\n\tsecond";
        let expected = "```suggestion\n  <strong>Owned</strong>\n\tsecond\n```";
        let plan = prepare_with(
            &fixture.0,
            "origin",
            request(Some(Right), replacement),
            &mut transport,
        )
        .unwrap();
        assert!(transport.writes.is_empty());
        transport.response = json!({"id":33,"original_commit_id":transport.head,"path":"dir/file.txt","subject_type":"line",
            "body":expected,"user":{"login":transport.actor,"id":transport.actor_id},"original_line":8,"side":"RIGHT",
            "original_start_line":7,"start_side":"RIGHT","pull_request_url":"https://api.github.com/repos/team/upstream/pulls/7"});
        assert!(execute_with(&fixture.0, "origin", &plan, &mut transport).is_ok());
        assert_eq!(
            transport.writes,
            [(
                "POST".into(),
                "repos/team/upstream/pulls/7/comments".into(),
                json!({"body":expected,"path":"dir/file.txt","commit_id":transport.head,"subject_type":"line",
                     "line":8,"side":"RIGHT","start_line":7,"start_side":"RIGHT"})
            )]
        );
        assert_eq!(fixture.state(), before);
    }

    #[test]
    fn fork_creation_previews_and_submits_exact_fields_without_changing_local_git() {
        let fixture = Fixture::new();
        fs::write(fixture.0.join("file.txt"), "dirty contents must remain\n").unwrap();
        let before = fixture.state();
        let mut transport = fixture.transport();
        let plan = prepare_with(&fixture.0, "origin", create(), &mut transport).unwrap();
        assert!(transport.writes.is_empty());
        assert_eq!(plan.source_repository.as_deref(), Some("person/fork"));
        assert_eq!(plan.actor, "owned-author");
        transport.response = transport.created();
        let receipt = execute_with(&fixture.0, "origin", &plan, &mut transport).unwrap();
        assert_eq!(
            transport.writes,
            [(
                "POST".into(),
                "repos/team/upstream/pulls".into(),
                json!({"head":format!("person:{BRANCH}"),"head_repo":"fork","base":"main","title":"Literal $(do-not-run)","body":"Original fixture\nsecond line","draft":true})
            )]
        );
        assert_eq!(receipt.url, "https://github.com/team/upstream/pull/17");
        assert_eq!(receipt.commit_oid, transport.head);
        assert!(receipt.notice.is_none());
        assert_eq!(fixture.state(), before);
    }
    #[test]
    fn changed_account_commits_or_remotes_refuse_before_any_write() {
        for change in [
            "account",
            "account-id",
            "head",
            "base",
            "target-remote",
            "source-remote",
            "local-branch",
        ] {
            let fixture = Fixture::new();
            let mut transport = fixture.transport();
            let plan = prepare_with(&fixture.0, "origin", create(), &mut transport).unwrap();
            match change {
                "account" => transport.actor = "another-author".into(),
                "account-id" => transport.actor_id = 999,
                "head" => transport.head = "c".repeat(40),
                "base" => transport.base = "c".repeat(40),
                "target-remote" => {
                    fixture.git(&[
                        "remote",
                        "set-url",
                        "origin",
                        "https://github.com/team/changed.git",
                    ]);
                }
                "source-remote" => {
                    fixture.git(&[
                        "remote",
                        "set-url",
                        "fork",
                        "https://github.com/team/changed.git",
                    ]);
                }
                "local-branch" => {
                    fixture.git(&["commit", "--allow-empty", "-qm", "Concurrent commit"]);
                    fixture.git(&["branch", "-f", BRANCH, "HEAD"]);
                }
                _ => unreachable!(),
            }
            let before = fixture.state();
            assert!(
                execute_with(&fixture.0, "origin", &plan, &mut transport).is_err(),
                "{change}"
            );
            assert!(transport.writes.is_empty(), "{change}");
            assert_eq!(fixture.state(), before);
        }
    }
    #[test]
    fn a_source_remote_changed_during_preflight_invalidates_the_plan() {
        let fixture = Fixture::new();
        let mut transport = fixture.transport();
        transport.alter_source_after_read = Some(fixture.0.clone());
        assert!(prepare_with(&fixture.0, "origin", create(), &mut transport).is_err());
        assert!(transport.writes.is_empty());
    }
    #[test]
    fn each_review_decision_is_explicit_and_targets_the_reviewed_commit() {
        for event in [
            HostedReviewEvent::Approve,
            HostedReviewEvent::RequestChanges,
            HostedReviewEvent::Comment,
        ] {
            let fixture = Fixture::new();
            let before = fixture.state();
            let mut transport = fixture.transport();
            let request = review(&transport.head, event);
            let plan = prepare_with(&fixture.0, "origin", request, &mut transport).unwrap();
            transport.response = json!({"id":55,"user":{"login":transport.actor,"id":transport.actor_id},"commit_id":transport.head,"state":event.state()});
            let receipt = execute_with(&fixture.0, "origin", &plan, &mut transport).unwrap();
            assert_eq!(
                transport.writes,
                [(
                    "POST".into(),
                    "repos/team/upstream/pulls/7/reviews".into(),
                    json!({"commit_id":transport.head,"event":event.api(),"body":"Owned review text"})
                )]
            );
            assert_eq!(receipt.commit_oid, transport.head);
            assert_eq!(fixture.state(), before);
        }
    }
    #[test]
    fn every_merge_method_sends_the_provider_head_precondition_without_bypass_flags() {
        for method in [
            HostedMergeMethod::Merge,
            HostedMergeMethod::Squash,
            HostedMergeMethod::Rebase,
        ] {
            let fixture = Fixture::new();
            let before = fixture.state();
            let mut transport = fixture.transport();
            let request = merge(&transport.head, method);
            let plan = prepare_with(&fixture.0, "origin", request, &mut transport).unwrap();
            transport.response = json!({"merged":true,"sha":"c".repeat(40)});
            let receipt = execute_with(&fixture.0, "origin", &plan, &mut transport).unwrap();
            assert_eq!(
                transport.writes,
                [(
                    "PUT".into(),
                    "repos/team/upstream/pulls/7/merge".into(),
                    json!({"sha":transport.head,"merge_method":method.api()})
                )]
            );
            assert_eq!(receipt.commit_oid, "c".repeat(40));
            assert_eq!(fixture.state(), before);
        }
    }
    #[test]
    fn closed_draft_unknown_mergeability_and_changed_heads_never_submit() {
        for change in ["closed", "draft", "unknown", "conflict", "stale"] {
            let fixture = Fixture::new();
            let mut transport = fixture.transport();
            let request = merge(&transport.head, HostedMergeMethod::Merge);
            match change {
                "closed" => transport.state = "closed".into(),
                "draft" => transport.draft = json!(true),
                "unknown" => transport.mergeable = Value::Null,
                "conflict" => transport.mergeable = json!(false),
                "stale" => transport.head = "d".repeat(40),
                _ => unreachable!(),
            }
            assert!(
                prepare_with(&fixture.0, "origin", request, &mut transport).is_err(),
                "{change}"
            );
            assert!(transport.writes.is_empty());
        }
    }
    #[test]
    fn malformed_inputs_are_refused_before_provider_reads() {
        let fixture = Fixture::new();
        let mut transport = fixture.transport();
        for request in [
            HostedWriteRequest::Review {
                number: 0,
                expected_head_oid: transport.head.clone(),
                event: HostedReviewEvent::Approve,
                body: String::new(),
            },
            HostedWriteRequest::Review {
                number: 7,
                expected_head_oid: transport.head.clone(),
                event: HostedReviewEvent::Comment,
                body: String::new(),
            },
            HostedWriteRequest::Merge {
                number: 7,
                expected_head_oid: "bad".into(),
                method: HostedMergeMethod::Merge,
                title: String::new(),
                body: String::new(),
            },
            HostedWriteRequest::CreatePull {
                title: String::new(),
                head_remote: "fork".into(),
                head_branch: BRANCH.into(),
                base_branch: "main".into(),
                body: String::new(),
                draft: false,
            },
        ] {
            assert!(prepare_with(&fixture.0, "origin", request, &mut transport).is_err());
        }
        assert!(transport.reads.is_empty() && transport.writes.is_empty());
    }
    #[test]
    fn unconfirmed_reviews_and_merges_are_uncertain_and_never_replayed() {
        let fixture = Fixture::new();
        let mut transport = fixture.transport();
        let request = review(&transport.head, HostedReviewEvent::Approve);
        let plan = prepare_with(&fixture.0, "origin", request, &mut transport).unwrap();
        for response in [
            json!({}),
            json!({"id":42,"commit_id":transport.head,"state":"PENDING"}),
            json!({"id":42,"commit_id":"e".repeat(40),"state":"APPROVED"}),
        ] {
            transport.response = response;
            let count = transport.writes.len();
            assert_eq!(
                execute_with(&fixture.0, "origin", &plan, &mut transport)
                    .unwrap_err()
                    .kind,
                "hostingWriteUncertain"
            );
            assert_eq!(transport.writes.len(), count + 1);
        }
        let request = merge(&transport.head, HostedMergeMethod::Merge);
        let plan = prepare_with(&fixture.0, "origin", request, &mut transport).unwrap();
        transport.response = json!({"merged":false,"sha":"e".repeat(40)});
        let count = transport.writes.len();
        assert_eq!(
            execute_with(&fixture.0, "origin", &plan, &mut transport)
                .unwrap_err()
                .kind,
            "hostingWriteUncertain"
        );
        assert_eq!(transport.writes.len(), count + 1);
    }
    #[test]
    fn a_creation_race_reports_the_created_record_and_actual_head() {
        let fixture = Fixture::new();
        let mut transport = fixture.transport();
        let plan = prepare_with(&fixture.0, "origin", create(), &mut transport).unwrap();
        transport.response = transport.created();
        transport.response["head"]["sha"] = json!("f".repeat(40));
        transport.response["base"]["sha"] = json!("e".repeat(40));
        transport.response["user"]["login"] = json!("reported-renamed-account");
        let receipt = execute_with(&fixture.0, "origin", &plan, &mut transport).unwrap();
        assert_eq!(receipt.number, 17);
        assert_eq!(receipt.commit_oid, "f".repeat(40));
        let notice = receipt.notice.unwrap();
        assert!(
            notice.contains("moved")
                && notice.contains("destination advanced")
                && notice.contains("identity")
        );
    }
    #[test]
    fn request_content_is_private_stdin_and_pinned_credentials_are_not_arguments() {
        let token = CancellationToken::default();
        let transport = CliTransport {
            token: "owned-fixture-token".into(),
            cancellation: &token,
        };
        let command = transport.command("POST", "repos/team/upstream/pulls");
        let args: Vec<_> = command
            .get_args()
            .map(|a| a.to_string_lossy().into_owned())
            .collect();
        assert_eq!(
            &args[..5],
            ["api", "--hostname", "github.com", "--method", "POST"]
        );
        assert!(!args.iter().any(|a| a.contains("owned-fixture-token")));
        assert!(command.get_envs().any(
            |(k, v)| k == "GH_TOKEN" && v == Some(std::ffi::OsStr::new("owned-fixture-token"))
        ));
        let value = json!({"body":"literal $(do-not-run)\nprivate text"});
        let mut payload = PrivatePayload::new(&value).unwrap();
        let path = payload.directory.clone();
        let mut contents = String::new();
        payload
            .reader()
            .unwrap()
            .read_to_string(&mut contents)
            .unwrap();
        assert_eq!(serde_json::from_str::<Value>(&contents).unwrap(), value);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                fs::metadata(&path).unwrap().permissions().mode() & 0o777,
                0o700
            );
            assert_eq!(
                fs::metadata(path.join("body.json"))
                    .unwrap()
                    .permissions()
                    .mode()
                    & 0o777,
                0o600
            );
        }
        drop(payload);
        assert!(!path.exists());
    }
    #[cfg(unix)]
    #[test]
    fn dispatched_cli_failures_are_unknown_but_pre_cancelled_requests_do_not_start() {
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
        for script in [
            "printf 'private diagnostic' >&2; exit 1",
            "printf 'not-json'",
            "head -c 2100000 /dev/zero",
        ] {
            let error = dispatch(owned(script), &CancellationToken::default()).unwrap_err();
            assert_eq!(error.kind, "hostingWriteUncertain");
            assert!(!error.to_string().contains("private diagnostic"));
        }
        let token = CancellationToken::default();
        token.cancel();
        assert_eq!(
            dispatch(owned("exit 99"), &token).unwrap_err().kind,
            "operationCancelled"
        );
        let token = CancellationToken::default();
        let cancel = token.clone();
        let worker = thread::spawn(move || {
            thread::sleep(Duration::from_millis(150));
            cancel.cancel();
        });
        let before = std::time::Instant::now();
        let error = dispatch(owned("sleep 30"), &token).unwrap_err();
        worker.join().unwrap();
        assert_eq!(error.kind, "hostingWriteUncertain");
        assert!(before.elapsed() < Duration::from_secs(3));
    }
}
