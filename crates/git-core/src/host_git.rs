//! Host programs must load system libraries, not the WebKit bundle.
use std::ffi::OsString;
use std::process::Command;

pub(super) fn command() -> Command {
    host_command("git")
}

/// Build a command for a host tool, never a helper bundled with the app.
/// Callers still own arguments, Git context, working directory and I/O.
pub fn host_command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut command = Command::new(program);
    for (name, value) in host_environment_overrides() {
        match value {
            Some(value) => command.env(name, value),
            None => command.env_remove(name),
        };
    }
    command
}

/// Child-only policy shared by Git, terminal launchers and PTYs.
/// Omitted keys inherit the parent value; None removes a key entirely.
pub fn host_environment_overrides() -> Vec<(&'static str, Option<OsString>)> {
    #[cfg(target_os = "linux")]
    if let Some(dir) = std::env::var_os("APPDIR")
        && let Ok(exe) = std::env::current_exe()
    {
        return host_overrides(
            dir.as_ref(),
            &exe,
            std::env::var_os("LD_LIBRARY_PATH").as_deref(),
            std::env::var_os("GIO_MODULE_DIR").as_deref(),
        );
    }
    Vec::new()
}

#[cfg(target_os = "linux")]
fn host_overrides(
    root: &std::path::Path,
    executable: &std::path::Path,
    paths: Option<&std::ffi::OsStr>,
    gio: Option<&std::ffi::OsStr>,
) -> Vec<(&'static str, Option<OsString>)> {
    use std::os::unix::ffi::OsStrExt;
    use std::path::Path;

    // APPDIR may be inherited from an unrelated parent application.
    if !root.is_absolute()
        || root.parent().is_none()
        || executable != root.join("usr/bin/git-khronos")
    {
        return Vec::new();
    }
    let mut changes = Vec::new();
    // The GTK hook redirects host GIO into bundled plugins built against
    // different libraries. Let GIO discover system modules instead.
    if gio.is_some_and(|path| Path::new(path) == root.join("usr/lib/gio/modules")) {
        changes.push(("GIO_MODULE_DIR", None));
    }
    let Some(paths) = paths else {
        return changes;
    };
    // The Linux loader accepts both separators. Preserve non-UTF-8 host entries.
    let mut changed = false;
    let host: Vec<_> = paths
        .as_bytes()
        .split(|b| matches!(b, b':' | b';'))
        .filter(|part| {
            let bundled = Path::new(std::ffi::OsStr::from_bytes(part)).starts_with(root);
            changed |= bundled;
            !bundled && !part.is_empty()
        })
        .collect();
    if changed {
        use std::os::unix::ffi::OsStringExt;
        let filtered = (!host.is_empty()).then(|| OsString::from_vec(host.join(&b':')));
        changes.push(("LD_LIBRARY_PATH", filtered));
    }
    changes
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use std::ffi::{OsStr, OsString};
    use std::os::unix::ffi::OsStrExt;
    use std::path::Path;

    fn override_for(root: &str, exe: &str, paths: &[u8]) -> Option<Option<OsString>> {
        host_overrides(
            Path::new(root),
            Path::new(exe),
            Some(OsStr::from_bytes(paths)),
            None,
        )
        .into_iter()
        .find(|(name, _)| *name == "LD_LIBRARY_PATH")
        .map(|(_, value)| value)
    }

    #[test]
    fn only_removes_the_current_bundle_gio_directory_even_without_a_loader_path() {
        let root = Path::new("/tmp/App Dir");
        let exe = root.join("usr/bin/git-khronos");
        let gio = Some(OsStr::new("/tmp/App Dir//usr/lib/gio/modules"));
        assert_eq!(
            host_overrides(root, &exe, None, gio),
            [("GIO_MODULE_DIR", None)]
        );
        assert!(host_overrides(root, Path::new("/usr/bin/git-khronos"), None, gio).is_empty());
        assert!(host_overrides(root, &exe, None, Some(OsStr::new("/host/modules"))).is_empty());
    }

    #[test]
    fn removes_only_bundle_libraries_on_the_git_child() {
        let exe = "/tmp/app/usr/bin/git-khronos";
        assert_eq!(
            override_for("/tmp/app", exe, b"/tmp/app/usr/lib/:/tmp/app/lib:"),
            Some(None)
        );
        let mixed = b"/host/\xff;/tmp/app//usr/lib:/tmp/application:/last";
        assert_eq!(
            override_for("/tmp/app", exe, mixed),
            Some(Some(
                OsStr::from_bytes(b"/host/\xff:/tmp/application:/last").to_owned()
            ))
        );
        assert_eq!(override_for("/tmp/app", exe, b"/host:/other"), None);
    }

    #[test]
    fn inherited_or_invalid_appdir_does_not_change_native_launches() {
        for (root, exe) in [
            ("/tmp/app", "/usr/bin/git-khronos"),
            ("/", "/usr/bin/git-khronos"),
            ("app", "app/usr/bin/git-khronos"),
        ] {
            assert_eq!(override_for(root, exe, b"/tmp/app/lib:app/lib"), None);
        }
    }
}
