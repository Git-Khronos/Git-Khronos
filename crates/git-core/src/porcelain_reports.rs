//! On-demand reports. Neither action updates the user's refs, index or files.
use super::*;

fn refused(message: &str) -> AppError {
    AppError::new("porcelainReportUnavailable", message, None)
}

pub fn scalar_registrations() -> Result<Vec<String>, AppError> {
    let dir = isolated_git::IsolatedGit::new("scalar-list")
        .map_err(|_| refused("Cannot create a private directory for reading Scalar settings."))?;
    git_cancellation::inspect_within(Duration::from_secs(5), || {
        let (out, cut) = run_git_with_stdout_limit(
            dir.path(),
            &[
                "config",
                "--global",
                "--includes",
                "--null",
                "--get-all",
                "scalar.repo",
            ],
            256 * 1024,
        )?;
        if cut {
            return Err(refused(
                "Scalar registration output exceeds the display limit.",
            ));
        }
        if out.status.code() == Some(1) && out.stdout.is_empty() {
            return Ok(Vec::new());
        }
        ensure_success("read user Scalar registrations", &out)?;
        scalar_paths(&out.stdout)
    })
}

fn scalar_paths(bytes: &[u8]) -> Result<Vec<String>, AppError> {
    let text = std::str::from_utf8(bytes)
        .map_err(|_| refused("Scalar registrations include a path that is not UTF-8."))?;
    let mut paths = std::collections::BTreeSet::new();
    for path in text.split_terminator('\0') {
        if path.is_empty() || path.chars().any(char::is_control) {
            return Err(refused("A Scalar registration cannot be displayed safely."));
        }
        paths.insert(path.to_owned());
        if paths.len() > 1024 {
            return Err(refused(
                "More than 1024 Scalar registrations cannot be displayed.",
            ));
        }
    }
    Ok(paths.into_iter().collect())
}

#[derive(Debug, Serialize, specta::Type)]
pub struct HistoryDropPath {
    pub change: String,
    pub path: String,
}

#[derive(Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HistoryDropPreview {
    pub summary: String,
    pub paths: Vec<HistoryDropPath>,
    pub paths_truncated: bool,
}

// Git C-quotes path bytes, including literal tabs and newlines, so each
// complete line is one record; the display form is never reused as a path.
fn display_paths(bytes: &[u8], cut: bool) -> Result<(Vec<HistoryDropPath>, bool), AppError> {
    let mut paths = Vec::new();
    for record in bytes.split_inclusive(|&byte| byte == b'\n') {
        let Some(line) = record.strip_suffix(b"\n") else {
            if cut {
                break;
            }
            return Err(refused("Git returned an incomplete path record."));
        };
        if paths.len() == 12 {
            return Ok((paths, true));
        }
        let (status, path) = std::str::from_utf8(line)
            .ok()
            .and_then(|line| line.split_once('\t'))
            .filter(|(_, path)| !path.is_empty() && !path.chars().any(char::is_control))
            .ok_or_else(|| refused("Git returned an unreadable changed path."))?;
        let change = match status {
            "A" => "Added",
            "D" => "Removed",
            "M" => "Modified",
            "T" => "Type changed",
            _ => return Err(refused("Git returned an unexpected tree change.")),
        };
        paths.push(HistoryDropPath {
            change: change.to_owned(),
            path: path.to_owned(),
        });
    }
    Ok((paths, cut))
}

pub fn preview_history_drop(
    path: &Path,
    tip: &str,
    target: &str,
) -> Result<HistoryDropPreview, AppError> {
    without_lazy_fetch(|| {
        git_cancellation::inspect_within(Duration::from_secs(12), || {
            drop_in_scratch(path, tip, target)
        })
    })
    .map_err(|error| {
        if error.kind == "gitInspectionTimeout" {
            refused("History preview timed out. The repository was not rewritten.")
        } else {
            error
        }
    })
}

