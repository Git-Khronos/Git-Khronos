use super::{
    AppError, descriptor_path, inspect_git, inspect_git_with_input, io_error, unsafe_discard,
};
use rustix::fs::{AtFlags, Mode, OFlags, ResolveFlags, StatxFlags, openat, openat2, statx};
use std::ffi::OsStr;
use std::fs::{self, File};
use std::io::Read;
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};

fn invalid_link() -> AppError {
    unsafe_discard("The Git directory link or its worktree registration could not be verified.")
}

pub(super) fn same_directory(left: &File, right: &File) -> Result<bool, AppError> {
    let left = left.metadata().map_err(io_error)?;
    let right = right.metadata().map_err(io_error)?;
    Ok((left.dev(), left.ino()) == (right.dev(), right.ino()))
}

pub(super) fn require_same_mount(root: &File, other: &File) -> Result<(), AppError> {
    let mount = |dir: &File| {
        statx(dir, "", AtFlags::EMPTY_PATH, StatxFlags::MNT_ID)
            .ok()
            .filter(|s| s.stx_mask & StatxFlags::MNT_ID.bits() != 0)
            .map(|s| s.stx_mnt_id)
    };
    if mount(root).zip(mount(other)).is_some_and(|(a, b)| a == b) {
        Ok(())
    } else {
        Err(unsafe_discard(
            "Safe discard requires the worktree and its recovery storage to be on the same filesystem mount.",
        ))
    }
}

fn directory_at(base: &File, path: &Path) -> Result<File, AppError> {
    openat2(
        base,
        path,
        OFlags::RDONLY | OFlags::DIRECTORY | OFlags::CLOEXEC,
        Mode::empty(),
        ResolveFlags::NO_SYMLINKS,
    )
    .map(File::from)
    .map_err(|_| invalid_link())
}

fn link_at(base: &File, name: &str, prefix: &[u8]) -> Result<Option<PathBuf>, AppError> {
    const LIMIT: u64 = 16 * 1024;
    let file = match openat(
        base,
        name,
        OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::CLOEXEC | OFlags::NONBLOCK,
        Mode::empty(),
    ) {
        Ok(fd) => File::from(fd),
        Err(rustix::io::Errno::NOENT) => return Ok(None),
        Err(_) => return Err(invalid_link()),
    };
    let meta = file.metadata().map_err(io_error)?;
    if !meta.is_file() || meta.len() > LIMIT {
        return Err(invalid_link());
    }
    let mut bytes = Vec::new();
    file.take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(io_error)?;
    let value = bytes.strip_suffix(b"\n").unwrap_or(&bytes);
    let value = value.strip_suffix(b"\r").unwrap_or(value);
    let path = value.strip_prefix(prefix).ok_or_else(invalid_link)?;
    if path.is_empty() || path.contains(&0) || bytes.len() as u64 > LIMIT {
        return Err(invalid_link());
    }
    Ok(Some(PathBuf::from(OsStr::from_bytes(path))))
}

pub(super) fn external_git_directory(root: &File) -> Result<File, AppError> {
    let marker = link_at(root, ".git", b"gitdir: ")?.ok_or_else(invalid_link)?;
    let admin = directory_at(root, &marker)?;
    let common = if let Some(link) = link_at(&admin, "commondir", b"")? {
        let common = directory_at(&admin, &link)?;
        let registrations = directory_at(&common, Path::new("worktrees"))?;
        let backlink = link_at(&admin, "gitdir", b"")?.ok_or_else(invalid_link)?;
        if backlink.file_name() != Some(OsStr::new(".git"))
            || !same_directory(&directory_at(&admin, Path::new(".."))?, &registrations)?
            || !same_directory(
                &directory_at(&admin, backlink.parent().ok_or_else(invalid_link)?)?,
                root,
            )?
        {
            return Err(invalid_link());
        }
        common
    } else {
        // Unlike a worktree registration, an ordinary separate Git directory
        // need not name its owner. A one-way gitfile alone cannot authorize writes.
        let config = File::from(
            openat(
                &admin,
                "config",
                OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC,
                Mode::empty(),
            )
            .map_err(|_| invalid_link())?,
        );
        if !config.metadata().map_err(io_error)?.is_file() {
            return Err(invalid_link());
        }
        let binding = inspect_git_with_input(
            &descriptor_path(&admin),
            &[
                "config",
                "--file",
                "-",
                "--no-includes",
                "--null",
                "--get",
                "core.worktree",
            ],
            config.into(),
        )?;
        let path = binding.stdout.strip_suffix(&[0]).filter(|p| !p.is_empty());
        if !binding.status.success()
            || !path.is_some_and(|p| {
                directory_at(&admin, Path::new(OsStr::from_bytes(p)))
                    .and_then(|owner| same_directory(&owner, root))
                    .unwrap_or(false)
            })
        {
            return Err(unsafe_discard(
                "The separate Git directory does not identify this checkout as its worktree. Safe discard requires a matching local core.worktree setting or a linked-worktree registration.",
            ));
        }
        admin.try_clone().map_err(io_error)?
    };

    let root_path = fs::read_link(descriptor_path(root)).map_err(io_error)?;
    let common_path = fs::read_link(descriptor_path(&common)).map_err(io_error)?;
    if root_path.starts_with(&common_path) || common_path.starts_with(&root_path) {
        return Err(unsafe_discard(
            "Safe discard requires the external Git metadata to be outside the selected worktree.",
        ));
    }
    require_same_mount(root, &admin)?;
    let actual = inspect_git(
        &descriptor_path(root),
        &["rev-parse", "--absolute-git-dir", "--show-toplevel"],
    )?;
    let admin_path = fs::read_link(descriptor_path(&admin)).map_err(io_error)?;
    let expected = [
        admin_path.as_os_str().as_bytes(),
        root_path.as_os_str().as_bytes(),
        b"",
    ]
    .join(&b'\n');
    if !actual.status.success() || actual.stdout != expected {
        return Err(invalid_link());
    }
    Ok(admin)
}
