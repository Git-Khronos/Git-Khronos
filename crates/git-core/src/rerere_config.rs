use super::*;
use std::io::{Read, Write};

const MAX_CONFIG: usize = 1024 * 1024;
const KEY: &str = "rerere.enabled";
const AUTO_UPDATE: &str = "rerere.autoupdate";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ConflictReuseChange {
    EnableReuse,
    DisableReuse,
    DisableAutomaticStaging,
}

impl ConflictReuseChange {
    fn setting(self) -> (&'static str, &'static str) {
        match self {
            Self::EnableReuse => (KEY, "true"),
            Self::DisableReuse => (KEY, "false"),
            Self::DisableAutomaticStaging => (AUTO_UPDATE, "false"),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConflictReuseReview {
    pub enabled_before: Option<bool>,
    pub auto_update: bool,
    pub change: ConflictReuseChange,
    pub state: String,
}

fn refused(message: &str) -> AppError {
    AppError::new(
        "conflictReuseConfigRefused",
        message,
        Some("Review the current repository settings again, or configure rerere with Git."),
    )
}

fn config_file(path: &Path) -> Result<PathBuf, AppError> {
    if !cfg!(target_os = "linux") {
        return Err(refused(
            "Reviewed local configuration changes are available on Linux.",
        ));
    }
    let output = run_git(
        path,
        &["rev-parse", "--path-format=absolute", "--git-common-dir"],
    )?;
    if !output.status.success() {
        return Err(refused(
            "The Git configuration location could not be resolved.",
        ));
    }
    Ok(git_absolute_path(&output.stdout)?
        .canonicalize()
        .map_err(|_| refused("The Git directory could not be resolved."))?
        .join("config"))
}

fn file_bytes(file: &Path) -> Result<(Vec<u8>, fs::Metadata), AppError> {
    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(
            (rustix::fs::OFlags::NOFOLLOW | rustix::fs::OFlags::NONBLOCK).bits() as i32,
        );
    }
    let file = options
        .open(file)
        .map_err(|_| refused("The local configuration cannot be read."))?;
    let metadata = file
        .metadata()
        .map_err(|_| refused("The local configuration cannot be inspected."))?;
    if !metadata.is_file() || metadata.len() > MAX_CONFIG as u64 {
        return Err(refused(
            "A regular local config file no larger than 1 MiB is required.",
        ));
    }
    let mut bytes = Vec::new();
    file.take((MAX_CONFIG + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|_| refused("The local configuration could not be read."))?;
    if bytes.len() > MAX_CONFIG {
        return Err(refused("The local configuration exceeds the review limit."));
    }
    Ok((bytes, metadata))
}

fn entries(path: &Path, file: &Path) -> Result<Vec<u8>, AppError> {
    let file = file
        .to_str()
        .ok_or_else(|| refused("The configuration path is not representable."))?;
    let (output, truncated) = run_git_with_stdout_limit(
        path,
        &[
            "config",
            "--file",
            file,
            "--no-includes",
            "--null",
            "--list",
        ],
        MAX_CONFIG,
    )?;
    if truncated || !output.status.success() {
        return Err(refused("Git could not inspect the bounded configuration."));
    }
    Ok(output.stdout)
}

fn config_pairs(bytes: &[u8]) -> impl Iterator<Item = (&[u8], Option<&[u8]>)> + Clone {
    bytes
        .split(|byte| *byte == 0)
        .filter(|entry| !entry.is_empty())
        .map(|entry| match entry.iter().position(|byte| *byte == b'\n') {
            Some(index) => (&entry[..index], Some(&entry[index + 1..])),
            None => (entry, None),
        })
}

fn scoped_bool(path: &Path, key: &str) -> Result<Option<bool>, AppError> {
    let (output, truncated) = run_git_with_stdout_limit(
        path,
        &[
            "config",
            "--show-scope",
            "--null",
            "--type=bool",
            "--get",
            key,
        ],
        64,
    )?;
    if !truncated
        && output.status.code() == Some(1)
        && output.stdout.is_empty()
        && output.stderr.is_empty()
    {
        return Ok(None);
    }
    if !truncated && output.status.success() {
        match output
            .stdout
            .split(|byte| *byte == 0)
            .collect::<Vec<_>>()
            .as_slice()
        {
            [b"system" | b"global" | b"local", b"true", b""] => return Ok(Some(true)),
            [b"system" | b"global" | b"local", b"false", b""] => return Ok(Some(false)),
            _ => {}
        }
    }
    Err(refused(
        "An invalid value or a higher-priority Git configuration overrides the repository setting.",
    ))
}

struct Plan {
    review: ConflictReuseReview,
    config: Vec<u8>,
    entries: Vec<u8>,
    permissions: fs::Permissions,
}

fn plan(path: &Path, file: &Path, change: ConflictReuseChange) -> Result<Plan, AppError> {
    let (config, metadata) = file_bytes(file)?;
    let entries = entries(path, file)?;
    let pairs = config_pairs(&entries);
    let (key, value) = change.setting();
    if pairs.clone().any(|(key, _)| {
        key.starts_with(b"include.")
            || key.starts_with(b"includeif.")
            || key == b"extensions.worktreeconfig"
    }) || pairs.filter(|(name, _)| *name == key.as_bytes()).count() > 1
    {
        return Err(refused(
            "Local includes, worktree-specific configuration and duplicate rerere settings require Git.",
        ));
    }
    let enabled_before = scoped_bool(path, KEY)?;
    let auto_update = scoped_bool(path, AUTO_UPDATE)?.unwrap_or(false);
    if change == ConflictReuseChange::EnableReuse && auto_update {
        return Err(refused(
            "Automatic staging is enabled. Review turning it off before enabling reuse here.",
        ));
    }
    let mut hash = gix::hash::hasher(gix::hash::Kind::Sha256);
    for location in [path, file] {
        let location = location.as_os_str().as_encoded_bytes();
        hash.update(&(location.len() as u64).to_le_bytes());
        hash.update(location);
    }
    hash.update(key.as_bytes());
    hash.update(b"=");
    hash.update(value.as_bytes());
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        hash.update(&metadata.dev().to_le_bytes());
        hash.update(&metadata.ino().to_le_bytes());
        hash.update(&metadata.mode().to_le_bytes());
    }
    hash.update(&config);
    let state = hash
        .try_finalize()
        .map_err(|_| refused("The local configuration fingerprint could not be computed."))?
        .to_string();
    Ok(Plan {
        review: ConflictReuseReview {
            enabled_before,
            auto_update,
            change,
            state,
        },
        config,
        entries,
        permissions: metadata.permissions(),
    })
}

pub fn review_conflict_reuse_change(
    path: &Path,
    change: ConflictReuseChange,
) -> Result<ConflictReuseReview, AppError> {
    git_cancellation::inspect_within(Duration::from_secs(3), || {
        let file = config_file(path)?;
        Ok(plan(path, &file, change)?.review)
    })
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use ConflictReuseChange::{DisableAutomaticStaging, DisableReuse, EnableReuse};

    #[test]
    fn reviewed_rerere_config_is_local_and_preserves_index_worktree_and_cache() {
        let fixture = isolated_git::IsolatedGit::new("test-rerere-setting").unwrap();
        let path = fixture.path();
        let git = |args: &[&str]| {
            let output = run_git(path, args).unwrap();
            ensure_success("prepare rerere configuration fixture", &output).unwrap();
            output.stdout
        };
        git(&["init", "-qb", "main"]);
        git(&["config", "--local", "rerere.autoupdate", "false"]);
        git(&["config", "--local", "khronos.fixture", "mixed\nvalue"]);
        fs::write(path.join("example"), b"staged").unwrap();
        git(&["add", "example"]);
        fs::write(path.join("example"), b"unstaged").unwrap();
        let index = fs::read(path.join(".git/index")).unwrap();
        let config = path.join(".git/config");
        let lock = path.join(".git/config.lock");
        let review = review_conflict_reuse_change(path, EnableReuse).unwrap();
        fs::write(&lock, "another Git process").unwrap();
        assert!(apply_conflict_reuse_change(path, &review).is_err());
        assert_eq!(fs::read(&lock).unwrap(), b"another Git process");
        fs::remove_file(lock).unwrap();

        git(&["config", "--local", "khronos.other", "newer setting"]);
        let latest = fs::read(&config).unwrap();
        assert!(apply_conflict_reuse_change(path, &review).is_err());
        assert_eq!(fs::read(&config).unwrap(), latest);
        let enable = review_conflict_reuse_change(path, EnableReuse).unwrap();
        apply_conflict_reuse_change(path, &enable).unwrap();
        assert_eq!(git(&["config", "--local", "--get", KEY]), b"true\n");
        assert_eq!(
            git(&["config", "--local", "--get", "khronos.fixture"]),
            b"mixed\nvalue\n"
        );

        git(&["config", "--local", "rerere.autoupdate", "true"]);
        assert!(review_conflict_reuse_change(path, EnableReuse).is_err());
        let disable = review_conflict_reuse_change(path, DisableReuse).unwrap();
        apply_conflict_reuse_change(path, &disable).unwrap();
        assert_eq!(git(&["config", "--local", "--get", KEY]), b"false\n");
        assert_eq!(
            git(&["config", "--local", "--get", "rerere.autoupdate"]),
            b"true\n"
        );
        let auto_staging = review_conflict_reuse_change(path, DisableAutomaticStaging).unwrap();
        let mut wrong_action = auto_staging.clone();
        wrong_action.change = DisableReuse;
        assert!(apply_conflict_reuse_change(path, &wrong_action).is_err());
        apply_conflict_reuse_change(path, &auto_staging).unwrap();
        assert_eq!(git(&["config", "--local", "--get", KEY]), b"false\n");
        assert_eq!(
            git(&["config", "--local", "--get", AUTO_UPDATE]),
            b"false\n"
        );
        assert!(review_conflict_reuse_change(path, EnableReuse).is_ok());
        assert_eq!(fs::read(path.join(".git/index")).unwrap(), index);
        assert_eq!(fs::read(path.join("example")).unwrap(), b"unstaged");
        assert!(!path.join(".git/rr-cache").exists());
    }

    #[test]
    fn rerere_refuses_local_includes_and_worktree_overrides() {
        let fixture = isolated_git::IsolatedGit::new("test-rerere-include").unwrap();
        let path = fixture.path();
        for args in [
            &["init", "-q"][..],
            &["config", "--local", "include.path", "other"],
        ] {
            ensure_success("prepare fixture", &run_git(path, args).unwrap()).unwrap();
        }
        assert!(review_conflict_reuse_change(path, EnableReuse).is_err());
        for args in [
            &["config", "--local", "--unset", "include.path"][..],
            &["config", "--local", "extensions.worktreeConfig", "true"],
            &["config", "--worktree", "rerere.enabled", "false"],
        ] {
            ensure_success("prepare fixture", &run_git(path, args).unwrap()).unwrap();
        }
        assert!(review_conflict_reuse_change(path, EnableReuse).is_err());
        assert!(review_conflict_reuse_change(path, DisableAutomaticStaging).is_err());
    }

    #[test]
    fn disabling_autostaging_keeps_real_resolution_reuse_without_staging_it() {
        let fixture = isolated_git::IsolatedGit::new("test-rerere-reuse").unwrap();
        let path = fixture.path();
        let file = path.join("file");
        let git = |args: &[&str]| {
            let output = run_git(path, args).unwrap();
            ensure_success("prepare rerere replay fixture", &output).unwrap();
            output.stdout
        };
        git(&["init", "-qb", "main"]);
        git(&["config", "user.name", "Owned"]);
        git(&["config", "user.email", "owned@example.test"]);
        git(&["config", "commit.gpgsign", "false"]);
        git(&["config", KEY, "true"]);
        git(&["config", AUTO_UPDATE, "true"]);
        fs::write(&file, "base\n").unwrap();
        git(&["add", "file"]);
        git(&["commit", "-qm", "base"]);
        git(&["switch", "-qc", "incoming"]);
        fs::write(&file, "incoming\n").unwrap();
        git(&["commit", "-qam", "incoming"]);
        git(&["switch", "-q", "main"]);
        fs::write(&file, "current\n").unwrap();
        git(&["commit", "-qam", "current"]);
        let merge = || {
            let result = run_git(path, &["merge", "--no-edit", "incoming"]).unwrap();
            assert_eq!(result.status.code(), Some(1));
        };
        merge();
        fs::write(&file, "resolved\n").unwrap();
        git(&["rerere"]);
        git(&["merge", "--abort"]);

        let review = review_conflict_reuse_change(path, DisableAutomaticStaging).unwrap();
        assert!(review.auto_update);
        assert_eq!(review.enabled_before, Some(true));
        apply_conflict_reuse_change(path, &review).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "current\n");
        merge();
        assert_eq!(fs::read_to_string(&file).unwrap(), "resolved\n");
        assert_eq!(
            git(&["ls-files", "-u", "--", "file"])
                .split(|&byte| byte == b'\n')
                .count(),
            4
        );
    }
}
pub fn apply_conflict_reuse_change(
    path: &Path,
    reviewed: &ConflictReuseReview,
) -> Result<(), AppError> {
    git_cancellation::inspect_within(Duration::from_secs(5), || {
        let file = config_file(path)?;
        let mut lock = gix::lock::File::acquire_to_update_resource(
            &file,
            gix::lock::acquire::Fail::Immediately,
            None,
            Default::default(),
        )
        .map_err(|_| refused("Git configuration is locked or cannot be written."))?;
        let before = plan(path, &file, reviewed.change)?;
        if before.review != *reviewed {
            return Err(refused("The repository settings changed after review."));
        }
        let scratch = isolated_git::IsolatedGit::new("rerere-config")
            .map_err(|_| refused("Could not prepare private config storage."))?;
        let candidate = scratch.path().join("config");
        fs::write(&candidate, &before.config)
            .map_err(|_| refused("Could not prepare the private configuration copy."))?;
        let filename = candidate
            .to_str()
            .ok_or_else(|| refused("The private configuration path is not representable."))?;
        let (key, value) = reviewed.change.setting();
        let output = run_git(
            path,
            &[
                "config",
                "--file",
                filename,
                "--no-includes",
                "--replace-all",
                key,
                value,
            ],
        )?;
        if !output.status.success() {
            return Err(refused("Git refused to prepare the new reuse setting."));
        }
        let after = entries(path, &candidate)?;
        if !config_pairs(&after)
            .filter(|(name, _)| *name == key.as_bytes())
            .eq([(key.as_bytes(), Some(value.as_bytes()))])
            || !config_pairs(&before.entries)
                .filter(|(name, _)| *name != key.as_bytes())
                .eq(config_pairs(&after).filter(|(name, _)| *name != key.as_bytes()))
        {
            return Err(refused(
                "The prepared change would modify other Git settings.",
            ));
        }
        let (bytes, _) = file_bytes(&candidate)?;
        lock.with_mut(|file| {
            file.set_permissions(before.permissions)?;
            file.write_all(&bytes)?;
            file.flush()?;
            file.sync_all()
        })
        .map_err(|_| refused("The prepared configuration could not be persisted."))?;
        if config_file(path)? != file || plan(path, &file, reviewed.change)?.review != *reviewed {
            return Err(refused(
                "The repository settings changed before publication.",
            ));
        }
        let directory = fs::File::open(
            file.parent()
                .ok_or_else(|| refused("Missing Git directory."))?,
        )
        .map_err(|_| refused("The Git configuration directory could not be opened."))?;
        lock.commit().map_err(|_| {
            AppError::new(
                "conflictReuseConfigPublicationUnconfirmed",
                "Could not confirm publication of the reviewed configuration.",
                Some("Read the current setting before preparing another change."),
            )
        })?;
        directory.sync_all().map_err(|_| AppError::new(
            "conflictReuseConfigDurabilityUnconfirmed",
            "The reviewed setting was applied, but its durability on disk could not be confirmed.",
            Some("Read the current setting before preparing another change."),
        ))?;
        Ok(())
    })
}
