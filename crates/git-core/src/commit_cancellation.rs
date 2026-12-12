//! Cancellation of an ordinary commit, reconciled against the checkout after Git stops.
use super::*;

pub const COMMIT_CANCELLATION_AVAILABLE: bool = cfg!(target_os = "linux");

#[derive(PartialEq, Eq)]
struct Checkout {
    symbolic: Option<Vec<u8>>,
    oid: Option<Vec<u8>>,
}

fn checkout(path: &Path) -> Result<Checkout, AppError> {
    fn optional(output: Output) -> Result<Option<Vec<u8>>, AppError> {
        if output.status.success() {
            Ok(Some(output.stdout))
        } else if output.status.code() == Some(1) {
            Ok(None)
        } else {
            ensure_success("read the checkout for commit cancellation", &output).map(|()| None)
        }
    }

    Ok(Checkout {
        symbolic: optional(run_git(
            path,
            &["symbolic-ref", "--quiet", "--no-recurse", "HEAD"],
        )?)?,
        oid: optional(run_git(
            path,
            &["rev-parse", "--verify", "--quiet", "HEAD"],
        )?)?,
    })
}

fn index_is_unlocked(path: &Path) -> bool {
    let output = run_git(
        path,
        &[
            "rev-parse",
            "--path-format=absolute",
            "--git-path",
            "index.lock",
        ],
    );
    let Ok(output) = output else {
        return false;
    };
    if !output.status.success() {
        return false;
    }
    let Ok(text) = std::str::from_utf8(&output.stdout) else {
        return false;
    };
    let lock = Path::new(text.trim_end_matches(['\n', '\r']));
    lock.is_absolute() && matches!(lock.try_exists(), Ok(false))
}

/// Interrupt an ordinary commit without skipping hooks or guessing what Git
/// published. Use the existing noncancellable path for amends and sequencers.
pub fn commit_with_cancellation(
    path: &Path,
    message: &str,
    skip_hooks: bool,
    sign: Option<bool>,
    policy: &CommitPolicy,
    cancellation: &CancellationToken,
) -> Result<(), AppError> {
    if !COMMIT_CANCELLATION_AVAILABLE {
        return Err(AppError::new(
            "commitCancellationUnavailable",
            "Canceling an ordinary commit is supported on Linux only.",
            None,
        ));
    }
    let before = checkout(path)?;
    let result = git_cancellation::with(Some(cancellation), || {
        commit_with_policy_inner(
            path,
            message,
            false,
            skip_hooks,
            sign,
            policy,
            GitStop::AllowGitCleanup,
        )
    });
    let Err(error) = result else {
        return Ok(());
    };
    if error.kind != "operationCancelled" {
        return Err(error);
    }

    // A post-commit hook can be canceled after Git has moved the ref. An
    // external writer can also change HEAD; don't attribute it to this commit.
    git_cancellation::with(None, || {
        if checkout(path).as_ref().is_ok_and(|after| *after == before) && index_is_unlocked(path) {
            return Err(error);
        }
        Err(AppError::new(
            "commitCancellationUncertain",
            "Git stopped, but the commit state needs review: HEAD changed, the index is locked, or the checkout could not be verified.",
            Some(
                "Inspect the current commit and staged changes before retrying. Your draft was kept.",
            ),
        ))
    })
}
