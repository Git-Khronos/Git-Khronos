use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use std::fs::OpenOptions;
use std::io::{Seek, SeekFrom};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_RECOVERY_PATHS: usize = 50;
const MAX_RECOVERY_PATH_REPORT_BYTES: usize = 1024 * 1024;
const MAX_GUARDED_FILE_BYTES: u64 = 64 * 1024 * 1024;
// Captures contain a one-line JSON journal and a Git-readable patch. The
// legacy envelope base64-encodes the whole journal as well as its snapshots.
const MAX_GUARDED_HEADER_BYTES: u64 = 128 * 1024 * 1024;
const MAX_COMPACT_GUARDED_HEADER_BYTES: u64 = 192 * 1024 * 1024;
const MAX_RECOVERY_PATCH_INSPECTION_BYTES: u64 = 256 * 1024 * 1024;
const GUARDED_CAPTURE_PREFIX: &str = "# git-khronos-guard-v1 ";
const COMPACT_GUARDED_CAPTURE_PREFIX: &str = "# git-khronos-guard-v2 ";
const _: () = assert!(GUARDED_CAPTURE_PREFIX.len() == COMPACT_GUARDED_CAPTURE_PREFIX.len());

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum GuardedFile {
    Missing,
    Regular { data: String, mode: u32 },
    Symlink { target: String },
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
struct GuardedChange {
    path: String,
    before: GuardedFile,
    after: GuardedFile,
}

#[cfg(target_os = "linux")]
#[path = "discard_layout.rs"]
mod layout;

#[cfg(target_os = "linux")]
#[path = "mixed_hunk_projection.rs"]
mod mixed_hunk_projection;
#[cfg(target_os = "linux")]
#[path = "mixed_stash_hunks.rs"]
mod mixed_stash_hunks;
#[cfg(target_os = "linux")]
pub use mixed_stash_hunks::{
    MixedStashHunkFile, MixedStashHunkPlan, MixedStashHunkSelection, MixedStashHunkSide,
    prepare_mixed_stash_hunks, stash_prepared_mixed_hunks,
};

#[cfg(target_os = "linux")]
pub(super) struct DiscardBoundary {
    root: fs::File,
    git_directory: fs::File,
    external: bool,
}

#[derive(Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct DiscardPreview {
    /// Set only for an explicitly selected, single regular untracked file.
    pub deletable_untracked_file: Option<String>,
    pub paths: Vec<String>,
    pub skipped_paths: Vec<String>,
    pub blocked_paths: Vec<String>,
    pub oversized_paths: Vec<String>,
    pub untracked: usize,
}

pub struct DiscardPlan {
    pub preview: DiscardPreview,
    selected: Option<Vec<String>>,
    patch: Vec<u8>,
    mutation_patch: Vec<u8>,
    index: Vec<u8>,
    #[cfg(target_os = "linux")]
    checkout: (Vec<u8>, Vec<u8>),
    selection_previews: Vec<(String, String)>,
    #[cfg(target_os = "linux")]
    boundary: DiscardBoundary,
}

#[derive(Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct DiscardRecoveryInfo {
    pub id: String,
    pub restored: bool,
    pub state_warning: Option<String>,
    pub state_blocked: bool,
    pub paths: Vec<String>,
    pub paths_truncated: bool,
    pub paths_error: Option<String>,
    pub content_sha256: Option<String>,
}

pub fn discard_plan_fingerprint(plan: &DiscardPlan) -> Result<String, AppError> {
    capture_bytes_fingerprint(&plan.mutation_patch)
}

fn capture_bytes_fingerprint(bytes: &[u8]) -> Result<String, AppError> {
    let mut hasher = gix::hash::hasher(gix::hash::Kind::Sha256);
    hasher.update(bytes);
    hasher
        .try_finalize()
        .map(|hash| hash.to_string())
        .map_err(|_| {
            AppError::new(
                "discardRecoveryUnavailable",
                "The recovery capture could not be fingerprinted.",
                Some("Preserve the capture and inspect the Git directory before retrying."),
            )
        })
}

fn pathspec(file: &str) -> String {
    format!(":(literal){file}")
}

pub(super) fn safe_file(path: &Path, file: &str) -> bool {
    let candidate = Path::new(file);
    if file.is_empty()
        || file.contains('\0')
        || !candidate
            .components()
            .all(|part| matches!(part, Component::Normal(_)))
        || candidate
            .components()
            .any(|part| part.as_os_str() == ".git")
    {
        return false;
    }
    #[cfg(any(windows, target_os = "macos"))]
    if candidate.components().any(|part| {
        part.as_os_str()
            .to_string_lossy()
            .eq_ignore_ascii_case(".git")
    }) {
        return false;
    }
    let mut ancestor = path.to_path_buf();
    let components = candidate.components().collect::<Vec<_>>();
    for component in &components[..components.len().saturating_sub(1)] {
        ancestor.push(component);
        let Ok(metadata) = fs::symlink_metadata(&ancestor) else {
            return false;
        };
        if !metadata.is_dir() || repository_files::is_link_or_reparse_point(&metadata) {
            return false;
        }
        match fs::symlink_metadata(ancestor.join(".git")) {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            _ => return false,
        }
    }
    !fs::symlink_metadata(path.join(file)).is_ok_and(|metadata| metadata.is_dir())
}

fn unsafe_discard(message: &str) -> AppError {
    AppError::new(
        "repositoryFileRefused",
        message,
        Some(
            "No working files were changed. Preserve any recovery captures and use a trusted Git tool if necessary.",
        ),
    )
}

fn nested_discard_error(paths: &[String]) -> AppError {
    const MAX_DISPLAYED_PATHS: usize = 8;
    const MAX_PATH_CHARS: usize = 120;
    let displayed = paths
        .iter()
        .take(MAX_DISPLAYED_PATHS)
        .map(|path| {
            let truncated = path.chars().count() > MAX_PATH_CHARS;
            let mut path = path.chars().take(MAX_PATH_CHARS).collect::<String>();
            if truncated {
                path.push_str("...");
            }
            format!("{path:?}")
        })
        .collect::<Vec<_>>()
        .join(", ");
    let omitted = paths.len().saturating_sub(MAX_DISPLAYED_PATHS);
    let suffix = if omitted == 0 {
        String::new()
    } else {
        format!(" (and {omitted} more)")
    };
    unsafe_discard(&format!(
        "This discard request includes nested paths that cannot be changed safely: {displayed}{suffix}."
    ))
}

fn discard_file_size_error(source: &str) -> AppError {
    AppError::new(
        "discardFileTooLarge",
        format!(
            "{source} exceeds the {} MiB per-file limit for discard recovery.",
            MAX_GUARDED_FILE_BYTES / (1024 * 1024)
        ),
        Some("Keep the file or use another tool after backing it up."),
    )
}

pub(super) fn guarded_leaf(file: &str) -> bool {
    let mut parts = Path::new(file).components();
    matches!(parts.next(), Some(Component::Normal(_)))
        && parts.next().is_none()
        && !file.eq_ignore_ascii_case(".git")
        && !file.contains('\0')
}

#[cfg(target_os = "linux")]
impl DiscardBoundary {
    pub(super) fn open(path: &Path) -> Result<Self, AppError> {
        use rustix::fs::{Mode, OFlags, openat};

        let canonical = fs::canonicalize(path)
            .map_err(|_| unsafe_discard("The repository directory could not be opened safely."))?;
        let root = fs::File::from(file_content::worktree::absolute(&canonical).map_err(|_| {
            unsafe_discard("The repository directory could not be opened without following links.")
        })?);
        let (git_directory, external) = match openat(
            &root,
            ".git",
            OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC,
            Mode::empty(),
        ) {
            Ok(directory) => (fs::File::from(directory), false),
            Err(rustix::io::Errno::NOTDIR) => (layout::external_git_directory(&root)?, true),
            Err(_) => {
                return Err(unsafe_discard(
                    "The worktree's .git entry could not be opened safely.",
                ));
            }
        };
        Ok(Self {
            root,
            git_directory,
            external,
        })
    }

    pub(super) fn move_directories(&self) -> (&fs::File, &fs::File) {
        (&self.root, &self.git_directory)
    }

    pub(super) fn move_without_replacing(
        &self,
        source: (&fs::File, &str),
        destination: (&fs::File, &str),
    ) -> std::io::Result<()> {
        // Both parents are working-tree directories. Never grant the additional
        // access to external recovery storage used by discard.
        confined_rename(&self.root, None, source, destination)
    }

    fn root_path(&self) -> PathBuf {
        descriptor_path(&self.root)
    }

    fn recovery_directory(&self, create: bool) -> Result<(fs::File, PathBuf), AppError> {
        use rustix::fs::{Mode, OFlags, mkdirat, openat};
        const NAME: &str = "git-khronos-recovery";

        if create {
            match mkdirat(&self.git_directory, NAME, Mode::from_bits_truncate(0o700)) {
                Ok(()) | Err(rustix::io::Errno::EXIST) => {}
                Err(error) => return Err(io_error(error.into())),
            }
        }
        let directory = fs::File::from(
            openat(
                &self.git_directory,
                NAME,
                OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC,
                Mode::empty(),
            )
            .map_err(|error| {
                if error == rustix::io::Errno::NOENT {
                    missing_recovery_file()
                } else {
                    let error: std::io::Error = error.into();
                    if error.kind() == std::io::ErrorKind::PermissionDenied {
                        AppError::new(
                            "discardRecoveryUnavailable",
                            "The recovery directory could not be accessed.",
                            Some("Restore access to the Git directory, then refresh discarded-change recovery."),
                        )
                    } else {
                        unsafe_discard("The recovery directory could not be opened safely.")
                    }
                }
            })?,
        );
        if self.external {
            use std::os::unix::fs::PermissionsExt;
            layout::require_same_mount(&self.root, &directory)?;
            if directory.metadata().map_err(io_error)?.permissions().mode() & 0o077 != 0 {
                return Err(unsafe_discard(
                    "The external recovery directory must be private to its owner.",
                ));
            }
        }
        let path = descriptor_path(&directory);
        Ok((directory, path))
    }
}

#[cfg(target_os = "linux")]
pub(super) fn descriptor_path(file: &fs::File) -> PathBuf {
    use std::os::fd::AsRawFd;
    PathBuf::from(format!(
        "/proc/{}/fd/{}",
        std::process::id(),
        file.as_raw_fd()
    ))
}

#[cfg(all(target_os = "linux", target_arch = "x86_64"))]
#[expect(
    unsafe_code,
    reason = "install kernel restrictions on the Git child before exec"
)]
fn restrict_git_to_read_only(command: &mut Command) -> Result<(), AppError> {
    use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
    use std::os::unix::fs::{FileTypeExt, MetadataExt};
    use std::os::unix::process::CommandExt;

    unsafe extern "C" {
        fn syscall(number: std::ffi::c_long, ...) -> std::ffi::c_long;
        fn prctl(option: std::ffi::c_int, ...) -> std::ffi::c_int;
    }
    const CREATE_RULESET: std::ffi::c_long = 444;
    const ADD_RULE: std::ffi::c_long = 445;
    const RESTRICT_SELF: std::ffi::c_long = 446;
    const CLOSE_RANGE: std::ffi::c_long = 436;
    const CLOSE_RANGE_CLOEXEC: u32 = 1 << 2;
    const VERSION: u32 = 1;
    const NO_NEW_PRIVS: std::ffi::c_int = 38;
    const SET_SECCOMP: std::ffi::c_int = 22;
    const FILTER_MODE: usize = 2;
    // Handle every filesystem write operation available in ABI 3.
    const WRITE_RIGHTS: u64 = (1 << 1) | (((1 << 15) - 1) & !((1 << 4) - 1));
    #[repr(C)]
    struct Ruleset {
        handled_access_fs: u64,
    }
    #[repr(C, packed)]
    struct PathBeneath {
        allowed_access: u64,
        parent_fd: i32,
    }
    #[repr(C)]
    struct Filter {
        code: u16,
        jt: u8,
        jf: u8,
        k: u32,
    }
    #[repr(C)]
    struct FilterProgram {
        len: u16,
        filter: *const Filter,
    }

    let abi = unsafe { syscall(CREATE_RULESET, std::ptr::null::<Ruleset>(), 0usize, VERSION) };
    if abi < 3 {
        return Err(unsafe_discard(
            "Safe discard requires Linux Landlock ABI 3 or newer to confine Git inspection.",
        ));
    }
    let rules = Ruleset {
        handled_access_fs: WRITE_RIGHTS | if abi >= 5 { 1 << 15 } else { 0 },
    };
    let descriptor = unsafe {
        syscall(
            CREATE_RULESET,
            &rules as *const Ruleset,
            std::mem::size_of::<Ruleset>(),
            0u32,
        )
    };
    if descriptor < 0 {
        return Err(unsafe_discard(
            "The read-only Git sandbox could not be created.",
        ));
    }
    let ruleset = unsafe { OwnedFd::from_raw_fd(descriptor as i32) };
    let null = fs::File::from(
        rustix::fs::open(
            "/dev/null",
            rustix::fs::OFlags::PATH | rustix::fs::OFlags::NOFOLLOW | rustix::fs::OFlags::CLOEXEC,
            rustix::fs::Mode::empty(),
        )
        .map_err(|_| unsafe_discard("The null device could not be opened safely."))?,
    );
    let null_metadata = null.metadata().map_err(io_error)?;
    if !null_metadata.file_type().is_char_device() || null_metadata.rdev() != 0x103 {
        return Err(unsafe_discard(
            "The null device could not be verified safely.",
        ));
    }
    let null_rule = PathBeneath {
        allowed_access: (1 << 1) | if abi >= 5 { 1 << 15 } else { 0 },
        parent_fd: null.as_raw_fd(),
    };
    if unsafe {
        syscall(
            ADD_RULE,
            ruleset.as_raw_fd(),
            1u32,
            &null_rule as *const PathBeneath,
            0u32,
        )
    } != 0
    {
        return Err(unsafe_discard(
            "The read-only Git sandbox could not be configured.",
        ));
    }
    // Landlock does not mediate all metadata or IPC operations. Unknown
    // syscalls fail closed, including future mutation mechanisms.
    let allowed_syscalls = [
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 19, 20, 21, 22, 23, 24, 25, 26,
        27, 28, 32, 33, 34, 35, 36, 37, 38, 39, 40, 56, 57, 58, 59, 60, 61, 63, 73, 74, 75, 78, 79,
        80, 81, 89, 95, 96, 97, 98, 99, 100, 102, 104, 107, 108, 109, 110, 111, 112, 115, 118, 120,
        121, 124, 125, 127, 128, 130, 131, 137, 138, 140, 143, 145, 148, 149, 150, 158, 186, 191,
        192, 193, 194, 195, 196, 201, 202, 204, 217, 218, 219, 221, 222, 223, 224, 225, 226, 228,
        229, 230, 231, 232, 233, 257, 262, 267, 269, 270, 271, 273, 274, 281, 282, 283, 284, 286,
        287, 289, 290, 291, 292, 293, 295, 309, 318, 322, 324, 327, 332, 334, 435, 436, 437, 439,
        441, 449, 451, 453,
    ];
    let mut filters = vec![
        Filter {
            code: 0x20,
            jt: 0,
            jf: 0,
            k: 4,
        },
        Filter {
            code: 0x15,
            jt: 1,
            jf: 0,
            k: 0xc000_003e,
        },
        Filter {
            code: 0x06,
            jt: 0,
            jf: 0,
            k: 0x8000_0000,
        },
        Filter {
            code: 0x20,
            jt: 0,
            jf: 0,
            k: 0,
        },
        Filter {
            code: 0x45,
            jt: 0,
            jf: 1,
            k: 0x4000_0000,
        },
        Filter {
            code: 0x06,
            jt: 0,
            jf: 0,
            k: 0x0005_0001,
        },
    ];
    // Permit only descriptor operations that cannot alter file contents or
    // inode metadata; in particular, reject ownership and write-hint changes.
    let fcntl_commands = [0, 1, 2, 3, 4, 1030];
    filters.push(Filter {
        code: 0x15,
        jt: 0,
        jf: (fcntl_commands.len() * 2 + 2) as u8,
        k: 72,
    });
    filters.push(Filter {
        code: 0x20,
        jt: 0,
        jf: 0,
        k: 24,
    });
    for command in fcntl_commands {
        filters.push(Filter {
            code: 0x15,
            jt: 0,
            jf: 1,
            k: command,
        });
        filters.push(Filter {
            code: 0x06,
            jt: 0,
            jf: 0,
            k: 0x7fff_0000,
        });
    }
    filters.push(Filter {
        code: 0x06,
        jt: 0,
        jf: 0,
        k: 0x0005_0001,
    });
    // A process may inspect or change only its own resource limits.
    filters.extend([
        Filter {
            code: 0x15,
            jt: 0,
            jf: 4,
            k: 302,
        },
        Filter {
            code: 0x20,
            jt: 0,
            jf: 0,
            k: 16,
        },
        Filter {
            code: 0x15,
            jt: 0,
            jf: 1,
            k: 0,
        },
        Filter {
            code: 0x06,
            jt: 0,
            jf: 0,
            k: 0x7fff_0000,
        },
        Filter {
            code: 0x06,
            jt: 0,
            jf: 0,
            k: 0x0005_0001,
        },
    ]);
    for syscall_number in allowed_syscalls {
        filters.push(Filter {
            code: 0x15,
            jt: 0,
            jf: 1,
            k: syscall_number,
        });
        filters.push(Filter {
            code: 0x06,
            jt: 0,
            jf: 0,
            k: 0x7fff_0000,
        });
    }
    filters.push(Filter {
        code: 0x06,
        jt: 0,
        jf: 0,
        k: 0x0005_0001,
    });
    unsafe {
        command.pre_exec(move || {
            if prctl(NO_NEW_PRIVS, 1usize, 0usize, 0usize, 0usize) != 0
                || syscall(RESTRICT_SELF, ruleset.as_raw_fd(), 0u32) != 0
            {
                return Err(std::io::Error::last_os_error());
            }
            let program = FilterProgram {
                len: filters.len() as u16,
                filter: filters.as_ptr(),
            };
            if prctl(SET_SECCOMP, FILTER_MODE, &program as *const FilterProgram) != 0 {
                return Err(std::io::Error::last_os_error());
            }
            if syscall(CLOSE_RANGE, 3u32, u32::MAX, CLOSE_RANGE_CLOEXEC) != 0 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }
    Ok(())
}

#[cfg(not(all(target_os = "linux", target_arch = "x86_64")))]
fn restrict_git_to_read_only(_: &mut Command) -> Result<(), AppError> {
    Err(unsafe_discard(
        "Safe discard and recovery are not supported on this operating system or architecture.",
    ))
}

fn inspect_git(path: &Path, args: &[&str]) -> Result<Output, AppError> {
    inspect_git_with_input(path, args, Stdio::null())
}

fn inspect_git_with_input(path: &Path, args: &[&str], input: Stdio) -> Result<Output, AppError> {
    let mut command = git_in(Path::new("."));
    command
        .current_dir(path)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("LC_ALL", "C")
        .stdin(input)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    restrict_git_to_read_only(&mut command)?;
    configure_process_tree(&mut command);
    let (output, truncated) = run_cancellable_command_with_stdout_limit(
        command,
        &CancellationToken::default(),
        Some(MAX_RECOVERY_PATCH_INSPECTION_BYTES as usize),
    )
    .map_err(|error| {
        if error.kind == "gitUnavailable" {
            unsafe_discard("Git could not be started in the required read-only sandbox.")
        } else {
            error
        }
    })?;
    if truncated {
        return Err(discard_capture_size_error());
    }
    Ok(output)
}

fn inspect_discard_status(path: &Path) -> Result<Vec<WorkingTreeEntry>, AppError> {
    let output = inspect_git(
        path,
        &["status", "--porcelain=v1", "-z", "--untracked-files=all"],
    )?;
    ensure_success("read repository status", &output)?;
    let records = output.stdout.split(|byte| *byte == 0).collect::<Vec<_>>();
    let mut entries = Vec::new();
    let mut index = 0;
    while index < records.len() {
        let record = records[index];
        if record.is_empty() {
            index += 1;
            continue;
        }
        if record.len() < 4 || record[2] != b' ' {
            return Err(unsafe_discard(
                "Git returned an incomplete working-tree status.",
            ));
        }
        let x = record[0] as char;
        let y = record[1] as char;
        let conflicted = matches!(
            &record[..2],
            b"DD" | b"AU" | b"UD" | b"UA" | b"DU" | b"AA" | b"UU"
        );
        entries.push(WorkingTreeEntry {
            path: String::from_utf8_lossy(&record[3..]).into_owned(),
            previous_path: None,
            index_status: x.to_string(),
            worktree_status: y.to_string(),
            conflicted,
        });
        index += if matches!(x, 'R' | 'C') || matches!(y, 'R' | 'C') {
            2
        } else {
            1
        };
    }
    Ok(entries)
}

#[cfg(target_os = "linux")]
fn discard_checkout(path: &Path) -> Result<(Vec<u8>, Vec<u8>), AppError> {
    let read = |args: &[&str]| {
        let output = inspect_git(path, args)?;
        // Detached HEAD has no branch; an unborn branch has no object ID.
        if output.status.code() == Some(1) {
            return Ok(Vec::new());
        }
        ensure_success("identify the reviewed checkout", &output)?;
        Ok::<_, AppError>(output.stdout)
    };
    Ok((
        read(&["symbolic-ref", "--quiet", "HEAD"])?,
        read(&["rev-parse", "--verify", "--quiet", "HEAD"])?,
    ))
}

#[cfg(target_os = "linux")]
pub(super) fn discard_parent<'a>(
    root: &fs::File,
    path: &'a str,
) -> Result<(fs::File, &'a str), AppError> {
    if path.split('/').any(|part| !guarded_leaf(part)) {
        return Err(unsafe_discard(
            "The selected file is not a valid worktree-relative path.",
        ));
    }
    let Some((parent, leaf)) = path.rsplit_once('/') else {
        return Ok((root.try_clone().map_err(io_error)?, path));
    };
    let directory = file_content::worktree::descend_worktree(root, Path::new(parent))
        .map_err(|_| unsafe_discard("The selected file's parent could not be opened safely."))?;
    Ok((fs::File::from(directory), leaf))
}

#[cfg(target_os = "linux")]
pub(super) fn check_regular_discard_candidate(
    root: &fs::File,
    path: &str,
    deleted: bool,
) -> Result<bool, AppError> {
    use rustix::fs::{AtFlags, FileType, Mode, OFlags, fstat, openat, statat};

    if !cfg!(target_arch = "x86_64") {
        return Ok(false);
    }
    let (parent, leaf) = discard_parent(root, path)?;
    match statat(&parent, leaf, AtFlags::SYMLINK_NOFOLLOW) {
        Ok(metadata) if FileType::from_raw_mode(metadata.st_mode) == FileType::RegularFile => {
            let Ok(file) = openat(
                &parent,
                leaf,
                OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC,
                Mode::empty(),
            ) else {
                return Ok(false);
            };
            let inspected = fstat(&file).map_err(|error| io_error(error.into()))?;
            if FileType::from_raw_mode(inspected.st_mode) != FileType::RegularFile
                || inspected.st_dev != metadata.st_dev
                || inspected.st_ino != metadata.st_ino
            {
                return Ok(false);
            }
            if inspected.st_size > MAX_GUARDED_FILE_BYTES as _ {
                return Err(discard_file_size_error("The selected file"));
            }
            Ok(true)
        }
        Err(rustix::io::Errno::NOENT) => Ok(deleted),
        _ => Ok(false),
    }
}

#[cfg(target_os = "linux")]
fn read_guarded_file(root: &fs::File, name: &str) -> Result<GuardedFile, AppError> {
    use rustix::fs::{AtFlags, FileType, Mode, OFlags, openat, readlinkat, statat};
    use std::os::unix::fs::MetadataExt;

    if !guarded_leaf(name) {
        let (directory, leaf) = discard_parent(root, name)?;
        return read_guarded_file(&directory, leaf);
    }
    let metadata = match statat(root, name, AtFlags::SYMLINK_NOFOLLOW) {
        Ok(metadata) => metadata,
        Err(rustix::io::Errno::NOENT) => return Ok(GuardedFile::Missing),
        Err(error) => return Err(io_error(error.into())),
    };
    match FileType::from_raw_mode(metadata.st_mode) {
        FileType::RegularFile => {
            let descriptor = openat(
                root,
                name,
                OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC,
                Mode::empty(),
            )
            .map_err(|_| unsafe_discard("The selected file changed while it was inspected."))?;
            let mut file = fs::File::from(descriptor);
            let before = file.metadata().map_err(io_error)?;
            if !before.is_file()
                || before.dev() != metadata.st_dev
                || before.ino() != metadata.st_ino
            {
                return Err(unsafe_discard(
                    "The selected file changed while it was inspected.",
                ));
            }
            if before.len() > MAX_GUARDED_FILE_BYTES {
                return Err(discard_file_size_error("The selected file"));
            }
            let capacity = base64::encoded_len(before.len() as usize, true)
                .ok_or_else(|| discard_file_size_error("The selected file"))?;
            let mut encoded =
                base64::write::EncoderWriter::new(Vec::with_capacity(capacity), &BASE64);
            let copied = std::io::copy(
                &mut std::io::Read::take(&mut file, MAX_GUARDED_FILE_BYTES + 1),
                &mut encoded,
            )
            .map_err(io_error)?;
            if copied > MAX_GUARDED_FILE_BYTES {
                return Err(discard_file_size_error("The selected file"));
            }
            let after = file.metadata().map_err(io_error)?;
            if file_content::worktree::identity(&before) != file_content::worktree::identity(&after)
            {
                return Err(unsafe_discard(
                    "The selected file changed while it was inspected.",
                ));
            }
            Ok(GuardedFile::Regular {
                data: String::from_utf8(encoded.finish().map_err(io_error)?).map_err(|_| {
                    unsafe_discard("The selected file could not be encoded safely.")
                })?,
                mode: before.mode() & 0o777,
            })
        }
        FileType::Symlink => Ok(GuardedFile::Symlink {
            target: BASE64.encode(
                readlinkat(root, name, Vec::new())
                    .map_err(|_| {
                        unsafe_discard("The selected link changed while it was inspected.")
                    })?
                    .into_bytes(),
            ),
        }),
        _ => Err(unsafe_discard(
            "Only regular files and symbolic links can be discarded safely.",
        )),
    }
}

#[cfg(target_os = "linux")]
fn indexed_file(
    path: &Path,
    index: &[u8],
    name: &str,
    before: &GuardedFile,
) -> Result<GuardedFile, AppError> {
    let entry = index
        .split(|byte| *byte == 0)
        .filter_map(|record| {
            let separator = record.iter().position(|byte| *byte == b'\t')?;
            Some((&record[..separator], &record[separator + 1..]))
        })
        .find(|(_, file)| *file == name.as_bytes());
    let Some((header, _)) = entry else {
        return Ok(GuardedFile::Missing);
    };
    let header = std::str::from_utf8(header)
        .map_err(|_| unsafe_discard("The selected index entry could not be inspected."))?;
    let mut fields = header.split_whitespace();
    let mode = fields.next().unwrap_or_default();
    let oid = fields.next().unwrap_or_default();
    if fields.next() != Some("0") || fields.next().is_some() {
        return Err(unsafe_discard(
            "Conflicted index entries cannot be discarded safely.",
        ));
    }
    let path_arg = format!("--path={name}");
    let args: Vec<&str> = match mode {
        "100644" | "100755" => vec!["cat-file", "--filters", &path_arg, oid],
        "120000" => vec!["cat-file", "blob", oid],
        _ => {
            return Err(unsafe_discard(
                "This index entry type cannot be discarded safely.",
            ));
        }
    };
    let output = inspect_git(path, &args)?;
    ensure_success("inspect the indexed file", &output)?;
    if output.stdout.len() as u64 > MAX_GUARDED_FILE_BYTES {
        return Err(discard_file_size_error("The indexed file"));
    }
    Ok(match mode {
        "120000" => GuardedFile::Symlink {
            target: BASE64.encode(output.stdout),
        },
        _ => {
            let permissions = match before {
                GuardedFile::Regular { mode, .. } => mode & 0o666,
                _ => 0o600,
            };
            GuardedFile::Regular {
                data: BASE64.encode(output.stdout),
                mode: permissions
                    | if mode == "100755" {
                        (permissions & 0o444) >> 2
                    } else {
                        0
                    },
            }
        }
    })
}

fn supported_nested_capture_states(before: &GuardedFile, after: &GuardedFile) -> bool {
    matches!(
        (before, after),
        (
            GuardedFile::Regular { .. },
            GuardedFile::Regular { .. } | GuardedFile::Missing
        ) | (GuardedFile::Missing, GuardedFile::Regular { .. })
    )
}

#[derive(Clone, Copy)]
enum GuardedHeaderEncoding {
    Legacy,
    Compact,
}

impl GuardedHeaderEncoding {
    fn prefix(self) -> &'static str {
        match self {
            Self::Legacy => GUARDED_CAPTURE_PREFIX,
            Self::Compact => COMPACT_GUARDED_CAPTURE_PREFIX,
        }
    }

    fn limit(self) -> u64 {
        match self {
            Self::Legacy => MAX_GUARDED_HEADER_BYTES,
            Self::Compact => MAX_COMPACT_GUARDED_HEADER_BYTES,
        }
    }
}

fn encode_guarded_capture(changes: &[GuardedChange], patch: &[u8]) -> Result<Vec<u8>, AppError> {
    let snapshot_bytes = changes.iter().fold(0_u64, |total, change| {
        total.saturating_add(
            (guarded_state_data_len(&change.before) + guarded_state_data_len(&change.after)) as u64,
        )
    });
    let legacy_budget = guarded_header_payload_limit(
        patch.len(),
        GuardedHeaderEncoding::Legacy.limit(),
        MAX_RECOVERY_PATCH_INSPECTION_BYTES,
    ) / 4
        * 3;
    if snapshot_bytes <= legacy_budget {
        match encode_guarded_capture_with_limits(
            changes,
            patch,
            GuardedHeaderEncoding::Legacy,
            GuardedHeaderEncoding::Legacy.limit(),
            MAX_RECOVERY_PATCH_INSPECTION_BYTES,
        ) {
            Ok(capture) => return Ok(capture),
            Err(error) if error.message == DISCARD_CAPTURE_SIZE_MESSAGE => {}
            Err(error) => return Err(error),
        }
    }
    // Keep the old format when it fits. Only larger captures require an
    // app version that understands the compact header.
    encode_guarded_capture_with_limits(
        changes,
        patch,
        GuardedHeaderEncoding::Compact,
        GuardedHeaderEncoding::Compact.limit(),
        MAX_RECOVERY_PATCH_INSPECTION_BYTES,
    )
}

const DISCARD_CAPTURE_SIZE_MESSAGE: &str =
    "The files are too large for a safely inspectable discard capture.";

fn discard_capture_size_error() -> AppError {
    AppError::new(
        "repositoryFileRefused",
        DISCARD_CAPTURE_SIZE_MESSAGE,
        Some(
            "No working files were changed. Select fewer or smaller files and review a new discard preview.",
        ),
    )
}

