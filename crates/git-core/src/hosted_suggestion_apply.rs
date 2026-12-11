use super::{
    AppError, CancellationToken, WorkingFileEdit, WorkingFileWriteStatus, WorkingTextEncoding,
    ensure_success, file_content, git_cancellation, hosting,
    hosting_writes::{CliTransport, Transport, matches_comment_pull, positive_id},
    open_working_file_edit, require_no_git_sequence, validate_commit_oid,
};
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};

const FILE_LIMIT: usize = 1024 * 1024;
const EXCERPT_LIMIT: usize = 16 * 1024;

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HostedSuggestionSelection {
    pub number: u32,
    pub head_oid: String,
    pub account_id: String,
    pub comment_id: String,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedSuggestionReview {
    pub path: String,
    pub head_oid: String,
    pub reference: String,
    pub start_line: u32,
    pub end_line: u32,
    pub original: String,
    pub replacement: String,
}

#[derive(Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HostedSuggestionReceipt {
    pub path: String,
    pub status: WorkingFileWriteStatus,
    pub warning: Option<String>,
}

#[derive(PartialEq, Eq)]
struct Source {
    path: String,
    suggestion: hosting::HostedInlineSuggestion,
}

pub struct HostedSuggestionPlan {
    path: PathBuf,
    selection: HostedSuggestionSelection,
    repository: String,
    remote: String,
    source: Source,
    pub review: HostedSuggestionReview,
    edit: WorkingFileEdit,
    replacement: String,
    index: Vec<u8>,
}

pub struct VerifiedHostedSuggestion(HostedSuggestionPlan);

fn refused(message: &str) -> AppError {
    AppError::new(
        "hostedSuggestionRefused",
        message,
        Some("Check the pull request and local file, then review the suggestion again."),
    )
}

fn load_source(
    transport: &mut impl Transport,
    repository: &str,
    selection: &HostedSuggestionSelection,
) -> Result<Source, AppError> {
    let prefix = format!("repos/{repository}/pulls/{}", selection.number);
    let expected_account = selection.account_id.parse::<u64>().ok();
    let expected_comment = selection.comment_id.parse::<u64>().ok();
    let correct_head = |value: &serde_json::Value| {
        value["number"].as_u64() == Some(u64::from(selection.number))
            && value["base"]["repo"]["full_name"]
                .as_str()
                .is_some_and(|name| name.eq_ignore_ascii_case(repository))
            && value["head"]["sha"].as_str() == Some(&selection.head_oid)
            && value["state"].as_str() == Some("open")
    };
    if transport.get("user")?["id"].as_u64() != expected_account
        || !correct_head(&transport.get(&prefix)?)
    {
        return Err(refused(
            "The GitHub account or open pull request head changed.",
        ));
    }
    let row = transport.get(&format!(
        "repos/{repository}/pulls/comments/{}",
        selection.comment_id
    ))?;
    let line = row["line"]
        .as_u64()
        .and_then(|line| u32::try_from(line).ok())
        .filter(|line| *line > 0);
    let Some((line, body, path)) = line
        .zip(row["body"].as_str().filter(|body| body.len() <= 4096))
        .zip(row["path"].as_str().filter(|path| path.len() <= 4096))
        .map(|((line, body), path)| (line, body, path))
        .filter(|_| {
            row["id"].as_u64() == expected_comment
                && matches_comment_pull(&row, repository, selection.number)
                && row["side"].as_str() == Some("RIGHT")
                && row["subject_type"].as_str() != Some("file")
                && row["commit_id"].as_str() == Some(&selection.head_oid)
                && row["in_reply_to_id"].is_null()
        })
    else {
        return Err(refused(
            "The comment no longer identifies a current head-side suggestion.",
        ));
    };
    let suggestion = hosting::inline_suggestion(&row, body, line, String::new)
        .filter(|value| value.end_line - value.start_line < 100)
        .ok_or_else(|| refused("The comment no longer contains one bounded replacement."))?;
    file_content::validate_file(path)?;
    if !correct_head(&transport.get(&prefix)?) {
        return Err(refused(
            "The pull request head changed while reading the suggestion.",
        ));
    }
    Ok(Source {
        path: path.into(),
        suggestion,
    })
}

