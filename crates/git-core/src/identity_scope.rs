//! Native Git identity and configuration-origin inspection for scope reviews.
use super::*;

const ORIGIN_LIMIT: usize = 32 * 1024;
const IDENTITY_INSPECTION_BUDGET: Duration = Duration::from_secs(3);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum IdentityWriteScope {
    Repository,
    Global,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum IdentityValueScope {
    System,
    Global,
    Local,
    Worktree,
    Command,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScopedIdentityValue {
    pub value: String,
    pub scope: IdentityValueScope,
    pub origin: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IdentityPair {
    pub name: String,
    pub email: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EffectiveIdentityScope {
    pub name: Option<ScopedIdentityValue>,
    pub email: Option<ScopedIdentityValue>,
    /// Git's resolved identities, which may differ from user.name/user.email
    /// due to more specific configuration or author/committer environment.
    pub author: Option<IdentityPair>,
    pub committer: Option<IdentityPair>,
}

fn read_error() -> AppError {
    AppError::new(
        "identityInspection",
        "Git could not establish the selected identity configuration.",
        Some("Check Git configuration in a terminal before reviewing identity changes."),
    )
}

fn path_error() -> AppError {
    AppError::new(
        "identityConfigurationPath",
        "Git's configuration destination could not be established safely.",
        Some("Check the applicable configuration location, then review again."),
    )
}

fn clean_value(value: &str) -> bool {
    !value.chars().any(|ch| ch.is_control())
}

fn config_value(output: &[u8]) -> Result<ScopedIdentityValue, AppError> {
    let output = output.strip_suffix(b"\0").ok_or_else(read_error)?;
    let fields = output.split(|byte| *byte == 0).collect::<Vec<_>>();
    let [scope, origin, value] = fields.as_slice() else {
        return Err(read_error());
    };
    let scope = match *scope {
        b"system" => IdentityValueScope::System,
        b"global" => IdentityValueScope::Global,
        b"local" => IdentityValueScope::Local,
        b"worktree" => IdentityValueScope::Worktree,
        b"command" => IdentityValueScope::Command,
        _ => IdentityValueScope::Unknown,
    };
    let origin = std::str::from_utf8(origin).map_err(|_| read_error())?;
    let value = std::str::from_utf8(value).map_err(|_| read_error())?;
    if !clean_value(origin) || !clean_value(value) {
        return Err(read_error());
    }
    Ok(ScopedIdentityValue {
        value: value.into(),
        scope,
        origin: origin.into(),
    })
}

fn read_identity_value(path: &Path, key: &str) -> Result<Option<ScopedIdentityValue>, AppError> {
    let (output, truncated) = run_git_with_stdout_limit(
        path,
        &[
            "config",
            "--show-scope",
            "--show-origin",
            "--null",
            "--get",
            key,
        ],
        ORIGIN_LIMIT,
    )?;
    if truncated {
        return Err(read_error());
    }
    match output.status.code() {
        Some(0) => config_value(&output.stdout).map(Some),
        Some(1) if output.stdout.is_empty() && output.stderr.is_empty() => Ok(None),
        _ => Err(read_error()),
    }
}

fn identity_pair(output: &[u8]) -> Option<IdentityPair> {
    let line = std::str::from_utf8(output.strip_suffix(b"\n")?)
        .ok()?
        .trim_end_matches('\r');
    if !clean_value(line) {
        return None;
    }
    let (identity, time) = line.rsplit_once("> ")?;
    let (name, email) = identity.rsplit_once(" <")?;
    let (seconds, timezone) = time.split_once(' ')?;
    if name.is_empty()
        || email.is_empty()
        || seconds.parse::<i64>().is_err()
        || timezone.len() != 5
        || !timezone.starts_with(['+', '-'])
        || !timezone[1..].bytes().all(|byte| byte.is_ascii_digit())
    {
        return None;
    }
    Some(IdentityPair {
        name: name.into(),
        email: email.into(),
    })
}

fn read_identity_pair(path: &Path, variable: &str) -> Result<Option<IdentityPair>, AppError> {
    let (output, truncated) = run_git_with_stdout_limit(path, &["var", variable], ORIGIN_LIMIT)?;
    if truncated {
        return Err(read_error());
    }
    if !output.status.success() {
        // Git may not be able to infer an effective identity; keep that
        // distinct from config absence and never publish raw diagnostics.
        return Ok(None);
    }
    identity_pair(&output.stdout)
        .map(Some)
        .ok_or_else(read_error)
}

pub fn inspect_identity_scope(
    path: &Path,
    cancellation: &CancellationToken,
) -> Result<EffectiveIdentityScope, AppError> {
    without_lazy_fetch_cancellable(cancellation, || {
        git_cancellation::inspect_within(IDENTITY_INSPECTION_BUDGET, || {
            Ok(EffectiveIdentityScope {
                name: read_identity_value(path, "user.name")?,
                email: read_identity_value(path, "user.email")?,
                author: read_identity_pair(path, "GIT_AUTHOR_IDENT")?,
                committer: read_identity_pair(path, "GIT_COMMITTER_IDENT")?,
            })
        })
    })
}

fn approved_config_path(path: PathBuf) -> Result<PathBuf, AppError> {
    let text = path.to_str().ok_or_else(path_error)?;
    if !path.is_absolute()
        || !clean_value(text)
        || path
            .components()
            .any(|part| matches!(part, std::path::Component::ParentDir))
    {
        return Err(path_error());
    }
    Ok(path)
}

fn global_destination(paths: &[PathBuf]) -> Result<PathBuf, AppError> {
    match paths {
        [one] => approved_config_path(one.clone()),
        [first, second] => {
            // Derive the roles from the documented file names, not an
            // assumption about the order printed by git var.
            let (home, xdg) = if first.file_name().is_some_and(|name| name == ".gitconfig") {
                (first, second)
            } else {
                (second, first)
            };
            if !home.file_name().is_some_and(|name| name == ".gitconfig")
                || !xdg.ends_with(Path::new("git/config"))
            {
                return Err(path_error());
            }
            let home = approved_config_path(home.clone())?;
            let xdg = approved_config_path(xdg.clone())?;
            let exists = |path: &Path| match fs::symlink_metadata(path) {
                Ok(_) => Ok(true),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
                Err(_) => Err(path_error()),
            };
            // Git reads XDG then HOME. Its global write uses XDG only when
            // XDG exists and HOME does not.
            if !exists(&home)? && exists(&xdg)? {
                Ok(xdg)
            } else {
                Ok(home)
            }
        }
        _ => Err(path_error()),
    }
}

fn global_candidates_from_git(path: &Path) -> Result<Option<Vec<PathBuf>>, AppError> {
    let (output, truncated) =
        run_git_with_stdout_limit(path, &["var", "GIT_CONFIG_GLOBAL"], ORIGIN_LIMIT)?;
    if truncated {
        return Err(path_error());
    }
    match output.status.code() {
        Some(0) => {
            let text = std::str::from_utf8(&output.stdout).map_err(|_| path_error())?;
            text.lines()
                .map(|line| approved_config_path(PathBuf::from(line)))
                .collect::<Result<Vec<_>, _>>()
                .map(Some)
        }
        Some(129) => Ok(None), // Older supported Git versions do not have this variable.
        _ => Err(path_error()),
    }
}

fn documented_global_candidates(
    override_file: Option<std::ffi::OsString>,
    home: Option<PathBuf>,
    xdg: Option<std::ffi::OsString>,
) -> Result<Vec<PathBuf>, AppError> {
    if let Some(file) = override_file {
        return approved_config_path(PathBuf::from(file)).map(|path| vec![path]);
    }
    let home = home.ok_or_else(path_error)?;
    let xdg = xdg
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".config"));
    Ok(vec![
        approved_config_path(xdg.join("git/config"))?,
        approved_config_path(home.join(".gitconfig"))?,
    ])
}

pub fn identity_config_destination(
    path: &Path,
    scope: IdentityWriteScope,
) -> Result<PathBuf, AppError> {
    match scope {
        IdentityWriteScope::Repository => {
            let (output, truncated) = run_git_with_stdout_limit(
                path,
                &["rev-parse", "--path-format=absolute", "--git-common-dir"],
                ORIGIN_LIMIT,
            )?;
            if truncated || !output.status.success() {
                return Err(path_error());
            }
            approved_config_path(git_absolute_path(&output.stdout)?.join("config"))
        }
        IdentityWriteScope::Global => {
            let globals = match global_candidates_from_git(path)? {
                Some(globals) => globals,
                None => documented_global_candidates(
                    std::env::var_os("GIT_CONFIG_GLOBAL"),
                    std::env::var_os("HOME")
                        .filter(|value| !value.is_empty())
                        .map(PathBuf::from)
                        .or_else(std::env::home_dir),
                    std::env::var_os("XDG_CONFIG_HOME"),
                )?,
            };
            global_destination(&globals)
        }
    }
}

const MAX_IDENTITY_CONFIG_BYTES: u64 = 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IdentityScopeReview {
    pub scope: IdentityWriteScope,
    pub config_path: String,
    pub creates_config: bool,
    pub before: EffectiveIdentityScope,
    pub proposed: IdentityPair,
    /// Opaque state stamp. No credential/config content leaves this boundary.
    pub state: String,
}

struct IdentityConfigSnapshot {
    stamp: String,
    exists: bool,
}

#[cfg(not(windows))]
fn same_directory_name(path: &Path, resolved: &Path) -> bool {
    path == resolved
}

#[cfg(windows)]
fn same_directory_name(path: &Path, resolved: &Path) -> bool {
    use std::path::{Component, Prefix};
    fn drive(components: &mut std::path::Components<'_>) -> Option<u8> {
        let Component::Prefix(prefix) = components.next()? else {
            return None;
        };
        let (Prefix::Disk(drive) | Prefix::VerbatimDisk(drive)) = prefix.kind() else {
            return None;
        };
        (components.next()? == Component::RootDir).then_some(drive.to_ascii_uppercase())
    }
    let (mut original, mut actual) = (path.components(), resolved.components());
    let Some(original_drive) = drive(&mut original) else {
        return false;
    };
    if drive(&mut actual) != Some(original_drive) {
        return false;
    }
    loop {
        match (original.next(), actual.next()) {
            (None, None) => return true,
            (Some(Component::Normal(a)), Some(Component::Normal(b)))
                if a.to_str()
                    .zip(b.to_str())
                    .is_some_and(|(a, b)| a.eq_ignore_ascii_case(b)) => {}
            _ => return false,
        }
    }
}

fn config_snapshot(file: &Path) -> Result<IdentityConfigSnapshot, AppError> {
    let parent = file.parent().ok_or_else(path_error)?;
    let leaf = file
        .file_name()
        .and_then(std::ffi::OsStr::to_str)
        .ok_or_else(path_error)?;
    // Refuse a redirected/special destination. Ordinary paths and missing
    // selected config files are separate; an unsafe parent is not creatable.
    let resolved = parent.canonicalize().map_err(|_| path_error())?;
    if !same_directory_name(parent, &resolved) {
        return Err(path_error());
    }
    let before = operation_storage::file(file).map_err(|_| path_error())?;
    if before
        .as_ref()
        .is_some_and(repository_files::is_link_or_reparse_point)
    {
        return Err(path_error());
    }
    let contents =
        operation_storage::read_bounded(parent, leaf, MAX_IDENTITY_CONFIG_BYTES, path_error)?;
    let after = operation_storage::file(file).map_err(|_| path_error())?;
    if contents.is_some() != before.is_some()
        || before.is_some() != after.is_some()
        || !parent
            .canonicalize()
            .is_ok_and(|after| same_directory_name(parent, &after))
    {
        return Err(path_error());
    }
    let mut hasher = gix::hash::hasher(gix::hash::Kind::Sha256);
    hasher.update(file.as_os_str().as_encoded_bytes());
    if let (Some(before), Some(after), Some(contents)) = (before, after, contents.as_ref()) {
        if repository_files::is_link_or_reparse_point(&after)
            || before.len() != after.len()
            || before.modified().ok() != after.modified().ok()
            || contents.len() as u64 != after.len()
        {
            return Err(path_error());
        }
        #[cfg(unix)]
        {
            let identity = file_content::worktree::identity(&before);
            if identity != file_content::worktree::identity(&after) {
                return Err(path_error());
            }
            hasher.update(format!("{identity:?}").as_bytes());
        }
        hasher.update(contents);
    }
    let stamp = hasher.try_finalize().map_err(|_| read_error())?.to_string();
    Ok(IdentityConfigSnapshot {
        stamp,
        exists: contents.is_some(),
    })
}

pub fn prepare_identity_scope_review(
    path: &Path,
    scope: IdentityWriteScope,
    name: &str,
    email: &str,
    cancellation: &CancellationToken,
) -> Result<IdentityScopeReview, AppError> {
    validate_identity_value(name, "invalidIdentityName", "Enter a Git author name.")?;
    validate_identity_value(email, "invalidIdentityEmail", "Enter a Git author email.")?;
    without_lazy_fetch_cancellable(cancellation, || {
        git_cancellation::inspect_within(IDENTITY_INSPECTION_BUDGET, || {
            let destination = identity_config_destination(path, scope)?;
            if scope == IdentityWriteScope::Global
                && identity_config_destination(path, IdentityWriteScope::Repository)? == destination
            {
                return Err(path_error());
            }
            let start = config_snapshot(&destination)?;
            let before = inspect_identity_scope(path, cancellation)?;
            let final_path = identity_config_destination(path, scope)?;
            let final_state = config_snapshot(&final_path)?;
            if final_path != destination
                || start.stamp != final_state.stamp
                || start.exists != final_state.exists
            {
                return Err(AppError::new(
                    "identityScopeStale",
                    "Git's configuration changed during review.",
                    None,
                ));
            }
            Ok(IdentityScopeReview {
                scope,
                config_path: destination.to_str().ok_or_else(path_error)?.into(),
                creates_config: !start.exists,
                before,
                proposed: IdentityPair {
                    name: name.into(),
                    email: email.into(),
                },
                state: start.stamp,
            })
        })
    })
}

fn scope_refused(message: &str) -> AppError {
    AppError::new(
        "identityScopeStale",
        message,
        Some("Inspect the current Git identity and choose the scope again."),
    )
}

fn config_entries(path: &Path, file: &Path) -> Result<Vec<u8>, AppError> {
    let file = file.to_str().ok_or_else(path_error)?;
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
        MAX_IDENTITY_CONFIG_BYTES as usize,
    )?;
    if truncated || !output.status.success() {
        return Err(scope_refused(
            "Git could not inspect the prepared configuration.",
        ));
    }
    Ok(output.stdout)
}

fn config_pairs(bytes: &[u8]) -> impl Iterator<Item = (&[u8], Option<&[u8]>)> + Clone {
    bytes
        .split(|byte| *byte == 0)
        .filter(|entry| !entry.is_empty())
        .map(|entry| {
            if let Some(position) = entry.iter().position(|byte| *byte == b'\n') {
                (&entry[..position], Some(&entry[position + 1..]))
            } else {
                (entry, None)
            }
        })
}

pub fn apply_identity_scope_review(
    path: &Path,
    approved: &IdentityScopeReview,
    cancellation: &CancellationToken,
) -> Result<(), AppError> {
    use std::io::Write;
    // Cancellation owns admission, not a rollback of the published file.
    git_cancellation::with(Some(cancellation), || {
        without_lazy_fetch(|| {
            git_cancellation::inspect_within(Duration::from_secs(8), || {
                // Derive the target from Git again. Never write a renderer path.
                let destination = identity_config_destination(path, approved.scope)?;
                if destination.to_str() != Some(&approved.config_path) {
                    return Err(scope_refused(
                        "The selected configuration scope now points to a different file.",
                    ));
                }
                let parent = destination.parent().ok_or_else(path_error)?;
                let leaf = destination
                    .file_name()
                    .and_then(std::ffi::OsStr::to_str)
                    .ok_or_else(path_error)?;
                #[cfg(windows)]
                let _parent_guards =
                    repository_files::locked_windows_parent_if_present(parent, Path::new(leaf))?.1;
                let mut lock = gix::lock::File::acquire_to_update_resource(
                    &destination,
                    gix::lock::acquire::Fail::Immediately,
                    None,
                    Default::default(),
                )
                .map_err(|_| scope_refused("Git configuration is locked or cannot be written."))?;
                let current = prepare_identity_scope_review(
                    path,
                    approved.scope,
                    &approved.proposed.name,
                    &approved.proposed.email,
                    cancellation,
                )?;
                if current != *approved {
                    return Err(scope_refused(
                        "The effective identity or selected configuration changed after review.",
                    ));
                }
                let original = operation_storage::read_bounded(
                    parent,
                    leaf,
                    MAX_IDENTITY_CONFIG_BYTES,
                    path_error,
                )?;
                let permissions = operation_storage::file(&destination)
                    .map_err(|_| path_error())?
                    .map(|metadata| metadata.permissions());
                if original.is_some() != !approved.creates_config
                    || original.is_some() != permissions.is_some()
                {
                    return Err(scope_refused(
                        "The selected configuration was replaced during review.",
                    ));
                }

                // Edit a private copy through Git. Compare all unrelated keys
                // as private data, never forwarding a config listing or stdout.
                let scratch = isolated_git::IsolatedGit::new("identity-config").map_err(|_| {
                    scope_refused("Could not prepare private identity configuration storage.")
                })?;
                let temporary = scratch.path().join("config");
                fs::write(&temporary, original.unwrap_or_default()).map_err(|_| {
                    scope_refused("Could not prepare a private configuration copy.")
                })?;
                let entries_before = config_entries(path, &temporary)?;
                let filename = temporary.to_str().ok_or_else(path_error)?;
                let expected = [
                    ("user.name", approved.proposed.name.as_str()),
                    ("user.email", approved.proposed.email.as_str()),
                ];
                for (key, value) in expected {
                    let (output, truncated) = run_git_with_stdout_limit(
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
                        ORIGIN_LIMIT,
                    )?;
                    if truncated || !output.status.success() {
                        return Err(scope_refused("Git refused to prepare the new identity."));
                    }
                }
                let entries_after = config_entries(path, &temporary)?;
                let identity_key = |key: &[u8]| matches!(key, b"user.name" | b"user.email");
                if !config_pairs(&entries_before)
                    .filter(|(key, _)| !identity_key(key))
                    .eq(config_pairs(&entries_after).filter(|(key, _)| !identity_key(key)))
                    || expected.iter().any(|(key, value)| {
                        !config_pairs(&entries_after)
                            .filter(|(name, _)| *name == key.as_bytes())
                            .eq([(key.as_bytes(), Some(value.as_bytes()))])
                    })
                {
                    return Err(scope_refused(
                        "The prepared identity would modify another Git setting.",
                    ));
                }
                let candidate = operation_storage::read_bounded(
                    scratch.path(),
                    "config",
                    MAX_IDENTITY_CONFIG_BYTES,
                    path_error,
                )?
                .ok_or_else(path_error)?;
                lock.with_mut(|file| {
                    if let Some(permissions) = permissions {
                        file.set_permissions(permissions)?;
                    }
                    file.write_all(&candidate)?;
                    file.sync_all()
                })
                .map_err(|_| {
                    scope_refused("The new identity configuration could not be persisted.")
                })?;

                let current = prepare_identity_scope_review(
                    path,
                    approved.scope,
                    &approved.proposed.name,
                    &approved.proposed.email,
                    cancellation,
                )?;
                if current != *approved {
                    return Err(scope_refused(
                        "The configuration changed before the reviewed write.",
                    ));
                }
                git_cancellation::inspection_checkpoint()?;
                lock.commit().map_err(|_| {
                    scope_refused("The reviewed identity configuration could not be published.")
                })?;
                #[cfg(unix)]
            fs::File::open(parent).and_then(|directory| directory.sync_all()).map_err(|_| AppError::new(
                "identityScopeDurability",
                "The Git identity configuration was written, but directory durability could not be confirmed.",
                Some("Read the current configuration before retrying. No automatic retry is performed."),
            ))?;
                Ok(())
            })
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identity_scope_repository_review_reads_effective_origin_and_detects_destination_changes() {
        let mut nonce = [0; 12];
        getrandom::fill(&mut nonce).unwrap();
        let unique: String = nonce.iter().map(|byte| format!("{byte:02x}")).collect();
        let raw = std::env::temp_dir().join(format!("khronos-identity-review-{unique}"));
        fs::create_dir(&raw).unwrap();
        let root = raw.canonicalize().unwrap();
        struct Cleanup(PathBuf);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                let _ = fs::remove_dir_all(&self.0);
            }
        }
        let _cleanup = Cleanup(root.clone());
        let git = |args: &[&str]| {
            ensure_success(
                "prepare owned identity review fixture",
                &run_git(&root, args).unwrap(),
            )
            .unwrap()
        };
        git(&["init", "-b", "main"]);
        git(&["config", "user.name", "Owned author"]);
        git(&["config", "user.email", "owned@example.test"]);
        let config = root.join(".git/config");
        let before = fs::read(&config).unwrap();
        let cancellation = CancellationToken::default();
        let review = prepare_identity_scope_review(
            &root,
            IdentityWriteScope::Repository,
            "Updated author",
            "updated@example.test",
            &cancellation,
        )
        .unwrap();
        assert_eq!(Path::new(&review.config_path), config);
        assert!(!review.creates_config);
        let name = review.before.name.as_ref().unwrap();
        assert_eq!(name.value, "Owned author");
        assert_eq!(name.scope, IdentityValueScope::Local);
        assert!(name.origin.starts_with("file:"));
        assert_eq!(fs::read(&config).unwrap(), before);
        git(&["config", "user.email", "changed@example.test"]);
        let changed = prepare_identity_scope_review(
            &root,
            IdentityWriteScope::Repository,
            "Updated author",
            "updated@example.test",
            &cancellation,
        )
        .unwrap();
        assert_ne!(review.state, changed.state);
        assert!(apply_identity_scope_review(&root, &review, &cancellation).is_err());
        assert_eq!(
            inspect_identity_scope(&root, &cancellation)
                .unwrap()
                .email
                .unwrap()
                .value,
            "changed@example.test"
        );
        git(&["config", "credential.helper", "owned-never-called"]);
        git(&["config", "user.signingkey", "held-signing-setting"]);
        let fresh = prepare_identity_scope_review(
            &root,
            IdentityWriteScope::Repository,
            "Updated author",
            "updated@example.test",
            &cancellation,
        )
        .unwrap();
        apply_identity_scope_review(&root, &fresh, &cancellation).unwrap();
        let updated = inspect_identity_scope(&root, &cancellation).unwrap();
        assert_eq!(updated.name.unwrap().value, "Updated author");
        assert_eq!(updated.email.unwrap().value, "updated@example.test");
        for (key, expected) in [
            ("credential.helper", "owned-never-called"),
            ("user.signingkey", "held-signing-setting"),
        ] {
            assert_eq!(
                String::from_utf8_lossy(
                    &run_git(&root, &["config", "--local", "--get", key])
                        .unwrap()
                        .stdout
                )
                .trim(),
                expected
            );
        }
        assert!(!config.with_extension("lock").exists());
    }

    #[test]
    fn identity_scope_origin_parser_is_nul_framed_and_distinguishes_environment() {
        let field =
            config_value(b"worktree\0file:relative name/config.worktree\0An Author\0").unwrap();
        assert_eq!(field.scope, IdentityValueScope::Worktree);
        assert_eq!(field.origin, "file:relative name/config.worktree");
        assert_eq!(field.value, "An Author");
        assert_eq!(
            config_value(b"command\0command line:\0Env User\0")
                .unwrap()
                .scope,
            IdentityValueScope::Command
        );
        assert!(config_value(b"local\0file:config\0x\nunterminated\0").is_err());
        assert!(config_value(b"local\0file:config\0x").is_err());
        assert!(config_value(b"local\0file:config\0x\0extra\0").is_err());
        assert_eq!(
            identity_pair("Élodie Fixture <identity@example.test> 1760000000 +0230\n".as_bytes())
                .unwrap(),
            IdentityPair {
                name: "Élodie Fixture".into(),
                email: "identity@example.test".into()
            }
        );
        assert!(identity_pair(b"missing clock <x@y>\n").is_none());
    }

    #[test]
    fn identity_scope_global_destination_uses_existing_xdg_only_when_home_is_absent() {
        let mut nonce = [0; 12];
        getrandom::fill(&mut nonce).unwrap();
        let unique: String = nonce.iter().map(|byte| format!("{byte:02x}")).collect();
        let root = std::env::temp_dir().join(format!("khronos-identity-scope-{unique}"));
        fs::create_dir(&root).unwrap();
        struct Cleanup(PathBuf);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                let _ = fs::remove_dir_all(&self.0);
            }
        }
        let _cleanup = Cleanup(root.clone());
        let home = root.join(".gitconfig");
        let xdg = root.join("xdg/git/config");
        let paths =
            documented_global_candidates(None, Some(root.clone()), Some(root.join("xdg").into()))
                .unwrap();
        assert_eq!(paths, [xdg.clone(), home.clone()]);
        assert_eq!(global_destination(&paths).unwrap(), home);
        fs::create_dir_all(xdg.parent().unwrap()).unwrap();
        fs::write(&xdg, b"[user]\nname = fixture\n").unwrap();
        assert_eq!(global_destination(&paths).unwrap(), xdg);
        let reverse = paths.iter().rev().cloned().collect::<Vec<_>>();
        assert_eq!(global_destination(&reverse).unwrap(), xdg);
        fs::write(&home, b"[user]\nname = home fixture\n").unwrap();
        assert_eq!(global_destination(&paths).unwrap(), home);
        let explicit = root.join("explicit");
        assert_eq!(
            global_destination(
                &documented_global_candidates(Some(explicit.clone().into()), None, None).unwrap()
            )
            .unwrap(),
            explicit
        );
        assert!(documented_global_candidates(Some("relative/config".into()), None, None).is_err());
    }
}
