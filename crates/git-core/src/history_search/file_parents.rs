//! Exact parent paths for one history row, not a reconstruction from --follow.
use super::*;

const MAX_PARENTS: usize = 16;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum HistoricalFileParentState {
    Present { path: String },
    Absent,
    Unavailable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HistoricalFileParent {
    pub oid: String,
    pub state: HistoricalFileParentState,
}

fn invalid() -> AppError {
    AppError::new(
        "invalidFileParentOutput",
        "Git returned invalid metadata for the selected file parent.",
        None,
    )
}

// Even on Git versions without --no-lazy-fetch, this lookup is local-only.
fn inspect(repo: &Path, args: &[&str], token: &CancellationToken) -> Result<Output, AppError> {
    run_bounded_git(
        repo,
        &args.iter().map(|arg| (*arg).to_owned()).collect::<Vec<_>>(),
        token,
        OUTPUT_LIMIT,
        &[("GIT_NO_LAZY_FETCH", "1"), ("GIT_ALLOW_PROTOCOL", "")],
    )
}

fn tree_has_file(
    repo: &Path,
    oid: &str,
    file: &str,
    token: &CancellationToken,
) -> Result<bool, AppError> {
    let output = inspect(
        repo,
        &[
            "--literal-pathspecs",
            "ls-tree",
            "--full-tree",
            "-z",
            oid,
            "--",
            file,
        ],
        token,
    )?;
    ensure_success("inspect exact path at a file-history revision", &output)?;
    if output.stdout.is_empty() {
        return Ok(false);
    }
    let record = output.stdout.strip_suffix(&[0]).ok_or_else(invalid)?;
    let tab = record
        .iter()
        .position(|byte| *byte == b'\t')
        .ok_or_else(invalid)?;
    if record.contains(&0) || &record[tab + 1..] != file.as_bytes() {
        return Err(invalid());
    }
    let mut fields = record[..tab].split(|byte| *byte == b' ');
    match (fields.next(), fields.next(), fields.next(), fields.next()) {
        (Some(b"100644" | b"100755" | b"120000"), Some(b"blob"), Some(_), None)
        | (Some(b"160000"), Some(b"commit"), Some(_), None) => Ok(true),
        (Some(b"040000"), Some(b"tree"), Some(_), None) => Ok(false),
        _ => Err(invalid()),
    }
}

fn renamed_from(
    repo: &Path,
    parent: &str,
    child: &str,
    file: &str,
    token: &CancellationToken,
) -> Result<Option<String>, AppError> {
    // A target-only pathspec here would remove the rename source from Git's
    // comparison. Read the bounded complete rename set for this parent.
    let output = inspect(
        repo,
        &[
            "diff-tree",
            "--no-commit-id",
            "-r",
            "--find-renames=50%",
            "-l1000",
            "--name-status",
            "-z",
            "--no-ext-diff",
            "--no-textconv",
            "--no-relative",
            parent,
            child,
        ],
        token,
    )?;
    ensure_success(
        "resolve the selected file against its exact parent",
        &output,
    )?;
    if !output.stderr.is_empty() {
        // Git can report success when its rename budget skipped candidates.
        // An incomplete comparison must not be presented as a missing file.
        return Err(AppError::new(
            "incompleteFileParentComparison",
            "Git could not finish rename detection for this parent within the inspection budget.",
            None,
        ));
    }
    if output.stdout.is_empty() {
        return Ok(None);
    }
    let body = output.stdout.strip_suffix(&[0]).ok_or_else(invalid)?;
    let mut fields = body.split(|byte| *byte == 0);
    while let Some(status) = fields.next() {
        let source = fields
            .next()
            .filter(|field| !field.is_empty())
            .ok_or_else(invalid)?;
        match status.first() {
            Some(b'R' | b'C') => {
                let target = fields
                    .next()
                    .filter(|field| !field.is_empty())
                    .ok_or_else(invalid)?;
                if status.first() == Some(&b'R') && target == file.as_bytes() {
                    let source = std::str::from_utf8(source).map_err(|_| {
                        AppError::new(
                            "unsupportedPathEncoding",
                            "The parent file has a non-UTF-8 path.",
                            None,
                        )
                    })?;
                    validate_relative_path(source, "invalidPath", "Invalid parent file path.")?;
                    return Ok(Some(source.into()));
                }
            }
            Some(b'A' | b'D' | b'M' | b'T' | b'B' | b'U' | b'X') => {}
            _ => return Err(invalid()),
        }
    }
    Ok(None)
}

pub fn file_history_parents(
    repo: &Path,
    oid: &str,
    file: &str,
    token: &CancellationToken,
) -> Result<Vec<HistoricalFileParent>, AppError> {
    git_cancellation::inspect_within(TIME_LIMIT, || inspect_parents(repo, oid, file, token))
}

fn inspect_parents(
    repo: &Path,
    oid: &str,
    file: &str,
    token: &CancellationToken,
) -> Result<Vec<HistoricalFileParent>, AppError> {
    validate_commit_oid(oid)?;
    validate_relative_path(file, "invalidPath", "Choose a repository-relative file.")?;
    let object = inspect(repo, &["cat-file", "-t", oid], token)?;
    ensure_success("identify selected file-history commit", &object)?;
    if object.stdout != b"commit\n" {
        return Err(AppError::new(
            "invalidRevision",
            "Choose an exact commit from file history.",
            None,
        ));
    }
    // The raw commit header also retains recorded parent IDs at a shallow
    // boundary, rather than confusing an unavailable parent with a root.
    let commit = inspect(repo, &["cat-file", "commit", oid], token)?;
    ensure_success("read selected file-history commit", &commit)?;
    let parents = file_comparison::parse_commit_parents(&commit.stdout, oid)?;
    if parents.len() > MAX_PARENTS {
        return Err(AppError::new(
            "tooManyFileParents",
            "This commit has too many parents to inspect in a single file-history request.",
            None,
        ));
    }
    if parents.is_empty() {
        return Ok(Vec::new());
    }
    let child_has_file = tree_has_file(repo, oid, file, token)?;
    parents
        .into_iter()
        .map(|parent| {
            let object = inspect(repo, &["cat-file", "-t", &parent], token)?;
            let state = if !object.status.success() {
                HistoricalFileParentState::Unavailable
            } else if object.stdout != b"commit\n" {
                return Err(invalid());
            } else if tree_has_file(repo, &parent, file, token)? {
                HistoricalFileParentState::Present { path: file.into() }
            } else if child_has_file {
                match renamed_from(repo, &parent, oid, file, token)? {
                    Some(path) => HistoricalFileParentState::Present { path },
                    None => HistoricalFileParentState::Absent,
                }
            } else {
                // On a deletion row, the source is the deleted literal path.
                HistoricalFileParentState::Absent
            };
            Ok(HistoricalFileParent { oid: parent, state })
        })
        .collect()
}