fn guarded_header_payload_limit(patch_bytes: usize, max_header: u64, max_capture: u64) -> u64 {
    max_capture
        .saturating_sub(patch_bytes as u64)
        .min(max_header)
        .saturating_sub(GUARDED_CAPTURE_PREFIX.len() as u64 + 1)
}

fn guarded_state_data_len(state: &GuardedFile) -> usize {
    match state {
        GuardedFile::Missing => 0,
        GuardedFile::Regular { data, .. } => data.len(),
        GuardedFile::Symlink { target } => target.len(),
    }
}

fn add_guarded_snapshot_size(
    file: &str,
    file_bytes: u64,
    total: &mut u64,
    max_file_snapshot_bytes: u64,
    max_snapshot_bytes: u64,
) -> Result<(), AppError> {
    if file_bytes > max_file_snapshot_bytes {
        return Err(AppError::new(
            "repositoryFileRefused",
            format!(
                "The original and restored versions of '{file}' are too large for one discard recovery capture."
            ),
            Some(
                "No working files were changed. Discarding this file on its own would still exceed the limit. Back it up before using another tool.",
            ),
        ));
    }
    *total = total.saturating_add(file_bytes);
    if *total > max_snapshot_bytes {
        return Err(discard_capture_size_error());
    }
    Ok(())
}

fn encode_guarded_capture_with_limits(
    changes: &[GuardedChange],
    patch: &[u8],
    encoding: GuardedHeaderEncoding,
    max_header: u64,
    max_capture: u64,
) -> Result<Vec<u8>, AppError> {
    struct BoundedHeader {
        bytes: Vec<u8>,
        limit: usize,
    }
    impl std::io::Write for BoundedHeader {
        fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
            if bytes.len() > self.limit.saturating_sub(self.bytes.len()) {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::FileTooLarge,
                    "discard header budget",
                ));
            }
            self.bytes.extend_from_slice(bytes);
            Ok(bytes.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    let payload_limit = guarded_header_payload_limit(patch.len(), max_header, max_capture);
    if payload_limit == 0 {
        return Err(discard_capture_size_error());
    }
    let prefix = encoding.prefix();
    let mut header = BoundedHeader {
        bytes: prefix.as_bytes().to_vec(),
        limit: payload_limit as usize + prefix.len(),
    };
    let serialization_error = |error: serde_json::Error| {
        if error.io_error_kind() == Some(std::io::ErrorKind::FileTooLarge) {
            discard_capture_size_error()
        } else {
            unsafe_discard("The independent recovery data could not be encoded safely.")
        }
    };
    match encoding {
        GuardedHeaderEncoding::Legacy => {
            let mut encoder = base64::write::EncoderWriter::new(header, &BASE64);
            serde_json::to_writer(&mut encoder, changes).map_err(serialization_error)?;
            header = encoder.finish().map_err(|_| discard_capture_size_error())?;
        }
        GuardedHeaderEncoding::Compact => {
            // serde_json escapes line breaks in paths; the journal remains a
            // single comment line and cannot masquerade as patch metadata.
            serde_json::to_writer(&mut header, changes).map_err(serialization_error)?;
        }
    }
    let mut result = header.bytes;
    result.push(b'\n');
    result.extend_from_slice(patch);
    Ok(result)
}

#[cfg(not(target_os = "linux"))]
pub fn prepare_discard(_: &Path, _: Option<Vec<String>>) -> Result<DiscardPlan, AppError> {
    Err(unsafe_discard(
        "Safe discard is not yet available on this operating system.",
    ))
}

#[cfg(target_os = "linux")]
pub fn prepare_discard(
    path: &Path,
    selected: Option<Vec<String>>,
) -> Result<DiscardPlan, AppError> {
    if selected.as_ref().is_some_and(Vec::is_empty) {
        return Err(AppError::new(
            "emptyDiscard",
            "Select files to discard.",
            None,
        ));
    }
    let boundary = DiscardBoundary::open(path)?;
    let rooted_path = boundary.root_path();
    let path = rooted_path.as_path();
    let checkout = discard_checkout(path)?;
    let status = inspect_discard_status(path)?;
    let index_output = inspect_git(path, &["ls-files", "--stage", "-z"])?;
    ensure_success("inspect the index before discarding", &index_output)?;
    let gitlinks = index_output
        .stdout
        .split(|byte| *byte == 0)
        .filter(|record| record.starts_with(b"160000 "))
        .filter_map(|record| record.splitn(2, |byte| *byte == b'\t').nth(1))
        .map(|file| String::from_utf8_lossy(file).into_owned())
        .collect::<HashSet<_>>();
    let mut paths = Vec::new();
    let mut skipped_paths = Vec::new();
    let mut blocked_paths = Vec::new();
    let mut oversized_paths = Vec::new();
    let mut patch = Vec::new();
    let mut untracked = 0;
    for entry in status {
        if selected.as_ref().is_some_and(|selection| {
            !selection.iter().any(|file| {
                file == &entry.path || (file.ends_with('/') && entry.path.starts_with(file))
            })
        }) {
            continue;
        }
        if entry.index_status != "?"
            && matches!(entry.worktree_status.as_str(), " " | "!")
            && !entry.conflicted
        {
            continue;
        }
        if entry.conflicted || gitlinks.contains(&entry.path) || !safe_file(path, &entry.path) {
            skipped_paths.push(entry.path);
            continue;
        }
        if !guarded_leaf(&entry.path) {
            // Classification needs only the held parent's metadata. Capture
            // below still opens and checks identity and bytes before review.
            match check_regular_discard_candidate(
                &boundary.root,
                &entry.path,
                entry.worktree_status == "D",
            ) {
                Ok(true) => {}
                Err(error)
                    if error.kind == "discardFileTooLarge"
                        && selected
                            .as_ref()
                            .is_some_and(|paths| paths == &[entry.path.as_str()]) =>
                {
                    return Err(error);
                }
                Err(error) if error.kind == "discardFileTooLarge" => {
                    oversized_paths.push(entry.path.clone());
                    blocked_paths.push(entry.path);
                    continue;
                }
                _ => {
                    blocked_paths.push(entry.path);
                    continue;
                }
            }
        }
        let output = if entry.index_status == "?" {
            untracked += 1;
            let output = inspect_git(
                path,
                &[
                    "-c",
                    "diff.noprefix=false",
                    "-c",
                    "diff.mnemonicPrefix=false",
                    "diff",
                    "--no-index",
                    "--binary",
                    "--full-index",
                    "--no-ext-diff",
                    "--no-textconv",
                    "--no-color",
                    "--src-prefix=a/",
                    "--dst-prefix=b/",
                    "--unified=3",
                    "--",
                    "/dev/null",
                    &entry.path,
                ],
            )?;
            if !matches!(output.status.code(), Some(0 | 1)) {
                ensure_success("capture discarded changes", &output)?;
            }
            output
        } else {
            let output = inspect_git(
                path,
                &[
                    "-c",
                    "diff.noprefix=false",
                    "-c",
                    "diff.mnemonicPrefix=false",
                    "diff",
                    "--binary",
                    "--full-index",
                    "--no-ext-diff",
                    "--no-textconv",
                    "--no-color",
                    "--no-renames",
                    "--src-prefix=a/",
                    "--dst-prefix=b/",
                    "--unified=3",
                    "--",
                    &pathspec(&entry.path),
                ],
            )?;
            ensure_success("capture discarded changes", &output)?;
            output
        };
        if output.stdout.is_empty() {
            return Err(AppError::new(
                "missingRecoveryPatch",
                format!("Git could not capture changes in '{}'.", entry.path),
                Some("No files were discarded. Refresh and review the file."),
            ));
        }
        if patch.len() as u64 + output.stdout.len() as u64 > MAX_RECOVERY_PATCH_INSPECTION_BYTES {
            return Err(discard_capture_size_error());
        }
        patch.extend(output.stdout);
        paths.push(entry.path);
    }
    if paths.is_empty() {
        if selected.is_none() && !blocked_paths.is_empty() {
            // A whole-worktree review can explain an entirely blocked set.
            // execute_discard rejects any blocked preview before file writes.
            return Ok(DiscardPlan {
                preview: DiscardPreview {
                    deletable_untracked_file: None,
                    paths,
                    skipped_paths,
                    blocked_paths,
                    oversized_paths,
                    untracked: 0,
                },
                selected,
                mutation_patch: Vec::new(),
                patch,
                index: index_output.stdout,
                checkout,
                selection_previews: Vec::new(),
                boundary,
            });
        }
        if !oversized_paths.is_empty() && oversized_paths.len() == blocked_paths.len() {
            return Err(AppError::new(
                "discardFileTooLarge",
                format!(
                    "The blocked nested files exceed the {} MiB per-file limit for discard recovery.",
                    MAX_GUARDED_FILE_BYTES / (1024 * 1024)
                ),
                Some(
                    "No files were discarded. Keep these files or use another tool after backing them up.",
                ),
            ));
        }
        if !blocked_paths.is_empty() {
            return Err(nested_discard_error(&blocked_paths));
        }
        return Err(AppError::new(
            "emptyDiscard",
            "There are no eligible unstaged files to discard.",
            Some(
                "Conflicts, submodule working trees, and nested repositories are excluded. In subdirectories, only supported regular files are eligible.",
            ),
        ));
    }
    // Base64 snapshot strings are ASCII and need no JSON escaping. Bound
    // retained snapshot data while assembling the plan; serialization still
    // enforces the exact cap including JSON fields, paths and separators.
    let snapshot_limit = |patch_bytes| {
        guarded_header_payload_limit(
            patch_bytes,
            GuardedHeaderEncoding::Compact.limit(),
            MAX_RECOVERY_PATCH_INSPECTION_BYTES,
        )
    };
    let max_snapshot_bytes = snapshot_limit(patch.len());
    let max_file_snapshot_bytes = snapshot_limit(0);
    let mut snapshot_bytes = 0_u64;
    let changes = paths
        .iter()
        .map(|file| {
            let before = read_guarded_file(&boundary.root, file)?;
            let after = indexed_file(path, &index_output.stdout, file, &before)?;
            if !guarded_leaf(file) && !supported_nested_capture_states(&before, &after) {
                return Err(nested_discard_error(std::slice::from_ref(file)));
            }
            add_guarded_snapshot_size(
                file,
                (guarded_state_data_len(&before) + guarded_state_data_len(&after)) as u64,
                &mut snapshot_bytes,
                max_file_snapshot_bytes,
                max_snapshot_bytes,
            )?;
            Ok(GuardedChange {
                path: file.clone(),
                before,
                after,
            })
        })
        .collect::<Result<Vec<_>, AppError>>()?;
    let mutation_patch = encode_guarded_capture(&changes, &patch)?;
    let deletable_untracked_file = match changes.as_slice() {
        [
            GuardedChange {
                path,
                before: GuardedFile::Regular { .. },
                after: GuardedFile::Missing,
            },
        ] if selected.as_ref() == Some(&paths)
            && untracked == 1
            && skipped_paths.is_empty()
            && blocked_paths.is_empty() =>
        {
            Some(path.clone())
        }
        _ => None,
    };
    Ok(DiscardPlan {
        preview: DiscardPreview {
            deletable_untracked_file,
            paths,
            skipped_paths,
            blocked_paths,
            oversized_paths,
            untracked,
        },
        selected,
        mutation_patch,
        patch,
        index: index_output.stdout,
        checkout,
        selection_previews: Vec::new(),
        boundary,
    })
}

pub fn prepare_partial_discard(
    path: &Path,
    file: &str,
    hunk_index: usize,
    lines: Option<&[usize]>,
) -> Result<DiscardPlan, AppError> {
    prepare_partial_discard_with_preview(path, file, hunk_index, lines, None)
}

pub fn prepare_partial_discard_with_preview(
    path: &Path,
    file: &str,
    hunk_index: usize,
    lines: Option<&[usize]>,
    expected_patch: Option<&str>,
) -> Result<DiscardPlan, AppError> {
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (path, file, hunk_index, lines, expected_patch);
        Err(unsafe_discard(
            "Safe partial discard is not yet available on this operating system.",
        ))
    }
    #[cfg(target_os = "linux")]
    {
        if !guarded_leaf(file) {
            if lines.is_some() || !cfg!(target_arch = "x86_64") {
                return Err(unsafe_discard(
                    "Only whole hunks can be discarded in subdirectories, using the guarded Linux x86-64 worktree writer.",
                ));
            }
            if expected_patch.is_none() {
                return Err(unsafe_discard(
                    "Open a fresh diff before discarding a hunk in a subdirectory.",
                ));
            }
        }
        prepare_guarded_text_selection(path, file, hunk_index, lines, expected_patch)
    }
}

#[cfg(target_os = "linux")]
fn prepare_guarded_text_selection(
    path: &Path,
    file: &str,
    hunk_index: usize,
    lines: Option<&[usize]>,
    expected_patch: Option<&str>,
) -> Result<DiscardPlan, AppError> {
    let mut plan = prepare_discard(path, Some(vec![file.to_owned()]))?;
    if plan.preview.paths != [file] {
        return Err(unsafe_discard(
            "The reviewed hunk must identify exactly one eligible file.",
        ));
    }
    if plan.preview.untracked > 0 {
        return Err(AppError::new(
            "untrackedPartialDiscardUnsupported",
            "An untracked file cannot be changed by individual hunk or line.",
            None,
        ));
    }
    let rooted = plan.boundary.root_path();
    let patch = safe_selection_patch(&rooted, file, expected_patch)?;
    let selected = if let Some(lines) = lines {
        if lines.is_empty() || lines.len() > 10_000 {
            return Err(AppError::new(
                "invalidLineSelection",
                "Select at least one changed line.",
                None,
            ));
        }
        select_patch_lines_with_context(&patch, hunk_index, lines, true)?
    } else {
        select_patch_hunk(&patch, hunk_index)?
    };
    let before = read_guarded_file(&plan.boundary.root, file)?;
    let after = reverse_text_selection(&before, &selected)?;
    plan.mutation_patch = encode_guarded_capture(
        &[GuardedChange {
            path: file.to_owned(),
            before,
            after,
        }],
        selected.as_bytes(),
    )?;
    plan.selection_previews.push((file.to_owned(), patch));
    Ok(plan)
}

#[cfg(target_os = "linux")]
fn safe_selection_patch(
    path: &Path,
    file: &str,
    expected: Option<&str>,
) -> Result<String, AppError> {
    let output = inspect_git(
        path,
        &[
            "-c",
            "diff.noprefix=false",
            "-c",
            "diff.mnemonicPrefix=false",
            "--literal-pathspecs",
            "diff",
            "--no-ext-diff",
            "--no-textconv",
            "--no-color",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            "--unified=3",
            "--",
            file,
        ],
    )?;
    ensure_success("read that file's changes", &output)?;
    if output.stdout.len() > MAX_FILE_DIFF_BYTES {
        return Err(unsafe_discard(
            "This selectable diff is too large to inspect safely.",
        ));
    }
    let patch = String::from_utf8(output.stdout)
        .map_err(|_| unsafe_discard("Individual changes require a UTF-8 text diff."))?;
    if expected.is_some_and(|expected| expected != patch) {
        return Err(AppError::new(
            "staleDiffSelection",
            "The file or index changed after this diff was opened.",
            Some("Nothing was discarded. Reload the diff and review the selection."),
        ));
    }
    Ok(patch)
}

#[cfg(target_os = "linux")]
fn reverse_text_selection(before: &GuardedFile, patch: &str) -> Result<GuardedFile, AppError> {
    reverse_text_hunks(before, &[patch])
}

#[cfg(target_os = "linux")]
fn reverse_text_hunks(before: &GuardedFile, hunks: &[&str]) -> Result<GuardedFile, AppError> {
    let GuardedFile::Regular { data, mode } = before else {
        return Err(unsafe_discard(
            "Partial discard requires an ordinary text file.",
        ));
    };
    let bytes = BASE64
        .decode(data)
        .map_err(|_| changed_recovery_capture())?;
    std::str::from_utf8(&bytes)
        .map_err(|_| unsafe_discard("Partial discard requires a UTF-8 text file."))?;
    let mut working = bytes
        .split_inclusive(|byte| *byte == b'\n')
        .map(<[u8]>::to_vec)
        .collect::<Vec<_>>();
    // Git's hunk positions refer to the original working file. Edit from
    // the end so changing one hunk's length cannot move an earlier hunk.
    for patch in hunks.iter().rev() {
        reverse_text_hunk(&mut working, patch)?;
    }
    Ok(GuardedFile::Regular {
        data: BASE64.encode(working.concat()),
        mode: *mode,
    })
}

#[cfg(target_os = "linux")]
fn reverse_text_hunk(working: &mut Vec<Vec<u8>>, patch: &str) -> Result<(), AppError> {
    let mut lines = patch.split_inclusive('\n');
    let header = lines
        .find(|line| line.starts_with("@@ "))
        .ok_or_else(|| unsafe_discard("The selected text hunk could not be inspected."))?;
    let start = header
        .split_whitespace()
        .find_map(|field| field.strip_prefix('+'))
        .and_then(|range| range.split(',').next())
        .and_then(|start| start.parse::<usize>().ok())
        .ok_or_else(|| unsafe_discard("The selected text hunk has an invalid range."))?
        .saturating_sub(1);
    let mut input: Vec<Vec<u8>> = Vec::new();
    let mut output: Vec<Vec<u8>> = Vec::new();
    let mut previous = 0u8;
    for line in lines {
        let (prefix, contents) = if line == "\n" {
            // diff.suppressBlankEmpty omits the usual space from an empty
            // context row. It still consumes one unchanged line on both sides.
            (b' ', line.as_bytes())
        } else if let Some((&prefix, contents)) = line.as_bytes().split_first() {
            (prefix, contents)
        } else {
            return Err(unsafe_discard("The selected text hunk is incomplete."));
        };
        match prefix {
            b' ' | b'+' | b'-' => {
                if prefix != b'-' {
                    input.push(contents.to_vec());
                }
                if prefix != b'+' {
                    output.push(contents.to_vec());
                }
                previous = prefix;
            }
            b'\\' if line.starts_with("\\ No newline at end of file") => {
                if previous != b'-' && input.last_mut().and_then(Vec::pop) != Some(b'\n') {
                    return Err(unsafe_discard("The selected text hunk is incomplete."));
                }
                if previous != b'+' && output.last_mut().and_then(Vec::pop) != Some(b'\n') {
                    return Err(unsafe_discard("The selected text hunk is incomplete."));
                }
            }
            _ => return Err(unsafe_discard("This text hunk cannot be applied safely.")),
        }
    }
    if start > working.len()
        || input.len() > working.len() - start
        || working[start..start + input.len()] != input
    {
        return Err(unsafe_discard(
            "The selected text hunk does not match the working file exactly.",
        ));
    }
    working.splice(start..start + input.len(), output);
    Ok(())
}
pub(super) fn recovery_directory(path: &Path) -> Result<PathBuf, AppError> {
    // Ask for the owning Git directory, not an absolute --git-path: Git
    // canonicalizes the latter and hides a symlink at the recovery entry.
    let output = run_git(path, &["rev-parse", "--absolute-git-dir"])?;
    ensure_success("locate discarded-change recovery", &output)?;
    #[cfg(unix)]
    let git_directory = {
        use std::os::unix::ffi::OsStrExt;
        Path::new(std::ffi::OsStr::from_bytes(
            output.stdout.strip_suffix(b"\n").unwrap_or(&output.stdout),
        ))
    };
    #[cfg(not(unix))]
    let git_directory = git_absolute_path(&output.stdout)?;
    let directory = git_directory.join("git-khronos-recovery");
    validate_recovery_directory(&directory)?;
    Ok(directory)
}

fn validate_recovery_directory(directory: &Path) -> Result<(), AppError> {
    match fs::symlink_metadata(directory) {
        Ok(metadata) if metadata.is_dir() && !metadata.is_symlink() => Ok(()),
        Ok(_) => Err(AppError::new(
            "invalidRecoveryPath",
            "The recovery directory must be an ordinary directory, not a symbolic link.",
            Some("Preserve the recovery data and inspect the Git directory before retrying."),
        )),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(io_error(error)),
    }
}

fn recovery_file_exists(file: &Path) -> Result<bool, AppError> {
    match fs::symlink_metadata(file) {
        Ok(metadata) if metadata.is_file() && !metadata.is_symlink() => Ok(true),
        Ok(_) => Err(AppError::new(
            "invalidRecoveryPath",
            "Recovery patches and markers must be ordinary files, not symbolic links.",
            Some("Preserve the recovery data and inspect the Git directory before retrying."),
        )),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(io_error(error)),
    }
}

fn require_recovery_file(file: &Path) -> Result<(), AppError> {
    if !recovery_file_exists(file)? {
        return Err(missing_recovery_file());
    }
    Ok(())
}

fn missing_recovery_file() -> AppError {
    AppError::new(
        "discardRecoveryMissing",
        "The recovery file is no longer available.",
        Some("Refresh discarded-change recovery and inspect the Git directory."),
    )
}

fn changed_recovery_capture() -> AppError {
    AppError::new(
        "discardRecoveryChanged",
        "The saved recovery capture changed after it was reviewed.",
        Some("Nothing was changed. Refresh discarded-change recovery and review it again."),
    )
}

fn changed_recovery_state() -> AppError {
    AppError::new(
        "discardRecoveryStateChanged",
        "The recovery state cannot be matched to this saved capture.",
        Some(
            "Preserve the recovery files and inspect the working tree and Git directory before continuing.",
        ),
    )
}

fn open_recovery_capture(capture: &Path) -> Result<fs::File, AppError> {
    require_recovery_file(capture)?;
    #[cfg(unix)]
    let file = {
        use rustix::fs::{Mode, OFlags, open};
        let descriptor = open(
            capture,
            OFlags::RDONLY | OFlags::NONBLOCK | OFlags::NOFOLLOW | OFlags::CLOEXEC,
            Mode::empty(),
        )
        .map_err(|error| {
            if error == rustix::io::Errno::NOENT {
                missing_recovery_file()
            } else if error == rustix::io::Errno::LOOP {
                changed_recovery_capture()
            } else {
                io_error(error.into())
            }
        })?;
        fs::File::from(descriptor)
    };
    #[cfg(windows)]
    let file = {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
        OpenOptions::new()
            .read(true)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(capture)
            .map_err(|error| {
                if error.kind() == std::io::ErrorKind::NotFound {
                    missing_recovery_file()
                } else {
                    io_error(error)
                }
            })?
    };
    #[cfg(not(any(unix, windows)))]
    let file = fs::File::open(capture).map_err(io_error)?;
    let metadata = file.metadata().map_err(io_error)?;
    if !metadata.is_file() || repository_files::is_link_or_reparse_point(&metadata) {
        return Err(changed_recovery_capture());
    }
    Ok(file)
}

struct RecoverySnapshot {
    file: fs::File,
    content_sha256: String,
}

fn copy_recovery_content(
    source: &mut fs::File,
    destination: &mut impl Write,
    expected_size: u64,
    limit: Option<u64>,
) -> Result<String, AppError> {
    let mut hasher = gix::hash::hasher(gix::hash::Kind::Sha256);
    let mut size = 0u64;
    let mut buffer = [0u8; 64 * 1024];
    loop {
        if git_cancellation::current().is_some_and(|token| token.is_cancelled()) {
            return Err(operation_cancelled());
        }
        if git_cancellation::deadline()
            .is_some_and(|deadline| std::time::Instant::now() >= deadline)
        {
            return Err(AppError::new(
                "gitInspectionTimeout",
                "Git state inspection exceeded its time limit.",
                Some("Refresh discarded-change recovery before retrying."),
            ));
        }
        let count = source.read(&mut buffer).map_err(io_error)?;
        if count == 0 {
            break;
        }
        size = size
            .checked_add(count as u64)
            .ok_or_else(changed_recovery_capture)?;
        if size > expected_size || limit.is_some_and(|limit| size > limit) {
            return Err(changed_recovery_capture());
        }
        hasher.update(&buffer[..count]);
        destination.write_all(&buffer[..count]).map_err(io_error)?;
    }
    if size != expected_size {
        return Err(changed_recovery_capture());
    }
    hasher
        .try_finalize()
        .map(|hash| hash.to_string())
        .map_err(|_| {
            AppError::new(
                "discardRecoveryUnavailable",
                "The recovery capture could not be fingerprinted.",
                Some("Preserve the capture and inspect the Git directory before retrying."),
            )
        })
}

fn recovery_content_fingerprint(capture: &Path) -> Result<String, AppError> {
    let mut source = open_recovery_capture(capture)?;
    let size = source.metadata().map_err(io_error)?.len();
    copy_recovery_content(&mut source, &mut std::io::sink(), size, None)
}

fn private_recovery_snapshot_file(path: &Path) -> Result<fs::File, AppError> {
    let mut options = OpenOptions::new();
    options.read(true).write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_FLAG_DELETE_ON_CLOSE: u32 = 0x0400_0000;
        options
            .share_mode(0)
            .custom_flags(FILE_FLAG_DELETE_ON_CLOSE);
    }
    let file = options.open(path).map_err(io_error)?;
    #[cfg(unix)]
    fs::remove_file(path).map_err(io_error)?;
    #[cfg(not(any(unix, windows)))]
    {
        drop(file);
        fs::remove_file(path).map_err(io_error)?;
        return Err(AppError::new(
            "discardRecoveryUnavailable",
            "Private temporary recovery storage is not supported on this platform.",
            None,
        ));
    }
    #[cfg(any(unix, windows))]
    Ok(file)
}

impl RecoverySnapshot {
    fn capture(capture: &Path, limit: Option<u64>) -> Result<Self, AppError> {
        let mut source = open_recovery_capture(capture)?;
        let expected_size = source.metadata().map_err(io_error)?.len();
        if limit.is_some_and(|limit| expected_size > limit) {
            return Err(AppError::new(
                "discardRecoveryPathsUnavailable",
                "This capture is too large to inspect its file list.",
                Some("Review the saved patch in the Git directory before recovering it."),
            ));
        }
        let mut random = [0; 16];
        getrandom::fill(&mut random).map_err(|_| {
            AppError::new(
                "discardRecoveryUnavailable",
                "Could not allocate private recovery inspection storage.",
                None,
            )
        })?;
        let suffix: String = random.iter().map(|byte| format!("{byte:02x}")).collect();
        let temporary = std::env::temp_dir().join(format!("git-khronos-discard-{suffix}"));
        let mut snapshot = Self {
            file: private_recovery_snapshot_file(&temporary)?,
            content_sha256: String::new(),
        };
        snapshot.content_sha256 =
            copy_recovery_content(&mut source, &mut snapshot.file, expected_size, limit)?;
        Ok(snapshot)
    }

    fn run_git(
        &mut self,
        path: &Path,
        args: &[&str],
        stdout_limit: Option<usize>,
    ) -> Result<(Output, bool), AppError> {
        self.file.seek(SeekFrom::Start(0)).map_err(io_error)?;
        #[cfg(target_os = "linux")]
        let input = fs::File::open(descriptor_path(&self.file)).map_err(io_error)?;
        #[cfg(not(target_os = "linux"))]
        let input = self.file.try_clone().map_err(io_error)?;
        let mut command = git_in(Path::new("."));
        command
            .current_dir(path)
            .args(args)
            .arg("-")
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GIT_OPTIONAL_LOCKS", "0")
            .env("LC_ALL", "C")
            .stdin(Stdio::from(input))
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(target_os = "linux")]
        restrict_git_to_read_only(&mut command)?;
        configure_process_tree(&mut command);
        run_cancellable_command_with_stdout_limit(
            command,
            &CancellationToken::default(),
            stdout_limit,
        )
    }
}

fn remove_recovery_file(file: &Path) -> Result<(), AppError> {
    fs::remove_file(file).map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            missing_recovery_file()
        } else {
            io_error(error)
        }
    })
}

pub(super) fn io_error(error: std::io::Error) -> AppError {
    AppError::new(
        "discardRecoveryUnavailable",
        format!("Could not access recovery data: {error}"),
        Some(
            "Check available disk space and repository permissions. Recovery data is kept in the Git directory.",
        ),
    )
}

fn capture_publish_error(error: std::io::Error) -> AppError {
    AppError::new(
        "discardRecoveryUnavailable",
        format!("Could not safely publish the recovery capture: {error}"),
        Some(
            "This action did not change working files. Check permissions and filesystem support for no-replace renames or hard links.",
        ),
    )
}

fn require_capture_fingerprint(capture: &Path, expected: &str) -> Result<(), AppError> {
    if recovery_content_fingerprint(capture)? != expected {
        return Err(changed_recovery_capture());
    }
    Ok(())
}

fn sync_recovery_directory(directory: &Path) -> Result<(), AppError> {
    #[cfg(unix)]
    fs::File::open(directory)
        .and_then(|directory| directory.sync_all())
        .map_err(io_error)?;
    #[cfg(not(unix))]
    let _ = directory;
    Ok(())
}

fn publish_recovery_file(pending: &Path, destination: &Path) -> std::io::Result<()> {
    #[cfg(target_os = "linux")]
    {
        use rustix::fs::{CWD, RenameFlags, renameat_with};
        renameat_with(CWD, pending, CWD, destination, RenameFlags::NOREPLACE).map_err(Into::into)
    }
    #[cfg(not(target_os = "linux"))]
    {
        fs::hard_link(pending, destination)?;
        fs::remove_file(pending)
    }
}

fn save_discard_capture(
    directory: &Path,
    id: &str,
    write_contents: impl FnOnce(&mut fs::File) -> Result<(), AppError>,
    before_publish: impl FnOnce(&Path),
) -> Result<PathBuf, AppError> {
    let pending = directory.join(format!("{id}.pending"));
    let capture = directory.join(format!("{id}.patch"));
    let marker = directory.join(format!("{id}.restored"));
    if recovery_file_exists(&marker)?
        || recovery_file_exists(&recovery_binding_file(&marker))?
        || recovery_file_exists(&marker.with_extension("restored.pending"))?
    {
        return Err(changed_recovery_capture());
    }
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&pending).map_err(io_error)?;
    write_contents(&mut file)?;
    file.sync_all().map_err(io_error)?;
    drop(file);
    before_publish(&pending);
    publish_recovery_file(&pending, &capture).map_err(capture_publish_error)?;
    sync_recovery_directory(directory)?;
    Ok(capture)
}

fn next_discard_capture_id() -> Result<String, AppError> {
    Ok(format!(
        "{:020}-{}",
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|_| AppError::new("invalidSystemClock", "The system clock is invalid.", None))?
            .as_nanos(),
        std::process::id()
    ))
}

fn save_snapshot_capture(
    directory: &Path,
    id: &str,
    snapshot: &mut RecoverySnapshot,
) -> Result<PathBuf, AppError> {
    snapshot.file.seek(SeekFrom::Start(0)).map_err(io_error)?;
    let size = snapshot.file.metadata().map_err(io_error)?.len();
    let fingerprint = snapshot.content_sha256.clone();
    save_discard_capture(
        directory,
        id,
        |file| {
            if copy_recovery_content(&mut snapshot.file, file, size, None)? != fingerprint {
                return Err(changed_recovery_capture());
            }
            Ok(())
        },
        |_| {},
    )
}

