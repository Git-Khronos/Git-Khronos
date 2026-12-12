//! Optional cleanup of an already merged, same-repository GitHub pull request.
use super::*;
use serde_json::Value;

pub(super) fn source<'a>(pull: &'a Value, revision: &HostedCommitRevision) -> Option<&'a str> {
    let head = &pull["head"];
    let repo = &head["repo"];
    let branch = head["ref"].as_str()?;
    let base = pull["base"]["ref"].as_str()?;
    let default = repo["default_branch"].as_str()?;
    if pull["state"] != "closed"
        || pull["merged"] != true
        || repo["node_id"] != revision.repository_node_id
        || !repo["full_name"]
            .as_str()?
            .eq_ignore_ascii_case(&revision.repository)
        || branch.is_empty()
        || base.is_empty()
        || default.is_empty()
        || branch == base
        || branch == default
        || branch.contains("@{")
        || branch.chars().any(char::is_control)
        || hosting_pr_commits::capture_revision(&revision.repository, revision.number, pull)
            .as_ref()
            != Some(revision)
    {
        return None;
    }
    Some(branch)
}

pub(super) fn available(
    path: &Path,
    remote: &str,
    revision: &HostedCommitRevision,
    branch: &str,
    mut get: impl FnMut(&str) -> Result<Value, AppError>,
) -> Result<String, AppError> {
    validate_branch_name(path, branch)?;
    let wrong = || {
        AppError::new(
            "staleHostedBranch",
            "The merged source branch or its destination is no longer eligible for deletion. Reload the pull request.",
            None,
        )
    };
    let (review, destinations) = push_destination::read_push_destination(path, remote)?;
    let [destination] = destinations.as_slice() else {
        return Err(wrong());
    };
    if destination.trim() != destination
        || hosting::github_repository(destination).as_ref() != Some(&revision.repository)
    {
        return Err(wrong());
    }
    let current = get(&format!(
        "repos/{}/branches/{}",
        revision.repository,
        hosting_writes::encode_segment(branch)
    ))?;
    if current["name"] != branch
        || current["protected"] != false
        || current["commit"]["sha"] != revision.head_oid
    {
        return Err(wrong());
    }
    Ok(review.state)
}

pub(super) fn remove(
    path: &Path,
    remote: &str,
    destination_state: &str,
    branch: &str,
    expected: &str,
    cancellation: &CancellationToken,
) -> Result<(), AppError> {
    validate_branch_name(path, branch)?;
    validate_commit_oid(expected)?;
    let reference = format!("refs/heads/{branch}");
    push_destination::require_reviewed_destination(path, remote, destination_state)?;
    if cancellation.is_cancelled() {
        return Err(operation_cancelled());
    }
    // Git, not the preceding GitHub read, arbitrates the last possible race.
    let (output, truncated) = run_git_with_stdout_limit_and_cancellation(
        path,
        &[
            "push",
            "--porcelain",
            "--no-follow-tags",
            "--no-mirror",
            "--recurse-submodules=no",
            &format!("--force-with-lease={reference}:{expected}"),
            "--",
            remote,
            &format!(":{reference}"),
        ],
        65536,
        Some(cancellation),
    )
    .map_err(|_| hosting_writes::uncertain())?;
    let deleted = format!("-\t:{reference}\t");
    if !output.status.success()
        || truncated
        || !String::from_utf8_lossy(&output.stdout)
            .lines()
            .any(|line| line.starts_with(&deleted))
    {
        return Err(hosting_writes::uncertain());
    }
    Ok(())
}
