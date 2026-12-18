use super::*;

const FILE_LIMIT: usize = 1024 * 1024;
const BATCH_LIMIT: usize = 16 * FILE_LIMIT;

/// One native diff captured by a review. Indices refer to that exact patch.
#[derive(Clone)]
pub struct MixedStashHunkSide {
    pub patch: String,
    pub hunks: Vec<usize>,
}

/// Both reviewed sides of one repository-relative path, or only one side.
#[derive(Clone)]
pub struct MixedStashHunkSelection {
    pub file: String,
    pub staged: Option<MixedStashHunkSide>,
    pub unstaged: Option<MixedStashHunkSide>,
}

/// The four distinct file images for a standard two-parent stash and cleanup.
#[derive(Eq, PartialEq)]
pub struct MixedStashHunkFile {
    pub path: String,
    pub mode: u32,
    pub stash_index: Vec<u8>,
    pub stash_worktree: Vec<u8>,
    pub cleanup_index: Vec<u8>,
    pub cleanup_worktree: Vec<u8>,
    original_index_entry: Vec<u8>,
    original_worktree: GuardedFile,
}

/// A read-only native plan, not permission to write a changed checkout.
pub struct MixedStashHunkPlan {
    boundary: DiscardBoundary,
    head: String,
    branch: Option<String>,
    selections: Vec<MixedStashHunkSelection>,
    files: Vec<MixedStashHunkFile>,
}

impl MixedStashHunkPlan {
    pub fn files(&self) -> &[MixedStashHunkFile] {
        &self.files
    }

    /// Re-evaluate the exact native selection and both checkout directories.
    pub fn verify_current(&self, path: &Path) -> Result<(), AppError> {
        let root = self.boundary.root_path();
        for file in &self.files {
            if index_entry(&root, &file.path)? != file.original_index_entry
                || read_guarded_file(&self.boundary.root, &file.path)? != file.original_worktree
            {
                return Err(stale());
            }
        }
        let current =
            prepare_mixed_stash_hunks(path, &self.selections, &self.head, self.branch.as_deref())?;
        if self.files != current.files
            || self.boundary.external != current.boundary.external
            || !layout::same_directory(&self.boundary.root, &current.boundary.root)?
            || !layout::same_directory(
                &self.boundary.git_directory,
                &current.boundary.git_directory,
            )?
        {
            return Err(stale());
        }
        Ok(())
    }
}

fn unsupported() -> AppError {
    AppError::new(
        "unsupportedMixedStashHunks",
        "Choose a bounded review of ordinary tracked text hunks with unchanged file modes.",
        Some("Review whole files instead for other change types."),
    )
}

fn stale() -> AppError {
    AppError::new(
        "staleMixedStashHunks",
        "The checkout, index, or selected working bytes no longer match the review.",
        Some("Open a new diff and review the selection again."),
    )
}

fn inspect(root: &Path, args: &[&str]) -> Result<Vec<u8>, AppError> {
    let output = inspect_git(root, args)?;
    ensure_success("inspect the mixed hunk stash review", &output)?;
    Ok(output.stdout)
}

fn entry_header<'a>(output: &'a [u8], file: &str) -> Result<&'a str, AppError> {
    let record = output.strip_suffix(b"\0").ok_or_else(unsupported)?;
    let split = record
        .iter()
        .position(|byte| *byte == b'\t')
        .ok_or_else(unsupported)?;
    if &record[split + 1..] != file.as_bytes() {
        return Err(unsupported());
    }
    std::str::from_utf8(&record[..split]).map_err(|_| unsupported())
}

fn blob(root: &Path, oid: &str) -> Result<Vec<u8>, AppError> {
    validate_commit_oid(oid)?;
    let size = inspect(root, &["--no-replace-objects", "cat-file", "-s", oid])?;
    if std::str::from_utf8(&size)
        .ok()
        .and_then(|value| value.trim().parse::<usize>().ok())
        .is_none_or(|size| size > FILE_LIMIT)
    {
        return Err(unsupported());
    }
    let bytes = inspect(root, &["--no-replace-objects", "cat-file", "blob", oid])?;
    if bytes.len() > FILE_LIMIT || bytes.contains(&0) || std::str::from_utf8(&bytes).is_err() {
        return Err(unsupported());
    }
    Ok(bytes)
}

