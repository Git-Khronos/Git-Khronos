//! A user-initiated move, distinct from staging an already-detected rename.
//! The index blob (not the working file) is transferred to the destination.
use super::*;

#[derive(Clone, Debug, Serialize, Deserialize, specta::Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileMoveReview {
    pub source: String,
    pub destination: String,
    pub head: Option<String>,
    pub branch: Option<String>,
    pub mode: String,
    pub staged_oid: String,
    pub file_identity: String,
}
fn refused(detail: impl std::fmt::Display) -> AppError {
    AppError::new(
        "fileMoveRefused",
        detail.to_string(),
        Some("Refresh Repository files and review the move again."),
    )
}
fn check_paths(source: &str, destination: &str) -> Result<(), AppError> {
    for s in [source, destination] {
        repository_files::validate_file_name(s)?;
        if s.split('/').any(|p| p.eq_ignore_ascii_case(".git"))
            || s.eq_ignore_ascii_case(".gitmodules")
        {
            return Err(refused(
                "Git metadata and submodule configuration cannot be moved here.",
            ));
        }
        // A held subdirectory can be relocated into Git metadata by another
        // process. Only the checkout root itself is a stable rename parent.
        if s.contains('/') {
            return Err(refused(
                "Only files directly in the checkout root can be renamed here. For nested paths, move the file in your editor and review it in staging.",
            ));
        }
        #[cfg(windows)]
        if s.contains('\\') {
            return Err(refused("Use / between folders."));
        }
    }
    if source == destination {
        return Err(refused("Choose a different destination."));
    }
    Ok(())
}
#[cfg(target_os = "linux")]
fn index_entry(path: &Path, source: &str, dest: &str) -> Result<(String, String), AppError> {
    index_rename::require_full_checkout(path)?;
    // -v rejects assume-unchanged and skip-worktree. A literal directory
    // pathspec can select descendants: require exactly the one named entry.
    let (out, cut) = run_git_with_stdout_limit(
        path,
        &[
            "--literal-pathspecs",
            "ls-files",
            "-z",
            "-v",
            "--stage",
            "--",
            source,
            dest,
        ],
        64 * 1024,
    )?;
    ensure_success("review move index entries", &out)?;
    let fields = out.stdout.strip_suffix(b"\0").and_then(|r| {
        r.iter()
            .position(|&b| b == b'\t')
            .map(|i| (&r[..i], &r[i + 1..]))
    });
    let Some((header, name)) = fields else {
        return Err(refused(
            "Select a tracked regular file and an untracked destination.",
        ));
    };
    if cut || name != source.as_bytes() {
        return Err(refused(
            "The source or destination has a conflicting index entry.",
        ));
    }
    let parts: Vec<_> = std::str::from_utf8(header)
        .map_err(refused)?
        .split(' ')
        .collect();
    if let ["H", mode @ ("100644" | "100755"), oid, "0"] = parts.as_slice() {
        validate_commit_oid(oid)?;
        Ok((mode.to_string(), oid.to_string()))
    } else {
        Err(refused(
            "Only ordinary tracked files without conflicts or hidden index flags can be moved.",
        ))
    }
}

pub const AVAILABLE: bool = cfg!(all(target_os = "linux", target_arch = "x86_64"));