fn drop_in_scratch(path: &Path, tip: &str, target: &str) -> Result<HistoryDropPreview, AppError> {
    validate_commit_oid(tip)?;
    validate_commit_oid(target)?;
    let head = run_git(path, &["rev-parse", "--verify", "HEAD"])?;
    ensure_success("read the selected checkout tip", &head)?;
    if head.stdout != format!("{tip}\n").as_bytes() {
        return Err(refused("The checkout tip changed. Reopen the commit menu."));
    }
    let shallow = run_git(path, &["rev-parse", "--is-shallow-repository"])?;
    if shallow.stdout != b"false\n" {
        return Err(refused(
            "A complete local history is required for this preview.",
        ));
    }
    let cancel = CancellationToken::default();
    let scratch = isolated_git::IsolatedGit::for_local_objects(path, "history-drop", &cancel)?;
    let run = |args: &[&str]| -> Result<String, AppError> {
        let capture = capture_cancellable_command(
            scratch.command(args),
            &cancel,
            Some(64 * 1024),
            StderrCapture::Limited(8192),
        )?;
        if capture.truncated {
            return Err(refused("The history preview exceeded the display limit."));
        }
        ensure_success(
            "preview the history change in isolated storage",
            &capture.output,
        )?;
        String::from_utf8(capture.output.stdout)
            .map_err(|_| refused("Git returned an unreadable history preview."))
    };
    if !run(&["--list-cmds=builtins"])?
        .lines()
        .any(|name| name == "history")
    {
        return Err(refused(
            "The installed Git does not include the experimental history command.",
        ));
    }
    let tip = scratch.exact_commit(tip, &cancel)?;
    let target = scratch.exact_commit(target, &cancel)?;
    let chain = run(&["rev-list", "--max-count=128", "--first-parent", &tip])?;
    let Some(descendants) = chain.lines().position(|oid| oid == target) else {
        return Err(refused(
            "Choose one of the latest 128 first-parent commits on this checkout.",
        ));
    };
    run(&["symbolic-ref", "HEAD", "refs/heads/preview"])?;
    run(&["update-ref", "refs/heads/preview", &tip])?;
    let plan = run(&[
        "-c",
        "user.name=Khronos preview",
        "-c",
        "user.email=preview@invalid",
        "history",
        "drop",
        &target,
        "--dry-run",
        "--update-refs=head",
        "--empty=abort",
    ])?;
    let fields: Vec<_> = plan.split_whitespace().collect();
    // A tip drop names HEAD; a replay names its referent. In this private
    // repository both refer to the same explicitly seeded branch.
    let ["update", "refs/heads/preview" | "HEAD", after, before] = fields.as_slice() else {
        return Err(refused("Git did not return a single preview update."));
    };
    if *before != tip {
        return Err(refused("Git returned a different starting commit."));
    }
    let after = scratch.exact_commit(after, &cancel)?;
    let stats = run(&[
        "diff",
        "--shortstat",
        "--no-renames",
        "--no-ext-diff",
        "--no-textconv",
        &tip,
        &after,
        "--",
    ])?;
    let stats = if stats.trim().is_empty() {
        "No net file changes."
    } else {
        stats.trim()
    };
    let noun = if descendants == 1 {
        "commit"
    } else {
        "commits"
    };
    let names = capture_cancellable_command(
        scratch.command(&[
            "-c",
            "core.quotePath=true",
            "diff",
            "--name-status",
            "--no-renames",
            "--no-ext-diff",
            "--no-textconv",
            &tip,
            &after,
            "--",
        ]),
        &cancel,
        Some(64 * 1024),
        StderrCapture::Limited(8192),
    )?;
    // Only the stdout limit permits presenting a partial list. A Git
    // diagnostic or failure is not evidence that the file list is complete.
    if !names.truncated || names.output.stdout.len() != 64 * 1024 || !names.output.stderr.is_empty()
    {
        ensure_success("read the simulated tree changes", &names.output)?;
        if names.truncated {
            return Err(refused("Git could not finish reading the changed paths."));
        }
    }
    let (paths, paths_truncated) = display_paths(&names.output.stdout, names.truncated)?;
    Ok(HistoryDropPreview {
        summary: format!(
            "Dropping {} from {}: {descendants} later first-parent {noun}. Result versus current tip: {stats}",
            &target[..12],
            &tip[..12]
        ),
        paths,
        paths_truncated,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn path_sample_only_displays_complete_records_and_marks_overflow() {
        let quoted = b"M\t\"notes\\nsecond line\"\nD\tdeleted file\nT\tmode\nA\tpartial";
        let (paths, cut) = display_paths(quoted, true).unwrap();
        assert!(cut);
        assert_eq!(paths.len(), 3);
        assert_eq!(paths[0].path, "\"notes\\nsecond line\"");
        assert_eq!(paths[2].change, "Type changed");
        assert!(display_paths(quoted, false).is_err());
        let twelve = "A\tfile\n".repeat(12);
        assert!(!display_paths(twelve.as_bytes(), false).unwrap().1);
        let (paths, cut) = display_paths(format!("{twelve}D\tlast\n").as_bytes(), false).unwrap();
        assert!(cut && paths.len() == 12);
        assert_eq!(paths[0].change, "Added");
        assert!(display_paths(b"", false).unwrap().0.is_empty());
    }
    #[test]
    fn scalar_registration_display_is_sorted_and_rejects_ambiguous_records() {
        assert_eq!(
            scalar_paths(b"/two paths\0/one\0/one\0").unwrap(),
            ["/one", "/two paths"]
        );
        assert!(scalar_paths(b"a\nb\0").is_err());
        assert!(scalar_paths(b"\xff\0").is_err());
    }
}