fn patch(root: &Path, file: &str, staged: bool) -> Result<String, AppError> {
    let mut args = vec![
        "-c",
        "diff.noprefix=false",
        "-c",
        "diff.mnemonicPrefix=false",
        "--literal-pathspecs",
        "diff",
    ];
    if staged {
        args.push("--cached");
    }
    args.extend([
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        "--unified=3",
        "--",
        file,
    ]);
    let bytes = inspect(root, &args)?;
    if bytes.len() > MAX_FILE_DIFF_BYTES {
        return Err(unsupported());
    }
    String::from_utf8(bytes).map_err(|_| unsupported())
}

fn index_entry(root: &Path, file: &str) -> Result<Vec<u8>, AppError> {
    let flags = inspect(
        root,
        &["--literal-pathspecs", "ls-files", "-v", "-z", "--", file],
    )?;
    if flags
        .strip_prefix(b"H ")
        .and_then(|tail| tail.strip_suffix(b"\0"))
        != Some(file.as_bytes())
    {
        return Err(unsupported());
    }
    inspect(
        root,
        &[
            "--literal-pathspecs",
            "ls-files",
            "--stage",
            "-z",
            "--",
            file,
        ],
    )
}

fn require_no_filter(root: &Path, file: &str) -> Result<(), AppError> {
    let expected = [file.as_bytes(), b"filter", b"unspecified", b""];
    for cached in [false, true] {
        let mut args = vec!["check-attr", "-z"];
        if cached {
            args.push("--cached");
        }
        args.extend(["filter", "--", file]);
        let output = inspect(root, &args)?;
        if !output.split(|&byte| byte == 0).eq(expected) {
            return Err(unsupported());
        }
    }
    Ok(())
}

/// Plan native reviewed staged and working hunks, without changing objects, refs,
/// index, or worktree. Staged-only and disjoint same-file edits use the same path.
pub fn prepare_mixed_stash_hunks(
    path: &Path,
    selections: &[MixedStashHunkSelection],
    head: &str,
    branch: Option<&str>,
) -> Result<MixedStashHunkPlan, AppError> {
    without_lazy_fetch(|| prepare(path, selections, head, branch))
}