fn local_index(path: &Path, file: &str) -> Result<Vec<u8>, AppError> {
    require_no_git_sequence(path)?;
    let flags = file_content::metadata_git(
        path,
        &["--literal-pathspecs", "ls-files", "-v", "-z", "--", file],
    )?;
    let mut tracked = b"H ".to_vec();
    tracked.extend_from_slice(file.as_bytes());
    tracked.push(0);
    if flags != tracked {
        return Err(refused(
            "The target must be an ordinary tracked file without hidden index flags.",
        ));
    }
    file_content::metadata_git(
        path,
        &[
            "--literal-pathspecs",
            "ls-files",
            "--stage",
            "-z",
            "--",
            file,
        ],
    )
}

fn matches_head(
    path: &Path,
    file: &str,
    head: &str,
    index: &[u8],
    text: &str,
) -> Result<bool, AppError> {
    let tree = file_content::metadata_git(
        path,
        &[
            "--no-replace-objects",
            "--literal-pathspecs",
            "ls-tree",
            "--full-tree",
            "-z",
            head,
            "--",
            file,
        ],
    )?;
    let Some(separator) = tree.iter().position(|&byte| byte == b'\t') else {
        return Ok(false);
    };
    let (header, tail) = tree.split_at(separator);
    let Some(name) = tail[1..].strip_suffix(&[0]) else {
        return Ok(false);
    };
    let fields = header.split(|&byte| byte == b' ').collect::<Vec<_>>();
    let [mode @ (b"100644" | b"100755"), b"blob", oid] = fields.as_slice() else {
        return Ok(false);
    };
    let oid =
        std::str::from_utf8(oid).map_err(|_| refused("Git returned an invalid blob identity."))?;
    validate_commit_oid(oid)?;
    let mode = if *mode == b"100644" {
        "100644"
    } else {
        "100755"
    };
    if name != file.as_bytes() || index != format!("{mode} {oid} 0\t{file}\0").as_bytes() {
        return Ok(false);
    }
    let (blob, truncated) = file_content::content_git(
        path,
        &["--no-replace-objects", "cat-file", "blob", oid],
        FILE_LIMIT,
    )?;
    ensure_success("read the reviewed head blob", &blob)?;
    Ok(!truncated && blob.stdout == text.as_bytes())
}

fn replacement(
    text: &str,
    suggestion: &hosting::HostedInlineSuggestion,
) -> Result<(String, String), AppError> {
    if !text.ends_with('\n') || text.contains('\r') {
        return Err(refused(
            "Local application currently requires UTF-8 text with LF line endings and a final newline.",
        ));
    }
    let mut lines = text.match_indices('\n').map(|(index, _)| index + 1);
    let start = if suggestion.start_line == 1 {
        0
    } else {
        lines
            .nth(suggestion.start_line as usize - 2)
            .ok_or_else(|| refused("The suggested range is outside the file."))?
    };
    let end = lines
        .nth((suggestion.end_line - suggestion.start_line) as usize)
        .ok_or_else(|| refused("The suggested range is outside the file."))?;
    if end - start > EXCERPT_LIMIT {
        return Err(refused("The original lines exceed the local review limit."));
    }
    let mut edited = String::with_capacity(text.len() + suggestion.replacement.len() + 1);
    edited.push_str(&text[..start]);
    if !suggestion.replacement.is_empty() {
        edited.push_str(&suggestion.replacement);
        edited.push('\n');
    }
    edited.push_str(&text[end..]);
    if edited == text || edited.len() > FILE_LIMIT {
        return Err(refused(
            "The replacement makes no change or exceeds the file limit.",
        ));
    }
    Ok((text[start..end].into(), edited))
}

