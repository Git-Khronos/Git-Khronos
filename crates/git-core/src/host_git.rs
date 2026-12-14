//! Host programs must load system libraries, not the WebKit bundle.
use std::ffi::OsString;
use std::process::Command;

pub(super) fn command() -> Command {
    let mut command = Command::new("git");
    HostLibraryPath::current().apply(&mut command);
    command
}

/// Child-only policy shared by Git, terminal launchers and PTYs.
#[derive(Debug, PartialEq, Eq)]
pub enum HostLibraryPath {
    Inherit,
    Remove,
    Set(OsString),
}

impl HostLibraryPath {
    pub fn current() -> Self {
        #[cfg(target_os = "linux")]
        if let Some(dir) = std::env::var_os("APPDIR")
            && let Some(paths) = std::env::var_os("LD_LIBRARY_PATH")
            && let Ok(exe) = std::env::current_exe()
        {
            return host_libraries(dir.as_ref(), &exe, &paths);
        }
        Self::Inherit
    }

    pub fn apply(self, command: &mut Command) {
        match self {
            Self::Inherit => return,
            Self::Remove => command.env_remove("LD_LIBRARY_PATH"),
            Self::Set(paths) => command.env("LD_LIBRARY_PATH", paths),
        };
    }
}

#[cfg(target_os = "linux")]
fn host_libraries(
    root: &std::path::Path,
    executable: &std::path::Path,
    paths: &std::ffi::OsStr,
) -> HostLibraryPath {
    use std::os::unix::ffi::OsStrExt;
    use std::path::Path;

    // APPDIR may be inherited from an unrelated parent application.
    if !root.is_absolute()
        || root.parent().is_none()
        || executable != root.join("usr/bin/git-khronos")
    {
        return HostLibraryPath::Inherit;
    }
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
    if !changed {
        HostLibraryPath::Inherit
    } else if host.is_empty() {
        HostLibraryPath::Remove
    } else {
        use std::os::unix::ffi::OsStringExt;
        HostLibraryPath::Set(OsString::from_vec(host.join(&b':')))
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use std::ffi::{OsStr, OsString};
    use std::os::unix::ffi::OsStrExt;
    use std::path::Path;

    fn override_for(root: &str, exe: &str, paths: &[u8]) -> Option<Option<OsString>> {
        let mut command = Command::new("git");
        host_libraries(Path::new(root), Path::new(exe), OsStr::from_bytes(paths))
            .apply(&mut command);
        command
            .get_envs()
            .find(|(k, _)| *k == "LD_LIBRARY_PATH")
            .map(|(_, v)| v.map(OsStr::to_owned))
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