fn copy_regular_snapshot(
    data: &str,
    max_bytes: u64,
    writer: &mut impl std::io::Write,
) -> Result<(), AppError> {
    let max_encoded = usize::try_from(max_bytes)
        .ok()
        .and_then(|max| base64::encoded_len(max, true));
    if !max_encoded.is_some_and(|max| data.len() <= max) {
        return Err(changed_recovery_capture());
    }
    let decoded = base64::read::DecoderReader::new(data.as_bytes(), &BASE64);
    let mut bounded = std::io::Read::take(decoded, max_bytes.saturating_add(1));
    let copied = std::io::copy(&mut bounded, writer).map_err(|error| {
        if error.kind() == std::io::ErrorKind::InvalidData {
            changed_recovery_capture()
        } else {
            io_error(error)
        }
    })?;
    if copied > max_bytes {
        return Err(changed_recovery_capture());
    }
    Ok(())
}

fn valid_regular_snapshot(data: &str, max_bytes: u64) -> bool {
    copy_regular_snapshot(data, max_bytes, &mut std::io::sink()).is_ok()
}

fn read_guarded_header(reader: &mut impl std::io::Read) -> Result<Vec<GuardedChange>, AppError> {
    let mut prefix = [0; GUARDED_CAPTURE_PREFIX.len()];
    reader
        .read_exact(&mut prefix)
        .map_err(|_| changed_recovery_capture())?;
    let encoding = if prefix == GUARDED_CAPTURE_PREFIX.as_bytes() {
        GuardedHeaderEncoding::Legacy
    } else if prefix == COMPACT_GUARDED_CAPTURE_PREFIX.as_bytes() {
        GuardedHeaderEncoding::Compact
    } else {
        return Err(unsafe_discard(
            "This recovery capture format cannot be applied safely by this version of the application.",
        ));
    };
    let mut header = Vec::new();
    let limited = std::io::Read::take(reader, encoding.limit() - prefix.len() as u64);
    BufReader::new(limited)
        .read_until(b'\n', &mut header)
        .map_err(io_error)?;
    let line = header
        .strip_suffix(b"\n")
        .ok_or_else(changed_recovery_capture)?;
    let parsed = match encoding {
        GuardedHeaderEncoding::Legacy => {
            let decoded = BASE64
                .decode(line)
                .map_err(|_| changed_recovery_capture())?;
            drop(header);
            serde_json::from_slice(&decoded)
        }
        GuardedHeaderEncoding::Compact => serde_json::from_slice(line),
    };
    parsed.map_err(|_| changed_recovery_capture())
}

fn guarded_capture(
    path: &Path,
    snapshot: &mut RecoverySnapshot,
) -> Result<Vec<GuardedChange>, AppError> {
    snapshot.file.seek(SeekFrom::Start(0)).map_err(io_error)?;
    let changes = read_guarded_header(&mut snapshot.file)?;
    if changes.is_empty() {
        return Err(changed_recovery_capture());
    }
    let mut names = HashSet::new();
    for change in &changes {
        let supported = guarded_leaf(&change.path)
            || (cfg!(target_arch = "x86_64")
                && change.path.split('/').all(guarded_leaf)
                && supported_nested_capture_states(&change.before, &change.after));
        if !supported || !names.insert(&change.path) {
            return Err(unsafe_discard(
                "The recovery capture contains paths that cannot be changed safely.",
            ));
        }
        for state in [&change.before, &change.after] {
            match state {
                GuardedFile::Missing => {}
                GuardedFile::Regular { data, mode } => {
                    if *mode > 0o777 || !valid_regular_snapshot(data, MAX_GUARDED_FILE_BYTES) {
                        return Err(changed_recovery_capture());
                    }
                }
                GuardedFile::Symlink { target } => {
                    let target = BASE64
                        .decode(target)
                        .map_err(|_| changed_recovery_capture())?;
                    if target.is_empty() || target.contains(&0) {
                        return Err(changed_recovery_capture());
                    }
                }
            }
        }
    }
    let (output, truncated) = snapshot.run_git(
        path,
        &["apply", "--numstat", "-z"],
        Some(MAX_RECOVERY_PATH_REPORT_BYTES),
    )?;
    ensure_success("inspect discarded-change paths", &output)?;
    if truncated || !output.stdout.ends_with(&[0]) {
        return Err(unsafe_discard(
            "The recovery capture's complete file list could not be verified.",
        ));
    }
    let mut listed = Vec::new();
    for record in output
        .stdout
        .split(|byte| *byte == 0)
        .filter(|r| !r.is_empty())
    {
        let fields = record.splitn(3, |byte| *byte == b'\t').collect::<Vec<_>>();
        if fields.len() != 3 || fields[2].is_empty() {
            return Err(changed_recovery_capture());
        }
        listed.push(fields[2]);
    }
    if listed.len() != changes.len()
        || listed
            .iter()
            .zip(&changes)
            .any(|(listed, change)| *listed != change.path.as_bytes())
    {
        return Err(changed_recovery_capture());
    }
    Ok(changes)
}

#[cfg(target_os = "linux")]
enum DiscardMove {
    Retain,
    Publish,
}

// Only the dedicated rename thread receives the narrower filesystem policy.
#[cfg(target_os = "linux")]
fn confined_discard_rename(
    boundary: &DiscardBoundary,
    working: (&fs::File, &str),
    saved: (&fs::File, &str),
    direction: DiscardMove,
) -> std::io::Result<()> {
    let (from, to) = match direction {
        DiscardMove::Retain => (working, saved),
        DiscardMove::Publish => (saved, working),
    };
    confined_rename(
        &boundary.root,
        boundary
            .external
            .then_some((saved.0, &boundary.git_directory)),
        from,
        to,
    )
}

#[cfg(target_os = "linux")]
#[cfg_attr(
    target_arch = "x86_64",
    expect(unsafe_code, reason = "confine the rename thread with Landlock")
)]
fn confined_rename(
    root: &fs::File,
    external: Option<(&fs::File, &fs::File)>,
    from: (&fs::File, &str),
    to: (&fs::File, &str),
) -> std::io::Result<()> {
    use rustix::fs::{RenameFlags, renameat_with};
    #[cfg(target_arch = "x86_64")]
    {
        std::thread::scope(|scope| {
            std::thread::Builder::new()
                .spawn_scoped(scope, || {
                    use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
                    unsafe extern "C" {
                        fn syscall(number: std::ffi::c_long, ...) -> std::ffi::c_long;
                        fn prctl(option: std::ffi::c_int, ...) -> std::ffi::c_int;
                    }
                    #[repr(C, packed)]
                    struct PathBeneath {
                        allowed_access: u64,
                        parent_fd: i32,
                    }
                    // Handle ABI 3 write rights; grant only regular/link moves.
                    const HANDLED: u64 = (1 << 1) | (((1 << 15) - 1) & !((1 << 4) - 1));
                    const RENAME: u64 = (1 << 5) | (1 << 8) | (1 << 12) | (1 << 13);
                    if unsafe { prctl(38, 1usize, 0usize, 0usize, 0usize) } != 0 {
                        return Err(std::io::Error::last_os_error());
                    }
                    let restrict = |extra: Option<&fs::File>| -> std::io::Result<()> {
                        let raw =
                            unsafe { syscall(444, &HANDLED as *const u64, size_of::<u64>(), 0u32) };
                        if raw < 0 {
                            return Err(std::io::Error::last_os_error());
                        }
                        let ruleset = unsafe { OwnedFd::from_raw_fd(raw as i32) };
                        for directory in std::iter::once(root).chain(extra) {
                            let rule = PathBeneath {
                                allowed_access: RENAME,
                                parent_fd: directory.as_raw_fd(),
                            };
                            if unsafe {
                                syscall(
                                    445,
                                    ruleset.as_raw_fd(),
                                    1u32,
                                    &rule as *const PathBeneath,
                                    0u32,
                                )
                            } != 0
                            {
                                return Err(std::io::Error::last_os_error());
                            }
                        }
                        if unsafe { syscall(446, ruleset.as_raw_fd(), 0u32) } != 0 {
                            return Err(std::io::Error::last_os_error());
                        }
                        Ok(())
                    };
                    // The intersection permits external renames only in the held
                    // recovery directory while it remains under the owning Git dir.
                    restrict(external.map(|v| v.0))?;
                    if let Some((_, git_dir)) = external {
                        restrict(Some(git_dir))?;
                    }
                    renameat_with(from.0, from.1, to.0, to.1, RenameFlags::NOREPLACE)
                        .map_err(Into::into)
                })?
                .join()
                .map_err(|_| std::io::Error::other("The confined discard worker failed."))?
        })
    }
    #[cfg(not(target_arch = "x86_64"))]
    {
        let _ = (root, external, from, to);
        Err(std::io::Error::new(
            std::io::ErrorKind::Unsupported,
            "Confined discard is unavailable on this architecture.",
        ))
    }
}

#[cfg(target_os = "linux")]
fn write_guarded_file(
    boundary: &DiscardBoundary,
    parent: &fs::File,
    recovery: &fs::File,
    capture_id: &str,
    name: &str,
    state: &GuardedFile,
) -> Result<(), AppError> {
    use rustix::fs::{Mode, OFlags, openat, symlinkat};
    use std::os::unix::ffi::OsStringExt;
    use std::os::unix::fs::PermissionsExt;

    if matches!(state, GuardedFile::Missing) {
        return Ok(());
    }
    let mut random = [0u8; 16];
    getrandom::fill(&mut random)
        .map_err(|_| unsafe_discard("A private replacement name could not be allocated."))?;
    let suffix: String = random.iter().map(|byte| format!("{byte:02x}")).collect();
    let temporary = format!("{capture_id}.original-{suffix}");
    match state {
        GuardedFile::Regular { data, mode } => {
            let mut file = fs::File::from(
                openat(
                    recovery,
                    temporary.as_str(),
                    OFlags::WRONLY
                        | OFlags::CREATE
                        | OFlags::EXCL
                        | OFlags::NOFOLLOW
                        | OFlags::CLOEXEC,
                    Mode::from_bits_truncate(0o600),
                )
                .map_err(|error| {
                    unsafe_discard(&format!("A replacement file could not be created: {error}"))
                })?,
            );
            // Decode directly into the private replacement. Publishing it is
            // still conditional on a successful write, sync, and guarded rename.
            copy_regular_snapshot(data, MAX_GUARDED_FILE_BYTES, &mut file)?;
            file.set_permissions(fs::Permissions::from_mode(*mode))
                .and_then(|_| file.sync_all())
                .map_err(io_error)?;
        }
        GuardedFile::Symlink { target } => {
            let target = std::ffi::OsString::from_vec(
                BASE64
                    .decode(target)
                    .map_err(|_| changed_recovery_capture())?,
            );
            symlinkat(&target, recovery, temporary.as_str()).map_err(|error| {
                unsafe_discard(&format!("A replacement link could not be created: {error}"))
            })?;
        }
        GuardedFile::Missing => unreachable!(),
    }
    recovery.sync_all().map_err(io_error)?;
    confined_discard_rename(
        boundary,
        (parent, name),
        (recovery, &temporary),
        DiscardMove::Publish,
    )
    .map_err(|error| {
        unsafe_discard(&format!("The selected file could not be replaced: {error}"))
    })?;
    Ok(())
}

#[cfg(target_os = "linux")]
fn apply_guarded_changes(
    boundary: &DiscardBoundary,
    recovery: &fs::File,
    capture_id: &str,
    changes: &[GuardedChange],
    reverse: bool,
    check: bool,
    mut before_mutation: impl FnMut(&str),
) -> Result<(), AppError> {
    let root = &boundary.root;
    for change in changes {
        let (source, target) = if reverse {
            (&change.before, &change.after)
        } else {
            (&change.after, &change.before)
        };
        let current = read_guarded_file(root, &change.path)?;
        if current != *source && current != *target {
            return Err(unsafe_discard(
                "A working file changed after the capture was reviewed.",
            ));
        }
    }
    if check {
        return Ok(());
    }
    for change in changes {
        if git_cancellation::current().is_some_and(|token| token.is_cancelled()) {
            return Err(operation_cancelled());
        }
        let (source, target) = if reverse {
            (&change.before, &change.after)
        } else {
            (&change.after, &change.before)
        };
        let (parent, leaf) = discard_parent(root, &change.path)?;
        let current = read_guarded_file(&parent, leaf)?;
        if current == *target {
            continue;
        }
        if current != *source {
            return Err(unsafe_discard(
                "A working file changed during the operation.",
            ));
        }
        before_mutation(&change.path);
        let displaced = if !matches!(source, GuardedFile::Missing) {
            let mut random = [0u8; 16];
            getrandom::fill(&mut random)
                .map_err(|_| unsafe_discard("A recovery object name could not be allocated."))?;
            let suffix: String = random.iter().map(|byte| format!("{byte:02x}")).collect();
            let name = format!("{capture_id}.original-{suffix}");
            confined_discard_rename(
                boundary,
                (&parent, leaf),
                (recovery, &name),
                DiscardMove::Retain,
            )
            .map_err(|error| {
                unsafe_discard(&format!(
                    "The original file could not be retained safely: {error}"
                ))
            })?;
            parent.sync_all().map_err(io_error)?;
            recovery.sync_all().map_err(io_error)?;
            if !read_guarded_file(recovery, &name).is_ok_and(|state| state == *source) {
                let _ = confined_discard_rename(
                    boundary,
                    (&parent, leaf),
                    (recovery, &name),
                    DiscardMove::Publish,
                );
                return Err(unsafe_discard(
                    "A working file changed while its original was being preserved.",
                ));
            }
            Some(name)
        } else {
            None
        };
        if let Err(error) =
            write_guarded_file(boundary, &parent, recovery, capture_id, leaf, target)
        {
            if let Some(displaced) = &displaced {
                let _ = confined_discard_rename(
                    boundary,
                    (&parent, leaf),
                    (recovery, displaced),
                    DiscardMove::Publish,
                );
            }
            return Err(error);
        }
        parent.sync_all().map_err(io_error)?;
        if read_guarded_file(root, &change.path)? != *target {
            return Err(unsafe_discard("A working file changed during replacement."));
        }
    }
    Ok(())
}

fn discard_recovery_after_mutation(message: &str, error: AppError) -> AppError {
    AppError::new(
        "discardFailedWithRecovery",
        format!("{message}: {}", error.message),
        Some(
            "The working tree may already have changed. Inspect it and the saved recovery captures before retrying.",
        ),
    )
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum DiscardStep {
    BeforePublish,
    AfterCheck,
    BeforeApply,
    BeforeMutation,
}

pub fn execute_discard(path: &Path, plan: &DiscardPlan) -> Result<String, AppError> {
    execute_discard_with_hook(path, plan, |_, _| {})
}

fn execute_discard_with_hook(
    path: &Path,
    plan: &DiscardPlan,
    hook: impl FnMut(DiscardStep, &Path),
) -> Result<String, AppError> {
    execute_discard_with_publication(path, plan, hook, || Ok(()))
}

fn execute_discard_with_publication(
    path: &Path,
    plan: &DiscardPlan,
    mut hook: impl FnMut(DiscardStep, &Path),
    publish: impl FnOnce() -> Result<(), AppError>,
) -> Result<String, AppError> {
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (path, plan, &mut hook, publish);
        return Err(unsafe_discard(
            "Safe discard is not yet available on this operating system.",
        ));
    }
    #[cfg(target_os = "linux")]
    {
        if !plan.preview.blocked_paths.is_empty() {
            return Err(nested_discard_error(&plan.preview.blocked_paths));
        }
        let current = prepare_discard(path, plan.selected.clone())?;
        let rooted_path = plan.boundary.root_path();
        let path = rooted_path.as_path();
        if current.checkout != plan.checkout {
            return Err(AppError::new(
                "staleDiscard",
                "The checkout changed after the discard preview.",
                Some("Nothing was discarded. Review the file in the current checkout."),
            ));
        }
        if current.patch != plan.patch
            || (plan.selection_previews.is_empty() && current.mutation_patch != plan.mutation_patch)
            || current.index != plan.index
            || current.preview.paths != plan.preview.paths
            || current.preview.skipped_paths != plan.preview.skipped_paths
            || current.preview.blocked_paths != plan.preview.blocked_paths
            || current.preview.oversized_paths != plan.preview.oversized_paths
            || current.boundary.external != plan.boundary.external
            || !layout::same_directory(&current.boundary.root, &plan.boundary.root)?
            || !layout::same_directory(
                &current.boundary.git_directory,
                &plan.boundary.git_directory,
            )?
        {
            return Err(AppError::new(
                "staleDiscard",
                "Files or the index changed after the discard preview.",
                Some("Nothing was discarded. Review a new preview before continuing."),
            ));
        }
        drop(current);
        for (file, preview) in &plan.selection_previews {
            safe_selection_patch(path, file, Some(preview))?;
        }
        let (directory_guard, directory) = plan.boundary.recovery_directory(true)?;
        let id = next_discard_capture_id()?;
        let capture = save_discard_capture(
            &directory,
            &id,
            |file| file.write_all(&plan.mutation_patch).map_err(io_error),
            |pending| hook(DiscardStep::BeforePublish, pending),
        )?;
        let mut snapshot = RecoverySnapshot::capture(&capture, None)?;
        let fingerprint = discard_plan_fingerprint(plan)?;
        verify_capture_fingerprint(&snapshot, Some(&fingerprint))?;
        let changes = guarded_capture(path, &mut snapshot)?;
        apply_guarded_changes(
            &plan.boundary,
            &directory_guard,
            &id,
            &changes,
            true,
            true,
            |_| {},
        )?;
        hook(DiscardStep::AfterCheck, &capture);
        require_capture_fingerprint(&capture, &fingerprint)?;

        // Keep an independent durable copy until both the mutation and the
        // original capture have been checked, including after cancellation.
        let backup_id = format!("{id}-1");
        let backup = save_discard_capture(
            &directory,
            &backup_id,
            |file| file.write_all(&plan.mutation_patch).map_err(io_error),
            |_| {},
        )?;
        require_capture_fingerprint(&capture, &fingerprint)?;
        require_capture_fingerprint(&backup, &fingerprint)?;
        hook(DiscardStep::BeforeApply, &capture);
        publish()?;
        apply_guarded_changes(
        &plan.boundary,
        &directory_guard,
        &id,
        &changes,
        true,
        false,
        |file| hook(DiscardStep::BeforeMutation, Path::new(file)),
    )
    .map_err(|error| {
        AppError::new(
            "discardFailedWithRecovery",
            error.message,
            Some("Discard may have partially changed files. Inspect the working tree and discarded-change recovery before retrying."),
        )
    })?;
        require_capture_fingerprint(&capture, &fingerprint).map_err(|error| {
            discard_recovery_after_mutation(
                "Changes were discarded, but the original recovery capture could not be verified",
                error,
            )
        })?;
        require_capture_fingerprint(&backup, &fingerprint)
        .and_then(|_| remove_recovery_file(&backup))
        .map_err(|error| {
            discard_recovery_after_mutation(
                "Changes were discarded, but the extra recovery capture could not be safely released",
                error,
            )
        })?;
        Ok(id)
    }
}

pub fn stash_reviewed_hunk(
    path: &Path,
    file: &str,
    hunk_index: usize,
    expected_patch: &str,
    expected_head: &str,
    expected_branch: Option<&str>,
) -> Result<(), AppError> {
    stash_reviewed_hunks(
        path,
        &[StashHunkSelection {
            file,
            hunk_indices: &[hunk_index],
            expected_patch,
        }],
        expected_head,
        expected_branch,
    )
}

pub struct StashHunkSelection<'a> {
    pub file: &'a str,
    pub hunk_indices: &'a [usize],
    pub expected_patch: &'a str,
}

#[cfg(target_os = "linux")]
fn selected_stash_hunks<'a>(
    patch: &'a str,
    indices: &[usize],
) -> Result<(&'a str, Vec<&'a str>), AppError> {
    let mut offset = 0;
    let starts = patch
        .split_inclusive('\n')
        .filter_map(|line| {
            let start = offset;
            offset += line.len();
            line.starts_with("@@ ").then_some(start)
        })
        .collect::<Vec<_>>();
    let first = *starts.first().ok_or_else(|| {
        AppError::new(
            "missingDiffHunk",
            "That file has no selectable text hunk.",
            None,
        )
    })?;
    let mut ordered = indices.to_vec();
    ordered.sort_unstable();
    if ordered.is_empty() || ordered.windows(2).any(|window| window[0] == window[1]) {
        return Err(AppError::new(
            "invalidStashHunkSelection",
            "Choose distinct hunks in each selected file.",
            None,
        ));
    }
    let hunks = ordered
        .into_iter()
        .map(|index| {
            let start = starts.get(index).copied().ok_or_else(|| {
                AppError::new("staleDiffHunk", "A reviewed hunk no longer exists.", None)
            })?;
            let end = starts.get(index + 1).copied().unwrap_or(patch.len());
            Ok(&patch[start..end])
        })
        .collect::<Result<Vec<_>, AppError>>()?;
    Ok((&patch[..first], hunks))
}

pub fn stash_reviewed_hunks(
    path: &Path,
    selections: &[StashHunkSelection<'_>],
    expected_head: &str,
    expected_branch: Option<&str>,
) -> Result<(), AppError> {
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (path, selections, expected_head, expected_branch);
        Err(unsafe_discard(
            "Stashing individual hunks is not available on this operating system.",
        ))
    }
    #[cfg(target_os = "linux")]
    {
        let stale_checkout = || {
            AppError::new(
                "staleStashCheckout",
                "The checkout changed after this hunk was reviewed.",
                Some("Open a new diff in the current checkout."),
            )
        };
        validate_commit_oid(expected_head)?;
        let mut files = HashSet::new();
        let mut hunk_count = 0usize;
        let mut diff_bytes = 0usize;
        if selections.is_empty()
            || selections.len() > 32
            || selections.iter().any(|selection| {
                hunk_count = hunk_count.saturating_add(selection.hunk_indices.len());
                diff_bytes = diff_bytes.saturating_add(selection.expected_patch.len());
                !files.insert(selection.file)
                    || selection.hunk_indices.is_empty()
                    || hunk_count > 128
                    || diff_bytes > 16 * 1024 * 1024
            })
        {
            return Err(AppError::new(
                "invalidStashHunkSelection",
                "Choose a bounded, nonempty set of reviewed files and hunks.",
                None,
            ));
        }
        if !cfg!(target_arch = "x86_64")
            && selections
                .iter()
                .any(|selection| !guarded_leaf(selection.file))
        {
            return Err(unsafe_discard(
                "Stashing a hunk in a subdirectory requires the guarded x86-64 worktree writer.",
            ));
        }
        let mut plan = prepare_discard(
            path,
            Some(
                selections
                    .iter()
                    .map(|selection| selection.file.to_owned())
                    .collect(),
            ),
        )?;
        let branch = expected_branch
            .map_or_else(Vec::new, |name| format!("refs/heads/{name}\n").into_bytes());
        if plan.checkout != (branch, format!("{expected_head}\n").into_bytes()) {
            return Err(stale_checkout());
        }
        if plan.preview.untracked != 0
            || plan.preview.paths.len() != files.len()
            || plan
                .preview
                .paths
                .iter()
                .any(|file| !files.contains(file.as_str()))
        {
            return Err(unsafe_discard(
                "Every selected hunk must identify an eligible tracked file.",
            ));
        }

        let rooted = plan.boundary.root_path();
        let mut selected_patch = String::new();
        let mut changes = Vec::with_capacity(selections.len());
        for selection in selections {
            let file = selection.file;
            let patch = safe_selection_patch(&rooted, file, Some(selection.expected_patch))?;
            let (header, hunks) = selected_stash_hunks(&patch, selection.hunk_indices)?;
            if header
                .lines()
                .any(|line| line.starts_with("old mode ") || line.starts_with("new mode "))
            {
                return Err(AppError::new(
                    "stashHunkModeChanged",
                    "A hunk cannot be stashed separately from a file mode change.",
                    Some("Stash the entire file instead."),
                ));
            }
            let staged = inspect_git(
                &rooted,
                &[
                    "--no-replace-objects",
                    "--literal-pathspecs",
                    "diff",
                    "--cached",
                    "--quiet",
                    "--no-renames",
                    "--no-ext-diff",
                    "--no-textconv",
                    expected_head,
                    "--",
                    file,
                ],
            )?;
            if staged.status.code() == Some(1) {
                return Err(AppError::new(
                    "stashHunkHasStagedChanges",
                    "A selected file also has staged changes.",
                    Some("Unstage the file or stash the entire file instead."),
                ));
            }
            ensure_success("check the hunk against the committed file", &staged)?;
            let before = read_guarded_file(&plan.boundary.root, file)?;
            let after = reverse_text_hunks(&before, &hunks)?;
            changes.push(GuardedChange {
                path: file.to_owned(),
                before,
                after,
            });
            selected_patch.push_str(header);
            for hunk in hunks {
                selected_patch.push_str(hunk);
            }
            plan.selection_previews.push((file.to_owned(), patch));
        }
        plan.mutation_patch = encode_guarded_capture(&changes, selected_patch.as_bytes())?;

        let scratch = isolated_git::IsolatedGit::new("stash-hunk").map_err(io_error)?;
        let index = scratch.path().join("index");
        let git_dir = descriptor_path(&plan.boundary.git_directory);
        let git = |args: &[&str], input: &[u8], action: &str| {
            let mut command = vec![
                "--no-replace-objects",
                "-c",
                "core.splitIndex=false",
                "-c",
                "core.sparseCheckout=false",
                "-c",
                "index.sparse=false",
                "-c",
                "apply.ignoreWhitespace=no",
            ];
            command.extend_from_slice(args);
            let output = run_git_with_input_environment(
                &rooted,
                &command,
                input,
                &[
                    ("GIT_INDEX_FILE", index.as_os_str()),
                    ("GIT_DIR", git_dir.as_os_str()),
                    ("GIT_WORK_TREE", rooted.as_os_str()),
                    ("GIT_NO_LAZY_FETCH", std::ffi::OsStr::new("1")),
                    ("GIT_ALLOW_PROTOCOL", std::ffi::OsStr::new("")),
                ],
            )?;
            ensure_success(action, &output)?;
            Ok::<_, AppError>(String::from_utf8_lossy(&output.stdout).trim().to_owned())
        };
        // A stash's second parent records the staged tree, which is unchanged
        // for this operation. The private index starts from HEAD, not the live index.
        git(
            &["read-tree", expected_head],
            &[],
            "prepare the hunk stash index",
        )?;
        let index_tree = git(&["write-tree"], &[], "write the hunk stash base tree")?;
        git(
            &["apply", "--cached", "--whitespace=nowarn", "-"],
            selected_patch.as_bytes(),
            "apply the reviewed hunks to the private stash index",
        )?;
        let worktree = git(&["write-tree"], &[], "write the selected hunk tree")?;
        if worktree == index_tree {
            return Err(AppError::new(
                "emptyStashSelection",
                "The selected hunk has no changes to stash.",
                None,
            ));
        }
        let message = if hunk_count == 1 {
            format!("Stash hunk: {}", selections[0].file)
        } else {
            format!("Stash {hunk_count} hunks from {} files", selections.len())
        };
        let index_commit = git(
            &[
                "commit-tree",
                &index_tree,
                "--no-gpg-sign",
                "-p",
                expected_head,
                "-m",
                "Index unchanged",
            ],
            &[],
            "create the hunk stash index commit",
        )?;
        let stash = git(
            &[
                "commit-tree",
                &worktree,
                "--no-gpg-sign",
                "-p",
                expected_head,
                "-p",
                &index_commit,
                "-m",
                &message,
            ],
            &[],
            "create the hunk stash commit",
        )?;
        let validate = || {
            let index = inspect_git(&rooted, &["ls-files", "--stage", "-z"])?;
            ensure_success("recheck the index before removing the hunk", &index)?;
            if discard_checkout(&rooted)? != plan.checkout {
                return Err(stale_checkout());
            }
            if index.stdout != plan.index {
                return Err(AppError::new(
                    "staleStashIndex",
                    "The index changed while saving this hunk.",
                    None,
                ));
            }
            for (file, patch) in &plan.selection_previews {
                safe_selection_patch(&rooted, file, Some(patch))?;
            }
            Ok(())
        };
        let mut stored = false;
        let result = execute_discard_with_publication(
            path,
            &plan,
            |_, _| {},
            || {
                validate()?;
                git(
                    &["stash", "store", "-m", &message, &stash],
                    &[],
                    "store the selected hunk",
                )?;
                stored = true;
                validate()
            },
        );
        result.map(|_| ()).map_err(|error| {
            if stored {
                AppError::new(
                    "stashHunkSavedWithWarning",
                    format!("The selected changes were saved in Stashes, but working-file cleanup could not be confirmed: {}", error.message),
                    Some("Inspect the stash and the working file before retrying."),
                )
            } else {
                error
            }
        })
    }
}

fn validate_id(id: &str) -> Result<(), AppError> {
    if id.is_empty() || !id.bytes().all(|byte| byte.is_ascii_digit() || byte == b'-') {
        return Err(AppError::new(
            "invalidRecovery",
            "That recovery identifier is invalid.",
            None,
        ));
    }
    Ok(())
}

fn recovery_paths(
    path: &Path,
    capture: &mut RecoverySnapshot,
) -> Result<(Vec<String>, bool), AppError> {
    let (output, output_truncated) = capture.run_git(
        path,
        &["apply", "--numstat", "-z"],
        Some(MAX_RECOVERY_PATH_REPORT_BYTES),
    )?;
    if !output_truncated {
        ensure_success("inspect discarded-change paths", &output)?;
        if !output.stdout.ends_with(&[0]) {
            return Err(AppError::new(
                "discardRecoveryPathsUnavailable",
                "Git could not provide a complete file list for this capture.",
                Some("Inspect the saved patch in the Git directory before recovering it."),
            ));
        }
    }
    let mut paths = Vec::new();
    let mut paths_truncated = output_truncated;
    for record in output.stdout.split_inclusive(|byte| *byte == 0) {
        let Some(record) = record.strip_suffix(&[0]) else {
            break;
        };
        let fields = record.splitn(3, |byte| *byte == b'\t').collect::<Vec<_>>();
        if fields.len() != 3 || fields[2].is_empty() {
            return Err(AppError::new(
                "discardRecoveryPathsUnavailable",
                "Git returned an unsupported file list for this capture.",
                Some("Inspect the saved patch in the Git directory before recovering it."),
            ));
        }
        let file = std::str::from_utf8(fields[2]).map_err(|_| {
            AppError::new(
                "discardRecoveryPathsUnavailable",
                "This capture contains a file path that cannot be displayed.",
                Some("Inspect the saved patch in the Git directory before recovering it."),
            )
        })?;
        if paths.len() == MAX_RECOVERY_PATHS {
            paths_truncated = true;
            break;
        }
        paths.push(file.to_owned());
    }
    if paths.is_empty() {
        return Err(AppError::new(
            "discardRecoveryPathsUnavailable",
            "No file paths could be read from this capture.",
            Some("Inspect the saved patch in the Git directory before recovering it."),
        ));
    }
    Ok((paths, paths_truncated))
}