fn prepare_local(
    path: &Path,
    selection: HostedSuggestionSelection,
    repository: String,
    remote: String,
    source: Source,
    cancellation: &CancellationToken,
) -> Result<HostedSuggestionPlan, AppError> {
    let index = git_cancellation::with(Some(cancellation), || local_index(path, &source.path))?;
    let edit = open_working_file_edit(
        path,
        &source.path,
        Some(WorkingTextEncoding::Utf8),
        cancellation,
    )?;
    let Some(reference) = edit
        .working_reference()
        .filter(|name| name.starts_with("refs/heads/"))
    else {
        return Err(refused(
            "Check out a local branch at the pull request head first.",
        ));
    };
    if edit.head_oid() != Some(selection.head_oid.as_str())
        || edit.read_only_reason().is_some()
        || edit.text().has_bom()
        || edit.encoded_byte_len() > FILE_LIMIT
    {
        return Err(refused(
            "A writable UTF-8 file on the exact pull request head is required.",
        ));
    }
    let text = edit.text().text();
    if !git_cancellation::with(Some(cancellation), || {
        matches_head(path, &source.path, &selection.head_oid, &index, text)
    })? {
        return Err(refused(
            "The target file or its index entry differs from the pull request head.",
        ));
    }
    let (original, replacement) = replacement(text, &source.suggestion)?;
    let review = HostedSuggestionReview {
        path: source.path.clone(),
        head_oid: selection.head_oid.clone(),
        reference: reference.into(),
        start_line: source.suggestion.start_line,
        end_line: source.suggestion.end_line,
        original,
        replacement: source.suggestion.replacement.clone(),
    };
    edit.verify_current(cancellation)?;
    if git_cancellation::with(Some(cancellation), || local_index(path, &source.path))? != index {
        return Err(refused(
            "The target index entry changed during preparation.",
        ));
    }
    Ok(HostedSuggestionPlan {
        path: path.into(),
        selection,
        repository,
        remote,
        source,
        review,
        edit,
        replacement,
        index,
    })
}

pub fn prepare_hosted_suggestion(
    path: &Path,
    remote: &str,
    selection: HostedSuggestionSelection,
    cancellation: &CancellationToken,
) -> Result<HostedSuggestionPlan, AppError> {
    if !cfg!(target_os = "linux")
        || selection.number == 0
        || !positive_id(&selection.account_id)
        || !positive_id(&selection.comment_id)
        || validate_commit_oid(&selection.head_oid).is_err()
    {
        return Err(refused(
            "Choose a valid GitHub suggestion in a supported Linux checkout.",
        ));
    }
    let repository = hosting::repository_for_remote(path, remote)?;
    let source = git_cancellation::inspect_within(Duration::from_secs(25), || {
        load_source(
            &mut CliTransport::new(cancellation)?,
            &repository,
            &selection,
        )
    })?;
    if hosting::repository_for_remote(path, remote)? != repository {
        return Err(refused("The GitHub remote changed during preparation."));
    }
    prepare_local(
        path,
        selection,
        repository,
        remote.into(),
        source,
        cancellation,
    )
}

impl HostedSuggestionPlan {
    pub fn revalidate_provider(
        self,
        path: &Path,
        cancellation: &CancellationToken,
    ) -> Result<VerifiedHostedSuggestion, AppError> {
        if path != self.path
            || hosting::repository_for_remote(path, &self.remote)? != self.repository
            || git_cancellation::inspect_within(Duration::from_secs(25), || {
                load_source(
                    &mut CliTransport::new(cancellation)?,
                    &self.repository,
                    &self.selection,
                )
            })? != self.source
        {
            return Err(refused(
                "The GitHub remote, comment or replacement changed after review.",
            ));
        }
        Ok(VerifiedHostedSuggestion(self))
    }
}

