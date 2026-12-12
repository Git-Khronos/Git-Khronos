//! Read a selected gitlink pair only from its existing nested checkout.
use super::*;

const LIMIT: usize = 50;

#[derive(Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct GitlinkRangePage {
    pub commits: Vec<GitlinkCommit>,
    pub more: bool,
    pub shallow: bool,
}

#[derive(Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct GitlinkCommit {
    pub oid: String,
    pub subject: String,
    pub added: bool,
}

fn unavailable(message: &str) -> AppError {
    AppError::new(
        "gitlinkRangeUnavailable",
        message,
        Some("No fetch or checkout was requested."),
    )
}

fn nested(path: &Path, file: &str) -> Result<PathBuf, AppError> {
    file_content::validate_file(file)?;
    let mut child = file_content::worktree_root(path)?;
    for segment in Path::new(file).components() {
        let Component::Normal(segment) = segment else {
            return Err(unavailable("Select a repository-relative submodule path."));
        };
        child.push(segment);
        if !fs::symlink_metadata(&child).is_ok_and(|stat| stat.is_dir() && !stat.is_symlink()) {
            return Err(unavailable(
                "The local submodule checkout is missing or redirected.",
            ));
        }
    }
    if !fs::symlink_metadata(child.join(".git")).is_ok_and(|stat| stat.is_file() || stat.is_dir())
        || file_content::worktree_root(&child).as_ref().ok() != Some(&child)
    {
        return Err(unavailable(
            "This path is not an initialized local submodule checkout.",
        ));
    }
    Ok(child)
}

pub(super) fn working_oid(path: &Path, file: &str) -> Result<String, AppError> {
    let child = nested(path, file)?;
    let bytes = file_content::metadata_git(
        &child,
        &["--no-replace-objects", "rev-parse", "--verify", "HEAD"],
    )?;
    let oid = std::str::from_utf8(&bytes)
        .map_err(|_| unavailable("The nested checkout has no valid HEAD."))?
        .trim_end();
    validate_commit_oid(oid)?;
    Ok(oid.into())
}

fn selected_oid(side: &FileComparisonSide) -> Option<&str> {
    match &side.content {
        FileComparisonValue::Available(value) if value.kind == FileContentKind::Submodule => {
            value.oid.as_deref()
        }
        _ => None,
    }
}

pub fn inspect_gitlink_range(
    path: &Path,
    request: &FileComparisonRequest,
    old: &str,
    new: &str,
    page: u32,
    token: &CancellationToken,
) -> Result<GitlinkRangePage, AppError> {
    validate_commit_oid(old)?;
    validate_commit_oid(new)?;
    let offset = page
        .checked_mul(LIMIT as u32)
        .ok_or_else(|| unavailable("Invalid range page."))?;
    without_lazy_fetch_cancellable(token, || {
        let verify = || {
            let comparison = read_file_comparison(path, request, token)?;
            let working = matches!(
                comparison.after.location,
                Some(FileContentLocation::WorkingTree)
            );
            if selected_oid(&comparison.before) != Some(old)
                || if working {
                    working_oid(path, &request.path)? != new
                } else {
                    selected_oid(&comparison.after) != Some(new)
                }
            {
                return Err(unavailable(
                    "The gitlink comparison changed. Reload the selected content.",
                ));
            }
            Ok(())
        };
        verify()?;
        let child = nested(path, &request.path)?;
        for (role, oid) in [("before", old), ("after", new)] {
            if !matches!(file_content::metadata_git(&child, &["--no-replace-objects", "cat-file", "-t", oid]), Ok(kind) if kind == b"commit\n")
            {
                return Err(unavailable(&format!(
                    "The {role} commit {oid} is not available in this local checkout."
                )));
            }
        }
        let shallow =
            file_content::metadata_git(&child, &["rev-parse", "--is-shallow-repository"])?
                == b"true\n";
        let args = [
            "--no-replace-objects",
            "log",
            "--left-right",
            "--topo-order",
            "--no-patch",
            "--no-show-signature",
            "--no-notes",
            "--no-decorate",
            "--no-color",
            "--encoding=UTF-8",
            "-z",
            "--format=%m%H%x00%s",
            &format!("--skip={offset}"),
            &format!("--max-count={}", LIMIT + 1),
            &format!("{old}...{new}"),
            "--",
        ]
        .map(str::to_owned);
        let output = history_search::bounded_git_with_limit(&child, &args, token, 1024 * 1024)?;
        let mut commits = parse(&output.stdout)?;
        let more = commits.len() > LIMIT;
        commits.truncate(LIMIT);
        verify()?;
        Ok(GitlinkRangePage {
            commits,
            more,
            shallow,
        })
    })
}

fn parse(bytes: &[u8]) -> Result<Vec<GitlinkCommit>, AppError> {
    let invalid = || unavailable("Git returned an incomplete local submodule range.");
    let mut fields = bytes.split(|byte| *byte == 0);
    let mut commits = Vec::new();
    while let Some(header) = fields.next() {
        if header.is_empty() && fields.next().is_none() {
            return Ok(commits);
        }
        let (direction, id) = header.split_first().ok_or_else(invalid)?;
        let oid = std::str::from_utf8(id).map_err(|_| invalid())?;
        validate_commit_oid(oid)?;
        let added = match direction {
            b'>' => true,
            b'<' => false,
            _ => return Err(invalid()),
        };
        let subject = String::from_utf8_lossy(fields.next().ok_or_else(invalid)?).into_owned();
        commits.push(GitlinkCommit {
            oid: oid.into(),
            subject,
            added,
        });
    }
    Err(invalid())
}