fn prepare(
    path: &Path,
    selections: &[MixedStashHunkSelection],
    head: &str,
    branch: Option<&str>,
) -> Result<MixedStashHunkPlan, AppError> {
    validate_commit_oid(head)?;
    if selections.is_empty() || selections.len() > 32 {
        return Err(unsupported());
    }
    let boundary = DiscardBoundary::open(path)?;
    let root = boundary.root_path();
    let expected_checkout = (
        branch.map_or_else(Vec::new, |branch| {
            format!("refs/heads/{branch}\n").into_bytes()
        }),
        format!("{head}\n").into_bytes(),
    );
    if discard_checkout(&root)? != expected_checkout {
        return Err(stale());
    }
    let mut hunk_count = 0usize;
    let mut bytes = 0usize;
    let mut unique = HashSet::new();
    let mut files = Vec::with_capacity(selections.len());
    for selection in selections {
        let path = selection.file.as_str();
        if !unique.insert(path)
            || !safe_file(&root, path)
            || (selection.staged.is_none() && selection.unstaged.is_none())
        {
            return Err(unsupported());
        }
        for side in [&selection.staged, &selection.unstaged]
            .into_iter()
            .flatten()
        {
            hunk_count = hunk_count.saturating_add(side.hunks.len());
            bytes = bytes.saturating_add(side.patch.len());
            if side.hunks.is_empty() || hunk_count > 128 || bytes > BATCH_LIMIT {
                return Err(unsupported());
            }
        }
        let entry = index_entry(&root, path)?;
        let in_index = entry_header(&entry, path)?
            .split_whitespace()
            .collect::<Vec<_>>();
        let tree = inspect(
            &root,
            &[
                "--no-replace-objects",
                "--literal-pathspecs",
                "ls-tree",
                "-z",
                head,
                "--",
                path,
            ],
        )?;
        let in_head = entry_header(&tree, path)?
            .split_whitespace()
            .collect::<Vec<_>>();
        let ([index_mode, index_oid, "0"], [head_mode, "blob", head_oid]) =
            (in_index.as_slice(), in_head.as_slice())
        else {
            return Err(unsupported());
        };
        if head_mode != index_mode || !matches!(*index_mode, "100644" | "100755") {
            return Err(unsupported());
        }
        let original_worktree = read_guarded_file(&boundary.root, path)?;
        let GuardedFile::Regular { data, mode } = &original_worktree else {
            return Err(unsupported());
        };
        if (*mode & 0o100 != 0) != (*index_mode == "100755") {
            return Err(unsupported());
        }
        let working = BASE64.decode(data).map_err(|_| unsupported())?;
        if working.len() > FILE_LIMIT
            || working.contains(&0)
            || std::str::from_utf8(&working).is_err()
        {
            return Err(unsupported());
        }
        let original = blob(&root, head_oid)?;
        let indexed = blob(&root, index_oid)?;
        require_no_filter(&root, path)?;
        let staged = patch(&root, path, true)?;
        let unstaged = patch(&root, path, false)?;
        bytes = bytes.saturating_add(
            staged.len() + unstaged.len() + original.len() + indexed.len() + working.len(),
        );
        if bytes > BATCH_LIMIT {
            return Err(unsupported());
        }
        let picks = |side: &Option<MixedStashHunkSide>, actual: &str| {
            let Some(side) = side else {
                return Ok(Vec::new());
            };
            if side.patch != actual {
                return Err(stale());
            }
            let mut hunks = side.hunks.clone();
            hunks.sort_unstable();
            Ok(hunks)
        };
        let staged_picks = picks(&selection.staged, &staged)?;
        let unstaged_picks = picks(&selection.unstaged, &unstaged)?;
        let projected = mixed_hunk_projection::project(
            &original,
            &indexed,
            &working,
            &staged,
            &staged_picks,
            &unstaged,
            &unstaged_picks,
        )
        .map_err(|error| match error {
            mixed_hunk_projection::ProjectionError::InvalidDiff => unsupported(),
            mixed_hunk_projection::ProjectionError::StaleBytes => stale(),
            mixed_hunk_projection::ProjectionError::Overlap => AppError::new(
                "overlappingMixedStashHunks",
                "The selected staged and working edits cannot be separated safely.",
                Some("Choose independent hunks or review the whole file."),
            ),
        })?;
        files.push(MixedStashHunkFile {
            path: path.to_owned(),
            mode: *mode,
            stash_index: projected.stash_index,
            stash_worktree: projected.stash_worktree,
            cleanup_index: projected.cleanup_index,
            cleanup_worktree: projected.cleanup_worktree,
            original_index_entry: entry,
            original_worktree,
        });
    }
    for file in &files {
        require_no_filter(&root, &file.path)?;
        if index_entry(&root, &file.path)? != file.original_index_entry
            || read_guarded_file(&boundary.root, &file.path)? != file.original_worktree
        {
            return Err(stale());
        }
    }
    if discard_checkout(&root)? != expected_checkout {
        return Err(stale());
    }
    let current_boundary = DiscardBoundary::open(path)?;
    if boundary.external != current_boundary.external
        || !layout::same_directory(&boundary.root, &current_boundary.root)?
        || !layout::same_directory(&boundary.git_directory, &current_boundary.git_directory)?
    {
        return Err(stale());
    }
    Ok(MixedStashHunkPlan {
        boundary,
        head: head.to_owned(),
        branch: branch.map(str::to_owned),
        selections: selections.to_vec(),
        files,
    })
}