pub fn discarded_change_recoveries(path: &Path) -> Result<Vec<DiscardRecoveryInfo>, AppError> {
    let directory = recovery_directory(path)?;
    let entries = match fs::read_dir(&directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(io_error(error)),
    };
    let entries = entries.collect::<Result<Vec<_>, _>>().map_err(io_error)?;
    let retained_names = entries
        .iter()
        .filter_map(|entry| entry.file_name().into_string().ok())
        .collect::<Vec<_>>();
    let mut recoveries = Vec::new();
    for entry in entries {
        let name = entry.file_name();
        let Some(id) = name.to_str().and_then(|name| name.strip_suffix(".patch")) else {
            continue;
        };
        validate_id(id)?;
        require_recovery_file(&entry.path())?;
        let (inspection, content_sha256) = match RecoverySnapshot::capture(
            &entry.path(),
            Some(MAX_RECOVERY_PATCH_INSPECTION_BYTES),
        ) {
            Ok(mut snapshot) => {
                let digest = Some(snapshot.content_sha256.clone());
                (recovery_paths(path, &mut snapshot), digest)
            }
            Err(error) => (Err(error), None),
        };
        let (paths, paths_truncated, paths_error) = match inspection {
            Ok((paths, truncated)) => (paths, truncated, None),
            Err(error)
                if matches!(
                    error.kind.as_str(),
                    "operationCancelled" | "gitInspectionTimeout"
                ) =>
            {
                return Err(error);
            }
            Err(error) => {
                let message = [Some(error.message), error.hint]
                    .into_iter()
                    .flatten()
                    .collect::<Vec<_>>()
                    .join(" ");
                (Vec::new(), false, Some(message))
            }
        };
        let marker = directory.join(format!("{id}.restored"));
        let restored = recovery_file_exists(&marker)?;
        let (mut state_warning, state_blocked) =
            recovery_state_warning(&marker, restored, content_sha256.as_deref())?;
        if retained_names
            .iter()
            .any(|name| name.starts_with(&format!("{id}.original-")))
        {
            let warning = format!(
                "File objects are retained in the recovery directory as {id}.original-*; they may contain edits made by other processes. Inspect them before removing this capture: removal permanently deletes these objects."
            );
            state_warning = Some(match state_warning {
                Some(existing) => format!("{existing} {warning}"),
                None => warning,
            });
        }
        recoveries.push(DiscardRecoveryInfo {
            id: id.to_owned(),
            restored,
            state_warning,
            state_blocked,
            paths,
            paths_truncated,
            paths_error,
            content_sha256,
        });
    }
    recoveries.sort_by(|left, right| right.id.cmp(&left.id));
    Ok(recoveries)
}

fn verify_capture_fingerprint(
    snapshot: &RecoverySnapshot,
    expected: Option<&str>,
) -> Result<(), AppError> {
    if let Some(expected) = expected {
        if expected.len() != 64
            || !expected
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        {
            return Err(AppError::new(
                "invalidRecovery",
                "The recovery review fingerprint is invalid.",
                Some("Refresh discarded-change recovery before retrying."),
            ));
        }
        if snapshot.content_sha256 != expected {
            return Err(changed_recovery_capture());
        }
    }
    Ok(())
}

#[cfg(test)]
fn apply_recovery_snapshot(
    path: &Path,
    snapshot: &mut RecoverySnapshot,
    reverse: bool,
    check: bool,
) -> Result<(), AppError> {
    #[cfg(target_os = "linux")]
    {
        let boundary = DiscardBoundary::open(path)?;
        let (directory, _) = boundary.recovery_directory(false)?;
        let changes = guarded_capture(&boundary.root_path(), snapshot)?;
        apply_guarded_changes(&boundary, &directory, "0", &changes, reverse, check, |_| {})
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (path, snapshot, reverse, check);
        Err(unsafe_discard(
            "Safe recovery is not yet available on this operating system.",
        ))
    }
}

pub fn recover_discarded_changes(path: &Path, id: &str, reverse: bool) -> Result<(), AppError> {
    recover_discarded_changes_reviewed(path, id, reverse, None)
}

enum RecoveryState {
    Captured,
    LegacyRestored,
    Restored(String),
}

fn recovery_binding_file(marker: &Path) -> PathBuf {
    let mut name = marker.as_os_str().to_os_string();
    name.push(".sha256");
    PathBuf::from(name)
}

fn read_recovery_fingerprint(file: &Path, allow_empty: bool) -> Result<Option<String>, AppError> {
    let mut bytes = Vec::new();
    open_recovery_capture(file)?
        .take(65)
        .read_to_end(&mut bytes)
        .map_err(io_error)?;
    if bytes.is_empty() && allow_empty {
        return Ok(None);
    }
    if bytes.len() != 64
        || !bytes
            .iter()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
    {
        return Err(changed_recovery_state());
    }
    String::from_utf8(bytes)
        .map(Some)
        .map_err(|_| changed_recovery_state())
}

fn read_recovery_state(marker: &Path) -> Result<RecoveryState, AppError> {
    let binding = recovery_binding_file(marker);
    if recovery_file_exists(&marker.with_extension("restored.pending"))? {
        return Err(changed_recovery_state());
    }
    let marker_exists = recovery_file_exists(marker)?;
    let binding_exists = recovery_file_exists(&binding)?;
    if !marker_exists {
        return if binding_exists {
            Err(changed_recovery_state())
        } else {
            Ok(RecoveryState::Captured)
        };
    }
    let marker_fingerprint = read_recovery_fingerprint(marker, true)?;
    let legacy_binding = if binding_exists {
        read_recovery_fingerprint(&binding, false)?
    } else {
        None
    };
    match (marker_fingerprint, legacy_binding) {
        (None, None) => Ok(RecoveryState::LegacyRestored),
        (Some(marker), Some(binding)) if marker != binding => Err(changed_recovery_state()),
        (Some(fingerprint), _) | (None, Some(fingerprint)) => {
            Ok(RecoveryState::Restored(fingerprint))
        }
    }
}

fn require_recovery_state(marker: &Path, restored: bool) -> Result<(), AppError> {
    let state = read_recovery_state(marker)?;
    let is_restored = !matches!(state, RecoveryState::Captured);
    if is_restored != restored {
        return Err(AppError::new(
            "discardRecoveryStateChanged",
            "That recovery was already applied.",
            Some("Refresh discarded-change recovery."),
        ));
    }
    Ok(())
}

fn recovery_state_warning(
    marker: &Path,
    restored: bool,
    fingerprint: Option<&str>,
) -> Result<(Option<String>, bool), AppError> {
    let state = match read_recovery_state(marker) {
        Ok(state) => state,
        Err(error) if error.kind == "discardRecoveryStateChanged" => {
            return Ok((
                Some(
                    [Some(error.message), error.hint]
                        .into_iter()
                        .flatten()
                        .collect::<Vec<_>>()
                        .join(" "),
                ),
                true,
            ));
        }
        Err(error) => return Err(error),
    };
    match state {
        RecoveryState::Captured if !restored => Ok((None, false)),
        RecoveryState::LegacyRestored if restored => Ok((
            Some("This older recovery state is not bound to its capture. Inspect the working files before discarding again.".into()),
            false,
        )),
        RecoveryState::Restored(expected)
            if restored && fingerprint.is_none_or(|actual| actual == expected.as_str()) =>
        {
            Ok((None, false))
        }
        _ => {
            let error = changed_recovery_state();
            Ok((
                Some([Some(error.message), error.hint].into_iter().flatten().collect::<Vec<_>>().join(" ")),
                true,
            ))
        }
    }
}

fn require_bound_recovery_state(
    marker: &Path,
    restored: bool,
    fingerprint: &str,
) -> Result<(), AppError> {
    match read_recovery_state(marker)? {
        RecoveryState::Captured if !restored => Ok(()),
        RecoveryState::Restored(actual) if restored && actual == fingerprint => Ok(()),
        _ => Err(changed_recovery_state()),
    }
}

fn write_recovery_fingerprint(file: &Path, fingerprint: &str) -> Result<(), AppError> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(file).map_err(io_error)?;
    file.write_all(fingerprint.as_bytes()).map_err(io_error)?;
    file.sync_all().map_err(io_error)
}

fn bind_legacy_recovery_state(marker: &Path, fingerprint: &str) -> Result<(), AppError> {
    if matches!(read_recovery_state(marker)?, RecoveryState::LegacyRestored) {
        write_recovery_fingerprint(&recovery_binding_file(marker), fingerprint)?;
        sync_recovery_directory(marker.parent().ok_or_else(changed_recovery_state)?)?;
    }
    require_bound_recovery_state(marker, true, fingerprint)
}

fn write_recovery_state(marker: &Path, restored: bool, fingerprint: &str) -> Result<(), AppError> {
    if !restored {
        remove_recovery_file(marker)?;
        match fs::remove_file(recovery_binding_file(marker)) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(io_error(error)),
        }
        return sync_recovery_directory(marker.parent().ok_or_else(changed_recovery_state)?);
    }
    let pending = marker.with_extension("restored.pending");
    write_recovery_fingerprint(&pending, fingerprint)?;
    publish_recovery_file(&pending, marker).map_err(io_error)?;
    sync_recovery_directory(marker.parent().ok_or_else(changed_recovery_state)?)
}

fn recovery_after_mutation_error(message: &str, error: AppError) -> AppError {
    AppError::new(
        "discardRecoveryFailedWithRecovery",
        format!("{message}: {}", error.message),
        Some(
            "Do not repeat this action. Inspect the working files and saved recovery captures before continuing.",
        ),
    )
}

fn update_recovery_record(
    capture: &Path,
    marker: &Path,
    fingerprint: &str,
    reverse: bool,
) -> Result<(), AppError> {
    require_capture_fingerprint(capture, fingerprint)
        .and_then(|_| require_bound_recovery_state(marker, reverse, fingerprint))
        .map_err(|error| {
            recovery_after_mutation_error(
                "The recovery action completed, but a saved capture changed",
                error,
            )
        })?;
    write_recovery_state(marker, !reverse, fingerprint).map_err(|error| {
        let action = if reverse {
            "Recovered changes were discarded again"
        } else {
            "Discarded changes were restored"
        };
        AppError::new(
            "discardRecoveryRecordFailed",
            format!("{action}, but the recovery record could not be updated: {}", error.message),
            Some("Do not repeat this action. Inspect the working files and saved recovery before continuing."),
        )
    })?;
    require_capture_fingerprint(capture, fingerprint)
        .and_then(|_| require_bound_recovery_state(marker, !reverse, fingerprint))
        .map_err(|error| {
            recovery_after_mutation_error(
                "The recovery action completed, but its saved state could not be confirmed",
                error,
            )
        })
}

pub fn recover_discarded_changes_reviewed(
    path: &Path,
    id: &str,
    reverse: bool,
    expected_sha256: Option<&str>,
) -> Result<(), AppError> {
    recover_discarded_changes_with_hook(path, id, reverse, expected_sha256, |_, _| {})
}

fn recover_discarded_changes_with_hook(
    path: &Path,
    id: &str,
    reverse: bool,
    expected_sha256: Option<&str>,
    before_apply: impl FnOnce(&Path, &Path),
) -> Result<(), AppError> {
    recover_discarded_changes_with_hooks(
        path,
        id,
        reverse,
        expected_sha256,
        before_apply,
        |_, _| {},
    )
}

fn recover_discarded_changes_with_hooks(
    path: &Path,
    id: &str,
    reverse: bool,
    expected_sha256: Option<&str>,
    before_apply: impl FnOnce(&Path, &Path),
    after_apply: impl FnOnce(&Path, &Path),
) -> Result<(), AppError> {
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (
            path,
            id,
            reverse,
            expected_sha256,
            before_apply,
            after_apply,
        );
        return Err(unsafe_discard(
            "Safe recovery is not yet available on this operating system.",
        ));
    }
    #[cfg(target_os = "linux")]
    {
        validate_id(id)?;
        let boundary = DiscardBoundary::open(path)?;
        let rooted_path = boundary.root_path();
        let path = rooted_path.as_path();
        let (directory_guard, directory) = boundary.recovery_directory(false)?;
        let marker = directory.join(format!("{id}.restored"));
        require_recovery_state(&marker, reverse)?;
        let capture = directory.join(format!("{id}.patch"));
        let mut snapshot = RecoverySnapshot::capture(&capture, None)?;
        verify_capture_fingerprint(&snapshot, expected_sha256)?;
        let fingerprint = snapshot.content_sha256.clone();
        let changes = guarded_capture(path, &mut snapshot)?;
        apply_guarded_changes(
            &boundary,
            &directory_guard,
            id,
            &changes,
            reverse,
            true,
            |_| {},
        )?;
        if reverse {
            bind_legacy_recovery_state(&marker, &fingerprint)?;
        } else {
            require_bound_recovery_state(&marker, false, &fingerprint)?;
        }
        let backup_id = next_discard_capture_id()?;
        let backup = save_snapshot_capture(&directory, &backup_id, &mut snapshot)?;
        let backup_marker = directory.join(format!("{backup_id}.restored"));
        if reverse {
            write_recovery_state(&backup_marker, true, &fingerprint)?;
            sync_recovery_directory(&directory)?;
        }
        require_capture_fingerprint(&capture, &fingerprint)?;
        require_bound_recovery_state(&marker, reverse, &fingerprint)?;
        require_capture_fingerprint(&backup, &fingerprint)?;
        require_bound_recovery_state(&backup_marker, reverse, &fingerprint)?;
        before_apply(&capture, &backup);
        apply_guarded_changes(&boundary, &directory_guard, id, &changes, reverse, false, |_| {}).map_err(|error| {
        AppError::new(
            "discardRecoveryFailedWithRecovery",
            error.message,
            Some("Recovery may have partially changed files. Inspect the working tree and discarded-change recovery before retrying."),
        )
    })?;
        after_apply(&capture, &backup);

        // Update either independently verified copy even when the other changed.
        let original_result = update_recovery_record(&capture, &marker, &fingerprint, reverse);
        let backup_result = update_recovery_record(&backup, &backup_marker, &fingerprint, reverse);
        if let Err(mut error) = original_result {
            if let Err(backup_error) = backup_result {
                error.message.push_str(&format!(
                    " The independent recovery copy also could not be updated: {}",
                    backup_error.message
                ));
            }
            return Err(error);
        }
        backup_result?;
        sync_recovery_directory(&directory).map_err(|error| {
            recovery_after_mutation_error("Could not sync the saved recovery state", error)
        })?;
        require_capture_fingerprint(&capture, &fingerprint)
        .and_then(|_| require_bound_recovery_state(&marker, !reverse, &fingerprint))
        .and_then(|_| require_capture_fingerprint(&backup, &fingerprint))
        .and_then(|_| require_bound_recovery_state(&backup_marker, !reverse, &fingerprint))
        .and_then(|_| remove_recovery_file(&backup))
        .and_then(|_| {
            if !reverse {
                finish_removing_recovery_marker(&backup_marker)?;
            }
            Ok(())
        })
        .map_err(|error| {
            recovery_after_mutation_error(
                "The recovery action completed, but the extra capture could not be safely released",
                error,
            )
        })?;
        Ok(())
    }
}

pub fn delete_discard_recovery(path: &Path, id: &str) -> Result<(), AppError> {
    delete_discard_recovery_reviewed(path, id, None)
}

pub fn delete_discard_recovery_reviewed(
    path: &Path,
    id: &str,
    expected_sha256: Option<&str>,
) -> Result<(), AppError> {
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (path, id, expected_sha256);
        return Err(unsafe_discard(
            "Safe removal of recovery data is not yet available on this operating system.",
        ));
    }
    #[cfg(target_os = "linux")]
    {
        use rustix::fs::{AtFlags, unlinkat};
        validate_id(id)?;
        let boundary = DiscardBoundary::open(path)?;
        let (directory_guard, directory) = boundary.recovery_directory(false)?;
        let capture = directory.join(format!("{id}.patch"));
        let marker = directory.join(format!("{id}.restored"));
        // Validate both paths before removing either: a corrupt marker must not
        // cause the otherwise usable capture to be deleted on a refused request.
        require_recovery_file(&capture)?;
        recovery_file_exists(&marker)?;
        recovery_file_exists(&recovery_binding_file(&marker))?;
        recovery_file_exists(&marker.with_extension("restored.pending"))?;
        if expected_sha256.is_some() {
            let snapshot = RecoverySnapshot::capture(&capture, None)?;
            verify_capture_fingerprint(&snapshot, expected_sha256)?;
        }
        let prefix = format!("{id}.original-");
        for entry in fs::read_dir(&directory).map_err(io_error)? {
            let entry = entry.map_err(io_error)?;
            let name = entry.file_name();
            if name.to_str().is_some_and(|name| name.starts_with(&prefix)) {
                unlinkat(&directory_guard, name.as_os_str(), AtFlags::empty())
                    .map_err(|error| io_error(error.into()))?;
            }
        }
        remove_recovery_file(&capture)?;
        finish_removing_recovery_marker(&marker)?;
        directory_guard.sync_all().map_err(io_error)
    }
}

