use super::*;
use isolated_git::IsolatedGit;

const MINIMUM_SPLIT_GIT: &str = "2.56.1";
const MAX_SOURCE_COMMITS: usize = 2000;
const MAX_PACK_BYTES: usize = 16 * 1024 * 1024;
const DEADLINE: Duration = Duration::from_secs(30);

#[derive(Clone, Debug, PartialEq, Eq, serde::Deserialize, serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SubtreeSplitReview {
    pub head_oid: String,
    pub head_ref: String,
    pub tree_oid: String,
    pub prefix: String,
    pub branch: String,
}

fn refused(message: impl Into<String>) -> AppError {
    AppError::new(
        "subtreeSplitRefused",
        message,
        Some("Prepare a fresh review or use local Git. No branch was created by this request."),
    )
}

fn after_import(error: AppError) -> AppError {
    AppError::new(
        "subtreeSplitObjectsMayRemain",
        error.message,
        Some("Split objects may remain without a branch. Inspect the destination before retrying."),
    )
}

fn checked(output: Output, action: &str) -> Result<Vec<u8>, AppError> {
    ensure_success(action, &output)?;
    Ok(output.stdout)
}

fn oid_line(bytes: &[u8]) -> Result<String, AppError> {
    let oid = std::str::from_utf8(bytes)
        .ok()
        .and_then(|value| value.strip_suffix('\n'))
        .ok_or_else(|| refused("Git did not return an object ID."))?;
    validate_commit_oid(oid)?;
    Ok(oid.into())
}

fn guard_checkout(path: &Path, oid: &str, head_ref: &str, branch: &str) -> Result<(), AppError> {
    let actual_oid = checked(
        run_git(
            path,
            &["--no-replace-objects", "rev-parse", "--verify", "HEAD"],
        )?,
        "read the checked-out commit",
    )?;
    let actual_ref = checked(
        run_git(path, &["rev-parse", "--symbolic-full-name", "HEAD"])?,
        "read the checkout reference",
    )?;
    if oid_line(&actual_oid)? != oid || actual_ref != format!("{head_ref}\n").as_bytes() {
        return Err(refused("The checkout changed after it was selected."));
    }
    let output = run_git(
        path,
        &["show-ref", "--exists", &format!("refs/heads/{branch}")],
    )?;
    match output.status.code() {
        Some(2) => Ok(()),
        Some(0) => Err(refused("The destination branch already exists.")),
        _ => Err(refused("Git could not check the destination branch.")),
    }
}

fn review(
    path: &Path,
    head_oid: &str,
    head_ref: &str,
    prefix: &str,
    branch: &str,
) -> Result<SubtreeSplitReview, AppError> {
    if !cfg!(target_os = "linux")
        || !detect_git()
            .version
            .is_some_and(|version| version_at_least(&version, MINIMUM_SPLIT_GIT))
    {
        return Err(refused(
            "Subtree split requires Linux and Git 2.56.1 or later.",
        ));
    }
    validate_commit_oid(head_oid)?;
    if head_ref != "HEAD" && !head_ref.starts_with("refs/heads/") {
        return Err(refused("Select a local branch or a detached commit."));
    }
    if prefix.len() > 1024
        || prefix.contains('\\')
        || prefix.chars().any(char::is_control)
        || prefix
            .split('/')
            .any(|part| part.is_empty() || matches!(part, "." | ".."))
    {
        return Err(refused(
            "Enter a repository-relative directory without a leading or trailing slash.",
        ));
    }
    validate_relative_path(
        prefix,
        "invalidSubtreePrefix",
        "Enter a repository-relative directory.",
    )?;
    if branch.len() > 255
        || branch.starts_with('-')
        || branch == "HEAD"
        || !run_git(path, &["check-ref-format", &format!("refs/heads/{branch}")])?
            .status
            .success()
    {
        return Err(refused("Enter a valid new local branch name."));
    }
    exchange_files::require_local_exchange_objects(path)?;
    let shallow = checked(
        run_git(path, &["rev-parse", "--is-shallow-repository"])?,
        "inspect subtree history",
    )?;
    if shallow != b"false\n" {
        return Err(refused("Subtree split requires complete local history."));
    }
    guard_checkout(path, head_oid, head_ref, branch)?;
    let tree = format!("{head_oid}:{prefix}");
    let kind = run_git(path, &["--no-replace-objects", "cat-file", "-t", &tree])?;
    if !kind.status.success() || kind.stdout != b"tree\n" {
        return Err(refused(
            "That directory does not exist in the selected commit.",
        ));
    }
    let tree_oid = oid_line(&checked(
        run_git(
            path,
            &[
                "--no-replace-objects",
                "rev-parse",
                "--verify",
                "--end-of-options",
                &tree,
            ],
        )?,
        "resolve the committed directory",
    )?)?;
    Ok(SubtreeSplitReview {
        head_oid: head_oid.into(),
        head_ref: head_ref.into(),
        tree_oid,
        prefix: prefix.into(),
        branch: branch.into(),
    })
}