#[cfg(target_os = "linux")]
struct Location {
    boundary: discard::DiscardBoundary,
    from: fs::File,
    to: fs::File,
    source_file: fs::File,
    identity: String,
}
#[cfg(target_os = "linux")]
impl Location {
    fn open(path: &Path, source: &str, dest: &str) -> Result<Self, AppError> {
        use rustix::fs::{AtFlags, Mode, OFlags, StatxFlags, openat, statat, statx};
        use std::os::unix::fs::MetadataExt;
        let boundary = discard::DiscardBoundary::open(path)?;
        let (root, _) = boundary.move_directories();
        let (from, src) = discard::discard_parent(root, source)?;
        let (to, dst) = discard::discard_parent(root, dest)?;
        let mount = |d: &fs::File| {
            statx(d, "", AtFlags::EMPTY_PATH, StatxFlags::MNT_ID)
                .ok()
                .filter(|s| s.stx_mask & StatxFlags::MNT_ID.bits() != 0)
                .map(|s| s.stx_mnt_id)
        };
        let id = mount(root).ok_or_else(|| refused("Cannot verify the worktree mount."))?;
        if mount(&from) != Some(id) || mount(&to) != Some(id) {
            return Err(refused("Move must remain on the same worktree mount."));
        }
        if !matches!(
            statat(&to, dst, AtFlags::SYMLINK_NOFOLLOW),
            Err(rustix::io::Errno::NOENT)
        ) {
            return Err(refused(
                "The destination already exists or could not be checked.",
            ));
        }
        let source_file = fs::File::from(
            openat(
                &from,
                src,
                OFlags::PATH | OFlags::NOFOLLOW | OFlags::CLOEXEC,
                Mode::empty(),
            )
            .map_err(refused)?,
        );
        let m = source_file.metadata().map_err(refused)?;
        if !m.is_file() || mount(&source_file) != Some(id) {
            return Err(refused(
                "Only regular files on the worktree mount can be moved.",
            ));
        }
        let from_m = from.metadata().map_err(refused)?;
        let to_m = to.metadata().map_err(refused)?;
        let identity = format!(
            "{}:{}:{}:{}:{}:{}:{}:{}",
            m.dev(),
            m.ino(),
            m.size(),
            m.ctime(),
            m.ctime_nsec(),
            root.metadata().map_err(refused)?.ino(),
            from_m.ino(),
            to_m.ino()
        );
        Ok(Self {
            boundary,
            from,
            to,
            source_file,
            identity,
        })
    }
    fn root(&self) -> PathBuf {
        discard::descriptor_path(self.boundary.move_directories().0)
    }
    fn index(&self) -> PathBuf {
        discard::descriptor_path(self.boundary.move_directories().1).join("index")
    }
    fn perform(&self, source: &str, dest: &str) -> Result<(), AppError> {
        use rustix::fs::{AtFlags, statat};
        use std::os::unix::fs::MetadataExt;
        let src = source.rsplit('/').next().unwrap_or(source);
        let dst = dest.rsplit('/').next().unwrap_or(dest);
        let m = self.source_file.metadata().map_err(refused)?;
        let same = |p: &fs::File, n: &str| {
            statat(p, n, AtFlags::SYMLINK_NOFOLLOW)
                .is_ok_and(|s| s.st_dev == m.dev() && s.st_ino == m.ino())
        };
        if !same(&self.from, src) {
            return Err(refused("The selected source file changed."));
        }
        self.boundary
            .move_without_replacing((&self.from, src), (&self.to, dst))
            .map_err(|e| refused(format!("No file was replaced. Move refused: {e}")))?;
        if !same(&self.to, dst) {
            return Err(uncertain("The moved file identity could not be confirmed."));
        }
        Ok(())
    }
}
#[cfg(target_os = "linux")]
fn uncertain(detail: impl std::fmt::Display) -> AppError {
    AppError::new(
        "fileMoveUnconfirmed",
        detail.to_string(),
        Some(
            "The working file may already have moved. Refresh and inspect both paths and the index before retrying.",
        ),
    )
}
#[cfg(target_os = "linux")]
fn plan(
    loc: &Location,
    source: &str,
    dest: &str,
    head: Option<&str>,
    branch: Option<&str>,
) -> Result<FileMoveReview, AppError> {
    let root = loc.root();
    if !checkout_matches(&root, head, branch)? {
        return Err(refused("The checked-out branch or commit changed."));
    }
    let (mode, staged_oid) = index_entry(&root, source, dest)?;
    // Refuse intent-to-add and special index flags: replacing the entry with
    // a plain entry must never silently discard those semantics.
    let flags = run_git(
        &root,
        &["--literal-pathspecs", "ls-files", "--debug", "--", source],
    )?;
    ensure_success("read index flags", &flags)?;
    if !flags.stdout.ends_with(b"\tflags: 0\n") {
        return Err(refused(
            "The source index entry has flags that cannot safely be moved.",
        ));
    }
    let ignored = run_git(
        &root,
        &[
            "check-ignore",
            "--no-index",
            "-q",
            "--",
            &format!("./{dest}"),
        ],
    )?;
    if ignored.status.success() {
        return Err(refused("Choose a destination outside ignored paths."));
    }
    if ignored.status.code() != Some(1) {
        ensure_success("check destination ignore rules", &ignored)?;
    }
    for (offset, _) in dest.match_indices('/') {
        let exact = format!(":{}", &dest[..offset]);
        let out = run_git(
            &root,
            &[
                "rev-parse",
                "--verify",
                "--quiet",
                "--end-of-options",
                &exact,
            ],
        )?;
        if out.status.success() {
            return Err(refused(
                "A destination parent is already tracked as a file or submodule.",
            ));
        }
        if out.status.code() != Some(1) {
            ensure_success("check destination ancestors", &out)?;
        }
    }
    Ok(FileMoveReview {
        source: source.into(),
        destination: dest.into(),
        head: head.map(str::to_owned),
        branch: branch.map(str::to_owned),
        mode,
        staged_oid,
        file_identity: loc.identity.clone(),
    })
}

