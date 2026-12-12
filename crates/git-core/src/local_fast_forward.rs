//! Advance a different local branch, never the active checkout.
use super::*;

fn stale() -> AppError {
    AppError::new(
        "staleLocalFastForward",
        "The checkout or a reviewed branch changed. No branch was advanced.",
        Some("Refresh the repository and choose the two local branches again."),
    )
}

fn occupied() -> AppError {
    AppError::new(
        "branchInAnotherWorktree",
        "The branch is checked out or reserved by a Git operation.",
        Some("Open the worktree using that branch, or finish the operation there."),
    )
}

fn unavailable() -> AppError {
    AppError::new(
        "branchOwnershipUnknown",
        "Git Khronos could not verify that this branch is free in every worktree.",
        Some("Inspect the worktrees and any ongoing Git operations before retrying."),
    )
}

fn check_reservations(directory: &Path, branch: &str, reference: &str) -> Result<(), AppError> {
    // A worktree may have detached HEAD while a bisect or rebase still
    // owns the original branch. A rebase can also reserve sibling refs.
    let reserved = |bytes: &[u8]| {
        bytes.split(|byte| *byte == b'\n').any(|line| {
            let name = line.strip_suffix(b"\r").unwrap_or(line);
            name == branch.as_bytes() || name == reference.as_bytes()
        })
    };
    if operation_storage::read_bounded(directory, "BISECT_START", 4096, unavailable)?
        .is_some_and(|bytes| reserved(&bytes))
    {
        return Err(occupied());
    }
    for kind in ["rebase-merge", "rebase-apply"] {
        let state = directory.join(kind);
        operation_storage::directory(&state)?;
        if !state.try_exists().map_err(|_| unavailable())? {
            continue;
        }
        let head = operation_storage::read_bounded(&state, "head-name", 4096, unavailable)?
            .ok_or_else(unavailable)?;
        if reserved(&head)
            || operation_storage::read_bounded(&state, "update-refs", 1024 * 1024, unavailable)?
                .is_some_and(|bytes| reserved(&bytes))
        {
            return Err(occupied());
        }
    }
    Ok(())
}

fn require_free_branch(
    path: &Path,
    common: &Path,
    branch: &str,
    reference: &str,
) -> Result<(), AppError> {
    let (listing, truncated) = run_git_with_stdout_limit(
        path,
        &["worktree", "list", "--porcelain", "-z"],
        1024 * 1024,
    )?;
    ensure_success("check branch worktree occupancy", &listing)?;
    if truncated || !listing.stderr.is_empty() {
        return Err(unavailable());
    }
    if worktree_diagnostics::parse_registrations(&listing.stdout)?
        .iter()
        .any(|tree| tree.branch.as_deref() == Some(branch))
    {
        return Err(occupied());
    }
    check_reservations(common, branch, reference)?;
    let linked = common.join("worktrees");
    operation_storage::directory(&linked)?;
    if linked.try_exists().map_err(|_| unavailable())? {
        for (index, entry) in fs::read_dir(linked).map_err(|_| unavailable())?.enumerate() {
            let entry = entry.map_err(|_| unavailable())?;
            if index >= 1000 || !entry.file_type().map_err(|_| unavailable())?.is_dir() {
                return Err(unavailable());
            }
            check_reservations(&entry.path(), branch, reference)?;
        }
    }
    Ok(())
}

fn check_direct_tip(path: &Path, name: &str, expected: &str) -> Result<String, AppError> {
    let (reference, tip) = local_branch_ref_and_tip(path, name)?;
    if tip != expected
        || run_git(
            path,
            &["symbolic-ref", "--quiet", "--no-recurse", &reference],
        )?
        .status
        .code()
            != Some(1)
    {
        return Err(stale());
    }
    Ok(reference)
}

pub fn fast_forward_local_branch(
    path: &Path,
    branch: &str,
    expected_branch_oid: &str,
    current_branch: &str,
    expected_head_oid: &str,
) -> Result<(), AppError> {
    without_lazy_fetch(|| {
        validate_commit_oid(expected_branch_oid)?;
        validate_commit_oid(expected_head_oid)?;
        if branch == current_branch || expected_head_oid == expected_branch_oid {
            return Err(stale());
        }
        let roots = repository_metadata_roots(path)?;
        let common = roots.last().ok_or_else(unavailable)?;
        if std::env::var_os("GIT_GRAFT_FILE").is_some()
            || operation_storage::file(&common.join("info/grafts"))?.is_some()
        {
            return Err(AppError::new(
                "graftedHistory",
                "Fast-forward cannot verify the original history with legacy grafts.",
                None,
            ));
        }
        let ancestry = run_git(
            path,
            &[
                "--no-replace-objects",
                "-c",
                "core.commitGraph=false",
                "merge-base",
                "--is-ancestor",
                expected_branch_oid,
                expected_head_oid,
            ],
        )?;
        if ancestry.status.code() == Some(1) {
            return Err(AppError::new(
                "notFastForward",
                "The selected branch has commits that are not in the current branch.",
                Some("Compare the branches. No merge or reset was attempted."),
            ));
        }
        ensure_success("verify the local fast-forward history", &ancestry)?;
        let target = check_direct_tip(path, branch, expected_branch_oid)?;
        require_free_branch(path, common, branch, &target)?;
        let source = check_direct_tip(path, current_branch, expected_head_oid)?;
        let head = run_git(path, &["symbolic-ref", "--quiet", "--no-recurse", "HEAD"])?;
        if !head.status.success() || head.stdout != format!("{source}\n").as_bytes() {
            return Err(stale());
        }
        advance(path, &target, expected_branch_oid, expected_head_oid)
    })
}

fn advance(path: &Path, target: &str, old: &str, new: &str) -> Result<(), AppError> {
    // Verify HEAD itself, not its referent: verifying the current branch
    // by name can append a spurious zero-OID HEAD reflog entry. Both OIDs
    // are checked in one transaction. Other worktrees and checkout names
    // are preflight evidence, not locks against independent Git processes.
    let transaction =
        format!("start\nverify HEAD {new}\nupdate {target} {new} {old}\nprepare\ncommit\n");
    run_git_with_input(
        path,
        &[
            "--no-replace-objects",
            "update-ref",
            "--no-deref",
            "--create-reflog",
            "-m",
            "Git Khronos: fast-forward to current branch",
            "--stdin",
        ],
        transaction.as_bytes(),
        "fast-forward the selected local branch",
    )
}