fn finish_removing_recovery_marker(marker: &Path) -> Result<(), AppError> {
    for file in [
        marker.to_path_buf(),
        recovery_binding_file(marker),
        marker.with_extension("restored.pending"),
    ] {
        match fs::remove_file(file) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => {
                return Err(AppError::new(
                    "discardRecoveryCaptureRemoved",
                    format!(
                        "The saved recovery capture was removed, but its status metadata could not be removed: {error}"
                    ),
                    Some(
                        "Do not repeat this action. Inspect the remaining recovery metadata before continuing.",
                    ),
                ));
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "linux")]
    #[test]
    fn nested_discard_snapshot_refuses_links_metadata_and_nested_repositories() {
        let repository = Repository::new();
        repository.write("nested/café notes.txt", b"working");
        let root = fs::File::open(&repository.0).unwrap();
        let snapshot = read_guarded_file(&root, "nested/café notes.txt").unwrap();
        assert!(
            matches!(snapshot, GuardedFile::Regular { data, .. } if data == BASE64.encode(b"working"))
        );
        std::os::unix::fs::symlink("nested", repository.0.join("alias")).unwrap();
        for path in ["alias/café notes.txt", "nested/../.git/HEAD", ".git/HEAD"] {
            assert!(read_guarded_file(&root, path).is_err(), "{path}");
        }
        repository.write("nested/.git", b"gitdir: redirect");
        assert!(read_guarded_file(&root, "nested/café notes.txt").is_err());
    }

    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    #[test]
    #[ignore = "Requires a Linux host with Landlock enabled"]
    fn worktree_rules_restrict_replacement_to_root_after_parent_moves() {
        let repository = Repository::new();
        repository.write("root/inside/target", b"original");
        repository.write("root/recovery/replacement", b"replacement");
        repository.write("root/moved/target", b"original");
        let root = fs::File::open(repository.0.join("root")).unwrap();
        let inside = fs::File::open(repository.0.join("root/inside")).unwrap();
        let moved = fs::File::open(repository.0.join("root/moved")).unwrap();
        let recovery = fs::File::open(repository.0.join("root/recovery")).unwrap();
        let boundary = DiscardBoundary {
            root,
            git_directory: fs::File::open(repository.0.join(".git")).unwrap(),
            external: false,
        };
        let outside = repository.0.join("outside");
        fs::rename(repository.0.join("root/moved"), &outside).unwrap();
        confined_discard_rename(
            &boundary,
            (&inside, "target"),
            (&recovery, "original"),
            DiscardMove::Retain,
        )
        .unwrap();
        confined_discard_rename(
            &boundary,
            (&inside, "target"),
            (&recovery, "replacement"),
            DiscardMove::Publish,
        )
        .unwrap();
        assert_eq!(
            confined_discard_rename(
                &boundary,
                (&moved, "target"),
                (&recovery, "outside-original"),
                DiscardMove::Retain
            )
            .unwrap_err()
            .kind(),
            std::io::ErrorKind::PermissionDenied
        );
        assert_eq!(
            confined_discard_rename(
                &boundary,
                (&moved, "restore-target"),
                (&recovery, "original"),
                DiscardMove::Publish
            )
            .unwrap_err()
            .kind(),
            std::io::ErrorKind::PermissionDenied
        );
        assert_eq!(
            fs::read(repository.0.join("root/inside/target")).unwrap(),
            b"replacement"
        );
        assert_eq!(fs::read(outside.join("target")).unwrap(), b"original");
        assert_eq!(
            fs::read(repository.0.join("root/recovery/original")).unwrap(),
            b"original"
        );
        assert!(!repository.0.join("root/recovery/outside-original").exists());
        assert!(!outside.join("restore-target").exists());
    }

    #[test]
    fn nested_discard_error_does_not_mark_short_unicode_paths_as_truncated() {
        let error = nested_discard_error(&["nested/é.txt".into()]);
        assert!(error.message.contains("nested/é.txt"));
        assert!(!error.message.contains("é.txt..."));
    }

    struct Repository(PathBuf);

    impl Repository {
        fn new() -> Self {
            let id = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path = std::env::temp_dir()
                .join(format!("khronos-bulk-discard-{}-{id}", std::process::id()));
            fs::create_dir(&path).unwrap();
            for args in [
                vec!["init", "-b", "main"],
                vec!["config", "user.name", "Test"],
                vec!["config", "user.email", "test@example.test"],
                vec!["config", "commit.gpgsign", "false"],
            ] {
                ensure_success("initialize test", &run_git(&path, &args).unwrap()).unwrap();
            }
            Self(path)
        }

        fn write(&self, file: &str, contents: &[u8]) {
            let path = self.0.join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, contents).unwrap();
        }

        fn baseline(&self) {
            self.write("tracked.txt", b"base\n");
            stage_all(&self.0).unwrap();
            commit(&self.0, "Baseline").unwrap();
        }

        #[cfg(target_os = "linux")]
        fn linked_worktree(&self, parent: &Self, name: &str, relative: bool) -> PathBuf {
            let linked = parent.0.join(name);
            let config = format!("worktree.useRelativePaths={relative}");
            ensure_success(
                "create linked worktree",
                &run_git(
                    &self.0,
                    &[
                        "-c",
                        &config,
                        "worktree",
                        "add",
                        "--detach",
                        linked.to_str().unwrap(),
                    ],
                )
                .unwrap(),
            )
            .unwrap();
            linked
        }
    }

    impl Drop for Repository {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).unwrap();
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn recovery_refuses_a_capture_with_invalid_nested_paths_before_mutation() {
        let repository = Repository::new();
        repository.baseline();
        let nested = "nested/selected.txt";
        repository.write(nested, b"captured contents\n");
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        let boundary = DiscardBoundary::open(&repository.0).unwrap();
        let (_directory_guard, directory) = boundary.recovery_directory(true).unwrap();
        let id = next_discard_capture_id().unwrap();
        let payload = encode_guarded_capture(
            &[GuardedChange {
                path: "nested/../nested/selected.txt".into(),
                before: GuardedFile::Regular {
                    data: BASE64.encode(b"before\n"),
                    mode: 0o644,
                },
                after: GuardedFile::Regular {
                    data: BASE64.encode(b"captured contents\n"),
                    mode: 0o644,
                },
            }],
            b"",
        )
        .unwrap();
        let capture = save_discard_capture(
            &directory,
            &id,
            |file| file.write_all(&payload).map_err(io_error),
            |_| {},
        )
        .unwrap();

        let error = recover_discarded_changes(&repository.0, &id, false).unwrap_err();
        assert_eq!(error.kind, "repositoryFileRefused");
        assert_eq!(
            fs::read(repository.0.join(nested)).unwrap(),
            b"captured contents\n"
        );
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        assert_eq!(fs::read(capture).unwrap(), payload);
        assert!(!directory.join(format!("{id}.restored")).exists());
    }

    #[test]
    fn missing_capture_is_distinct_from_a_recovery_io_failure() {
        for reverse in [false, true] {
            let repository = Repository::new();
            repository.baseline();
            repository.write("tracked.txt", b"edited\n");
            let plan = prepare_discard(&repository.0, None).unwrap();
            let id = execute_discard(&repository.0, &plan).unwrap();
            if reverse {
                recover_discarded_changes(&repository.0, &id, false).unwrap();
            }
            let capture = recovery_directory(&repository.0)
                .unwrap()
                .join(format!("{id}.patch"));
            fs::remove_file(&capture).unwrap();

            assert_eq!(
                recover_discarded_changes(&repository.0, &id, reverse)
                    .unwrap_err()
                    .kind,
                "discardRecoveryMissing"
            );
            assert_eq!(
                delete_discard_recovery(&repository.0, &id)
                    .unwrap_err()
                    .kind,
                "discardRecoveryMissing"
            );
            assert_eq!(
                remove_recovery_file(&capture).unwrap_err().kind,
                "discardRecoveryMissing"
            );
        }
        assert_eq!(
            io_error(std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                "temporarily unavailable"
            ))
            .kind,
            "discardRecoveryUnavailable"
        );
    }

    #[cfg(any(unix, windows))]
    #[test]
    fn private_snapshot_is_inaccessible_by_name_and_removed_when_closed() {
        let repository = Repository::new();
        let path = repository.0.join("temporary-snapshot");
        let mut file = private_recovery_snapshot_file(&path).unwrap();
        file.write_all(b"private changes").unwrap();
        assert!(fs::File::open(&path).is_err());
        file.seek(SeekFrom::Start(0)).unwrap();
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes).unwrap();
        assert_eq!(bytes, b"private changes");
        drop(file);
        assert!(!path.exists());

        fs::write(&path, b"preexisting").unwrap();
        assert!(private_recovery_snapshot_file(&path).is_err());
        assert_eq!(fs::read(path).unwrap(), b"preexisting");
    }

    #[test]
    fn discard_does_not_replace_a_capture_published_by_another_process() {
        let repository = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"reviewed edit\n");
        let plan = prepare_discard(&repository.0, None).unwrap();
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        let mut pending = None;
        let error = execute_discard_with_hook(&repository.0, &plan, |step, file| {
            if step == DiscardStep::BeforePublish {
                fs::write(file.with_extension("patch"), b"external capture").unwrap();
                pending = Some(fs::canonicalize(file).unwrap());
            }
        })
        .unwrap_err();
        assert_eq!(error.kind, "discardRecoveryUnavailable");
        let pending = pending.unwrap();
        assert_eq!(
            fs::read(pending.with_extension("patch")).unwrap(),
            b"external capture"
        );
        assert_eq!(fs::read(pending).unwrap(), plan.mutation_patch);
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"reviewed edit\n"
        );
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
    }

    #[test]
    fn discard_refuses_a_replaced_capture_before_mutating_the_worktree() {
        let repository = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"reviewed edit\n");
        repository.write("other.txt", b"other work\n");
        let plan = prepare_discard(&repository.0, Some(vec!["tracked.txt".into()])).unwrap();
        let other = prepare_discard(&repository.0, Some(vec!["other.txt".into()])).unwrap();
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        let mut capture = None;
        let error = execute_discard_with_hook(&repository.0, &plan, |step, file| {
            if step == DiscardStep::AfterCheck {
                fs::write(file, &other.mutation_patch).unwrap();
                capture = Some(fs::canonicalize(file).unwrap());
            }
        })
        .unwrap_err();
        assert_eq!(error.kind, "discardRecoveryChanged");
        assert_eq!(fs::read(capture.unwrap()).unwrap(), other.mutation_patch);
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"reviewed edit\n"
        );
        assert_eq!(
            fs::read(repository.0.join("other.txt")).unwrap(),
            b"other work\n"
        );
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn moving_a_nested_parent_never_produces_a_discard_plan() {
        use std::os::unix::fs::symlink;
        let repository = Repository::new();
        repository.baseline();
        let file = "folder/selected.txt";
        repository.write(file, b"worktree data\n");
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        let outside_repository = Repository::new();
        let outside = outside_repository.0.join("moved-folder");
        fs::create_dir(&outside).unwrap();
        fs::write(outside.join("selected.txt"), b"outside sentinel\n").unwrap();

        let plan = prepare_discard(&repository.0, Some(vec![file.to_owned()])).unwrap();
        fs::rename(repository.0.join("folder"), outside.join("original")).unwrap();
        symlink(&outside, repository.0.join("folder")).unwrap();
        let error = prepare_discard(&repository.0, Some(vec![file.to_owned()]))
            .err()
            .expect("symlinked parent should not produce a discard plan");
        assert_eq!(error.kind, "emptyDiscard");
        assert!(execute_discard(&repository.0, &plan).is_err());
        assert_eq!(
            fs::read(outside.join("original/selected.txt")).unwrap(),
            b"worktree data\n"
        );
        assert_eq!(
            fs::read(outside.join("selected.txt")).unwrap(),
            b"outside sentinel\n"
        );
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        assert!(
            discarded_change_recoveries(&repository.0)
                .unwrap()
                .is_empty()
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn root_discard_never_follows_a_leaf_replaced_at_mutation() {
        use std::os::unix::fs::symlink;
        for tracked in [false, true] {
            for points_to_index in [false, true] {
                let repository = Repository::new();
                repository.baseline();
                if tracked {
                    repository.write("selected.txt", b"committed\n");
                    stage_all(&repository.0).unwrap();
                    commit(&repository.0, "Track selected file").unwrap();
                    repository.write("selected.txt", b"staged\n");
                    stage_all(&repository.0).unwrap();
                }
                repository.write("selected.txt", b"reviewed work\n");
                let plan =
                    prepare_discard(&repository.0, Some(vec!["selected.txt".into()])).unwrap();
                let index = fs::read(repository.0.join(".git/index")).unwrap();
                let outside = Repository::new();
                outside.write("sentinel", b"outside sentinel\n");
                let target = if points_to_index {
                    repository.0.join(".git/index")
                } else {
                    outside.0.join("sentinel")
                };
                let mut reached = false;
                let mut id = None;
                let error = execute_discard_with_hook(&repository.0, &plan, |step, file| {
                    if step == DiscardStep::BeforeApply {
                        id = Some(file.file_stem().unwrap().to_string_lossy().into_owned());
                    }
                    if step == DiscardStep::BeforeMutation && file == Path::new("selected.txt") {
                        reached = true;
                        fs::remove_file(repository.0.join("selected.txt")).unwrap();
                        symlink(&target, repository.0.join("selected.txt")).unwrap();
                    }
                })
                .unwrap_err();
                assert!(reached);
                assert_eq!(error.kind, "discardFailedWithRecovery");
                assert_eq!(
                    fs::read(outside.0.join("sentinel")).unwrap(),
                    b"outside sentinel\n"
                );
                assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
                assert_eq!(
                    fs::read_link(repository.0.join("selected.txt")).unwrap(),
                    target
                );
                let recoveries = discarded_change_recoveries(&repository.0).unwrap();
                assert_eq!(recoveries.len(), 2);
                for recovery in &recoveries {
                    assert_eq!(
                        recovery.content_sha256.as_deref(),
                        Some(discard_plan_fingerprint(&plan).unwrap().as_str())
                    );
                }
                fs::remove_file(repository.0.join("selected.txt")).unwrap();
                if tracked {
                    repository.write("selected.txt", b"staged\n");
                }
                recover_discarded_changes(&repository.0, &id.unwrap(), false).unwrap();
                assert_eq!(
                    fs::read(repository.0.join("selected.txt")).unwrap(),
                    b"reviewed work\n"
                );
                assert_eq!(
                    fs::read(outside.0.join("sentinel")).unwrap(),
                    b"outside sentinel\n"
                );
                assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
            }
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn discard_partial_failure_keeps_both_captures_and_recovers_completed_files() {
        for tracked in [false, true] {
            let repository = Repository::new();
            repository.baseline();
            if tracked {
                repository.write("a.txt", b"committed a\n");
                repository.write("z.txt", b"committed z\n");
                stage_all(&repository.0).unwrap();
                commit(&repository.0, "Track both files").unwrap();
                repository.write("a.txt", b"staged a\n");
                repository.write("z.txt", b"staged z\n");
                stage_all(&repository.0).unwrap();
            }
            repository.write("a.txt", b"reviewed a\n");
            repository.write("z.txt", b"reviewed z\n");
            let plan =
                prepare_discard(&repository.0, Some(vec!["a.txt".into(), "z.txt".into()])).unwrap();
            let index = fs::read(repository.0.join(".git/index")).unwrap();
            let outside = Repository::new();
            outside.write("sentinel", b"outside sentinel\n");
            let displaced = outside.0.join("displaced");
            let mut reached = false;
            let error = execute_discard_with_hook(&repository.0, &plan, |step, file| {
                if step == DiscardStep::BeforeMutation && file == Path::new("z.txt") {
                    reached = true;
                    fs::rename(repository.0.join("z.txt"), &displaced).unwrap();
                    fs::create_dir(repository.0.join("z.txt")).unwrap();
                }
            })
            .unwrap_err();
            assert!(reached);
            assert_eq!(error.kind, "discardFailedWithRecovery");
            if tracked {
                assert_eq!(fs::read(repository.0.join("a.txt")).unwrap(), b"staged a\n");
            } else {
                assert!(!repository.0.join("a.txt").exists());
            }
            assert_eq!(fs::read(&displaced).unwrap(), b"reviewed z\n");
            assert_eq!(
                fs::read(outside.0.join("sentinel")).unwrap(),
                b"outside sentinel\n"
            );
            assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
            let recoveries = discarded_change_recoveries(&repository.0).unwrap();
            assert_eq!(recoveries.len(), 2);
            for recovery in &recoveries {
                assert_eq!(
                    recovery.content_sha256.as_deref(),
                    Some(discard_plan_fingerprint(&plan).unwrap().as_str())
                );
            }
            fs::remove_dir(repository.0.join("z.txt")).unwrap();
            fs::rename(displaced, repository.0.join("z.txt")).unwrap();
            let backup = recoveries
                .iter()
                .find(|saved| saved.id.ends_with("-1"))
                .unwrap();
            recover_discarded_changes(&repository.0, &backup.id, false).unwrap();
            assert_eq!(
                fs::read(repository.0.join("a.txt")).unwrap(),
                b"reviewed a\n"
            );
            assert_eq!(
                fs::read(repository.0.join("z.txt")).unwrap(),
                b"reviewed z\n"
            );
            assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn discard_keeps_original_inode_named_for_writes_from_an_already_open_handle() {
        for tracked in [false, true] {
            let repository = Repository::new();
            repository.baseline();
            if tracked {
                repository.write("selected.txt", b"committed\n");
                stage_all(&repository.0).unwrap();
                commit(&repository.0, "Track selected file").unwrap();
            }
            repository.write("selected.txt", b"reviewed work\n");
            let mut writer = OpenOptions::new()
                .append(true)
                .open(repository.0.join("selected.txt"))
                .unwrap();
            let plan = prepare_discard(&repository.0, Some(vec!["selected.txt".into()])).unwrap();
            let index = fs::read(repository.0.join(".git/index")).unwrap();
            let id = execute_discard(&repository.0, &plan).unwrap();
            writer.write_all(b"late edit\n").unwrap();
            drop(writer);
            let directory = recovery_directory(&repository.0).unwrap();
            let originals = fs::read_dir(&directory)
                .unwrap()
                .map(|entry| entry.unwrap().path())
                .filter(|path| {
                    path.file_name()
                        .unwrap()
                        .to_string_lossy()
                        .starts_with(&format!("{id}.original-"))
                })
                .collect::<Vec<_>>();
            assert_eq!(originals.len(), 1);
            assert_eq!(
                fs::read(&originals[0]).unwrap(),
                b"reviewed work\nlate edit\n"
            );
            let saved = discarded_change_recoveries(&repository.0).unwrap();
            assert!(
                saved[0]
                    .state_warning
                    .as_deref()
                    .unwrap()
                    .contains("other processes")
            );
            assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
            delete_discard_recovery(&repository.0, &id).unwrap();
            assert!(!originals[0].exists());
        }
    }

    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    #[test]
    #[expect(
        unsafe_code,
        reason = "create an inherited sentinel descriptor for the confinement test"
    )]
    fn discard_inspection_confines_filter_writes_and_metadata_changes() {
        use std::os::fd::{AsRawFd, FromRawFd};
        use std::os::unix::fs::PermissionsExt;
        unsafe extern "C" {
            fn fcntl(fd: i32, command: i32, ...) -> i32;
        }
        let repository = Repository::new();
        repository.write(".gitattributes", b"tracked.txt filter=owned\n");
        repository.write("tracked.txt", b"base\n");
        stage_all(&repository.0).unwrap();
        commit(&repository.0, "Baseline").unwrap();
        let outside = Repository::new();
        outside.write("sentinel", b"outside sentinel\n");
        let sentinel = outside.0.join("sentinel");
        let mode = fs::metadata(&sentinel).unwrap().permissions().mode();
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        let open_sentinel = OpenOptions::new().append(true).open(&sentinel).unwrap();
        let fd = unsafe { fcntl(open_sentinel.as_raw_fd(), 0, 100) };
        assert!(fd >= 100);
        let _inherited_sentinel = unsafe { fs::File::from_raw_fd(fd) };
        let command = format!(
            "bash -c 'printf inherited >&{fd}'; printf corrupt > {}; chmod 000 {}; printf corrupt > .git/index; chmod 000 .git/index; cat",
            shell_quote(sentinel.to_str().unwrap()),
            shell_quote(sentinel.to_str().unwrap()),
        );
        for key in ["filter.owned.clean", "filter.owned.smudge"] {
            ensure_success(
                "configure filter",
                &run_git(&repository.0, &["config", key, &command]).unwrap(),
            )
            .unwrap();
        }
        repository.write("tracked.txt", b"reviewed work\n");
        let plan = prepare_discard(&repository.0, Some(vec!["tracked.txt".into()])).unwrap();
        let id = execute_discard(&repository.0, &plan).unwrap();
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"base\n"
        );
        assert_eq!(fs::read(&sentinel).unwrap(), b"outside sentinel\n");
        assert_eq!(fs::metadata(&sentinel).unwrap().permissions().mode(), mode);
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"reviewed work\n"
        );
        assert_eq!(fs::read(&sentinel).unwrap(), b"outside sentinel\n");
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn legacy_recovery_patches_are_preserved_and_refused_before_mutation() {
        for nested in [false, true] {
            for reverse in [false, true] {
                let repository = Repository::new();
                repository.baseline();
                let file = if nested {
                    "folder/selected.txt"
                } else {
                    "selected.txt"
                };
                repository.write(file, b"reviewed work\n");
                let patch = if nested {
                    inspect_git(
                        &repository.0,
                        &[
                            "-c",
                            "diff.noprefix=false",
                            "-c",
                            "diff.mnemonicPrefix=false",
                            "diff",
                            "--no-index",
                            "--binary",
                            "--full-index",
                            "--no-ext-diff",
                            "--no-textconv",
                            "--no-color",
                            "--src-prefix=a/",
                            "--dst-prefix=b/",
                            "--unified=3",
                            "--",
                            "/dev/null",
                            file,
                        ],
                    )
                    .unwrap()
                    .stdout
                } else {
                    prepare_discard(&repository.0, Some(vec![file.into()]))
                        .unwrap()
                        .patch
                };
                let directory = recovery_directory(&repository.0).unwrap();
                fs::create_dir(&directory).unwrap();
                let capture = directory.join("123.patch");
                fs::write(&capture, &patch).unwrap();
                if reverse {
                    let mut snapshot = RecoverySnapshot::capture(&capture, None).unwrap();
                    let fingerprint = snapshot.content_sha256.clone();
                    write_recovery_state(&directory.join("123.restored"), true, &fingerprint)
                        .unwrap();
                    // The read-only path report remains usable for older captures.
                    assert_eq!(
                        recovery_paths(&repository.0, &mut snapshot).unwrap().0,
                        [file]
                    );
                }
                let index = fs::read(repository.0.join(".git/index")).unwrap();
                let error = recover_discarded_changes(&repository.0, "123", reverse).unwrap_err();
                assert_eq!(error.kind, "repositoryFileRefused");
                assert_eq!(fs::read(&capture).unwrap(), patch);
                assert_eq!(
                    fs::read(repository.0.join(file)).unwrap(),
                    b"reviewed work\n"
                );
                assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
                assert_eq!(discarded_change_recoveries(&repository.0).unwrap().len(), 1);
            }
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn linked_worktree_discard_preserves_both_indexes_and_owns_its_recovery() {
        let repository = Repository::new();
        repository.baseline();
        let outside = Repository::new();
        let main_index = fs::read(repository.0.join(".git/index")).unwrap();
        for relative in [false, true] {
            let linked =
                repository.linked_worktree(&outside, &format!("linked {relative}"), relative);
            fs::write(linked.join("tracked.txt"), b"staged\n").unwrap();
            stage_all(&linked).unwrap();
            fs::write(linked.join("tracked.txt"), b"unstaged\n").unwrap();
            fs::create_dir(linked.join("nested")).unwrap();
            let untracked = linked.join("nested/new.txt");
            fs::write(&untracked, b"untracked\n").unwrap();
            let storage = recovery_directory(&linked).unwrap();
            let index_path = storage.with_file_name("index");
            let index = fs::read(&index_path).unwrap();
            let head = run_git(&linked, &["rev-parse", "HEAD"]).unwrap().stdout;
            let plan = prepare_discard(&linked, None).unwrap();
            assert!(!storage.exists());
            let id = execute_discard(&linked, &plan).unwrap();
            assert_eq!(fs::read(linked.join("tracked.txt")).unwrap(), b"staged\n");
            assert!(!untracked.exists());
            assert!(storage.join(format!("{id}.patch")).is_file());
            assert_eq!(discarded_change_recoveries(&linked).unwrap()[0].id, id);
            assert!(
                discarded_change_recoveries(&repository.0)
                    .unwrap()
                    .is_empty()
            );
            recover_discarded_changes(&linked, &id, false).unwrap();
            assert_eq!(fs::read(linked.join("tracked.txt")).unwrap(), b"unstaged\n");
            assert_eq!(fs::read(&untracked).unwrap(), b"untracked\n");
            recover_discarded_changes(&linked, &id, true).unwrap();
            assert!(!untracked.exists());
            assert_eq!(fs::read(linked.join("tracked.txt")).unwrap(), b"staged\n");
            delete_discard_recovery(&linked, &id).unwrap();
            assert_eq!(fs::read(index_path).unwrap(), index);
            assert_eq!(
                run_git(&linked, &["rev-parse", "HEAD"]).unwrap().stdout,
                head
            );
        }
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"base\n"
        );
        assert_eq!(
            fs::read(repository.0.join(".git/index")).unwrap(),
            main_index
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn linked_worktree_discard_refuses_a_retargeted_registration_before_capture() {
        let repository = Repository::new();
        repository.baseline();
        let outside = Repository::new();
        let linked = repository.linked_worktree(&outside, "linked", false);
        fs::write(linked.join("tracked.txt"), b"reviewed edit\n").unwrap();
        let storage = recovery_directory(&linked).unwrap();
        let index_path = storage.with_file_name("index");
        let index = fs::read(&index_path).unwrap();
        let plan = prepare_discard(&linked, None).unwrap();
        fs::write(
            storage.with_file_name("gitdir"),
            repository.0.join(".git").as_os_str().as_encoded_bytes(),
        )
        .unwrap();
        assert!(execute_discard(&linked, &plan).is_err());
        assert!(!storage.exists());
        assert_eq!(fs::read(index_path).unwrap(), index);
        assert_eq!(
            fs::read(linked.join("tracked.txt")).unwrap(),
            b"reviewed edit\n"
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn linked_worktree_discard_confines_moved_parents_and_external_recovery() {
        let repository = Repository::new();
        repository.baseline();
        let outside = Repository::new();
        let linked = repository.linked_worktree(&outside, "linked", false);
        let boundary = DiscardBoundary::open(&linked).unwrap();
        let (recovery, storage) = boundary.recovery_directory(true).unwrap();
        let nested = linked.join("nested");
        fs::create_dir(&nested).unwrap();
        fs::write(nested.join("selected"), b"keep").unwrap();
        fs::write(storage.join("saved"), b"saved").unwrap();
        let parent = fs::File::open(&nested).unwrap();
        let refuse = |parent: &fs::File| {
            for (file, object, direction) in [
                ("selected", "new", DiscardMove::Retain),
                ("restored", "saved", DiscardMove::Publish),
            ] {
                assert_eq!(
                    confined_discard_rename(
                        &boundary,
                        (parent, file),
                        (&recovery, object),
                        direction
                    )
                    .unwrap_err()
                    .kind(),
                    std::io::ErrorKind::PermissionDenied
                );
            }
        };
        // Even a sibling of the authorized recovery directory is out of bounds.
        let moved = descriptor_path(&boundary.git_directory).join("moved");
        fs::rename(&nested, &moved).unwrap();
        refuse(&parent);
        assert_eq!(fs::read(moved.join("selected")).unwrap(), b"keep");
        assert!(!moved.join("restored").exists());
        fs::rename(&moved, &nested).unwrap();
        fs::rename(
            fs::canonicalize(&storage).unwrap(),
            outside.0.join("displaced"),
        )
        .unwrap();
        refuse(&parent);
        assert_eq!(fs::read(nested.join("selected")).unwrap(), b"keep");
        assert_eq!(fs::read(storage.join("saved")).unwrap(), b"saved");
        assert!(!storage.join("new").exists());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn separate_git_directory_discard_requires_an_independent_worktree_binding() {
        use std::os::unix::ffi::OsStrExt;

        let repository = Repository::new();
        repository.baseline();
        let outside = Repository::new();
        let admin = outside
            .0
            .join(std::ffi::OsStr::from_bytes(b"separate metadata \xff"));
        ensure_success(
            "relocate Git directory",
            &git_in(&repository.0)
                .args(["init", "--separate-git-dir"])
                .arg(&admin)
                .output()
                .unwrap(),
        )
        .unwrap();
        repository.write("new.txt", b"untracked\n");
        let index = fs::read(admin.join("index")).unwrap();
        let storage = admin.join("git-khronos-recovery");
        let worktree = &repository.0;
        let error = prepare_discard(worktree, None)
            .err()
            .expect("a one-way redirect is not a worktree registration");
        assert!(error.message.contains("core.worktree"));
        assert!(!storage.exists());
        assert_eq!(fs::read(worktree.join("new.txt")).unwrap(), b"untracked\n");
        ensure_success(
            "bind separate Git directory",
            &run_git(
                worktree,
                &["config", "core.worktree", worktree.to_str().unwrap()],
            )
            .unwrap(),
        )
        .unwrap();
        let plan = prepare_discard(worktree, Some(vec!["new.txt".into()])).unwrap();
        let id = execute_discard(worktree, &plan).unwrap();
        assert!(!worktree.join("new.txt").exists());
        assert_eq!(discarded_change_recoveries(worktree).unwrap()[0].id, id);
        recover_discarded_changes(worktree, &id, false).unwrap();
        assert_eq!(fs::read(worktree.join("new.txt")).unwrap(), b"untracked\n");
        assert_eq!(fs::read(admin.join("index")).unwrap(), index);
    }

    #[test]
    fn discard_keeps_an_independent_recovery_if_the_capture_changes_during_mutation() {
        let repository = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"reviewed edit\n");
        repository.write("other.txt", b"other work\n");
        let plan = prepare_discard(&repository.0, Some(vec!["tracked.txt".into()])).unwrap();
        let other = prepare_discard(&repository.0, Some(vec!["other.txt".into()])).unwrap();
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        let mut capture = None;
        let error = execute_discard_with_hook(&repository.0, &plan, |step, file| {
            if step == DiscardStep::BeforeApply {
                fs::write(file, &other.mutation_patch).unwrap();
                capture = Some(fs::canonicalize(file).unwrap());
            }
        })
        .unwrap_err();
        assert_eq!(error.kind, "discardFailedWithRecovery");
        let capture = capture.unwrap();
        assert_eq!(fs::read(&capture).unwrap(), other.mutation_patch);
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"base\n"
        );
        assert_eq!(
            fs::read(repository.0.join("other.txt")).unwrap(),
            b"other work\n"
        );
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);

        let backup_id = format!("{}-1", capture.file_stem().unwrap().to_string_lossy());
        let backup = capture.with_file_name(format!("{backup_id}.patch"));
        assert_eq!(fs::read(&backup).unwrap(), plan.mutation_patch);
        assert_eq!(discarded_change_recoveries(&repository.0).unwrap().len(), 2);
        recover_discarded_changes_reviewed(
            &repository.0,
            &backup_id,
            false,
            Some(&discard_plan_fingerprint(&plan).unwrap()),
        )
        .unwrap();
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"reviewed edit\n"
        );
        assert_eq!(
            fs::read(repository.0.join("other.txt")).unwrap(),
            b"other work\n"
        );
        assert_eq!(fs::read(capture).unwrap(), other.mutation_patch);
    }

    #[test]
    fn discard_preserves_captures_after_a_failed_or_cancelled_mutation() {
        for cancelled in [false, true] {
            let repository = Repository::new();
            repository.baseline();
            repository.write("tracked.txt", b"reviewed edit\n");
            let plan = prepare_discard(&repository.0, None).unwrap();
            let index = fs::read(repository.0.join(".git/index")).unwrap();
            let token = CancellationToken::default();
            let mut capture = None;
            let result = git_cancellation::with(Some(&token), || {
                execute_discard_with_hook(&repository.0, &plan, |step, file| {
                    if step == DiscardStep::BeforeApply {
                        capture = Some(fs::canonicalize(file).unwrap());
                        if cancelled {
                            token.cancel();
                        } else {
                            repository.write("tracked.txt", b"later external edit\n");
                        }
                    }
                })
            });
            assert_eq!(result.unwrap_err().kind, "discardFailedWithRecovery");
            let capture = capture.unwrap();
            let backup_id = format!("{}-1", capture.file_stem().unwrap().to_string_lossy());
            let backup = capture.with_file_name(format!("{backup_id}.patch"));
            assert_eq!(fs::read(capture).unwrap(), plan.mutation_patch);
            assert_eq!(fs::read(backup).unwrap(), plan.mutation_patch);
            assert_eq!(discarded_change_recoveries(&repository.0).unwrap().len(), 2);
            assert_eq!(
                fs::read(repository.0.join("tracked.txt")).unwrap(),
                if cancelled {
                    &b"reviewed edit\n"[..]
                } else {
                    &b"later external edit\n"[..]
                }
            );
            assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        }
    }

    #[test]
    fn discard_does_not_remove_a_replaced_safety_copy() {
        let repository = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"reviewed edit\n");
        let plan = prepare_discard(&repository.0, None).unwrap();
        let mut capture = None;
        let mut backup = None;
        let error = execute_discard_with_hook(&repository.0, &plan, |step, file| {
            if step == DiscardStep::BeforeApply {
                let id = file.file_stem().unwrap().to_string_lossy();
                let copy = file.with_file_name(format!("{id}-1.patch"));
                fs::write(&copy, b"external replacement").unwrap();
                capture = Some(fs::canonicalize(file).unwrap());
                backup = Some(fs::canonicalize(copy).unwrap());
            }
        })
        .unwrap_err();
        assert_eq!(error.kind, "discardFailedWithRecovery");
        let capture = capture.unwrap();
        let backup = backup.unwrap();
        assert_eq!(fs::read(&capture).unwrap(), plan.mutation_patch);
        assert_eq!(fs::read(&backup).unwrap(), b"external replacement");
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"base\n"
        );
        let id = capture.file_stem().unwrap().to_str().unwrap();
        recover_discarded_changes(&repository.0, id, false).unwrap();
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"reviewed edit\n"
        );
        assert_eq!(fs::read(backup).unwrap(), b"external replacement");
    }

    #[test]
    fn recovery_applies_the_same_snapshot_if_the_capture_changes_after_check() {
        for reverse in [false, true] {
            let repository = Repository::new();
            repository.baseline();
            repository.write("tracked.txt", b"edited\n");
            let plan = prepare_discard(&repository.0, None).unwrap();
            let id = execute_discard(&repository.0, &plan).unwrap();
            if reverse {
                recover_discarded_changes(&repository.0, &id, false).unwrap();
            }
            let capture = recovery_directory(&repository.0)
                .unwrap()
                .join(format!("{id}.patch"));
            let mut snapshot = RecoverySnapshot::capture(&capture, None).unwrap();
            apply_recovery_snapshot(&repository.0, &mut snapshot, reverse, true).unwrap();
            fs::write(&capture, b"externally replaced capture").unwrap();
            apply_recovery_snapshot(&repository.0, &mut snapshot, reverse, false).unwrap();
            assert_eq!(
                fs::read(repository.0.join("tracked.txt")).unwrap(),
                if reverse {
                    &b"base\n"[..]
                } else {
                    &b"edited\n"[..]
                }
            );
            assert_eq!(fs::read(capture).unwrap(), b"externally replaced capture");
        }
    }

    #[test]
    fn recovery_keeps_a_usable_copy_if_the_original_changes_during_apply() {
        for reverse in [false, true] {
            let repository = Repository::new();
            repository.baseline();
            repository.write("tracked.txt", b"reviewed edit\n");
            repository.write("other.txt", b"other work\n");
            let plan = prepare_discard(&repository.0, Some(vec!["tracked.txt".into()])).unwrap();
            let id = execute_discard(&repository.0, &plan).unwrap();
            if reverse {
                recover_discarded_changes(&repository.0, &id, false).unwrap();
            }
            let other = prepare_discard(&repository.0, Some(vec!["other.txt".into()])).unwrap();
            let index = fs::read(repository.0.join(".git/index")).unwrap();
            let mut backup_id = None;
            let error = recover_discarded_changes_with_hook(
                &repository.0,
                &id,
                reverse,
                Some(&discard_plan_fingerprint(&plan).unwrap()),
                |capture, backup| {
                    fs::write(capture, &other.mutation_patch).unwrap();
                    backup_id = Some(backup.file_stem().unwrap().to_str().unwrap().to_owned());
                },
            )
            .unwrap_err();
            assert_eq!(error.kind, "discardRecoveryFailedWithRecovery");
            let directory = recovery_directory(&repository.0).unwrap();
            let capture = directory.join(format!("{id}.patch"));
            let backup_id = backup_id.unwrap();
            let backup = directory.join(format!("{backup_id}.patch"));
            assert_eq!(fs::read(&capture).unwrap(), other.mutation_patch);
            assert_eq!(fs::read(&backup).unwrap(), plan.mutation_patch);
            let recoveries = discarded_change_recoveries(&repository.0).unwrap();
            let saved = recoveries
                .iter()
                .find(|saved| saved.id == backup_id)
                .unwrap();
            assert_eq!(saved.restored, !reverse);
            assert!(!saved.state_blocked);
            let original = recoveries.iter().find(|saved| saved.id == id).unwrap();
            assert_eq!(original.state_blocked, reverse);
            if reverse {
                assert!(original.state_warning.is_some());
                assert_eq!(
                    recover_discarded_changes_reviewed(
                        &repository.0,
                        &id,
                        true,
                        original.content_sha256.as_deref(),
                    )
                    .unwrap_err()
                    .kind,
                    "discardRecoveryStateChanged"
                );
            }
            assert_eq!(
                fs::read(repository.0.join("tracked.txt")).unwrap(),
                if reverse {
                    &b"base\n"[..]
                } else {
                    &b"reviewed edit\n"[..]
                }
            );
            assert_eq!(
                fs::read(repository.0.join("other.txt")).unwrap(),
                b"other work\n"
            );
            assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
            recover_discarded_changes(&repository.0, &backup_id, !reverse).unwrap();
            assert_eq!(
                fs::read(repository.0.join("tracked.txt")).unwrap(),
                if reverse {
                    &b"reviewed edit\n"[..]
                } else {
                    &b"base\n"[..]
                }
            );
            assert_eq!(fs::read(capture).unwrap(), other.mutation_patch);
        }
    }

    #[test]
    fn legacy_recovery_state_is_bound_before_discarding_again() {
        for replace_during_apply in [false, true] {
            let repository = Repository::new();
            repository.baseline();
            repository.write("tracked.txt", b"reviewed edit\n");
            repository.write("other.txt", b"other work\n");
            let plan = prepare_discard(&repository.0, Some(vec!["tracked.txt".into()])).unwrap();
            let id = execute_discard(&repository.0, &plan).unwrap();
            recover_discarded_changes(&repository.0, &id, false).unwrap();
            let directory = recovery_directory(&repository.0).unwrap();
            let marker = directory.join(format!("{id}.restored"));
            fs::write(&marker, b"").unwrap();
            let saved = discarded_change_recoveries(&repository.0)
                .unwrap()
                .remove(0);
            assert!(!saved.state_blocked);
            assert!(
                saved
                    .state_warning
                    .unwrap()
                    .contains("older recovery state")
            );

            if !replace_during_apply {
                recover_discarded_changes(&repository.0, &id, true).unwrap();
                assert!(!marker.exists());
                assert!(!recovery_binding_file(&marker).exists());
                assert_eq!(
                    fs::read(repository.0.join("tracked.txt")).unwrap(),
                    b"base\n"
                );
                continue;
            }

            let other = prepare_discard(&repository.0, Some(vec!["other.txt".into()])).unwrap();
            let mut backup_id = None;
            let error = recover_discarded_changes_with_hook(
                &repository.0,
                &id,
                true,
                saved.content_sha256.as_deref(),
                |capture, backup| {
                    fs::write(capture, &other.mutation_patch).unwrap();
                    backup_id = Some(backup.file_stem().unwrap().to_str().unwrap().to_owned());
                },
            )
            .unwrap_err();
            assert_eq!(error.kind, "discardRecoveryFailedWithRecovery");
            assert_eq!(
                fs::read(recovery_binding_file(&marker)).unwrap(),
                discard_plan_fingerprint(&plan).unwrap().as_bytes()
            );
            let records = discarded_change_recoveries(&repository.0).unwrap();
            let original = records.iter().find(|record| record.id == id).unwrap();
            assert!(original.state_blocked);
            assert_eq!(
                recover_discarded_changes(&repository.0, &id, true)
                    .unwrap_err()
                    .kind,
                "discardRecoveryStateChanged"
            );
            assert_eq!(
                fs::read(repository.0.join("other.txt")).unwrap(),
                b"other work\n"
            );
            recover_discarded_changes(&repository.0, &backup_id.unwrap(), false).unwrap();
            assert_eq!(
                fs::read(repository.0.join("tracked.txt")).unwrap(),
                b"reviewed edit\n"
            );
        }
    }

    #[test]
    fn incomplete_recovery_state_blocks_mutation_and_can_be_removed() {
        for pending in [false, true] {
            let repository = Repository::new();
            repository.baseline();
            repository.write("tracked.txt", b"reviewed edit\n");
            let plan = prepare_discard(&repository.0, None).unwrap();
            let id = execute_discard(&repository.0, &plan).unwrap();
            let directory = recovery_directory(&repository.0).unwrap();
            let marker = directory.join(format!("{id}.restored"));
            let metadata = if pending {
                marker.with_extension("restored.pending")
            } else {
                recovery_binding_file(&marker)
            };
            fs::write(&metadata, discard_plan_fingerprint(&plan).unwrap()).unwrap();

            let saved = discarded_change_recoveries(&repository.0)
                .unwrap()
                .remove(0);
            assert!(saved.state_blocked);
            assert!(saved.state_warning.is_some());
            assert_eq!(
                recover_discarded_changes_reviewed(
                    &repository.0,
                    &id,
                    false,
                    saved.content_sha256.as_deref(),
                )
                .unwrap_err()
                .kind,
                "discardRecoveryStateChanged"
            );
            assert_eq!(
                fs::read(repository.0.join("tracked.txt")).unwrap(),
                b"base\n"
            );
            delete_discard_recovery_reviewed(&repository.0, &id, saved.content_sha256.as_deref())
                .unwrap();
            assert!(!metadata.exists());
            assert!(
                discarded_change_recoveries(&repository.0)
                    .unwrap()
                    .is_empty()
            );
        }
    }

    #[test]
    fn recovery_marker_publication_never_overwrites_an_existing_marker() {
        let repository = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"reviewed edit\n");
        let plan = prepare_discard(&repository.0, None).unwrap();
        let id = execute_discard(&repository.0, &plan).unwrap();
        let marker = recovery_directory(&repository.0)
            .unwrap()
            .join(format!("{id}.restored"));
        let pending = marker.with_extension("restored.pending");
        fs::write(&marker, b"external marker").unwrap();

        assert!(
            write_recovery_state(&marker, true, &discard_plan_fingerprint(&plan).unwrap()).is_err()
        );
        assert_eq!(fs::read(&marker).unwrap(), b"external marker");
        assert_eq!(
            fs::read(&pending).unwrap(),
            discard_plan_fingerprint(&plan).unwrap().as_bytes()
        );
        let saved = discarded_change_recoveries(&repository.0)
            .unwrap()
            .remove(0);
        assert!(saved.state_blocked);
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"base\n"
        );
    }

    #[test]
    fn recovery_preserves_the_original_if_its_safety_copy_changes() {
        for reverse in [false, true] {
            let repository = Repository::new();
            repository.baseline();
            repository.write("tracked.txt", b"reviewed edit\n");
            let plan = prepare_discard(&repository.0, None).unwrap();
            let id = execute_discard(&repository.0, &plan).unwrap();
            if reverse {
                recover_discarded_changes(&repository.0, &id, false).unwrap();
            }
            let mut backup = None;
            let error = recover_discarded_changes_with_hook(
                &repository.0,
                &id,
                reverse,
                None,
                |_, copy| {
                    fs::write(copy, b"external replacement").unwrap();
                    backup = Some(fs::canonicalize(copy).unwrap());
                },
            )
            .unwrap_err();
            assert_eq!(error.kind, "discardRecoveryFailedWithRecovery");
            let backup = backup.unwrap();
            assert_eq!(fs::read(&backup).unwrap(), b"external replacement");
            let saved = discarded_change_recoveries(&repository.0)
                .unwrap()
                .into_iter()
                .find(|saved| saved.id == id)
                .unwrap();
            assert_eq!(saved.restored, !reverse);
            recover_discarded_changes(&repository.0, &id, !reverse).unwrap();
            assert_eq!(
                fs::read(repository.0.join("tracked.txt")).unwrap(),
                if reverse {
                    &b"reviewed edit\n"[..]
                } else {
                    &b"base\n"[..]
                }
            );
            assert_eq!(fs::read(backup).unwrap(), b"external replacement");
        }
    }

    #[test]
    fn recovery_keeps_both_copies_after_a_failed_or_cancelled_mutation() {
        for reverse in [false, true] {
            for cancelled in [false, true] {
                let repository = Repository::new();
                repository.baseline();
                repository.write("tracked.txt", b"reviewed edit\n");
                let plan = prepare_discard(&repository.0, None).unwrap();
                let id = execute_discard(&repository.0, &plan).unwrap();
                if reverse {
                    recover_discarded_changes(&repository.0, &id, false).unwrap();
                }
                let index = fs::read(repository.0.join(".git/index")).unwrap();
                let token = CancellationToken::default();
                let mut backup = None;
                let result = git_cancellation::with(Some(&token), || {
                    recover_discarded_changes_with_hook(
                        &repository.0,
                        &id,
                        reverse,
                        None,
                        |_, copy| {
                            backup = Some(fs::canonicalize(copy).unwrap());
                            if cancelled {
                                token.cancel();
                            } else {
                                repository.write("tracked.txt", b"later external edit\n");
                            }
                        },
                    )
                });
                assert_eq!(
                    result.unwrap_err().kind,
                    "discardRecoveryFailedWithRecovery"
                );
                let backup = backup.unwrap();
                let backup_id = backup.file_stem().unwrap().to_str().unwrap();
                assert_eq!(fs::read(&backup).unwrap(), plan.mutation_patch);
                let recoveries = discarded_change_recoveries(&repository.0).unwrap();
                assert_eq!(recoveries.len(), 2);
                for saved in recoveries {
                    assert!(saved.id == id || saved.id == backup_id);
                    assert_eq!(saved.restored, reverse);
                    assert_eq!(
                        saved.content_sha256.as_deref(),
                        Some(discard_plan_fingerprint(&plan).unwrap().as_str())
                    );
                }
                assert_eq!(
                    fs::read(repository.0.join("tracked.txt")).unwrap(),
                    if !cancelled {
                        &b"later external edit\n"[..]
                    } else if reverse {
                        &b"reviewed edit\n"[..]
                    } else {
                        &b"base\n"[..]
                    }
                );
                assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
            }
        }
    }

    #[test]
    fn bulk_discard_preserves_index_and_recovers_binary_empty_deleted_and_new_files() {
        let repository = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"staged\n");
        stage_path(&repository.0, "tracked.txt").unwrap();
        repository.write("tracked.txt", b"unstaged\n");
        repository.write("binary.dat", &[0, 1, 2, 255]);
        repository.write("empty", b"");
        repository.write("new.txt", b"new\n");
        let original_index = run_git(&repository.0, &["ls-files", "--stage", "-z"])
            .unwrap()
            .stdout;
        let plan = prepare_discard(&repository.0, None).unwrap();
        assert_eq!(plan.preview.paths.len(), 4);
        let id = execute_discard(&repository.0, &plan).unwrap();
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"staged\n"
        );
        assert!(!repository.0.join("binary.dat").exists());
        assert_eq!(
            run_git(&repository.0, &["ls-files", "--stage", "-z"])
                .unwrap()
                .stdout,
            original_index
        );
        let recoveries = discarded_change_recoveries(&repository.0).unwrap();
        assert_eq!(recoveries.len(), 1);
        assert_eq!(recoveries[0].id, id);
        assert_eq!(recoveries[0].paths, plan.preview.paths);
        let mut paths = recoveries[0].paths.clone();
        paths.sort();
        assert_eq!(paths, ["binary.dat", "empty", "new.txt", "tracked.txt"]);
        assert!(!recoveries[0].paths_truncated);
        assert!(recoveries[0].paths_error.is_none());
        assert_eq!(
            recoveries[0].content_sha256.as_deref(),
            Some(discard_plan_fingerprint(&plan).unwrap().as_str())
        );
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"unstaged\n"
        );
        assert_eq!(
            fs::read(repository.0.join("binary.dat")).unwrap(),
            [0, 1, 2, 255]
        );
        assert!(repository.0.join("empty").exists());
        recover_discarded_changes(&repository.0, &id, true).unwrap();
        delete_discard_recovery(&repository.0, &id).unwrap();
        assert!(
            discarded_change_recoveries(&repository.0)
                .unwrap()
                .is_empty()
        );
        fs::remove_file(repository.0.join("tracked.txt")).unwrap();
        let plan = prepare_discard(&repository.0, None).unwrap();
        let id = execute_discard(&repository.0, &plan).unwrap();
        assert!(repository.0.join("tracked.txt").exists());
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        assert!(!repository.0.join("tracked.txt").exists());
    }

    #[cfg(unix)]
    #[test]
    fn recovery_lists_literal_special_paths_from_existing_patch_files() {
        let repository = Repository::new();
        repository.baseline();
        let file = "a \"quoted\"\t雪\nname.txt";
        repository.write(file, b"preserved contents\n");
        let plan = prepare_discard(&repository.0, Some(vec![file.to_owned()])).unwrap();
        let id = execute_discard(&repository.0, &plan).unwrap();

        let recoveries = discarded_change_recoveries(&repository.0).unwrap();
        assert_eq!(recoveries[0].id, id);
        assert_eq!(recoveries[0].paths, [file]);
        assert!(!recoveries[0].paths_truncated);
        assert!(recoveries[0].paths_error.is_none());
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        assert_eq!(
            fs::read(repository.0.join(file)).unwrap(),
            b"preserved contents\n"
        );
    }

    #[test]
    fn recovery_path_listing_is_bounded_and_reports_omitted_paths() {
        let repository = Repository::new();
        repository.baseline();
        for index in 0..=MAX_RECOVERY_PATHS {
            repository.write(&format!("file-{index:03}.txt"), b"preserved\n");
        }
        let plan = prepare_discard(&repository.0, None).unwrap();
        let id = execute_discard(&repository.0, &plan).unwrap();

        let recoveries = discarded_change_recoveries(&repository.0).unwrap();
        assert_eq!(recoveries[0].id, id);
        assert_eq!(recoveries[0].paths.len(), MAX_RECOVERY_PATHS);
        assert!(recoveries[0].paths_truncated);
        assert!(recoveries[0].paths_error.is_none());
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        for index in 0..=MAX_RECOVERY_PATHS {
            assert_eq!(
                fs::read(repository.0.join(format!("file-{index:03}.txt"))).unwrap(),
                b"preserved\n"
            );
        }
    }

    #[test]
    fn recovery_path_failures_are_reported_without_hiding_other_captures() {
        let repository = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"edited\n");
        let plan = prepare_discard(&repository.0, None).unwrap();
        let valid_id = execute_discard(&repository.0, &plan).unwrap();
        let directory = recovery_directory(&repository.0).unwrap();
        fs::write(directory.join("1.patch"), b"not a patch").unwrap();
        OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(directory.join("2.patch"))
            .unwrap()
            .set_len(MAX_RECOVERY_PATCH_INSPECTION_BYTES + 1)
            .unwrap();

        let recoveries = discarded_change_recoveries(&repository.0).unwrap();
        let valid = recoveries
            .iter()
            .find(|capture| capture.id == valid_id)
            .unwrap();
        assert_eq!(valid.paths, ["tracked.txt"]);
        assert!(valid.paths_error.is_none());
        let malformed = recoveries.iter().find(|capture| capture.id == "1").unwrap();
        assert!(malformed.paths.is_empty());
        assert!(malformed.paths_error.is_some());
        assert!(malformed.content_sha256.is_some());
        let oversized = recoveries.iter().find(|capture| capture.id == "2").unwrap();
        assert!(oversized.paths.is_empty());
        assert!(oversized.content_sha256.is_none());
        assert!(
            oversized
                .paths_error
                .as_ref()
                .unwrap()
                .contains("too large")
        );
        recover_discarded_changes(&repository.0, &valid_id, false).unwrap();
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"edited\n"
        );
    }

    #[test]
    fn reviewed_recovery_refuses_a_replaced_capture_before_applying_or_removing_it() {
        let repository = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"reviewed edit\n");
        let plan = prepare_discard(&repository.0, None).unwrap();
        let reviewed_id = execute_discard(&repository.0, &plan).unwrap();
        let reviewed = discarded_change_recoveries(&repository.0)
            .unwrap()
            .into_iter()
            .find(|capture| capture.id == reviewed_id)
            .unwrap();
        assert_eq!(reviewed.paths, ["tracked.txt"]);
        let fingerprint = reviewed.content_sha256.unwrap();
        let index = fs::read(repository.0.join(".git/index")).unwrap();

        repository.write("other.txt", b"different saved file\n");
        let other_plan = prepare_discard(&repository.0, Some(vec!["other.txt".into()])).unwrap();
        let other_id = execute_discard(&repository.0, &other_plan).unwrap();
        let directory = recovery_directory(&repository.0).unwrap();
        let capture = directory.join(format!("{reviewed_id}.patch"));
        let replacement = fs::read(directory.join(format!("{other_id}.patch"))).unwrap();
        fs::write(&capture, &replacement).unwrap();

        assert_eq!(
            recover_discarded_changes_reviewed(
                &repository.0,
                &reviewed_id,
                false,
                Some(&fingerprint)
            )
            .unwrap_err()
            .kind,
            "discardRecoveryChanged"
        );
        assert_eq!(
            delete_discard_recovery_reviewed(&repository.0, &reviewed_id, Some(&fingerprint))
                .unwrap_err()
                .kind,
            "discardRecoveryChanged"
        );
        assert_eq!(
            recover_discarded_changes_reviewed(&repository.0, &reviewed_id, false, Some("bad"))
                .unwrap_err()
                .kind,
            "invalidRecovery"
        );
        assert_eq!(fs::read(&capture).unwrap(), replacement);
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"base\n"
        );
        assert!(!repository.0.join("other.txt").exists());
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        assert!(!directory.join(format!("{reviewed_id}.restored")).exists());

        let updated = discarded_change_recoveries(&repository.0)
            .unwrap()
            .into_iter()
            .find(|capture| capture.id == reviewed_id)
            .unwrap();
        assert_eq!(updated.paths, ["other.txt"]);
        recover_discarded_changes_reviewed(
            &repository.0,
            &reviewed_id,
            false,
            updated.content_sha256.as_deref(),
        )
        .unwrap();
        assert_eq!(
            fs::read(repository.0.join("other.txt")).unwrap(),
            b"different saved file\n"
        );
    }

    #[cfg(unix)]
    #[test]
    fn recovery_record_failure_reports_the_completed_change() {
        use std::os::unix::fs::PermissionsExt;

        for reverse in [false, true] {
            let repository = Repository::new();
            repository.baseline();
            repository.write("tracked.txt", b"edited\n");
            let plan = prepare_discard(&repository.0, None).unwrap();
            let id = execute_discard(&repository.0, &plan).unwrap();
            if reverse {
                recover_discarded_changes(&repository.0, &id, false).unwrap();
            }
            let directory = recovery_directory(&repository.0).unwrap();
            let original = fs::metadata(&directory).unwrap().permissions();
            fs::set_permissions(&directory, fs::Permissions::from_mode(0o500)).unwrap();
            let probe = directory.join("permission-probe");
            if fs::write(&probe, b"").is_ok() {
                fs::remove_file(probe).unwrap();
                fs::set_permissions(directory, original).unwrap();
                eprintln!(
                    "Skipping permission test: the process can write to a read-only directory."
                );
                return;
            }
            fs::set_permissions(&directory, original.clone()).unwrap();
            let result = recover_discarded_changes_with_hooks(
                &repository.0,
                &id,
                reverse,
                None,
                |_, _| {},
                |_, _| {
                    fs::set_permissions(&directory, fs::Permissions::from_mode(0o500)).unwrap();
                },
            );
            fs::set_permissions(directory, original).unwrap();
            let error = result.unwrap_err();

            assert_eq!(
                fs::read(repository.0.join("tracked.txt")).unwrap(),
                if reverse {
                    &b"base\n"[..]
                } else {
                    &b"edited\n"[..]
                }
            );
            assert_eq!(error.kind, "discardRecoveryRecordFailed");
            assert!(error.message.contains(if reverse {
                "discarded again"
            } else {
                "restored"
            }));
            assert!(error.hint.unwrap().contains("Do not repeat"));
        }
    }

    #[cfg(unix)]
    #[test]
    fn marker_removal_failure_reports_the_capture_was_removed() {
        use std::os::unix::fs::PermissionsExt;

        let repository = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"edited\n");
        let plan = prepare_discard(&repository.0, None).unwrap();
        let id = execute_discard(&repository.0, &plan).unwrap();
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        let directory = recovery_directory(&repository.0).unwrap();
        let capture = directory.join(format!("{id}.patch"));
        let marker = directory.join(format!("{id}.restored"));
        fs::remove_file(&capture).unwrap();
        let original = fs::metadata(&directory).unwrap().permissions();
        fs::set_permissions(&directory, fs::Permissions::from_mode(0o500)).unwrap();
        let probe = directory.join("permission-probe");
        if fs::write(&probe, b"").is_ok() {
            fs::remove_file(probe).unwrap();
            fs::set_permissions(directory, original).unwrap();
            eprintln!("Skipping permission test: the process can write to a read-only directory.");
            return;
        }

        let result = finish_removing_recovery_marker(&marker);
        fs::set_permissions(directory, original).unwrap();
        let error = result.unwrap_err();

        assert!(!capture.exists());
        assert!(marker.exists());
        assert_eq!(error.kind, "discardRecoveryCaptureRemoved");
        assert!(error.message.contains("capture was removed"));
        assert!(error.hint.unwrap().contains("Do not repeat"));
    }

    #[cfg(unix)]
    #[test]
    fn bulk_discard_skips_nested_repositories_and_preserves_ignored_and_unselected_files() {
        let repository = Repository::new();
        repository.baseline();
        repository.write(".gitignore", b"ignored/\n");
        stage_path(&repository.0, ".gitignore").unwrap();
        repository.write("ignored/secret", b"keep");
        fs::create_dir(repository.0.join("selected")).unwrap();
        std::os::unix::fs::symlink("../tracked.txt", repository.0.join("selected/new.txt"))
            .unwrap();
        repository.write("unselected.txt", b"keep");
        repository.write("nested/.git/HEAD", b"ref: refs/heads/main\n");
        repository.write("nested/new.txt", b"keep");
        // A real nested repository must be excluded even when status collapses it.
        ensure_success(
            "initialize nested",
            &run_git(&repository.0.join("nested"), &["init"]).unwrap(),
        )
        .unwrap();
        let error = prepare_discard(&repository.0, Some(vec!["selected/".into()]))
            .err()
            .expect("nested-only selection should be refused before confirmation");
        assert_eq!(error.kind, "repositoryFileRefused");
        assert!(error.message.contains("selected/new.txt"));
        assert!(repository.0.join("selected/new.txt").exists());
        assert!(repository.0.join("unselected.txt").exists());
        assert!(repository.0.join("ignored/secret").exists());
        let all = prepare_discard(&repository.0, None).unwrap();
        assert!(
            all.preview
                .skipped_paths
                .iter()
                .any(|file| file.starts_with("nested"))
        );
        assert_eq!(all.preview.blocked_paths, ["selected/new.txt"]);
        assert_eq!(
            execute_discard(&repository.0, &all).unwrap_err().kind,
            "repositoryFileRefused"
        );
        assert!(repository.0.join("unselected.txt").exists());
        assert!(repository.0.join("selected/new.txt").exists());
        assert!(repository.0.join("nested/new.txt").exists());
        assert!(repository.0.join("ignored/secret").exists());
        assert!(
            discarded_change_recoveries(&repository.0)
                .unwrap()
                .is_empty()
        );
        let root = prepare_discard(&repository.0, Some(vec!["unselected.txt".into()])).unwrap();
        execute_discard(&repository.0, &root).unwrap();
        assert!(!repository.0.join("unselected.txt").exists());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn bulk_discard_refuses_mixed_nested_requests_without_mutating_any_files() {
        for tracked_nested in [false, true] {
            let repository = Repository::new();
            repository.baseline();
            let nested = "nested/selected.txt";
            if tracked_nested {
                repository.write(nested, b"nested baseline\n");
                stage_all(&repository.0).unwrap();
                commit(&repository.0, "Track nested file").unwrap();
                fs::remove_file(repository.0.join(nested)).unwrap();
                std::os::unix::fs::symlink("../tracked.txt", repository.0.join(nested)).unwrap();
            } else {
                fs::create_dir(repository.0.join("nested")).unwrap();
                std::os::unix::fs::symlink("../tracked.txt", repository.0.join(nested)).unwrap();
            }
            repository.write("tracked.txt", b"root work\n");
            let nested_contents = fs::read(repository.0.join(nested)).unwrap();
            let index = fs::read(repository.0.join(".git/index")).unwrap();

            let plan = prepare_discard(&repository.0, None).unwrap();
            assert_eq!(plan.preview.paths, ["tracked.txt"]);
            assert!(plan.preview.skipped_paths.is_empty());
            assert_eq!(plan.preview.blocked_paths, [nested]);
            assert_eq!(plan.preview.untracked, 0);

            let error = execute_discard(&repository.0, &plan).unwrap_err();
            assert_eq!(error.kind, "repositoryFileRefused");
            assert!(error.message.contains(nested));
            assert_eq!(
                fs::read(repository.0.join("tracked.txt")).unwrap(),
                b"root work\n"
            );
            assert_eq!(
                fs::read(repository.0.join(nested)).unwrap(),
                nested_contents
            );
            assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
            assert!(
                discarded_change_recoveries(&repository.0)
                    .unwrap()
                    .is_empty()
            );
        }
    }

    #[cfg(not(target_os = "linux"))]
    #[test]
    fn discard_is_refused_off_linux_without_mutating_files_or_index() {
        let repository = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"work\n");
        repository.write("nested/new.txt", b"nested\n");
        let root = fs::read(repository.0.join("tracked.txt")).unwrap();
        let nested = fs::read(repository.0.join("nested/new.txt")).unwrap();
        let index = fs::read(repository.0.join(".git/index")).unwrap();

        let error = prepare_discard(&repository.0, None)
            .err()
            .expect("discard should be refused off Linux");
        assert_eq!(error.kind, "repositoryFileRefused");
        assert_eq!(fs::read(repository.0.join("tracked.txt")).unwrap(), root);
        assert_eq!(
            fs::read(repository.0.join("nested/new.txt")).unwrap(),
            nested
        );
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
    }

    #[test]
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    fn prepared_discard_refuses_another_branch_at_the_same_commit() {
        let repository = Repository::new();
        repository.baseline();
        repository.write("notes", b"reviewed");
        let plan = prepare_discard(&repository.0, Some(vec!["notes".into()])).unwrap();
        let switch = run_git(&repository.0, &["checkout", "-b", "other-review"]).unwrap();
        assert!(switch.status.success());
        assert_eq!(
            execute_discard(&repository.0, &plan).unwrap_err().kind,
            "staleDiscard"
        );
        assert_eq!(fs::read(repository.0.join("notes")).unwrap(), b"reviewed");
        assert!(
            discarded_change_recoveries(&repository.0)
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    fn nested_tracked_discard_round_trips_only_unstaged_bytes() {
        let repository = Repository::new();
        repository.baseline();
        let nested = "API/clients/café notes.txt";
        let file = repository.0.join(nested);
        repository.write(nested, b"committed\n");
        stage_path(&repository.0, nested).unwrap();
        commit(&repository.0, "Track nested file").unwrap();
        repository.write(nested, b"staged\n");
        stage_path(&repository.0, nested).unwrap();
        repository.write(nested, b"unstaged\n");
        let head = run_git(&repository.0, &["rev-parse", "HEAD"])
            .unwrap()
            .stdout;
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        let plan = prepare_discard(&repository.0, Some(vec![nested.into()])).unwrap();
        assert_eq!(plan.preview.paths, [nested]);
        assert_eq!(fs::read(&file).unwrap(), b"unstaged\n");
        let id = execute_discard(&repository.0, &plan).unwrap();
        assert_eq!(fs::read(&file).unwrap(), b"staged\n");
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        assert_eq!(fs::read(&file).unwrap(), b"unstaged\n");
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        assert_eq!(
            run_git(&repository.0, &["rev-parse", "HEAD"])
                .unwrap()
                .stdout,
            head
        );
    }

    #[test]
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    fn nested_tracked_discard_undo_restores_a_worktree_deletion() {
        let repository = Repository::new();
        repository.baseline();
        let nested = "nested/deleted.txt";
        let file = repository.0.join(nested);
        repository.write(nested, b"committed\n");
        stage_path(&repository.0, nested).unwrap();
        commit(&repository.0, "Track nested file").unwrap();
        repository.write(nested, b"staged\n");
        stage_path(&repository.0, nested).unwrap();
        fs::remove_file(&file).unwrap();
        let index = fs::read(repository.0.join(".git/index")).unwrap();

        let plan = prepare_discard(&repository.0, Some(vec![nested.into()])).unwrap();
        assert_eq!(plan.preview.paths, [nested]);
        assert!(!file.exists(), "preview must not restore the file");
        let id = execute_discard(&repository.0, &plan).unwrap();
        assert_eq!(fs::read(&file).unwrap(), b"staged\n");
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        assert!(!file.exists(), "Undo must reinstate the working deletion");
        recover_discarded_changes(&repository.0, &id, true).unwrap();
        assert_eq!(fs::read(&file).unwrap(), b"staged\n");
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
    }

    #[test]
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    fn nested_deleted_discard_rejects_recreated_file_and_missing_parent() {
        let repository = Repository::new();
        repository.baseline();
        let nested = "nested/deleted.txt";
        let file = repository.0.join(nested);
        repository.write(nested, b"committed\n");
        stage_path(&repository.0, nested).unwrap();
        commit(&repository.0, "Track nested file").unwrap();
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        fs::remove_file(&file).unwrap();

        let plan = prepare_discard(&repository.0, Some(vec![nested.into()])).unwrap();
        repository.write(nested, b"new working file\n");
        assert_eq!(
            execute_discard(&repository.0, &plan).unwrap_err().kind,
            "staleDiscard"
        );
        assert_eq!(fs::read(&file).unwrap(), b"new working file\n");

        fs::remove_file(&file).unwrap();
        let parent = file.parent().unwrap();
        fs::remove_dir(parent).unwrap();
        assert!(prepare_discard(&repository.0, Some(vec![nested.into()])).is_err());
        assert!(
            !parent.exists(),
            "discard must not recreate an unreviewed parent"
        );
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        assert!(
            discarded_change_recoveries(&repository.0)
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    fn nested_tracked_discard_refuses_an_edit_after_preview() {
        let repository = Repository::new();
        repository.baseline();
        let nested = "nested/tracked.txt";
        repository.write(nested, b"committed\n");
        stage_path(&repository.0, nested).unwrap();
        commit(&repository.0, "Track nested file").unwrap();
        repository.write(nested, b"previewed\n");
        let plan = prepare_discard(&repository.0, Some(vec![nested.into()])).unwrap();
        repository.write(nested, b"new edit\n");
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        assert_eq!(
            execute_discard(&repository.0, &plan).unwrap_err().kind,
            "staleDiscard"
        );
        assert_eq!(fs::read(repository.0.join(nested)).unwrap(), b"new edit\n");
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        assert!(
            discarded_change_recoveries(&repository.0)
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    fn discard_nested_untracked_file_round_trips_without_staging() {
        let repository = Repository::new();
        repository.baseline();
        let name = "data/nested/new file.json";
        repository.write(name, b"{\"new\":true}\n");
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        let plan = prepare_discard(&repository.0, None).unwrap();
        assert_eq!(plan.preview.paths, [name]);
        assert_eq!(plan.preview.untracked, 1);
        let id = execute_discard(&repository.0, &plan).unwrap();
        drop(plan);
        assert!(!repository.0.join(name).exists());
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        assert_eq!(
            fs::read(repository.0.join(name)).unwrap(),
            b"{\"new\":true}\n"
        );
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
    }

    #[test]
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    fn all_blocked_bulk_discard_reports_paths_without_writing() {
        let repository = Repository::new();
        repository.baseline();
        let file = repository.0.join("new/oversized.json");
        fs::create_dir(file.parent().unwrap()).unwrap();
        fs::File::create(&file)
            .unwrap()
            .set_len(MAX_GUARDED_FILE_BYTES + 1)
            .unwrap();
        let index_path = repository.0.join(".git/index");
        let index = fs::read(&index_path).unwrap();
        let plan = prepare_discard(&repository.0, None).unwrap();
        assert!(plan.preview.paths.is_empty());
        assert_eq!(plan.preview.blocked_paths, ["new/oversized.json"]);
        assert_eq!(plan.preview.oversized_paths, plan.preview.blocked_paths);
        assert_eq!(plan.preview.untracked, 0);
        assert_eq!(
            execute_discard(&repository.0, &plan).unwrap_err().kind,
            "repositoryFileRefused"
        );
        assert_eq!(fs::read(index_path).unwrap(), index);
        assert_eq!(
            fs::metadata(file).unwrap().len(),
            MAX_GUARDED_FILE_BYTES + 1
        );
        assert!(
            discarded_change_recoveries(&repository.0)
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    fn larger_capture_budget_does_not_raise_the_nested_file_limit() {
        let repository = Repository::new();
        repository.baseline();
        let file = repository.0.join("new/oversized.json");
        fs::create_dir(file.parent().unwrap()).unwrap();
        fs::File::create(&file)
            .unwrap()
            .set_len(MAX_GUARDED_FILE_BYTES + 1)
            .unwrap();
        repository.write("tracked.txt", b"keep the unrelated edit\n");
        let index = fs::read(repository.0.join(".git/index")).unwrap();

        let single = prepare_discard(&repository.0, Some(vec!["new/oversized.json".into()]))
            .err()
            .expect("oversized file must be refused before confirmation");
        assert_eq!(single.kind, "discardFileTooLarge");
        assert!(single.message.contains("64 MiB per-file limit"));
        let bulk = prepare_discard(&repository.0, Some(vec!["new/".into()]))
            .err()
            .expect("a selection with only oversized nested files must be refused");
        assert_eq!(bulk.kind, "discardFileTooLarge");
        assert!(bulk.message.contains("64 MiB per-file limit"));
        let plan = prepare_discard(&repository.0, None).unwrap();
        assert_eq!(plan.preview.paths, ["tracked.txt"]);
        assert_eq!(plan.preview.blocked_paths, ["new/oversized.json"]);
        assert_eq!(plan.preview.oversized_paths, ["new/oversized.json"]);
        assert_eq!(
            execute_discard(&repository.0, &plan).unwrap_err().kind,
            "repositoryFileRefused"
        );
        assert_eq!(
            fs::metadata(file).unwrap().len(),
            MAX_GUARDED_FILE_BYTES + 1
        );
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"keep the unrelated edit\n"
        );
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        assert!(
            discarded_change_recoveries(&repository.0)
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn guarded_snapshot_budget_distinguishes_individual_and_batch_limits() {
        let mut total = 0;
        let file = "nested/large.txt";
        let individual = add_guarded_snapshot_size(file, 101, &mut total, 100, 90).unwrap_err();
        assert!(individual.message.contains(file));
        assert!(individual.hint.as_deref().unwrap().contains("on its own"));
        assert_eq!(total, 0);
        add_guarded_snapshot_size(file, 60, &mut total, 100, 90).unwrap();
        add_guarded_snapshot_size("nested/sibling", 30, &mut total, 100, 90).unwrap();
        let batch =
            add_guarded_snapshot_size("nested/another", 1, &mut total, 100, 90).unwrap_err();
        assert_eq!(batch.message, discard_capture_size_error().message);
    }

    #[test]
    fn snapshot_validation_checks_decoded_length_padding_and_trailing_data() {
        assert!(valid_regular_snapshot("", 0));
        assert!(valid_regular_snapshot("YQ==", 1));
        assert!(valid_regular_snapshot("YWJj", 3));
        assert!(!valid_regular_snapshot("YWI=", 1));
        assert!(!valid_regular_snapshot("YQ=", 1));
        assert!(!valid_regular_snapshot("YR==", 1));
        assert!(!valid_regular_snapshot("YQ==Yg==", 6));
        let bytes = vec![0xab; 32 * 1024 + 1];
        assert!(valid_regular_snapshot(
            &BASE64.encode(&bytes),
            bytes.len() as u64
        ));
        assert!(!valid_regular_snapshot(
            &BASE64.encode(&bytes),
            bytes.len() as u64 - 1
        ));
    }

    #[test]
    fn snapshot_copy_round_trips_bytes_and_never_writes_past_the_sentinel() {
        let original = vec![0xab; 32 * 1024 + 1];
        let encoded = BASE64.encode(&original);
        let mut written = Vec::new();
        copy_regular_snapshot(&encoded, original.len() as u64, &mut written).unwrap();
        assert_eq!(written, original);
        written.clear();
        assert!(copy_regular_snapshot("YWI=", 1, &mut written).is_err());
        assert!(written.len() <= 2);
    }

    #[test]
    fn streaming_capture_retains_the_existing_bytes_and_enforces_both_budgets() {
        let changes = [GuardedChange {
            path: "nested/café \"quotes\".txt".into(),
            before: GuardedFile::Regular {
                data: BASE64.encode(b"fixture\n"),
                mode: 0o640,
            },
            after: GuardedFile::Missing,
        }];
        let patch = b"fixture patch";
        let legacy_header = format!(
            "{GUARDED_CAPTURE_PREFIX}{}\n",
            BASE64.encode(serde_json::to_vec(&changes).unwrap())
        );
        let header_len = legacy_header.len() as u64;
        let capture_len = header_len + patch.len() as u64;
        let expected = [legacy_header.as_bytes(), patch].concat();

        assert_eq!(
            encode_guarded_capture_with_limits(
                &changes,
                patch,
                GuardedHeaderEncoding::Legacy,
                header_len,
                capture_len
            )
            .unwrap(),
            expected
        );
        for (header, capture) in [(header_len - 1, capture_len), (header_len, capture_len - 1)] {
            let error = encode_guarded_capture_with_limits(
                &changes,
                patch,
                GuardedHeaderEncoding::Legacy,
                header,
                capture,
            )
            .unwrap_err();
            assert!(error.message.contains("too large"));
        }
    }

    #[test]
    fn compact_header_is_one_line_and_preserves_snapshots_and_literal_paths() {
        let changes = vec![GuardedChange {
            path: "nested/quote \" café\ndiff --git a/fake b/fake".into(),
            before: GuardedFile::Regular {
                data: BASE64.encode(b"working\0"),
                mode: 0o640,
            },
            after: GuardedFile::Regular {
                data: BASE64.encode(b"indexed"),
                mode: 0o600,
            },
        }];
        let patch = b"reviewed patch";
        let encoding = GuardedHeaderEncoding::Compact;
        let header_len = encoding.prefix().len() + serde_json::to_vec(&changes).unwrap().len() + 1;
        let capture_len = header_len + patch.len();
        let capture = encode_guarded_capture_with_limits(
            &changes,
            patch,
            encoding,
            header_len as u64,
            capture_len as u64,
        )
        .unwrap();
        assert!(capture.starts_with(COMPACT_GUARDED_CAPTURE_PREFIX.as_bytes()));
        assert_eq!(
            capture.iter().position(|byte| *byte == b'\n'),
            Some(header_len - 1)
        );
        assert_eq!(
            read_guarded_header(&mut capture.as_slice()).unwrap(),
            changes
        );
        for (header, total) in [(header_len - 1, capture_len), (header_len, capture_len - 1)] {
            assert!(
                encode_guarded_capture_with_limits(
                    &changes,
                    patch,
                    encoding,
                    header as u64,
                    total as u64
                )
                .is_err()
            );
        }
        assert!(read_guarded_header(&mut &capture[..header_len - 1]).is_err());
        let old = encode_guarded_capture(&changes, patch).unwrap();
        assert!(old.starts_with(GUARDED_CAPTURE_PREFIX.as_bytes()));
        assert_eq!(read_guarded_header(&mut old.as_slice()).unwrap(), changes);
    }

    #[test]
    #[ignore = "Exercises a CTI-sized recovery capture; run separately to bound memory and disk use"]
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    fn discard_large_nested_untracked_batch_and_recover_exact_bytes() {
        use std::io::{BufWriter, Write};

        let repository = Repository::new();
        repository.baseline();
        let sizes = [55_277_605_u64, 5_291_092, 6_144_331, 1_871_127];
        let paths = [
            "data/enterprise.json",
            "data/ics.json",
            "data/mobile.json",
            "data/kev.json",
        ];
        fs::create_dir(repository.0.join("data")).unwrap();
        for (path, size) in paths.iter().zip(sizes) {
            let mut output = BufWriter::new(fs::File::create(repository.0.join(path)).unwrap());
            // Keep the generated text diff comparable to a large JSON file.
            let line =
                b"    1234567890, 1234567890, 1234567890, 1234567890, 1234567890, 1234567890\n";
            for _ in 0..size / line.len() as u64 {
                output.write_all(line).unwrap();
            }
            output
                .write_all(&line[..(size % line.len() as u64) as usize])
                .unwrap();
            output.flush().unwrap();
        }
        let fingerprints =
            paths.map(|path| recovery_content_fingerprint(&repository.0.join(path)).unwrap());
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        let plan = prepare_discard(&repository.0, None).unwrap();
        assert_eq!(plan.preview.untracked, paths.len());
        let id = execute_discard(&repository.0, &plan).unwrap();
        drop(plan);
        assert!(paths.iter().all(|path| !repository.0.join(path).exists()));
        let recoveries = discarded_change_recoveries(&repository.0).unwrap();
        assert!(
            recoveries
                .iter()
                .any(|capture| capture.id == id && capture.paths.len() == paths.len())
        );
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        assert_eq!(
            paths.map(|path| recovery_content_fingerprint(&repository.0.join(path)).unwrap()),
            fingerprints
        );
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
    }

    #[test]
    #[ignore = "Exercises two 55 MB snapshots; run separately to bound memory and disk use"]
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    fn discard_large_tracked_file_uses_compact_capture_and_recovers_original_bytes() {
        use std::io::Write;

        let repository = Repository::new();
        repository.baseline();
        let file = "_data_/mitre-attack/enterprise-attack.json";
        repository.write(file, b"indexed");
        let target = repository.0.join(file);
        let dataset_size = 55_277_605;
        OpenOptions::new()
            .write(true)
            .open(&target)
            .unwrap()
            .set_len(dataset_size)
            .unwrap();
        stage_all(&repository.0).unwrap();
        commit(&repository.0, "Track enterprise fixture").unwrap();
        let indexed_hash = recovery_content_fingerprint(&target).unwrap();
        OpenOptions::new()
            .write(true)
            .open(&target)
            .unwrap()
            .write_all(b"working")
            .unwrap();
        let working_hash = recovery_content_fingerprint(&target).unwrap();
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        let head = inspect_git(&repository.0, &["rev-parse", "HEAD"])
            .unwrap()
            .stdout;
        let plan = prepare_discard(&repository.0, Some(vec![file.into()])).unwrap();
        assert!(
            plan.mutation_patch
                .starts_with(COMPACT_GUARDED_CAPTURE_PREFIX.as_bytes())
        );
        assert_eq!(recovery_content_fingerprint(&target).unwrap(), working_hash);
        let capture = execute_discard(&repository.0, &plan).unwrap();
        drop(plan);
        assert_eq!(recovery_content_fingerprint(&target).unwrap(), indexed_hash);
        recover_discarded_changes(&repository.0, &capture, false).unwrap();
        assert_eq!(recovery_content_fingerprint(&target).unwrap(), working_hash);
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        assert_eq!(
            inspect_git(&repository.0, &["rev-parse", "HEAD"])
                .unwrap()
                .stdout,
            head
        );
    }

    #[cfg(unix)]
    #[test]
    fn individual_and_partial_nested_symlink_discards_are_refused_before_capture() {
        for tracked_nested in [false, true] {
            let repository = Repository::new();
            repository.baseline();
            let nested = "nested/selected.txt";
            if tracked_nested {
                repository.write(nested, b"nested baseline\n");
                stage_all(&repository.0).unwrap();
                commit(&repository.0, "Track nested file").unwrap();
                fs::remove_file(repository.0.join(nested)).unwrap();
                std::os::unix::fs::symlink("../tracked.txt", repository.0.join(nested)).unwrap();
            } else {
                fs::create_dir(repository.0.join("nested")).unwrap();
                std::os::unix::fs::symlink("../tracked.txt", repository.0.join(nested)).unwrap();
            }
            let contents = fs::read(repository.0.join(nested)).unwrap();
            let index = fs::read(repository.0.join(".git/index")).unwrap();

            let error = prepare_discard(&repository.0, Some(vec![nested.into()]))
                .err()
                .expect("nested file should not produce a discard plan");
            assert_eq!(error.kind, "repositoryFileRefused");
            assert!(error.message.contains(nested));

            let error =
                prepare_partial_discard_with_preview(&repository.0, nested, 0, None, Some(""))
                    .err()
                    .expect("partial discard should refuse nested symlinks");
            assert_eq!(error.kind, "repositoryFileRefused");
            assert_eq!(fs::read(repository.0.join(nested)).unwrap(), contents);
            assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
            assert!(
                discarded_change_recoveries(&repository.0)
                    .unwrap()
                    .is_empty()
            );
        }
    }

    #[test]
    fn bulk_discard_refuses_stale_file_and_index_previews() {
        let repository = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"first\n");
        let plan = prepare_discard(&repository.0, None).unwrap();
        repository.write("tracked.txt", b"second\n");
        assert_eq!(
            execute_discard(&repository.0, &plan).unwrap_err().kind,
            "staleDiscard"
        );
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"second\n"
        );
        let plan = prepare_discard(&repository.0, None).unwrap();
        repository.write("staged.txt", b"new index");
        stage_path(&repository.0, "staged.txt").unwrap();
        assert_eq!(
            execute_discard(&repository.0, &plan).unwrap_err().kind,
            "staleDiscard"
        );
        assert!(
            discarded_change_recoveries(&repository.0)
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn bulk_discard_recovery_refuses_conflicting_later_edits() {
        let repository = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"discarded\n");
        let id = execute_discard(
            &repository.0,
            &prepare_discard(&repository.0, None).unwrap(),
        )
        .unwrap();
        repository.write("tracked.txt", b"later work\n");
        assert!(recover_discarded_changes(&repository.0, &id, false).is_err());
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"later work\n"
        );
        assert!(!discarded_change_recoveries(&repository.0).unwrap()[0].restored);
    }

    #[test]
    fn bulk_discard_uses_literal_paths_and_includes_unloaded_status_entries() {
        let repository = Repository::new();
        repository.baseline();
        for index in 0..1010 {
            repository.write(&format!("new-{index}"), b"new");
        }
        repository.write(":(glob)*.txt", b"literal");
        assert!(
            status_with_entry_limit(&repository.0, 10)
                .unwrap()
                .entries_truncated
        );
        let plan = prepare_discard(&repository.0, None).unwrap();
        assert_eq!(plan.preview.paths.len(), 1011);
        execute_discard(&repository.0, &plan).unwrap();
        assert_eq!(read_status(&repository.0).unwrap().untracked, 0);
        assert!(repository.0.join("tracked.txt").exists());
    }

    #[test]
    fn bulk_discard_handles_unborn_repositories() {
        let repository = Repository::new();
        repository.write("new.txt", b"new");
        let id = execute_discard(
            &repository.0,
            &prepare_discard(&repository.0, None).unwrap(),
        )
        .unwrap();
        assert!(!repository.0.join("new.txt").exists());
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        assert_eq!(fs::read(repository.0.join("new.txt")).unwrap(), b"new");
    }

    #[test]
    fn bulk_discard_skips_conflicts_and_gitlinks() {
        let repository = Repository::new();
        repository.baseline();
        let oid = String::from_utf8_lossy(
            &run_git(&repository.0, &["rev-parse", "HEAD"])
                .unwrap()
                .stdout,
        )
        .trim()
        .to_owned();
        run_mutation(
            &repository.0,
            &[
                "update-index",
                "--add",
                "--cacheinfo",
                &format!("160000,{oid},submodule"),
            ],
            "create test gitlink",
        )
        .unwrap();
        run_mutation(
            &repository.0,
            &[
                "clone",
                "--no-hardlinks",
                "--no-local",
                repository.0.to_str().unwrap(),
                repository.0.join("submodule").to_str().unwrap(),
            ],
            "create test submodule checkout",
        )
        .unwrap();
        repository.write("submodule/dirty.txt", b"keep");
        let blob = run_git(&repository.0, &["rev-parse", "HEAD:tracked.txt"]).unwrap();
        let blob = String::from_utf8_lossy(&blob.stdout).trim().to_owned();
        let entries = format!("0 {}\\ttracked.txt\n100644 {blob} 1\\ttracked.txt\n100644 {blob} 2\\ttracked.txt\n100644 {blob} 3\\ttracked.txt\n", "0".repeat(40)).replace("\\t", "\t");
        run_git_with_input(
            &repository.0,
            &["update-index", "--index-info"],
            entries.as_bytes(),
            "create conflict",
        )
        .unwrap();
        repository.write("tracked.txt", b"conflicted work\n");
        repository.write("ordinary.txt", b"discard");
        let plan = prepare_discard(&repository.0, None).unwrap();
        assert!(
            plan.preview
                .skipped_paths
                .contains(&"tracked.txt".to_owned())
        );
        execute_discard(&repository.0, &plan).unwrap();
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"conflicted work\n"
        );
        assert!(repository.0.join("submodule/dirty.txt").exists());
    }

    #[test]
    fn bulk_discard_does_not_mutate_when_recovery_storage_is_unavailable() {
        let repository = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"keep\n");
        repository.write(".git/git-khronos-recovery", b"not a directory");
        let plan = prepare_discard(&repository.0, None).unwrap();
        assert!(execute_discard(&repository.0, &plan).is_err());
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"keep\n"
        );
    }

    #[test]
    #[cfg(unix)]
    fn discard_refuses_a_redirected_recovery_directory_without_external_writes() {
        use std::os::unix::fs::{PermissionsExt, symlink};
        let repository = Repository::new();
        let outside = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"keep this edit\n");
        let storage = outside.0.join("protected");
        fs::create_dir(&storage).unwrap();
        fs::set_permissions(&storage, fs::Permissions::from_mode(0o755)).unwrap();
        fs::write(storage.join("123.patch"), b"outside sentinel\n").unwrap();
        symlink(&storage, repository.0.join(".git/git-khronos-recovery")).unwrap();
        let plan = prepare_discard(&repository.0, None).unwrap();
        assert!(execute_discard(&repository.0, &plan).is_err());
        assert!(discarded_change_recoveries(&repository.0).is_err());
        assert!(delete_discard_recovery(&repository.0, "123").is_err());
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"keep this edit\n"
        );
        assert_eq!(
            fs::read(storage.join("123.patch")).unwrap(),
            b"outside sentinel\n"
        );
        assert_eq!(fs::read_dir(&storage).unwrap().count(), 1);
        assert_eq!(
            fs::metadata(&storage).unwrap().permissions().mode() & 0o777,
            0o755
        );
    }

    #[test]
    #[cfg(unix)]
    fn recovery_refuses_a_linked_capture_before_changing_files() {
        use std::os::unix::fs::symlink;
        let repository = Repository::new();
        let outside = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"captured edit\n");
        let id = execute_discard(
            &repository.0,
            &prepare_discard(&repository.0, None).unwrap(),
        )
        .unwrap();
        let capture = repository
            .0
            .join(format!(".git/git-khronos-recovery/{id}.patch"));
        let external = outside.0.join("outside.patch");
        fs::rename(&capture, &external).unwrap();
        symlink(&external, &capture).unwrap();
        let bytes = fs::read(&external).unwrap();
        assert!(recover_discarded_changes(&repository.0, &id, false).is_err());
        assert!(discarded_change_recoveries(&repository.0).is_err());
        assert!(delete_discard_recovery(&repository.0, &id).is_err());
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"base\n"
        );
        assert_eq!(fs::read(&external).unwrap(), bytes);
        assert!(fs::symlink_metadata(&capture).unwrap().is_symlink());
    }

    #[test]
    #[cfg(unix)]
    fn recovery_refuses_a_dangling_marker_link_without_creating_its_target() {
        use std::os::unix::fs::symlink;
        let repository = Repository::new();
        let outside = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"captured edit\n");
        let id = execute_discard(
            &repository.0,
            &prepare_discard(&repository.0, None).unwrap(),
        )
        .unwrap();
        let capture = repository
            .0
            .join(format!(".git/git-khronos-recovery/{id}.patch"));
        let marker = capture.with_extension("restored");
        let target = outside.0.join("must-not-be-created");
        symlink(&target, &marker).unwrap();
        assert!(recover_discarded_changes(&repository.0, &id, false).is_err());
        assert!(discarded_change_recoveries(&repository.0).is_err());
        assert!(delete_discard_recovery(&repository.0, &id).is_err());
        assert!(!target.exists());
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"base\n"
        );
        assert!(capture.is_file());
        assert!(fs::symlink_metadata(&marker).unwrap().is_symlink());
    }

    #[test]
    #[cfg(unix)]
    fn recovery_refuses_linked_state_metadata_without_deleting_the_capture() {
        use std::os::unix::fs::symlink;
        for pending in [false, true] {
            let repository = Repository::new();
            let outside = Repository::new();
            repository.baseline();
            repository.write("tracked.txt", b"captured edit\n");
            let id = execute_discard(
                &repository.0,
                &prepare_discard(&repository.0, None).unwrap(),
            )
            .unwrap();
            let capture = repository
                .0
                .join(format!(".git/git-khronos-recovery/{id}.patch"));
            let marker = capture.with_extension("restored");
            let metadata = if pending {
                marker.with_extension("restored.pending")
            } else {
                recovery_binding_file(&marker)
            };
            let target = outside.0.join("outside-metadata");
            fs::write(&target, b"external data").unwrap();
            symlink(&target, &metadata).unwrap();

            assert!(recover_discarded_changes(&repository.0, &id, false).is_err());
            assert!(discarded_change_recoveries(&repository.0).is_err());
            assert!(delete_discard_recovery(&repository.0, &id).is_err());
            assert_eq!(fs::read(&target).unwrap(), b"external data");
            assert!(capture.is_file());
            assert!(fs::symlink_metadata(metadata).unwrap().is_symlink());
            assert_eq!(
                fs::read(repository.0.join("tracked.txt")).unwrap(),
                b"base\n"
            );
        }
    }

    #[test]
    fn recovery_refuses_directory_entries_without_losing_the_capture() {
        for extension in ["patch", "restored"] {
            let repository = Repository::new();
            repository.baseline();
            repository.write("tracked.txt", b"captured edit\n");
            let id = execute_discard(
                &repository.0,
                &prepare_discard(&repository.0, None).unwrap(),
            )
            .unwrap();
            let capture = repository
                .0
                .join(format!(".git/git-khronos-recovery/{id}.patch"));
            let bytes = fs::read(&capture).unwrap();
            let invalid = capture.with_extension(extension);
            if extension == "patch" {
                fs::remove_file(&capture).unwrap();
            }
            fs::create_dir(&invalid).unwrap();
            assert_eq!(
                recover_discarded_changes(&repository.0, &id, false)
                    .unwrap_err()
                    .kind,
                "invalidRecoveryPath"
            );
            assert!(discarded_change_recoveries(&repository.0).is_err());
            assert!(delete_discard_recovery(&repository.0, &id).is_err());
            assert_eq!(
                fs::read(repository.0.join("tracked.txt")).unwrap(),
                b"base\n"
            );
            fs::remove_dir(&invalid).unwrap();
            if extension == "patch" {
                fs::write(&capture, &bytes).unwrap();
            } else {
                assert_eq!(fs::read(&capture).unwrap(), bytes);
            }
            recover_discarded_changes(&repository.0, &id, false).unwrap();
            assert_eq!(
                fs::read(repository.0.join("tracked.txt")).unwrap(),
                b"captured edit\n"
            );
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                assert_eq!(
                    fs::metadata(capture.with_extension("restored"))
                        .unwrap()
                        .permissions()
                        .mode()
                        & 0o777,
                    0o600
                );
            }
            recover_discarded_changes(&repository.0, &id, true).unwrap();
            delete_discard_recovery(&repository.0, &id).unwrap();
            assert!(
                discarded_change_recoveries(&repository.0)
                    .unwrap()
                    .is_empty()
            );
        }
    }

    #[test]
    fn discard_and_recovery_preserve_crlf_working_tree_contents() {
        let repository = Repository::new();
        repository.write(".gitattributes", b"tracked.txt text eol=crlf\n");
        repository.write("tracked.txt", b"base\r\n");
        stage_all(&repository.0).unwrap();
        commit(&repository.0, "CRLF baseline").unwrap();
        repository.write("tracked.txt", b"changed\r\n");
        let index = run_git(&repository.0, &["ls-files", "--stage", "-z"])
            .unwrap()
            .stdout;
        let plan = prepare_discard(&repository.0, Some(vec!["tracked.txt".to_owned()])).unwrap();
        let id = execute_discard(&repository.0, &plan).unwrap();
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"base\r\n"
        );
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"changed\r\n"
        );
        assert_eq!(
            run_git(&repository.0, &["ls-files", "--stage", "-z"])
                .unwrap()
                .stdout,
            index
        );
    }

    #[cfg(unix)]
    #[test]
    fn discard_capture_never_executes_an_untracked_text_converter() {
        use std::os::unix::fs::PermissionsExt;
        let repository = Repository::new();
        repository.write(".gitattributes", b"*.owned diff=owned\n");
        stage_all(&repository.0).unwrap();
        commit(&repository.0, "Attributes").unwrap();
        let script = repository.0.join(".git/owned-textconv");
        fs::write(
            &script,
            b"#!/bin/sh\nprintf called > .git/textconv-called\nprintf 'converted contents\\n'\n",
        )
        .unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o700)).unwrap();
        ensure_success(
            "configure owned converter",
            &run_git(
                &repository.0,
                &["config", "diff.owned.textconv", script.to_str().unwrap()],
            )
            .unwrap(),
        )
        .unwrap();
        let bytes = b"owned raw contents\0\xff\n";
        repository.write("payload.owned", bytes);
        let plan = prepare_discard(&repository.0, Some(vec!["payload.owned".to_owned()])).unwrap();
        assert!(!repository.0.join(".git/textconv-called").exists());
        let id = execute_discard(&repository.0, &plan).unwrap();
        assert!(!repository.0.join("payload.owned").exists());
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        assert_eq!(fs::read(repository.0.join("payload.owned")).unwrap(), bytes);
        assert!(!repository.0.join(".git/textconv-called").exists());
    }

    #[cfg(unix)]
    #[test]
    fn discard_and_recovery_preserve_reversible_clean_smudge_filters() {
        let repository = Repository::new();
        repository.write(".gitattributes", b"*.owned filter=owned\n");
        for (key, value) in [
            ("filter.owned.clean", "sed 's/^WORK://'"),
            ("filter.owned.smudge", "sed 's/^/WORK:/'"),
        ] {
            ensure_success(
                "configure owned conversion",
                &run_git(&repository.0, &["config", key, value]).unwrap(),
            )
            .unwrap();
        }
        repository.write("tracked.owned", b"WORK:base\n");
        stage_all(&repository.0).unwrap();
        commit(&repository.0, "Filtered baseline").unwrap();
        assert_eq!(
            run_git(&repository.0, &["show", ":tracked.owned"])
                .unwrap()
                .stdout,
            b"base\n"
        );
        repository.write("tracked.owned", b"WORK:changed\n");
        let index = run_git(&repository.0, &["ls-files", "--stage", "-z"])
            .unwrap()
            .stdout;
        let plan = prepare_discard(&repository.0, Some(vec!["tracked.owned".to_owned()])).unwrap();
        let id = execute_discard(&repository.0, &plan).unwrap();
        assert_eq!(
            fs::read(repository.0.join("tracked.owned")).unwrap(),
            b"WORK:base\n"
        );
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        assert_eq!(
            fs::read(repository.0.join("tracked.owned")).unwrap(),
            b"WORK:changed\n"
        );
        assert_eq!(
            run_git(&repository.0, &["ls-files", "--stage", "-z"])
                .unwrap()
                .stdout,
            index
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn stash_hunk_preserves_index_and_unselected_changes() {
        assert_stash_hunk_preserves_index_and_unselected_changes("tracked.txt");
    }

    #[test]
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    fn stash_nested_hunk_preserves_index_and_unselected_changes() {
        assert_stash_hunk_preserves_index_and_unselected_changes("packages/core/café notes.txt");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn mixed_stash_plan_preserves_unrelated_changes_and_refuses_stale_or_overlapping_hunks() {
        let repo = Repository::new();
        let file = "mixed.txt";
        let base: String = (1..=80).map(|row| format!("line {row:02}\n")).collect();
        repo.write(file, base.as_bytes());
        repo.write("sibling.txt", b"unrelated base\n");
        stage_all(&repo.0).unwrap();
        commit(&repo.0, "Base").unwrap();
        let head = git_stdout(&repo.0, &["rev-parse", "HEAD"]).unwrap();
        let kept_index = base.replace("line 03\n", "kept staged\nextra staged\n");
        let live_index = kept_index.replace("line 12\n", "selected stage\n");
        repo.write(file, live_index.as_bytes());
        repo.write("sibling.txt", b"unrelated staged change\n");
        stage_all(&repo.0).unwrap();
        let live_work = live_index
            .replace("line 50\n", "selected work\n")
            .replace("line 71\n", "kept work\n");
        repo.write(file, live_work.as_bytes());
        repo.write("sibling.txt", b"unrelated working change\n");
        let side = |staged, hunks| MixedStashHunkSide {
            patch: working_tree_file_diff(&repo.0, file, staged).unwrap().patch,
            hunks,
        };
        let mut selection = MixedStashHunkSelection {
            file: file.into(),
            staged: Some(side(true, vec![1])),
            unstaged: Some(side(false, vec![0])),
        };
        let before_index = fs::read(repo.0.join(".git/index")).unwrap();
        let prepare = |selection: &MixedStashHunkSelection| {
            prepare_mixed_stash_hunks(
                &repo.0,
                std::slice::from_ref(selection),
                head.trim(),
                Some("main"),
            )
        };
        let plan = prepare(&selection).unwrap();
        let reviewed = &plan.files()[0];
        let only_staged = base.replace("line 12\n", "selected stage\n");
        assert_eq!(reviewed.stash_index, only_staged.as_bytes());
        assert_eq!(
            reviewed.stash_worktree,
            only_staged
                .replace("line 50\n", "selected work\n")
                .as_bytes()
        );
        assert_eq!(reviewed.cleanup_index, kept_index.as_bytes());
        assert_eq!(
            reviewed.cleanup_worktree,
            kept_index.replace("line 71\n", "kept work\n").as_bytes()
        );
        plan.verify_current(&repo.0).unwrap();
        assert_eq!(fs::read(repo.0.join(".git/index")).unwrap(), before_index);
        assert_eq!(fs::read(repo.0.join(file)).unwrap(), live_work.as_bytes());
        assert_eq!(
            fs::read(repo.0.join("sibling.txt")).unwrap(),
            b"unrelated working change\n"
        );
        assert!(git_stdout(&repo.0, &["stash", "list"]).unwrap().is_empty());

        let overlap = live_work.replace("selected stage\n", "also edited in working tree\n");
        repo.write(file, overlap.as_bytes());
        assert_eq!(
            plan.verify_current(&repo.0).unwrap_err().kind,
            "staleMixedStashHunks"
        );
        selection.unstaged = Some(side(false, vec![1]));
        assert_eq!(
            prepare(&selection).err().unwrap().kind,
            "overlappingMixedStashHunks"
        );
        assert_eq!(fs::read(repo.0.join(".git/index")).unwrap(), before_index);
        assert_eq!(fs::read(repo.0.join(file)).unwrap(), overlap.as_bytes());
        assert!(git_stdout(&repo.0, &["stash", "list"]).unwrap().is_empty());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn mixed_stash_plan_handles_staged_only_file_and_keeps_external_index_scope() {
        let repo = Repository::new();
        repo.write("selected.txt", b"before\n");
        repo.write("sibling.txt", b"sibling before\n");
        stage_all(&repo.0).unwrap();
        commit(&repo.0, "Base").unwrap();
        repo.write("selected.txt", b"selected staged\n");
        stage_path(&repo.0, "selected.txt").unwrap();
        let head = git_stdout(&repo.0, &["rev-parse", "HEAD"]).unwrap();
        let selection = MixedStashHunkSelection {
            file: "selected.txt".into(),
            staged: Some(MixedStashHunkSide {
                patch: working_tree_file_diff(&repo.0, "selected.txt", true)
                    .unwrap()
                    .patch,
                hunks: vec![0],
            }),
            unstaged: None,
        };
        let plan =
            prepare_mixed_stash_hunks(&repo.0, &[selection], head.trim(), Some("main")).unwrap();
        let file = &plan.files()[0];
        assert_eq!(file.stash_index, b"selected staged\n");
        assert_eq!(file.stash_worktree, b"selected staged\n");
        assert_eq!(file.cleanup_index, b"before\n");
        assert_eq!(file.cleanup_worktree, b"before\n");
        repo.write("sibling.txt", b"external sibling stage\n");
        stage_path(&repo.0, "sibling.txt").unwrap();
        let new_index = fs::read(repo.0.join(".git/index")).unwrap();
        plan.verify_current(&repo.0).unwrap();
        assert_eq!(fs::read(repo.0.join(".git/index")).unwrap(), new_index);
        repo.write(".gitattributes", b"selected.txt filter=owned\n");
        assert_eq!(
            plan.verify_current(&repo.0).unwrap_err().kind,
            "unsupportedMixedStashHunks"
        );
        fs::remove_file(repo.0.join(".gitattributes")).unwrap();
        ensure_success(
            "set fixture index flag",
            &run_git(
                &repo.0,
                &["update-index", "--skip-worktree", "selected.txt"],
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(
            plan.verify_current(&repo.0).unwrap_err().kind,
            "unsupportedMixedStashHunks"
        );
        assert_eq!(
            fs::read(repo.0.join("selected.txt")).unwrap(),
            b"selected staged\n"
        );
        assert_eq!(
            git_stdout(&repo.0, &["show", ":sibling.txt"]).unwrap(),
            "external sibling stage\n"
        );
        assert!(git_stdout(&repo.0, &["stash", "list"]).unwrap().is_empty());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn mixed_stash_publishes_separate_scopes_and_preserves_a_sibling_stage() {
        let repo = Repository::new();
        let file = "mixed.txt";
        let base: String = (1..=64).map(|row| format!("line {row:02}\n")).collect();
        repo.write(file, base.as_bytes());
        repo.write("sibling.txt", b"before\n");
        stage_all(&repo.0).unwrap();
        commit(&repo.0, "Base").unwrap();
        let head = git_stdout(&repo.0, &["rev-parse", "HEAD"]).unwrap();
        let index = base.replace("line 08\n", "selected stage\n");
        let stash_worktree = index.replace("line 32\n", "selected work\n");
        let remaining = base.replace("line 60\n", "keep working edit\n");
        repo.write(file, index.as_bytes());
        stage_path(&repo.0, file).unwrap();
        repo.write(
            file,
            stash_worktree
                .replace("line 60\n", "keep working edit\n")
                .as_bytes(),
        );
        let plan = prepare_mixed_stash_hunks(
            &repo.0,
            &[MixedStashHunkSelection {
                file: file.into(),
                staged: Some(MixedStashHunkSide {
                    patch: working_tree_file_diff(&repo.0, file, true).unwrap().patch,
                    hunks: vec![0],
                }),
                unstaged: Some(MixedStashHunkSide {
                    patch: working_tree_file_diff(&repo.0, file, false).unwrap().patch,
                    hunks: vec![0],
                }),
            }],
            head.trim(),
            Some("main"),
        )
        .unwrap();
        repo.write("sibling.txt", b"external sibling stage\n");
        stage_path(&repo.0, "sibling.txt").unwrap();
        repo.write("sibling.txt", b"unrelated working\n");
        stash_prepared_mixed_hunks(&repo.0, &plan).unwrap();
        assert_eq!(git_stdout(&repo.0, &["rev-parse", "HEAD"]).unwrap(), head);
        assert_eq!(git_stdout(&repo.0, &["show", ":mixed.txt"]).unwrap(), base);
        assert_eq!(fs::read(repo.0.join(file)).unwrap(), remaining.as_bytes());
        assert_eq!(
            git_stdout(&repo.0, &["show", ":sibling.txt"]).unwrap(),
            "external sibling stage\n"
        );
        assert_eq!(
            fs::read(repo.0.join("sibling.txt")).unwrap(),
            b"unrelated working\n"
        );
        assert_eq!(
            git_stdout(&repo.0, &["show", "stash@{0}^2:mixed.txt"]).unwrap(),
            index
        );
        assert_eq!(
            git_stdout(&repo.0, &["show", "stash@{0}:mixed.txt"]).unwrap(),
            stash_worktree
        );
        assert_eq!(
            git_stdout(&repo.0, &["show", "stash@{0}:sibling.txt"]).unwrap(),
            "before\n"
        );
        assert_eq!(
            git_stdout(&repo.0, &["stash", "list"])
                .unwrap()
                .lines()
                .count(),
            1
        );
        assert!(!repo.0.join(".git/index.lock").exists());
        let recoveries = discarded_change_recoveries(&repo.0).unwrap();
        assert_eq!(recoveries.len(), 1);
        assert_eq!(recoveries[0].paths, [file]);
        let stash = git_stdout(&repo.0, &["rev-parse", "refs/stash"]).unwrap();
        let peer = Repository::new();
        ensure_success(
            "clone an owned disposable restore peer",
            &run_git(
                &peer.0,
                &[
                    "clone",
                    "--shared",
                    "--",
                    repo.0.to_str().unwrap(),
                    "restore-peer",
                ],
            )
            .unwrap(),
        )
        .unwrap();
        let peer = peer.0.join("restore-peer");
        ensure_success(
            "restore both scopes with stock Git",
            &run_git(&peer, &["stash", "apply", "--index", stash.trim()]).unwrap(),
        )
        .unwrap();
        assert_eq!(git_stdout(&peer, &["show", ":mixed.txt"]).unwrap(), index);
        assert_eq!(
            fs::read(peer.join(file)).unwrap(),
            stash_worktree.as_bytes()
        );
        for (start, end, staged) in [
            ("stash@{0}^1", "stash@{0}^2", true),
            ("stash@{0}^2", "stash@{0}", false),
        ] {
            ensure_success(
                "reset the owned restore peer",
                &run_git(&peer, &["reset", "--hard", head.trim()]).unwrap(),
            )
            .unwrap();
            let patch = run_git(&repo.0, &["diff", "--binary", start, end, "--", file]).unwrap();
            ensure_success("read one saved scope", &patch).unwrap();
            let args = if staged {
                vec!["apply", "--cached", "-"]
            } else {
                vec!["apply", "-"]
            };
            ensure_success(
                "apply only one saved scope",
                &run_git_with_input_environment(&peer, &args, &patch.stdout, &[]).unwrap(),
            )
            .unwrap();
            assert_eq!(
                git_stdout(&peer, &["show", ":mixed.txt"]).unwrap(),
                if staged {
                    index.as_str()
                } else {
                    base.as_str()
                }
            );
            let worktree = if staged {
                base.clone()
            } else {
                base.replace("line 32\n", "selected work\n")
            };
            assert_eq!(fs::read(peer.join(file)).unwrap(), worktree.as_bytes());
            assert_eq!(fs::read(peer.join("sibling.txt")).unwrap(), b"before\n");
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn mixed_stash_refuses_drift_before_store_and_preserves_stash_after_store() {
        use super::mixed_stash_hunks::{MixedStashStep, execute};
        for after in [false, true] {
            let repo = Repository::new();
            let file = "target.txt";
            repo.write(file, b"before\n");
            stage_all(&repo.0).unwrap();
            commit(&repo.0, "Base").unwrap();
            let head = git_stdout(&repo.0, &["rev-parse", "HEAD"]).unwrap();
            repo.write(file, b"reviewed stage\n");
            stage_path(&repo.0, file).unwrap();
            let plan = prepare_mixed_stash_hunks(
                &repo.0,
                &[MixedStashHunkSelection {
                    file: file.into(),
                    staged: Some(MixedStashHunkSide {
                        patch: working_tree_file_diff(&repo.0, file, true).unwrap().patch,
                        hunks: vec![0],
                    }),
                    unstaged: None,
                }],
                head.trim(),
                Some("main"),
            )
            .unwrap();
            let original_index = fs::read(repo.0.join(".git/index")).unwrap();
            let index_lock = repo.0.join(".git/index.lock");
            fs::write(&index_lock, b"external Git lock").unwrap();
            assert_eq!(
                stash_prepared_mixed_hunks(&repo.0, &plan).unwrap_err().kind,
                "mixedStashIndexLocked"
            );
            assert_eq!(fs::read(&index_lock).unwrap(), b"external Git lock");
            fs::remove_file(index_lock).unwrap();
            let step = if after {
                MixedStashStep::AfterPublication
            } else {
                MixedStashStep::BeforePublication
            };
            let error = execute(&repo.0, &plan, |current| {
                if current == step {
                    repo.write(file, b"external rewrite\n");
                }
            })
            .unwrap_err();
            let count = git_stdout(&repo.0, &["stash", "list"])
                .unwrap()
                .lines()
                .count();
            if after {
                assert_eq!(error.kind, "stashHunkSavedWithWarning");
                assert_eq!(count, 1);
                assert_eq!(discarded_change_recoveries(&repo.0).unwrap().len(), 1);
                assert_eq!(
                    git_stdout(&repo.0, &["show", "stash@{0}^2:target.txt"]).unwrap(),
                    "reviewed stage\n"
                );
            } else {
                assert_eq!(error.kind, "staleMixedStashHunks");
                assert_eq!(count, 0);
            }
            assert_eq!(fs::read(repo.0.join(file)).unwrap(), b"external rewrite\n");
            assert_eq!(fs::read(repo.0.join(".git/index")).unwrap(), original_index);
            assert!(!repo.0.join(".git/index.lock").exists());
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn stash_reviewed_hunk_batch_keeps_unselected_edits_and_index_or_refuses_all() {
        let repository = Repository::new();
        let base = (1..=64)
            .map(|row| format!("line {row:02}\n"))
            .collect::<String>();
        repository.write("first.txt", base.as_bytes());
        repository.write("second.txt", base.as_bytes());
        repository.write("index.txt", b"before\n");
        stage_all(&repository.0).unwrap();
        commit(&repository.0, "Batch baseline").unwrap();
        let head = git_stdout(&repository.0, &["rev-parse", "HEAD"]).unwrap();
        let branch = git_stdout(&repository.0, &["symbolic-ref", "--short", "HEAD"]).unwrap();
        let first = base
            .replace("line 05\n", "selected first\ninserted selected\n")
            .replace("line 30\n", "unselected first\ninserted unselected\n")
            .replace("line 55\n", "");
        let second = base
            .replace("line 05\n", "unselected second\n")
            .replace("line 55\n", "selected second\n");
        repository.write("first.txt", first.as_bytes());
        repository.write("second.txt", second.as_bytes());
        repository.write("index.txt", b"must stay staged\n");
        stage_path(&repository.0, "index.txt").unwrap();
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        let first_patch = working_tree_file_diff(&repository.0, "first.txt", false)
            .unwrap()
            .patch;
        let second_patch = working_tree_file_diff(&repository.0, "second.txt", false)
            .unwrap()
            .patch;
        assert_eq!(first_patch.matches("@@ -").count(), 3);
        assert_eq!(second_patch.matches("@@ -").count(), 2);

        let selected = [
            StashHunkSelection {
                file: "first.txt",
                hunk_indices: &[2, 0],
                expected_patch: &first_patch,
            },
            StashHunkSelection {
                file: "second.txt",
                hunk_indices: &[1],
                expected_patch: &second_patch,
            },
        ];
        let stale = second.replace("selected second", "changed after review");
        repository.write("second.txt", stale.as_bytes());
        let error =
            stash_reviewed_hunks(&repository.0, &selected, head.trim(), Some(branch.trim()))
                .unwrap_err();
        assert_eq!(error.kind, "staleDiffSelection");
        assert!(
            git_stdout(&repository.0, &["stash", "list"])
                .unwrap()
                .is_empty()
        );
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read_to_string(repository.0.join("first.txt")).unwrap(),
            first
        );
        assert_eq!(
            fs::read_to_string(repository.0.join("second.txt")).unwrap(),
            stale
        );

        repository.write("second.txt", second.as_bytes());
        stash_reviewed_hunks(&repository.0, &selected, head.trim(), Some(branch.trim())).unwrap();
        assert_eq!(
            git_stdout(&repository.0, &["stash", "list"])
                .unwrap()
                .lines()
                .count(),
            1
        );
        assert_eq!(
            git_stdout(&repository.0, &["rev-parse", "HEAD"]).unwrap(),
            head
        );
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read_to_string(repository.0.join("first.txt")).unwrap(),
            base.replace("line 30\n", "unselected first\ninserted unselected\n")
        );
        assert_eq!(
            fs::read_to_string(repository.0.join("second.txt")).unwrap(),
            base.replace("line 05\n", "unselected second\n")
        );
        assert_eq!(
            git_stdout(&repository.0, &["show", "stash@{0}:first.txt"]).unwrap(),
            base.replace("line 05\n", "selected first\ninserted selected\n")
                .replace("line 55\n", "")
        );
        assert_eq!(
            git_stdout(&repository.0, &["show", "stash@{0}:second.txt"]).unwrap(),
            base.replace("line 55\n", "selected second\n")
        );
        assert_eq!(
            git_stdout(&repository.0, &["show", ":index.txt"]).unwrap(),
            "must stay staged\n"
        );
    }

    #[cfg(target_os = "linux")]
    fn assert_stash_hunk_preserves_index_and_unselected_changes(file: &str) {
        let repository = Repository::new();
        let base = (1..=24)
            .map(|row| format!("line {row:02}\n"))
            .collect::<String>();
        repository.write(file, base.as_bytes());
        repository.write("other.txt", b"before\n");
        stage_all(&repository.0).unwrap();
        commit(&repository.0, "Baseline").unwrap();
        let head = git_stdout(&repository.0, &["rev-parse", "HEAD"]).unwrap();
        let branch = git_stdout(&repository.0, &["symbolic-ref", "--short", "HEAD"]).unwrap();
        let sibling = base.replace("line 03", "keep this edit");
        let reviewed = sibling.replace("line 22", "save this edit");
        repository.write(file, reviewed.as_bytes());
        repository.write("other.txt", b"staged elsewhere\n");
        stage_path(&repository.0, "other.txt").unwrap();
        repository.write("untracked.txt", b"untracked bytes\n");
        let patch = working_tree_file_diff(&repository.0, file, false)
            .unwrap()
            .patch;
        let index = fs::read(repository.0.join(".git/index")).unwrap();

        stash_reviewed_hunk(
            &repository.0,
            file,
            1,
            &patch,
            head.trim(),
            Some(branch.trim()),
        )
        .unwrap();

        assert_eq!(
            fs::read_to_string(repository.0.join(file)).unwrap(),
            sibling
        );
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        assert_eq!(
            git_stdout(&repository.0, &["rev-parse", "HEAD"]).unwrap(),
            head
        );
        assert_eq!(
            git_stdout(
                &repository.0,
                &[
                    "-c",
                    "core.quotepath=false",
                    "diff",
                    "--name-only",
                    "stash@{0}^1",
                    "stash@{0}"
                ]
            )
            .unwrap()
            .trim(),
            file
        );
        assert_eq!(
            git_stdout(&repository.0, &["rev-parse", "stash@{0}^2^{tree}"]).unwrap(),
            git_stdout(&repository.0, &["rev-parse", "HEAD^{tree}"]).unwrap()
        );
        assert_eq!(
            fs::read(repository.0.join("untracked.txt")).unwrap(),
            b"untracked bytes\n"
        );
        let stored = git_stdout(&repository.0, &["show", &format!("stash@{{0}}:{file}")]).unwrap();
        assert_eq!(stored, base.replace("line 22", "save this edit"));
        let oid = git_stdout(&repository.0, &["rev-parse", "stash@{0}"]).unwrap();
        apply_stashed_file(&repository.0, "stash@{0}", oid.trim(), file, None).unwrap();
        assert_eq!(
            fs::read_to_string(repository.0.join(file)).unwrap(),
            reviewed
        );
    }

    #[test]
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    fn stash_nested_hunk_preserves_moved_parent_and_stash_after_publication() {
        use std::os::unix::fs::PermissionsExt;

        let repository = Repository::new();
        let outside = Repository::new();
        let file = "nested/file";
        repository.write(file, b"base\n");
        stage_all(&repository.0).unwrap();
        commit(&repository.0, "Baseline").unwrap();
        repository.write(file, b"reviewed\n");
        outside.write("file", b"unrelated\n");
        let patch = working_tree_file_diff(&repository.0, file, false)
            .unwrap()
            .patch;
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        let head = git_stdout(&repository.0, &["rev-parse", "HEAD"]).unwrap();
        let outside_name = outside.0.file_name().unwrap().to_str().unwrap();
        let hook = repository.0.join(".git/hooks/reference-transaction");
        fs::write(&hook, format!(
            "#!/bin/sh\nif [ \"$1\" = committed ]; then\n  mv -- nested '../{outside_name}/moved' && ln -s -- '../{outside_name}' nested\nfi\n"
        )).unwrap();
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o700)).unwrap();

        let error = stash_reviewed_hunk(&repository.0, file, 0, &patch, head.trim(), Some("main"))
            .unwrap_err();
        assert_eq!(error.kind, "stashHunkSavedWithWarning");
        assert_eq!(
            git_stdout(&repository.0, &["show", "stash@{0}:nested/file"]).unwrap(),
            "reviewed\n"
        );
        assert_eq!(
            fs::read(outside.0.join("moved/file")).unwrap(),
            b"reviewed\n"
        );
        assert_eq!(fs::read(outside.0.join("file")).unwrap(), b"unrelated\n");
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
    }

    #[cfg(target_os = "linux")]
    fn git_stdout(path: &Path, args: &[&str]) -> Result<String, AppError> {
        let output = run_git(path, args)?;
        ensure_success("inspect the fixture", &output)?;
        Ok(String::from_utf8(output.stdout).unwrap())
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn stash_hunk_refuses_stale_checkout_patch_and_mixed_file() {
        let repository = Repository::new();
        repository.baseline();
        let head = git_stdout(&repository.0, &["rev-parse", "HEAD"]).unwrap();
        let branch = git_stdout(&repository.0, &["symbolic-ref", "--short", "HEAD"]).unwrap();
        let save = |patch: &str| {
            stash_reviewed_hunk(
                &repository.0,
                "tracked.txt",
                0,
                patch,
                head.trim(),
                Some(branch.trim()),
            )
        };
        repository.write("tracked.txt", b"reviewed\n");
        let patch = working_tree_file_diff(&repository.0, "tracked.txt", false)
            .unwrap()
            .patch;
        run_mutation(
            &repository.0,
            &["switch", "-c", "same-tip"],
            "switch fixture branch",
        )
        .unwrap();
        assert_eq!(save(&patch).unwrap_err().kind, "staleStashCheckout");
        run_mutation(
            &repository.0,
            &["switch", branch.trim()],
            "restore fixture branch",
        )
        .unwrap();
        stage_path(&repository.0, "tracked.txt").unwrap();
        repository.write("tracked.txt", b"later edit\n");
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        assert_eq!(save(&patch).unwrap_err().kind, "staleDiffSelection");
        let mixed = working_tree_file_diff(&repository.0, "tracked.txt", false)
            .unwrap()
            .patch;
        assert_eq!(save(&mixed).unwrap_err().kind, "stashHunkHasStagedChanges");
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"later edit\n"
        );
        assert!(
            git_stdout(&repository.0, &["stash", "list"])
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn stash_hunk_preserves_new_edit_if_worktree_changes_after_publication() {
        use std::os::unix::fs::PermissionsExt;

        let repository = Repository::new();
        repository.baseline();
        let head = git_stdout(&repository.0, &["rev-parse", "HEAD"]).unwrap();
        let branch = git_stdout(&repository.0, &["symbolic-ref", "--short", "HEAD"]).unwrap();
        repository.write("tracked.txt", b"reviewed\n");
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        let patch = working_tree_file_diff(&repository.0, "tracked.txt", false)
            .unwrap()
            .patch;
        let hook = repository.0.join(".git/hooks/reference-transaction");
        fs::write(&hook, b"#!/bin/sh\nif [ \"$1\" = committed ]; then\n  printf 'later edit\\n' > tracked.txt\nfi\n").unwrap();
        fs::set_permissions(hook, fs::Permissions::from_mode(0o700)).unwrap();

        let error = stash_reviewed_hunk(
            &repository.0,
            "tracked.txt",
            0,
            &patch,
            head.trim(),
            Some(branch.trim()),
        )
        .unwrap_err();
        assert_eq!(error.kind, "stashHunkSavedWithWarning");
        assert_eq!(
            git_stdout(&repository.0, &["show", "stash@{0}:tracked.txt"]).unwrap(),
            "reviewed\n"
        );
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"later edit\n"
        );
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn partial_discard_refuses_a_stale_review_without_capture_or_index_changes() {
        for selected_lines in [false, true] {
            for changed_index in [false, true] {
                let repository = Repository::new();
                repository.baseline();
                repository.write("tracked.txt", b"reviewed\n");
                let preview = working_tree_file_diff(&repository.0, "tracked.txt", false).unwrap();
                if changed_index {
                    stage_path(&repository.0, "tracked.txt").unwrap();
                }
                repository.write("tracked.txt", b"later edit\n");
                let index = run_git(&repository.0, &["ls-files", "--stage", "-z"])
                    .unwrap()
                    .stdout;
                let lines = selected_lines.then_some([0usize, 1]);
                let error = prepare_partial_discard_with_preview(
                    &repository.0,
                    "tracked.txt",
                    0,
                    lines.as_ref().map(|lines| lines.as_slice()),
                    Some(&preview.patch),
                )
                .err()
                .expect("stale review must fail");
                assert_eq!(error.kind, "staleDiffSelection");
                assert_eq!(
                    fs::read(repository.0.join("tracked.txt")).unwrap(),
                    b"later edit\n"
                );
                assert_eq!(
                    run_git(&repository.0, &["ls-files", "--stage", "-z"])
                        .unwrap()
                        .stdout,
                    index
                );
                assert!(
                    discarded_change_recoveries(&repository.0)
                        .unwrap()
                        .is_empty()
                );
            }
        }
    }

    #[test]
    fn partial_discard_rechecks_the_displayed_preview_before_capture_creation() {
        let repository = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"reviewed\n");
        let preview = working_tree_file_diff(&repository.0, "tracked.txt", false).unwrap();
        let plan = prepare_partial_discard_with_preview(
            &repository.0,
            "tracked.txt",
            0,
            None,
            Some(&preview.patch),
        )
        .unwrap();
        ensure_success(
            "change displayed object abbreviation",
            &run_git(&repository.0, &["config", "core.abbrev", "20"]).unwrap(),
        )
        .unwrap();
        let error = execute_discard(&repository.0, &plan).unwrap_err();
        assert_eq!(error.kind, "staleDiffSelection");
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"reviewed\n"
        );
        assert!(
            discarded_change_recoveries(&repository.0)
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn bulk_discard_and_recovery_ignore_diff_presentation_configuration() {
        let repository = Repository::new();
        repository.baseline();
        repository.write("tracked.txt", b"changed\n");
        repository.write("new.txt", b"new contents\n");
        for (key, value) in [
            ("diff.context", "0"),
            ("diff.noprefix", "true"),
            ("diff.mnemonicPrefix", "true"),
        ] {
            ensure_success(
                "configure diff presentation",
                &run_git(&repository.0, &["config", key, value]).unwrap(),
            )
            .unwrap();
        }
        let plan = prepare_discard(&repository.0, None).unwrap();
        let id = execute_discard(&repository.0, &plan).unwrap();
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"base\n"
        );
        assert!(!repository.0.join("new.txt").exists());
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        assert_eq!(
            fs::read(repository.0.join("tracked.txt")).unwrap(),
            b"changed\n"
        );
        assert_eq!(
            fs::read(repository.0.join("new.txt")).unwrap(),
            b"new contents\n"
        );
        assert!(
            run_git(&repository.0, &["diff", "--cached", "--name-only"])
                .unwrap()
                .stdout
                .is_empty()
        );
    }

    #[test]
    fn partial_discard_uses_displayed_hunks_despite_git_diff_configuration() {
        for selected_lines in [false, true] {
            let repository = Repository::new();
            let original = (1..=20)
                .map(|line| format!("line {line}\n"))
                .collect::<String>();
            repository.write("forest", original.as_bytes());
            stage_all(&repository.0).unwrap();
            commit(&repository.0, "Original").unwrap();
            for (key, value) in [
                ("diff.context", "0"),
                ("diff.noprefix", "true"),
                ("diff.mnemonicPrefix", "true"),
            ] {
                ensure_success(
                    "configure diff presentation",
                    &run_git(&repository.0, &["config", key, value]).unwrap(),
                )
                .unwrap();
            }
            let changed = original
                .replace("line 2\n", "changed two\n")
                .replace("line 5\n", "changed five\n")
                .replace("line 15\n", "changed fifteen\n");
            repository.write("forest", changed.as_bytes());
            let displayed = working_tree_file_diff(&repository.0, "forest", false).unwrap();
            assert_eq!(displayed.patch.matches("@@ -").count(), 2);
            let lines = selected_lines.then_some([0usize, 1]);
            let plan = prepare_partial_discard(
                &repository.0,
                "forest",
                0,
                lines.as_ref().map(|lines| lines.as_slice()),
            )
            .unwrap();
            let id = execute_discard(&repository.0, &plan).unwrap();
            let remaining = fs::read_to_string(repository.0.join("forest")).unwrap();
            assert!(remaining.contains("line 2\n"));
            assert_eq!(remaining.contains("changed five\n"), selected_lines);
            assert!(remaining.contains("changed fifteen\n"));
            assert!(
                run_git(&repository.0, &["diff", "--cached", "--name-only"])
                    .unwrap()
                    .stdout
                    .is_empty()
            );
            recover_discarded_changes(&repository.0, &id, false).unwrap();
            assert_eq!(
                fs::read_to_string(repository.0.join("forest")).unwrap(),
                changed
            );
        }
    }

    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    #[test]
    fn nested_hunk_discard_preserves_other_edits_and_recovers_reviewed_bytes() {
        let repository = Repository::new();
        let file = "src/deep/résumé notes.txt";
        let original = (1..=24)
            .map(|line| format!("line {line}\n"))
            .collect::<String>();
        repository.write(file, original.as_bytes());
        repository.write("src/sibling.txt", b"baseline sibling\n");
        stage_all(&repository.0).unwrap();
        commit(&repository.0, "Original").unwrap();

        let staged = original.replace("line 8\n", "staged eight\n");
        repository.write(file, staged.as_bytes());
        stage_all(&repository.0).unwrap();
        let remaining = staged.replace("line 17\n", "keep seventeen\n");
        let working = remaining.replace("line 2\n", "discard two\n");
        repository.write(file, working.as_bytes());
        repository.write("src/sibling.txt", b"keep sibling\n");
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        let head = discard_checkout(&repository.0).unwrap();
        let displayed = working_tree_file_diff(&repository.0, file, false).unwrap();
        assert_eq!(displayed.patch.matches("@@ -").count(), 2);

        for (lines, expected) in [
            (Some(&[0][..]), Some(displayed.patch.as_str())),
            (None, None),
        ] {
            let result =
                prepare_partial_discard_with_preview(&repository.0, file, 0, lines, expected);
            assert_eq!(result.err().unwrap().kind, "repositoryFileRefused");
        }

        let plan = prepare_partial_discard_with_preview(
            &repository.0,
            file,
            0,
            None,
            Some(&displayed.patch),
        )
        .unwrap();
        let id = execute_discard(&repository.0, &plan).unwrap();
        assert_eq!(
            fs::read(repository.0.join(file)).unwrap(),
            remaining.as_bytes()
        );
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        drop(plan);
        let saved = discarded_change_recoveries(&repository.0).unwrap();
        assert_eq!(saved.len(), 1);
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        assert_eq!(
            fs::read(repository.0.join(file)).unwrap(),
            working.as_bytes()
        );
        assert_eq!(
            fs::read(repository.0.join("src/sibling.txt")).unwrap(),
            b"keep sibling\n"
        );
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        assert_eq!(discard_checkout(&repository.0).unwrap(), head);
    }

    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    #[test]
    fn nested_hunk_discard_refuses_drift_without_publishing_a_capture() {
        let repository = Repository::new();
        let file = "src/deep/file.txt";
        repository.write(file, b"baseline\n");
        stage_all(&repository.0).unwrap();
        commit(&repository.0, "Original").unwrap();
        repository.write(file, b"reviewed\n");
        let displayed = working_tree_file_diff(&repository.0, file, false).unwrap();
        let prepare = || {
            prepare_partial_discard_with_preview(
                &repository.0,
                file,
                0,
                None,
                Some(&displayed.patch),
            )
        };
        let plan = prepare().unwrap();
        repository.write(file, b"new edit\n");
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        assert_eq!(prepare().err().unwrap().kind, "staleDiffSelection");
        assert_eq!(
            execute_discard(&repository.0, &plan).unwrap_err().kind,
            "staleDiscard"
        );
        assert_eq!(fs::read(repository.0.join(file)).unwrap(), b"new edit\n");
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        assert!(
            discarded_change_recoveries(&repository.0)
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn bulk_discard_partial_captures_survive_restart_and_leave_unselected_edits() {
        for selected_lines in [false, true] {
            let repository = Repository::new();
            let original = (1..=20)
                .map(|line| format!("line {line}\n"))
                .collect::<String>();
            repository.write("forest", original.as_bytes());
            stage_all(&repository.0).unwrap();
            commit(&repository.0, "Original").unwrap();
            let changed = original.replace("line 2\n", "changed two\n").replace(
                if selected_lines {
                    "line 5\n"
                } else {
                    "line 15\n"
                },
                "another edit\n",
            );
            repository.write("forest", changed.as_bytes());
            let index = run_git(&repository.0, &["ls-files", "--stage", "-z"])
                .unwrap()
                .stdout;
            let lines = selected_lines.then_some([0usize, 1]);
            let plan = prepare_partial_discard(
                &repository.0,
                "forest",
                0,
                lines.as_ref().map(|lines| lines.as_slice()),
            )
            .unwrap();
            let id = execute_discard(&repository.0, &plan).unwrap();
            drop(plan);
            let remaining = fs::read_to_string(repository.0.join("forest")).unwrap();
            assert!(remaining.contains("line 2\n"));
            assert!(remaining.contains("another edit\n"));
            assert!(!remaining.contains("changed two\n"));
            assert_eq!(
                run_git(&repository.0, &["ls-files", "--stage", "-z"])
                    .unwrap()
                    .stdout,
                index
            );
            let captures = discarded_change_recoveries(&repository.0).unwrap();
            assert_eq!(captures[0].id, id);
            recover_discarded_changes(&repository.0, &id, false).unwrap();
            assert_eq!(
                fs::read_to_string(repository.0.join("forest")).unwrap(),
                changed
            );
            assert!(discarded_change_recoveries(&repository.0).unwrap()[0].restored);
            recover_discarded_changes(&repository.0, &id, true).unwrap();
            assert!(!discarded_change_recoveries(&repository.0).unwrap()[0].restored);
        }
    }

    #[cfg(unix)]
    #[test]
    fn bulk_discard_symlink_capture_preserves_targets_and_restores_links() {
        use std::os::unix::fs::symlink;
        let repository = Repository::new();
        repository.baseline();
        repository.write("target", b"keep target\n");
        symlink("target", repository.0.join("link")).unwrap();
        let plan = prepare_discard(&repository.0, Some(vec!["link".into()])).unwrap();
        let id = execute_discard(&repository.0, &plan).unwrap();
        assert!(!repository.0.join("link").exists());
        assert_eq!(
            fs::read(repository.0.join("target")).unwrap(),
            b"keep target\n"
        );
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        assert_eq!(
            fs::read_link(repository.0.join("link")).unwrap(),
            Path::new("target")
        );
        assert_eq!(
            fs::read(repository.0.join("target")).unwrap(),
            b"keep target\n"
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn partial_discard_replaces_an_unterminated_final_line_and_preserves_recovery() {
        let repository = Repository::new();
        repository.write("end", b"old final line");
        stage_all(&repository.0).unwrap();
        commit(&repository.0, "Before final line change").unwrap();
        repository.write("end", b"new final line");
        let index = fs::read(repository.0.join(".git/index")).unwrap();
        let diff = working_tree_file_diff(&repository.0, "end", false).unwrap();
        let plan = prepare_partial_discard_with_preview(
            &repository.0,
            "end",
            0,
            Some(&[1]),
            Some(&diff.patch),
        )
        .unwrap();
        let id = execute_discard(&repository.0, &plan).unwrap();
        assert_eq!(
            fs::read(repository.0.join("end")).unwrap(),
            b"old final line"
        );
        assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        assert_eq!(
            fs::read(repository.0.join("end")).unwrap(),
            b"new final line"
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn partial_discard_preserves_blank_context_when_git_suppresses_its_prefix() {
        for selected_lines in [None, Some([0usize, 1])] {
            let repository = Repository::new();
            let original = "keep before\n\nold first\n\nkeep between\nold second\n\nkeep after\n";
            let changed = original.replace("old", "new");
            repository.write("blank-context.txt", original.as_bytes());
            stage_all(&repository.0).unwrap();
            commit(&repository.0, "Before edits around blank context").unwrap();
            ensure_success(
                "configure compact blank context",
                &run_git(
                    &repository.0,
                    &["config", "diff.suppressBlankEmpty", "true"],
                )
                .unwrap(),
            )
            .unwrap();
            repository.write("blank-context.txt", changed.as_bytes());
            let index = fs::read(repository.0.join(".git/index")).unwrap();
            let diff = working_tree_file_diff(&repository.0, "blank-context.txt", false).unwrap();
            assert!(
                diff.patch
                    .contains(" keep before\n\n-old first\n+new first\n\n")
            );
            assert_eq!(diff.patch.matches("@@ -").count(), 1);

            let plan = prepare_partial_discard_with_preview(
                &repository.0,
                "blank-context.txt",
                0,
                selected_lines.as_ref().map(|lines| lines.as_slice()),
                Some(&diff.patch),
            )
            .expect("Git may emit blank context without a space prefix");
            let id = execute_discard(&repository.0, &plan).unwrap();
            let expected = if selected_lines.is_some() {
                original.replace("old second", "new second")
            } else {
                original.to_owned()
            };
            assert_eq!(
                fs::read(repository.0.join("blank-context.txt")).unwrap(),
                expected.as_bytes()
            );
            assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
            recover_discarded_changes(&repository.0, &id, false).unwrap();
            assert_eq!(
                fs::read(repository.0.join("blank-context.txt")).unwrap(),
                changed.as_bytes()
            );
            assert_eq!(fs::read(repository.0.join(".git/index")).unwrap(), index);
        }
    }

    #[test]
    fn bulk_discard_partial_lines_keep_unselected_insertions_and_deletions() {
        let repository = Repository::new();
        let original = (1..=10)
            .map(|line| format!("line {line}\n"))
            .collect::<String>();
        repository.write("forest", original.as_bytes());
        stage_all(&repository.0).unwrap();
        commit(&repository.0, "Original").unwrap();
        let changed = original
            .replace("line 2\n", "changed two\n")
            .replace("line 5\n", "")
            .replace("line 7\n", "line 7\ninserted seven\n");
        repository.write("forest", changed.as_bytes());
        let plan = prepare_partial_discard(&repository.0, "forest", 0, Some(&[0, 1])).unwrap();
        let id = execute_discard(&repository.0, &plan).unwrap();
        assert_eq!(
            fs::read_to_string(repository.0.join("forest")).unwrap(),
            changed.replace("changed two\n", "line 2\n")
        );
        recover_discarded_changes(&repository.0, &id, false).unwrap();
        assert_eq!(
            fs::read_to_string(repository.0.join("forest")).unwrap(),
            changed
        );
    }
}