pub fn review(
    path: &Path,
    source: &str,
    dest: &str,
    head: Option<&str>,
    branch: Option<&str>,
) -> Result<FileMoveReview, AppError> {
    check_paths(source, dest)?;
    if !AVAILABLE {
        return Err(refused("Guarded moves are not available on this platform."));
    }
    #[cfg(target_os = "linux")]
    {
        without_lazy_fetch(|| {
            plan(
                &Location::open(path, source, dest)?,
                source,
                dest,
                head,
                branch,
            )
        })
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (path, head, branch);
        Err(refused("Guarded moves are unavailable."))
    }
}

pub fn execute(path: &Path, review: &FileMoveReview) -> Result<(), AppError> {
    check_paths(&review.source, &review.destination)?;
    if !AVAILABLE {
        return Err(refused("Guarded moves are not available on this platform."));
    }
    #[cfg(target_os = "linux")]
    {
        without_lazy_fetch(|| execute_inner(path, review))
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = path;
        Err(refused("Guarded moves are unavailable."))
    }
}

#[cfg(target_os = "linux")]
fn execute_inner(path: &Path, r: &FileMoveReview) -> Result<(), AppError> {
    use std::io::Write;
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
    let loc = Location::open(path, &r.source, &r.destination)?;
    let index = loc.index();
    let mut lock = gix::lock::File::acquire_to_update_resource(
        &index,
        gix::lock::acquire::Fail::Immediately,
        None,
        Default::default(),
    )
    .map_err(|_| {
        refused("Cannot acquire the Git index lock. Wait for other Git operations and retry.")
    })?;
    let fresh = plan(
        &loc,
        &r.source,
        &r.destination,
        r.head.as_deref(),
        r.branch.as_deref(),
    )?;
    if fresh != *r {
        return Err(refused(
            "The file, destination directory or staged version changed since review.",
        ));
    }
    // Git edits a private copy while its conventional real index lock is held.
    // It preserves unrelated entries/extensions and never stages worktree bytes.
    let mut nonce = [0u8; 16];
    getrandom::fill(&mut nonce).map_err(refused)?;
    let scratch = index.with_file_name(format!(
        "git-khronos-move-{:032x}",
        u128::from_le_bytes(nonce)
    ));
    struct Scratch(PathBuf);
    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_file(&self.0);
        }
    }
    let mut original = fs::OpenOptions::new()
        .read(true)
        .custom_flags(
            rustix::fs::OFlags::NOFOLLOW.bits() as i32 | rustix::fs::OFlags::NONBLOCK.bits() as i32,
        )
        .open(&index)
        .map_err(refused)?;
    let meta = original.metadata().map_err(refused)?;
    if !meta.is_file() || meta.len() > 128 * 1024 * 1024 {
        return Err(refused(
            "The index is not a supported regular file (maximum 128 MiB).",
        ));
    }
    let mut out = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&scratch)
        .map_err(refused)?;
    let cleanup = Scratch(scratch);
    std::io::copy(&mut original, &mut out).map_err(refused)?;
    drop(out);
    let records = format!(
        "0 {}\t{}\0{} {}\t{}\0",
        "0".repeat(r.staged_oid.len()),
        r.source,
        r.mode,
        r.staged_oid,
        r.destination
    );
    let updated = run_git_with_input_environment(
        &loc.root(),
        &[
            "-c",
            "core.splitIndex=false",
            "-c",
            "core.fsmonitor=false",
            "update-index",
            "-z",
            "--index-info",
        ],
        records.as_bytes(),
        &[("GIT_INDEX_FILE", cleanup.0.as_os_str())],
    )?;
    ensure_success("prepare staged file move", &updated)?;
    let mut prepared = fs::File::open(&cleanup.0).map_err(refused)?;
    lock.with_mut(|f| {
        f.set_permissions(fs::Permissions::from_mode(
            meta.permissions().mode() & 0o777,
        ))?;
        std::io::copy(&mut prepared, f)?;
        f.flush()?;
        f.sync_all()
    })
    .map_err(refused)?;
    let final_loc = Location::open(path, &r.source, &r.destination)?;
    if final_loc.identity != loc.identity
        || !checkout_matches(&loc.root(), r.head.as_deref(), r.branch.as_deref())?
    {
        return Err(refused("The checkout or file changed during preparation."));
    }
    loc.perform(&r.source, &r.destination)?;
    // A held directory can be renamed while the Git index is being prepared.
    // Re-open both paths from the checkout before publishing the new index.
    use rustix::fs::{AtFlags, statat};
    use std::os::unix::fs::MetadataExt;
    let verify_path = || -> Result<bool, AppError> {
        let now = discard::DiscardBoundary::open(path)?;
        let (root, admin) = now.move_directories();
        let same_dir = |a: &fs::File, b: &fs::File| -> Result<bool, AppError> {
            let a = a.metadata().map_err(refused)?;
            let b = b.metadata().map_err(refused)?;
            Ok((a.dev(), a.ino()) == (b.dev(), b.ino()))
        };
        let (old_root, old_admin) = loc.boundary.move_directories();
        if !same_dir(root, old_root)? || !same_dir(admin, old_admin)? {
            return Ok(false);
        }
        let (p, s) = discard::discard_parent(root, &r.source)?;
        let (d, n) = discard::discard_parent(root, &r.destination)?;
        let file = loc.source_file.metadata().map_err(refused)?;
        Ok(same_dir(&p, &loc.from)?
            && same_dir(&d, &loc.to)?
            && matches!(
                statat(&p, s, AtFlags::SYMLINK_NOFOLLOW),
                Err(rustix::io::Errno::NOENT)
            )
            && statat(&d, n, AtFlags::SYMLINK_NOFOLLOW)
                .is_ok_and(|m| (m.st_dev, m.st_ino) == (file.dev(), file.ino())))
    };
    if !verify_path().unwrap_or(false)
        || !checkout_matches(&loc.root(), r.head.as_deref(), r.branch.as_deref()).unwrap_or(false)
    {
        return Err(uncertain(
            "The checkout changed after moving the file. The staged rename was not published.",
        ));
    }
    lock.commit().map_err(|e| {
        uncertain(format!(
            "File moved but could not confirm index publication: {e}"
        ))
    })?;
    Ok(())
}
