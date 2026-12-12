//! Reviewed, local-only GitLab fork attachment. Git parses the exact proposed
//! configuration before any publication; API authority is a separate lease.
use super::hosted_fork_remote::{Snapshot, git_bytes, publish_config, quoted, snapshot};
use super::*;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum GitLabForkRemoteAction {
    Add,
    Replace,
}

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GitLabForkRemoteRequest {
    pub selection: GitLabForkSelection,
    pub source_remote: String,
    pub remote_name: String,
    pub matching: GitLabForkRemoteAction,
    pub fetch_transport: HostedCloneTransport,
    pub push_transport: HostedCloneTransport,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct GitLabForkRemoteReview {
    pub account: GitLabAccount,
    pub source: GitLabProject,
    pub fork: GitLabProject,
    pub namespace: GitLabNamespace,
    pub source_remote: String,
    pub remote_name: String,
    pub matching: GitLabForkRemoteAction,
    pub fetch_url: String,
    pub push_url: String,
}

pub struct GitLabForkRemotePlan {
    pub review: GitLabForkRemoteReview,
    request: GitLabForkRemoteRequest,
    before: Snapshot,
    created: Instant,
}

/// Only a fresh provider check can authorize publication of this reviewed plan.
pub struct RevalidatedGitLabForkRemote(GitLabForkRemotePlan);

fn refused(message: &str) -> AppError {
    AppError::new(
        "gitlabForkRemoteRefused",
        message,
        Some("Inspect the remote configuration and prepare a fresh attachment review."),
    )
}

fn current(cancellation: &CancellationToken) -> Result<(), AppError> {
    if cancellation.is_cancelled() {
        Err(operation_cancelled())
    } else {
        Ok(())
    }
}

fn approved_url(
    inspection: &GitLabForkInspection,
    transport: HostedCloneTransport,
) -> Result<String, AppError> {
    match transport {
        HostedCloneTransport::Https => &inspection.clone_https,
        HostedCloneTransport::Ssh => &inspection.clone_ssh,
    }
    .clone()
    .ok_or_else(|| refused("The verified fork does not offer one of the selected transports."))
}

fn remote_url(path: &Path, name: &str, push: bool) -> Result<Vec<u8>, AppError> {
    let args = if push {
        vec!["remote", "get-url", "--all", "--push", name]
    } else {
        vec!["remote", "get-url", "--all", name]
    };
    let bytes = git_bytes(path, &args)?;
    let value = bytes
        .strip_suffix(b"\n")
        .ok_or_else(|| refused("Git returned an ambiguous remote URL."))?;
    if value.is_empty() || value.contains(&b'\n') || value.contains(&b'\r') {
        return Err(refused("Select a remote with one unambiguous URL."));
    }
    Ok(value.to_vec())
}

fn config_records(bytes: &[u8]) -> impl Iterator<Item = (&[u8], &[u8])> {
    bytes
        .split(|byte| *byte == 0)
        .filter(|entry| !entry.is_empty())
        .map(|entry| match entry.iter().position(|byte| *byte == b'\n') {
            Some(i) => (&entry[..i], &entry[i + 1..]),
            None => (entry, &[][..]),
        })
}

fn config_key(name: &str, field: &str) -> String {
    format!("remote.{name}.{field}")
}

fn single_value<'a>(entries: &'a [u8], key: &str) -> Result<Option<&'a [u8]>, AppError> {
    let mut values = config_records(entries)
        .filter_map(|(name, value)| (name == key.as_bytes()).then_some(value));
    let found = values.next();
    if values.next().is_some() {
        return Err(refused(
            "That remote has multiple values for a URL setting.",
        ));
    }
    Ok(found)
}

fn check_target(
    path: &Path,
    request: &GitLabForkRemoteRequest,
    names: &[String],
) -> Result<(), AppError> {
    let name = &request.remote_name;
    let known = names.contains(name);
    let prefix = format!("remote.{name}.");
    let all = git_bytes(path, &["config", "--includes", "--null", "--list"])?;
    if config_records(&all).any(|(key, _)| key.starts_with(b"includeif.hasconfig:")) {
        return Err(refused(
            "A URL-dependent conditional include needs a separate configuration review.",
        ));
    }

    if request.matching == GitLabForkRemoteAction::Add {
        if known || config_records(&all).any(|(key, _)| key.starts_with(prefix.as_bytes())) {
            return Err(refused(
                "The named remote already exists. Choose replacement explicitly.",
            ));
        }
        return Ok(());
    }
    if !known {
        return Err(refused(
            "The remote chosen for replacement no longer exists.",
        ));
    }

    // Only change settings owned by this file. Includes, global settings,
    // multiple URLs and rewrites must not silently survive or redirect a replacement.
    let own = git_bytes(
        path,
        &["config", "--local", "--no-includes", "--null", "--list"],
    )?;
    let fetch_key = config_key(name, "url");
    let push_key = config_key(name, "pushurl");
    let fetch = single_value(&own, &fetch_key)?
        .ok_or_else(|| refused("The fetch URL is not stored in the repository's local config."))?;
    let push = single_value(&own, &push_key)?;
    if single_value(&all, &fetch_key)? != Some(fetch)
        || single_value(&all, &push_key)? != push
        || remote_url(path, name, false)? != fetch
        || remote_url(path, name, true)? != push.unwrap_or(fetch)
    {
        return Err(refused(
            "Inherited or rewritten remote URLs need a separate configuration review.",
        ));
    }
    Ok(())
}

