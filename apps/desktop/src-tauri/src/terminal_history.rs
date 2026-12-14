//! Opted-in pinned terminal output. Never store or interpret terminal byte streams.
//! Only the native checkout registry and application-local data directory supply paths.
use crate::AppError;
use serde::{Deserialize, Serialize};
use tauri::{Manager, WebviewWindow};

#[derive(Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TerminalHistory {
    truncated: bool,
    lines: Vec<Vec<TerminalHistoryRun>>,
}

#[derive(Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TerminalHistoryRun {
    text: String,
    bold: bool,
    italic: bool,
    underline: bool,
    fg: Option<String>,
    bg: Option<String>,
}

fn refused() -> AppError {
    // Don't include paths, file contents or parser diagnostics in IPC errors.
    AppError {
        kind: "terminalHistoryUnavailable".into(),
        message: "Private terminal history could not be accessed safely.".into(),
        hint: Some("Check the local application data permissions and storage limits.".into()),
    }
}

enum Action {
    Read,
    Enable,
    Write(TerminalHistory),
    Clear,
}

async fn dispatch(
    window: WebviewWindow,
    repo_id: String,
    pin: Option<String>,
    action: Action,
) -> Result<Option<TerminalHistory>, AppError> {
    if window.label() != "main" {
        return Err(refused());
    }
    let repository = crate::repository_session(&repo_id, &window.state())?;
    #[cfg(not(any(unix, windows)))]
    {
        if let Action::Write(history) = action {
            drop(history);
        }
        let _ = (repository, pin);
        Err(AppError {
            kind: "terminalHistoryUnavailable".into(),
            message: "Private terminal history is unavailable on this platform.".into(),
            hint: None,
        })
    }
    #[cfg(any(unix, windows))]
    {
        let data = window.path().app_local_data_dir().map_err(|_| refused())?;
        tauri::async_runtime::spawn_blocking(move || {
            static STORAGE: std::sync::Mutex<()> = std::sync::Mutex::new(());
            let _guard = STORAGE.lock().map_err(|_| refused())?;
            storage::run(&data, &repository.path, pin.as_deref(), action)
        })
        .await
        .map_err(|_| refused())?
    }
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn read_terminal_history(
    repo_id: String,
    pin_id: String,
    window: WebviewWindow,
) -> Result<Option<TerminalHistory>, AppError> {
    dispatch(window, repo_id, Some(pin_id), Action::Read).await
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn enable_terminal_history(
    repo_id: String,
    pin_id: String,
    window: WebviewWindow,
) -> Result<(), AppError> {
    dispatch(window, repo_id, Some(pin_id), Action::Enable)
        .await
        .map(|_| ())
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn write_terminal_history(
    repo_id: String,
    pin_id: String,
    history: TerminalHistory,
    window: WebviewWindow,
) -> Result<(), AppError> {
    dispatch(window, repo_id, Some(pin_id), Action::Write(history))
        .await
        .map(|_| ())
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn clear_terminal_history(
    repo_id: String,
    pin_id: Option<String>,
    window: WebviewWindow,
) -> Result<(), AppError> {
    dispatch(window, repo_id, pin_id, Action::Clear)
        .await
        .map(|_| ())
}

#[cfg(any(unix, windows))]
mod storage {
    #[cfg(windows)]
    mod windows;
    use super::*;
    use git_khronos_git_core::draft_recovery::recovery_text_sha256;
    use std::fs::{self, OpenOptions};
    use std::io::{ErrorKind, Read, Write};
    #[cfg(unix)]
    use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt};
    use std::path::Path;
    #[cfg(windows)]
    use windows::check_file;

    const MAX_PINS: usize = 64;
    const MAX_BYTES: u64 = 512 * 1024;

    // A concurrent PTY fork may retain the file description until exec.
    // Release the lock explicitly, rather than relying on the last close.
    #[cfg(unix)]
    struct DirectoryLock<'a>(&'a fs::File);

    #[cfg(unix)]
    impl Drop for DirectoryLock<'_> {
        fn drop(&mut self) {
            let _ = self.0.unlock();
        }
    }

    fn validate(history: &TerminalHistory) -> Result<(), AppError> {
        let mut bytes = 0;
        if history.lines.len() > 500 {
            return Err(refused());
        }
        for (i, run) in history.lines.iter().flatten().enumerate() {
            bytes += run.text.len();
            if i >= 4000
                || bytes > 64_000
                || run.text.chars().any(char::is_control)
                || [&run.fg, &run.bg].into_iter().flatten().any(|color| {
                    color.len() != 7
                        || !color.starts_with('#')
                        || !color.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
                })
            {
                return Err(refused());
            }
        }
        Ok(())
    }

    #[cfg(target_os = "linux")]
    use crate::effective_uid as uid;

    #[cfg(all(unix, not(target_os = "linux")))]
    fn uid() -> u32 {
        // SAFETY: geteuid has no arguments or preconditions.
        #[expect(unsafe_code)]
        unsafe {
            libc::geteuid()
        }
    }

    #[cfg(unix)]
    fn directory(path: &Path, create: bool, private: bool) -> Result<bool, AppError> {
        if create {
            match fs::DirBuilder::new()
                .recursive(!private)
                .mode(0o700)
                .create(path)
            {
                Ok(()) => (),
                Err(e) if e.kind() == ErrorKind::AlreadyExists => (),
                Err(_) => return Err(refused()),
            }
        }
        let meta = match path.symlink_metadata() {
            Ok(meta) => meta,
            Err(e) if !create && e.kind() == ErrorKind::NotFound => return Ok(false),
            Err(_) => return Err(refused()),
        };
        let forbidden = if private { 0o077 } else { 0o022 };
        if !meta.is_dir() || meta.uid() != uid() || meta.mode() & forbidden != 0 {
            return Err(refused());
        }
        Ok(true)
    }

    #[cfg(unix)]
    fn check_file(meta: &fs::Metadata) -> Result<(), AppError> {
        if !meta.is_file()
            || meta.uid() != uid()
            || meta.mode() & 0o077 != 0
            || meta.nlink() != 1
            || meta.len() > MAX_BYTES
        {
            return Err(refused());
        }
        Ok(())
    }

    fn read(path: &Path) -> Result<Option<TerminalHistory>, AppError> {
        let mut options = OpenOptions::new();
        #[cfg(unix)]
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
        #[cfg(windows)]
        windows::no_follow(&mut options);
        let file = match options.read(true).open(path) {
            Ok(file) => file,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
            Err(_) => return Err(refused()),
        };
        check_file(&file.metadata().map_err(|_| refused())?)?;
        let mut bytes = Vec::new();
        file.take(MAX_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| refused())?;
        if bytes.len() as u64 > MAX_BYTES {
            return Err(refused());
        }
        #[cfg(windows)]
        let bytes = windows::decrypt(path, &bytes)?;
        let history = serde_json::from_slice(&bytes).map_err(|_| refused())?;
        validate(&history)?;
        Ok(Some(history))
    }

    fn save(path: &Path, history: &TerminalHistory) -> Result<(), AppError> {
        validate(history)?;
        let bytes = serde_json::to_vec(history).map_err(|_| refused())?;
        if bytes.len() as u64 > MAX_BYTES {
            return Err(refused());
        }
        #[cfg(windows)]
        let bytes = windows::encrypt(path, &bytes)?;
        let pending = path.with_extension("pending");
        let mut options = OpenOptions::new();
        #[cfg(unix)]
        options.mode(0o600);
        let mut file = options
            .write(true)
            .create_new(true)
            .open(&pending)
            .map_err(|_| refused())?;
        let result = file
            .write_all(&bytes)
            .and_then(|_| file.sync_all())
            .and_then(|_| fs::rename(&pending, path));
        if result.is_err() {
            let _ = fs::remove_file(pending);
        }
        result.map_err(|_| refused())
    }

    fn remove(path: &Path) -> Result<(), AppError> {
        // Unlink only the selected app entry; don't follow symlinks or recurse.
        match fs::remove_file(path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
            Err(_) => Err(refused()),
        }
    }

    fn inspect_entries(dir: &Path, clear: bool) -> Result<(), AppError> {
        let mut count = 0;
        for entry in fs::read_dir(dir).map_err(|_| refused())? {
            let path = entry.map_err(|_| refused())?.path();
            if !matches!(
                path.extension().and_then(|v| v.to_str()),
                Some("json" | "pending")
            ) || !path
                .file_stem()
                .and_then(|v| v.to_str())
                .is_some_and(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
            {
                return Err(refused());
            }
            if clear || path.extension().is_some_and(|ext| ext == "pending") {
                remove(&path)?;
            } else {
                count += 1;
                if count >= MAX_PINS {
                    return Err(refused());
                }
            }
        }
        Ok(())
    }

    #[test]
    #[cfg(unix)]
    fn release_lock_even_when_a_duplicate_descriptor_survives() {
        let temp = tempfile::tempdir().unwrap();
        let handle = fs::File::open(temp.path()).unwrap();
        handle.try_lock().unwrap();
        let guard = DirectoryLock(&handle);
        let inherited = handle.try_clone().unwrap();
        let next = fs::File::open(temp.path()).unwrap();
        assert!(next.try_lock().is_err());
        drop(guard);
        drop(handle);
        next.try_lock().unwrap();
        drop(inherited);
    }

    pub(super) fn run(
        data: &Path,
        checkout: &Path,
        pin: Option<&str>,
        action: Action,
    ) -> Result<Option<TerminalHistory>, AppError> {
        if !data.is_absolute()
            || data
                .components()
                .any(|part| part == std::path::Component::ParentDir)
            || pin.is_some_and(|id| {
                id.is_empty()
                    || id.len() > 128
                    || !id
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"._:-".contains(&b))
            })
        {
            return Err(refused());
        }
        // Check the resolved application path before creating anything. A checkout
        // containing the data location must not acquire terminal output as files.
        let ancestor = data.ancestors().find(|p| p.exists()).ok_or_else(refused)?;
        let resolved = ancestor
            .canonicalize()
            .map_err(|_| refused())?
            .join(data.strip_prefix(ancestor).map_err(|_| refused())?);
        if resolved.starts_with(checkout) {
            return Err(refused());
        }
        let root = data.join("terminal-history-v1");
        let dir = root.join(recovery_text_sha256(
            checkout.to_str().ok_or_else(refused)?,
        )?);
        let create = matches!(action, Action::Enable);
        #[cfg(unix)]
        let available = directory(data, create, false)?
            && directory(&root, create, true)?
            && directory(&dir, create, true)?;
        #[cfg(windows)]
        let guards = windows::lock(&dir, checkout, create)?;
        #[cfg(windows)]
        let available = guards.is_some();
        if !available {
            return if matches!(action, Action::Write(_)) {
                Err(refused())
            } else {
                Ok(None)
            };
        }
        #[cfg(unix)]
        let handle = {
            let handle = OpenOptions::new()
                .read(true)
                .custom_flags(libc::O_NOFOLLOW | libc::O_DIRECTORY)
                .open(&dir)
                .map_err(|_| refused())?;
            let meta = handle.metadata().map_err(|_| refused())?;
            if meta.uid() != uid() || meta.mode() & 0o077 != 0 {
                return Err(refused());
            }
            handle.try_lock().map_err(|_| refused())?;
            handle
        };
        #[cfg(unix)]
        let _lock = DirectoryLock(&handle);
        // Use the locked directory even if its pathname changes mid-operation.
        #[cfg(target_os = "linux")]
        let dir = {
            use std::os::fd::AsRawFd;
            std::path::PathBuf::from(format!("/proc/self/fd/{}", handle.as_raw_fd()))
        };
        let Some(pin) = pin else {
            if !matches!(action, Action::Clear) {
                return Err(refused());
            }
            inspect_entries(&dir, true)?;
            return Ok(None);
        };
        let path = dir.join(recovery_text_sha256(pin)?).with_extension("json");
        // At most one unfinished replacement per pin; clear includes crashed writes.
        if !matches!(action, Action::Read) {
            remove(&path.with_extension("pending"))?;
        }
        match action {
            Action::Read => return read(&path),
            Action::Clear => remove(&path)?,
            Action::Enable => {
                if read(&path)?.is_none() {
                    inspect_entries(&dir, false)?;
                    save(
                        &path,
                        &TerminalHistory {
                            truncated: false,
                            lines: vec![],
                        },
                    )?;
                }
            }
            Action::Write(history) => {
                // A successful explicit enable creates the record. A late save
                // after clear or unpin is never permission to re-create one.
                check_file(&path.symlink_metadata().map_err(|_| refused())?)?;
                save(&path, &history)?;
            }
        }
        Ok(None)
    }
}

#[cfg(all(test, any(unix, windows)))]
mod tests {
    use super::{storage::run, *};
    use std::fs;
    #[cfg(unix)]
    use std::os::unix::fs::{MetadataExt, PermissionsExt, symlink};
    #[cfg(unix)]
    use std::path::Path;

    fn cell(text: &str) -> TerminalHistoryRun {
        TerminalHistoryRun {
            text: text.into(),
            bold: true,
            italic: false,
            underline: false,
            fg: Some("#01ABef".into()),
            bg: None,
        }
    }

    fn snapshot(text: &str) -> TerminalHistory {
        TerminalHistory {
            truncated: true,
            lines: vec![vec![cell(text)], vec![]],
        }
    }

    #[cfg(unix)]
    fn first_entry(dir: &Path) -> std::path::PathBuf {
        fs::read_dir(dir).unwrap().next().unwrap().unwrap().path()
    }

    #[test]
    fn retention_requires_explicit_consent_per_pin_per_checkout() {
        let temp = tempfile::tempdir().unwrap();
        let data = temp.path().join("app");
        let repo = &temp.path().join("repo");
        let linked = &temp.path().join("repo-linked");
        fs::create_dir(repo).unwrap();
        fs::create_dir(linked).unwrap();
        let a = Some("a");
        let b = Some("b");
        assert!(run(&data, repo, a, Action::Read).unwrap().is_none());
        assert!(run(&data, repo, a, Action::Write(snapshot("not enabled"))).is_err());
        assert!(!data.exists());
        for (root, pin) in [(repo, a), (repo, b), (linked, a)] {
            run(&data, root, pin, Action::Enable).unwrap();
            assert!(
                run(&data, root, pin, Action::Read)
                    .unwrap()
                    .unwrap()
                    .lines
                    .is_empty()
            );
            run(&data, root, pin, Action::Write(snapshot("📁 <inert>"))).unwrap();
            run(&data, root, pin, Action::Enable).unwrap();
            let saved = run(&data, root, pin, Action::Read).unwrap().unwrap();
            assert!(saved.truncated && saved.lines[0][0].bold);
            assert_eq!(saved.lines[0][0].fg.as_deref(), Some("#01ABef"));
            assert_eq!(saved.lines[0][0].text, "📁 <inert>");
        }
        run(&data, repo, a, Action::Clear).unwrap();
        assert!(run(&data, repo, a, Action::Write(snapshot("late"))).is_err());
        assert!(run(&data, repo, a, Action::Read).unwrap().is_none());
        assert!(run(&data, repo, b, Action::Read).unwrap().is_some());
        run(&data, repo, None, Action::Clear).unwrap();
        assert!(run(&data, repo, b, Action::Read).unwrap().is_none());
        assert!(run(&data, linked, a, Action::Read).unwrap().is_some());
    }

    #[test]
    fn refuses_unsafe_or_oversized_content_and_preserves_last_good_snapshot() {
        let temp = tempfile::tempdir().unwrap();
        let data = temp.path().join("app");
        let checkout = temp.path().join("work");
        fs::create_dir(&checkout).unwrap();
        let act = |action| run(&data, &checkout, Some("id"), action);
        act(Action::Enable).unwrap();
        act(Action::Write(snapshot(&"é".repeat(32_000)))).unwrap();
        let mut bad_color = snapshot("text");
        bad_color.lines[0][0].bg = Some("var(--color)".into());
        let mut too_many_runs = snapshot("");
        too_many_runs.lines[0] = (0..4001).map(|_| cell("x")).collect();
        let mut too_many_rows = snapshot("");
        too_many_rows.lines.resize_with(501, Vec::new);
        for invalid in [
            snapshot("\x1b[31m"),
            snapshot("\u{9b}"),
            snapshot("a\nb"),
            snapshot(&"é".repeat(32_001)),
            bad_color,
            too_many_runs,
            too_many_rows,
        ] {
            assert!(act(Action::Write(invalid)).is_err());
        }
        assert_eq!(
            act(Action::Read).unwrap().unwrap().lines[0][0].text.len(),
            64_000
        );
    }

    #[test]
    #[cfg(unix)]
    fn private_file_checks_and_clear_never_follow_links() {
        let temp = tempfile::tempdir().unwrap();
        let data = temp.path().join("app");
        let act = |action| run(&data, Path::new("/work"), Some("id"), action);
        assert!(
            run(
                &data,
                &temp.path().canonicalize().unwrap(),
                Some("id"),
                Action::Enable
            )
            .is_err()
        );
        assert!(run(&data, Path::new("/work"), Some("../escape"), Action::Enable).is_err());
        assert!(!data.exists());
        act(Action::Enable).unwrap();
        let dir = first_entry(&data.join("terminal-history-v1"));
        let path = first_entry(&dir);
        assert_eq!(dir.metadata().unwrap().mode() & 0o777, 0o700);
        assert_eq!(path.metadata().unwrap().mode() & 0o777, 0o600);
        fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
        assert!(act(Action::Read).is_err());
        fs::remove_file(&path).unwrap();
        let marker = temp.path().join("unrelated");
        fs::write(&marker, b"preserve").unwrap();
        symlink(&marker, &path).unwrap();
        symlink(&marker, path.with_extension("pending")).unwrap();
        assert!(act(Action::Read).is_err());
        assert!(act(Action::Write(snapshot("no"))).is_err());
        act(Action::Clear).unwrap();
        assert_eq!(fs::read(&marker).unwrap(), b"preserve");
        assert!(!path.exists());
        fs::remove_dir(&dir).unwrap();
        symlink(temp.path(), &dir).unwrap();
        assert!(act(Action::Enable).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn history_rejects_redirected_application_data() {
        let temp = tempfile::tempdir().unwrap();
        let data = temp.path().join("app");
        let checkout = temp.path().join("checkout");
        let other = temp.path().join("other");
        fs::create_dir(&checkout).unwrap();
        fs::create_dir(&other).unwrap();
        let result = std::process::Command::new("cmd.exe")
            .current_dir(temp.path())
            .args(["/D", "/C", "mklink", "/J", "app", "other"])
            .output()
            .unwrap();
        assert!(
            result.status.success(),
            "Fixture junction failed: {result:?}"
        );
        assert!(run(&data, &checkout, Some("pin"), Action::Enable).is_err());
        assert!(run(&data, &checkout, None, Action::Clear).is_err());
        assert_eq!(other.read_dir().unwrap().count(), 0);
        fs::remove_dir(&data).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn encrypted_history_is_bound_to_the_checkout_and_pin() {
        use git_khronos_git_core::draft_recovery::recovery_text_sha256 as hash;
        let temp = tempfile::tempdir().unwrap();
        let data = temp.path().join("app");
        let checkout = temp.path().join("checkout");
        let linked = temp.path().join("linked");
        for repo in [&checkout, &linked] {
            fs::create_dir(repo).unwrap();
            run(&data, repo, Some("a"), Action::Enable).unwrap();
        }
        let dir = |path: &std::path::Path| {
            data.join("terminal-history-v1")
                .join(hash(path.to_str().unwrap()).unwrap())
        };
        let file = |path: &std::path::Path, pin: &str| {
            dir(path).join(hash(pin).unwrap()).with_extension("json")
        };
        let act = |action| run(&data, &checkout, Some("a"), action);
        let marker = "owned terminal output";
        act(Action::Write(snapshot(marker))).unwrap();
        let original = file(&checkout, "a");
        let bytes = fs::read(&original).unwrap();
        assert!(
            !bytes
                .windows(marker.len())
                .any(|part| part == marker.as_bytes())
        );
        for (repo, pin) in [(&linked, "a"), (&checkout, "b")] {
            fs::write(file(repo, pin), &bytes).unwrap();
            assert!(run(&data, repo, Some(pin), Action::Read).is_err());
        }
        let guard = fs::File::open(dir(&checkout).with_extension("lock")).unwrap();
        assert!(act(Action::Clear).is_err());
        assert!(act(Action::Write(snapshot("refused"))).is_err());
        drop(guard);
        assert_eq!(act(Action::Read).unwrap().unwrap().lines[0][0].text, marker);
        fs::write(&original, b"not encrypted").unwrap();
        assert!(act(Action::Read).is_err());
        act(Action::Clear).unwrap();
        assert!(!original.exists());
        let inside = checkout.join("data");
        assert!(run(&inside, &checkout, Some("a"), Action::Enable).is_err());
        assert!(!inside.exists());
    }

    #[test]
    fn checkout_pin_limit_allows_replacement_but_not_unbounded_growth() {
        let temp = tempfile::tempdir().unwrap();
        let data = temp.path().join("app");
        let checkout = temp.path().join("work");
        fs::create_dir(&checkout).unwrap();
        let enable = |id: &str| run(&data, &checkout, Some(id), Action::Enable);
        for id in 0..64 {
            enable(&id.to_string()).unwrap();
        }
        assert!(enable("extra").is_err());
        enable("7").unwrap();
        run(&data, &checkout, Some("7"), Action::Clear).unwrap();
        enable("extra").unwrap();
    }
}