pub fn review_subtree_split(
    path: &Path,
    head_oid: &str,
    head_ref: &str,
    prefix: &str,
    branch: &str,
) -> Result<SubtreeSplitReview, AppError> {
    without_lazy_fetch(|| {
        git_cancellation::inspect_within(Duration::from_secs(3), || {
            review(path, head_oid, head_ref, prefix, branch)
        })
    })
}

fn generate(
    path: &Path,
    reviewed: &SubtreeSplitReview,
    cancellation: &CancellationToken,
) -> Result<(String, Vec<u8>), AppError> {
    let current = review(
        path,
        &reviewed.head_oid,
        &reviewed.head_ref,
        &reviewed.prefix,
        &reviewed.branch,
    )?;
    if &current != reviewed {
        return Err(refused("The committed directory changed after review."));
    }
    let scratch = IsolatedGit::for_local_objects(path, "subtree-split", cancellation)?;
    let run = |command, limit, action: &str| {
        let (output, truncated) =
            run_cancellable_command_with_stdout_limit(command, cancellation, Some(limit))?;
        if truncated {
            return Err(refused("Git exceeded the subtree split output limit."));
        }

        checked(output, action)
    };
    let oid = scratch.exact_commit(&reviewed.head_oid, cancellation)?;
    let count = run(
        scratch.command(&[
            "rev-list",
            "--count",
            &format!("--max-count={}", MAX_SOURCE_COMMITS + 1),
            &oid,
        ]),
        32,
        "count commits for subtree split",
    )?;
    if std::str::from_utf8(&count)
        .ok()
        .and_then(|count| count.trim_end().parse::<usize>().ok())
        .is_none_or(|count| count > MAX_SOURCE_COMMITS)
    {
        return Err(refused("Subtree split is limited to 2,000 source commits."));
    }
    let worktree = scratch.path().join("private-worktree");
    fs::create_dir(&worktree)
        .map_err(|error| refused(format!("Could not prepare private worktree: {error}")))?;
    let mut command = scratch.command(&[]);
    command
        .args(["-C"])
        .arg(&worktree)
        .arg("--git-dir")
        .arg(scratch.path())
        .arg("--work-tree")
        .arg(&worktree)
        .args([
            "-c",
            "core.bare=false",
            "subtree",
            "split",
            "--quiet",
            &format!("--prefix={}", reviewed.prefix),
            &oid,
        ]);
    let tip = oid_line(&run(
        command,
        128,
        "split the reviewed committed directory (requires git-subtree)",
    )?)?;
    let tip = scratch.exact_commit(&tip, cancellation)?;
    let tree = run(
        scratch.command(&["rev-parse", &format!("{tip}^{{tree}}")]),
        128,
        "verify split directory tree",
    )?;
    if oid_line(&tree)? != reviewed.tree_oid {
        return Err(refused(
            "The split tip does not contain the reviewed directory tree.",
        ));
    }
    run(
        scratch.command(&["update-ref", "refs/heads/split", &tip]),
        128,
        "anchor split objects in private storage",
    )?;
    let pack = run(
        scratch.command(&["pack-objects", "--local", "--stdout", "--all"]),
        MAX_PACK_BYTES,
        "pack only objects created in private storage",
    )?;
    if pack.len() < 12 || !pack.starts_with(b"PACK") {
        return Err(refused("Git did not return a split object pack."));
    }
    Ok((tip, pack))
}