const INDEX_LIMIT: u64 = 128 * 1024 * 1024;

fn read_index(path: &Path) -> Result<(Vec<u8>, u32), AppError> {
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
    let file = OpenOptions::new()
        .read(true)
        .custom_flags((rustix::fs::OFlags::NOFOLLOW | rustix::fs::OFlags::NONBLOCK).bits() as i32)
        .open(path)
        .map_err(io_error)?;
    let metadata = file.metadata().map_err(io_error)?;
    if !metadata.is_file() || metadata.len() > INDEX_LIMIT {
        return Err(unsupported());
    }
    let mut bytes = Vec::new();
    file.take(INDEX_LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(io_error)?;
    if bytes.len() as u64 != metadata.len() {
        return Err(stale());
    }
    Ok((bytes, metadata.permissions().mode() & 0o777))
}

struct ScratchGit<'a> {
    root: &'a Path,
    git_dir: &'a Path,
    index: &'a Path,
}

impl ScratchGit<'_> {
    fn run(&self, args: &[&str], input: &[u8]) -> Result<Vec<u8>, AppError> {
        let mut command = vec![
            "--no-replace-objects",
            "-c",
            "core.splitIndex=false",
            "-c",
            "core.fsmonitor=false",
            "-c",
            "core.sparseCheckout=false",
            "-c",
            "index.sparse=false",
        ];
        command.extend_from_slice(args);
        let result = run_git_with_input_environment(
            self.root,
            &command,
            input,
            &[
                ("GIT_DIR", self.git_dir.as_os_str()),
                ("GIT_WORK_TREE", self.root.as_os_str()),
                ("GIT_INDEX_FILE", self.index.as_os_str()),
            ],
        )?;
        ensure_success("prepare or publish the reviewed mixed stash", &result)?;
        Ok(result.stdout)
    }

    fn oid(&self, args: &[&str], input: &[u8]) -> Result<String, AppError> {
        let output = self.run(args, input)?;
        let oid = std::str::from_utf8(&output)
            .map_err(|_| unsupported())?
            .strip_suffix('\n')
            .ok_or_else(unsupported)?;
        validate_commit_oid(oid)?;
        Ok(oid.to_owned())
    }

    fn write_entries<'a>(
        &self,
        files: impl IntoIterator<Item = &'a MixedStashHunkFile>,
        image: impl Fn(&MixedStashHunkFile) -> Result<Vec<u8>, AppError>,
    ) -> Result<(), AppError> {
        let mut entries = Vec::new();
        for file in files {
            let oid = self.oid(
                &["hash-object", "-w", "--stdin", "--no-filters"],
                &image(file)?,
            )?;
            let git_mode = if file.mode & 0o100 == 0 {
                "100644"
            } else {
                "100755"
            };
            write!(entries, "{git_mode} {oid}\t{}\0", file.path).map_err(io_error)?;
        }
        self.run(&["update-index", "-z", "--index-info"], &entries)?;
        Ok(())
    }

    fn tree(
        &self,
        head: &str,
        files: &[MixedStashHunkFile],
        image: impl Fn(&MixedStashHunkFile) -> Result<Vec<u8>, AppError>,
    ) -> Result<String, AppError> {
        self.run(&["read-tree", head], &[])?;
        self.write_entries(files, image)?;
        self.oid(&["write-tree"], &[])
    }
}

/// Publish a normal two-parent stash and remove its reviewed hunks. An
/// unconfirmed publication or cleanup is never retried or rolled back here.
pub fn stash_prepared_mixed_hunks(path: &Path, plan: &MixedStashHunkPlan) -> Result<(), AppError> {
    without_lazy_fetch(|| execute(path, plan, |_| {}))
}

#[derive(Clone, Copy, Eq, PartialEq)]
pub(super) enum MixedStashStep {
    BeforePublication,
    AfterPublication,
}