impl VerifiedHostedSuggestion {
    pub fn apply_local(
        self,
        path: &Path,
        cancellation: &CancellationToken,
    ) -> Result<HostedSuggestionReceipt, AppError> {
        let plan = self.0;
        if path != plan.path
            || hosting::repository_for_remote(path, &plan.remote)? != plan.repository
            || git_cancellation::with(Some(cancellation), || local_index(path, &plan.source.path))?
                != plan.index
        {
            return Err(refused(
                "The GitHub remote or target index entry changed after review.",
            ));
        }
        let saved = plan.edit.save(&plan.replacement, cancellation)?;
        Ok(HostedSuggestionReceipt {
            path: plan.source.path,
            status: saved.status,
            warning: saved.warning,
        })
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use std::{fs, time::SystemTime};

    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let root = std::env::temp_dir().join(format!(
                "git-khronos-suggestion-{}-{}",
                std::process::id(),
                SystemTime::now()
                    .duration_since(SystemTime::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            fs::create_dir(&root).unwrap();
            let fixture = Self(root);
            fixture.git(&["init", "-qb", "main"]);
            fixture.git(&["config", "user.email", "owned@example.test"]);
            fixture.git(&["config", "user.name", "Owned"]);
            fixture.git(&["config", "commit.gpgsign", "false"]);
            fs::write(fixture.0.join("file"), "first\nold\nold\nlast\n").unwrap();
            fixture.git(&["add", "file"]);
            fixture.git(&["commit", "-qm", "base"]);
            fixture.git(&[
                "remote",
                "add",
                "origin",
                "https://github.com/team/owned.git",
            ]);
            fixture
        }
        fn git(&self, arguments: &[&str]) -> String {
            let output = super::super::git_in(&self.0)
                .args(arguments)
                .output()
                .unwrap();
            assert!(
                output.status.success(),
                "{}",
                String::from_utf8_lossy(&output.stderr)
            );
            String::from_utf8(output.stdout).unwrap().trim_end().into()
        }
        fn review(&self, text: &str) -> Result<HostedSuggestionPlan, AppError> {
            prepare_local(
                &self.0,
                HostedSuggestionSelection {
                    number: 1,
                    head_oid: self.git(&["rev-parse", "HEAD"]),
                    account_id: "1".into(),
                    comment_id: "2".into(),
                },
                "team/owned".into(),
                "origin".into(),
                Source {
                    path: "file".into(),
                    suggestion: hosting::HostedInlineSuggestion {
                        start_line: 2,
                        end_line: 2,
                        replacement: text.into(),
                        url: String::new(),
                    },
                },
                &CancellationToken::default(),
            )
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).unwrap();
        }
    }

    #[test]
    fn hosted_suggestion_changes_only_the_exact_working_line_without_staging() {
        let fixture = Fixture::new();
        let index = fs::read(fixture.0.join(".git/index")).unwrap();
        let head = fixture.git(&["rev-parse", "HEAD"]);
        fs::write(fixture.0.join("unrelated"), "keep").unwrap();
        let plan = fixture.review("  new\n\tnext").unwrap();
        assert_eq!(plan.review.original, "old\n");
        let receipt = VerifiedHostedSuggestion(plan)
            .apply_local(&fixture.0, &CancellationToken::default())
            .unwrap();
        assert_eq!(receipt.status, WorkingFileWriteStatus::Saved);
        assert_eq!(
            fs::read_to_string(fixture.0.join("file")).unwrap(),
            "first\n  new\n\tnext\nold\nlast\n"
        );
        assert_eq!(fs::read(fixture.0.join(".git/index")).unwrap(), index);
        assert_eq!(fixture.git(&["rev-parse", "HEAD"]), head);
        assert_eq!(
            fs::read_to_string(fixture.0.join("unrelated")).unwrap(),
            "keep"
        );
    }

    #[test]
    fn hosted_suggestion_refuses_same_head_branch_switch_and_new_file_edits() {
        let fixture = Fixture::new();
        let plan = fixture.review("").unwrap();
        fixture.git(&["switch", "-qc", "alternate"]);
        assert!(
            VerifiedHostedSuggestion(plan)
                .apply_local(&fixture.0, &CancellationToken::default())
                .is_err()
        );
        assert_eq!(
            fs::read_to_string(fixture.0.join("file")).unwrap(),
            "first\nold\nold\nlast\n"
        );

        let plan = fixture.review("new").unwrap();
        fs::write(fixture.0.join("file"), "my changes\n").unwrap();
        assert!(
            VerifiedHostedSuggestion(plan)
                .apply_local(&fixture.0, &CancellationToken::default())
                .is_err()
        );
        assert!(fixture.review("new").is_err());
        assert_eq!(
            fs::read_to_string(fixture.0.join("file")).unwrap(),
            "my changes\n"
        );
    }

    #[test]
    fn hosted_suggestion_refuses_staged_mode_only_change() {
        let fixture = Fixture::new();
        fixture.git(&["update-index", "--chmod=+x", "file"]);
        assert!(fixture.review("new").is_err());
        assert_eq!(
            fs::read_to_string(fixture.0.join("file")).unwrap(),
            "first\nold\nold\nlast\n"
        );
    }
}
