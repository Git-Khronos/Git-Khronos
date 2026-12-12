//! Create only a local ref at the base reviewed for a hosted issue.
use super::*;

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IssueBranchReview {
    pub remote: String,
    pub repository: String,
    pub issue_number: u32,
    pub checkout_branch: Option<String>,
    pub checkout_oid: String,
    pub base_branch: String,
}

fn stale() -> AppError {
    AppError::new(
        "issueBranchReviewChanged",
        "The issue repository, local checkout, or base branch changed after review.",
        Some("Reload the issue and review the local branch again."),
    )
}

pub fn create_reviewed_issue_branch(
    path: &Path,
    name: &str,
    oid: &str,
    review: &IssueBranchReview,
) -> Result<(), AppError> {
    validate_branch_name(path, name)?;
    validate_commit_oid(oid)?;
    validate_commit_oid(&review.checkout_oid)?;
    if review.issue_number == 0
        || hosting::repository_for_remote(path, &review.remote)
            .ok()
            .as_deref()
            != Some(&review.repository)
    {
        return Err(stale());
    }
    let (base, observed_base) =
        local_branch_ref_and_tip(path, &review.base_branch).map_err(|_| stale())?;
    if !observed_base.eq_ignore_ascii_case(oid) {
        return Err(stale());
    }
    let head = run_git(path, &["symbolic-ref", "-q", "HEAD"])?;
    let checkout_ref = match &review.checkout_branch {
        Some(branch) => {
            validate_branch_name(path, branch)?;
            let reference = format!("refs/heads/{branch}");
            let expected = format!("{reference}\n");
            if !head.status.success() || head.stdout != expected.as_bytes() {
                return Err(stale());
            }
            reference
        }
        None if head.status.code() == Some(1) => "HEAD".into(),
        None => return Err(stale()),
    };
    let observed_head = run_git(path, &["rev-parse", "--verify", "HEAD"])?;
    if !observed_head.status.success()
        || !String::from_utf8_lossy(&observed_head.stdout)
            .trim()
            .eq_ignore_ascii_case(&review.checkout_oid)
        || (checkout_ref == base && !observed_base.eq_ignore_ascii_case(&review.checkout_oid))
    {
        return Err(stale());
    }

    // Recheck the reviewed base at Git's transaction boundary and create
    // only a missing destination. There is no checkout or branch config write.
    let mut transaction = format!("start\nverify {base} {observed_base}\n");
    if checkout_ref != base {
        transaction.push_str(&format!("verify {checkout_ref} {}\n", review.checkout_oid));
    }
    transaction.push_str(&format!(
        "create refs/heads/{name} {observed_base}\nprepare\ncommit\n"
    ));
    run_git_with_input(
        path,
        &["update-ref", "--no-deref", "--stdin"],
        transaction.as_bytes(),
        "create the reviewed local issue branch",
    )
}

#[cfg(test)]
#[path = "issue_branch_tests.rs"]
mod tests;