fn verify_no_rewrite(
    path: &Path,
    names: &[String],
    fetch: &str,
    push: &str,
) -> Result<(), AppError> {
    let alias = (0..=names.len())
        .map(|i| format!("khronos-attachment-preview-{i}"))
        .find(|name| !names.contains(name))
        .ok_or_else(|| refused("No free URL preview name was found."))?;
    let settings = [
        format!("remote.{alias}.url={fetch}"),
        format!("remote.{alias}.pushurl={push}"),
    ];
    let listing = git_bytes(
        path,
        &["-c", &settings[0], "-c", &settings[1], "remote", "-v"],
    )?;
    let prefix = format!("{alias}\t");
    let rows: Vec<_> = listing
        .split(|b| *b == b'\n')
        .filter(|line| line.starts_with(prefix.as_bytes()))
        .collect();
    if rows
        != [
            format!("{prefix}{fetch} (fetch)").as_bytes(),
            format!("{prefix}{push} (push)").as_bytes(),
        ]
    {
        return Err(refused(
            "Git would rewrite one of the proposed fetch or push URLs.",
        ));
    }
    Ok(())
}

fn prepare_review(
    path: &Path,
    before: &Snapshot,
    request: &GitLabForkRemoteRequest,
    transport: &mut (impl GitLabReadTransport + ?Sized),
    instance: &GitLabInstance,
    account: &GitLabAccount,
    cancellation: &CancellationToken,
) -> Result<GitLabForkRemoteReview, AppError> {
    current(cancellation)?;
    validate_remote_name(path, &request.source_remote)?;
    validate_remote_name(path, &request.remote_name)?;
    if request.remote_name.len() > 128 {
        return Err(refused("Use a remote name of at most 128 bytes."));
    }
    let names = read_remotes(path)?
        .into_iter()
        .map(|remote| remote.name)
        .collect::<Vec<_>>();
    check_target(path, request, &names)?;
    let (inspection, proof) = gitlab_forks::inspect_fork_for_attachment(
        transport,
        instance,
        account,
        &request.selection,
        cancellation,
    )?;
    let owns_namespace = match inspection.namespace.kind {
        GitLabNamespaceKind::User => inspection.namespace.full_path == account.login,
        GitLabNamespaceKind::Group => proof.group_owner,
    };
    if !owns_namespace {
        return Err(refused(
            "Select a fork in your personal namespace or a group where GitLab confirms you are an Owner.",
        ));
    }
    let source_url = remote_url(path, &request.source_remote, false)?;
    if ![proof.source_https.as_deref(), proof.source_ssh.as_deref()]
        .into_iter()
        .flatten()
        .any(|value| value.as_bytes() == source_url)
    {
        return Err(refused(
            "The selected source remote does not identify the verified GitLab source.",
        ));
    }

    let fetch_url = approved_url(&inspection, request.fetch_transport)?;
    let push_url = approved_url(&inspection, request.push_transport)?;
    verify_no_rewrite(path, &names, &fetch_url, &push_url)?;
    if snapshot(path)? != *before {
        return Err(refused(
            "The local Git configuration changed while reviewing the fork.",
        ));
    }
    current(cancellation)?;
    Ok(GitLabForkRemoteReview {
        account: account.clone(),
        source: inspection.source,
        fork: inspection.project,
        namespace: inspection.namespace,
        source_remote: request.source_remote.clone(),
        remote_name: request.remote_name.clone(),
        matching: request.matching,
        fetch_url,
        push_url,
    })
}

pub fn prepare_gitlab_fork_remote(
    path: &Path,
    request: GitLabForkRemoteRequest,
    transport: &mut (impl GitLabReadTransport + ?Sized),
    instance: &GitLabInstance,
    account: &GitLabAccount,
    cancellation: &CancellationToken,
) -> Result<GitLabForkRemotePlan, AppError> {
    let before = snapshot(path)?;
    let review = prepare_review(
        path,
        &before,
        &request,
        transport,
        instance,
        account,
        cancellation,
    )?;
    Ok(GitLabForkRemotePlan {
        review,
        request,
        before,
        created: Instant::now(),
    })
}

