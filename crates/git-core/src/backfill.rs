//! Download promised blobs only after an explicit review of local metadata.
use super::*;
use std::collections::BTreeSet;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct BackfillReview {
    pub tip: String,
    pub remotes: Vec<String>,
    pub target_key: String,
}

fn refused(message: &str) -> AppError {
    AppError::new("backfillUnavailable", message, None)
}

pub fn review(path: &Path) -> Result<BackfillReview, AppError> {
    without_lazy_fetch(|| {
        let config = [
            "config",
            "--null",
            "--get-regexp",
            r"^(extensions\.partialclone|remote\..*\.(promisor|partialclonefilter))$",
        ];
        let (output, cut) = run_git_with_stdout_limit(path, &config, 64 * 1024)?;
        if cut {
            return Err(refused(
                "Partial clone configuration is too large to review.",
            ));
        }
        if output.status.code() != Some(1) {
            ensure_success("review partial clone", &output)?;
        }
        let text = std::str::from_utf8(&output.stdout)
            .map_err(|_| refused("Cannot display remote names safely."))?;
        let mut names = BTreeSet::new();
        for record in text.split_terminator('\0') {
            let (key, value) = record.split_once('\n').unwrap_or((record, ""));
            let name = if key == "extensions.partialclone" {
                value
            } else if let Some(name) = key
                .strip_prefix("remote.")
                .and_then(|k| k.strip_suffix(".partialclonefilter"))
            {
                name
            } else if let Some(name) = key
                .strip_prefix("remote.")
                .and_then(|k| k.strip_suffix(".promisor"))
            {
                if matches!(
                    value.to_ascii_lowercase().as_str(),
                    "false" | "no" | "off" | "0"
                ) {
                    continue;
                }
                name
            } else {
                continue;
            };
            if name.is_empty() || name.starts_with('-') || name.chars().any(char::is_control) {
                return Err(refused("Cannot review this promisor remote name."));
            }
            names.insert(name);
        }
        if names.is_empty() {
            return Err(refused(
                "This checkout has no configured promisor remote. Backfill is only for partial clones.",
            ));
        }
        if names.len() > 32 {
            return Err(refused("Too many promisor remotes to review."));
        }
        // Help is a local capability probe, not a trial fetch. Require support for
        // an immutable revision argument rather than silently operating on a moved HEAD.
        let builtins = run_git(path, &["--list-cmds=builtins"])?;
        if !builtins.status.success()
            || !builtins
                .stdout
                .split(|b| *b == b'\n')
                .any(|name| name == b"backfill")
        {
            return Err(refused("Installed Git does not provide built-in backfill."));
        }
        let help = run_git(path, &["backfill", "-h"])?;
        if ![help.stdout, help.stderr]
            .concat()
            .windows(b"<revision-range>".len())
            .any(|s| s == b"<revision-range>")
        {
            return Err(refused(
                "Installed Git does not advertise revision-scoped backfill. Upgrade Git to use this action.",
            ));
        }
        let head = run_git(path, &["rev-parse", "--verify", "HEAD^{commit}"])?;
        ensure_success("read backfill tip", &head)?;
        let tip = String::from_utf8_lossy(&head.stdout).trim().to_owned();
        validate_commit_oid(&tip)?;
        let mut identity = output.stdout.clone();
        let mut remotes = Vec::new();
        for name in names {
            let (urls, cut) = run_git_with_stdout_limit(
                path,
                &["remote", "get-url", "--all", "--", name],
                65536,
            )?;
            ensure_success("inspect promisor remote destination", &urls)?;
            if cut || urls.stdout.is_empty() {
                return Err(refused("Cannot identify the promisor remote destination."));
            }
            identity.extend_from_slice(name.as_bytes());
            identity.push(0);
            identity.extend(urls.stdout);
            identity.push(0);
            remotes.push(name.to_owned());
        }
        let key =
            gix::objs::compute_hash(gix::hash::Kind::Sha256, gix::objs::Kind::Blob, &identity)
                .map_err(|_| refused("Cannot identify backfill configuration."))?;
        Ok(BackfillReview {
            tip,
            remotes,
            target_key: key.to_string(),
        })
    })
}
pub fn execute(
    path: &Path,
    expected: &BackfillReview,
    cancellation: &CancellationToken,
) -> Result<(), AppError> {
    if cancellation.is_cancelled() {
        return Err(operation_cancelled());
    }
    if &review(path)? != expected {
        return Err(refused(
            "The checkout tip or promisor remote changed. Review backfill again.",
        ));
    }
    let out = run_transport(
        path,
        &["backfill", "--no-sparse", &expected.tip],
        Some(cancellation),
        None,
    )?;
    ensure_success("download promised file objects", &out)
}
