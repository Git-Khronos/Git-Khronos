//! Linux second launches must restore the existing WebView, not replace its session.
use gtk::prelude::*;
use std::os::unix::fs::MetadataExt;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::Manager;

const INSTALLED: &str = "/usr/bin/git-khronos";

#[derive(Default)]
pub(crate) struct Recovery {
    installed: bool,
    reopen: AtomicBool,
}

fn same_file(a: &Path, b: &Path) -> bool {
    matches!((a.metadata(), b.metadata()), (Ok(a), Ok(b))
        if a.dev() == b.dev() && a.ino() == b.ino())
}

impl Recovery {
    pub(crate) fn new() -> Self {
        Self {
            installed: same_file(Path::new("/proc/self/exe"), Path::new(INSTALLED)),
            ..Self::default()
        }
    }

    fn replaced(&self) -> bool {
        self.installed
            && Path::new(INSTALLED).is_file()
            && !same_file(Path::new("/proc/self/exe"), Path::new(INSTALLED))
    }
}

fn present(window: &gtk::ApplicationWindow, remap: bool) -> bool {
    // Do not hide a parent under a modal (in particular a save prompt).
    for widget in gtk::Window::list_toplevels() {
        if let Some(dialog) = widget.downcast_ref::<gtk::Window>()
            && dialog.is_visible()
            && dialog.is_modal()
            && dialog.transient_for().as_ref() == Some(window.upcast_ref())
        {
            dialog.present();
            return false;
        }
    }
    if remap && window.is_mapped() {
        // WSLg can lose the Windows surface on reconnect while GTK still
        // believes it is mapped. Remap without destroying or reloading it.
        let focus = window.focused_widget();
        window.hide();
        window.show();
        if let Some(widget) = focus {
            widget.grab_focus();
        }
    } else {
        window.show();
    }
    window.deiconify();
    window.present();
    true
}

fn offer_restart(parent: &gtk::ApplicationWindow, app: &tauri::AppHandle, stale: bool) {
    let armed = app.state::<Recovery>().reopen.load(Ordering::Relaxed);
    let dialog = gtk::MessageDialog::builder()
        .transient_for(parent)
        .destroy_with_parent(true)
        .modal(true)
        .title("Git Khronos")
        .text(if stale { "Git Khronos was replaced on disk." } else { "Restart Git Khronos?" })
        .secondary_text("Choose whether to reopen the installed app after you close this window normally. Save your changes and finish terminal work first. Nothing will close now.")
        .build();
    dialog.add_button("Stay closed on exit", gtk::ResponseType::No);
    dialog.add_button("Reopen after close", gtk::ResponseType::Yes);
    dialog.set_default_response(if armed {
        gtk::ResponseType::Yes
    } else {
        gtk::ResponseType::No
    });
    let handle = app.clone();
    dialog.connect_response(move |dialog, response| {
        if matches!(response, gtk::ResponseType::Yes | gtk::ResponseType::No) {
            handle
                .state::<Recovery>()
                .reopen
                .store(response == gtk::ResponseType::Yes, Ordering::Relaxed);
        }
        dialog.hide();
        if response != gtk::ResponseType::DeleteEvent {
            dialog.close();
        }
    });
    dialog.show_all();
}

#[derive(Debug, PartialEq, Eq)]
enum Launch {
    Plain,
    Recover,
    Restart,
    Other,
}

fn launch(args: &[String]) -> Launch {
    match args {
        [_] => Launch::Plain,
        [_, flag] if flag == "--recover-window" => Launch::Recover,
        [_, flag] if flag == "--restart" => Launch::Restart,
        _ => Launch::Other,
    }
}

pub(crate) fn activate(app: &tauri::AppHandle, args: &[String]) {
    let request = launch(args);
    let handle = app.clone();
    if let Err(error) = app.run_on_main_thread(move || {
        let Some(window) = handle.get_webview_window("main") else {
            return;
        };
        let Ok(native) = window.gtk_window() else {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
            return;
        };
        let lost = request != Launch::Other
            && crate::running_under_wsl()
            && !native.is_active()
            && native.display().type_().name() == "GdkWaylandDisplay";
        if !present(&native, request == Launch::Recover || lost) {
            return;
        }
        let state = handle.state::<Recovery>();
        let stale = state.replaced();
        if (request == Launch::Plain && stale)
            || (request == Launch::Restart && state.installed && Path::new(INSTALLED).is_file())
        {
            offer_restart(&native, &handle, stale);
        }
    }) {
        eprintln!("Git Khronos: could not activate the existing window: {error}");
    }
}

// Let Tauri finish normal close handlers, including the editor veto, and
// release the single-instance lock before starting the installed executable.
// Never replay the original launch arguments (which can include a URI).
pub(crate) fn run(app: tauri::App) -> ! {
    let reopen = std::rc::Rc::new(std::cell::Cell::new(false));
    let intent = reopen.clone();
    let code = app.run_return(move |handle, event| {
        if let tauri::RunEvent::ExitRequested { code, .. } = event {
            intent.set(code.is_none() && handle.state::<Recovery>().reopen.load(Ordering::Relaxed));
        }
    });
    if code == 0
        && reopen.get()
        && let Err(error) = std::process::Command::new(INSTALLED).spawn()
    {
        eprintln!("Git Khronos: restart failed: {error}. Launch the installed app manually.");
    }
    std::process::exit(code)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_standalone_flags_request_recovery() {
        let request =
            |args: &[&str]| launch(&args.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        assert_eq!(request(&["app"]), Launch::Plain);
        assert_eq!(request(&["app", "--recover-window"]), Launch::Recover);
        assert_eq!(request(&["app", "--restart"]), Launch::Restart);
        assert_eq!(
            request(&["app", "--restart", "git-khronos://open"]),
            Launch::Other
        );
        assert_eq!(
            request(&["app", "git-khronos://open?arg=--restart"]),
            Launch::Other
        );
    }

    #[test]
    fn recognizes_replacement_at_the_same_path_not_just_the_version() {
        let dir = tempfile::tempdir().unwrap();
        let installed = dir.path().join("installed");
        let running = dir.path().join("running");
        std::fs::write(&installed, b"same version").unwrap();
        std::fs::hard_link(&installed, &running).unwrap();
        assert!(same_file(&running, &installed));
        std::fs::remove_file(&installed).unwrap();
        assert!(!same_file(&running, &installed));
        std::fs::write(&installed, b"same version").unwrap();
        assert!(!same_file(&running, &installed));
    }
}
