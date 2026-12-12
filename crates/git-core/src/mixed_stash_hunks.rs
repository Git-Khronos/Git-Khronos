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