pub fn revalidate_gitlab_fork_remote(
    path: &Path,
    plan: GitLabForkRemotePlan,
    transport: &mut (impl GitLabReadTransport + ?Sized),
    instance: &GitLabInstance,
    account: &GitLabAccount,
    cancellation: &CancellationToken,
) -> Result<RevalidatedGitLabForkRemote, AppError> {
    if plan.created.elapsed() >= Duration::from_secs(15 * 60)
        || snapshot(path)? != plan.before
        || &plan.review.account != account
    {
        return Err(refused(
            "The account, repository or configuration changed after review.",
        ));
    }
    if prepare_review(
        path,
        &plan.before,
        &plan.request,
        transport,
        instance,
        account,
        cancellation,
    )? != plan.review
    {
        return Err(refused(
            "The verified fork or its transports changed after review.",
        ));
    }
    Ok(RevalidatedGitLabForkRemote(plan))
}

// The stage can contain existing private config. Use an owned process-private
// directory and never return its path or Git's config diagnostics.
struct Stage(PathBuf);

impl Stage {
    fn new() -> Result<Self, AppError> {
        let mut bytes = [0; 16];
        getrandom::fill(&mut bytes)
            .map_err(|_| refused("Cannot create private configuration storage."))?;
        let suffix: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
        let directory = std::env::temp_dir().join(format!("git-khronos-fork-config-{suffix}"));
        #[cfg_attr(not(unix), allow(unused_mut))]
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        builder
            .create(&directory)
            .map_err(|_| refused("Cannot create private configuration storage."))?;
        Ok(Self(directory))
    }
}
impl Drop for Stage {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn candidate(path: &Path, plan: &GitLabForkRemotePlan) -> Result<Vec<u8>, AppError> {
    let mut config = plan.before.config.clone();
    let review = &plan.review;
    let name = &review.remote_name;
    if review.matching == GitLabForkRemoteAction::Add {
        config.extend_from_slice(
            format!(
                "\n\n[remote {}]\n\turl = {}\n\tpushurl = {}\n\tfetch = {}\n",
                quoted(name),
                quoted(&review.fetch_url),
                quoted(&review.push_url),
                quoted(&format!("+refs/heads/*:refs/remotes/{name}/*")),
            )
            .as_bytes(),
        );
        return Ok(config);
    }
    let stage = Stage::new()?;
    let file = stage.0.join("config");
    let file_path = file
        .to_str()
        .ok_or_else(|| refused("The private configuration path is not representable."))?;
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options
        .open(&file)
        .and_then(|mut file| file.write_all(&config))
        .map_err(|_| refused("Cannot prepare the private configuration candidate."))?;
    for (field, value) in [("url", &review.fetch_url), ("pushurl", &review.push_url)] {
        git_bytes(
            path,
            &[
                "config",
                "--file",
                file_path,
                "--no-includes",
                "--replace-all",
                &config_key(name, field),
                value,
            ],
        )?;
    }
    fs::read(&file).map_err(|_| refused("Cannot read the private configuration candidate."))
}

pub fn apply_revalidated_gitlab_fork_remote(
    path: &Path,
    checked: RevalidatedGitLabForkRemote,
    cancellation: &CancellationToken,
) -> Result<GitLabForkRemoteReview, AppError> {
    current(cancellation)?;
    let plan = checked.0;
    let review = &plan.review;
    let name = &review.remote_name;
    let fetch = config_key(name, "url");
    let push = config_key(name, "pushurl");
    let fetch_spec = config_key(name, "fetch");
    let ignored = |key: &[u8]| {
        key == fetch.as_bytes()
            || key == push.as_bytes()
            || review.matching == GitLabForkRemoteAction::Add && key == fetch_spec.as_bytes()
    };
    let bytes = candidate(path, &plan)?;
    publish_config(
        path,
        &plan.before,
        &bytes,
        plan.created,
        cancellation,
        |actual| {
            if !config_records(actual)
                .filter(|(key, _)| !ignored(key))
                .eq(config_records(&plan.before.local_entries).filter(|(key, _)| !ignored(key)))
                || single_value(actual, &fetch)? != Some(review.fetch_url.as_bytes())
                || single_value(actual, &push)? != Some(review.push_url.as_bytes())
                || review.matching == GitLabForkRemoteAction::Add
                    && single_value(actual, &fetch_spec)?
                        != Some(format!("+refs/heads/*:refs/remotes/{name}/*").as_bytes())
            {
                return Err(refused(
                    "The proposed configuration would alter unreviewed settings.",
                ));
            }
            Ok(())
        },
    )?;
    Ok(review.clone())
}

#[cfg(test)]
#[path = "gitlab_fork_remote_tests.rs"]
mod tests;