pub fn split_subtree(
    path: &Path,
    reviewed: &SubtreeSplitReview,
    cancellation: &CancellationToken,
) -> Result<String, AppError> {
    let (tip, pack) = without_lazy_fetch_cancellable(cancellation, || {
        git_cancellation::inspect_within(DEADLINE, || generate(path, reviewed, cancellation))
    })?;
    if cancellation.is_cancelled() {
        return Err(operation_cancelled());
    }
    without_lazy_fetch(|| {
        guard_checkout(
            path,
            &reviewed.head_oid,
            &reviewed.head_ref,
            &reviewed.branch,
        )?;
        let imports = pack[8..12] != [0; 4];
        if imports {
            run_git_with_input(
                path,
                &["--no-replace-objects", "index-pack", "--stdin", "--strict"],
                &pack,
                "import split objects without changing references",
            )
            .map_err(after_import)?;
        }
        let publish = || {
            guard_checkout(
                path,
                &reviewed.head_oid,
                &reviewed.head_ref,
                &reviewed.branch,
            )?;
            // Loading objects is not publication. Git checks the source OID and
            // destination absence again while locking the ref transaction.
            let transaction = format!(
                "verify {} {}\ncreate refs/heads/{} {tip}\n",
                reviewed.head_ref, reviewed.head_oid, reviewed.branch
            );
            run_git_with_input(
                path,
                &[
                    "--no-replace-objects",
                    "-c",
                    "core.hooksPath=/dev/null",
                    "update-ref",
                    "--no-deref",
                    "--stdin",
                ],
                transaction.as_bytes(),
                "create the new subtree branch",
            )?;
            Ok(tip)
        };
        if imports {
            publish().map_err(after_import)
        } else {
            publish()
        }
    })
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;

    #[test]
    fn subtree_split_publishes_only_the_directory_history_and_preserves_dirty_checkout() {
        let fixture = IsolatedGit::new("test-subtree").unwrap();
        let path = fixture.path();
        let git = |args: &[&str]| {
            checked(run_git(path, args).unwrap(), "prepare subtree fixture").unwrap()
        };
        git(&["init", "-qb", "main"]);
        git(&["config", "user.name", "Subtree Fixture"]);
        git(&["config", "user.email", "subtree@example.test"]);
        git(&["config", "commit.gpgsign", "false"]);
        fs::create_dir(path.join("sub dir")).unwrap();
        fs::write(path.join("sub dir/file"), "first\n").unwrap();
        git(&["add", "."]);
        git(&["commit", "-qm", "First subtree change"]);
        fs::write(path.join("outside"), "outside\n").unwrap();
        git(&["add", "."]);
        git(&["commit", "-qm", "Unrelated change"]);
        fs::write(path.join("sub dir/file"), "second\n").unwrap();
        git(&["commit", "-qam", "Second subtree change"]);
        let head = oid_line(&git(&["rev-parse", "HEAD"])).unwrap();
        let prepare = || review_subtree_split(path, &head, "refs/heads/main", "sub dir", "out");
        if detect_git()
            .version
            .is_none_or(|version| !version_at_least(&version, MINIMUM_SPLIT_GIT))
        {
            assert_eq!(prepare().unwrap_err().kind, "subtreeSplitRefused");
            return;
        }

        fs::write(path.join("outside"), "staged\n").unwrap();
        git(&["add", "outside"]);
        fs::write(path.join("sub dir/file"), "dirty\n").unwrap();
        let index = fs::read(path.join(".git/index")).unwrap();
        let cancelled = CancellationToken::default();
        let review = prepare().unwrap();
        cancelled.cancel();
        assert_eq!(
            split_subtree(path, &review, &cancelled).unwrap_err().kind,
            operation_cancelled().kind
        );
        assert!(prepare().is_ok());

        git(&["symbolic-ref", "refs/heads/out", "refs/heads/not-created"]);
        assert!(split_subtree(path, &review, &CancellationToken::default()).is_err());
        assert_eq!(
            git(&["symbolic-ref", "refs/heads/out"]),
            b"refs/heads/not-created\n"
        );
        git(&["update-ref", "--no-deref", "-d", "refs/heads/out"]);
        git(&["branch", "same-tip"]);
        git(&["symbolic-ref", "HEAD", "refs/heads/same-tip"]);
        assert!(split_subtree(path, &review, &CancellationToken::default()).is_err());
        git(&["symbolic-ref", "HEAD", "refs/heads/main"]);

        let tip = split_subtree(path, &review, &CancellationToken::default()).unwrap();
        assert_eq!(
            git(&["rev-parse", "refs/heads/out"]),
            format!("{tip}\n").as_bytes()
        );
        assert_eq!(
            git(&["log", "--format=%s", &tip]),
            b"Second subtree change\nFirst subtree change\n"
        );
        assert_eq!(git(&["ls-tree", "--name-only", &tip]), b"file\n");
        assert_eq!(git(&["show", "out:file"]), b"second\n");
        assert_eq!(git(&["rev-parse", "HEAD"]), format!("{head}\n").as_bytes());
        assert_eq!(git(&["symbolic-ref", "HEAD"]), b"refs/heads/main\n");
        assert_eq!(fs::read(path.join(".git/index")).unwrap(), index);
        assert_eq!(fs::read(path.join("sub dir/file")).unwrap(), b"dirty\n");
        assert!(!path.join(".git/subtree-cache").exists());
    }
}
