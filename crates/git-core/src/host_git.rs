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
        return host_overrides(dir.as_ref(), &exe, |key| std::env::var_os(key));
    }
    Vec::new()
}

#[cfg(target_os = "linux")]
fn host_overrides(
    root: &std::path::Path,
    executable: &std::path::Path,
    env: impl Fn(&str) -> Option<OsString>,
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
    // AppRun also redirects Python's standard library into the bundle,
    // where even the host interpreter's startup modules are absent.
    for (key, relative) in [
        ("GIO_MODULE_DIR", "usr/lib/gio/modules"),
        // Host GTK needs both its own input method cache and its default
        // lookup prefix. Either redirect can force a basic input fallback.
        ("GTK_EXE_PREFIX", "usr"),
        (
            "GTK_IM_MODULE_FILE",
            "usr/lib/gtk-3.0/3.0.0/immodules.cache",
        ),
        // Host GdkPixbuf can register duplicate formats if it also
        // reads the GTK hook's cache from the mounted or extracted app.
        (
            "GDK_PIXBUF_MODULE_FILE",
            "usr/lib/gdk-pixbuf-2.0/2.10.0/loaders.cache",
        ),
        ("PYTHONHOME", "usr"),
    ] {
        if env(key).is_some_and(|path| Path::new(&path) == root.join(relative)) {
            changes.push((key, None));
        }
    }
    // The launcher and GTK hook can each prepend the same directory.
    // GLib consults both schema search paths, even when only one is set.
    for (key, relative) in [
        ("XDG_DATA_DIRS", "usr/share"),
        ("GSETTINGS_SCHEMA_DIR", "usr/share/glib-2.0/schemas"),
        ("GI_TYPELIB_PATH", "usr/lib/girepository-1.0"),
    ] {
        let Some(value) = env(key) else { continue };
        let bundled = root.join(relative);
        let mut entries = std::env::split_paths(&value).peekable();
        if entries.next_if(|path| path == &bundled).is_none() {
            continue;
        }
        while entries.next_if(|path| path == &bundled).is_some() {}
        if key == "XDG_DATA_DIRS" {
            // The pinned GTK hook also prepends /usr/share: before the
            // original list. An empty suffix means use the host defaults.
            entries.next_if(|path| path == Path::new("/usr/share"));
        }
        if let Ok(host) = std::env::join_paths(entries) {
            changes.push((key, (!host.is_empty()).then_some(host)));
        }
    }
    let Some(paths) = env("LD_LIBRARY_PATH") else {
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
        host_overrides(Path::new(root), Path::new(exe), |key| {
            (key == "LD_LIBRARY_PATH").then(|| OsStr::from_bytes(paths).to_owned())
        })
        .into_iter()
        .find(|(name, _)| *name == "LD_LIBRARY_PATH")
        .map(|(_, value)| value)
    }

    #[test]
    fn only_removes_the_current_bundle_gio_directory_even_without_a_loader_path() {
        let root = Path::new("/tmp/App Dir");
        let exe = root.join("usr/bin/git-khronos");
        let gio = |key: &str| {
            (key == "GIO_MODULE_DIR").then(|| OsString::from("/tmp/App Dir//usr/lib/gio/modules"))
        };
        assert_eq!(host_overrides(root, &exe, gio), [("GIO_MODULE_DIR", None)]);
        assert!(host_overrides(root, Path::new("/usr/bin/git-khronos"), gio).is_empty());
        assert!(host_overrides(root, &exe, |_| Some(OsString::from("/host/modules"))).is_empty());
    }

    #[test]
    fn host_input_methods_ignore_only_the_current_bundle_cache_and_prefix() {
        let root = Path::new("/tmp/App Dir");
        let exe = root.join("usr/bin/git-khronos");
        let bundled = |key: &str| match key {
            "GTK_EXE_PREFIX" => Some(OsString::from("/tmp/App Dir//usr")),
            "GTK_IM_MODULE_FILE" => Some(OsString::from(
                "/tmp/App Dir//usr/lib/gtk-3.0/3.0.0/immodules.cache",
            )),
            _ => None,
        };
        assert_eq!(
            host_overrides(root, &exe, bundled),
            [("GTK_EXE_PREFIX", None), ("GTK_IM_MODULE_FILE", None)]
        );
        assert!(host_overrides(root, Path::new("/usr/bin/git-khronos"), bundled).is_empty());
        for key in ["GTK_EXE_PREFIX", "GTK_IM_MODULE_FILE"] {
            let custom = |name: &str| {
                if key == name {
                    bundled(name)
                } else {
                    Some(OsString::from("/opt/host"))
                }
            };
            assert_eq!(host_overrides(root, &exe, custom), [(key, None)]);
        }
    }

    #[test]
    fn host_image_loaders_ignore_only_the_current_appimage_cache() {
        let root = Path::new("/tmp/App Dir");
        let exe = root.join("usr/bin/git-khronos");
        let key = "GDK_PIXBUF_MODULE_FILE";
        let cache = "/tmp/App Dir//usr/lib/gdk-pixbuf-2.0/2.10.0/loaders.cache";
        let bundled = |name: &str| (name == key).then(|| OsString::from(cache));
        assert_eq!(host_overrides(root, &exe, bundled), [(key, None)]);
        assert!(host_overrides(root, Path::new("/usr/bin/git-khronos"), bundled).is_empty());
        let custom =
            |name: &str| (name == key).then(|| OsString::from("/opt/custom/loaders.cache"));
        assert!(host_overrides(root, &exe, custom).is_empty());
    }

    #[test]
    fn host_tools_use_host_schemas_and_typelibs_without_losing_custom_data_directories() {
        let root = Path::new("/tmp/App Dir");
        let exe = root.join("usr/bin/git-khronos");
        fn vars(key: &str) -> Option<OsString> {
            let data =
                b"/tmp/App Dir/usr/share/:/tmp/App Dir/usr/share:/usr/share:/opt/\xff:/usr/share";
            let schemas = concat!(
                "/tmp/App Dir/usr/share/glib-2.0/schemas/:",
                "/tmp/App Dir//usr/share/glib-2.0/schemas",
            );
            match key {
                "PYTHONHOME" => Some("/tmp/App Dir/usr/".into()),
                "XDG_DATA_DIRS" => Some(OsStr::from_bytes(data).to_owned()),
                "GSETTINGS_SCHEMA_DIR" => Some(schemas.into()),
                "GI_TYPELIB_PATH" => Some("/tmp/App Dir//usr/lib/girepository-1.0:/host/gi".into()),
                _ => None,
            }
        }
        assert_eq!(
            host_overrides(root, &exe, vars),
            [
                ("PYTHONHOME", None),
                (
                    "XDG_DATA_DIRS",
                    Some(OsStr::from_bytes(b"/opt/\xff:/usr/share").to_owned())
                ),
                ("GSETTINGS_SCHEMA_DIR", None),
                ("GI_TYPELIB_PATH", Some("/host/gi".into())),
            ]
        );
        assert!(host_overrides(root, Path::new("/usr/bin/git-khronos"), vars).is_empty());
        assert_eq!(
            host_overrides(root, &exe, |key| (key == "XDG_DATA_DIRS")
                .then(|| "/tmp/App Dir/usr/share:/usr/share:".into())),
            [("XDG_DATA_DIRS", None)]
        );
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