pub(super) fn execute(
    path: &Path,
    plan: &MixedStashHunkPlan,
    mut hook: impl FnMut(MixedStashStep),
) -> Result<(), AppError> {
    use std::os::unix::fs::PermissionsExt;

    if !cfg!(target_arch = "x86_64") && plan.files.iter().any(|file| !guarded_leaf(&file.path)) {
        return Err(unsupported());
    }
    plan.verify_current(path)?;
    let root = plan.boundary.root_path();
    let git_dir = descriptor_path(&plan.boundary.git_directory);
    let live_index = git_dir.join("index");
    let mut lock = gix::lock::File::acquire_to_update_resource(
        &live_index,
        gix::lock::acquire::Fail::Immediately,
        None,
        Default::default(),
    )
    .map_err(|_| {
        AppError::new(
            "mixedStashIndexLocked",
            "The Git index is locked.",
            Some("Wait for the other Git operation, then review the hunks again."),
        )
    })?;
    let original_index = read_index(&live_index)?;
    plan.verify_current(path)?;

    let scratch = isolated_git::IsolatedGit::new("mixed-stash").map_err(io_error)?;
    let tree_index = scratch.path().join("tree-index");
    let git = ScratchGit {
        root: &root,
        git_dir: &git_dir,
        index: &tree_index,
    };
    let files = plan.files();
    let stash_index = git.tree(&plan.head, files, |file| Ok(file.stash_index.clone()))?;
    let stash_worktree = git.tree(&plan.head, files, |file| Ok(file.stash_worktree.clone()))?;
    let work_before = git.tree(&plan.head, files, |file| {
        let GuardedFile::Regular { data, .. } = &file.original_worktree else {
            return Err(unsupported());
        };
        BASE64.decode(data).map_err(|_| unsupported())
    })?;
    let work_after = git.tree(&plan.head, files, |file| Ok(file.cleanup_worktree.clone()))?;
    if work_before == work_after {
        return Err(unsupported());
    }
    let patch = git.run(
        &[
            "diff",
            "--binary",
            "--no-renames",
            "--no-ext-diff",
            "--no-textconv",
            "--no-color",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            &work_after,
            &work_before,
            "--",
        ],
        &[],
    )?;
    let changes = files
        .iter()
        .filter_map(|file| {
            let before = file.original_worktree.clone();
            let after = GuardedFile::Regular {
                data: BASE64.encode(&file.cleanup_worktree),
                mode: file.mode,
            };
            (before != after).then(|| GuardedChange {
                path: file.path.clone(),
                before,
                after,
            })
        })
        .collect::<Vec<_>>();

    let index_commit = git.oid(
        &[
            "commit-tree",
            &stash_index,
            "--no-gpg-sign",
            "-p",
            &plan.head,
            "-m",
            "Reviewed staged hunks",
        ],
        &[],
    )?;
    let message = "Stash reviewed staged and working hunks";
    let stash = git.oid(
        &[
            "commit-tree",
            &stash_worktree,
            "--no-gpg-sign",
            "-p",
            &plan.head,
            "-p",
            &index_commit,
            "-m",
            message,
        ],
        &[],
    )?;

    // Start from the complete live index under the conventional lock. Git
    // edits only the selected entries in a private copy. Avoid rewriting the
    // real index at all for an unstaged-only cleanup.
    let mut cleanup = Vec::new();
    for file in files {
        let current_oid = file
            .original_index_entry
            .split(|&byte| byte == b' ')
            .nth(1)
            .ok_or_else(unsupported)?;
        let oid = git.oid(
            &["hash-object", "--stdin", "--no-filters"],
            &file.cleanup_index,
        )?;
        if current_oid != oid.as_bytes() {
            cleanup.push(file);
        }
    }
    let index_changed = !cleanup.is_empty();
    if index_changed {
        let cleanup_index = scratch.path().join("cleanup-index");
        fs::write(&cleanup_index, &original_index.0).map_err(io_error)?;
        let editor = ScratchGit {
            root: &root,
            git_dir: &git_dir,
            index: &cleanup_index,
        };
        // Same-file independence means updating any unchanged selected entry
        // is unnecessary, but preserve all unselected index bytes and flags.
        editor.write_entries(cleanup, |file| Ok(file.cleanup_index.clone()))?;
        let (bytes, _) = read_index(&cleanup_index)?;
        lock.with_mut(|destination| {
            destination.set_permissions(fs::Permissions::from_mode(original_index.1))?;
            destination.write_all(&bytes)?;
            destination.flush()?;
            destination.sync_all()
        })
        .map_err(io_error)?;
    }

    hook(MixedStashStep::BeforePublication);
    plan.verify_current(path)?;
    if read_index(&live_index)? != original_index {
        return Err(stale());
    }
    let recovery_bytes = encode_guarded_capture(&changes, &patch)?;
    let fingerprint = capture_bytes_fingerprint(&recovery_bytes)?;
    let (recovery_fd, recovery_dir) = plan.boundary.recovery_directory(true)?;
    let id = next_discard_capture_id()?;
    let capture = save_discard_capture(
        &recovery_dir,
        &id,
        |file| file.write_all(&recovery_bytes).map_err(io_error),
        |_| {},
    )?;
    let mut snapshot = RecoverySnapshot::capture(&capture, None)?;
    verify_capture_fingerprint(&snapshot, Some(&fingerprint))?;
    let changes = guarded_capture(&root, &mut snapshot)?;
    apply_guarded_changes(
        &plan.boundary,
        &recovery_fd,
        &id,
        &changes,
        true,
        true,
        |_| {},
    )?;
    plan.verify_current(path)?;
    if read_index(&live_index)? != original_index {
        return Err(stale());
    }
    require_capture_fingerprint(&capture, &fingerprint)?;
    git.run(&["stash", "store", "-m", message, &stash], &[])
        .map_err(|error| {
            AppError::new(
                "mixedStashPublicationUnconfirmed",
                format!("Git did not confirm the stash: {}", error.message),
                Some("No cleanup was started. Inspect Stashes before retrying."),
            )
        })?;
    hook(MixedStashStep::AfterPublication);

    (|| {
        plan.verify_current(path)?;
        if read_index(&live_index)? != original_index {
            return Err(stale());
        }
        require_capture_fingerprint(&capture, &fingerprint)?;
        apply_guarded_changes(
            &plan.boundary,
            &recovery_fd,
            &id,
            &changes,
            true,
            false,
            |_| {},
        )?;
        let current = DiscardBoundary::open(path)?;
        if !layout::same_directory(&plan.boundary.root, &current.root)?
            || !layout::same_directory(&plan.boundary.git_directory, &current.git_directory)?
            || discard_checkout(&root)?
                != (
                    plan.branch.as_ref().map_or_else(Vec::new, |branch| {
                        format!("refs/heads/{branch}\n").into_bytes()
                    }),
                    format!("{}\n", plan.head).into_bytes(),
                )
            || read_index(&live_index)? != original_index
        {
            return Err(stale());
        }
        for change in &changes {
            if read_guarded_file(&plan.boundary.root, &change.path)? != change.after {
                return Err(stale());
            }
        }
        for file in files {
            require_no_filter(&root, &file.path)?;
        }
        require_capture_fingerprint(&capture, &fingerprint)?;
        if index_changed {
            lock.commit().map_err(|error| {
                unsafe_discard(&format!("Could not confirm index publication: {error}"))
            })?;
        }
        Ok(())
    })()
    .map_err(|error| {
        AppError::new(
            "stashHunkSavedWithWarning",
            format!(
                "The stash was saved, but cleanup could not be confirmed: {}",
                error.message
            ),
            Some(
                "Inspect the index, working files, and discarded-change recovery before retrying.",
            ),
        )
    })
}
