//! Saved directories are hints, not authority to launch in another checkout.
use crate::AppError;
use std::path::{Path, PathBuf};

pub(super) fn resolve(root: &Path, requested: Option<&str>) -> Result<PathBuf, AppError> {
    let Some(value) = requested else {
        return Ok(root.to_owned());
    };
    let path = Path::new(value);
    if path.is_absolute()
        && path.starts_with(root)
        && !path
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
        && path
            .canonicalize()
            .is_ok_and(|real| real == path && real.is_dir())
    {
        return Ok(path.to_owned());
    }
    Err(AppError {
        kind: "terminalDirectoryUnavailable".into(),
        message: "The saved folder is unavailable or no longer inside this checkout.".into(),
        hint: Some(
            "Dismiss and choose Start at repository root, or restore the folder and retry.".into(),
        ),
    })
}

#[cfg(target_os = "linux")]
pub(super) struct Tracker {
    process: std::fs::File,
    repo_id: String,
    root: PathBuf,
}

#[cfg(target_os = "linux")]
impl Tracker {
    pub(super) fn new(pid: Option<u32>, repo_id: String, root: PathBuf) -> Option<Self> {
        // Open before the child can be reaped. This handle cannot follow PID reuse.
        let process = std::fs::File::open(format!("/proc/{}", pid?)).ok()?;
        Some(Self {
            process,
            repo_id,
            root,
        })
    }

    fn current(&self) -> Option<String> {
        use std::os::fd::AsRawFd;
        let cwd =
            std::fs::read_link(format!("/proc/self/fd/{}/cwd", self.process.as_raw_fd())).ok()?;
        cwd.starts_with(&self.root)
            .then(|| cwd.into_os_string().into_string().ok())
            .flatten()
    }
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn terminal_working_directory(
    repo_id: String,
    session_id: String,
    app: tauri::AppHandle,
) -> Option<String> {
    use tauri::Manager;
    // The tmux client process does not own the pane's working directory.
    let live = app
        .state::<crate::AppState>()
        .terminals
        .lock()
        .ok()?
        .get(&session_id)?
        .live
        .clone();
    if let Some(client) = live {
        if repo_id != client.repo_id {
            return None;
        }
        return tauri::async_runtime::spawn_blocking(move || {
            crate::terminal_live::live_cwd(&app, &client.root, &client.pin_id)
        })
        .await
        .ok()
        .flatten();
    }
    #[cfg(target_os = "linux")]
    {
        let tracker = app
            .state::<crate::AppState>()
            .terminals
            .lock()
            .ok()?
            .get(&session_id)?
            .directory
            .clone()?;
        if tracker.repo_id != repo_id {
            return None;
        }
        tauri::async_runtime::spawn_blocking(move || tracker.current())
            .await
            .ok()
            .flatten()
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (repo_id, session_id, app);
        None
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    #[test]
    fn only_existing_canonical_checkout_directories_can_restore() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap().join("repo");
        let nested = root.join("my folder");
        std::fs::create_dir_all(&nested).unwrap();
        assert_eq!(resolve(&root, None).unwrap(), root);
        assert_eq!(resolve(&root, nested.to_str()).unwrap(), nested);
        std::fs::write(root.join("file"), b"").unwrap();
        std::os::unix::fs::symlink(temp.path(), root.join("alias")).unwrap();
        for path in [
            root.join("file"),
            root.join("missing"),
            root.join("alias"),
            root.join("../repo"),
            root.with_file_name("repo-other"),
            PathBuf::from("my folder"),
        ] {
            assert!(resolve(&root, path.to_str()).is_err());
        }
    }

    #[test]
    fn observer_reports_only_the_owned_child_inside_the_checkout() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap();
        let mut child = std::process::Command::new("sleep")
            .arg("5")
            .current_dir(&root)
            .spawn()
            .unwrap();
        let mut tracker = Tracker::new(Some(child.id()), "repo".into(), root.clone()).unwrap();
        assert_eq!(tracker.current().as_deref(), root.to_str());
        tracker.root = root.join("other");
        assert!(tracker.current().is_none());
        tracker.root = root;
        child.kill().unwrap();
        child.wait().unwrap();
        assert!(tracker.current().is_none());
    }
}
